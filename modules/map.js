/* ==========================================
   AVIZORCECON — MAP MODULE v3.1
   Leaflet limpio + RadarDeTrenes + WMS ADIF
   ========================================== */

'use strict';

/* ---- Estado global ---- */
let map = null;
let mapInitialized = false;
let trainLayer = null;
let trainData = {};
let interpolationTimer = null;
let refreshTimer = null;
let activeAlerts = {};
let pendingEventType = null;

const SPAIN_BOUNDS = {
  minLat: 35.5, maxLat: 43.9,
  minLng: -9.5, maxLng: 4.4
};
const CANARIAS_BOUNDS = {
  minLat: 27.4, maxLat: 29.6,
  minLng: -18.3, maxLng: -13.2
};

function inSpain(lat, lng) {
  return (lat >= SPAIN_BOUNDS.minLat && lat <= SPAIN_BOUNDS.maxLat &&
          lng >= SPAIN_BOUNDS.minLng && lng <= SPAIN_BOUNDS.maxLng) ||
         (lat >= CANARIAS_BOUNDS.minLat && lat <= CANARIAS_BOUNDS.maxLat &&
          lng >= CANARIAS_BOUNDS.minLng && lng <= CANARIAS_BOUNDS.maxLng);
}

/* ========== INIT MAP ========== */
function initMap() {
  if (mapInitialized) return;
  mapInitialized = true;

  map = L.map('mainMap', {
    center: [40.4, -3.7],
    zoom: 6,
    zoomControl: true,
    attributionControl: false
  });

  /* Tile base oscuro Mapbox */
  L.tileLayer(
    'https://api.mapbox.com/styles/v1/mapbox/dark-v11/tiles/{z}/{x}/{y}?access_token={accessToken}',
    {
      tileSize: 512,
      zoomOffset: -1,
      maxZoom: 18,
      accessToken: 'pk.eyJ1IjoibW9yZW5vbGluYXJlczIzMjUiLCJhIjoiY214ZG5oZDVpMDVhMjJ5c2JnMHAybHQ1OSJ9.79PnVdbCxPToEjfE2sZ6yQ'
    }
  ).addTo(map);

  /* WMS ADIF — red ferroviaria oficial */
  L.tileLayer.wms('https://ideadif.adif.es/services/wms', {
    layers: 'ADIF:Red_Ferroviaria',
    format: 'image/png',
    transparent: true,
    version: '1.3.0',
    opacity: 0.7,
    crossOrigin: true
  }).addTo(map);

  /* Capa de trenes (markers) */
  trainLayer = L.layerGroup().addTo(map);

  /* Carga inicial */
  loadTrains();
  refreshTimer = setInterval(loadTrains, 30000);
  interpolationTimer = setInterval(interpolateTrains, 2000);

  console.log('[AvizorCECON v3.1] Mapa inicializado');
}

