/* ==========================================
   AVIZORCECON — AUTH
   Login, registro, sesión (Supabase Auth REST)
   ========================================== */

const AUTH_BASE = () => `${SUPABASE_URL}/auth/v1`;

/* ---------- Sesión ---------- */
function saveSession(data) {
  localStorage.setItem('avizor_session', JSON.stringify({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    user: data.user
  }));
}

function getSession() {
  try {
    const s = localStorage.getItem('avizor_session');
    return s ? JSON.parse(s) : null;
  } catch { return null; }
}

function clearSession() {
  localStorage.removeItem('avizor_session');
}

function getCurrentUser() {
  const s = getSession();
  return s ? s.user : null;
}

/* ---------- Login ---------- */
async function login(email, password) {
  const res = await fetch(`${AUTH_BASE()}/token?grant_type=password`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.msg || 'Error al iniciar sesión');

  saveSession(data);

  // Comprobar si el usuario está aprobado
  const profile = await getProfile(data.user.id, data.access_token);
  if (!profile) throw new Error('Perfil no encontrado. Contacta con el administrador.');
  if (profile.status !== 'approved') {
    clearSession();
    if (profile.status === 'pending') throw new Error('Tu solicitud de acceso está pendiente de aprobación.');
    throw new Error('Acceso no autorizado. Contacta con el administrador.');
  }

  return { user: data.user, profile };
}

/* ---------- Registro ---------- */
async function register(name, dni, email, password) {
  // Validar DNI básico
  if (!/^[0-9]{8}[A-Za-z]$/.test(dni)) {
    throw new Error('DNI inválido. Formato: 12345678A');
  }

  const res = await fetch(`${AUTH_BASE()}/signup`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      email,
      password,
      data: { name, dni }
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || data.msg || 'Error al registrar');

  // Crear/actualizar perfil en tabla profiles con status=pending. Se hace
  // con upsert (merge-duplicates) porque puede que ya exista una fila
  // creada automáticamente al dar de alta el usuario en Supabase Auth;
  // así el nombre y el DNI quedan guardados de una forma u otra.
  const accessToken = data.access_token || (data.session && data.session.access_token);
  if (data.user) {
    await createProfile(data.user.id, name, dni, email, accessToken);
  }

  return data;
}

/* ---------- Logout ---------- */
async function logout() {
  const token = getToken();
  if (token) {
    await fetch(`${AUTH_BASE()}/logout`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_ANON,
        'Authorization': `Bearer ${token}`
      }
    }).catch(() => {});
  }
  clearSession();
  window.location.href = 'index.html';
}

/* ---------- Perfil ---------- */
async function getProfile(userId, token) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${userId}&select=*`, {
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${token || getToken()}`,
    }
  });
  const data = await res.json();
  return Array.isArray(data) && data.length > 0 ? data[0] : null;
}

async function createProfile(userId, name, dni, email, accessToken) {
  // Las columnas reales de la tabla "profiles" son full_name y
  // badge_number (no "name"/"dni"); con los nombres antiguos el
  // nombre y el DNI no se guardaban nunca. Se hace upsert por si una
  // fila para este usuario ya existe (p.ej. creada automáticamente al
  // registrarse en Supabase Auth) y se manda el token de sesión recién
  // creado para que las políticas de seguridad (RLS) dejen escribir en
  // la propia fila.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${accessToken || SUPABASE_ANON}`,
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates'
    },
    body: JSON.stringify({
      id: userId,
      full_name: name,
      badge_number: dni,
      email,
      role: 'operator',
      status: 'pending'
    })
  });
  if (!res.ok) {
    // Antes este error quedaba silenciado (nadie lo veía); ahora se
    // muestra en pantalla para poder diagnosticar qué falla al crear
    // la fila en "profiles" sin tener acceso directo a la base de datos.
    let detalle = '';
    try { detalle = (await res.json()).message || ''; } catch {}
    throw new Error(`Registrado en Auth, pero no se pudo crear el perfil (HTTP ${res.status}). ${detalle}`);
  }
}

