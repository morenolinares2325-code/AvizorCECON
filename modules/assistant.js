/* ==========================================
   AVIZORCECON — ASSISTANT MODULE
   Asistente IA ferroviario/seguridad
   Uses OpenAI-compatible API via Supabase Edge Function
   ========================================== */

let assistantLoaded = false;
let chatHistory = [];

function initAssistant() {
  if (assistantLoaded) return;
  assistantLoaded = true;

  document.getElementById('sendChatBtn')?.addEventListener('click', sendChatMessage);
  document.getElementById('chatInput')?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  });

  // Quick queries
  document.querySelectorAll('.quick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = btn.dataset.query;
      if (q) sendChatMessage(q);
    });
  });
}

/* ---------- Enviar mensaje ---------- */
async function sendChatMessage(presetText) {
  const input = document.getElementById('chatInput');
  const text = presetText || input?.value?.trim();
  if (!text) return;

  if (input) input.value = '';

  appendMessage('user', text);
  chatHistory.push({ role: 'user', content: text });

  // Spinner
  const thinkingId = appendThinking();

  try {
    // Intentar con la Edge Function de Supabase (si está configurada)
    const reply = await callAssistantAPI(text);
    removeThinking(thinkingId);
    appendMessage('assistant', reply);
    chatHistory.push({ role: 'assistant', content: reply });
  } catch (e) {
    removeThinking(thinkingId);
    // Fallback: respuestas locales basadas en palabras clave
    const reply = localFallback(text);
    appendMessage('assistant', reply);
    chatHistory.push({ role: 'assistant', content: reply });
  }

  scrollChat();
}

/* ---------- Llamada a la API (Supabase Edge Function) ---------- */
async function callAssistantAPI(userMessage) {
  // Cargar documentos de contexto de la BD
  const contextDocs = await getContextDocs();

  const systemPrompt = buildSystemPrompt(contextDocs);

  // La Edge Function debe estar creada en Supabase:
  // supabase/functions/chat/index.ts
  // que llama a OpenAI/Anthropic con el system prompt CECON
  const res = await fetch(`${SUPABASE_URL}/functions/v1/chat`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${getToken()}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: systemPrompt },
        ...chatHistory.slice(-10)  // últimos 10 mensajes para contexto
      ]
    })
  });

  if (!res.ok) throw new Error('Edge Function no disponible');
  const data = await res.json();
  return data.reply || data.content || data.message || 'Sin respuesta';
}

/* ---------- System prompt CECON ---------- */
function buildSystemPrompt(contextDocs) {
  let base = `Eres el asistente de IA del CECON (Centro de Coordinación y Control de Emergencias de Renfe), disponible 24 horas para apoyar a los operadores de seguridad ferroviaria.

FUNCIONES CECON:
- Respuesta a emergencias en tiempo real en la red Renfe
- Coordinación con Policía Nacional, Guardia Civil y seguridad privada
- Gestión de alarmas Integra en instalaciones ferroviarias
- Apoyo a vigilantes de seguridad privada en entorno ferroviario

TELÉFONOS DE EMERGENCIA:
- CECON (Renfe): 222
- Emergencias generales: 112
- Renfe-CECON mercancías peligrosas: 222

ALARMAS INTEGRA:
- Tamper (manipulación): verificar físicamente el detector afectado
- Zona en alarma: activación de sensor en zona concreta — verificar presencia
- Fallo de comunicación: revisar cableado y central
- Alarma técnica: problema en el propio sistema — llamar a mantenimiento

MARCO LEGAL APLICABLE:
- Ley 5/2014 de Seguridad Privada y su reglamento
- Reglamento General de Circulación Ferroviaria (RGCF)
- Instrucciones Técnicas de Seguridad (ITS) de Adif
- Real Decreto 2387/2004 sobre Reglamento del Sector Ferroviario

INSTRUCCIONES:
- Responde siempre en español
- Sé preciso y operativo — los operadores necesitan información concreta
- Cuando des protocolos, usa pasos numerados claros
- Si no estás seguro de un dato específico, indícalo claramente
- Prioriza siempre la seguridad de personas sobre bienes materiales`;

  if (contextDocs.length) {
    base += '\n\nDOCUMENTOS ADICIONALES DE CONTEXTO:\n';
    contextDocs.forEach(doc => {
      base += `\n--- ${doc.filename} ---\n${doc.content.slice(0, 2000)}\n`;
    });
  }

  return base;
}

