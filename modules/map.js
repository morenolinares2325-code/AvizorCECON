/* ==========================================
   AVIZORCECON — MAP MODULE v12.6
   Estaciones + interpolacion suave + lineas mas claras
   ========================================== */
'use strict';

let map = null;
let mapInitialized = false;
let baseTileLayer = null;
let trainLayer = null;
let lineLayer = null;
let aveLayer = null;
let mdLayer = null;
let stationLayer = null;
let pkLayer = null;
let routeLayer = null;
let refreshTimer = null;
let interpTimer = null;
let eventsTimer = null;
let activeAlerts = {};
const drawnCorridors = new Set();  // corredores LD ya dibujados (cache de sesion)
let routeQueue = [];
let routeQueueRunning = false;

/* Eventos marcados a mano en el mapa, instalaciones y buscador */
let eventLayer = null;
let instalacionesLayer = null;
let instalacionesOsmLayer = null; // talleres/naves/subestaciones reales, de OpenStreetMap (bbox)
let INSTALACIONES = [];
let selectedEventType = null;
let placingInstalacion = false;
let pendingInstalacionLatLng = null;
let STATIONS = [];
const STATION_MARKERS = new Map(); // code -> marker Leaflet

const SPAIN = { minLat:35.5, maxLat:43.9, minLng:-9.5, maxLng:4.4 };
const CANARIAS = { minLat:27.4, maxLat:29.6, minLng:-18.3, maxLng:-13.2 };
function inSpain(la,lo){
  return (la>=SPAIN.minLat&&la<=SPAIN.maxLat&&lo>=SPAIN.minLng&&lo<=SPAIN.maxLng)
      || (la>=CANARIAS.minLat&&la<=CANARIAS.maxLat&&lo>=CANARIAS.minLng&&lo<=CANARIAS.maxLng);
}

/* Distancia entre dos puntos [lat,lng] en km (formula de haversine). Se usa
   para detectar saltos de GPS disparatados (ver updateTrains). */
function haversineKm(a, b){
  const R = 6371;
  const dLat = (b[0]-a[0]) * Math.PI/180;
  const dLon = (b[1]-a[1]) * Math.PI/180;
  const lat1 = a[0]*Math.PI/180, lat2 = b[0]*Math.PI/180;
  const h = Math.sin(dLat/2)**2 + Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLon/2)**2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}

const RDT_BASE = 'https://radardetrenes.com/api/v1';
const RDT_HEADERS = { 'Accept': 'application/json' };

/* Estado de interpolacion: id -> {marker, from:[lat,lng], to:[lat,lng], t0, dur} */
const trainStates = new Map();
let clusterTickCounter = 0;
const FLEET_INTERVAL = 20000;
const ALERTS_INTERVAL = 60000; // avisos Renfe/Adif se refrescan cada 60s
const EVENTS_INTERVAL = 15000; // eventos marcados a mano por cualquier operador
let alertsTimer = null;
let currentPanelFilter = 'all';
let currentZoneFilter = 'all';

/* ========== INIT ========== */
/* ========== ESTILO VISUAL DEL MAPA (Mapbox) ==========
   El token de Mapbox es el mismo para todos los estilos, solo cambia el
   nombre del estilo en la URL. Se guarda la eleccion en localStorage para
   que se mantenga entre sesiones. */
const MAPBOX_TOKEN = 'pk.eyJ1IjoibW9yZW5vbGluYXJlczIzMjUiLCJhIjoiY214ZG5oZDVpMDVhMjJ5c2JnMHAybHQ1OSJ9.79PnVdbCxPToEjfE2sZ6yQ';
const MAP_STYLE_KEY = 'avizor_map_style';
const MAP_STYLES = {
  dark:      { label: 'Oscuro (por defecto)',   style: 'dark-v11' },
  light:     { label: 'Claro',                  style: 'light-v11' },
  streets:   { label: 'Calles',                 style: 'streets-v12' },
  navday:    { label: 'Navegación (día)',       style: 'navigation-day-v1' },
  navnight:  { label: 'Navegación (noche)',     style: 'navigation-night-v1' },
  outdoors:  { label: 'Relieve / terreno',      style: 'outdoors-v12' },
  satellite: { label: 'Satélite (foto real)',   style: 'satellite-v9' },
  satstreets:{ label: 'Satélite + calles',      style: 'satellite-streets-v12' }
};
function mapboxStyleUrl(key){
  const s = (MAP_STYLES[key] || MAP_STYLES.dark).style;
  return `https://api.mapbox.com/styles/v1/mapbox/${s}/tiles/{z}/{x}/{y}?access_token={accessToken}`;
}
function getMapStylePref(){
  const v = localStorage.getItem(MAP_STYLE_KEY);
  return MAP_STYLES[v] ? v : 'dark';
}
function setMapStyle(key){
  if (!MAP_STYLES[key] || !map) return;
  localStorage.setItem(MAP_STYLE_KEY, key);
  if (baseTileLayer) map.removeLayer(baseTileLayer);
  baseTileLayer = L.tileLayer(mapboxStyleUrl(key), {
    tileSize:512, zoomOffset:-1, maxZoom:18, accessToken: MAPBOX_TOKEN
  }).addTo(map);
  // El fondo va siempre detras de todo lo demas (lineas, trenes, eventos...)
  baseTileLayer.bringToBack();
}
/* <select> nativo del navegador: es el desplegable mas sencillo y fiable
   que hay, el propio navegador se encarga de abrirlo/posicionarlo, no
   depende de ningun CSS personalizado ni de calculos de posicion. */
function wireMapStylePicker(){
  const sel = document.getElementById('mapStyleSelect');
  if (!sel) return;
  sel.innerHTML = Object.keys(MAP_STYLES).map(key =>
    `<option value="${key}">${MAP_STYLES[key].label}</option>`
  ).join('');
  sel.value = getMapStylePref();
  sel.addEventListener('change', () => setMapStyle(sel.value));
}

function initMap() {
  if (mapInitialized) return;
  mapInitialized = true;

  map = L.map('mainMap', { center:[40.4,-3.7], zoom:6, zoomControl:true, attributionControl:false });

  /* Panes propios con z-index fijo: asi el orden de dibujo NO depende de
     que carga de datos (red estatica local vs API de Cercanias) termine
     antes - antes se usaba el mismo pane para todo y ganaba quien
     respondiera primero, dejando a veces Media Distancia por encima de
     Cercanias. Ahora el orden queda fijado siempre: AVE < Media/Larga
     Distancia < Cercanias. */
  map.createPane('paneAve');       map.getPane('paneAve').style.zIndex = 391;
  map.createPane('paneMd');        map.getPane('paneMd').style.zIndex = 392;
  map.createPane('paneCercanias'); map.getPane('paneCercanias').style.zIndex = 393;

  baseTileLayer = L.tileLayer(mapboxStyleUrl(getMapStylePref()), {
    tileSize:512, zoomOffset:-1, maxZoom:18,
    accessToken: MAPBOX_TOKEN
  }).addTo(map);

  /* Sin capa de fondo OpenRailwayMap: generaba ruido visual (numeros de
     velocidad maxima, metro mezclado). El mapa base de Mapbox ya da
     contexto de calles/ciudades; las lineas reales de Cercanias y los
     trenes se ven limpios encima. */

  routeLayer = L.layerGroup().addTo(map);
  // Orden de dibujo: AVE y Media/Larga Distancia primero (mas "de fondo"),
  // Cercanias despues para que tenga preferencia visual donde coincida con
  // tramos de Media Distancia (comparten via fisica cerca de las ciudades).
  aveLayer = L.layerGroup().addTo(map);
  mdLayer = L.layerGroup().addTo(map);
  lineLayer = L.layerGroup().addTo(map);
  stationLayer = L.layerGroup().addTo(map);
  pkLayer = L.layerGroup(); // capa de hitos PK (IGN): apagada por defecto, se activa desde el panel
  eventLayer = L.layerGroup().addTo(map); // eventos marcados a mano (policia, averia, etc.): siempre visible, ya no tiene checkbox propio
  instalacionesLayer = L.layerGroup(); // talleres/naves/subestaciones: apagada por defecto
  instalacionesOsmLayer = L.layerGroup();
  trainLayer = L.markerClusterGroup({
    maxClusterRadius: 65,
    disableClusteringAtZoom: 15,
    spiderfyOnMaxZoom: false,
    showCoverageOnHover: false,
    iconCreateFunction: cl => L.divIcon({
      html: `<div style="background:#0d6efd;color:#fff;font-size:12px;font-weight:700;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid rgba(255,255,255,0.4);box-shadow:0 1px 4px rgba(0,0,0,0.6);">${cl.getChildCount()}</div>`,
      className: '', iconSize: [30, 30]
    })
  }).addTo(map);

  loadLines();
  loadStaticNetwork();
  loadStations();
  loadFleet();
  loadAlerts();
  loadMapEvents();
  loadInstalaciones();
  refreshTimer = setInterval(loadFleet, FLEET_INTERVAL);
  alertsTimer = setInterval(loadAlerts, ALERTS_INTERVAL);
  // Antes loadMapEvents() solo se llamaba una vez al cargar la pagina:
  // si un operador marcaba un evento, el resto no lo veia hasta
  // recargar. Ahora se refresca igual que la flota/avisos.
  eventsTimer = setInterval(loadMapEvents, EVENTS_INTERVAL);
  interpTimer = setInterval(tickInterpolation, 100); // 10 fps de interpolacion

  wireLayerToggles();
  wireMapStylePicker();
  wireAlertsPanel();
  initEventTypeCustomizations();
  renderEventButtons();
  wireInstalacionesUI();
  wireEventIconSize();
  wireMapSearch();
  map.on('moveend zoomend', schedulePKReload);
  map.on('moveend zoomend', scheduleInstalacionesOSMReload);
  map.on('zoomend', renderStations);
  // FALLO CORREGIDO (circulos de agrupacion de trenes con numero
  // incorrecto justo al hacer zoom): el refresco periodico de clusters
  // durante la interpolacion (ver tickInterpolation) ayuda, pero puede
  // quedarse hasta ~300ms desfasado. Para que el numero sea siempre
  // correcto justo en el instante en que el usuario deja de hacer zoom
  // (que es cuando de verdad se fija en el circulo), se fuerza aqui un
  // refresco completo e incondicional del arbol de clusters nada mas
  // terminar el gesto de zoom/desplazamiento.
  map.on('zoomend moveend', () => { if (trainLayer && trainLayer.refreshClusters) trainLayer.refreshClusters(); });
  map.on('click', onMapClickForPlacement);
  showStatus('Cargando...', 'info');
  console.log('[AvizorCECON v12.6] Mapa iniciado');
}

/* ========== LÍNEAS (geometría real, mas gruesas y opacas para destacar sobre ORM) ========== */
async function loadLines() {
  try {
    const r = await fetch(`${RDT_BASE}/lines`, { headers: RDT_HEADERS, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    const lines = json.lines || [];
    if (!lines.length) throw new Error('Sin líneas');

    lineLayer.clearLayers();
    // Excepcion de color: la C5 de Madrid viene de la API en amarillo
    // (#FECB00), casi igual que el ambar de Media Distancia -> se fuerza
    // a verde para poder distinguirlas en el mapa.
    const COLOR_OVERRIDES = [
      { code: 'C5', clusterName: 'Madrid', color: '#2ecc71' }
    ];
    lines.forEach(line => {
      if (!line.geometry) return;
      const override = COLOR_OVERRIDES.find(o => o.code === line.code && o.clusterName === line.clusterName);
      const color = override ? override.color
        : (line.color ? ('#' + line.color.replace('#','')) : '#17a2b8');
      try {
        L.geoJSON(line.geometry, {
          pane: 'paneCercanias',
          style: { color, weight: 4, opacity: 1 }
        }).bindTooltip(`${line.code || ''} ${line.name || ''}`.trim(), { sticky:true })
          .addTo(lineLayer);
      } catch(e) { console.warn('[Líneas] geometría inválida en', line.code, e.message); }
    });
  } catch(e) {
    console.warn('[Líneas] RadarDeTrenes falló:', e.message);
  }
}

/* ========== RED FIJA DE ALTA VELOCIDAD Y MEDIA/LARGA DISTANCIA (OpenStreetMap) ==========
   A diferencia de las lineas de Cercanias (que vienen completas de RadarDeTrenes),
   RadarDeTrenes solo da el trazado de un tren de Larga Distancia cuando ese tren
   esta circulando. Para tener la red completa y seleccionable (como el mapa de
   Adif), se carga una vez un GeoJSON estatico exportado de OpenStreetMap. */
async function loadStaticNetwork() {
  await loadNetworkFile('assets/data/ave-network.geojson', aveLayer, '#dc3545', 'Alta Velocidad', 'paneAve');
  await loadNetworkFile('assets/data/md-network.geojson', mdLayer, '#f0a500', 'Media/Larga Distancia', 'paneMd');
}

async function loadNetworkFile(url, layer, color, label, paneName) {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const geo = await r.json();
    layer.clearLayers();
    L.geoJSON(geo, { pane: paneName, style: { color, weight: 3, opacity: 0.85 } }).addTo(layer);
  } catch(e) {
    console.warn(`[Red ${label}] no disponible:`, e.message);
  }
}

/* ========== INCIDENCIAS Y NOTICIAS EN TIEMPO REAL (Renfe/Adif) ==========
   Antes esta zona mostraba un feed de tweets que nunca llegaba a cargar
   (no habia ningun codigo detras). Ahora se usan los avisos oficiales de
   Renfe/Adif (cancelaciones, incidencias, obras) de RadarDeTrenes, que
   se muestran en el panel lateral desplegable (ver wireAlertsPanel). */
const SEEN_ALERTS_KEY = 'avizor_seen_alert_ids';
function loadSeenAlertIds(){
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_ALERTS_KEY) || '[]')); }
  catch(e) { return new Set(); }
}
let seenAlertIds = loadSeenAlertIds();

