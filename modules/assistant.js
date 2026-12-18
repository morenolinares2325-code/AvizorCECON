/* ==========================================
   AVIZORCECON — ASSISTANT MODULE
   Asistente IA ferroviario/seguridad
   Uses OpenAI-compatible API via Supabase Edge Function
   ========================================== */

let assistantLoaded = false;
let chatHistory = [];
let CONTEXT_DOCS = [];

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

  // Documentos de contexto (base de conocimiento, funciona sin IA externa)
  document.getElementById('openCtxDocsBtn')?.addEventListener('click', openCtxDocsModal);
  document.getElementById('closeCtxDocsModal')?.addEventListener('click', closeCtxDocsModal);
  document.getElementById('ctxDocsModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeCtxDocsModal();
  });
  document.getElementById('uploadCtxDocBtn')?.addEventListener('click', uploadCtxDoc);
  loadCtxDocs();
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
    if (e.isUserFacing) {
      // Límite diario superado o cuenta no aprobada: se avisa tal cual,
      // sin caer al asistente local (daría una respuesta que no viene
      // a cuento con lo que de verdad ha pasado).
      appendMessage('assistant', `⚠️ ${e.message}`);
      chatHistory.push({ role: 'assistant', content: e.message });
      scrollChat();
      return;
    }
    // Sin IA externa conectada (o fallo de red): buscamos primero en
    // los documentos subidos (por palabras clave) y si no hay nada,
    // en los protocolos fijos de respaldo.
    const hit = searchContextDocs(text);
    const reply = hit
      ? `📄 **Según "${hit.filename}"** _(búsqueda por palabras clave — sin IA externa conectada)_:\n\n${hit.text}`
      : localFallback(text);
    appendMessage('assistant', reply);
    chatHistory.push({ role: 'assistant', content: reply });
  }

  scrollChat();
}

/* ---------- Llamada a la API (Supabase Edge Function) ---------- */
async function callAssistantAPI(userMessage) {
  // Cargar TODOS los documentos de contexto (no solo los 5 ultimos) y
  // quedarnos solo con los fragmentos que de verdad tienen que ver con
  // la pregunta. Si en vez de esto metieramos el texto entero de cada
  // documento en cada pregunta, cuantos mas documentos subieras mas
  // tokens (y tiempo) gastaria cada respuesta, tuviera o no que ver con
  // lo preguntado -- y los documentos mas antiguos ni se usarian.
  const contextDocs = await getContextDocs();
  const relevantSnippets = getRelevantSnippets(contextDocs, userMessage);

  const systemPrompt = buildSystemPrompt(relevantSnippets);

  // La Edge Function debe estar creada en Supabase:
  // supabase/functions/chat/index.ts
  // que llama a OpenAI/Anthropic con el system prompt CECON
  const res = await fetch(`${SUPABASE_URL}/functions/v1/chat`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: systemPrompt },
        ...chatHistory.slice(-10)  // últimos 10 mensajes para contexto
      ]
    })
  });

  if (!res.ok) {
    // 403 (no aprobado) y 429 (límite diario superado) traen un mensaje
    // claro desde la propia función: se muestra tal cual en vez de caer
    // al asistente local, que daría una respuesta confusa en ese caso.
    let serverMsg = '';
    try { serverMsg = (await res.json()).error || ''; } catch(e) {}
    const err = new Error(serverMsg || 'Edge Function no disponible');
    err.isUserFacing = (res.status === 403 || res.status === 429) && !!serverMsg;
    throw err;
  }
  const data = await res.json();
  return data.reply || data.content || data.message || 'Sin respuesta';
}