/* ---------- Renovar sesión ----------
   El access_token de Supabase caduca al cabo de 1 hora. Antes, al
   caducar, requireAuth() mandaba directamente al login aunque la
   sesión del operador siguiera siendo válida (refresh_token sin usar
   todavia, normalmente valido semanas). Ahora se intenta renovar con
   el refresh_token antes de echar a nadie; solo si eso falla de
   verdad (refresh_token tambien caducado o revocado) se cierra sesión. */
async function refreshSession() {
  const session = getSession();
  if (!session || !session.refresh_token) return null;
  try {
    const res = await fetch(`${AUTH_BASE()}/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_ANON,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.access_token) return null;
    saveSession({ access_token: data.access_token, refresh_token: data.refresh_token, user: data.user || session.user });
    return getSession();
  } catch (e) {
    return null;
  }
}

/* ---------- Guard de ruta ---------- */
async function requireAuth() {
  let session = getSession();
  if (!session || !session.access_token) {
    window.location.href = 'index.html';
    return null;
  }
  // Verificar token no expirado; si lo esta (o esta a punto), intentar
  // renovarlo solo antes de rendirse y mandar al login.
  try {
    const payload = JSON.parse(atob(session.access_token.split('.')[1]));
    const margenMs = 60 * 1000; // renovar un poco antes de que caduque de verdad
    if (payload.exp * 1000 < Date.now() + margenMs) {
      const renovada = await refreshSession();
      if (!renovada) {
        clearSession();
        window.location.href = 'index.html';
        return null;
      }
      session = renovada;
    }
  } catch {}
  return session;
}

/* Comprueba cada pocos minutos si el token esta por caducar y lo
   renueva en segundo plano, para que una pestaña que se queda abierta
   mucho rato sin recargar nunca se encuentre con el token caducado. */
setInterval(() => {
  if (getSession()) requireAuth().catch(() => {});
}, 5 * 60 * 1000);

/* ---------- Listeners en la página de login ---------- */
if (document.getElementById('loginForm')) {
  // Tabs
  document.querySelectorAll('.auth-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.auth-form').forEach(f => f.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab === 'login' ? 'loginForm' : 'registerForm').classList.add('active');
    });
  });

  // Login form
  document.getElementById('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = document.getElementById('loginMsg');
    const btn = e.target.querySelector('button[type=submit]');
    msg.className = 'auth-msg';
    msg.textContent = 'Verificando...';
    btn.disabled = true;

    try {
      await login(
        document.getElementById('loginEmail').value.trim(),
        document.getElementById('loginPassword').value
      );
      window.location.href = 'app.html';
    } catch (err) {
      msg.className = 'auth-msg error';
      msg.textContent = err.message;
      btn.disabled = false;
    }
  });

  // Register form
  document.getElementById('registerForm').addEventListener('submit', async e => {
    e.preventDefault();
    const msg = document.getElementById('registerMsg');
    const btn = e.target.querySelector('button[type=submit]');
    msg.className = 'auth-msg';
    msg.textContent = 'Enviando solicitud...';
    btn.disabled = true;

    try {
      await register(
        document.getElementById('regName').value.trim(),
        document.getElementById('regDNI').value.trim().toUpperCase(),
        document.getElementById('regEmail').value.trim(),
        document.getElementById('regPassword').value
      );
      msg.className = 'auth-msg success';
      msg.textContent = 'Solicitud enviada. Revisa tu email y espera la aprobación del administrador.';
      e.target.reset();
    } catch (err) {
      msg.className = 'auth-msg error';
      msg.textContent = err.message;
    }
    btn.disabled = false;
  });

  // Si ya está logado, ir directo a la app
  (async () => {
    const session = getSession();
    if (session) {
      try {
        const payload = JSON.parse(atob(session.access_token.split('.')[1]));
        if (payload.exp * 1000 > Date.now()) window.location.href = 'app.html';
      } catch {}
    }
  })();
}