/* Momento en que AvizorCECON detecta por primera vez cada aviso (clave:
   id del aviso). FALLO CORREGIDO: antes se ordenaba "mas reciente primero"
   usando activeFrom o, si faltaba, la hora de salida programada del tren
   afectado — pero esa hora puede ser mas tarde en el dia (ej. un tren que
   sale a las 17:00 aunque ahora sean las 11:17) y no indica en absoluto
   cuando se comunico el aviso. Eso hacia que avisos mas antiguos (de un
   tren con salida tardia) aparecieran por delante de avisos mas nuevos
   (de un tren con salida mas temprana). Lo unico fiable que tenemos es
   el instante en que esta app vio el aviso por primera vez (se consulta
   cada 60s), asi que se guarda aqui y es lo que manda para el orden. */
const ALERT_SEEN_AT_KEY = 'avizor_alert_seen_at';
function loadAlertSeenAt(){
  try { return JSON.parse(localStorage.getItem(ALERT_SEEN_AT_KEY) || '{}'); }
  catch(e) { return {}; }
}
function saveAlertSeenAt(){
  try { localStorage.setItem(ALERT_SEEN_AT_KEY, JSON.stringify(alertSeenAt)); } catch(e) {}
}
let alertSeenAt = loadAlertSeenAt();

/* Se llama al abrir el panel (o nada mas verlo abierto con avisos nuevos):
   da por "vistos" todos los avisos activos ahora mismo y apaga los avisos
   visuales (parpadeo de la campana / borde rojo del panel). */
function markAlertsAsSeen(){
  seenAlertIds = new Set(Object.keys(activeAlerts));
  try { localStorage.setItem(SEEN_ALERTS_KEY, JSON.stringify([...seenAlertIds])); } catch(e) {}
  document.getElementById('alertsFab')?.classList.remove('pulse-new');
  document.getElementById('sidePanel')?.classList.remove('flash-new');
}

