/* ==========================================
   AVIZORCECON — APP.JS
   Lógica principal: módulos, sesión, admin
   ========================================== */

let currentProfile = null;

/* ---------- Init ----------
   Acceso restringido: requiere sesión válida y perfil aprobado en
   Supabase (login/registro en index.html, aprobación desde el panel
   admin). Si no hay sesión, requireAuth() ya redirige a index.html. */
(async () => {
  const session = await requireAuth();
  if (!session) return; // requireAuth ya ha redirigido a index.html

  let profile = null;
  try {
    profile = await getProfile(session.user.id, session.access_token);
  } catch (e) {
    profile = null;
  }
  if (!profile || profile.status !== 'approved') {
    clearSession();
    window.location.href = 'index.html';
    return;
  }

  currentProfile = { name: profile.name, role: profile.role };

  const nameEl = document.getElementById('currentUser');
  if (nameEl) nameEl.textContent = currentProfile.name;

  const adminBtn = document.getElementById('adminBtn');
  if (adminBtn) {
    adminBtn.style.display = currentProfile.role === 'admin' ? '' : 'none';
    adminBtn.addEventListener('click', openAdmin);
  }

  document.getElementById('logoutBtn')?.addEventListener('click', () => logout());

  // Nav buttons
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchModule(btn.dataset.module));
  });

  // Botones "Volver al mapa" dentro de cada módulo
  document.querySelectorAll('.back-to-map-btn').forEach(btn => {
    btn.addEventListener('click', () => switchModule(btn.dataset.module || 'map'));
  });

  // Módulo inicial: mapa
  switchModule('map');
})();

/* ---------- Módulos ---------- */
function switchModule(id) {
  document.querySelectorAll('.module').forEach(m => m.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  const mod = document.getElementById(`mod-${id}`);
  const btn = document.querySelector(`.nav-btn[data-module="${id}"]`);

  if (mod) mod.classList.add('active');
  if (btn) btn.classList.add('active');

  // Inicializar módulo al mostrarlo
  if (id === 'map' && window.initMap) initMap();
  if (id === 'incidents' && window.initIncidents) initIncidents();
  if (id === 'operations' && window.initOperations) initOperations();
  if (id === 'assistant' && window.initAssistant) initAssistant();
  if (id === 'meteo' && window.initMeteo) initMeteo();
}

/* ---------- Admin panel ---------- */
function openAdmin() {
  if (!currentProfile || currentProfile.role !== 'admin') return;
  document.getElementById('adminPanel').classList.remove('hidden');
  loadAdminUsers();
  loadAdminContext();
}

function closeAdmin() {
  document.getElementById('adminPanel').classList.add('hidden');
}

document.getElementById('closeAdminBtn')?.addEventListener('click', closeAdmin);

// Admin tabs
document.querySelectorAll('.admin-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.admin-section').forEach(s => s.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`admin${capitalize(tab.dataset.atab)}`).classList.add('active');
  });
});

