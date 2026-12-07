/* ==========================================
   AVIZORCECON — MAP MODULE v3.2
   Leaflet + GTFS-RT Renfe + WMS ADIF
   ========================================== */

'use strict';

let map = null;
let mapInitialized = false;
let trainLayer = null;
let refreshTimer = null;
let activeAlerts = {};

const SPAIN_BOUNDS = { minLat:35.5, maxLat:43.9, minLng:-9.5, maxLng:4.4 };
const CANARIAS_BOUNDS = { minLat:27.4, maxLat:29.6, minLng:-18.3, maxLng:-13.2 };

function inSpain(lat, lng) {
  return (lat>=SPAIN_BOUNDS.minLat && lat<=SPAIN_BOUNDS.maxLat && lng>=SPAIN_BOUNDS.minLng && lng<=SPAIN_BOUNDS.maxLng)
      || (lat>=CANARIAS_BOUNDS.minLat && lat<=CANARIAS_BOUNDS.maxLat && lng>=CANARIAS_BOUNDS.minLng && lng<=CANARIAS_BOUNDS.maxLng);
}

/* ========== INIT ========== */
function initMap() {
  if (mapInitialized) return;
  mapInitialized = true;

  map = L.map('mainMap', { center:[40.4,-3.7], zoom:6, zoomControl:true, attributionControl:false });

  /* Base Mapbox dark */
  L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/dark-v11/tiles/{z}/{x}/{y}?access_token={accessToken}', {
    tileSize:512, zoomOffset:-1, maxZoom:18,
    accessToken:'pk.eyJ1IjoibW9yZW5vbGluYXJlczIzMjUiLCJhIjoiY214ZG5oZDVpMDVhMjJ5c2JnMHAybHQ1OSJ9.79PnVdbCxPToEjfE2sZ6yQ'
  }).addTo(map);

  /* WMS ADIF — red ferroviaria oficial */
  const wms = L.tileLayer.wms('https://ideadif.adif.es/services/wms', {
    layers:'ADIF:Red_Ferroviaria', format:'image/png',
    transparent:true, version:'1.3.0', opacity:0.7, crossOrigin:true
  });
  wms.on('tileerror', () => console.warn('[ADIF WMS] tile error — puede que CORS bloquee'));
  wms.addTo(map);

  trainLayer = L.layerGroup().addTo(map);

  /* Cargar trenes */
  loadTrains();
  refreshTimer = setInterval(loadTrains, 30000);

  /* Indicador de estado */
  showStatus('Cargando trenes...', 'info');
  console.log('[AvizorCECON v3.2] Mapa OK');
}

