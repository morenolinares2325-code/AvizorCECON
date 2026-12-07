/* ==========================================
   AVIZORCECON — MAP MODULE
   Leaflet + CARTO + Adif WFS + Real-time trains
   v2 — Interpolación + Alertas + Refresco 15s
   ========================================== */

let map = null;
let mapInitialized = false;

// Layers
const layers = {
  lines: null,
  stations: null,
  trains: null,
  incidents: null,
  workshops: null,
  substations: null
};

let trainRefreshTimer  = null;
let interpolationTimer = null;
let pendingEventType   = null;
let feedTab            = 'inforenfe';
let feedData           = { inforenfe: [], infoadif: [], hash: [] };

// Estado de trenes para interpolación y alertas
// { trainId: { lat, lng, prevLat, prevLng, speed, heading,
//              lastUpdate, marker, delay, alerted } }
let trainPositions = {};

// Alertas activas { trainId: { text, ts } }
let activeAlerts = {};

/* ---------- Init ---------- */
function initMap() {
  if (mapInitialized) return;
  mapInitialized = true;

  map = L.map('mainMap', {
    center: [40.416, -3.703],
    zoom: 6,
    zoomControl: false
  });

  L.control.zoom({ position: 'bottomright' }).addTo(map);

  // CARTO Dark Matter tiles (gratuito, sin API key)
  L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/dark-v11/tiles/{z}/{x}/{y}?access_token=pk.eyJ1IjoibW9yZW5vbGluYXJlczIzMjUiLCJhIjoiY214ZG5oZDVpMDVhMjJ5c2JnMHAybHQ1OSJ9.79PnVdbCxPToEjfE2sZ6yQ', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>',
    tileSize: 512,
    zoomOffset: -1,
    maxZoom: 19
  }).addTo(map);

  // ── Red ferroviaria Renfe: GeoJSON via Overpass desde el navegador ──
  loadRedFerroviaria();

  // Grupos de capas
  layers.lines       = L.layerGroup().addTo(map);
  layers.stations    = L.layerGroup().addTo(map);
  layers.trains      = L.layerGroup().addTo(map);
  layers.incidents   = L.layerGroup();   // off por defecto
  layers.workshops   = L.layerGroup();   // off por defecto
  layers.substations = L.layerGroup();   // off por defecto

  loadRealTimeTrains();

  // Refresco cada 15s (antes 30s)
  trainRefreshTimer = setInterval(loadRealTimeTrains, 15000);

  // Interpolación suave cada 1s
  interpolationTimer = setInterval(interpolateTrains, 1000);

  setupLayerToggles();
  map.on('click', onMapClick);

  document.querySelectorAll('.event-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      pendingEventType = pendingEventType === btn.dataset.type ? null : btn.dataset.type;
      document.querySelectorAll('.event-btn').forEach(b => b.classList.remove('selected'));
      if (pendingEventType) btn.classList.add('selected');
    });
  });

  document.getElementById('pkSearchBtn')?.addEventListener('click', searchPK);
  document.getElementById('pkSearch')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') searchPK();
  });

  document.querySelectorAll('.feed-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.feed-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      feedTab = tab.dataset.feed;
      renderFeed();
    });
  });

  loadFeedData();
  setInterval(loadFeedData, 60000);
  loadSavedEvents();
}

/* ==========================================
   TRENES EN TIEMPO REAL
   ========================================== */

async function loadRealTimeTrains() {
  if (!layers.trains) return;
  // Renfe official GTFS-RT endpoints (accesibles desde el browser del usuario)
  await tryGTFSRT();
}

/* Actualiza el estado interno trainPositions con los datos frescos de la API
   y crea/actualiza marcadores en el mapa. */
function updateTrainPositions(trains) {
  const now = Date.now();
  const seen = new Set();

  trains.forEach(t => {
    if (!t.lat || !t.lng) return;
    const id = String(t.train_number || t.circulacion || `${t.lat},${t.lng}`);
    seen.add(id);

    const delay = parseInt(t.delay || t.retraso || 0);
    const existing = trainPositions[id];

    // Calcular velocidad y rumbo a partir del delta de posición
    let speed = 0, heading = 0;
    if (existing) {
      const dtSec = (now - existing.lastUpdate) / 1000;
      if (dtSec > 0) {
        const dLat = t.lat - existing.lat;
        const dLng = t.lng - existing.lng;
        // Metros aproximados
        const dist = Math.sqrt((dLat * 111320) ** 2 + (dLng * 111320 * Math.cos(t.lat * Math.PI / 180)) ** 2);
        speed   = dist / dtSec;          // m/s
        heading = Math.atan2(dLng, dLat); // radianes
      }
    }

    if (existing) {
      // Actualizar datos: guardar posición anterior para interpolación
      trainPositions[id] = {
        ...existing,
        prevLat:    existing.lat,
        prevLng:    existing.lng,
        lat:        t.lat,
        lng:        t.lng,
        speed,
        heading,
        lastUpdate: now,
        delay,
        raw:        t,
        progress:   0   // reinicia interpolación hacia nueva pos
      };
    } else {
      // Tren nuevo: crear marcador
      const marker = createTrainMarker(t, delay);
      marker.addTo(layers.trains);
      trainPositions[id] = {
        prevLat:    t.lat,
        prevLng:    t.lng,
        lat:        t.lat,
        lng:        t.lng,
        speed,
        heading,
        lastUpdate: now,
        delay,
        raw:        t,
        marker,
        alerted:    false,
        progress:   1
      };
    }

    // Actualizar popup y clase del marcador existente
    if (trainPositions[id].marker) {
      updateMarkerStyle(trainPositions[id].marker, t, delay);
    }
  });

  // Actualizar barra live con conteo de trenes activos
  if (typeof updateLiveStatus === 'function') updateLiveStatus(seen.size);

  // Eliminar trenes que ya no están en la respuesta
  Object.keys(trainPositions).forEach(id => {
    if (!seen.has(id)) {
      const p = trainPositions[id];
      if (p.marker) layers.trains.removeLayer(p.marker);
      delete trainPositions[id];
      delete activeAlerts[id];
    }
  });
}