async function loadAlerts() {
  try {
    const r = await fetch(`${RDT_BASE}/alerts?scope=network`, { headers: RDT_HEADERS, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    const items = json.items || [];
    // Registrar la primera vez que vemos cada aviso (ver ALERT_SEEN_AT_KEY
    // arriba): esto es lo que decide el orden "mas nuevo primero", no la
    // hora de salida del tren ni activeFrom.
    let seenAtChanged = false;
    items.forEach(it => {
      if (it.id && !alertSeenAt[it.id]) { alertSeenAt[it.id] = Date.now(); seenAtChanged = true; }
    });
    // Algunos avisos (sobre todo "obras") llevan activos desde hace meses:
    // se descartan aqui para que el panel no se llene de ruido antiguo.
    // Antes se usaba "desde las 00:00 de hoy", pero eso dejaba fuera avisos
    // de ayer que siguen siendo relevantes (p.ej. un ascensor averiado desde
    // ayer por la tarde) y vaciaba zonas enteras (Norte) sin avisos nuevos
    // justo hoy aunque sigan activos. Se usa una ventana movil de 48h.
    const corte = Date.now() - 48 * 3600 * 1000;
    const recientes = items.filter(it => getAlertTime(it) >= corte);
    const nuevos = recientes.filter(it => it.id && !seenAlertIds.has(it.id));
    activeAlerts = {};
    recientes.forEach(it => { if (it.id) activeAlerts[it.id] = it; });
    // Limpieza: se olvida el "primer visto" de avisos que ya no estan
    // activos, para que el mapa guardado en localStorage no crezca sin fin.
    const idsActivos = new Set(recientes.map(it => it.id).filter(Boolean));
    Object.keys(alertSeenAt).forEach(id => { if (!idsActivos.has(id)) { delete alertSeenAt[id]; seenAtChanged = true; } });
    if (seenAtChanged) saveAlertSeenAt();
    updateAlertsFab();
    const panelAbierto = document.getElementById('sidePanel')?.classList.contains('open');
    if (panelAbierto) renderAlertsPanel();

    if (nuevos.length > 0) {
      if (panelAbierto) {
        // El panel ya esta abierto: se avisa con un borde rojo
        // parpadeante unos segundos en vez de con la campana.
        const panel = document.getElementById('sidePanel');
        if (panel) {
          panel.classList.remove('flash-new'); void panel.offsetWidth; // reinicia la animacion si ya estaba
          panel.classList.add('flash-new');
          setTimeout(() => panel.classList.remove('flash-new'), 4500);
        }
        markAlertsAsSeen();
      } else {
        // Panel cerrado: la campana parpadea hasta que se abra.
        document.getElementById('alertsFab')?.classList.add('pulse-new');
      }
    }
  } catch(e) {
    console.warn('[Incidencias] Error:', e.message);
  }
}

function updateAlertsFab() {
  const badge = document.getElementById('alertsFabBadge');
  if (!badge) return;
  const n = Object.keys(activeAlerts).length;
  if (n > 0) { badge.textContent = n > 99 ? '99+' : n; badge.style.display = 'flex'; }
  else { badge.style.display = 'none'; }
}

/* ========== ESTACIONES ==========
   Con todo el pais a la vista hay miles de estaciones: un icono
   grande para cada una seria una "sopa" ilegible, asi que de lejos
   se ven como puntos pequenos (como antes). Al acercar el zoom lo
   suficiente para distinguirlas una a una, se cambian por un icono
   que se reconoce de un vistazo como estacion (🚉), igual que ya se
   hace con los iconos de instalaciones. */
const STATION_ICON_MIN_ZOOM = 11;
let stationIconMode = null; // null = aun no dibujado; true/false = modo actual

async function loadStations() {
  try {
    const r = await fetch(`${RDT_BASE}/stations?type=all`, { headers: RDT_HEADERS, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    const stations = (json.stations || []).filter(s =>
      typeof s.latitude === 'number' && typeof s.longitude === 'number' && inSpain(s.latitude, s.longitude)
    );
    STATIONS = stations;
    stationIconMode = null;
    renderStations();
  } catch(e) {
    console.warn('[Estaciones] Error:', e.message);
  }
}

function renderStations(){
  if (!STATIONS.length) return;
  const useIcon = map.getZoom() >= STATION_ICON_MIN_ZOOM;
  if (useIcon === stationIconMode) return; // ya esta en el modo correcto, no redibujar
  stationIconMode = useIcon;

  STATION_MARKERS.clear();
  stationLayer.clearLayers();
  STATIONS.forEach(s => {
    const marker = useIcon
      ? L.marker([s.latitude, s.longitude], {
          icon: L.divIcon({
            html: `<div style="width:14px;height:14px;border-radius:50%;border:3px solid #fff;background:#1a1f29;box-shadow:0 1px 2px rgba(0,0,0,.6)"></div>`,
            className: '', iconSize: [20,20], iconAnchor:[10,10]
          })
        })
      : L.circleMarker([s.latitude, s.longitude], {
          radius: 3, color:'#cfd8dc', weight:1, fillColor:'#1a1f29', fillOpacity:0.9
        });
    marker.bindTooltip(s.name || s.code, { direction:'top', offset:[0,-4] }).addTo(stationLayer);
    marker.on('click', () => marker.bindPopup(buildStationPopup(s), { maxWidth: 300 }).openPopup());
    STATION_MARKERS.set(s.code, marker);
  });
}

/* ========== FLOTA EN TIEMPO REAL CON INTERPOLACIÓN ========== */
async function loadFleet() {
  try {
    const r = await fetch(`${RDT_BASE}/fleet?type=all`, { headers: RDT_HEADERS, signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    const trains = (json.trains || []).filter(t =>
      typeof t.latitude === 'number' && typeof t.longitude === 'number' && inSpain(t.latitude, t.longitude)
    );

    // Completa (no sustituye) con el feed OFICIAL de Renfe de posiciones de
    // Cercanias/Rodalies (gtfsrt.renfe.com/vehicle_positions.json, gratis y
    // sin clave). RadarDeTrenes sigue siendo la fuente base de TODO (es la
    // unica que trae AVE/Larga/Media Distancia); el oficial de Renfe solo
    // se usa para anadir algun tren de Cercanias que RadarDeTrenes no haya
    // traido en este refresco — si ya esta, no se duplica.
    const extra = await loadCercaniasOficialExtra(trains);
    if (extra.length) trains.push(...extra);

    // Igual que con Cercanias, pero con el feed oficial de Renfe de Larga
    // Distancia/AVE (flotaLD.json) — RadarDeTrenes sigue siendo la base;
    // esto solo rellena huecos cuando RadarDeTrenes no trae un tren que
    // el feed oficial de Renfe si tiene en ese momento.
    const extraLD = await loadLargaDistanciaOficialExtra(trains);
    if (extraLD.length) trains.push(...extraLD);

    updateTrains(trains);
    showStatus(`${trains.length} trenes activos`, trains.length ? 'ok' : 'warn');
    if (window.updateLiveStatus) updateLiveStatus(trains.length);
  } catch(e) {
    console.warn('[Flota] Error:', e.message);
    showStatus('Sin conexión a flota en vivo', 'err');
    if (window.updateLiveStatus) updateLiveStatus(0);
  }
}

/* Mira el feed oficial de Renfe (Cercanias/Rodalies) y devuelve SOLO los
   trenes que aparezcan ahi y no esten ya en "trains" (lista de RadarDeTrenes)
   a menos de ~300m — para rellenar huecos sin duplicar. Si el feed oficial
   falla o no responde, no pasa nada: RadarDeTrenes sigue funcionando igual
   que siempre, esto es un añadido, nunca un reemplazo. */
async function loadCercaniasOficialExtra(trains){
  try {
    const r = await fetch('https://gtfsrt.renfe.com/vehicle_positions.json', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    const entidades = Array.isArray(data.entity) ? data.entity : [];
    const extra = [];
    entidades.forEach(ent => {
      const veh = ent.vehicle;
      const pos = veh && veh.position;
      if (!pos || typeof pos.latitude !== 'number' || typeof pos.longitude !== 'number') return;
      if (!inSpain(pos.latitude, pos.longitude)) return;
      const yaEsta = trains.some(t => haversineKm([t.latitude, t.longitude], [pos.latitude, pos.longitude]) < 0.3);
      if (yaEsta) return; // RadarDeTrenes ya trae este tren, no se duplica
      const etiqueta = (veh.vehicle && (veh.vehicle.label || veh.vehicle.id)) || ent.id || 'Cercanías';
      const codigo = String(etiqueta).split('-')[0] || etiqueta;
      // El GTFS-RT oficial de Renfe suele traer en "label"/"id" el numero
      // fisico de la unidad/material (ej. "465-045"), no solo la linea. Se
      // guardaba solo la primera parte (antes del guion) como "codigo" y el
      // resto se perdia: ahora se conserva la etiqueta completa como numero
      // de material para poder mostrarla junto al numero de circulacion.
      extra.push({
        id: 'rt_' + (ent.id || codigo),
        trainCode: codigo,
        materialNumber: String(etiqueta).replace(/^0+/, '') || undefined,
        productCategory: 'CERC',
        productName: 'Cercanías',
        latitude: pos.latitude,
        longitude: pos.longitude,
        speedKmh: typeof pos.speed === 'number' ? Math.round(pos.speed * 3.6) : undefined,
        delayMinutes: null,
        fuenteOficialRenfe: true
      });
    });
    return extra;
  } catch(e) {
    console.warn('[Flota] Feed oficial de Renfe (Cercanías) no disponible ahora mismo:', e.message);
    return [];
  }
}

/* Igual que loadCercaniasOficialExtra pero para el feed oficial de Renfe
   de Larga Distancia/AVE (tiempo-real.largorecorrido.renfe.com). Misma
   logica: solo anade trenes que no esten ya en "trains" a menos de 300m,
   nunca sustituye ni duplica, y si falla no afecta a nada mas. */
async function loadLargaDistanciaOficialExtra(trains){
  try {
    const r = await fetch('https://tiempo-real.largorecorrido.renfe.com/renfe-visor/flotaLD.json', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    const lista = Array.isArray(data.trenes) ? data.trenes : [];
    const extra = [];
    lista.forEach(tr => {
      const lat = tr.latitud, lon = tr.longitud;
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      if (!inSpain(lat, lon)) return;
      const yaEsta = trains.some(t => haversineKm([t.latitude, t.longitude], [lat, lon]) < 0.3);
      if (yaEsta) return; // RadarDeTrenes ya trae este tren, no se duplica
      const codigo = tr.codComercial || tr.mat || 'LD';
      const retraso = parseInt(tr.ultRetraso, 10);
      // "mat" en el feed oficial de Renfe es el numero de material/UT (ej.
      // "100002", "465045"). Antes solo se usaba como respaldo del numero
      // de circulacion si faltaba codComercial, y se perdia en cuanto
      // ambos campos venian juntos (el caso normal). Se guarda aparte para
      // poder mostrarlo junto al numero de circulacion en la ficha del tren.
      extra.push({
        id: 'ld_' + codigo,
        trainCode: String(codigo),
        materialNumber: tr.mat ? String(tr.mat) : undefined,
        productCategory: 'LD',
        productName: 'Larga Distancia',
        originCode: tr.codOrigen,
        destinationCode: tr.codDestino,
        nextStationCode: tr.codEstSig,
        latitude: lat,
        longitude: lon,
        delayMinutes: Number.isFinite(retraso) ? retraso : null,
        fuenteOficialRenfe: true
      });
    });
    return extra;
  } catch(e) {
    console.warn('[Flota] Feed oficial de Renfe (Larga Distancia) no disponible ahora mismo:', e.message);
    return [];
  }
}

/* Familia/color/alerta del tren: lo único que de verdad obliga a rehacer
   el icono entero. No incluye rumbo ni velocidad (eso cambia casi en cada
   refresco de un tren en movimiento, y rehacer el icono entero por eso es
   lo que rompia el popup abierto — ver mas abajo). */
function trainVisSig(t){
  const alerta = (t.delayMinutes != null && t.delayMinutes >= 15) ? 1 : 0;
  return trainFamily(t) + '|' + col(t) + '|' + alerta;
}

/* Actualiza destinos de interpolación en vez de redibujar de golpe */
function updateTrains(trains) {
  const seen = new Set();
  const now = performance.now();

  trains.forEach(t => {
    const id = t.id || t.trainCode;
    if (!id) return;
    seen.add(id);
    // La API da la posicion GPS cruda (t.latitude/t.longitude) y, cuando el
    // map-matching ha tenido exito, tambien una posicion "encajada" a la via
    // real (t.snapped.lat/lon) que es mas fiable: el GPS crudo puede tener
    // ruido/deriva (tuneles, curvas, doble via) y hacia que el tren pareciera
    // ir "flotando" fuera de la via. Si hay snapped la usamos; si no, el GPS.
    const hasSnapped = t.snapped && typeof t.snapped.lat === 'number' && typeof t.snapped.lon === 'number';
    const newPos = hasSnapped ? [t.snapped.lat, t.snapped.lon] : [t.latitude, t.longitude];

    // (El trazado de Larga Distancia ya no se dibuja tren a tren: se usa la
    // red fija de Alta Velocidad / Media Distancia cargada en loadStaticNetwork)

    const sig = trainSignature(t);
    const visSig = trainVisSig(t);
    const bearing = (t.snapped && typeof t.snapped.bearing === 'number') ? Math.round(t.snapped.bearing) : null;

    let st = trainStates.get(id);
    if (!st) {
      // Tren nuevo: aparece directamente en su posición, sin interpolar desde 0,0
      const marker = L.marker(newPos, { icon: mkIcon(t) });
      marker.bindTooltip(`${esc(t.productCategory||t.productName||'')} ${esc(t.trainCode||'')}${typeof t.speedKmh==='number' ? ' · '+Math.round(t.speedKmh)+' km/h' : ''}`, { direction:'top', offset:[0,-34] });
      // Pincha para ver su info en el panel FIJO (no en un popup atado al
      // marcador — ver nota en trainVisSig/renderTrainInfoCard de por que).
      // 'click' por si acaso, pero sobre todo 'mousedown': el tren se mueve
      // sin parar (10 veces por segundo, ver tickInterpolation), asi que si
      // se espera a que el click se complete (pulsar Y soltar en el mismo
      // sitio) un tren rapido ya se ha desplazado para cuando sueltas el
      // raton y el navegador no cuenta eso como click -> habia que probar
      // varias veces. Con mousedown reacciona ya al primer toque, antes de
      // que la posicion cambie.
      marker.on('click mousedown', () => { selectedTrainId = id; renderTrainInfoCard(); });
      marker.addTo(trainLayer);
      trainStates.set(id, { marker, from:newPos, to:newPos, t0:now, dur:FLEET_INTERVAL, data:t, sig, visSig, bearing });
    } else {
      const curPos = st.marker.getLatLng();
      const fromPos = [curPos.lat, curPos.lng];

      // Filtro de saltos de GPS disparatados: si la nueva posicion implica
      // una velocidad que ningun tren real puede alcanzar (varios cientos
      // de km/h de golpe), es casi seguro un fallo puntual del dato (GPS
      // con ruido o un map-matching erroneo), no que el tren haya volado
      // ahi — eso es lo que se veia como trenes "en el aire" o fuera de
      // via. En vez de saltar a esa posicion mala, se ignora este dato de
      // posicion (se sigue donde estaba) y se espera al siguiente refresco,
      // que casi siempre ya viene corregido.
      const saltoKm = haversineKm(fromPos, newPos);
      const velImplicitaKmh = saltoKm / (FLEET_INTERVAL / 3600000);
      const saltoRaro = saltoKm > 0.3 && velImplicitaKmh > 350;

      if (!saltoRaro) {
        st.from = fromPos;
        st.to = newPos;
        st.t0 = now;
        st.dur = FLEET_INTERVAL;
      } else {
        console.warn(`[Flota] Salto de posicion ignorado en ${id}: ${saltoKm.toFixed(1)} km en ${FLEET_INTERVAL/1000}s (≈${Math.round(velImplicitaKmh)} km/h)`);
      }
      st.data = t;

      // El icono solo se rehace si cambia el tipo/color/alerta del tren
      // (algo raro) — evita tirar y rehacer el DOM del icono en cada
      // refresco de un tren en movimiento, que era costoso y provocaba
      // el "parpadeo" original.
      if (visSig !== st.visSig) {
        st.marker.setIcon(mkIcon(t));
        st.visSig = visSig;
      } else if (bearing !== st.bearing) {
        // Solo cambia el rumbo: rota la flechita existente sin tocar el
        // resto del icono (cero parpadeo).
        const el = st.marker.getElement && st.marker.getElement();
        const ring = el && el.querySelector('.tren-rumbo-ring');
        if (ring && bearing != null) ring.style.transform = `rotate(${bearing}deg)`;
      }
      st.bearing = bearing;

      if (sig !== st.sig) {
        st.marker.setTooltipContent(`${esc(t.productCategory||t.productName||'')} ${esc(t.trainCode||'')}${typeof t.speedKmh==='number' ? ' · '+Math.round(t.speedKmh)+' km/h' : ''}`);
        st.sig = sig;
      }
    }
  });

  // Elimina trenes que ya no están en la flota
  for (const [id, st] of trainStates) {
    if (!seen.has(id)) {
      trainLayer.removeLayer(st.marker);
      trainStates.delete(id);
      if (selectedTrainId === id) selectedTrainId = null;
    }
  }

  // El panel fijo de info (si hay un tren seleccionado) se refresca aquí,
  // con los datos que acaban de llegar — NO sigue al tren por el mapa,
  // así que no hay nada que pueda desincronizarse o quedar invisible.
  renderTrainInfoCard();
}


/* ========== PANEL FIJO DE INFO DEL TREN SELECCIONADO ==========
   A propósito no es un popup de Leaflet enganchado al marcador: un tren
   en movimiento cambia de icono/posición constantemente, y un popup
   atado a él se desincroniza con esos cambios (se queda invisible o
   parpadea). Este panel vive fijo en la esquina del mapa; solo cambia
   su contenido cuando llegan datos nuevos del tren seleccionado. */
let selectedTrainId = null;

function renderTrainInfoCard(){
  const card = document.getElementById('trainInfoCard');
  if (!card) return;
  if (!selectedTrainId) { card.style.display = 'none'; card.innerHTML = ''; return; }
  const st = trainStates.get(selectedTrainId);
  if (!st) { selectedTrainId = null; card.style.display = 'none'; card.innerHTML = ''; return; }
  card.innerHTML = buildTrainInfoCardHTML(st.data);
  card.style.display = 'block';
}

function closeTrainInfoCard(){
  selectedTrainId = null;
  renderTrainInfoCard();
}
window.closeTrainInfoCard = closeTrainInfoCard;

/* Numero de material/UT (ej. "100-007", "121-020"). CONFIRMADO en los
   datos reales de RadarDeTrenes (fuente principal de la flota): el campo
   es "rollingStock", una lista de codigos (normalmente uno, pero puede
   traer dos si el tren circula en composicion doble/UT acopladas). Esta
   disponible para AVE/Avlo, Alvia/Larga Distancia y Media Distancia —
   NO esta disponible para Cercanias (RadarDeTrenes no lo publica para
   ese tipo de servicio, y el feed oficial de Renfe que podria rellenar
   ese hueco esta bloqueado por CORS desde el navegador, ver
   loadCercaniasOficialExtra). Se dejan tambien otros nombres de campo
   por si cambia la API, pero sin inventar nada si no viene el dato. */
function formatMaterialNum(raw){
  const s = String(raw).trim();
  if (/^\d{6}$/.test(s)) return s.slice(0,3) + '-' + s.slice(3);
  return s;
}
function materialNumberOf(t){
  if (Array.isArray(t.rollingStock) && t.rollingStock.length) {
    return t.rollingStock.map(formatMaterialNum).join(' + ');
  }
  return t.materialNumber || t.vehicleNumber || t.unitNumber || t.rollingStockNumber
    || t.equipmentNumber || t.formationId || t.mat || null;
}

function buildTrainInfoCardHTML(t){
  const c = col(t);
  const delayTxt = t.delayMinutes != null ? (t.delayMinutes > 0 ? `+${t.delayMinutes} min` : 'En hora') : '—';
  const velTxt = typeof t.speedKmh === 'number' ? `${Math.round(t.speedKmh)} km/h` : '—';
  const matNum = materialNumberOf(t);
  return `
    <div class="train-info-card-head" style="background:${c}">
      <span>🚆 ${esc(t.productName||t.productCategory||'Tren')} ${esc(t.trainCode||'')}${matNum ? ` <span class="train-info-card-mat">· Material ${esc(String(matNum))}</span>` : ''}</span>
      <button class="train-info-card-close" onclick="closeTrainInfoCard()" title="Cerrar">✕</button>
    </div>
    <div class="train-info-card-body">
      <div><b>Origen:</b> ${esc(t.originName||t.originCode||'—')}</div>
      <div><b>Destino:</b> ${esc(t.destinationName||t.destinationCode||'—')}</div>
      <div><b>Próxima parada:</b> ${esc(t.nextStationName||t.nextStationCode||'—')}</div>
      <div><b>Velocidad:</b> ${velTxt}</div>
      <div><b>Retraso:</b> <span style="color:${t.delayMinutes>0?'#dc3545':'#28a745'}">${delayTxt}</span></div>
      ${matNum ? '' : `<div class="hint" style="margin-top:4px">Número de material no disponible para este tren${(t.productCategory||'').toUpperCase()==='CERC' ? ' (Cercanías no publica este dato en la fuente actual)' : ' en la fuente de datos actual'}.</div>`}
    </div>`;
}

/* Se ejecuta cada 100ms: mueve cada marcador un poquito hacia su destino */
function tickInterpolation() {
  const now = performance.now();
  const movidos = [];
  trainStates.forEach(st => {
    const elapsed = now - st.t0;
    let frac = elapsed / st.dur;
    if (frac > 1) frac = 1;
    // easing suave (ease-out) para que no se note el "parón" al llegar
    const eased = 1 - Math.pow(1 - frac, 2);
    const lat = st.from[0] + (st.to[0] - st.from[0]) * eased;
    const lng = st.from[1] + (st.to[1] - st.from[1]) * eased;
    st.marker.setLatLng([lat, lng]);
    movidos.push(st.marker);
  });
  // FALLO CORREGIDO: Leaflet.markercluster NO recalcula el arbol interno
  // de clusters solo porque un marcador se mueva con setLatLng (solo lo
  // hacia al anadir/quitar un marcador). Como los trenes se mueven 10
  // veces por segundo via interpolacion sin avisar nunca al grupo de
  // clusters, el arbol se iba quedando con las posiciones antiguas: por
  // eso un circulo podia decir "4" y al hacer zoom (que fuerza a
  // Leaflet.markercluster a repartir de nuevo los marcadores en clusters
  // usando ese arbol desfasado) solo aparecia 1 circulacion. Se llama a
  // refreshClusters() para que el recuento y la posicion de cada circulo
  // cuadren siempre con la realidad. No se llama en cada tick (10/seg)
  // para no sobrecargar con cientos de trenes a la vez: basta con unas
  // pocas veces por segundo para que vaya siempre al dia.
  clusterTickCounter++;
  if (clusterTickCounter >= 3 && movidos.length && trainLayer && trainLayer.refreshClusters) {
    clusterTickCounter = 0;
    trainLayer.refreshClusters(movidos);
  }
}

/* ========== RENDER HELPERS ========== */
function col(t){
  // NOTA: no usar t.productColor de la API — solo trae 4 valores para toda
  // la flota (morado para MD y LD por igual, azul marino para alta
  // velocidad, rojo para cercanias), lo que aplanaba nuestra leyenda de 6
  // colores por categoria. Clasificamos por el codigo real de categoria
  // que manda la API (AV, AVLO, AV-MD, LD, MD, CERC), confirmado en vivo.
  const cat  = (t.productCategory||'').toUpperCase();
  const name = (t.productName||'').toUpperCase();
  if (cat === 'AV' || cat === 'AVLO')        return '#8e44ad'; // Alta Velocidad / Avlo -> morado
  if (cat === 'AV-MD' || /AVANT/.test(name)) return '#e83e8c'; // Avant -> rosa
  if (cat === 'LD')                          return '#ff6b35'; // Alvia / Euromed / Intercity -> naranja
  if (cat === 'MD')                          return '#ff6b35'; // Media Distancia / Regional Express -> naranja
  if (cat === 'CERC')                        return '#dc3545'; // Cercanias -> rojo
  // Respaldo por coincidencia de texto libre, por si la API cambia los codigos
  const p = (cat + ' ' + name + ' ' + (t.type||'')).toUpperCase();
  if (/AVE/.test(p))        return '#8e44ad';
  if (/ALVIA/.test(p))      return '#ff6b35';
  if (/AVANT/.test(p))      return '#e83e8c';
  if (/MD|MEDIA/.test(p))   return '#ff6b35';
  if (/REG/.test(p))        return '#ff6b35';
  if (/COMMUTER|CER|ROD/.test(p)) return '#dc3545';
  return '#6c757d';
}
function label(t){ return (t.productCode || t.trainCode || t.line || 'TR').toString().substring(0,4).toUpperCase(); }

/* Familia de silueta segun el tipo de tren (idea aportada por el usuario):
   alta velocidad (morro aerodinamico), media/regional (cabina interurbana)
   o cercanias (unidad urbana con pantografo). El color de cada marcador
   sigue usando col(t), para no romper la leyenda "Tipo de tren" ya
   existente (AVE rojo, Alvia naranja, Avant rosa, MD amarillo, Regional
   verde, Cercanías cian) — solo cambia el dibujo, no el color. */
function trainFamily(t){
  // Mismo criterio que col(): clasificar primero por el codigo real de
  // categoria de la API (antes solo se miraba productCategory a secas,
  // que nunca contiene "AVE"/"ALVIA"/"AVANT" como subcadena y dejaba casi
  // toda la flota de alta velocidad con la silueta de media distancia).
  const cat = (t.productCategory||'').toUpperCase();
  if (cat === 'CERC') return 'CER';
  if (cat === 'AV' || cat === 'AVLO' || cat === 'AV-MD' || cat === 'LD') return 'ALTA';
  if (cat === 'MD') return 'MD';
  const p = (cat + ' ' + (t.productName||'') + ' ' + (t.type||'')).toUpperCase();
  if (/COMMUTER|CER|ROD/.test(p)) return 'CER';
  if (/AVE|ALVIA|AVANT/.test(p))  return 'ALTA';
  return 'MD';
}

/* Aclara (amt>0) u oscurece (amt<0) un color hex, para el borde/relleno
   interior del pin sin tener que mantener una paleta aparte por tipo. */
function shade(hex, amt){
  let c = String(hex||'#6c757d').replace('#','');
  if (c.length === 3) c = c.split('').map(x=>x+x).join('');
  const num = parseInt(c, 16) || 0;
  let r=(num>>16)&255, g=(num>>8)&255, b=num&255;
  const adj = v => Math.max(0, Math.min(255, Math.round(amt>0 ? v+(255-v)*amt : v+v*amt)));
  r=adj(r); g=adj(g); b=adj(b);
  return '#' + [r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
}

function trainSvgInner(family, acc){
  if (family === 'ALTA') return `
    <path d="M16 25 L17.5 14 C18.5 10.5 27.5 10.5 28.5 14 L30 25 Z" fill="#ffffff"/>
    <path d="M18 18 L28 18 L27 14 C25.5 12.5 20.5 12.5 19 14 Z" fill="${acc}"/>
    <path d="M16.5 22 L29.5 22" stroke="${acc}" stroke-width="1.5"/>
    <circle cx="19" cy="23.5" r="1.2" fill="#facc15"/>
    <circle cx="27" cy="23.5" r="1.2" fill="#facc15"/>`;
  if (family === 'CER') return `
    <path d="M20 11.5 L23 9 L26 11.5" fill="none" stroke="#ffffff" stroke-width="1.3" stroke-linecap="round"/>
    <line x1="20.5" y1="9" x2="25.5" y2="9" stroke="#ffffff" stroke-width="1.3" stroke-linecap="round"/>
    <rect x="16" y="12" width="14" height="13" rx="2" fill="#ffffff"/>
    <rect x="18" y="14" width="4.3" height="5" rx="0.7" fill="${acc}"/>
    <rect x="23.7" y="14" width="4.3" height="5" rx="0.7" fill="${acc}"/>
    <rect x="17" y="20.5" width="12" height="2.2" fill="${acc}"/>
    <circle cx="19" cy="23.6" r="1.1" fill="#fef08a"/>
    <circle cx="27" cy="23.6" r="1.1" fill="#fef08a"/>`;
  return `
    <rect x="16" y="12" width="14" height="13" rx="2.5" fill="#ffffff"/>
    <rect x="18" y="14" width="10" height="5" rx="1" fill="${acc}"/>
    <line x1="23" y1="14" x2="23" y2="19" stroke="#ffffff" stroke-width="0.8"/>
    <rect x="17" y="20.5" width="12" height="2" fill="${acc}"/>
    <circle cx="19" cy="23.5" r="1.2" fill="#fef08a"/>
    <circle cx="27" cy="23.5" r="1.2" fill="#fef08a"/>`;
}

/* Clave resumida con todo lo que puede cambiar visualmente en el icono,
   popup o tooltip de un tren. Si no cambia de un refresco (20s) a otro,
   no tocamos el DOM del marcador: esto es lo que evitaba el "parpadeo"
   de los paneles al reconstruir popup/tooltip aunque el contenido fuera
   exactamente el mismo. */
function trainSignature(t){
  const bearing = (t.snapped && typeof t.snapped.bearing === 'number') ? Math.round(t.snapped.bearing) : '';
  return [
    t.productCategory, t.productName, t.trainCode,
    t.originName || t.originCode, t.destinationName || t.destinationCode,
    t.nextStationName || t.nextStationCode, t.nextStationArrival,
    t.delayMinutes, typeof t.speedKmh === 'number' ? Math.round(t.speedKmh) : '',
    bearing
  ].join('|');
}

function mkIcon(t){
  const prin = col(t);
  const acc = shade(prin, -0.55);
  const borde = shade(prin, 0.5);
  const family = trainFamily(t);
  const bearing = (t.snapped && typeof t.snapped.bearing === 'number') ? t.snapped.bearing : null;
  // Pulso de aviso: retraso relevante (>=15 min) sobre ese tren en concreto.
  const enAlerta = t.delayMinutes != null && t.delayMinutes >= 15;
  const ring = bearing != null
    ? `<svg class="tren-rumbo-ring" viewBox="0 0 40 40" style="transform:rotate(${bearing}deg);">
         <polygon points="20,0 24,5 16,5" fill="#ffffff" stroke="${prin}" stroke-width="1"/>
       </svg>`
    : '';
  const html = `<div class="tren-marker-wrapper${enAlerta ? ' tren-en-alerta' : ''}">
      <svg width="36" height="42" viewBox="0 0 46 54" style="filter:drop-shadow(0 2px 4px rgba(0,0,0,0.6));">
        <path d="M23 3 C12 3 4 11.5 4 22 C4 34.5 23 51 23 51 C23 51 42 34.5 42 22 C42 11.5 34 3 23 3 Z"
              fill="${prin}" stroke="#ffffff" stroke-width="2.2"/>
        <circle cx="23" cy="21" r="13.5" fill="${acc}" stroke="${borde}" stroke-width="1.2"/>
        ${trainSvgInner(family, acc)}
      </svg>
      ${ring}
    </div>`;
  return L.divIcon({
    className:'',
    html,
    iconSize:[36,42],
    iconAnchor:[18,40],
    popupAnchor:[0,-36]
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

/* ========== PANEL LATERAL DE INCIDENCIAS EN TIEMPO REAL ==========
   Sustituye al antiguo "panel en desarrollo" (sin HTML real detras) y al
   feed de tweets que nunca cargaba. Datos reales: avisos oficiales de
   Renfe/Adif (cancelaciones, incidencias, obras) via RadarDeTrenes. */
const ALERT_KIND_META = {
  cancelacion: { label: 'Cancelación', color: '#f85149', icon: '🚫' },
  incidencia:  { label: 'Incidencia',  color: '#d29922', icon: '⚠️' },
  obras:       { label: 'Obras',       color: '#58a6ff', icon: '🚧' },
  otros:       { label: 'Aviso',       color: '#8b949e', icon: 'ℹ️' }
};

/* Zonas geograficas para agrupar los avisos. Se detecta primero por la
   red de Cercanias del aviso (dato fiable) y, si no hay, por palabras
   clave de estaciones/origen-destino (avisos de Larga/Media Distancia,
   que no traen red asociada). */
const REGION_DEFS = [
  { key:'centro', label:'Centro', sub:'Madrid · Castilla y León · Castilla-La Mancha · Extremadura',
    slugs:['madrid'],
    kw:['madrid','toledo','ciudad real','cuenca','guadalajara','albacete','talavera','valladolid','leon','burgos','salamanca','zamora','palencia','avila','segovia','soria','caceres','badajoz','merida','plasencia','puertollano','aranjuez','alcazar','chamartin','atocha'] },
  { key:'norte', label:'Norte', sub:'Galicia · Asturias · Cantabria · País Vasco · Navarra · La Rioja',
    slugs:['bilbao','san-sebastian'],
    kw:['bilbao','bilbo','sebastian','donostia','vitoria','gasteiz','santander','oviedo','gijon','aviles','pamplona','iruna','logrono','coruna','vigo','santiago','lugo','ourense','pontevedra','irun'] },
  { key:'sur', label:'Sur', sub:'Andalucía',
    slugs:['sevilla','cadiz','malaga'],
    kw:['sevilla','cadiz','malaga','cordoba','granada','jaen','huelva','almeria','jerez','algeciras','antequera'] },
  { key:'este', label:'Este', sub:'Cataluña · C. Valenciana · Murcia · Aragón',
    slugs:['barcelona','valencia','murcia'],
    kw:['barcelona','girona','gerona','lleida','lerida','tarragona','valencia','castellon','alicante','murcia','cartagena','zaragoza','huesca','teruel','palma','mallorca'] }
];
const REGION_OTHER = { key:'otras', label:'Otras zonas', sub:'Red general / sin zona identificada' };
const REGION_LD = { key:'larga_media', label:'Larga / Media Distancia', sub:'Servicios interprovinciales — no se fuerza a una zona fija' };

function normTxt(s){
  return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}

function getAlertRegion(a){
  const slugSet = new Set((a.networks||[]).map(n => n.slug));
  for (const r of REGION_DEFS) if (r.slugs.some(sl => slugSet.has(sl))) return r;
  // Los avisos de Larga Distancia no traen "networks" (son interprovinciales
  // por naturaleza: origen y destino pueden caer en zonas distintas). Antes
  // se adivinaba la zona por palabras clave del origen/destino y eso colaba
  // trenes en una zona equivocada (ej. Leon->Bilbao se metia en "Centro"
  // por el origen). Mas honesto: agruparlos aparte, sin fingir una zona.
  if (a.scope === 'larga-distancia') return REGION_LD;
  const haystack = normTxt([
    ...(a.stations||[]).map(s => s.label),
    a.train && a.train.origin, a.train && a.train.destination, a.text
  ].filter(Boolean).join(' '));
  for (const r of REGION_DEFS) if (r.kw.some(k => haystack.includes(k))) return r;
  return REGION_OTHER;
}

/* Clasificacion de severidad por palabras clave sobre el propio texto
   oficial del aviso (idea pasada por el usuario para priorizar lo que
   de verdad importa a seguridad frente al ruido operativo normal). No
   sustituye al tipo (cancelacion/incidencia/obras): es una etiqueta
   adicional para que salte a la vista lo mas grave. */
const RED_KEYWORDS = ['evacuac','humo','fuego','arrollamiento','intrusion','via cortada','tunel','catenaria','emergencia','policia','bomberos','herid','atropell'];
const AMBER_KEYWORDS = ['detenido','averia','senalizacion','transbordo','via unica'];

function getAlertSeverity(a){
  const t = normTxt(a.text);
  if (RED_KEYWORDS.some(k => t.includes(k))) return 'rojo';
  if (AMBER_KEYWORDS.some(k => t.includes(k))) return 'ambar';
  return null;
}

/* Marca de tiempo para ordenar de mas reciente a mas antigua. FALLO
   CORREGIDO: antes se usaba activeFrom o la hora de salida del tren como
   si fuera "cuando se comunico el aviso", pero esa hora puede caer mas
   tarde en el dia (un tren que sale a las 17:00 no es "mas nuevo" que uno
   que ya salio a las 14:36 solo por tener una hora de salida mayor) y
   descolocaba el orden. Ahora se usa SIEMPRE, como primer criterio, el
   instante en que esta app detecto el aviso por primera vez (alertSeenAt,
   fiable al minuto gracias al refresco cada 60s). activeFrom/departure
   solo se usan como ultimo recurso si por lo que sea aun no hay un
   "primer visto" registrado para ese aviso (p.ej. en el primer filtrado
   de la ventana de 48h, antes de que loadAlerts() lo guarde). */
function getAlertTime(a){
  if (a.id && alertSeenAt[a.id]) return alertSeenAt[a.id];
  if (a.activeFrom) { const t = new Date(a.activeFrom).getTime(); if (!isNaN(t)) return t; }
  if (a.train && a.train.departure) {
    const hoy = new Date().toISOString().slice(0,10);
    const t = new Date(`${hoy}T${a.train.departure}:00`).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

function openPanel(type){
  const panel=document.getElementById('sidePanel');
  if (!panel) return;
  panel.classList.add('open');
  renderAlertsPanel();
  markAlertsAsSeen();
}
function closePanel(){ const p=document.getElementById('sidePanel'); if(p) p.classList.remove('open'); }

function cleanAlertText(text){
  // Varios avisos vienen "euskera/catalán // castellano": nos quedamos
  // con la parte en castellano cuando existe.
  if (!text) return '';
  const parts = text.split(' // ');
  return esc(parts.length > 1 ? parts[parts.length - 1] : parts[0]);
}

/* "hace X min/h/d" a partir de un instante absoluto. Se usa para mostrar
   cuando AvizorCECON detecto el aviso (ver alertSeenAt), que es un dato
   bien distinto de la hora de salida programada del tren afectado (esa
   ya se ve dentro de la linea del tren, "(17:00)"). Antes se mostraba esa
   hora de salida arriba del todo como si fuera "la hora del aviso", y
   encima con la API en vivo verificada no existe ningun campo que de
   verdad diga cuando se comunico un aviso. CONFIRMADO: la API de
   RadarDeTrenes no trae activeFrom en ningun aviso real. */
function timeAgoTxt(ms){
  if (!ms) return '';
  const diff = Date.now() - ms;
  if (diff < 90000) return 'detectado ahora mismo';
  const min = Math.round(diff/60000);
  if (min < 60) return `detectado hace ${min} min`;
  const h = Math.floor(min/60);
  if (h < 24) return `detectado hace ${h} h`;
  const d = Math.floor(h/24);
  return `detectado hace ${d} d`;
}

function renderAlertCard(a){
  const meta = ALERT_KIND_META[a.kind] || ALERT_KIND_META.otros;
  const sev = getAlertSeverity(a);
  const borderColor = sev === 'rojo' ? '#f85149' : meta.color;
  const sevBadge = sev === 'rojo'
    ? `<span class="alert-sev alert-sev-rojo">🔴 CRÍTICO</span>`
    : (sev === 'ambar' ? `<span class="alert-sev alert-sev-ambar">🟠 Operativo</span>` : '');
  const networks = (a.networks||[]).map(n => esc(n.name)).join(', ');
  const lines = (a.lines||[]).map(l => `<span class="alert-chip">${esc(l.label)}</span>`).join('');
  // FALLO CORREGIDO: antes esta "hora" era la hora de salida programada
  // del tren (o activeFrom, que nunca llega de verdad), asi que si varios
  // avisos se veian por primera vez en el mismo refresco (p.ej. al
  // recargar la pagina y cargarse de golpe) o compartian hora de salida,
  // aparecian todos iguales. Ahora se muestra desde cuando lo detecto
  // esta app (siempre distinto segun va pasando el tiempo entre
  // refrescos de 60s), y la hora de salida del tren se ve aparte, dentro
  // de la linea del tren mas abajo.
  const hora = a.id ? timeAgoTxt(alertSeenAt[a.id]) : '';
  const train = a.train
    ? `<div class="alert-train">🚆 ${esc(a.train.product||'')} ${esc(a.train.number||'')} — ${esc(a.train.origin||'')} → ${esc(a.train.destination||'')} (${esc(a.train.departure||'')})</div>`
    : '';
  // Estacion(es) a la que afecta el aviso, cuando el dato lo trae. Antes
  // no se mostraba y en avisos que no son de un tren concreto (la mayoria
  // de Cercanias) no se veia a que lugar se referia el aviso.
  const stationsTxt = (a.stations||[]).map(s => esc(s.label)).filter(Boolean).join(', ');
  const stations = (!train && stationsTxt) ? `<div class="alert-stations">📍 ${stationsTxt}</div>` : '';
  return `<div class="alert-card${sev==='rojo' ? ' alert-card-critico' : ''}" style="border-left-color:${borderColor}">
      <div class="alert-card-head">
        <span class="alert-kind" style="color:${meta.color}">${meta.icon} ${meta.label}</span>
        ${sevBadge}
        <span class="alert-network">${hora ? hora + (networks ? ' · ' : '') : ''}${networks}</span>
      </div>
      ${lines ? `<div class="alert-lines">${lines}</div>` : ''}
      ${stations}
      <div class="alert-text">${cleanAlertText(a.text)}</div>
      ${train}
    </div>`;
}

function renderAlertsPanel(){
  const body = document.getElementById('panelBody');
  const countEl = document.getElementById('panelCount');
  if (!body) return;

  let items = Object.values(activeAlerts);
  const total = items.length;
  if (currentPanelFilter !== 'all') items = items.filter(a => a.kind === currentPanelFilter);
  if (currentZoneFilter !== 'all') items = items.filter(a => getAlertRegion(a).key === currentZoneFilter);

  if (countEl) countEl.textContent = total ? `${total} avisos activos` : 'Sin avisos activos';

  if (!items.length) {
    body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text-muted)">✅ ${total ? 'Sin avisos de este tipo' : 'Sin incidencias activas ahora mismo'}</div>`;
    return;
  }

  if (currentZoneFilter === 'all') {
    // Con "todas las zonas" se prioriza ver que van entrando avisos: una
    // sola lista ordenada por hora real, sin agrupar por zona (agrupar
    // escondia un aviso recien llegado si su zona salia mas abajo en el
    // orden fijo, y daba sensacion de que no llegaban avisos nuevos).
    const ordenados = [...items].sort((a,b) => getAlertTime(b) - getAlertTime(a));
    body.innerHTML = ordenados.map(renderAlertCard).join('');
    return;
  }

  // Zona concreta seleccionada: un solo grupo, ordenado por hora.
  const r = getAlertRegion(items[0]);
  const ordenados = [...items].sort((a,b) => getAlertTime(b) - getAlertTime(a));
  body.innerHTML = `<div class="alert-zone">
      <div class="alert-zone-header">
        <span class="alert-zone-title">${esc(r.label)}</span>
        <span class="alert-zone-sub">${esc(r.sub)}</span>
        <span class="alert-zone-count">${ordenados.length}</span>
      </div>
      ${ordenados.map(renderAlertCard).join('')}
    </div>`;
}

function wireAlertsPanel(){
  document.getElementById('alertsFab')?.addEventListener('click', () => openPanel('alertas'));
  document.getElementById('closeSidePanel')?.addEventListener('click', closePanel);

  document.querySelectorAll('.panel-filter-btn[data-kind]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.panel-filter-btn[data-kind]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentPanelFilter = btn.dataset.kind;
      renderAlertsPanel();
    });
  });

  document.querySelectorAll('.panel-filter-btn[data-zone]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.panel-filter-btn[data-zone]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentZoneFilter = btn.dataset.zone;
      renderAlertsPanel();
    });
  });

  document.querySelectorAll('.source-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.source-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const src = btn.dataset.source;
      const vOficial = document.getElementById('viewOficial');
      const vTwitter = document.getElementById('viewTwitter');
      if (vOficial) vOficial.style.display = src === 'oficial' ? '' : 'none';
      if (vTwitter) vTwitter.style.display = src === 'twitter' ? '' : 'none';
      const embed = document.getElementById('twitterEmbedContainer');
      if (src === 'twitter' && embed && !embed.dataset.loaded) loadTwitterEmbed('InfoRenfe');
    });
  });

  document.querySelectorAll('#twitterAccountTabs .panel-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#twitterAccountTabs .panel-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      loadTwitterEmbed(btn.dataset.handle);
    });
  });
}

/* X (antes Twitter) retiro/rompio el embed gratuito de timelines para
   terceros (el widget oficial se queda en blanco incluso con cuentas
   grandes como @NASA: no es un fallo de esta app ni algo que se arregle
   con una clave de API gratuita - la API real de pago de X cuesta desde
   varios cientos de euros al mes). Hasta que X lo restablezca, se ofrece
   un acceso directo de un click al perfil real de cada cuenta. */
const TWITTER_ACCOUNTS = {
  InfoRenfe:        { nombre: 'InfoRenfe',        desc: 'Información al usuario de Renfe' },
  infoadif:         { nombre: 'InfoADIF',         desc: 'Estado de la infraestructura ferroviaria (Adif)' },
  rodalies:         { nombre: 'Rodalies',         desc: 'Cercanías de Cataluña' },
  CercaniasMadrid:  { nombre: 'Cercanías Madrid', desc: 'Cercanías de Madrid' },
  OUIGO_Es:         { nombre: 'OUIGO España',     desc: 'Operador de Alta Velocidad (incidencias propias)' },
  fgc:              { nombre: 'FGC',               desc: 'Ferrocarrils de la Generalitat de Catalunya (incidencias de su red)' },
  Adif_es:          { nombre: 'Adif',                desc: 'Cuenta institucional de Adif (avisos generales de red, no solo incidencias puntuales)' },
  euskotrenEJGV:    { nombre: 'Euskotren',            desc: 'Red ferroviaria del País Vasco (incidencias de su servicio)' },
  // No son cuentas ferroviarias, pero son relevantes para seguridad/coordinacion
  // de emergencias (personas en via, incendios cerca de la infraestructura,
  // atropellos, etc.) que afectan directamente a la circulacion.
  '112cmadrid':     { nombre: '112 Madrid',           desc: 'Emergencias 112 Comunidad de Madrid (relevante para incidencias de seguridad en Cercanías Madrid)' },
  emergenciescat:   { nombre: 'Protecció Civil Catalunya', desc: 'Dirección General de Protección Civil de la Generalitat (relevante para Rodalies/FGC)' },
  Emergencias112:       { nombre: '112 Andalucía',        desc: 'Emergencias 112 Andalucía (relevante para Cercanías Sevilla, Málaga, Cádiz)' },
  GVA112:               { nombre: '112 C. Valenciana',    desc: 'Emergencias 112 Generalitat Valenciana (relevante para Cercanías Valencia)' },
  Axencia112:           { nombre: '112 Galicia',          desc: 'Axencia Galega de Emerxencias (relevante para Cercanías Galicia)' },
  SOS_DEIAK:            { nombre: '112 Euskadi',          desc: 'Emergencias del País Vasco (relevante para Cercanías Bilbao/San Sebastián)' },
  emergencias112cyl:    { nombre: '112 Castilla y León',  desc: 'Emergencias 112 Castilla y León' },
  '112rmurcia':         { nombre: '112 Murcia',           desc: 'Emergencias 112 Región de Murcia (relevante para Cercanías Murcia/Alicante)' },
  '112Canarias':        { nombre: '112 Canarias',         desc: 'Emergencias 112 Canarias' },
  proteccion112:        { nombre: '112 Aragón',           desc: 'Emergencias 112 Aragón (relevante para Cercanías Zaragoza)' },
  SEPA_Asturias:        { nombre: '112 Asturias',         desc: 'Servicio de Emergencias del Principado de Asturias (relevante para Cercanías Asturias)' },
  '112ib':              { nombre: '112 Baleares',         desc: 'Emergencias 112 Illes Balears' },
  emergencias112clm:    { nombre: '112 Castilla-La Mancha', desc: 'Emergencias 112 Castilla-La Mancha' },
  SOSNavarra:           { nombre: '112 Navarra',          desc: 'Emergencias SOS Navarra' },
  '112cantabria':       { nombre: '112 Cantabria',        desc: 'Emergencias 112 Cantabria' },
  emergencias112ex:     { nombre: '112 Extremadura',      desc: 'Emergencias 112 Extremadura' },
  iryo_es:              { nombre: 'Iryo',                 desc: 'Operador privado de Alta Velocidad (incidencias propias)' }
};

function loadTwitterEmbed(handle){
  const c = document.getElementById('twitterEmbedContainer');
  if (!c) return;
  c.dataset.loaded = '1';
  const info = TWITTER_ACCOUNTS[handle] || { nombre: handle, desc: '' };
  c.innerHTML = `
    <div style="padding:12px;">
      <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:var(--radius);padding:16px;text-align:center;">
        <div style="font-size:14px;font-weight:700;margin-bottom:4px;">@${esc(handle)}</div>
        <div style="font-size:11.5px;color:var(--text-muted);margin-bottom:14px;">${esc(info.desc)}</div>
        <a href="https://x.com/${esc(handle)}" target="_blank" rel="noopener" class="btn-secondary" style="display:inline-block;text-decoration:none;">Abrir perfil en X ↗</a>
      </div>
      <div style="margin-top:12px;font-size:10.5px;color:var(--text-muted);line-height:1.5;">
        ⚠️ X retiró el servicio gratuito de incrustar su cronología en otras webs
        (deja de funcionar hasta para cuentas grandes). No se puede mostrar aquí
        dentro sin pagar la API oficial de X. El botón de arriba abre el perfil
        real en una pestaña nueva.
      </div>
    </div>`;
}

function toggleLayer(n){
  const map2layer = { lines:lineLayer, trains:trainLayer, stations:stationLayer };
  const l = map2layer[n];
  if (l) { map.hasLayer(l) ? map.removeLayer(l) : l.addTo(map); }
}
/* Conectar checkboxes del sidebar a las capas */
function wireLayerToggles(){
  const map2 = { layerAve:'ave', layerMd:'md', layerCercanias:'cercanias', layerStations:'stations', layerTrains:'trains', layerPK:'pk', layerIncidents:'incidents', layerInstalaciones:'instalaciones' };
  Object.keys(map2).forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => toggleLayer2(map2[id], el.checked));
  });
}
function toggleLayer2(name, visible){
  const groups = {
    ave: [aveLayer],
    md: [mdLayer],
    cercanias: [lineLayer],
    trains: [trainLayer],
    stations: [stationLayer],
    pk: [pkLayer],
    incidents: [eventLayer],
    instalaciones: [instalacionesLayer, instalacionesOsmLayer]
  };
  (groups[name] || []).forEach(l => {
    if (!l) return;
    if (visible && !map.hasLayer(l)) l.addTo(map);
    if (!visible && map.hasLayer(l)) map.removeLayer(l);
  });
  if (name === 'pk' && visible) schedulePKReload();
  if (name === 'instalaciones' && visible) scheduleInstalacionesOSMReload();
}

