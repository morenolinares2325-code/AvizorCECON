/* ==========================================
   AVIZORCECON — METEOROLOGÍA v8.0
   Fuente: Open-Meteo (gratuita, sin clave, API publica
   con CORS). Da condiciones actuales (con humedad, presión,
   visibilidad, sensación térmica), pronóstico horario de las
   próximas 12h, previsión de 3 dias y amanecer/anochecer.

   Mapa visual de España (Leaflet + OpenStreetMap, sin clave)
   con tres niveles de detalle segun el zoom:
     - Zoom 5-6 (por defecto): solo capitales/ciudades principales.
     - Zoom 7-8: + ciudades medianas.
     - Zoom 9+: + pueblos/localidades mas pequeñas.
   Y una capa opcional de radar de nubes/lluvia en tiempo real
   (RainViewer, gratuita y sin clave).

   NO incluye los avisos oficiales de AEMET (ola de calor,
   nivel naranja/rojo, etc.): esos solo se pueden consultar
   en bruto con una API Key gratuita de AEMET OpenData
   (https://opendata.aemet.es), que no tenemos configurada
   todavia, y además requieren un pequeño proxy de servidor
   porque AEMET no permite llamadas directas desde el
   navegador (CORS). En cuanto el usuario consiga esa clave
   (alta instantánea y gratuita), se puede añadir esa capa.
   ========================================== */
'use strict';

let meteoLoaded = false;
let meteoMap = null;
let radarLayer = null;
let radarOn = false;

// Ciudades principales: se muestran siempre y tienen tarjeta propia.
const METEO_PRINCIPALES = [
  { nombre: 'Madrid',     lat: 40.4168, lon: -3.7038 },
  { nombre: 'Barcelona',  lat: 41.3851, lon:  2.1734 },
  { nombre: 'Valencia',   lat: 39.4699, lon: -0.3763 },
  { nombre: 'Sevilla',    lat: 37.3891, lon: -5.9845 },
  { nombre: 'Zaragoza',   lat: 41.6488, lon: -0.8891 },
  { nombre: 'Bilbao',     lat: 43.2630, lon: -2.9350 },
  { nombre: 'Málaga',     lat: 36.7213, lon: -4.4214 },
  { nombre: 'A Coruña',   lat: 43.3623, lon: -8.4115 },
  { nombre: 'Valladolid', lat: 41.6523, lon: -4.7245 },
  { nombre: 'Alicante',   lat: 38.3452, lon: -0.4810 }
];

// Ciudades medianas: solo pin en el mapa (sin tarjeta), visibles a
// partir de zoom 7. Lista orientativa — se puede ajustar a las
// zonas que realmente cubra el servicio.
const METEO_MEDIANAS = [
  { nombre: 'León',      lat: 42.5987, lon: -5.5671 },
  { nombre: 'Pamplona',  lat: 42.8125, lon: -1.6458 },
  { nombre: 'Santander', lat: 43.4623, lon: -3.8099 },
  { nombre: 'Gijón',     lat: 43.5322, lon: -5.6611 },
  { nombre: 'Córdoba',   lat: 37.8882, lon: -4.7794 },
  { nombre: 'Murcia',    lat: 37.9922, lon: -1.1307 }
];

// Pueblos/localidades: solo pin, visibles a partir de zoom 9.
const METEO_PUEBLOS = [
  { nombre: 'Alcobendas', lat: 40.5470, lon: -3.6410 },
  { nombre: 'Aranjuez',   lat: 40.0320, lon: -3.6020 },
  { nombre: 'Ávila',      lat: 40.6566, lon: -4.6818 },
  { nombre: 'Segovia',    lat: 40.9429, lon: -4.1088 },
  { nombre: 'Huesca',     lat: 42.1401, lon: -0.4089 },
  { nombre: 'Tarragona',  lat: 41.1189, lon:  1.2445 },
  { nombre: 'Castellón',  lat: 39.9864, lon: -0.0513 },
  { nombre: 'Jerez',      lat: 36.6850, lon: -6.1261 }
];

