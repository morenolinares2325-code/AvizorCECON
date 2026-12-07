/* ==========================================
   AVIZORCECON — MAP MODULE v3.3
   Leaflet + OpenRailwayMap + RadarDeTrenes
   ========================================== */
'use strict';

let map = null;
let mapInitialized = false;
let trainLayer = null;
let refreshTimer = null;
let activeAlerts = {};

const SPAIN = { minLat:35.5,maxLat:43.9,minLng:-9.5,maxLng:4.4 };
const CANARIAS = { minLat:27.4,maxLat:29.6,minLng:-18.3,maxLng:-13.2 };
function inSpain(la,lo){
  return (la>=SPAIN.minLat&&la<=SPAIN.maxLat&&lo>=SPAIN.minLng&&lo<=SPAIN.maxLng)
      || (la>=CANARIAS.minLat&&la<=CANARIAS.maxLat&&lo>=CANARIAS.minLng&&lo<=CANARIAS.maxLng);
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

  /* OpenRailwayMap — líneas ferroviarias con CORS abierto */
  L.tileLayer('https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png', {
    subdomains: 'abc',
    maxZoom: 19,
    opacity: 0.8,
    attribution: '© OpenRailwayMap'
  }).addTo(map);

  trainLayer = L.layerGroup().addTo(map);

  loadTrains();
  refreshTimer = setInterval(loadTrains, 30000);
  showStatus('Cargando trenes...','info');
  console.log('[AvizorCECON v3.3] Mapa OK — OpenRailwayMap + RadarDeTrenes');
}

/* ========== TRENES ========== */
async function loadTrains() {
  const RDT = 'https://radardetrenes.com/api/v1/trains';
  const proxies = [
    `https://corsproxy.io/?url=${encodeURIComponent(RDT)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(RDT)}`,
    `https://thingproxy.freeboard.io/fetch/${RDT}`,
    RDT
  ];

  for (const url of proxies) {
    try {
      console.log('[Trenes] →', url.substring(0,55));
      const r = await fetch(url, { signal:AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('HTTP '+r.status);
      const json = await r.json();
      const list = json.trains||json.data||json.results||(Array.isArray(json)?json:[]);
      const ok = list.filter(t=>{
        const la=parseFloat(t.lat||t.latitude), lo=parseFloat(t.lng||t.longitude||t.lon);
        return !isNaN(la)&&!isNaN(lo)&&inSpain(la,lo);
      });
      if(ok.length>0){ renderTrains(ok); showStatus(`${ok.length} trenes activos`,'ok'); return; }
    } catch(e){ console.warn('[Trenes] falló:',e.message); }
  }
  showStatus('Líneas ferroviarias activas — sin trenes TR','warn');
}

/* ========== RENDER ========== */
function col(type){
  if(!type) return '#888';
  const t=type.toUpperCase();
  if(/AVE|AV\s/.test(t))  return '#dc3545';
  if(/ALVI/.test(t))       return '#ff6b35';
  if(/AVANT/.test(t))      return '#e83e8c';
  if(/MD|MEDIA/.test(t))   return '#ffc107';
  if(/REG/.test(t))        return '#28a745';
  if(/CER|C-\d|R-\d|S-\d/.test(t)) return '#17a2b8';
  return '#6c757d';
}

function mkIcon(type){
  const c=col(type), lbl=(type||'TR').substring(0,3).toUpperCase();
  return L.divIcon({
    className:'',
    html:`<div style="background:${c};color:#fff;font-size:9px;font-weight:700;padding:2px 5px;border-radius:3px;border:1px solid rgba(255,255,255,0.25);box-shadow:0 1px 4px rgba(0,0,0,0.6);white-space:nowrap;">${lbl}</div>`,
    iconAnchor:[18,10]
  });
}

function renderTrains(trains){
  if(!trainLayer) return;
  trainLayer.clearLayers();
  trains.forEach(t=>{
    const la=parseFloat(t.lat||t.latitude), lo=parseFloat(t.lng||t.longitude||t.lon);
    if(isNaN(la)||isNaN(lo)) return;
    const type=t.type||t.train_type||'', name=t.name||t.train_name||t.id||'';
    const orig=t.origin||t.from||'—', dest=t.destination||t.to||'—';
    const delay=t.delay!=null?(t.delay>0?`+${t.delay} min`:'En hora'):'—';
    const c=col(type);
    L.marker([la,lo],{icon:mkIcon(type)})
      .bindPopup(`<div style="font-family:sans-serif;font-size:13px;min-width:190px;">
        <div style="background:${c};color:#fff;padding:5px 9px;border-radius:4px 4px 0 0;font-weight:700;margin:-10px -10px 8px;">🚆 ${esc(type||'Tren')} · ${esc(name)}</div>
        <b>Origen:</b> ${esc(orig)}<br><b>Destino:</b> ${esc(dest)}<br>
        <b>Retraso:</b> <span style="color:${t.delay>0?'#dc3545':'#28a745'}">${delay}</span>
      </div>`,{maxWidth:260})
      .addTo(trainLayer);
  });
}

/* ========== STATUS ========== */
function showStatus(msg,level){
  let el=document.getElementById('mapStatus');
  if(!el){
    el=document.createElement('div');
    el.id='mapStatus';
    el.style.cssText='position:absolute;bottom:10px;left:10px;z-index:1000;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:600;pointer-events:none;';
    const mc=document.getElementById('mainMap');
    if(mc) mc.appendChild(el);
  }
  const s={ok:'background:rgba(40,167,69,0.9);color:#fff;',warn:'background:rgba(255,193,7,0.9);color:#000;',info:'background:rgba(23,162,184,0.9);color:#fff;',err:'background:rgba(220,53,69,0.9);color:#fff;'};
  el.style.cssText='position:absolute;bottom:10px;left:10px;z-index:1000;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:600;pointer-events:none;'+(s[level]||s.info);
  el.textContent=msg;
}

/* ========== PANEL ========== */
function openPanel(type){
  const panel=document.getElementById('sidePanel');
  const title=document.getElementById('panelTitle');
  const body=document.getElementById('panelBody');
  if(!panel) return;
  const titles={informes:'📋 Informes',operativa:'📅 Operativa',asistente:'🤖 Asistente IA',feed:'📡 Feed',alertas:'🚨 Alertas'};
  if(title) title.textContent=titles[type]||type;
  if(body) body.innerHTML=type==='alertas'
    ?(Object.values(activeAlerts).length?Object.values(activeAlerts).map(a=>`<div style="background:rgba(220,53,69,0.1);border:1px solid rgba(220,53,69,0.3);border-radius:5px;padding:10px;margin-bottom:6px;"><b style="color:#ff6b6b">${esc(a.text)}</b><div style="color:rgba(255,255,255,0.4);font-size:11px">${new Date(a.ts).toLocaleTimeString('es-ES')}</div></div>`).join(''):'<div style="text-align:center;padding:40px;color:rgba(255,255,255,0.4)">✅ Sin alertas activas</div>')
    :`<div style="text-align:center;padding:40px;color:rgba(255,255,255,0.4)">Panel <b>${titles[type]||type}</b> en desarrollo</div>`;
  panel.classList.add('open');
}
function closePanel(){ const p=document.getElementById('sidePanel'); if(p) p.classList.remove('open'); }
function toggleLayer(n){ console.log('[Layer]',n); }
function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
