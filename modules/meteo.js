/* ==========================================
   AVIZORCECON — METEOROLOGÍA v1.0
   Fuente: Open-Meteo (gratuita, sin clave, API publica
   con CORS, comprobado en vivo). Da condiciones actuales
   y previsión de 3 dias para los principales corredores
   ferroviarios. Se destacan las rachas de viento fuertes
   por el riesgo real que suponen para la catenaria y los
   objetos sueltos en la via.

   NO incluye los avisos oficiales de AEMET (ola de calor,
   nivel naranja/rojo, etc.): esos solo se pueden consultar
   en bruto con una API Key gratuita de AEMET OpenData
   (https://opendata.aemet.es), que no tenemos configurada
   todavia. En cuanto el usuario consiga esa clave (es un
   alta instantanea y gratuita), se puede añadir esa capa
   encima de esto.
   ========================================== */
'use strict';

let meteoLoaded = false;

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

async function initMeteo(){
  if (meteoLoaded) return;
  meteoLoaded = true;
  const grid = document.getElementById('meteoGrid');
  if (!grid) return;
  try {
    const resultados = await Promise.all(METEO_PUNTOS.map(p => fetchMeteoPunto(p)));
    grid.innerHTML = resultados.map(renderMeteoCard).join('');
  } catch(e) {
    grid.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text-muted)">No se ha podido cargar la meteorología: ${esc(e.message)}</div>`;
    meteoLoaded = false; // permite reintentar si se vuelve a esta pestaña
  }
}

async function fetchMeteoPunto(p){
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}` +
    `&current=temperature_2m,wind_speed_10m,wind_gusts_10m,weather_code,precipitation` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max` +
    `&timezone=Europe%2FMadrid&forecast_days=3`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const json = await r.json();
  return { punto: p, data: json };
}

function renderMeteoCard({ punto, data }){
  const cur = data.current || {};
  const meta = meteoMeta(cur.weather_code);
  const rachaFuerte = (cur.wind_gusts_10m || 0) >= 70;
  const rachaAlta = !rachaFuerte && (cur.wind_gusts_10m || 0) >= 50;

  const dias = (data.daily?.time || []).map((t, i) => ({
    fecha: new Date(t).toLocaleDateString('es-ES', { weekday:'short', day:'2-digit' }),
    meta: meteoMeta(data.daily.weather_code[i]),
    max: Math.round(data.daily.temperature_2m_max[i]),
    min: Math.round(data.daily.temperature_2m_min[i]),
    racha: Math.round(data.daily.wind_gusts_10m_max[i]),
    lluvia: data.daily.precipitation_sum[i]
  }));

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
        ${rachaFuerte ? ' — ⚠️ racha fuerte' : ''}
      </div>
      ${cur.precipitation > 0 ? `<div class="meteo-rain">🌧️ Precipitación ahora: ${cur.precipitation} mm</div>` : ''}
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