/* ---------- Admin: Users ---------- */
async function loadAdminUsers() {
  const tbody = document.getElementById('usersTableBody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">Cargando...</td></tr>';

  try {
    const res = await supaFetch('profiles?select=*&order=created_at.asc');
    const users = await res.json();

    tbody.innerHTML = users.map(u => `
      <tr>
        <td>${esc(u.full_name)}</td>
        <td>${esc(u.badge_number)}</td>
        <td>${esc(u.email)}</td>
        <td><span class="badge badge-${u.role === 'admin' ? 'blue' : 'muted'}">${u.role}</span></td>
        <td><span class="badge badge-${statusBadge(u.status)}">${statusLabel(u.status)}</span></td>
        <td>
          ${u.status === 'pending' ? `<button class="btn-secondary" style="padding:3px 10px;font-size:12px" onclick="approveUser('${u.id}')">Aprobar</button>` : ''}
          ${u.status === 'approved' ? `<button class="btn-icon" onclick="toggleRole('${u.id}','${u.role}')" title="Cambiar rol">🔄</button>` : ''}
          <button class="btn-icon" onclick="deleteUser('${u.id}')" title="Eliminar">🗑</button>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">No hay usuarios</td></tr>';
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:var(--red)">${e.message}</td></tr>`;
  }
}

async function approveUser(userId) {
  await supaFetch(`profiles?id=eq.${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'approved' })
  });
  loadAdminUsers();
}

async function toggleRole(userId, currentRole) {
  const newRole = currentRole === 'admin' ? 'operator' : 'admin';
  if (!confirm(`¿Cambiar a ${newRole}?`)) return;
  await supaFetch(`profiles?id=eq.${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({ role: newRole })
  });
  loadAdminUsers();
}

async function deleteUser(userId) {
  if (!confirm('¿Eliminar este usuario permanentemente?')) return;
  await supaFetch(`profiles?id=eq.${userId}`, { method: 'DELETE' });
  loadAdminUsers();
}

/* ---------- Admin: Retention ---------- */
document.getElementById('saveRetentionBtn')?.addEventListener('click', async () => {
  const config = {
    ret_incidents: document.getElementById('retIncidents').value,
    ret_ops: document.getElementById('retOps').value,
    ret_events: document.getElementById('retEvents').value
  };
  await supaFetch('app_config?key=eq.retention', {
    method: 'PATCH',
    headers: { 'Prefer': 'resolution=merge-duplicates' },
    body: JSON.stringify({ key: 'retention', value: config })
  });
  showToast('Configuración guardada');
});

/* ---------- Admin: Context ---------- */
async function loadAdminContext() {
  const list = document.getElementById('ctxFileList');
  if (!list) return;
  try {
    const res = await supaFetch('ai_context_files?select=id,filename,created_at&order=created_at.desc');
    const files = await res.json();
    list.innerHTML = files.map(f => `
      <div class="ctx-file-item">
        <span>📄 ${esc(f.filename)}</span>
        <span style="color:var(--text-muted);font-size:11px">${new Date(f.created_at).toLocaleDateString('es')}</span>
        <button class="btn-icon" onclick="deleteCtxFile('${f.id}')" title="Eliminar">🗑</button>
      </div>
    `).join('') || '<p class="hint">No hay documentos subidos.</p>';
  } catch {}
}

document.getElementById('uploadCtxBtn')?.addEventListener('click', async () => {
  const file = document.getElementById('ctxFileInput').files[0];
  if (!file) return;
  const text = await file.text();
  await supaFetch('ai_context_files', {
    method: 'POST',
    body: JSON.stringify({
      filename: file.name,
      content: text,
      uploaded_by: currentProfile?.id
    })
  });
  document.getElementById('ctxFileInput').value = '';
  loadAdminContext();
  showToast('Documento subido');
});

async function deleteCtxFile(id) {
  if (!confirm('¿Eliminar este documento?')) return;
  await supaFetch(`ai_context_files?id=eq.${id}`, { method: 'DELETE' });
  loadAdminContext();
}

/* ---------- Utilidades ---------- */
function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[c]);
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function statusBadge(s) {
  return { approved: 'green', pending: 'orange', rejected: 'red' }[s] || 'muted';
}
function statusLabel(s) {
  return { approved: 'Aprobado', pending: 'Pendiente', rejected: 'Rechazado' }[s] || s;
}

function showToast(msg, type = 'success') {
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

/* ==========================================
   LIVE STATUS BAR — reloj y contadores
   ========================================== */

function startLiveBar() {
  updateLiveClock();
  setInterval(updateLiveClock, 1000);
}

function updateLiveClock() {
  const el = document.getElementById('liveClock');
  if (el) {
    el.textContent = new Date().toLocaleTimeString('es', {
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  }
}

/* Llamado desde map.js tras cada carga de trenes */
function updateLiveStatus(trainCount) {
  const count = document.getElementById('liveTrainsCount');
  const last  = document.getElementById('liveLastRefresh');
  const dot   = document.getElementById('liveDot');
  const label = document.getElementById('liveLabel');

  if (count) count.textContent = trainCount ?? '—';
  if (last) {
    last.textContent = new Date().toLocaleTimeString('es', {
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  }
  // Vuelve a verde si estaba stale
  if (dot)   { dot.classList.remove('stale'); }
  if (label) { label.classList.remove('stale'); label.textContent = 'EN DIRECTO'; }

  // Marcar stale si no hay actualización en 30s
  clearTimeout(window._staleTimer);
  window._staleTimer = setTimeout(() => {
    if (dot)   dot.classList.add('stale');
    if (label) { label.classList.add('stale'); label.textContent = 'SIN DATOS'; }
  }, 30000);
}

/* ==========================================
   MODAL LEGAL
   ========================================== */

document.getElementById('openLegalBtn')?.addEventListener('click', e => {
  e.preventDefault();
  document.getElementById('legalOverlay').style.display = 'flex';
});

document.getElementById('closeLegalBtn')?.addEventListener('click', () => {
  document.getElementById('legalOverlay').style.display = 'none';
});

document.getElementById('legalOverlay')?.addEventListener('click', e => {
  if (e.target === e.currentTarget) {
    document.getElementById('legalOverlay').style.display = 'none';
  }
});

/* Arrancar reloj al cargar */
document.addEventListener('DOMContentLoaded', startLiveBar);
// Fallback por si DOMContentLoaded ya pasó
if (document.readyState !== 'loading') startLiveBar();