const METEO_TODOS = [...METEO_PRINCIPALES, ...METEO_MEDIANAS, ...METEO_PUEBLOS];

const METEO_CODES = {
  0: { icon:'☀️', label:'Despejado' },
  1: { icon:'🌤️', label:'Poco nuboso' },
  2: { icon:'⛅', label:'Intervalos nubosos' },
  3: { icon:'☁️', label:'Nublado' },
  45:{ icon:'🌫️', label:'Niebla' }, 48:{ icon:'🌫️', label:'Niebla engelante' },
  51:{ icon:'🌦️', label:'Llovizna débil' }, 53:{ icon:'🌦️', label:'Llovizna' }, 55:{ icon:'🌦️', label:'Llovizna fuerte' },
  61:{ icon:'🌧️', label:'Lluvia débil' }, 63:{ icon:'🌧️', label:'Lluvia' }, 65:{ icon:'🌧️', label:'Lluvia fuerte' },
  71:{ icon:'🌨️', label:'Nieve débil' }, 73:{ icon:'🌨️', label:'Nieve' }, 75:{ icon:'🌨️', label:'Nieve fuerte' },
  80:{ icon:'🌦️', label:'Chubascos' }, 81:{ icon:'🌧️', label:'Chubascos fuertes' }, 82:{ icon:'⛈️', label:'Chubascos muy fuertes' },
  95:{ icon:'⛈️', label:'Tormenta' }, 96:{ icon:'⛈️', label:'Tormenta con granizo' }, 99:{ icon:'⛈️', label:'Tormenta fuerte' }
};
function meteoMeta(code){ return METEO_CODES[code] || { icon:'🌡️', label:'—' }; }

function direccionViento(grados){
  if (grados === undefined || grados === null) return '';
  const flechas = ['↓','↙','←','↖','↑','↗','→','↘'];
  return flechas[Math.round(grados / 45) % 8];
}

// Umbrales orientativos (no son los umbrales oficiales de Adif por
// tramo, que varían según la línea): se usan solo para resaltar
// visualmente rachas que, de forma general, empiezan a suponer
// riesgo para catenaria, objetos sueltos en vía y andenes.
const VIENTO_AMBAR = 50; // km/h
const VIENTO_ROJO  = 70; // km/h
const HIELO_TEMP_ACTUAL = 2; // °C
const HIELO_TEMP_MIN    = 0; // °C

const METEO_CACHE_KEY = 'avizor_meteo_cache_v2';
const METEO_CACHE_MS = 10 * 60 * 1000; // 10 minutos

async function initMeteo(){
  if (meteoLoaded) return;
  meteoLoaded = true;
  const grid = document.getElementById('meteoGrid');
  if (!grid) return;

  document.getElementById('meteoRadarBtn')?.addEventListener('click', toggleRadar);

  const cached = leerMeteoCache();
  if (cached) {
    grid.innerHTML = cached.filter(r => r.punto.tier === 'principal').map(renderMeteoCard).join('');
    initMeteoMap(cached);
    return;
  }

  try {
    const resultados = await fetchMeteoTodos();
    grid.innerHTML = resultados.filter(r => r.punto.tier === 'principal').map(renderMeteoCard).join('');
    initMeteoMap(resultados);
    guardarMeteoCache(resultados);
  } catch(e) {
    grid.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text-muted)">No se ha podido cargar la meteorología: ${esc(e.message)}<br><button class="btn-secondary" style="margin-top:10px" onclick="meteoLoaded=false;initMeteo();">Reintentar</button></div>`;
    meteoLoaded = false;
  }
}

function esperar(ms){ return new Promise(res => setTimeout(res, ms)); }