/* Activa (si hace falta) el checkbox+capa de una seccion de la barra lateral.
   Se usa para que, al elegir un icono de evento o empezar a añadir una
   instalacion, el marcador quede visible de inmediato en vez de crearse
   en una capa que el usuario aun no ha activado a mano. */
function ensureLayerVisible(checkboxId, name){
  const el = document.getElementById(checkboxId);
  if (el && !el.checked) el.checked = true;
  toggleLayer2(name, true);
}

/* ========== TRAZADO REAL DE LARGA DISTANCIA ========== */
/* Cola secuencial con pequeña pausa entre peticiones, para no saturar la API */
async function runRouteQueue(){
  if (routeQueueRunning) return;
  routeQueueRunning = true;
  while (routeQueue.length) {
    const job = routeQueue.shift();
    try {
      const r = await fetch(`${RDT_BASE}/trains/${job.id}/route`, { headers: RDT_HEADERS, signal: AbortSignal.timeout(10000) });
      if (r.ok) {
        const data = await r.json();
        drawRoute(data, job.isAVE);
      } else if (r.status !== 404) {
        console.warn('[Ruta LD]', job.id, 'HTTP', r.status);
      }
    } catch(e) {
      console.warn('[Ruta LD] Error en', job.id, e.message);
    }
    await new Promise(res => setTimeout(res, 200)); // pausa entre peticiones
  }
  routeQueueRunning = false;
}

