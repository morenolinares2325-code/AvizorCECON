/* ==========================================
   AVIZORCECON — METEOROLOGÍA v7.10
   Fuente: Open-Meteo (gratuita, sin clave, API publica
   con CORS, comprobado en vivo). Da condiciones actuales,
   pronóstico horario (próximas 12h) y previsión de 3 dias
   para los principales corredores ferroviarios. Se destacan
   las rachas de viento fuertes (riesgo para la catenaria y
   objetos sueltos en la vía) y el riesgo de hielo/escarcha
   (temperaturas bajas, relevante para andenes y vía).

   Incluye un mapa visual de España (Leaflet, ya cargado en
   la app para el módulo de Mapa Ferroviario) con un marcador
   por ciudad, a modo de mapa meteorológico profesional.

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

const METEO_PUNTOS = [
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

// Umbrales orientativos (no son los umbrales oficiales de Adif por
// tramo, que varían según la línea): se usan solo para resaltar
// visualmente rachas que, de forma general, empiezan a suponer
// riesgo para catenaria, objetos sueltos en vía y andenes.
const VIENTO_AMBAR = 50; // km/h
const VIENTO_ROJO  = 70; // km/h
// Riesgo de hielo/escarcha: temperatura actual baja o mínima prevista
// hoy igual o por debajo de 0°C (relevante para andenes y vía, sobre
// todo con cielo despejado y humedad alta durante la noche).
const HIELO_TEMP_ACTUAL = 2; // °C
const HIELO_TEMP_MIN    = 0; // °C

const METEO_CACHE_KEY = 'avizor_meteo_cache_v1';
const METEO_CACHE_MS = 10 * 60 * 1000; // 10 minutos: evita repetir llamadas al reabrir la pestaña

async function initMeteo(){
  if (meteoLoaded) return;
  meteoLoaded = true;
  const grid = document.getElementById('meteoGrid');
  if (!grid) return;

  // Si hay datos en caché recientes, se usan directamente (sin llamar a la API)
  const cached = leerMeteoCache();
  if (cached) {
    grid.innerHTML = cached.map(renderMeteoCard).join('');
    initMeteoMap(cached);
    return;
  }

  try {
    // Las 10 ciudades se piden en UNA sola llamada (Open-Meteo admite
    // varias coordenadas separadas por comas y devuelve un array).
    // Antes se hacian 10 peticiones por separado, lo que disparaba el
    // limite de peticiones por minuto de Open-Meteo (HTTP 429),
    // sobre todo en redes corporativas donde muchos usuarios
    // comparten la misma IP de salida (p.ej. detras de un proxy).
    const resultados = await fetchMeteoTodos();
    grid.innerHTML = resultados.map(renderMeteoCard).join('');
    initMeteoMap(resultados);
    guardarMeteoCache(resultados);
  } catch(e) {
    grid.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text-muted)">No se ha podido cargar la meteorología: ${esc(e.message)}<br><button class="btn-secondary" style="margin-top:10px" onclick="meteoLoaded=false;initMeteo();">Reintentar</button></div>`;
    meteoLoaded = false; // permite reintentar si se vuelve a esta pestaña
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
  const lats = METEO_PUNTOS.map(p => p.lat).join(',');
  const lons = METEO_PUNTOS.map(p => p.lon).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&current=temperature_2m,wind_speed_10m,wind_gusts_10m,weather_code,precipitation` +
    `&hourly=temperature_2m,weather_code,wind_gusts_10m,precipitation` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max` +
    `&timezone=Europe%2FMadrid&forecast_days=3`;
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (r.status === 429 && intentos > 0) {
    await esperar(1500);
    return fetchMeteoTodos(intentos - 1);
  }
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const json = await r.json();
  // Con varias coordenadas, Open-Meteo devuelve un array (uno por punto,
  // en el mismo orden en que se pidieron); con una sola, un objeto suelto.
  const lista = Array.isArray(json) ? json : [json];
  return METEO_PUNTOS.map((p, i) => ({ punto: p, data: lista[i] }));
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
      temp: Math.round(data.hourly.temperature_2m[i]),
      racha: Math.round(data.hourly.wind_gusts_10m[i]),
      lluvia: data.hourly.precipitation[i]
    });
  }
  return franjas;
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
      <div class="meteo-wind${rachaFuerte ? ' meteo-wind-rojo' : rachaAlta ? ' meteo-wind-ambar' : ''}">
        💨 Viento ${Math.round(cur.wind_speed_10m)} km/h · racha ${Math.round(cur.wind_gusts_10m)} km/h
        ${rachaFuerte ? ' — ⚠️ riesgo para catenaria y vía' : rachaAlta ? ' — racha alta' : ''}
      </div>
      ${hieloRiesgo ? `<div class="meteo-hielo">🧊 Riesgo de hielo/escarcha en vía y andenes</div>` : ''}
      ${cur.precipitation > 0 ? `<div class="meteo-rain">🌧️ Precipitación ahora: ${cur.precipitation} mm</div>` : ''}
      ${horas.length ? `
      <div class="meteo-hourly">
        ${horas.map(h => `
          <div class="meteo-hour">
            <span class="meteo-hour-label">${esc(h.hora)}h</span>
            <span>${h.meta.icon}</span>
            <span class="meteo-hour-temp">${h.temp}°</span>
            <span class="meteo-hour-sub">💨${h.racha}</span>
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
  meteoMap = L.map(el, { zoomControl: true, attributionControl: true }).setView([40.2, -3.6], 5.6);
  // OpenStreetMap estandar (gratis, sin API key, sin registro) con un
  // filtro CSS que lo pone en modo oscuro para que encaje con el resto
  // de la app (evita depender de proveedores de pago tipo Carto).
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 10, minZoom: 5, className: 'meteo-tile-dark',
    attribution: '&copy; OpenStreetMap'
  }).addTo(meteoMap);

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

    const icon = L.divIcon({
      className: 'meteo-pin-wrap',
      html: `<div class="meteo-pin ${claseAlerta}">
               <span class="meteo-pin-icon">${meta.icon}</span>
               <span class="meteo-pin-temp">${Math.round(cur.temperature_2m)}°</span>
             </div>
             <div class="meteo-pin-label">${esc(punto.nombre)}</div>`,
      iconSize: [60, 46],
      iconAnchor: [30, 23]
    });

    L.marker([punto.lat, punto.lon], { icon }).addTo(meteoMap)
      .bindPopup(`<strong>${esc(punto.nombre)}</strong><br>${esc(meta.label)}, ${Math.round(cur.temperature_2m)}°C<br>💨 racha ${Math.round(racha)} km/h${hieloRiesgo ? '<br>🧊 riesgo de hielo/escarcha' : ''}`);
  });

  setTimeout(() => meteoMap && meteoMap.invalidateSize(), 150);
}