/* ---------- Docs de contexto ---------- */
async function getContextDocs() {
  try {
    const res = await supaFetch('ai_context_files?select=filename,content&order=created_at.desc&limit=5');
    return await res.json();
  } catch { return []; }
}

/* ---------- Fallback local (sin API) ---------- */
function localFallback(text) {
  const q = text.toLowerCase();

  if (q.includes('integra') || q.includes('alarma') || q.includes('tamper')) {
    return `**Alarmas Integra — Guía rápida:**

1. **Tamper / Manipulación**: Alguien ha abierto o tocado físicamente un detector. Verificar físicamente la zona. Si no hay causa justificada, escalar a jefe de turno.

2. **Zona en alarma**: Sensor activado en zona concreta. Verificar presencia en el área. Si es real, activar protocolo de incidencia.

3. **Fallo de comunicación**: Revisar cableado de la central. Si persiste, contactar mantenimiento.

4. **Alarma técnica**: Problema interno del sistema. Contactar empresa mantenedora.

📞 Central de alarmas CECON: **222**`;
  }

  if (q.includes('evacuación') || q.includes('evacuar')) {
    return `**Protocolo de evacuación de tren:**

1. Recibir confirmación del maquinista o revisor
2. Contactar CECON: **222** e informar de posición y número de viajeros
3. Activar servicio de emergencias si hay heridos: **112**
4. Coordinar con personal de Renfe la evacuación ordenada
5. No permitir acceso a vía sin autorización del responsable ferroviario
6. Mantener registro de la incidencia para el informe posterior

⚠️ La vía ferroviaria es zona de riesgo extremo. Nunca cruzar sin señal clara de vía libre.`;
  }

  if (q.includes('persona en la vía') || q.includes('persona en vía')) {
    return `**PROTOCOLO URGENTE — Persona en la vía:**

1. ⚠️ **INMEDIATO**: Contactar con Control de Tráfico / CECON: **222**
2. Dar posición exacta (PK, estación, vía)
3. No bajar a la vía sin autorización — riesgo mortal
4. Si la persona está en peligro inminente: **112**
5. Intentar comunicación visual o verbal desde zona segura
6. Registrar hora, posición y descripción para el informe

La interrupción de circulación la ordena únicamente Control de Tráfico de Adif.`;
  }

  if (q.includes('teléfono') || q.includes('emergencia') || q.includes('contacto')) {
    return `**Teléfonos de emergencia CECON:**

📞 **CECON Renfe**: 222 (24h, nacional)
📞 **Emergencias**: 112
📞 **Policía Nacional**: 091
📞 **Guardia Civil**: 062
📞 **Bomberos**: 080

Para mercancías peligrosas, el 222 de Renfe-CECON es el primer contacto nacional. Cada CC.AA. tiene también sus propios teléfonos de gestión de emergencias.`;
  }

  if (q.includes('incendio') || q.includes('fuego')) {
    return `**Protocolo de incendio en estación ferroviaria:**

1. Activar alarma de incendios del edificio
2. Llamar al **112** — informar: ubicación exacta, magnitud aproximada, presencia de personas
3. Contactar CECON: **222** — informar para posible interrupción de servicios
4. Evacuar la zona siguiendo plan de emergencias de la estación
5. No usar ascensores
6. Ayudar a personas con movilidad reducida si es seguro hacerlo
7. Esperar a Bomberos en punto de reunión

⛔ No intentar apagar incendios de gran magnitud. Prioridad: evacuar personas.`;
  }

  if (q.includes('ley') && q.includes('seguridad privada') || q.includes('5/2014')) {
    return `**Ley 5/2014 de Seguridad Privada — Aspectos clave:**

**Uso proporcional de la fuerza (Art. 8):** El personal de seguridad privada solo puede usar la fuerza cuando sea estrictamente necesaria, proporcionada al riesgo y como último recurso.

**Funciones del vigilante en entorno ferroviario:**
- Protección de bienes e instalaciones
- Verificación de accesos
- Apoyo a Fuerzas y Cuerpos de Seguridad del Estado
- NO pueden realizar detenciones salvo flagrante delito

**Obligaciones:**
- Identificarse como seguridad privada cuando se lo requieran
- Dar aviso inmediato a las FCSE ante delitos
- Elaborar informe de cualquier incidencia relevante

La actuación siempre debe quedar documentada en el parte de incidencias.`;
  }

  if (q.includes('paquete') || q.includes('sospechoso') || q.includes('artefacto')) {
    return `**Protocolo paquete / objeto sospechoso:**

1. **NO tocar, mover ni abrir** el objeto
2. Despejar la zona — radio mínimo 100m en interior, 200m en exterior
3. Llamar al **112** — informar posición exacta y descripción del objeto
4. Contactar CECON: **222**
5. No usar teléfonos móviles ni radio cerca del objeto (mínimo 25m)
6. Cortar accesos y registrar personas que hayan estado cerca
7. Esperar instrucciones de FCSE / TEDAX

⛔ La decisión de desactivar o retirar el objeto corresponde exclusivamente a TEDAX/policía.`;
  }

  // Respuesta genérica
  return `Entendido. Para darte una respuesta más precisa sobre este tema, necesito que el administrador configure la conexión con el modelo de IA en el panel de administración (Edge Function de Supabase).

Mientras tanto, puedo ayudarte con consultas sobre:
• Protocolos de alarma Integra
• Evacuación de trenes
• Persona en la vía
• Teléfonos de emergencia CECON
• Ley de Seguridad Privada
• Incendios en estación
• Paquetes sospechosos

¿Puedo ayudarte con alguno de estos temas?`;
}

