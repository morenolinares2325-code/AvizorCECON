// ==========================================
// AVIZORCECON — Edge Function "chat"
// Pasa los mensajes del Asistente IA a Cohere (Chat API v2), usando una
// clave guardada como variable de entorno (secret) en Supabase, nunca en
// el código ni en el navegador. El navegador solo habla con esta función.
// ==========================================

const COHERE_API_KEY = Deno.env.get('CLIENT_KEY'); // secret guardado en Supabase con este nombre
const COHERE_MODEL = Deno.env.get('COHERE_MODEL') || 'command-r-08-2024';

// Estas dos las pone Supabase automáticamente en todas las Edge Functions,
// no hace falta configurarlas a mano.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Tope de mensajes por usuario y día (se puede cambiar con un secret
// "CHAT_DAILY_LIMIT" en Supabase sin tocar código; 50 por defecto).
const DAILY_LIMIT = parseInt(Deno.env.get('CHAT_DAILY_LIMIT') || '50', 10);

/* Antes esta función no comprobaba quién la llamaba: con el JWT que
   Supabase entrega a CUALQUIERA que se registre (incluso con una cuenta
   aún "pendiente" de aprobación por el admin), se podía usar el
   asistente IA sin que el CECON hubiera aprobado a esa persona. Ahora
   se exige: 1) un token de sesión válido, y 2) que el perfil de ese
   usuario en la tabla "profiles" tenga status = 'approved'. Devuelve
   el id del usuario (para poder aplicar el límite diario) o null si
   no está autorizado. */
async function getApprovedUserId(authHeader: string | null): Promise<string | null> {
  if (!authHeader || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return null;
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return null;

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();
  if (!user?.id) return null;

  const profileRes = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=status`,
    { headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, apikey: SUPABASE_SERVICE_ROLE_KEY } }
  );
  if (!profileRes.ok) return null;
  const rows = await profileRes.json();
  return (Array.isArray(rows) && rows[0]?.status === 'approved') ? user.id : null;
}

/* Límite diario de uso (tabla ai_usage: user_id + day + count). No es
   perfectamente atómico ante ráfagas simultáneas del mismo usuario,
   pero para un equipo como el del CECON es más que suficiente y evita
   que una cuenta aprobada agote la cuota de Cohere sin querer (por
   ejemplo dejando una pestaña abierta con algo en bucle). */
async function checkAndIncrementDailyUsage(userId: string): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return true; // si falla la comprobación, no bloqueamos
  const today = new Date().toISOString().slice(0, 10);
  const headers = {
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    'Content-Type': 'application/json',
  };

  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/ai_usage?user_id=eq.${userId}&day=eq.${today}&select=count`,
    { headers }
  );
  const rows = res.ok ? await res.json() : [];
  const current = Array.isArray(rows) && rows[0]?.count ? rows[0].count : 0;
  if (current >= DAILY_LIMIT) return false;

  await fetch(`${SUPABASE_URL}/rest/v1/ai_usage`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ user_id: userId, day: today, count: current + 1, updated_at: new Date().toISOString() }),
  });
  return true;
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

  const userId = await getApprovedUserId(req.headers.get('Authorization'));
  if (!userId) {
    return new Response(
      JSON.stringify({ error: 'Acceso no autorizado. Tu cuenta debe estar aprobada por un administrador del CECON.' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (!(await checkAndIncrementDailyUsage(userId))) {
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
