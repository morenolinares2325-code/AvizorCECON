/* ==========================================
   AVIZORCECON — MAP MODULE
   v3.0 — Visores oficiales Renfe embed
   ========================================== */

let map = null;
let mapInitialized = false;
let trainRefreshTimer = null;
let interpolationTimer = null;
let pendingEventType = null;
let feedTab = 'inforenfe';
let feedData = { inforenfe: [], infoadif: [], hash: [] };
let trainPositions = {};
let activeAlerts = {};

const layers = {
  lines: null, stations: null, trains: null,
  incidents: null, workshops: null, substations: null
};

/* ---------- Init ---------- */
function initMap() {
  if (mapInitialized) return;
  mapInitialized = true;

  // Crear el contenedor de iframe en lugar del mapa Leaflet
  const mapContainer = document.getElementById('mainMap');
  if (!mapContainer) return;

  // Estilos del contenedor
  mapContainer.style.position = 'relative';
  mapContainer.style.overflow = 'hidden';
  mapContainer.style.background = '#0d1117';

  // Tabs para alternar entre los dos visores
  const tabsHtml = `
    <div id="renfe-tabs" style="
      position: absolute; top: 10px; left: 50%; transform: translateX(-50%);
      z-index: 1000; display: flex; gap: 6px; background: rgba(13,17,23,0.85);
      border: 1px solid rgba(100,180,255,0.2); border-radius: 8px; padding: 5px;
      backdrop-filter: blur(8px);
    ">
      <button onclick="switchVisor('cercanias')" id="tab-cercanias" style="
        background: rgba(100,180,255,0.2); border: 1px solid rgba(100,180,255,0.4);
        color: #58a6ff; padding: 6px 14px; border-radius: 5px; cursor: pointer;
        font-size: 12px; font-weight: 600; letter-spacing: 0.3px; transition: all 0.2s;
      ">🚇 Cercanías</button>
      <button onclick="switchVisor('ld')" id="tab-ld" style="
        background: transparent; border: 1px solid rgba(255,255,255,0.1);
        color: rgba(255,255,255,0.5); padding: 6px 14px; border-radius: 5px; cursor: pointer;
        font-size: 12px; font-weight: 600; letter-spacing: 0.3px; transition: all 0.2s;
      ">🚄 AVE / Largo Recorrido</button>
    </div>
  `;

  // Iframe Cercanías
  const iframeCercanias = `
    <iframe id="visor-cercanias"
      src="https://tiempo-real.renfe.com"
      style="position:absolute;top:0;left:0;width:100%;height:100%;border:none;display:block;"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      loading="lazy"
      title="Visor Cercanías Renfe tiempo real">
    </iframe>
  `;

  // Iframe Largo Recorrido
  const iframeLR = `
    <iframe id="visor-ld"
      src="https://tiempo-real.largorecorrido.renfe.com"
      style="position:absolute;top:0;left:0;width:100%;height:100%;border:none;display:none;"
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
      loading="lazy"
      title="Visor AVE y Largo Recorrido Renfe tiempo real">
    </iframe>
  `;

  // Mensaje fallback por si los iframes son bloqueados (X-Frame-Options)
  const fallbackMsg = `
    <div id="visor-fallback" style="display:none; position:absolute; top:50%; left:50%; transform:translate(-50%,-50%);
      text-align:center; color:rgba(255,255,255,0.6); font-size:14px; max-width:420px; padding:20px;">
      <div style="font-size:40px; margin-bottom:12px;">🚆</div>
      <div style="font-size:16px; font-weight:600; color:#58a6ff; margin-bottom:8px;">Visor no disponible en embed</div>
      <div style="margin-bottom:16px;">Renfe bloquea la incrustación. Ábrelo directamente:</div>
      <a href="https://tiempo-real.renfe.com" target="_blank" style="
        display:inline-block; background:rgba(88,166,255,0.15); border:1px solid rgba(88,166,255,0.4);
        color:#58a6ff; padding:8px 16px; border-radius:6px; text-decoration:none; margin:4px; font-size:13px;">
        🚇 Cercanías tiempo real ↗
      </a>
      <a href="https://tiempo-real.largorecorrido.renfe.com" target="_blank" style="
        display:inline-block; background:rgba(88,166,255,0.15); border:1px solid rgba(88,166,255,0.4);
        color:#58a6ff; padding:8px 16px; border-radius:6px; text-decoration:none; margin:4px; font-size:13px;">
        🚄 AVE / Largo Recorrido ↗
      </a>
      <div style="margin-top:16px; font-size:11px; opacity:0.5;">
        Puedes abrir los visores en otra pestaña del navegador
      </div>
    </div>
  `;

  mapContainer.innerHTML = iframeCercanias + iframeLR + tabsHtml + fallbackMsg;

  // Detectar si iframe fue bloqueado (X-Frame-Options)
  const ifrCercanias = document.getElementById('visor-cercanias');
  if (ifrCercanias) {
    ifrCercanias.addEventListener('error', showFallback);
    // Timeout: si en 8s el iframe no cargó nada, mostrar fallback
    setTimeout(() => {
      try {
        const doc = ifrCercanias.contentDocument;
        if (!doc || doc.URL === 'about:blank') showFallback();
      } catch(e) {
        // Cross-origin = iframe SÍ cargó (es el comportamiento esperado)
        // Si lanza SecurityError, el iframe está cargando normalmente
        console.log('[Visor] Renfe iframe cargando (cross-origin OK)');
      }
    }, 8000);
  }

  console.log('[AvizorCECON] Visores oficiales Renfe inicializados');
}

