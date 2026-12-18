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

/* Antes esta función no comprobaba quién la llamaba: con el JWT que
   Supabase entrega a CUALQUIERA que se registre (incluso con una cuenta
   aún "pendiente" de aprobación por el admin), se podía usar el
   asistente IA sin que el CECON hubiera aprobado a esa persona. Ahora
   se exige: 1) un token de sesión válido, y 2) que el perfil de ese
   usuario en la tabla "profiles" tenga status = 'approved'. */
async function callerIsApproved(authHeader: string | null): Promise<boolean> {
  if (!authHeader || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) return false;
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return false;

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_SERVICE_ROLE_KEY },
  });
  if (!userRes.ok) return false;
  const user = await userRes.json();
  if (!user?.id) return false;

  const profileRes = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${user.id}&select=status`,
    { headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, apikey: SUPABASE_SERVICE_ROLE_KEY } }
  );
  if (!profileRes.ok) return false;
  const rows = await profileRes.json();
  return Array.isArray(rows) && rows[0]?.status === 'approved';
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

  if (!(await callerIsApproved(req.headers.get('Authorization')))) {
    return new Response(
      JSON.stringify({ error: 'Acceso no autorizado. Tu cuenta debe estar aprobada por un administrador del CECON.' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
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