/* Crea un nuevo marcador Leaflet para un tren */
function createTrainMarker(t, delay) {
  const cls  = delayClass(delay);
  const icon = L.divIcon({
    className: `train-marker ${cls}`,
    html: '🚂',
    iconSize:   [22, 22],
    iconAnchor: [11, 11]
  });
  return L.marker([t.lat, t.lng], { icon })
    .bindPopup(trainPopupHtml(t, delay));
}

/* Actualiza la clase CSS y el popup de un marcador existente */
function updateMarkerStyle(marker, t, delay) {
  const cls = delayClass(delay);
  const el  = marker.getElement();
  if (el) {
    const inner = el.querySelector('.train-marker') || el;
    inner.className = `train-marker ${cls}`;
  }
  marker.setPopupContent(trainPopupHtml(t, delay));
}

function delayClass(delay) {
  if (delay > 15) return 'delay-high';
  if (delay > 0)  return 'delay-low';
  return 'on-time';
}

function trainPopupHtml(t, delay) {
  return `
    <div class="popup-title">${esc(t.train_number || t.circulacion || 'Tren')}</div>
    <div class="popup-row"><span class="popup-label">Origen</span><span class="popup-value">${esc(t.origin || t.origen || '-')}</span></div>
    <div class="popup-row"><span class="popup-label">Destino</span><span class="popup-value">${esc(t.destination || t.destino || '-')}</span></div>
    <div class="popup-row"><span class="popup-label">Próx. estación</span><span class="popup-value">${esc(t.nextStation || "-")}</span></div>
    <div class="popup-row"><span class="popup-label">Retraso</span><span class="popup-value ${delay > 0 ? 'text-red' : 'text-green'}">${delay > 0 ? `+${delay} min` : 'En hora'}</span></div>
  `;
}

/* ==========================================
   INTERPOLACIÓN DE POSICIÓN (cada 1 segundo)
   Mueve los marcadores suavemente entre la
   posición anterior y la nueva, usando dead
   reckoning cuando no hay datos frescos.
   ========================================== */

function interpolateTrains() {
  const now = Date.now();

  Object.values(trainPositions).forEach(p => {
    if (!p.marker) return;

    const ageSec = (now - p.lastUpdate) / 1000;

    let iLat, iLng;

    if (p.progress < 1) {
      // Interpolación lineal hacia la posición nueva recibida de la API
      p.progress = Math.min(1, p.progress + (1000 / 15000)); // avanza 1/15 por segundo
      iLat = p.prevLat + (p.lat - p.prevLat) * easeInOut(p.progress);
      iLng = p.prevLng + (p.lng - p.prevLng) * easeInOut(p.progress);
    } else if (ageSec < 60 && p.speed > 0.5) {
      // Dead reckoning: extrapolamos a partir de velocidad + rumbo
      // Máximo 15s de predicción hacia adelante para no alejarnos demasiado
      const dtSec = Math.min(ageSec, 15);
      const dist  = p.speed * dtSec; // metros estimados
      const dLat  = (dist * Math.cos(p.heading)) / 111320;
      const dLng  = (dist * Math.sin(p.heading)) / (111320 * Math.cos(p.lat * Math.PI / 180));
      iLat = p.lat + dLat;
      iLng = p.lng + dLng;
    } else {
      // Sin movimiento estimado — mantener última posición conocida
      iLat = p.lat;
      iLng = p.lng;
    }

    // Mover el marcador Leaflet sin redibujar capa completa
    p.marker.setLatLng([iLat, iLng]);
  });
}

/* Función de suavizado ease-in-out para interpolación */
function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

/* ==========================================
   SISTEMA DE ALERTAS DE TRENES
   ========================================== */

function checkTrainAlerts(trains) {
  trains.forEach(t => {
    if (!t.lat || !t.lng) return;
    const id    = String(t.train_number || t.circulacion || `${t.lat},${t.lng}`);
    const delay = parseInt(t.delay || t.retraso || 0);
    const p     = trainPositions[id];

    // Alerta nueva: tren que supera 15 min de retraso y no estaba alertado
    if (delay > 15 && p && !p.alerted) {
      const trainName = t.train_number || t.circulacion || 'Tren';
      const origin    = t.origin || t.origen || '';
      const dest      = t.destination || t.destino || '';
      const route     = origin && dest ? ` (${origin}→${dest})` : '';

      showTrainAlert(id, `🚨 ${trainName}${route} — Retraso +${delay} min`);
      if (p) p.alerted = true;

      // Pulsar el botón de mapa en el nav
      pulseNavBtn('map');
    }

    // Limpiar alerta si el tren ya recupera puntualidad
    if (delay <= 5 && p && p.alerted) {
      p.alerted = false;
      delete activeAlerts[id];
      updateAlertBadge();
    }
  });
}

/* Muestra una alerta de tren: toast + badge en nav + panel lateral */
function showTrainAlert(trainId, message) {
  activeAlerts[trainId] = { text: message, ts: Date.now() };
  updateAlertBadge();

  // Toast de alerta roja
  showToast(message, 'error');

  // Añadir al panel de alertas del mapa si existe
  const alertPanel = document.getElementById('trainAlertList');
  if (alertPanel) {
    const item = document.createElement('div');
    item.className = 'train-alert-item';
    item.dataset.trainId = trainId;
    item.innerHTML = `
      <span class="alert-icon">🚨</span>
      <span class="alert-text">${esc(message.replace('🚨 ', ''))}</span>
      <span class="alert-time">${new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</span>
    `;
    alertPanel.prepend(item);

    // Mantener máximo 20 alertas visibles
    while (alertPanel.children.length > 20) {
      alertPanel.removeChild(alertPanel.lastChild);
    }

    // Mostrar panel si estaba oculto
    const alertBox = document.getElementById('trainAlertBox');
    if (alertBox) alertBox.style.display = 'block';
  }
}

/* Actualiza el badge de alertas en el botón de nav del mapa */
function updateAlertBadge() {
  const count = Object.keys(activeAlerts).length;
  let badge = document.getElementById('mapAlertBadge');

  if (!badge) {
    const mapBtn = document.querySelector('.nav-btn[data-module="map"]');
    if (mapBtn) {
      badge = document.createElement('span');
      badge.id = 'mapAlertBadge';
      badge.className = 'alert-badge';
      mapBtn.appendChild(badge);
    }
  }

  if (badge) {
    if (count > 0) {
      badge.textContent = count;
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'none';
    }
  }
}