/* Solo se dibuja el trazado cuando sigue la via real (osm o mixed).
   Cuando geometrySource es "renfe" son puntos sueltos unidos en linea
   recta sin ruteo — eso es justo lo que produce lineas que no siguen
   el mapa, asi que se descarta en vez de dibujarse mal. */
function drawRoute(route, isAVE){
  if (route.geometrySource === 'renfe') {
    return;
  }
  const pts = (route.geometry || []).filter(p =>
    typeof p.latitude === 'number' && typeof p.longitude === 'number'
  ).map(p => [p.latitude, p.longitude]);
  if (pts.length < 2) return;
  const color = isAVE ? '#dc3545' : '#f0a500'; // rojo = AVE alta velocidad, ambar = convencional (MD/Alvia/Avant/Regional)
  L.polyline(pts, { color, weight:2, opacity:0.6 }).addTo(routeLayer);
}

/* ==========================================
   PUNTOS KILOMÉTRICOS (PK) — capa de referencia
   Fuente: IGN/IDEE, API OGC Features pública,
   colección "markerpost" (TN Hito), capa oficial
   de hitos de la red ferroviaria española.
   No sustituye a la señalización física en vía
   ni a la información de Control de Tráfico.
   ========================================== */
const IGN_FEATURES_BASE = 'https://api-features.idee.es';
const PK_MIN_ZOOM = 14; // por debajo de este zoom hay demasiados hitos (cada ~100 m)
let pkReloadTimer = null;
let pkLoading = false;