function leerMeteoCache(){
  try {
    const raw = sessionStorage.getItem(METEO_CACHE_KEY);
    if (!raw) return null;
    const { ts, resultados } = JSON.parse(raw);
    if (Date.now() - ts > METEO_CACHE_MS) return null;
    return resultados;
  } catch { return null; }
}
function guardarMeteoCache(resultados){
  try { sessionStorage.setItem(METEO_CACHE_KEY, JSON.stringify({ ts: Date.now(), resultados })); } catch {}
}

async function fetchMeteoTodos(intentos = 3){
  const lats = METEO_TODOS.map(p => p.lat).join(',');
  const lons = METEO_TODOS.map(p => p.lon).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,surface_pressure,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m,weather_code,precipitation` +
    `&hourly=temperature_2m,weather_code,wind_gusts_10m,precipitation` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max,sunrise,sunset` +
    `&timezone=Europe%2FMadrid&forecast_days=3`;
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (r.status === 429 && intentos > 0) {
    await esperar(1500);
    return fetchMeteoTodos(intentos - 1);
  }
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const json = await r.json();
  const lista = Array.isArray(json) ? json : [json];
  const marcarTier = (arr, tier) => arr.map(p => ({ ...p, tier }));
  const puntos = [
    ...marcarTier(METEO_PRINCIPALES, 'principal'),
    ...marcarTier(METEO_MEDIANAS, 'mediana'),
    ...marcarTier(METEO_PUEBLOS, 'pueblo')
  ];
  return puntos.map((p, i) => ({ punto: p, data: lista[i] }));
}

/* Próximas 12h a partir de la hora actual, cada 2h (6 franjas) */
function proximasHoras(data){
  const horas = data.hourly?.time || [];
  if (!horas.length) return [];
  const ahora = Date.now();
  let idx = horas.findIndex(t => new Date(t).getTime() >= ahora);
  if (idx < 0) idx = 0;
  const franjas = [];
  for (let i = idx; i < horas.length && franjas.length < 6; i += 2) {
    franjas.push({
      hora: new Date(horas[i]).toLocaleTimeString('es-ES', { hour: '2-digit' }),
      meta: meteoMeta(data.hourly.weather_code[i]),
      temp: Math.round(data.hourly.temperature_2m[i])
    });
  }
  return franjas;
}