/* Hace parpadear el botón de nav indicado brevemente */
function pulseNavBtn(moduleId) {
  const btn = document.querySelector(`.nav-btn[data-module="${moduleId}"]`);
  if (!btn) return;
  btn.classList.add('pulse-alert');
  setTimeout(() => btn.classList.remove('pulse-alert'), 3000);
}

/* ==========================================
   GTFS-RT FALLBACK
   ========================================== */
async function tryGTFSRT() {
  // ── Fuente principal: RadarDeTrenes API (gratuita, sin API key, CORS abierto) ──
  // https://radardetrenes.com/docs
  let totalLoaded = 0;

  const rdtEndpoints = [
    { url: 'https://radardetrenes.com/api/v1/fleet?type=ld',      label: 'LD/AVE' },
    { url: 'https://radardetrenes.com/api/v1/fleet?type=commuter', label: 'Cercanias' }
  ];

  for (const ep of rdtEndpoints) {
    try {
      const res = await fetch(ep.url, {
        headers: { 'User-Agent': 'AvizorCECON/1.0' },
        signal: AbortSignal.timeout(12000)
      });
      if (!res.ok) { console.warn('[Trenes] RDT', ep.label, res.status); continue; }
      const data = await res.json();
      const trains = (data.trains || []).map(t => ({
        lat:          t.latitude,
        lng:          t.longitude,
        train_number: t.trainCode || t.id,
        label:        t.productName || '',
        delay:        t.delayMinutes || 0,
        origin:       t.originName || '',
        destination:  t.destinationName || '',
        nextStation:  t.nextStationName || '',
        type:         ep.label,
        speed: 0, bearing: 0
      // Solo trenes dentro de la Península Ibérica + Baleares + Canarias
      })).filter(t => t.lat && t.lng &&
          ((t.lat >= 35.5 && t.lat <= 43.8 && t.lng >= -9.5 && t.lng <= 4.5) ||
           (t.lat >= 27.5 && t.lat <= 29.5 && t.lng >= -18.2 && t.lng <= -13.3)));

      if (trains.length > 0) {
        updateTrainPositions(trains);
        checkTrainAlerts(trains);
        totalLoaded += trains.length;
        console.log('[Trenes]', ep.label, ':', trains.length, 'trenes. Actualizado:', data.updatedAt || 'n/d');
      }
    } catch(e) { console.warn('[Trenes] RDT falló', ep.label, e.message); }
  }

  // Fallback GTFS-RT de Renfe si RadarDeTrenes no respondió
  if (totalLoaded === 0) {
    console.warn('[Trenes] RadarDeTrenes sin datos, intentando GTFS-RT Renfe...');
    for (const ep of [
      { url: 'https://gtfsrt.renfe.com/vehicle_positions_LD.json',  label: 'AV/LD/MD' },
      { url: 'https://gtfsrt.renfe.com/vehicle_positions_CER.json', label: 'Cercanias' }
    ]) {
      try {
        const res = await fetch(ep.url, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) continue;
        const data = await res.json();
        const trains = (data.entity || [])
          .filter(e => e.vehicle?.position)
          .map(e => {
            const pos = e.vehicle.position;
            const trip = e.vehicle.trip || {};
            return { lat: pos.latitude, lng: pos.longitude,
              train_number: trip.trip_id || e.id, label: '', delay: 0,
              type: ep.label, speed: pos.speed || 0, bearing: pos.bearing || 0 };
          // Solo trenes dentro de España
          }).filter(t => t.lat && t.lng &&
              ((t.lat >= 35.5 && t.lat <= 43.8 && t.lng >= -9.5 && t.lng <= 4.5) ||
               (t.lat >= 27.5 && t.lat <= 29.5 && t.lng >= -18.2 && t.lng <= -13.3)));
        if (trains.length > 0) {
          updateTrainPositions(trains);
          checkTrainAlerts(trains);
          totalLoaded += trains.length;
          console.log('[Trenes] GTFS-RT', ep.label, trains.length);
        }
      } catch(e) { console.warn('[Trenes] GTFS-RT falló', ep.label, e.message); }
    }
  }

  if (totalLoaded === 0) console.warn('[Trenes] Sin datos. Puede ser horario nocturno o festivo.');
}

/* ==========================================
   ESTACIONES FERROVIARIAS — OpenStreetMap / Overpass API
   ========================================== */