/* ---------- System prompt CECON ---------- */
function buildSystemPrompt(contextDocs) {
  let base = `Eres el asistente de IA interno del CECON (Centro de Coordinación y Control de Emergencias de Renfe), disponible 24 horas.

CONTEXTO IMPORTANTE: quien te pregunta NO llama al CECON desde fuera — es personal que TRABAJA DENTRO del CECON (operadores/coordinadores de seguridad ferroviaria). Nunca le digas que "llame al CECON", "contacte con el CECON" o similar: él/ella ES el CECON. Cuando haga falta escalar o avisar a alguien, es a organismos externos (Policía Nacional, Guardia Civil, Protección Civil, mantenimiento, Adif, etc.), nunca al propio CECON.

FUNCIONES DEL CECON (las que realiza el propio operador que te pregunta):
- Respuesta a emergencias en tiempo real en la red Renfe
- Coordinación con Policía Nacional, Guardia Civil y seguridad privada
- Gestión de centrales de alarmas en instalaciones ferroviarias
- Apoyo a vigilantes de seguridad privada en entorno ferroviario

TELÉFONOS DE EMERGENCIA (externos, para avisar a otros organismos):
- Emergencias generales: 112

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
- Prioriza siempre la seguridad de personas sobre bienes materiales
- Si el operador pregunta algo que NO tiene relación con seguridad ferroviaria, emergencias, Renfe, Adif, vigilancia, alarmas, protocolos o marco legal aplicable al CECON, respóndele amablemente que solo puedes ayudar con temas de seguridad y operativa ferroviaria, y no respondas a la pregunta fuera de tema`;

  if (contextDocs.length) {
    base += '\n\nFRAGMENTOS RELEVANTES DE LOS DOCUMENTOS SUBIDOS (solo lo que tiene que ver con la pregunta del operador, no el documento entero):\n';
    contextDocs.forEach(doc => {
      base += `\n--- ${doc.filename} ---\n${doc.content}\n`;
    });
  }

  return base;
}

/* Busca, en TODOS los documentos subidos, los fragmentos (parrafos) que
   mejor casan por palabras clave con la pregunta del operador, y
   devuelve como maximo unos pocos, cada uno recortado. Asi la llamada a
   Cohere siempre lleva solo lo relevante, en vez del texto entero de
   cada documento: con 1 documento o con 100, el coste por pregunta no
   crece, y la respuesta no se diluye con paginas que no vienen a cuento. */
function getRelevantSnippets(contextDocs, query, maxSnippets = 4, maxCharsPerSnippet = 900) {
  if (!contextDocs.length) return [];
  const qWords = normTxt(query).split(/\s+/).filter(w => w.length > 2 && !CTX_STOPWORDS.has(w));
  if (!qWords.length) return [];

  const scored = [];
  contextDocs.forEach(doc => {
    const paras = (doc.content || '').split(/\n\s*\n+/).map(p => p.trim()).filter(p => p.length > 25);
    paras.forEach(p => {
      const np = normTxt(p);
      let score = 0;
      qWords.forEach(w => { if (np.includes(w)) score++; });
      if (score > 0) scored.push({ score, filename: doc.filename, text: p });
    });
  });

  const minScore = Math.max(1, Math.ceil(qWords.length * 0.3));
  return scored
    .filter(s => s.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSnippets)
    .map(s => ({
      filename: s.filename,
      content: s.text.length > maxCharsPerSnippet ? s.text.slice(0, maxCharsPerSnippet) + '…' : s.text
    }));
}

/* ---------- Docs de contexto ---------- */
async function getContextDocs() {
  try {
    const res = await supaFetch('ai_context_files?select=filename,content&order=created_at.desc&limit=200');
    return await res.json();
  } catch { return []; }
}

