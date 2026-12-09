/* ==========================================
   AVIZORCECON — MAP MODULE v3.4
   RadarDeTrenes API real (/fleet, /lines) + OpenRailwayMap
   ========================================== */
'use strict';

let map = null;
let mapInitialized = false;
let trainLayer = null;
let lineLayer = null;
let refreshTimer = null;
let activeAlerts = {};

const SPAIN = { minLat:35.5, maxLat:43.9, minLng:-9.5, maxLng:4.4 };
const CANARIAS = { minLat:27.4, maxLat:29.6, minLng:-18.3, maxLng:-13.2 };
function inSpain(la,lo){
  return (la>=SPAIN.minLat&&la<=SPAIN.maxLat&&lo>=SPAIN.minLng&&lo<=SPAIN.maxLng)
      || (la>=CANARIAS.minLat&&la<=CANARIAS.maxLat&&lo>=CANARIAS.minLng&&lo<=CANARIAS.maxLng);
}

const RDT_BASE = 'https://radardetrenes.com/api/v1';
const RDT_HEADERS = { 'Accept': 'application/json' };

/* ========== INIT ========== */
function initMap() {
  if (mapInitialized) return;
  mapInitialized = true;

  map = L.map('mainMap', { center:[40.4,-3.7], zoom:6, zoomControl:true, attributionControl:false });

  L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/dark-v11/tiles/{z}/{x}/{y}?access_token={accessToken}', {
    tileSize:512, zoomOffset:-1, maxZoom:18,
    accessToken:'pk.eyJ1IjoibW9yZW5vbGluYXJlczIzMjUiLCJhIjoiY214ZG5oZDVpMDVhMjJ5c2JnMHAybHQ1OSJ9.79PnVdbCxPToEjfE2sZ6yQ'
  }).addTo(map);

  /* Backbone AVE/LD — OpenRailwayMap (geometría real OSM) */
  L.tileLayer('https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png', {
    subdomains:'abc', maxZoom:19, opacity:0.6, attribution:'© OpenRailwayMap'
  }).addTo(map);

  lineLayer = L.layerGroup().addTo(map);
  trainLayer = L.layerGroup().addTo(map);

  loadLines();           // una vez, no cambian
  loadFleet();
  refreshTimer = setInterval(loadFleet, 20000); // la API se actualiza cada ~20s

  showStatus('Cargando...', 'info');
  console.log('[AvizorCECON v3.4] Mapa iniciado');
}