function horaCorta(iso){
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function renderMeteoCard({ punto, data }){
  const cur = data.current || {};
  const meta = meteoMeta(cur.weather_code);
  const racha = cur.wind_gusts_10m || 0;
  const rachaFuerte = racha >= VIENTO_ROJO;
  const rachaAlta = !rachaFuerte && racha >= VIENTO_AMBAR;

  const minHoy = data.daily?.temperature_2m_min?.[0];
  const hieloRiesgo = (cur.temperature_2m <= HIELO_TEMP_ACTUAL) || (minHoy !== undefined && minHoy <= HIELO_TEMP_MIN);

  const dias = (data.daily?.time || []).map((t, i) => ({
    fecha: new Date(t).toLocaleDateString('es-ES', { weekday:'short', day:'2-digit' }),
    meta: meteoMeta(data.daily.weather_code[i]),
    max: Math.round(data.daily.temperature_2m_max[i]),
    min: Math.round(data.daily.temperature_2m_min[i]),
    racha: Math.round(data.daily.wind_gusts_10m_max[i]),
    lluvia: data.daily.precipitation_sum[i]
  }));

  const horas = proximasHoras(data);
  const sunrise = horaCorta(data.daily?.sunrise?.[0]);
  const sunset = horaCorta(data.daily?.sunset?.[0]);
  const visibilidadKm = cur.visibility !== undefined ? Math.round(cur.visibility / 1000 * 10) / 10 : null;
  const visBaja = visibilidadKm !== null && visibilidadKm < 1;

  return `
    <div class="meteo-card${rachaFuerte ? ' meteo-card-alerta' : ''}">
      <div class="meteo-card-head">
        <strong>${esc(punto.nombre)}</strong>
        <span>${meta.icon}</span>
      </div>
      <div class="meteo-now">
        <span class="meteo-temp">${Math.round(cur.temperature_2m)}°C</span>
        <span class="meteo-desc">${esc(meta.label)}</span>
      </div>
      <div class="meteo-sens">Sensación ${Math.round(cur.apparent_temperature)}°C · Humedad ${Math.round(cur.relative_humidity_2m)}%</div>
      <div class="meteo-wind${rachaFuerte ? ' meteo-wind-rojo' : rachaAlta ? ' meteo-wind-ambar' : ''}">
        💨 Viento ${Math.round(cur.wind_speed_10m)} km/h ${direccionViento(cur.wind_direction_10m)} · racha ${Math.round(cur.wind_gusts_10m)} km/h
        ${rachaFuerte ? ' — ⚠️ riesgo para catenaria y vía' : rachaAlta ? ' — racha alta' : ''}
      </div>
      ${hieloRiesgo ? `<div class="meteo-hielo">🧊 Riesgo de hielo/escarcha en vía y andenes</div>` : ''}
      ${cur.precipitation > 0 ? `<div class="meteo-rain">🌧️ Precipitación ahora: ${cur.precipitation} mm</div>` : ''}

      <div class="meteo-metrics">
        <div class="meteo-metric"><span class="k">Presión</span><span class="v">${Math.round(cur.surface_pressure)} hPa</span></div>
        <div class="meteo-metric"><span class="k">Visibilidad</span><span class="v${visBaja ? ' ice' : ''}">${visibilidadKm !== null ? visibilidadKm + ' km' : '—'}</span></div>
        <div class="meteo-metric"><span class="k">Amanece</span><span class="v">${sunrise}</span></div>
        <div class="meteo-metric"><span class="k">Anochece</span><span class="v">${sunset}</span></div>
      </div>

      ${horas.length ? `
      <div class="meteo-hourly">
        ${horas.map(h => `
          <div class="meteo-hour">
            <span class="meteo-hour-label">${esc(h.hora)}h</span>
            <span>${h.meta.icon}</span>
            <span class="meteo-hour-temp">${h.temp}°</span>
          </div>
        `).join('')}
      </div>` : ''}
      <div class="meteo-days">
        ${dias.map(d => `
          <div class="meteo-day">
            <span class="meteo-day-label">${esc(d.fecha)}</span>
            <span>${d.meta.icon}</span>
            <span class="meteo-day-temps">${d.max}° / ${d.min}°</span>
            <span class="meteo-day-sub">💨${d.racha} · 🌧️${d.lluvia}mm</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

/* ---------- Mapa visual de España (Leaflet) ---------- */
function initMeteoMap(resultados){
  const el = document.getElementById('meteoMap');
  if (!el || typeof L === 'undefined') return;

  if (meteoMap) { meteoMap.remove(); meteoMap = null; }
  meteoMap = L.map(el, { zoomControl: true, attributionControl: true, maxZoom: 11, minZoom: 5 }).setView([40.2, -3.6], 5.6);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 11, minZoom: 5, className: 'meteo-tile-dark',
    attribution: '&copy; OpenStreetMap'
  }).addTo(meteoMap);

  const gruposPorTier = { principal: [], mediana: [], pueblo: [] };

  resultados.forEach(({ punto, data }) => {
    const cur = data.current || {};
    const meta = meteoMeta(cur.weather_code);
    const racha = cur.wind_gusts_10m || 0;
    const minHoy = data.daily?.temperature_2m_min?.[0];
    const hieloRiesgo = (cur.temperature_2m <= HIELO_TEMP_ACTUAL) || (minHoy !== undefined && minHoy <= HIELO_TEMP_MIN);

    let claseAlerta = '';
    if (racha >= VIENTO_ROJO) claseAlerta = 'meteo-pin-rojo';
    else if (racha >= VIENTO_AMBAR) claseAlerta = 'meteo-pin-ambar';
    else if (hieloRiesgo) claseAlerta = 'meteo-pin-hielo';

    const esMenor = punto.tier !== 'principal';
    const icon = L.divIcon({
      className: 'meteo-pin-wrap',
      html: `<div class="meteo-pin ${claseAlerta}${esMenor ? ' meteo-pin-menor' : ''}">
               <span class="meteo-pin-icon">${meta.icon}</span>
               <span class="meteo-pin-temp">${Math.round(cur.temperature_2m)}°</span>
             </div>
             <div class="meteo-pin-label${esMenor ? ' meteo-pin-label-menor' : ''}">${esc(punto.nombre)}</div>`,
      iconSize: esMenor ? [48, 36] : [60, 46],
      iconAnchor: esMenor ? [24, 18] : [30, 23]
    });

    const marker = L.marker([punto.lat, punto.lon], { icon })
      .bindPopup(`<strong>${esc(punto.nombre)}</strong><br>${esc(meta.label)}, ${Math.round(cur.temperature_2m)}°C<br>💨 racha ${Math.round(racha)} km/h${hieloRiesgo ? '<br>🧊 riesgo de hielo/escarcha' : ''}`);

    gruposPorTier[punto.tier].push(marker);
  });

  const capaPrincipal = L.layerGroup(gruposPorTier.principal).addTo(meteoMap);
  const capaMediana = L.layerGroup(gruposPorTier.mediana);
  const capaPueblo = L.layerGroup(gruposPorTier.pueblo);

  function actualizarCapasPorZoom(){
    const z = meteoMap.getZoom();
    const tierEl = document.getElementById('meteoZoomTier');
    if (z >= 9) {
      if (!meteoMap.hasLayer(capaMediana)) capaMediana.addTo(meteoMap);
      if (!meteoMap.hasLayer(capaPueblo)) capaPueblo.addTo(meteoMap);
      if (tierEl) tierEl.textContent = 'Capitales + ciudades + pueblos';
    } else if (z >= 7) {
      if (!meteoMap.hasLayer(capaMediana)) capaMediana.addTo(meteoMap);
      if (meteoMap.hasLayer(capaPueblo)) meteoMap.removeLayer(capaPueblo);
      if (tierEl) tierEl.textContent = 'Capitales + ciudades medianas';
    } else {
      if (meteoMap.hasLayer(capaMediana)) meteoMap.removeLayer(capaMediana);
      if (meteoMap.hasLayer(capaPueblo)) meteoMap.removeLayer(capaPueblo);
      if (tierEl) tierEl.textContent = 'Capitales';
    }
  }
  meteoMap.on('zoomend', actualizarCapasPorZoom);
  actualizarCapasPorZoom();

  setTimeout(() => meteoMap && meteoMap.invalidateSize(), 150);
}

