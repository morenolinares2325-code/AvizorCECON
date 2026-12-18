// ==========================================
// AVIZORCECON — Edge Function "chat"
// Pasa los mensajes del Asistente IA a Cohere (Chat API v2), usando una
// clave guardada como variable de entorno (secret) en Supabase, nunca en
// el código ni en el navegador. El navegador solo habla con esta función.
// ==========================================

const COHERE_API_KEY = Deno.env.get('CLIENT_KEY'); // secret guardado en Supabase con este nombre
const COHERE_MODEL = Deno.env.get('COHERE_MODEL') || 'command-r-08-2024';

// URL y clave "anon" del proyecto: son las mismas que ya están, a la
// vista de cualquiera, en js/config.js del frontend (la clave "anon"
// es pública a propósito, no es un secreto). Se ponen fijas aquí en
// vez de depender de que Supabase inyecte SUPABASE_URL/SERVICE_ROLE_KEY
// como variables de entorno automáticas: esa dependencia es la que
// probablemente hacía fallar esta función para todo el mundo (incluido
// el admin), no solo para cuentas no aprobadas.
const SUPABASE_URL = 'https://ssaxpevqigqoycggcrnu.supabase.co';
const SUPABASE_ANON = 'sb_publishable_u-5NZF0jZYy3ced5rFVOPw_B8ZRjIw8';

// Tope de mensajes por usuario y día (se puede cambiar con un secret
// "CHAT_DAILY_LIMIT" en Supabase sin tocar código; 50 por defecto).
const DAILY_LIMIT = parseInt(Deno.env.get('CHAT_DAILY_LIMIT') || '50', 10);

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/* Comprueba que quien llama tiene una sesión válida Y que su perfil
   está aprobado. Usa el propio token del usuario (igual que supaFetch
   en el frontend) en vez de una clave de servicio: así no depende de
   que Supabase inyecte esa clave en esta función. Devuelve el id del
   usuario o null si no está autorizado. */
async function getApprovedUserId(authHeader: string | null): Promise<string | null> {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON },
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();
  if (!user?.id) return null;

  // Un usuario puede leer su propia fila de "profiles" con su propio
  // token (misma política que ya usa el resto de la app).
  const profileRes = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=status`,
    { headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON } }
  );
  if (!profileRes.ok) return null;
  const rows = await profileRes.json();
  return (Array.isArray(rows) && rows[0]?.status === 'approved') ? user.id : null;
}

/* Límite diario de uso (tabla ai_usage: user_id + day + count). Usa
   también el token del propio usuario; hace falta la política de
   "ai_usage: el usuario puede leer/escribir su propia fila" (ver
   supabase/sql). Si algo falla aquí (tabla sin política, sin
   conexión...), NO se bloquea al usuario — solo se deja de contar. */
async function checkAndIncrementDailyUsage(userId: string, token: string): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  const headers = {
    Authorization: `Bearer ${token}`,
    apikey: SUPABASE_ANON,
    'Content-Type': 'application/json',
  };

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/ai_usage?user_id=eq.${userId}&day=eq.${today}&select=count`,
      { headers }
    );
    if (!res.ok) return true; // sin política RLS todavía, por ejemplo: no bloquear
    const rows = await res.json();
    const current = Array.isArray(rows) && rows[0]?.count ? rows[0].count : 0;
    if (current >= DAILY_LIMIT) return false;

    await fetch(`${SUPABASE_URL}/rest/v1/ai_usage`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ user_id: userId, day: today, count: current + 1, updated_at: new Date().toISOString() }),
    });
    return true;
  } catch (e) {
    return true;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (!COHERE_API_KEY) {
    return new Response(
      JSON.stringify({ error: 'CLIENT_KEY no configurada en los secrets de este proyecto de Supabase' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const authHeader = req.headers.get('Authorization');
  const userId = await getApprovedUserId(authHeader);
  if (!userId) {
    return new Response(
      JSON.stringify({ error: 'Acceso no autorizado. Tu cuenta debe estar aprobada por un administrador del CECON.' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const token = (authHeader || '').replace(/^Bearer\s+/i, '');
  if (!(await checkAndIncrementDailyUsage(userId, token))) {
    return new Response(
      JSON.stringify({ error: `Has alcanzado el límite de ${DAILY_LIMIT} mensajes del asistente por hoy. Vuelve a probar mañana.` }),
      { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    const { messages } = await req.json();
    if (!Array.isArray(messages) || !messages.length) {
      throw new Error('Falta "messages" en el cuerpo de la petición');
    }

    const cohereRes = await fetch('https://api.cohere.com/v2/chat', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${COHERE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: COHERE_MODEL,
        messages,
        max_tokens: 500,
      }),
    });

    if (!cohereRes.ok) {
      const errText = await cohereRes.text();
      throw new Error(`Cohere ${cohereRes.status}: ${errText}`);
    }

    const data = await cohereRes.json();
    const text =
      data?.message?.content?.find((c: any) => c.type === 'text')?.text ||
      data?.message?.content?.[0]?.text ||
      'Sin respuesta';

    return new Response(JSON.stringify({ reply: text }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