function switchVisor(type) {
  const ifrC = document.getElementById('visor-cercanias');
  const ifrL = document.getElementById('visor-ld');
  const tabC = document.getElementById('tab-cercanias');
  const tabL = document.getElementById('tab-ld');
  if (!ifrC || !ifrL) return;

  const activeStyle = 'background:rgba(100,180,255,0.2);border:1px solid rgba(100,180,255,0.4);color:#58a6ff;';
  const inactiveStyle = 'background:transparent;border:1px solid rgba(255,255,255,0.1);color:rgba(255,255,255,0.5);';

  if (type === 'cercanias') {
    ifrC.style.display = 'block';
    ifrL.style.display = 'none';
    tabC.style.cssText += activeStyle;
    tabL.style.cssText += inactiveStyle;
  } else {
    ifrC.style.display = 'none';
    ifrL.style.display = 'block';
    tabC.style.cssText += inactiveStyle;
    tabL.style.cssText += activeStyle;
  }
}

function showFallback() {
  const fallback = document.getElementById('visor-fallback');
  const tabs = document.getElementById('renfe-tabs');
  const ifrC = document.getElementById('visor-cercanias');
  const ifrL = document.getElementById('visor-ld');
  if (fallback) fallback.style.display = 'block';
  if (tabs) tabs.style.display = 'none';
  if (ifrC) ifrC.style.display = 'none';
  if (ifrL) ifrL.style.display = 'none';
}

/* ---- Stubs para compatibilidad con el resto del código ---- */
function loadRealTimeTrains() { /* datos vienen del visor Renfe */ }
function loadRedFerroviaria()  { /* líneas vienen del visor Renfe */ }
function loadAdifStations()    { /* estaciones vienen del visor Renfe */ }
function updateTrainPositions() {}
function checkTrainAlerts() {}
function interpolateTrains() {}

/* ==========================================
   UTILIDADES — se mantienen para los otros módulos
   ========================================== */

function esc(str) {
  if (!str) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ---- Panel lateral: alertas e info ---- */
function openPanel(type) {
  pendingEventType = type;
  const panel = document.getElementById('sidePanel');
  const title  = document.getElementById('panelTitle');
  const body   = document.getElementById('panelBody');
  if (!panel) return;

  const titles = {
    informes:   '📋 Informes',
    operativa:  '📅 Operativa del día',
    asistente:  '🤖 Asistente IA',
    feed:       '📡 Feed en tiempo real',
    alertas:    '🚨 Alertas activas'
  };
  if (title) title.textContent = titles[type] || type;

  if (type === 'alertas') {
    renderAlertsPanel(body);
  } else if (type === 'feed') {
    renderFeedPanel(body);
  } else {
    if (body) body.innerHTML = `<div style="color:rgba(255,255,255,0.4);text-align:center;padding:40px;font-size:14px;">
      Panel <b>${titles[type]}</b> en desarrollo
    </div>`;
  }

  panel.classList.add('open');
}

function closePanel() {
  const panel = document.getElementById('sidePanel');
  if (panel) panel.classList.remove('open');
}

function renderAlertsPanel(body) {
  if (!body) return;
  const alerts = Object.values(activeAlerts);
  if (alerts.length === 0) {
    body.innerHTML = `<div style="color:rgba(255,255,255,0.4);text-align:center;padding:40px;font-size:14px;">
      ✅ Sin alertas activas
    </div>`;
    return;
  }
  body.innerHTML = alerts.map(a => `
    <div style="background:rgba(220,53,69,0.1);border:1px solid rgba(220,53,69,0.3);border-radius:6px;padding:12px;margin-bottom:8px;">
      <div style="color:#ff6b6b;font-weight:600;font-size:13px;">${esc(a.text)}</div>
      <div style="color:rgba(255,255,255,0.4);font-size:11px;margin-top:4px;">${new Date(a.ts).toLocaleTimeString('es-ES')}</div>
    </div>
  `).join('');
}

function renderFeedPanel(body) {
  if (!body) return;
  body.innerHTML = `<div style="color:rgba(255,255,255,0.4);text-align:center;padding:40px;font-size:14px;">
    📡 Feed en desarrollo — conectando con Supabase
  </div>`;
}

/* ---- Compatibilidad con botones de capa existentes ---- */
function toggleLayer(name) {
  console.log('[Layers] Toggle:', name, '(visores Renfe activos)');
}