function schedulePKReload() {
  if (!map || !map.hasLayer(pkLayer)) return;
  clearTimeout(pkReloadTimer);
  pkReloadTimer = setTimeout(loadPKInView, 400);
}

async function loadPKInView() {
  if (pkLoading || !map) return;
  if (map.getZoom() < PK_MIN_ZOOM) {
    pkLayer.clearLayers();
    showStatus(`Acerca el zoom (≥ ${PK_MIN_ZOOM}) para ver los hitos kilométricos`, 'info');
    return;
  }
  pkLoading = true;
  try {
    const b = map.getBounds();
    const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(',');
    const r = await fetch(`${IGN_FEATURES_BASE}/collections/markerpost/items?f=json&bbox=${bbox}&limit=1000`, {
      signal: AbortSignal.timeout(15000)
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    pkLayer.clearLayers();
    (json.features || []).forEach(f => {
      const c = f.geometry && f.geometry.coordinates;
      if (!c || c.length < 2) return;
      L.circleMarker([c[1], c[0]], {
        radius: 3, color: '#2b2f36', weight: 1, fillColor: '#f0c419', fillOpacity: 0.95
      }).bindPopup(buildPKPopup(f), { maxWidth: 260 })
        .addTo(pkLayer);
    });
  } catch (e) {
    console.warn('[PK] Error:', e.message);
  } finally {
    pkLoading = false;
  }
}

function buildPKPopup(f) {
  const p = f.properties || {};
  const c = f.geometry && f.geometry.coordinates || [];
  const lat = typeof c[1] === 'number' ? c[1].toFixed(5) : '?';
  const lon = typeof c[0] === 'number' ? c[0].toFixed(5) : '?';
  const numero = p.numero != null ? p.numero : null;
  const kLabel = numero != null ? `K.${numero}` : '?';
  return `
    <div class="pk-popup">
      <h4>📍 Hito kilométrico (IGN)</h4>
      <div class="pk-popup-row"><span>PK (formato Iberpix)</span><strong>${esc(kLabel)}</strong></div>
      <div class="pk-popup-row"><span>Tramo (ref.)</span><strong>${esc(p.localid_tramo || '-')}</strong></div>
      <div class="pk-popup-row"><span>Coordenadas</span><strong>${lat}, ${lon}</strong></div>
      <p class="hint">"${esc(kLabel)}" es el mismo número con el que el IGN etiqueta este hito en su visor
      Iberpix (K. + el identificador interno del punto), no el PK oficial en formato km+m (ej. 50+500) que se
      usa por radio. El IGN no publica esa cifra en ese formato, así que no se puede mostrar aquí con fiabilidad.
      Tampoco identifica el nombre de la línea ni sustituye la señalización física en vía — para el PK exacto,
      consulta siempre Control de Tráfico o el hito físico en el terreno.</p>
    </div>
  `;
}

/* ==========================================
   ESTACIONES — popup con datos + circulaciones en vivo
   ========================================== */
function buildStationPopup(s) {
  const dir = [s.address, s.postalCode, s.city, s.province].filter(Boolean).join(', ');
  let tipo = '';
  if (s.hasLongDistance && s.isCommuter) tipo = 'Larga/Media Distancia + Cercanías';
  else if (s.hasLongDistance) tipo = 'Larga/Media Distancia';
  else if (s.isCommuter) tipo = 'Cercanías';

  const mode = stationPopupModes.get(s.code) || 'todos';

  const rows = [];
  trainStates.forEach(st => {
    const t = st.data;
    if (!t) return;
    const isOrigin = t.originCode == s.code;
    const isDest = t.destinationCode == s.code;
    const isNext = t.nextStationCode == s.code;
    const isPrev = t.previousStationCode == s.code;
    if (!isOrigin && !isDest && !isNext && !isPrev) return;
    const esSalida = isOrigin || isPrev;
    const esLlegada = isNext || isDest;
    if (mode === 'salidas' && !esSalida) return;
    if (mode === 'llegadas' && !esLlegada) return;

    let estado;
    if (isNext) {
      estado = 'Próxima parada';
      if (t.nextStationArrival) {
        estado += ' · ' + new Date(t.nextStationArrival).toLocaleTimeString('es-ES', { hour:'2-digit', minute:'2-digit' });
      }
    } else if (isOrigin) estado = 'Sale de aquí';
    else if (isDest) estado = 'Llega aquí';
    else estado = 'Parada anterior';

    rows.push({
      ind: t.trainCode || t.id || '',
      prod: t.productCategory || t.productName || '',
      ruta: `${t.originName || '?'} → ${t.destinationName || '?'}`,
      estado,
      retraso: t.delayMinutes
    });
  });

  const rowsHtml = rows.length
    ? rows.map(r => `
        <div class="station-train-row">
          <span class="str-ind">${esc(r.prod)} ${esc(r.ind)}</span>
          <span class="str-ruta">${esc(r.ruta)}</span>
          <span class="str-estado">${esc(r.estado)}${r.retraso > 0 ? ` · +${r.retraso} min` : ''}</span>
        </div>
      `).join('')
    : `<p class="hint">Sin ${mode === 'todos' ? 'circulaciones' : mode} en vivo detectadas ahora mismo en esta estación.</p>`;

  const modeBtn = (val, label) => `<button class="station-mode-btn${mode === val ? ' active' : ''}" onclick="setStationPopupMode('${esc(s.code)}','${val}')">${label}</button>`;

  return `
    <div class="station-popup">
      <h4>🚉 ${esc(s.name)}</h4>
      ${dir ? `<div class="station-popup-addr">${esc(dir)}</div>` : ''}
      ${tipo ? `<div class="station-popup-meta">${esc(tipo)}</div>` : ''}
      <div class="station-popup-trains">
        <div class="station-popup-modes">
          ${modeBtn('todos', 'Todos')}
          ${modeBtn('salidas', 'Salidas')}
          ${modeBtn('llegadas', 'Llegadas')}
        </div>
        ${rowsHtml}
      </div>
      <p class="hint">Circulaciones en tiempo real (RadarDeTrenes) — no es el horario oficial completo del día. Vía/andén: no disponible en la fuente de datos.</p>
    </div>
  `;
}

/* ==========================================
   EVENTOS MARCADOS A MANO EN EL MAPA
   (fuerza publica, averia, circulacion cortada, etc.)
   Tabla Supabase: map_events. Si aun no existe, se marcan
   igualmente pero solo para esta sesion (en memoria).
   ========================================== */
const EVENT_TYPES_BASE = {
  guard:      { label: 'Fuerza pública',      icon: '👮' },
  averia:     { label: 'Avería',              icon: '🔧' },
  corte:      { label: 'Circulación cortada', icon: '🚧' },
  medical:    { label: 'Asistencia médica',   icon: '🚑' },
  incidencia: { label: 'Incidencia',          icon: '🔴' },
  custody:    { label: 'Custodia de tren',    icon: '🔒' },
  fire:       { label: 'Incendio',            icon: '🔥' },
  stop:       { label: 'Tren detenido',       icon: '🛑' },
  intrusion:  { label: 'Persona en vía',      icon: '🚷' },
  objeto:     { label: 'Objeto en vía',       icon: '📦' },
  electrico:  { label: 'Avería eléctrica',    icon: '⚡' },
  alarma:     { label: 'Alarma activada',     icon: '🚨' }
};

/* EVENT_TYPES es mutable: arranca como copia de la base y se le aplican por
   encima (a) emojis cambiados a mano sobre un tipo ya existente y (b) tipos
   nuevos añadidos a mano. Las dos cosas se guardan en localStorage, asi que
   solo valen para este ordenador/navegador (no hay tabla en Supabase para
   esto, a proposito, para no tener que pedir otra migracion SQL solo por
   unos emojis). */
const EVENT_TYPES = EVENT_TYPES_BASE;

/* Compatibilidad con lo guardado por una version anterior que permitia
   editar/añadir iconos a mano (ya quitado): se borra ese almacenamiento
   si existe, para no dejar datos sueltos sin uso. */
function initEventTypeCustomizations(){
  try { localStorage.removeItem('avizor_event_icon_overrides'); } catch(e) {}
  try { localStorage.removeItem('avizor_event_custom_types'); } catch(e) {}
}

/* Pinta los botones de tipo de evento desde EVENT_TYPES. */
function renderEventButtons(){
  const grid = document.getElementById('eventButtonsGrid');
  if (!grid) return;
  grid.innerHTML = Object.keys(EVENT_TYPES).map(key => {
    const t = EVENT_TYPES[key];
    const selClass = (selectedEventType === key) ? ' selected' : '';
    return `<button class="event-btn${selClass}" data-type="${esc(key)}"><span class="eb-icon">${t.icon}</span><span class="eb-label">${esc(t.label)}</span></button>`;
  }).join('');
  wireEventButtons();
}

function wireEventButtons(){
  document.querySelectorAll('.event-btn[data-type]').forEach(btn => {
    const type = btn.dataset.type;
    btn.addEventListener('click', () => {
      if (selectedEventType === type) {
        selectedEventType = null;
        btn.classList.remove('selected');
      } else {
        placingInstalacion = false;
        document.querySelectorAll('.event-btn').forEach(b => b.classList.remove('selected'));
        selectedEventType = type;
        btn.classList.add('selected');
        ensureLayerVisible('layerIncidents', 'incidents');
      }
      const hint = document.getElementById('eventHint');
      if (hint) hint.textContent = selectedEventType
        ? `Pulsa en el mapa para marcar: ${EVENT_TYPES[selectedEventType].label}`
        : 'Selecciona un icono y haz click en el mapa para marcarlo';
    });
  });
}

function onMapClickForPlacement(ev){
  if (placingInstalacion) {
    pendingInstalacionLatLng = ev.latlng;
    openInstalacionModal();
    return;
  }
  if (selectedEventType) {
    addMapEvent(selectedEventType, ev.latlng);
    // Se desactiva el modo de colocacion tras marcar uno: antes se
    // quedaba activo y, si se volvia a pulsar en el mapa sin querer,
    // se iban apilando varios iconos uno encima de otro. Para poner
    // otro hay que volver a pulsar su boton.
    deselectEventType();
  }
}

function deselectEventType(){
  selectedEventType = null;
  document.querySelectorAll('.event-btn').forEach(b => b.classList.remove('selected'));
  const hint = document.getElementById('eventHint');
  if (hint) hint.textContent = 'Selecciona un icono y haz click en el mapa para marcarlo';
}

async function guardarPosicionEvento(marker, id){
  const { lat, lng } = marker.getLatLng();
  if (typeof id === 'string' && id.startsWith('local-')) {
    showStatus('No se pudo mover: este evento no llego a guardarse en el servidor', 'warn');
    return;
  }
  try {
    const r = await supaFetch(`map_events?id=eq.${id}`, { method:'PATCH', body: JSON.stringify({ lat, lng }) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    showStatus('Posición del icono actualizada', 'ok');
  } catch(e) {
    showStatus(`No se pudo guardar la nueva posición: ${e.message}`, 'warn');
  }
}

async function loadMapEvents(){
  try {
    const r = await supaFetch('map_events?order=created_at.desc&limit=300');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rows = await r.json();
    eventLayer.clearLayers();
    rows.forEach(row => drawMapEvent(row));
  } catch(e) {
    console.warn('[Eventos mapa] tabla aun no existe o sin conexion:', e.message);
  }
}

function getEventIconPx(){
  const guardado = parseInt(localStorage.getItem(EVENT_ICON_SIZE_KEY), 10);
  return (!isNaN(guardado) && guardado >= 16 && guardado <= 100) ? guardado : 22;
}

function drawMapEvent(row){
  const meta = EVENT_TYPES[row.tipo] || { label: row.tipo, icon: '📍' };
  // La caja del icono (iconSize/iconAnchor) tiene que seguir al tamaño
  // elegido en el slider (hasta 100px): si se deja fija en 34x34 como antes,
  // con un emoji grande se sale visualmente de su propia zona de click.
  const px = getEventIconPx();
  const box = px + 14;
  const marker = L.marker([row.lat, row.lng], {
    draggable: true,
    icon: L.divIcon({
      html: `<div class="map-event-icon" style="font-size:var(--event-icon-size,22px);line-height:1;filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))">${meta.icon}</div>`,
      className: '', iconSize: [box,box], iconAnchor:[box/2,box/2]
    })
  }).addTo(eventLayer);
  const hora = row.created_at ? new Date(row.created_at).toLocaleString('es-ES', {day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : '';
  marker._eventRowId = row.id;
  marker.on('dragend', () => guardarPosicionEvento(marker, row.id));
  marker.bindPopup(`
    <div class="pk-popup">
      <h4>${meta.icon} ${esc(meta.label)}</h4>
      ${row.nota ? `<div class="pk-popup-row"><span>Nota</span><strong>${esc(row.nota)}</strong></div>` : ''}
      ${hora ? `<div class="pk-popup-row"><span>Marcado</span><strong>${esc(hora)}</strong></div>` : ''}
      <button class="btn-secondary" style="width:100%;margin-top:6px" onclick="borrarMapEvent('${row.id}')">Eliminar</button>
    </div>
  `, { maxWidth:240 });
}

async function addMapEvent(tipo, latlng){
  const nota = prompt(`Nota para "${EVENT_TYPES[tipo].label}" (opcional):`) || '';
  const payload = { tipo, nota, event_type: tipo, description: nota, lat: latlng.lat, lng: latlng.lng, created_at: new Date().toISOString() };
  try {
    const r = await supaFetch('map_events', { method:'POST', body: JSON.stringify(payload) });
    if (!r.ok) {
      // Antes este error se tragaba sin mas: ahora se ve en pantalla
      // (en vez de tener que abrir la consola del navegador) para
      // poder saber exactamente que esta fallando.
      let detalle = '';
      try { detalle = (await r.json()).message || ''; } catch(e2) {}
      throw new Error(`HTTP ${r.status}${detalle ? ': ' + detalle : ''}`);
    }
    const rows = await r.json();
    drawMapEvent(rows[0] || { ...payload, id: 'local-' + Date.now() });
    showStatus('Evento marcado', 'ok');
  } catch(e) {
    drawMapEvent({ ...payload, id: 'local-' + Date.now() });
    showStatus(`Marcado solo en esta sesión — error real: ${e.message}`, 'warn');
  }
}

async function borrarMapEvent(id){
  if (String(id).startsWith('local-')) {
    eventLayer.eachLayer(m => { if (m._eventRowId === id) eventLayer.removeLayer(m); });
    return;
  }
  if (!confirm('¿Eliminar este evento del mapa?')) return;
  try { await supaFetch(`map_events?id=eq.${id}`, { method:'DELETE' }); } catch(e) {}
  eventLayer.eachLayer(m => { if (m._eventRowId == id) eventLayer.removeLayer(m); });
}

/* ==========================================
   INSTALACIONES (talleres / naves / subestaciones unificadas)
   Tabla Supabase: instalaciones. No existe fuente publica con
   estos datos: se dan de alta a mano, pulsando en el mapa.
   ========================================== */
const INSTALACION_META = {
  taller:      { icon: '🔧', label: 'Taller' },
  nave:        { icon: '🏭', label: 'Nave' },
  subestacion: { icon: '⚡', label: 'Subestación' }
};

async function loadInstalaciones(){
  try {
    const r = await supaFetch('instalaciones?order=nombre.asc');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    INSTALACIONES = await r.json();
    instalacionesLayer.clearLayers();
    INSTALACIONES.forEach(row => drawInstalacion(row));
  } catch(e) {
    console.warn('[Instalaciones] tabla aun no existe o sin conexion:', e.message);
  }
}

function drawInstalacion(row){
  const meta = INSTALACION_META[row.tipo] || { icon: '📍', label: row.tipo };
  const marker = L.marker([row.lat, row.lng], {
    icon: L.divIcon({
      html: `<div style="font-size:20px;line-height:1;filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))">${meta.icon}</div>`,
      className: '', iconSize: [24,24], iconAnchor:[12,12]
    })
  }).addTo(instalacionesLayer);
  marker.bindPopup(`
    <div class="pk-popup">
      <h4>${meta.icon} ${esc(row.nombre || 'Instalación')}</h4>
      <div class="pk-popup-row"><span>Tipo</span><strong>${esc(meta.label)}</strong></div>
      ${row.direccion ? `<div class="pk-popup-row"><span>Dirección</span><strong>${esc(row.direccion)}</strong></div>` : ''}
      ${row.notas ? `<div class="pk-popup-row"><span>Notas</span><strong>${esc(row.notas)}</strong></div>` : ''}
    </div>
  `, { maxWidth:260 });
}

/* Tamaño de los emoticonos de eventos en el mapa: ajustable porque a
   veces, con el mapa alejado, se ven muy pequeños. Se guarda en
   localStorage para que no haya que reajustarlo cada vez. */
const EVENT_ICON_SIZE_KEY = 'avizor_event_icon_size';
function wireEventIconSize(){
  const range = document.getElementById('eventIconSizeRange');
  const valueLabel = document.getElementById('eventIconSizeValue');
  if (!range) return;
  const inicial = getEventIconPx();
  aplicarEventIconSize(inicial);
  range.value = String(inicial);
  if (valueLabel) valueLabel.textContent = inicial + 'px';
  range.addEventListener('input', () => {
    const v = parseInt(range.value, 10);
    aplicarEventIconSize(v); // preview en vivo del tamaño del emoji
    if (valueLabel) valueLabel.textContent = v + 'px';
    localStorage.setItem(EVENT_ICON_SIZE_KEY, String(v));
  });
  // Al soltar el slider (no en cada tick): redibuja los eventos ya marcados
  // para que su caja/zona de click (iconSize) tambien crezca con el emoji,
  // no solo el texto.
  range.addEventListener('change', () => loadMapEvents());
}
function aplicarEventIconSize(px){
  document.documentElement.style.setProperty('--event-icon-size', px + 'px');
}

function wireInstalacionesUI(){
  document.getElementById('addInstalacionBtn')?.addEventListener('click', () => {
    placingInstalacion = true;
    selectedEventType = null;
    document.querySelectorAll('.event-btn').forEach(b => b.classList.remove('selected'));
    ensureLayerVisible('layerInstalaciones', 'instalaciones');
    showStatus('Pulsa en el mapa donde está la instalación', 'info');
  });
  document.getElementById('closeInstalacionModal')?.addEventListener('click', closeInstalacionModal);
  document.getElementById('cancelInstalacionBtn')?.addEventListener('click', closeInstalacionModal);
  document.getElementById('guardarInstalacionBtn')?.addEventListener('click', guardarInstalacion);
}

function openInstalacionModal(){
  placingInstalacion = false;
  document.getElementById('addInstalacionModal')?.classList.remove('hidden');
}
function closeInstalacionModal(){
  document.getElementById('addInstalacionModal')?.classList.add('hidden');
  pendingInstalacionLatLng = null;
  ['instNombre','instDireccion','instNotas'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
}

async function guardarInstalacion(){
  if (!pendingInstalacionLatLng) return;
  const nombre = document.getElementById('instNombre')?.value.trim();
  const tipo = document.getElementById('instTipo')?.value;
  const direccion = document.getElementById('instDireccion')?.value.trim();
  const notas = document.getElementById('instNotas')?.value.trim();
  if (!nombre) { showToast('Ponle un nombre a la instalación', 'error'); return; }
  const payload = { nombre, tipo, direccion, notas, lat: pendingInstalacionLatLng.lat, lng: pendingInstalacionLatLng.lng, created_at: new Date().toISOString() };
  try {
    const r = await supaFetch('instalaciones', { method:'POST', body: JSON.stringify(payload) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rows = await r.json();
    INSTALACIONES.push(rows[0]);
    drawInstalacion(rows[0]);
    showToast('Instalación guardada');
  } catch(e) {
    drawInstalacion(payload);
    showToast('Guardada solo en esta sesión (falta ejecutar el SQL de instalaciones)', 'error');
  }
  closeInstalacionModal();
}

/* ==========================================
   BUSCADOR DEL MAPA: tren / estación
   (la opcion de busqueda por PK se quito a peticion del usuario: no
   hay fuente publica que relacione un nº de PK exacto con su
   ubicacion, asi que solo llevaba a confusion; la capa de hitos del
   IGN sigue disponible desde su propio checkbox en la barra lateral)
   ========================================== */
function wireMapSearch(){
  // Plegado/desplegado del buscador flotante: arranca plegado (clase
  // "collapsed" puesta en app.html) para no tapar el mapa. Se recuerda
  // la preferencia en localStorage para que no se tenga que desplegar
  // cada vez que se recarga la pagina.
  const searchBox = document.getElementById('mapSearchBox');
  const searchToggle = document.getElementById('mapSearchToggle');
  const MAP_SEARCH_OPEN_KEY = 'avizor_map_search_open';
  if (searchBox && localStorage.getItem(MAP_SEARCH_OPEN_KEY) === '1') {
    searchBox.classList.remove('collapsed');
  }
  searchToggle?.addEventListener('click', () => {
    const abierto = searchBox.classList.toggle('collapsed') === false;
    localStorage.setItem(MAP_SEARCH_OPEN_KEY, abierto ? '1' : '0');
    if (abierto) document.getElementById('searchTren')?.focus();
  });

  document.querySelectorAll('.search-tab-btn[data-stab]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.search-tab-btn[data-stab]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.stab;
      const panes = { tren:'searchPaneTren', estacion:'searchPaneEstacion' };
      Object.entries(panes).forEach(([k, id]) => {
        const el = document.getElementById(id);
        if (el) el.style.display = k === tab ? '' : 'none';
      });
    });
  });
  document.getElementById('searchTrenBtn')?.addEventListener('click', searchTrenByNumber);
  document.getElementById('searchTren')?.addEventListener('keydown', e => { if (e.key === 'Enter') searchTrenByNumber(); });
  document.getElementById('searchEstacionBtn')?.addEventListener('click', () => { hideStationSuggestions(); searchEstacionByName(); });
  wireStationAutocomplete();
}

/* ==========================================
   AUTOCOMPLETADO DEL BUSCADOR DE ESTACIONES
   Se va filtrando STATIONS (ya cargado por loadStations) segun se
   escribe, sin llamar a ningun endpoint nuevo. Flechas arriba/abajo
   para moverse por la lista, Enter para elegir la marcada (o la
   busqueda de siempre si no hay ninguna marcada), Escape para cerrar.
   ========================================== */
let stationSuggestionItems = [];
let stationSuggestionActiveIdx = -1;

function hideStationSuggestions(){
  const box = document.getElementById('searchEstacionSuggestions');
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
  stationSuggestionItems = [];
  stationSuggestionActiveIdx = -1;
}

function positionStationSuggestions(){
  // El desplegable se posiciona con position:fixed, calculado a partir
  // de donde esta el input en la pantalla, en vez de con position:absolute
  // dentro de .map-search-box: esa caja tiene overflow:hidden (para
  // redondear bien sus esquinas) y cortaba la lista cuando salian varias
  // estaciones.
  const box = document.getElementById('searchEstacionSuggestions');
  const input = document.getElementById('searchEstacion');
  if (!box || !input) return;
  const r = input.getBoundingClientRect();
  box.style.position = 'fixed';
  box.style.left = r.left + 'px';
  box.style.top = (r.bottom + 2) + 'px';
  box.style.width = r.width + 'px';
}

function renderStationSuggestions(query){
  const box = document.getElementById('searchEstacionSuggestions');
  if (!box) return;
  const q = normTxt(query.trim());
  if (!q) { hideStationSuggestions(); return; }

  const vistos = new Set();
  stationSuggestionItems = STATIONS.filter(st => {
    if (!st.name || vistos.has(st.code)) return false;
    const match = normTxt(st.name).includes(q);
    if (match) vistos.add(st.code);
    return match;
  }).slice(0, 8);

  if (!stationSuggestionItems.length) { hideStationSuggestions(); return; }
  stationSuggestionActiveIdx = -1;
  positionStationSuggestions();

  box.innerHTML = stationSuggestionItems.map((st, i) => {
    // Resalta la parte del nombre que coincide con lo escrito, conservando
    // mayusculas/acentos originales (la comparacion es sin acentos, pero
    // se busca la posicion sobre el nombre normalizado para recortar bien
    // el texto real a mostrar).
    const nameNorm = normTxt(st.name);
    const idx = nameNorm.indexOf(q);
    let html;
    if (idx >= 0) {
      html = `${esc(st.name.slice(0, idx))}<mark>${esc(st.name.slice(idx, idx + q.length))}</mark>${esc(st.name.slice(idx + q.length))}`;
    } else {
      html = esc(st.name);
    }
    return `<div class="search-suggestion-item" data-idx="${i}">${html}</div>`;
  }).join('');
  box.style.display = 'block';

  box.querySelectorAll('.search-suggestion-item').forEach(el => {
    el.addEventListener('mousedown', ev => {
      // mousedown (no click) para que dispare antes del blur del input
      ev.preventDefault();
      selectStationSuggestion(parseInt(el.dataset.idx, 10));
    });
  });
}

function highlightStationSuggestion(idx){
  const box = document.getElementById('searchEstacionSuggestions');
  if (!box) return;
  box.querySelectorAll('.search-suggestion-item').forEach(el => el.classList.remove('active'));
  if (idx >= 0 && idx < stationSuggestionItems.length) {
    const el = box.querySelector(`.search-suggestion-item[data-idx="${idx}"]`);
    el?.classList.add('active');
    el?.scrollIntoView({ block: 'nearest' });
  }
  stationSuggestionActiveIdx = idx;
}

function selectStationSuggestion(idx){
  const s = stationSuggestionItems[idx];
  if (!s) return;
  const input = document.getElementById('searchEstacion');
  if (input) input.value = s.name;
  hideStationSuggestions();
  map.setView([s.latitude, s.longitude], 15);
  const marker = STATION_MARKERS.get(s.code);
  if (marker) marker.bindPopup(buildStationPopup(s), { maxWidth: 300 }).openPopup();
}

function wireStationAutocomplete(){
  const input = document.getElementById('searchEstacion');
  if (!input) return;
  input.addEventListener('input', () => renderStationSuggestions(input.value));
  input.addEventListener('focus', () => { if (input.value.trim()) renderStationSuggestions(input.value); });
  input.addEventListener('blur', () => setTimeout(hideStationSuggestions, 150));
  input.addEventListener('keydown', e => {
    if (!stationSuggestionItems.length) {
      if (e.key === 'Enter') searchEstacionByName();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      highlightStationSuggestion(Math.min(stationSuggestionActiveIdx + 1, stationSuggestionItems.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      highlightStationSuggestion(Math.max(stationSuggestionActiveIdx - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (stationSuggestionActiveIdx >= 0) selectStationSuggestion(stationSuggestionActiveIdx);
      else { hideStationSuggestions(); searchEstacionByName(); }
    } else if (e.key === 'Escape') {
      hideStationSuggestions();
    }
  });
}

function searchTrenByNumber(){
  const q = normTxt(document.getElementById('searchTren')?.value.trim() || '');
  if (!q) return;
  let found = null;
  trainStates.forEach(st => {
    if (found) return;
    const code = normTxt(String(st.data?.trainCode || st.data?.id || ''));
    if (code === q || code.includes(q)) found = st;
  });
  if (!found) { showStatus('No hay ningún tren en circulación con ese número ahora mismo', 'warn'); return; }
  map.setView(found.marker.getLatLng(), 14);
  found.marker.openPopup();
}

function searchEstacionByName(){
  const q = normTxt(document.getElementById('searchEstacion')?.value.trim() || '');
  if (!q) return;
  const s = STATIONS.find(st => normTxt(st.name || '').includes(q));
  if (!s) { showStatus('No se encuentra esa estación', 'warn'); return; }
  map.setView([s.latitude, s.longitude], 15);
  const marker = STATION_MARKERS.get(s.code);
  if (marker) marker.bindPopup(buildStationPopup(s), { maxWidth: 300 }).openPopup();
}

/* ==========================================
   SALIDAS / LLEGADAS — ahora integrado directamente en el popup de
   la estacion (ver buildStationPopup / setStationPopupMode), en vez
   de una seccion aparte en la barra lateral. Mismo dato que antes
   (flota en vivo): no existe endpoint publico de horario completo,
   y la via/anden no viene en la API, asi que nunca se inventa.
   ========================================== */
const stationPopupModes = new Map(); // code -> 'todos' | 'salidas' | 'llegadas'

function setStationPopupMode(code, mode){
  stationPopupModes.set(code, mode);
  const marker = STATION_MARKERS.get(code);
  const s = STATIONS.find(x => x.code === code);
  if (!marker || !s) return;
  marker.setPopupContent(buildStationPopup(s));
}
window.setStationPopupMode = setStationPopupMode;

/* ==========================================
   INSTALACIONES — fuente real: OpenStreetMap (Overpass API)
   Comprobado en vivo: OSM SÍ tiene talleres/cocheras/patios de vías
   (railway=workshop / railway=yard) y subestaciones de tracción
   ferroviaria (power=substation + substation=traction), muchas con
   operator=Adif, nombre y hasta dirección. No es un dato oficial de
   Adif/Renfe sino colaborativo (cualquiera puede editarlo), así que
   puede faltar algo o estar desactualizado — para eso sigue estando
   el botón de "+ Añadir instalación" a mano.
   Se carga por recuadro visible (como los PK), para no pedir todo
   el país de golpe.
   ========================================== */
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const INSTALACIONES_MIN_ZOOM = 9;
let instOsmReloadTimer = null;
let instOsmLoading = false;

function scheduleInstalacionesOSMReload(){
  if (!map || !map.hasLayer(instalacionesOsmLayer)) return;
  clearTimeout(instOsmReloadTimer);
  instOsmReloadTimer = setTimeout(loadInstalacionesOSMInView, 500);
}

function osmInstalacionMeta(tags){
  if (tags.power === 'substation') return { icon:'⚡', label:'Subestación de tracción' };
  if (tags.railway === 'workshop') return { icon:'🔧', label:'Taller' };
  if (tags.railway === 'yard') return { icon:'🏭', label:'Nave / patio de vías' };
  return { icon:'📍', label:'Instalación' };
}

async function loadInstalacionesOSMInView(){
  if (instOsmLoading || !map) return;
  if (map.getZoom() < INSTALACIONES_MIN_ZOOM) {
    instalacionesOsmLayer.clearLayers();
    showStatus(`Acerca el zoom (≥ ${INSTALACIONES_MIN_ZOOM}) para ver talleres/naves/subestaciones de OSM`, 'info');
    return;
  }
  instOsmLoading = true;
  try {
    const b = map.getBounds();
    const bbox = `${b.getSouth()},${b.getWest()},${b.getNorth()},${b.getEast()}`;
    const query = `[out:json][timeout:25];(
      node["railway"~"^(workshop|yard)$"](${bbox});
      way["railway"~"^(workshop|yard)$"](${bbox});
      node["power"="substation"]["substation"="traction"](${bbox});
      way["power"="substation"]["substation"="traction"](${bbox});
    );out center tags 300;`;
    const r = await fetch(OVERPASS_URL, { method:'POST', body:'data=' + encodeURIComponent(query), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const json = await r.json();
    instalacionesOsmLayer.clearLayers();
    (json.elements || []).forEach(el => {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (typeof lat !== 'number' || typeof lon !== 'number') return;
      drawInstalacionOSM(el, lat, lon);
    });
  } catch(e) {
    console.warn('[Instalaciones OSM] Error:', e.message);
  } finally {
    instOsmLoading = false;
  }
}

function drawInstalacionOSM(el, lat, lon){
  const tags = el.tags || {};
  const meta = osmInstalacionMeta(tags);
  const marker = L.marker([lat, lon], {
    icon: L.divIcon({
      html: `<div style="font-size:18px;line-height:1;opacity:0.9;filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))">${meta.icon}</div>`,
      className: '', iconSize: [22,22], iconAnchor:[11,11]
    })
  }).addTo(instalacionesOsmLayer);
  const dir = [tags['addr:street'], tags['addr:housenumber'], tags['addr:postcode'], tags['addr:city']].filter(Boolean).join(' ');
  marker.bindPopup(`
    <div class="pk-popup">
      <h4>${meta.icon} ${esc(tags.name || meta.label)}</h4>
      <div class="pk-popup-row"><span>Tipo</span><strong>${esc(meta.label)}</strong></div>
      ${tags.operator ? `<div class="pk-popup-row"><span>Operador</span><strong>${esc(tags.operator)}</strong></div>` : ''}
      ${tags.voltage ? `<div class="pk-popup-row"><span>Tensión</span><strong>${esc(tags.voltage)} V</strong></div>` : ''}
      ${dir ? `<div class="pk-popup-row"><span>Dirección</span><strong>${esc(dir)}</strong></div>` : ''}
      <div class="pk-popup-row"><span>Coordenadas</span><strong>${lat.toFixed(5)}, ${lon.toFixed(5)}</strong></div>
      <p class="hint">Fuente: OpenStreetMap (dato colaborativo, no oficial de Adif/Renfe) — puede faltar o estar desactualizado.</p>
    </div>
  `, { maxWidth:260 });
}