/* ---------- Radar de nubes/lluvia (RainViewer, gratuito, sin clave) ---------- */
async function toggleRadar(){
  const btn = document.getElementById('meteoRadarBtn');
  if (!meteoMap) return;

  if (radarOn && radarLayer) {
    meteoMap.removeLayer(radarLayer);
    radarLayer = null;
    radarOn = false;
    btn?.classList.remove('active');
    return;
  }

  try {
    if (btn) btn.textContent = '⏳ Cargando radar…';
    const r = await fetch('https://api.rainviewer.com/public/weather-maps.json', { signal: AbortSignal.timeout(10000) });
    const json = await r.json();
    const frames = json?.radar?.past || [];
    const ultimo = frames[frames.length - 1];
    if (!ultimo) throw new Error('Sin datos de radar disponibles ahora mismo');
    radarLayer = L.tileLayer(
      `https://tilecache.rainviewer.com${ultimo.path}/256/{z}/{x}/{y}/2/1_1.png`,
      { opacity: 0.55, maxZoom: 11, minZoom: 5 }
    ).addTo(meteoMap);
    radarOn = true;
    btn?.classList.add('active');
  } catch(e) {
    showToast?.('No se ha podido cargar el radar de lluvia: ' + e.message, 'error');
  } finally {
    if (btn) btn.textContent = '🌧️ Nubes y lluvia (radar)';
  }
}