async function loadAdifStations() {
  // ── RadarDeTrenes /api/v1/stations — estaciones con coords reales, sin Overpass ──
  try {
    const res = await fetch('https://radardetrenes.com/api/v1/stations', {
      headers: { 'User-Agent': 'AvizorCECON/1.0' },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error('RDT stations ' + res.status);
    const data = await res.json();
    const stations = data.stations || [];
    if (stations.length === 0) throw new Error('Sin estaciones');

    stations.forEach(st => {
      if (!st.latitude || !st.longitude) return;
      const isMain = st.type === 'long_distance' || st.type === 'high_speed';

      L.circleMarker([st.latitude, st.longitude], {
        radius:      isMain ? 6 : 3.5,
        fillColor:   isMain ? '#ffffff' : '#58a6ff',
        fillOpacity: isMain ? 0.95 : 0.7,
        color:       '#0d1117',
        weight:      1.5
      }).bindPopup(`
        <div class="popup-title">🚉 ${st.name}</div>
        <div class="popup-row"><span class="popup-label">Código</span><span class="popup-value">${st.code}</span></div>
        <div class="popup-row"><span class="popup-label">Tipo</span><span class="popup-value">${st.type || '-'}</span></div>
        ${st.province ? `<div class="popup-row"><span class="popup-label">Provincia</span><span class="popup-value">${st.province}</span></div>` : ''}
        <div class="popup-row"><span class="popup-label">Coord.</span><span class="popup-value">${st.latitude.toFixed(4)}, ${st.longitude.toFixed(4)}</span></div>
      `).addTo(layers.stations);
    });

    console.log('[Estaciones] RadarDeTrenes:', stations.length, 'estaciones');
  } catch(e) {
    console.warn('[Estaciones] RDT falló:', e.message, '— usando fallback');
    loadAdifStationsFallback();
  }
}

function loadAdifStationsFallback() {
  const major = [
    { name: 'Madrid Atocha',           lat: 40.4068, lng: -3.6889 },
    { name: 'Madrid Chamartín',        lat: 40.4719, lng: -3.6827 },
    { name: 'Barcelona Sants',         lat: 41.3796, lng:  2.1407 },
    { name: 'Barcelona Passeig Gràcia',lat: 41.3918, lng:  2.1649 },
    { name: 'Valencia Nord',           lat: 39.4712, lng: -0.3772 },
    { name: 'Sevilla Santa Justa',     lat: 37.3925, lng: -5.9754 },
    { name: 'Zaragoza Delicias',       lat: 41.6553, lng: -0.9044 },
    { name: 'Bilbao Abando',           lat: 43.2563, lng: -2.9224 },
    { name: 'Málaga María Zambrano',   lat: 36.7137, lng: -4.4300 },
    { name: 'Alicante',                lat: 38.3454, lng: -0.4826 },
    { name: 'Córdoba',                 lat: 37.8942, lng: -4.7873 },
    { name: 'Valladolid Campo Grande', lat: 41.6511, lng: -4.7290 },
    { name: 'Salamanca',               lat: 40.9617, lng: -5.6639 },
    { name: 'Murcia del Carmen',       lat: 37.9870, lng: -1.1300 },
    { name: 'Granada',                 lat: 37.1800, lng: -3.6100 },
    { name: 'Vigo Guixar',             lat: 42.2375, lng: -8.7149 },
    { name: 'A Coruña',                lat: 43.3701, lng: -8.3966 },
    { name: 'Santiago de Compostela',  lat: 42.8711, lng: -8.5423 },
    { name: 'Oviedo',                  lat: 43.3617, lng: -5.8505 },
    { name: 'Santander',               lat: 43.4612, lng: -3.8099 },
    { name: 'San Sebastián Amara',     lat: 43.3171, lng: -1.9796 },
    { name: 'Pamplona Miravalles',     lat: 42.8187, lng: -1.6459 },
    { name: 'Toledo',                  lat: 39.8679, lng: -4.0286 },
    { name: 'Albacete Los Llanos',     lat: 38.9958, lng: -1.8614 },
    { name: 'Ciudad Real',             lat: 38.9893, lng: -3.9306 },
    { name: 'Cádiz',                   lat: 36.5329, lng: -6.2932 },
    { name: 'Huelva',                  lat: 37.2683, lng: -6.9472 },
    { name: 'Almería',                 lat: 36.8451, lng: -2.4659 },
    { name: 'Lleida Pirineus',         lat: 41.6162, lng:  0.6227 },
    { name: 'Tarragona',               lat: 41.1194, lng:  1.2502 },
  ];
  major.forEach(s => {
    L.circleMarker([s.lat, s.lng], {
      radius: 6, fillColor: '#ffffff', fillOpacity: 0.9,
      color: '#0d1117', weight: 1.5
    }).bindPopup(`<div class="popup-title">🚉 ${s.name}</div>`).addTo(layers.stations);
  });
}

/* ==========================================
   LÍNEAS FERROVIARIAS — OpenStreetMap / Overpass API
   ========================================== */
async function loadAdifLines() {
  const query = `[out:json][timeout:60];
area["ISO3166-1"="ES"][admin_level=2]->.spain;
(
  way["railway"="rail"](area.spain);
  way["railway"="narrow_gauge"](area.spain);
);
out geom;`;

  function getLineStyle(tags) {
    const maxspeed = parseInt(tags.maxspeed || '0');
    const usage = tags.usage || '';
    if (maxspeed >= 200 || usage === 'high_speed') return { color: '#e53e3e', weight: 3 };
    if (usage === 'main' && maxspeed >= 140)       return { color: '#ed8936', weight: 2.5 };
    if (usage === 'main')                           return { color: '#48bb78', weight: 2 };
    if (tags.service === 'commuter')               return { color: '#63b3ed', weight: 1.5 };
    return { color: '#718096', weight: 1.5 };
  }

  const stMirrors = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.karte.io/api/interpreter',
    'https://overpass.openstreetmap.ru/api/interpreter'
  ];
  let stRes = null;
  for (const m of stMirrors) {
    try {
      stRes = await fetch(m, { method: 'POST', body: 'data=' + encodeURIComponent(query), signal: AbortSignal.timeout(25000) });
      if (stRes.ok) { console.log('[Estaciones] Mirror OK:', m); break; }
    } catch(e) { console.warn('[Estaciones] Mirror falló:', m); }
  }
  try {
    const res = stRes;
    if (!res || !res.ok) throw new Error('Todos los mirrors fallaron');
    const data = await res.json();

    data.elements.forEach(el => {
      if (el.type !== 'way' || !el.geometry) return;
      const coords = el.geometry.map(g => [g.lat, g.lon]);
      if (coords.length < 2) return;
      const tags  = el.tags || {};
      const style = getLineStyle(tags);

      L.polyline(coords, { ...style, opacity: 0.75 }).bindPopup(`
        <div class="popup-title">🛤️ Vía ferroviaria</div>
        ${tags.name ? `<div class="popup-row"><span class="popup-label">Nombre</span><span class="popup-value">${tags.name}</span></div>` : ''}
        ${tags.operator ? `<div class="popup-row"><span class="popup-label">Operador</span><span class="popup-value">${tags.operator}</span></div>` : ''}
        ${tags.maxspeed ? `<div class="popup-row"><span class="popup-label">V. máx.</span><span class="popup-value">${tags.maxspeed} km/h</span></div>` : ''}
        ${tags.gauge ? `<div class="popup-row"><span class="popup-label">Ancho de vía</span><span class="popup-value">${tags.gauge} mm</span></div>` : ''}
      `).addTo(layers.lines);
    });

    console.log('Vías OSM cargadas: ' + data.elements.length);
    addRailwayLegend();
  } catch (e) {
    console.warn('No se pudieron cargar líneas:', e.message);
    loadRailwayLinesFallback();
  }
}

function loadRailwayLinesFallback() {
  // Líneas con puntos intermedios reales siguiendo la geografía
  const lines = [
    // ── AVE ALTA VELOCIDAD (rojo) ──────────────────────────────────────────
    { color:'#e53e3e', w:3, name:'AVE Madrid–Zaragoza–Barcelona', speed:'310 km/h', coords:[
      [40.4068,-3.6889], // Madrid Atocha
      [40.5344,-3.3582], // Guadalajara-Yebes
      [40.8125,-2.9341], // Calatayud aprox
      [41.6553,-0.9044], // Zaragoza Delicias
      [41.5461,-0.3261], // Camp de Tarragona zona
      [41.3240, 1.3521], // Camp de Tarragona
      [41.1194, 1.2502], // Tarragona
      [41.3796, 2.1407], // Barcelona Sants
    ]},
    { color:'#e53e3e', w:3, name:'AVE Madrid–Córdoba–Sevilla', speed:'300 km/h', coords:[
      [40.4068,-3.6889], // Madrid Atocha
      [39.8679,-4.0286], // Toledo aprox
      [39.4653,-3.7016], // Ciudad Real zona
      [38.9893,-3.9306], // Ciudad Real
      [38.6865,-4.1086], // Puertollano
      [37.8942,-4.7873], // Córdoba
      [37.5442,-5.4521], // Sevilla norte aprox
      [37.3925,-5.9754], // Sevilla Santa Justa
    ]},
    { color:'#e53e3e', w:3, name:'AVE Madrid–Valencia', speed:'300 km/h', coords:[
      [40.4068,-3.6889], // Madrid Atocha
      [39.9834,-3.9256], // Cuenca aprox
      [39.6900,-3.3200], // Requena-Utiel
      [39.5361,-0.6253], // Valencia aprox
      [39.4712,-0.3772], // Valencia Nord
    ]},
    { color:'#e53e3e', w:3, name:'AVE Madrid–Málaga', speed:'300 km/h', coords:[
      [40.4068,-3.6889], // Madrid Atocha
      [38.9893,-3.9306], // Ciudad Real
      [38.6865,-4.1086], // Puertollano
      [37.8942,-4.7873], // Córdoba
      [37.3600,-4.9600], // Antequera-Santa Ana
      [37.1800,-3.6100], // Granada (ramal)
      [36.7137,-4.4300], // Málaga
    ]},
    { color:'#e53e3e', w:2.5, name:'AVE Madrid–Valladolid', speed:'250 km/h', coords:[
      [40.4719,-3.6827], // Madrid Chamartín
      [40.6762,-4.1230], // Segovia Guiomar
      [41.6511,-4.7290], // Valladolid Campo Grande
    ]},
    { color:'#e53e3e', w:2.5, name:'AVE Zaragoza–Huesca', speed:'200 km/h', coords:[
      [41.6553,-0.9044], // Zaragoza
      [42.1401,-0.4099], // Huesca
    ]},
    { color:'#e53e3e', w:2.5, name:'AVE Córdoba–Málaga', speed:'250 km/h', coords:[
      [37.8942,-4.7873], // Córdoba
      [37.3600,-4.9600], // Antequera
      [36.7137,-4.4300], // Málaga
    ]},

    // ── LARGA DISTANCIA (naranja) ──────────────────────────────────────────
    { color:'#ed8936', w:2.5, name:'Madrid–Burgos–Bilbao', speed:'200 km/h', coords:[
      [40.4719,-3.6827], // Madrid Chamartín
      [41.3480,-3.6951], // Aranda de Duero
      [42.3439,-3.6967], // Burgos Rosa Manzano
      [42.8471,-2.6719], // Miranda de Ebro
      [43.2563,-2.9224], // Bilbao Abando
    ]},
    { color:'#ed8936', w:2.5, name:'Madrid–León–A Coruña', speed:'200 km/h', coords:[
      [40.4719,-3.6827], // Madrid Chamartín
      [41.6511,-4.7290], // Valladolid
      [42.5985,-5.5671], // León
      [42.8711,-8.5423], // Santiago de Compostela
      [43.3701,-8.3966], // A Coruña
    ]},
    { color:'#ed8936', w:2.5, name:'Madrid–Oviedo–Gijón', speed:'160 km/h', coords:[
      [40.4719,-3.6827], // Madrid Chamartín
      [41.6511,-4.7290], // Valladolid
      [42.5985,-5.5671], // León
      [43.3617,-5.8505], // Oviedo
      [43.5347,-5.6615], // Gijón
    ]},
    { color:'#ed8936', w:2.5, name:'Madrid–San Sebastián', speed:'160 km/h', coords:[
      [40.4719,-3.6827], // Madrid Chamartín
      [42.3439,-3.6967], // Burgos
      [42.8471,-2.6719], // Miranda de Ebro
      [42.8463,-2.1693], // Vitoria-Gasteiz
      [43.3171,-1.9796], // San Sebastián Amara
    ]},
    { color:'#ed8936', w:2, name:'Valladolid–Vigo', speed:'200 km/h', coords:[
      [41.6511,-4.7290], // Valladolid
      [42.2322,-7.8824], // Ourense
      [42.2375,-8.7149], // Vigo Guixar
    ]},
    { color:'#ed8936', w:2, name:'Madrid–Salamanca', speed:'130 km/h', coords:[
      [40.4719,-3.6827], // Madrid Chamartín
      [40.6529,-4.6900], // Ávila
      [40.9617,-5.6639], // Salamanca
    ]},
    { color:'#ed8936', w:2, name:'Zaragoza–Pamplona', speed:'160 km/h', coords:[
      [41.6553,-0.9044], // Zaragoza
      [42.1740,-1.6420], // Tudela
      [42.8187,-1.6459], // Pamplona
    ]},

    // ── CORREDOR MEDITERRÁNEO / REGIONAL (verde) ───────────────────────────
    { color:'#48bb78', w:2, name:'Corredor Mediterráneo Barcelona–Murcia', speed:'200 km/h', coords:[
      [41.3796, 2.1407], // Barcelona Sants
      [41.1194, 1.2502], // Tarragona
      [40.3515, 0.4800], // Castellón de la Plana
      [39.4712,-0.3772], // Valencia Nord
      [39.1807,-0.1056], // Gandía aprox
      [38.6826,-0.4860], // Alicante nord aprox
      [38.3454,-0.4826], // Alicante
      [37.9870,-1.1300], // Murcia
      [37.6008,-0.9926], // Cartagena
    ]},
    { color:'#48bb78', w:2, name:'Sevilla–Cádiz–Huelva', speed:'130 km/h', coords:[
      [37.3925,-5.9754], // Sevilla
      [36.7920,-6.3540], // Jerez de la Frontera
      [36.5329,-6.2932], // Cádiz
    ]},
    { color:'#48bb78', w:2, name:'Sevilla–Huelva', speed:'130 km/h', coords:[
      [37.3925,-5.9754], // Sevilla
      [37.2683,-6.9472], // Huelva
    ]},
    { color:'#48bb78', w:2, name:'Córdoba–Granada–Almería', speed:'130 km/h', coords:[
      [37.8942,-4.7873], // Córdoba
      [37.4300,-4.5600], // Montilla aprox
      [37.1800,-3.6100], // Granada
      [37.0000,-2.9500], // Guadix aprox
      [36.8451,-2.4659], // Almería
    ]},
    { color:'#48bb78', w:2, name:'Barcelona–Girona–frontera', speed:'200 km/h', coords:[
      [41.3796, 2.1407], // Barcelona Sants
      [41.9794, 2.8198], // Girona
      [42.2660, 2.9600], // Figueres-Vilafant
    ]},
    { color:'#48bb78', w:2, name:'Madrid–Toledo', speed:'160 km/h', coords:[
      [40.4068,-3.6889], // Madrid Atocha
      [39.8679,-4.0286], // Toledo
    ]},
    { color:'#48bb78', w:2, name:'Valencia–Alicante–Murcia', speed:'160 km/h', coords:[
      [39.4712,-0.3772], // Valencia
      [38.3454,-0.4826], // Alicante
      [37.9870,-1.1300], // Murcia
    ]},

    // ── CERCANÍAS (azul claro) ─────────────────────────────────────────────
    { color:'#63b3ed', w:1.5, name:'Cercanías Madrid (C-1 Atocha–Alcobendas)', speed:'Cercanías', coords:[
      [40.4068,-3.6889], // Atocha
      [40.4486,-3.6922], // Nuevos Ministerios
      [40.4719,-3.6827], // Chamartín
      [40.5341,-3.6421], // Alcobendas aprox
    ]},
    { color:'#63b3ed', w:1.5, name:'Cercanías Madrid (C-3 Atocha–Aranjuez)', speed:'Cercanías', coords:[
      [40.4068,-3.6889], // Atocha
      [40.3109,-3.7247], // Getafe aprox
      [40.0320,-3.6007], // Aranjuez
    ]},
    { color:'#63b3ed', w:1.5, name:'Cercanías Barcelona (R1 Maçanet–Molins)', speed:'Cercanías', coords:[
      [41.3796, 2.1407], // Sants
      [41.3918, 2.1649], // Passeig Gràcia
      [41.4552, 2.1847], // Sagrera aprox
      [41.5700, 2.4600], // Granollers aprox
    ]},
  ];

  lines.forEach(l => {
    L.polyline(l.coords, { color: l.color, weight: l.w, opacity: 0.82 })
      .bindPopup(`
        <div class="popup-title">🛤️ ${l.name}</div>
        <div class="popup-row"><span class="popup-label">Velocidad</span><span class="popup-value">${l.speed}</span></div>
      `).addTo(layers.lines);
  });

  // Estaciones en cada punto intermedio
  lines.forEach(l => {
    l.coords.forEach(([lat, lng]) => {
      L.circleMarker([lat, lng], {
        radius: 3, fillColor: l.color, fillOpacity: 0.9,
        color: '#0d1117', weight: 1
      }).addTo(layers.stations);
    });
  });

  console.log('Red ferroviaria completa cargada (' + lines.length + ' líneas, modo estático)');
  addRailwayLegend();
}

function addRailwayLegend() {
  if (document.getElementById('railway-legend')) return;
  const legend = L.control({ position: 'bottomleft' });
  legend.onAdd = () => {
    const div = L.DomUtil.create('div', 'railway-legend');
    div.id = 'railway-legend';
    div.innerHTML = `
      <div style="background:rgba(13,17,23,0.9);border:1px solid #30363d;border-radius:6px;padding:8px 12px;font-size:11px;color:#e6edf3;">
        <div style="font-weight:600;margin-bottom:6px;color:#58a6ff;">🛤️ Red Ferroviaria</div>
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;"><span style="display:inline-block;width:24px;height:3px;background:#e53e3e;border-radius:2px;"></span> Alta Velocidad</div>
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;"><span style="display:inline-block;width:24px;height:3px;background:#ed8936;border-radius:2px;"></span> Larga Distancia</div>
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;"><span style="display:inline-block;width:24px;height:3px;background:#48bb78;border-radius:2px;"></span> Regional</div>
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;"><span style="display:inline-block;width:24px;height:3px;background:#63b3ed;border-radius:2px;"></span> Cercanías</div>
        <div style="display:flex;align-items:center;gap:6px;"><span style="display:inline-block;width:24px;height:3px;background:#718096;border-radius:2px;"></span> Convencional</div>
      </div>`;
    return div;
  };
  legend.addTo(map);
}

/* ==========================================
   EVENTOS DEL MAPA (click)
   ========================================== */
async function onMapClick(e) {
  if (!pendingEventType) return;

  const { lat, lng } = e.latlng;
  const type = pendingEventType;
  pendingEventType = null;
  document.querySelectorAll('.event-btn').forEach(b => b.classList.remove('selected'));

  const icons  = { guard:'👮', fire:'🔥', medical:'🚑', accident:'⚠️', custody:'🔒', stop:'🛑' };
  const labels = { guard:'Vigilante', fire:'Incendio', medical:'Médico', accident:'Accidente', custody:'Custodia', stop:'Tren detenido' };

  try {
    await supaFetch('map_events', {
      method: 'POST',
      body: JSON.stringify({
        type, lat, lng,
        label:      labels[type],
        created_by: currentProfile?.user_id,
        created_at: new Date().toISOString()
      })
    });
  } catch {}

  addEventMarker({ type, lat, lng, label: labels[type], icon: icons[type] });

  if (!map.hasLayer(layers.incidents)) {
    map.addLayer(layers.incidents);
    document.getElementById('layerIncidents').checked = true;
  }
}

function addEventMarker({ type, lat, lng, label, icon }) {
  const divIcon = L.divIcon({
    className: 'event-marker',
    html: icon,
    iconSize:   [28, 28],
    iconAnchor: [14, 14]
  });
  L.marker([lat, lng], { icon: divIcon })
    .bindPopup(`<div class="popup-title">${icon} ${label}</div>
      <div class="popup-row"><span class="popup-label">Coord.</span><span class="popup-value">${lat.toFixed(4)}, ${lng.toFixed(4)}</span></div>`)
    .addTo(layers.incidents);
}

async function loadSavedEvents() {
  try {
    const res = await supaFetch('map_events?select=*&order=created_at.desc&limit=100');
    const events = await res.json();
    const icons = { guard:'👮', fire:'🔥', medical:'🚑', accident:'⚠️', custody:'🔒', stop:'🛑' };
    events.forEach(ev => {
      if (ev.lat && ev.lng) {
        addEventMarker({ type: ev.type, lat: ev.lat, lng: ev.lng,
          label: ev.label, icon: icons[ev.type] || '📍' });
      }
    });
  } catch {}
}

/* ==========================================
   TOGGLES DE CAPAS
   ========================================== */
function setupLayerToggles() {
  const toggles = {
    layerLines:       layers.lines,
    layerStations:    layers.stations,
    layerTrains:      layers.trains,
    layerIncidents:   layers.incidents,
    layerWorkshops:   layers.workshops,
    layerSubstations: layers.substations
  };

  Object.entries(toggles).forEach(([id, layer]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => {
      if (el.checked) map.addLayer(layer);
      else map.removeLayer(layer);
    });
  });
}