/* ---------- Fallback local (sin API) ---------- */
function localFallback(text) {
  const q = text.toLowerCase();

  if (q.includes('integra') || q.includes('alarma') || q.includes('tamper')) {
    return `**Centrales de alarmas — Guía rápida:**

1. **Tamper / Manipulación**: Alguien ha abierto o tocado físicamente un detector. Verificar físicamente la zona. Si no hay causa justificada, escalar a jefe de turno.

2. **Zona en alarma / Intrusión**: Sensor activado en zona concreta. Verificar presencia en el área. Si es real, activar protocolo de incidencia.

3. **Coacción / Pánico**: Pulsador de coacción activado. Tratar siempre como situación de riesgo real para personas — actuar de inmediato y, si procede, avisar al 112/091, sin confrontar.

4. **Batería baja**: Aviso de mantenimiento de la central o periférico. No requiere actuación urgente; registrar para que mantenimiento recargue/sustituya.

5. **Fallo de comunicación**: Revisar cableado de la central. Si persiste, contactar mantenimiento.

6. **Corte de red eléctrica**: La central pasa a batería. Verificar que el suministro no afecta a otras instalaciones; si se prolonga, avisar a mantenimiento.

7. **Prueba periódica / Test de zona**: Activación programada para comprobar el sistema, no es una alarma real. Confirmar en el panel que corresponde a una prueba antes de descartarla.

8. **Restauración de zona**: La zona que estaba en alarma ha vuelto a su estado normal. Confirmar igualmente la causa antes de cerrar la incidencia.

9. **Alarma técnica**: Problema interno del sistema. Contactar empresa mantenedora.

📞 Si la alarma es real y requiere intervención externa: **112** / empresa mantenedora, según el tipo.

ℹ️ Los nombres exactos de evento pueden variar según la configuración de tu central de alarmas — si subes el manual de tu instalación en "Gestionar documentos", el asistente podrá citar los códigos reales.`;
  }

  if (q.includes('averia') || q.includes('avería') || q.includes('averiado')) {
    return `**Avería de tren en vía — Guía rápida:**

1. Recibir aviso del maquinista/inspector con el indicativo del servicio afectado y su posición (PK o estación más próxima).
2. Comunicar a Control de Tráfico de Adif, indicando indicativo, tipo de avería y si hay viajeros a bordo.
3. Si la avería inmoviliza el tren, Control de Tráfico de Adif decide el procedimiento de evacuación o remolque — no se actúa por cuenta propia.
4. Si hay que bajar viajeros a vía, debe hacerse siempre con autorización expresa de Control de Tráfico y con la vía cortada.
5. Mantener informado al Agente de guardia del turno.
6. Registrar la incidencia en el parte (plantilla "Retrasado" o "Falta de componente" según el caso).

⚠️ Nunca se accede a la vía sin confirmación de corte de circulación.`;
  }

  if (q.includes('paso a nivel') || q.includes('paso nivel')) {
    return `**Incidente en paso a nivel — Guía rápida:**

1. Si hay un vehículo o persona atrapada en el paso a nivel con barreras bajadas o riesgo de tren próximo: avisar **inmediatamente** a Control de Tráfico de Adif indicando el PK/número de paso a nivel exacto — esto permite detener la circulación.
2. Llamar también al **112** si hay riesgo para personas.
3. No intentar mover vehículos ni levantar barreras manualmente salvo indicación expresa de Control de Tráfico.
4. Si el paso a nivel tiene teléfono SOS, usarlo primero: comunica directamente con el puesto de control que gestiona esa vía.
5. Esperar confirmación de corte de circulación antes de permitir cualquier acceso a la zona de vía.

⚠️ La prioridad absoluta es detener los trenes antes que despejar el paso — es Control de Tráfico quien decide.`;
  }

  if (q.includes('asistencia medica') || q.includes('asistencia médica') || q.includes('herid') || q.includes('enferm') || q.includes('sanitari')) {
    return `**Asistencia médica a un viajero — Guía rápida:**

1. Valorar si la persona está consciente y responde; no mover a quien pueda tener lesión grave salvo peligro inmediato (p. ej. en vía).
2. Llamar al **112** indicando ubicación exacta (estación, andén, vagón/coche y número de tren si aplica) y estado aparente de la persona.
3. Coordinar con la estación la llegada de la ambulancia (acceso, ascensor, parada del tren si procede).
4. Si hay desfibrilador (DESA) disponible en la estación y la persona está en parada cardiorrespiratoria, usarlo siguiendo sus instrucciones de voz mientras llega la ambulancia.
5. Despejar el entorno para facilitar el trabajo de los servicios sanitarios y guiarlos desde el acceso más cercano.
6. Registrar la incidencia en el parte (plantilla "Asistencia sanitaria").

📞 Emergencias: **112**`;
  }

  if (q.includes('aforo') || q.includes('acceso') && q.includes('estacion') || q.includes('objeto perdido') || q.includes('taquilla')) {
    return `**Gestión de estación — aforo, accesos y objetos:**

**Control de accesos / aforo:**
- Verificar que los accesos no queden bloqueados ni obstruidos en ningún momento (salidas de emergencia siempre libres).
- Ante aglomeración, coordinar con el personal de estación la apertura de accesos adicionales o la regulación del flujo.

**Objeto perdido en taquilla / estación:**
- El objeto se deposita en taquilla y se registra (descripción, hora, lugar del hallazgo).
- Si el propietario reclama, se le pide identificación y descripción del objeto antes de entregarlo.
- Un objeto de aspecto sospechoso NUNCA se trata como objeto perdido — ver protocolo de "paquete sospechoso".

**Cierre de estación / UMV:**
- El cierre se consulta siempre con puesto de mando antes de ejecutarlo.
- Verificar que no quedan viajeros ni personal dentro antes de cerrar accesos.`;
  }

  if (q.includes('evacuación') || q.includes('evacuar')) {
    return `**Protocolo de evacuación de tren:**

1. Recibir confirmación del maquinista o revisor
2. Informar de la posición y número de viajeros a Control de Tráfico de Adif
3. Activar servicio de emergencias si hay heridos: **112**
4. Coordinar con personal de Renfe la evacuación ordenada
5. No permitir acceso a vía sin autorización del responsable ferroviario
6. Mantener registro de la incidencia para el informe posterior

⚠️ La vía ferroviaria es zona de riesgo extremo. Nunca cruzar sin señal clara de vía libre.`;
  }

  if (q.includes('persona en la vía') || q.includes('persona en vía')) {
    return `**PROTOCOLO URGENTE — Persona en la vía:**

1. ⚠️ **INMEDIATO**: Contactar con Control de Tráfico de Adif
2. Dar posición exacta (PK, estación, vía)
3. No bajar a la vía sin autorización — riesgo mortal
4. Si la persona está en peligro inminente: **112**
5. Intentar comunicación visual o verbal desde zona segura
6. Registrar hora, posición y descripción para el informe

La interrupción de circulación la ordena únicamente Control de Tráfico de Adif.`;
  }

  if (q.includes('teléfono') || q.includes('emergencia') || q.includes('contacto')) {
    return `**Teléfonos de emergencia:**

📞 **Emergencias**: 112
📞 **Policía Nacional**: 091
📞 **Guardia Civil**: 062
📞 **Bomberos**: 080

Cada CC.AA. tiene también sus propios teléfonos de gestión de emergencias. Para mercancías peligrosas, coordina directamente con Adif / Protección Civil según el protocolo de tu instalación.`;
  }

  if (q.includes('incendio') || q.includes('fuego')) {
    return `**Protocolo de incendio en estación ferroviaria:**

1. Activar alarma de incendios del edificio
2. Llamar al **112** — informar: ubicación exacta, magnitud aproximada, presencia de personas
3. Coordinar con Control de Tráfico de Adif la posible interrupción de servicios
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
4. No usar teléfonos móviles ni radio cerca del objeto (mínimo 25m)
6. Cortar accesos y registrar personas que hayan estado cerca
7. Esperar instrucciones de FCSE / TEDAX

⛔ La decisión de desactivar o retirar el objeto corresponde exclusivamente a TEDAX/policía.`;
  }

  // Respuesta genérica
  return `Entendido. Para darte una respuesta más precisa sobre este tema, necesito que el administrador configure la conexión con el modelo de IA en el panel de administración (Edge Function de Supabase).

Mientras tanto, puedo ayudarte con consultas sobre:
• Protocolos de centrales de alarmas
• Evacuación de trenes
• Persona en la vía
• Teléfonos de emergencia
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

/* ==========================================
   DOCUMENTOS DE CONTEXTO (base de conocimiento)
   Funcionan sin ninguna IA externa conectada:
   el asistente busca en ellos por palabras clave.
   ========================================== */
async function loadCtxDocs() {
  try {
    const r = await supaFetch('ai_context_files?select=id,filename,content,created_at&order=created_at.desc');
    if (r.ok) {
      CONTEXT_DOCS = await r.json();
      renderCtxTags();
      renderCtxDocsList();
      return;
    }
  } catch (e) { /* tabla aun no existe: seguimos sin documentos */ }
  CONTEXT_DOCS = [];
  renderCtxTags();
}

function renderCtxTags() {
  const box = document.getElementById('ctxTagsList');
  if (!box) return;
  box.innerHTML = CONTEXT_DOCS.length
    ? CONTEXT_DOCS.map(d => `<span class="ctx-tag active">${esc(d.filename)}</span>`).join('')
    : '<span class="hint">Sin documentos subidos todavía.</span>';
}

function openCtxDocsModal() {
  document.getElementById('ctxDocsModal')?.classList.remove('hidden');
  renderCtxDocsList();
}

function closeCtxDocsModal() {
  document.getElementById('ctxDocsModal')?.classList.add('hidden');
}

function renderCtxDocsList() {
  const list = document.getElementById('ctxDocsList');
  if (!list) return;
  if (!CONTEXT_DOCS.length) { list.innerHTML = '<p class="empty-state">No hay documentos subidos.</p>'; return; }
  list.innerHTML = CONTEXT_DOCS.map(f => `
    <div class="ctx-file-item">
      <span>📄 ${esc(f.filename)}</span>
      <span style="color:var(--text-muted);font-size:11px">${new Date(f.created_at).toLocaleDateString('es-ES')}</span>
      <button class="btn-icon" onclick="deleteCtxDocEntry('${f.id}')" title="Eliminar">🗑</button>
    </div>
  `).join('');
}

/* Extrae texto de un PDF en el propio navegador (pdf.js vía CDN, carga diferida) */
async function extractPdfText(file) {
  if (!window.pdfjsLib) {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('No se pudo cargar el lector de PDF'));
      document.head.appendChild(s);
    });
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.worker.min.js';
  }
  const buf = await file.arrayBuffer();
  const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(it => it.str).join(' ') + '\n\n';
  }
  return text;
}

async function uploadCtxDoc() {
  const input = document.getElementById('ctxDocInput');
  const file = input?.files[0];
  const progress = document.getElementById('ctxDocUploadProgress');
  if (!file) { showToast('Elige un archivo', 'error'); return; }

  if (progress) progress.textContent = `Procesando ${file.name}...`;
  let text = '';
  try {
    text = file.name.toLowerCase().endsWith('.pdf') ? await extractPdfText(file) : await file.text();
  } catch (e) {
    if (progress) progress.textContent = '';
    showToast('No se pudo leer el archivo: ' + e.message, 'error');
    return;
  }

  if (!text.trim()) {
    if (progress) progress.textContent = '';
    showToast('No se encontró texto en el archivo (¿PDF escaneado como imagen?)', 'error');
    return;
  }

  try {
    await supaFetch('ai_context_files', {
      method: 'POST',
      body: JSON.stringify({ filename: file.name, content: text.slice(0, 200000) })
    });
    showToast('Documento subido');
    input.value = '';
    await loadCtxDocs();
  } catch (e) {
    showToast('Error al guardar (¿has ejecutado el SQL de ai_context_files?): ' + e.message, 'error');
  } finally {
    if (progress) progress.textContent = '';
  }
}

async function deleteCtxDocEntry(id) {
  if (!confirm('¿Eliminar este documento?')) return;
  try {
    await supaFetch(`ai_context_files?id=eq.${id}`, { method: 'DELETE' });
    CONTEXT_DOCS = CONTEXT_DOCS.filter(d => String(d.id) !== String(id));
    renderCtxTags();
    renderCtxDocsList();
  } catch (e) {
    showToast('Error al eliminar: ' + e.message, 'error');
  }
}

/* ---------- Búsqueda por palabras clave en los documentos subidos ---------- */
const CTX_STOPWORDS = new Set([
  'que','de','la','el','en','y','a','los','del','se','las','por','un','para','con','no','una',
  'su','al','es','lo','como','pero','sus','le','ya','o','este','porque','esta','entre','cuando',
  'muy','sin','sobre','tambien','me','hasta','hay','donde','quien','desde','todo','nos','durante',
  'todos','uno','les','ni','contra','otros','ese','eso','ante','ellos','e','esto','mi','antes',
  'algunos','unos','yo','otro','otras','otra','tanto','esa','estos','mucho','quienes','nada',
  'muchos','cual','poco','ella','estar','estas','algunas','algo','nosotros','mis','tu','te','ti',
  'tus','ellas','debo','hacer','puedo','hace','actuar','protocolo','cuales','cómo','qué','cuál'
]);

function searchContextDocs(query) {
  if (!CONTEXT_DOCS.length) return null;
  const qWords = normTxt(query).split(/\s+/).filter(w => w.length > 2 && !CTX_STOPWORDS.has(w));
  if (!qWords.length) return null;

  let best = null;
  CONTEXT_DOCS.forEach(doc => {
    const paras = (doc.content || '').split(/\n\s*\n+/).map(p => p.trim()).filter(p => p.length > 25);
    paras.forEach(p => {
      const np = normTxt(p);
      let score = 0;
      qWords.forEach(w => { if (np.includes(w)) score++; });
      if (score > 0 && (!best || score > best.score)) best = { score, filename: doc.filename, text: p };
    });
  });

  const minScore = Math.max(1, Math.ceil(qWords.length * 0.4));
  if (!best || best.score < minScore) return null;
  if (best.text.length > 1200) best.text = best.text.slice(0, 1200) + '…';
  return best;
}