/* ---------- UI del chat ---------- */
function appendMessage(role, text) {
  const container = document.getElementById('chatMessages');
  if (!container) return;

  const div = document.createElement('div');
  div.className = `chat-msg ${role}`;

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  // Markdown muy simple: negrita, listas, saltos de línea
  bubble.innerHTML = simpleMarkdown(text);

  div.appendChild(bubble);
  container.appendChild(div);
  scrollChat();
}

function appendThinking() {
  const container = document.getElementById('chatMessages');
  if (!container) return null;

  const id = 'thinking-' + Date.now();
  const div = document.createElement('div');
  div.id = id;
  div.className = 'chat-msg assistant thinking';
  div.innerHTML = '<div class="msg-bubble"><span class="thinking-dots">Pensando<span>.</span><span>.</span><span>.</span></span></div>';
  container.appendChild(div);
  scrollChat();
  return id;
}

function removeThinking(id) {
  if (id) document.getElementById(id)?.remove();
}

function scrollChat() {
  const container = document.getElementById('chatMessages');
  if (container) container.scrollTop = container.scrollHeight;
}

/* ---------- Markdown mínimo ---------- */
function simpleMarkdown(text) {
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/^(\d+)\.\s(.+)$/gm, '<li>$2</li>')
    .replace(/(<li>.*<\/li>)/gs, '<ol>$1</ol>')
    .replace(/^•\s(.+)$/gm, '<li>$1</li>')
    .replace(/^-\s(.+)$/gm, '<li>$1</li>')
    .replace(/⚠️|📞|📋|⛔|⚡/g, m => m)
    .replace(/\n{2,}/g, '</p><p>')
    .replace(/\n/g, '<br>')
    .replace(/^/, '<p>').replace(/$/, '</p>');
}
