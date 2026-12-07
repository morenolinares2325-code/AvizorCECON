/* ==========================================
   AVIZORCECON — CONFIG
   Reemplaza con tus credenciales de Supabase
   ========================================== */

const SUPABASE_URL  = 'https://TU_PROYECTO.supabase.co';      // ← Cambiar
const SUPABASE_ANON = 'TU_CLAVE_ANON_PUBLICA';                 // ← Cambiar

// Nombre de la app
const APP_NAME = 'AvizorCECON';
const APP_SUBTITLE = 'CECON · Centro de Coordinación y Control de Emergencias de Renfe';

// Versión
const APP_VERSION = '1.0.0';

// Supabase client (cargado vía CDN en index.html / app.html si se añade)
// Por ahora las funciones usan fetch directo a la API REST de Supabase
function supaFetch(endpoint, options = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation',
      ...options.headers
    },
    ...options
  });
}

function supaRpc(fn, body = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
}

function getToken() {
  try {
    const s = localStorage.getItem('avizor_session');
    return s ? JSON.parse(s).access_token : null;
  } catch { return null; }
}
