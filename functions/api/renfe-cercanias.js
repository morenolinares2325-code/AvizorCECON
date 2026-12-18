/* ==========================================
   AVIZORCECON — Cloudflare Pages Function
   Proxy del feed oficial de Renfe (Cercanias/Rodalies, GTFS-Realtime).

   Se añadió para completar los trenes que faltaban en Cercanías, pero
   llamarlo directo desde el navegador probablemente fallaba por CORS
   (gtfsrt.renfe.com no autoriza peticiones desde otros dominios). Al
   pasar por aquí, la petición la hace el propio servidor de Cloudflare
   (sin CORS, porque no es un navegador), y el navegador solo llama a
   esta misma web (mismo origen, sin problema).
   ========================================== */

export async function onRequestGet() {
  try {
    const upstream = await fetch('https://gtfsrt.renfe.com/vehicle_positions.json', {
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