/* ========== FUENTES DE TRENES ========== */
async function loadTrains() {
  const RDT = 'https://radardetrenes.com/api/v1/trains';
  // Proxies CORS públicos — se intentan en orden
  const proxies = [
    u => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
    u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
    u => `https://thingproxy.freeboard.io/fetch/${u}`,
    u => u  // directo como último intento
  ];

  for (const proxy of proxies) {
    const url = proxy(RDT);
    try {
      console.log('[Trenes] Probando:', url.substring(0,60)+'...');
      const r = await fetch(url, { signal:AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const json = await r.json();
      const list = json.trains || json.data || json.results || (Array.isArray(json) ? json : []);
      const filtered = list.filter(t => {
        const la = parseFloat(t.lat||t.latitude);
        const lo = parseFloat(t.lng||t.longitude||t.lon);
        return !isNaN(la) && !isNaN(lo) && inSpain(la, lo);
      });
      if (filtered.length > 0) {
        renderTrains(filtered);
        showStatus(`${filtered.length} trenes activos`, 'ok');
        console.log('[Trenes] OK via proxy:', url.substring(0,40));
        return;
      }
    } catch(e) {
      console.warn('[Trenes] falló:', e.message);
    }
  }

  renderDemoTrains();
  showStatus('Red ADIF activa — sin datos trenes tiempo real', 'warn');
}

/* ========== RENDER TRENES ========== */
function getColor(type) {
  if (!type) return '#888';
  const t = type.toUpperCase();
  if (t.match(/AVE|AV\s/))        return '#dc3545';
  if (t.match(/ALVI/))             return '#ff6b35';
  if (t.match(/AVANT/))            return '#e83e8c';
  if (t.match(/ALARIS|ALTARIA/))   return '#fd7e14';
  if (t.match(/MD|MEDIA/))         return '#ffc107';
  if (t.match(/REG/))              return '#28a745';
  if (t.match(/CER|C-\d|R-\d|S-\d/)) return '#17a2b8';
  if (t.match(/FEVE|RODALIES/))    return '#6610f2';
  return '#6c757d';
}

function makeIcon(type) {
  const color = getColor(type);
  const lbl = (type||'TR').substring(0,3).toUpperCase();
  return L.divIcon({
    className:'',
    html:`<div style="background:${color};color:#fff;font-size:9px;font-weight:700;padding:2px 5px;border-radius:3px;border:1px solid rgba(255,255,255,0.25);box-shadow:0 1px 4px rgba(0,0,0,0.6);white-space:nowrap;">${lbl}</div>`,
    iconAnchor:[18,10]
  });
}

function renderTrains(trains) {
  if (!trainLayer) return;
  trainLayer.clearLayers();
  trains.forEach(t => {
    const lat = parseFloat(t.lat||t.latitude);
    const lng = parseFloat(t.lng||t.longitude||t.lon);
    if (isNaN(lat)||isNaN(lng)) return;
    const type  = t.type||t.train_type||t.trainType||'';
    const name  = t.name||t.train_name||t.id||'';
    const orig  = t.origin||t.from||'—';
    const dest  = t.destination||t.to||'—';
    const delay = t.delay!=null ? (t.delay>0 ? `+${t.delay} min` : 'En hora') : '—';
    const color = getColor(type);
    const m = L.marker([lat,lng], {icon:makeIcon(type)});
    m.bindPopup(`
      <div style="font-family:sans-serif;font-size:13px;min-width:190px;">
        <div style="background:${color};color:#fff;padding:5px 9px;border-radius:4px 4px 0 0;font-weight:700;margin:-10px -10px 8px;">
          🚆 ${esc(type||'Tren')} · ${esc(name)}
        </div>
        <b>Origen:</b> ${esc(orig)}<br>
        <b>Destino:</b> ${esc(dest)}<br>
        <b>Retraso:</b> <span style="color:${t.delay>0?'#dc3545':'#28a745'}">${delay}</span>
      </div>`, {maxWidth:260});
    m.addTo(trainLayer);
  });
}

/* Sin datos: mostrar solo estaciones principales como referencia */
function renderDemoTrains() {
  if (!trainLayer) return;
  trainLayer.clearLayers();
  /* Sin datos reales, no pintamos nada — el WMS ADIF ya muestra la red */
}

/* ========== STATUS BADGE ========== */
function showStatus(msg, level) {
  let el = document.getElementById('mapStatus');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mapStatus';
    el.style.cssText = 'position:absolute;bottom:10px;left:10px;z-index:1000;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:600;pointer-events:none;';
    const mc = document.getElementById('mainMap');
    if (mc) mc.appendChild(el);
  }
  const styles = {
    ok:   'background:rgba(40,167,69,0.85);color:#fff;',
    warn: 'background:rgba(255,193,7,0.85);color:#000;',
    info: 'background:rgba(23,162,184,0.85);color:#fff;',
    err:  'background:rgba(220,53,69,0.85);color:#fff;'
  };
  el.style.cssText += styles[level]||styles.info;
  el.textContent = msg;
}

/* ========== PANEL LATERAL ========== */
function openPanel(type) {
  const panel = document.getElementById('sidePanel');
  const title = document.getElementById('panelTitle');
  const body  = document.getElementById('panelBody');
  if (!panel) return;
  const titles = { informes:'📋 Informes', operativa:'📅 Operativa', asistente:'🤖 Asistente IA', feed:'📡 Feed', alertas:'🚨 Alertas' };
  if (title) title.textContent = titles[type]||type;
  if (body) body.innerHTML = type==='alertas'
    ? (Object.values(activeAlerts).length ? Object.values(activeAlerts).map(a=>`<div style="background:rgba(220,53,69,0.1);border:1px solid rgba(220,53,69,0.3);border-radius:5px;padding:10px;margin-bottom:6px;"><b style="color:#ff6b6b">${esc(a.text)}</b><div style="color:rgba(255,255,255,0.4);font-size:11px">${new Date(a.ts).toLocaleTimeString('es-ES')}</div></div>`).join('') : '<div style="text-align:center;padding:40px;color:rgba(255,255,255,0.4)">✅ Sin alertas activas</div>')
    : `<div style="text-align:center;padding:40px;color:rgba(255,255,255,0.4)">Panel <b>${titles[type]||type}</b> en desarrollo</div>`;
  panel.classList.add('open');
}
function closePanel() { const p=document.getElementById('sidePanel'); if(p) p.classList.remove('open'); }
function toggleLayer(n) { console.log('[Layer]',n); }
function esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