/* ==========================================
   BÚSQUEDA PK / ESTACIÓN
   ========================================== */
function searchPK() {
  const val = document.getElementById('pkSearch')?.value?.trim();
  if (!val) return;
  let found = false;
  layers.stations.eachLayer(marker => {
    if (found) return;
    const popup = marker.getPopup();
    if (popup && popup.getContent().toLowerCase().includes(val.toLowerCase())) {
      map.setView(marker.getLatLng(), 13);
      marker.openPopup();
      found = true;
    }
  });
  if (!found) showToast(`No se encontró: ${val}`, 'error');
}

/* ==========================================
   TWITTER / X FEED
   ========================================== */
async function loadFeedData() {
  try {
    const res = await supaFetch('feed_cache?select=*&order=tweet_at.desc&limit=30');
    const tweets = await res.json();
    feedData.inforenfe = tweets.filter(t => t.source === 'inforenfe');
    feedData.infoadif  = tweets.filter(t => t.source === 'infoadif');
    feedData.hash      = tweets.filter(t => t.source === 'hash');
    renderFeed();
  } catch {
    renderFeedPlaceholder();
  }
}

function renderFeed() {
  const el = document.getElementById('feedContent');
  if (!el) return;
  const items = feedData[feedTab] || [];
  if (!items.length) {
    el.innerHTML = `<div class="feed-loading">Sin tweets recientes. Configura el Bearer Token de X API en el panel admin para activar el feed en tiempo real.</div>`;
    return;
  }
  el.innerHTML = items.map(t => `
    <div class="feed-item status-${t.severity || 'green'}">
      <span class="feed-time">${formatTime(t.tweet_at)}</span>
      <span class="feed-source">${esc(t.author || '@' + feedTab)}</span>
      <span class="feed-text">${esc(t.text)}</span>
    </div>
  `).join('');
}

