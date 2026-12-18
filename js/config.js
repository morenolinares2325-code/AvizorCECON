/* ==========================================
   AVIZORCECON — CONFIG
   ========================================== */

const SUPABASE_URL  = 'https://ssaxpevqigqoycggcrnu.supabase.co';
const SUPABASE_ANON = 'sb_publishable_u-5NZF0jZYy3ced5rFVOPw_B8ZRjIw8';

// Nombre de la app
const APP_NAME = 'AvizorCECON';
const APP_SUBTITLE = 'CECON · Centro de Coordinación y Control de Emergencias de Renfe';

// Versión
const APP_VERSION = '1.0.0';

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

/* Escapar texto para insertarlo seguro en HTML (incluye comillas, por si
   se usa dentro de atributos tipo onclick="...('valor')"). Antes estaba
   copiada igual en 4 archivos (js/app.js, modules/incidents.js,
   modules/operations.js y una versión incompleta, sin comillas, en
   modules/map.js) — se deja aquí, en el primer script que se carga,
   para que todos usen la misma. */
function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[c]);
}
