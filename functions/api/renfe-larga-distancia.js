/* ==========================================
   AVIZORCECON — Cloudflare Pages Function
   Proxy del feed oficial de Renfe (AVE/Larga y Media Distancia,
   tiempo-real.largorecorrido.renfe.com). Mismo motivo que
   renfe-cercanias.js: evitar el bloqueo por CORS en el navegador.
   ========================================== */

export async function onRequestGet() {
  try {
    const upstream = await fetch('https://tiempo-real.largorecorrido.renfe.com/renfe-visor/flotaLD.json', {
      headers: { 'User-Agent': 'AvizorCECON/1.0' },
      cf: { cacheTtl: 10, cacheEverything: true }
    });
    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
