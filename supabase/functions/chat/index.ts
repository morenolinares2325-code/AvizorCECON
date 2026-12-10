// ==========================================
// AVIZORCECON — Edge Function "chat"
// Pasa los mensajes del Asistente IA a Cohere (Chat API v2), usando una
// clave guardada como variable de entorno (secret) en Supabase, nunca en
// el código ni en el navegador. El navegador solo habla con esta función.
// ==========================================

const COHERE_API_KEY = Deno.env.get('CLIENT_KEY'); // secret guardado en Supabase con este nombre
const COHERE_MODEL = Deno.env.get('COHERE_MODEL') || 'command-r-08-2024';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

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