function renderFeedPlaceholder() {
  const el = document.getElementById('feedContent');
  if (!el) return;
  el.innerHTML = `
    <div class="feed-item status-yellow">
      <span class="feed-time">${new Date().toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit'})}</span>
      <span class="feed-source">Sistema</span>
      <span class="feed-text">Feed de Twitter/X no configurado. Añade el Bearer Token en el panel de administración.</span>
    </div>
  `;
}

/* ==========================================
   UTILIDADES
   ========================================== */
function formatTime(iso) {
  if (!iso) return '--:--';
  try { return new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }); }
  catch { return '--:--'; }
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}





/* ==========================================
   RED FERROVIARIA — Overpass desde navegador
   Si falla → GeoJSON local de alta calidad
   ========================================== */

let railwayGeoLayer = null;

async function loadRedFerroviaria() {
  // ── RadarDeTrenes /api/v1/lines — 70 líneas con GeoJSON real y colores oficiales ──
  // Sin Overpass, sin esperas, carga inmediata
  try {
    const res = await fetch('https://radardetrenes.com/api/v1/lines', {
      headers: { 'User-Agent': 'AvizorCECON/1.0' },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error('RDT lines ' + res.status);
    const data = await res.json();
    const lines = data.lines || [];
    if (lines.length === 0) throw new Error('Sin líneas');
    renderRDTLines(lines);
    renderAVELines();  // añadir AVE/LD/MD que RDT no incluye
    console.log('[Rail] RadarDeTrenes:', lines.length, 'líneas Cercanías + AVE/LD/MD');
  } catch(e) {
    console.warn('[Rail] RadarDeTrenes falló:', e.message, '— usando GeoJSON local');
    loadRailwayGeoJSON();
    renderAVELines();
  }
}

function renderRDTLines(lines) {
  if (railwayGeoLayer) map.removeLayer(railwayGeoLayer);
  const layerGroup = L.layerGroup();

  lines.forEach(line => {
    const geo = line.geometry;
    if (!geo || !geo.coordinates || geo.coordinates.length < 2) return;

    // RDT devuelve [lng, lat] — Leaflet necesita [lat, lng]
    const coords = geo.coordinates.map(c => [c[1], c[0]]);
    const color  = line.color || '#1E88E5';
    const code   = line.code  || '';
    const name   = line.name  || code;
    const region = line.clusterName || '';

    const polyline = L.polyline(coords, {
      color,
      weight:   3,
      opacity:  0.85,
      lineJoin: 'round',
      lineCap:  'round'
    });

    polyline.bindTooltip(
      `<b>${code}</b> <small>${name}${region ? ' · ' + region : ''}</small>`,
      { sticky: true, className: 'rail-tooltip' }
    );

    layerGroup.addLayer(polyline);
  });

  railwayGeoLayer = layerGroup;
  layerGroup.addTo(map);
}


/* ── Líneas AVE/LD/MD estáticas ── complementan Cercanías de RadarDeTrenes ── */
function renderAVELines() {
  const aveLines = [
    {color:'#e53e3e',w:3,  name:'AVE Madrid–Zaragoza–Barcelona',coords:[[40.4068,-3.6889],[40.5344,-3.3582],[40.8125,-2.9341],[41.6553,-0.9044],[41.3240,1.3521],[41.1194,1.2502],[41.3796,2.1407]]},
    {color:'#e53e3e',w:3,  name:'AVE Madrid–Córdoba–Sevilla',   coords:[[40.4068,-3.6889],[39.8679,-4.0286],[38.9893,-3.9306],[38.6865,-4.1086],[37.8942,-4.7873],[37.5442,-5.4521],[37.3925,-5.9754]]},
    {color:'#e53e3e',w:3,  name:'AVE Madrid–Valencia',          coords:[[40.4068,-3.6889],[39.9834,-3.9256],[39.6900,-3.3200],[39.5361,-0.6253],[39.4712,-0.3772]]},
    {color:'#e53e3e',w:3,  name:'AVE Madrid–Málaga',            coords:[[40.4068,-3.6889],[38.9893,-3.9306],[38.6865,-4.1086],[37.8942,-4.7873],[37.3600,-4.9600],[36.7137,-4.4300]]},
    {color:'#e53e3e',w:2.5,name:'AVE Madrid–Valladolid',        coords:[[40.4719,-3.6827],[40.6762,-4.1230],[41.6511,-4.7290]]},
    {color:'#e53e3e',w:2.5,name:'AVE Zaragoza–Huesca',          coords:[[41.6553,-0.9044],[42.1401,-0.4099]]},
    {color:'#e53e3e',w:2.5,name:'AVE Madrid–Granada',           coords:[[40.4068,-3.6889],[38.9893,-3.9306],[37.8942,-4.7873],[37.3600,-4.9600],[37.1800,-3.6100]]},
    {color:'#e53e3e',w:2.5,name:'AVE Ourense–Santiago–A Coruña',coords:[[42.2322,-7.8824],[42.8711,-8.5423],[43.3701,-8.3966]]},
    {color:'#ed8936',w:2.5,name:'LD Madrid–Burgos–Bilbao',      coords:[[40.4719,-3.6827],[41.3480,-3.6951],[42.3439,-3.6967],[42.8471,-2.6719],[43.2563,-2.9224]]},
    {color:'#ed8936',w:2.5,name:'LD Madrid–León–Santiago',      coords:[[40.4719,-3.6827],[41.6511,-4.7290],[42.5985,-5.5671],[42.8711,-8.5423],[43.3701,-8.3966]]},
    {color:'#ed8936',w:2.5,name:'LD Madrid–Oviedo',             coords:[[40.4719,-3.6827],[41.6511,-4.7290],[42.5985,-5.5671],[43.3617,-5.8505]]},
    {color:'#ed8936',w:2.5,name:'LD Madrid–San Sebastián',      coords:[[40.4719,-3.6827],[42.3439,-3.6967],[42.8471,-2.6719],[43.3171,-1.9796]]},
    {color:'#ed8936',w:2,  name:'LD Valladolid–Vigo',           coords:[[41.6511,-4.7290],[42.2322,-7.8824],[42.2375,-8.7149]]},
    {color:'#ed8936',w:2,  name:'LD Madrid–Salamanca',          coords:[[40.4719,-3.6827],[40.6529,-4.6900],[40.9617,-5.6639]]},
    {color:'#ed8936',w:2,  name:'LD Zaragoza–Pamplona',         coords:[[41.6553,-0.9044],[42.1740,-1.6420],[42.8187,-1.6459]]},
    {color:'#48bb78',w:2,  name:'Corredor Mediterráneo',         coords:[[41.3796,2.1407],[41.1194,1.2502],[40.3515,0.4800],[39.4712,-0.3772],[38.3454,-0.4826],[37.9870,-1.1300]]},
    {color:'#48bb78',w:2,  name:'Barcelona–Girona–Francia',      coords:[[41.3796,2.1407],[41.9794,2.8198],[42.2660,2.9600]]},
    {color:'#48bb78',w:2,  name:'Madrid–Toledo',                 coords:[[40.4068,-3.6889],[39.8679,-4.0286]]},
    {color:'#48bb78',w:2,  name:'Sevilla–Huelva',                coords:[[37.3925,-5.9754],[37.2683,-6.9472]]},
    {color:'#48bb78',w:2,  name:'Sevilla–Cádiz',                 coords:[[37.3925,-5.9754],[36.7920,-6.3540],[36.5329,-6.2932]]},
    {color:'#48bb78',w:2,  name:'Córdoba–Granada–Almería',       coords:[[37.8942,-4.7873],[37.1800,-3.6100],[36.8451,-2.4659]]},
  ];
  aveLines.forEach(line => {
    const pl = L.polyline(line.coords, { color:line.color, weight:line.w, opacity:0.80, lineJoin:'round', lineCap:'round' });
    pl.bindTooltip(`<b>${line.name}</b>`, { sticky:true, className:'rail-tooltip' });
    if (railwayGeoLayer && railwayGeoLayer.addLayer) {
      railwayGeoLayer.addLayer(pl);
    } else {
      pl.addTo(map);
    }
  });
  console.log('[Rail] Líneas AVE/LD/MD estáticas:', aveLines.length);
}

function loadRailwayGeoJSON() {
  fetch('assets/data/red-ferroviaria.geojson?v=20261207a')
    .then(r => r.json())
    .then(geojson => {
      if (railwayGeoLayer) map.removeLayer(railwayGeoLayer);
      railwayGeoLayer = L.geoJSON(geojson, {
        style: f => {
          const t = f.properties.tipo;
          return {
            color:   t === 'AVE' ? '#e53935' : t === 'Larga Distancia' ? '#FF8C00' : t === 'Media Distancia' ? '#43A047' : '#1565C0',
            weight:  t === 'AVE' ? 4 : 2.5,
            opacity: 0.85
          };
        },
        onEachFeature: (f, layer) => {
          layer.bindTooltip(`<b>${f.properties.name}</b><small> · ${f.properties.tipo}</small>`, {
            sticky: true, className: 'rail-tooltip'
          });
        }
      }).addTo(map);
    })
    .catch(e => console.error('[Rail] GeoJSON local falló:', e));
}