/* ========== LÍNEAS DE CERCANÍAS (geometría real GeoJSON) ========== */
async function loadLines() {
  try {
    const r = await fetch(`${RDT_BASE}/lines`, { headers: RDT_HEADERS, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    const lines = json.lines || [];
    if (!lines.length) throw new Error('Sin líneas');

    lineLayer.clearLayers();
    lines.forEach(line => {
      if (!line.geometry) return;
      const color = line.color ? ('#' + line.color.replace('#','')) : '#17a2b8';
      try {
        L.geoJSON(line.geometry, {
          style: { color, weight: 3, opacity: 0.85 }
        }).bindTooltip(`${line.code || ''} ${line.name || ''}`.trim(), { sticky:true })
          .addTo(lineLayer);
      } catch(e) { console.warn('[Líneas] geometría inválida en', line.code, e.message); }
    });
    console.log('[Líneas] OK —', lines.length, 'líneas de Cercanías cargadas con geometría real');
  } catch(e) {
    console.warn('[Líneas] RadarDeTrenes falló:', e.message, '— solo queda backbone OpenRailwayMap');
  }
}

/* ========== FLOTA EN TIEMPO REAL ========== */
async function loadFleet() {
  try {
    const r = await fetch(`${RDT_BASE}/fleet?type=all`, { headers: RDT_HEADERS, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    const trains = (json.trains || []).filter(t =>
      typeof t.latitude === 'number' && typeof t.longitude === 'number' &&
      inSpain(t.latitude, t.longitude)
    );
    renderTrains(trains);
    showStatus(`${trains.length} trenes activos`, trains.length ? 'ok' : 'warn');
    console.log('[Flota] OK —', trains.length, 'trenes en España (de', json.count, 'totales)');
  } catch(e) {
    console.warn('[Flota] Error:', e.message);
    showStatus('Sin conexión a flota en vivo', 'err');
  }
}

/* ========== RENDER TRENES ========== */
function col(t){
  if (t.productColor) return '#' + t.productColor.replace('#','');
  const p = (t.productCategory||t.productName||t.type||'').toUpperCase();
  if (/AVE/.test(p))        return '#dc3545';
  if (/ALVIA/.test(p))      return '#ff6b35';
  if (/AVANT/.test(p))      return '#e83e8c';
  if (/MD|MEDIA/.test(p))   return '#ffc107';
  if (/REG/.test(p))        return '#28a745';
  if (/COMMUTER|CER|ROD/.test(p)) return '#17a2b8';
  return '#6c757d';
}

function label(t){
  return (t.productCode || t.trainCode || t.line || 'TR').toString().substring(0,4).toUpperCase();
}

function mkIcon(t){
  const c = col(t), lbl = label(t);
  return L.divIcon({
    className:'',
    html:`<div style="background:${c};color:#fff;font-size:9px;font-weight:700;padding:2px 5px;border-radius:3px;border:1px solid rgba(255,255,255,0.25);box-shadow:0 1px 4px rgba(0,0,0,0.6);white-space:nowrap;">${lbl}</div>`,
    iconAnchor:[18,10]
  });
}

function renderTrains(trains){
  if (!trainLayer) return;
  trainLayer.clearLayers();
  trains.forEach(t => {
    const c = col(t);
    const delayTxt = t.delayMinutes != null
      ? (t.delayMinutes > 0 ? `+${t.delayMinutes} min` : 'En hora')
      : '—';
    L.marker([t.latitude, t.longitude], { icon: mkIcon(t) })
      .bindPopup(`<div style="font-family:sans-serif;font-size:13px;min-width:200px;">
        <div style="background:${c};color:#fff;padding:5px 9px;border-radius:4px 4px 0 0;font-weight:700;margin:-10px -10px 8px;">
          🚆 ${esc(t.productName||t.productCategory||'Tren')} ${esc(t.trainCode||'')}
        </div>
        <b>Origen:</b> ${esc(t.originName||t.originCode||'—')}<br>
        <b>Destino:</b> ${esc(t.destinationName||t.destinationCode||'—')}<br>
        <b>Próxima parada:</b> ${esc(t.nextStationName||t.nextStationCode||'—')}<br>
        <b>Retraso:</b> <span style="color:${t.delayMinutes>0?'#dc3545':'#28a745'}">${delayTxt}</span>
      </div>`, { maxWidth:270 })
      .addTo(trainLayer);
  });
}

/* ========== STATUS ========== */
function showStatus(msg, level){
  let el = document.getElementById('mapStatus');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mapStatus';
    const mc = document.getElementById('mainMap');
    if (mc) mc.appendChild(el);
  }
  const styles = {
    ok:   'background:rgba(40,167,69,0.9);color:#fff;',
    warn: 'background:rgba(255,193,7,0.9);color:#000;',
    info: 'background:rgba(23,162,184,0.9);color:#fff;',
    err:  'background:rgba(220,53,69,0.9);color:#fff;'
  };
  el.style.cssText = 'position:absolute;bottom:10px;left:10px;z-index:1000;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:600;pointer-events:none;' + (styles[level]||styles.info);
  el.textContent = msg;
}

/* ========== PANEL LATERAL ========== */
function openPanel(type){
  const panel=document.getElementById('sidePanel');
  const title=document.getElementById('panelTitle');
  const body=document.getElementById('panelBody');
  if (!panel) return;
  const titles={informes:'📋 Informes',operativa:'📅 Operativa',asistente:'🤖 Asistente IA',feed:'📡 Feed',alertas:'🚨 Alertas'};
  if (title) title.textContent = titles[type]||type;
  if (body) body.innerHTML = type==='alertas'
    ? (Object.values(activeAlerts).length
        ? Object.values(activeAlerts).map(a=>`<div style="background:rgba(220,53,69,0.1);border:1px solid rgba(220,53,69,0.3);border-radius:5px;padding:10px;margin-bottom:6px;"><b style="color:#ff6b6b">${esc(a.text)}</b><div style="color:rgba(255,255,255,0.4);font-size:11px">${new Date(a.ts).toLocaleTimeString('es-ES')}</div></div>`).join('')
        : '<div style="text-align:center;padding:40px;color:rgba(255,255,255,0.4)">✅ Sin alertas activas</div>')
    : `<div style="text-align:center;padding:40px;color:rgba(255,255,255,0.4)">Panel <b>${titles[type]||type}</b> en desarrollo</div>`;
  panel.classList.add('open');
}
function closePanel(){ const p=document.getElementById('sidePanel'); if(p) p.classList.remove('open'); }
function toggleLayer(n){
  if (n==='lines' && lineLayer) { map.hasLayer(lineLayer) ? map.removeLayer(lineLayer) : lineLayer.addTo(map); }
  if (n==='trains' && trainLayer) { map.hasLayer(trainLayer) ? map.removeLayer(trainLayer) : trainLayer.addTo(map); }
  console.log('[Layer]', n);
}
function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