/* ========== TRENES RadarDeTrenes ========== */
async function loadTrains() {
  try {
    const res = await fetch('https://radardetrenes.com/api/v1/trains', {
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) throw new Error('RDT ' + res.status);
    const data = await res.json();
    const trains = (data.trains || []).filter(t =>
      t.lat && t.lng && inSpain(parseFloat(t.lat), parseFloat(t.lng))
    );
    updateTrainMarkers(trains);
    console.log('[Trenes] ' + trains.length + ' trenes en España');
  } catch(e) {
    console.warn('[Trenes] Error RDT:', e.message);
  }
}

function getTrainColor(type) {
  if (!type) return '#aaaaaa';
  const t = type.toUpperCase();
  if (t.includes('AVE') || t.includes('AV')) return '#dc3545';
  if (t.includes('ALVI') || t.includes('ALVIA')) return '#ff6b35';
  if (t.includes('INT') || t.includes('INTER')) return '#fd7e14';
  if (t.includes('MD') || t.includes('MEDIA')) return '#ffc107';
  if (t.includes('REG') || t.includes('REGI')) return '#28a745';
  if (t.includes('CER') || t.includes('C-') || t.includes('R-') || t.includes('S-')) return '#17a2b8';
  return '#6c757d';
}

function getTrainIcon(type) {
  const color = getTrainColor(type);
  const label = type ? type.substring(0, 3).toUpperCase() : '🚆';
  return L.divIcon({
    className: '',
    html: `<div style="
      background:${color};
      color:#fff;
      font-size:9px;
      font-weight:700;
      padding:2px 5px;
      border-radius:3px;
      border:1px solid rgba(255,255,255,0.3);
      white-space:nowrap;
      box-shadow:0 1px 4px rgba(0,0,0,0.5);
      cursor:pointer;
    ">${label}</div>`,
    iconAnchor: [18, 10]
  });
}

function updateTrainMarkers(trains) {
  if (!trainLayer) return;
  trainLayer.clearLayers();
  trainData = {};

  trains.forEach(t => {
    const lat = parseFloat(t.lat);
    const lng = parseFloat(t.lng);
    if (isNaN(lat) || isNaN(lng)) return;

    const id = t.id || t.train_id || (lat + ',' + lng);
    trainData[id] = { lat, lng, type: t.type || t.train_type, name: t.name || t.train_name, id };

    const marker = L.marker([lat, lng], { icon: getTrainIcon(t.type || t.train_type) });
    marker.bindPopup(trainPopup(t), { maxWidth: 280 });
    marker.addTo(trainLayer);
  });
}

function trainPopup(t) {
  const type = t.type || t.train_type || '—';
  const name = t.name || t.train_name || '—';
  const origin = t.origin || t.from || '—';
  const dest = t.destination || t.to || '—';
  const delay = t.delay != null ? (t.delay > 0 ? `+${t.delay} min` : 'En hora') : '—';
  const color = getTrainColor(type);
  return `
    <div style="font-family:sans-serif;font-size:13px;min-width:200px;">
      <div style="background:${color};color:#fff;padding:6px 10px;border-radius:4px 4px 0 0;font-weight:700;font-size:14px;margin:-10px -10px 8px;">
        🚆 ${esc(type)} · ${esc(name)}
      </div>
      <div style="line-height:1.6;">
        <b>Origen:</b> ${esc(origin)}<br>
        <b>Destino:</b> ${esc(dest)}<br>
        <b>Retraso:</b> <span style="color:${t.delay > 0 ? '#dc3545' : '#28a745'}">${esc(delay)}</span><br>
        <b>Pos:</b> ${parseFloat(t.lat).toFixed(4)}°N, ${parseFloat(t.lng).toFixed(4)}°E
      </div>
    </div>`;
}

function interpolateTrains() {
  /* placeholder — se puede añadir interpolación suave después */
}

/* ========== PANEL LATERAL ========== */
function openPanel(type) {
  pendingEventType = type;
  const panel = document.getElementById('sidePanel');
  const title  = document.getElementById('panelTitle');
  const body   = document.getElementById('panelBody');
  if (!panel) return;

  const titles = {
    informes:  '📋 Informes',
    operativa: '📅 Operativa del día',
    asistente: '🤖 Asistente IA',
    feed:      '📡 Feed tiempo real',
    alertas:   '🚨 Alertas activas'
  };
  if (title) title.textContent = titles[type] || type;

  if (type === 'alertas') {
    renderAlertsPanel(body);
  } else {
    if (body) body.innerHTML = `<div style="color:rgba(255,255,255,0.4);text-align:center;padding:40px;font-size:14px;">
      Panel <b>${titles[type] || type}</b> en desarrollo
    </div>`;
  }
  panel.classList.add('open');
}

function closePanel() {
  const p = document.getElementById('sidePanel');
  if (p) p.classList.remove('open');
}

function renderAlertsPanel(body) {
  if (!body) return;
  const alerts = Object.values(activeAlerts);
  if (!alerts.length) {
    body.innerHTML = `<div style="color:rgba(255,255,255,0.4);text-align:center;padding:40px;">✅ Sin alertas activas</div>`;
    return;
  }
  body.innerHTML = alerts.map(a => `
    <div style="background:rgba(220,53,69,0.1);border:1px solid rgba(220,53,69,0.3);border-radius:6px;padding:10px;margin-bottom:8px;">
      <div style="color:#ff6b6b;font-weight:600;">${esc(a.text)}</div>
      <div style="color:rgba(255,255,255,0.4);font-size:11px;margin-top:4px;">${new Date(a.ts).toLocaleTimeString('es-ES')}</div>
    </div>`).join('');
}

function toggleLayer(name) {
  console.log('[Layers] Toggle:', name);
}

function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
