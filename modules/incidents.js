/* ==========================================
   AVIZORCECON — INCIDENTS MODULE v2
   Generación y gestión de informes con
   plantilla VS: servicios reales, agentes de
   guardia y plantillas de parte de CECON.
   ========================================== */

let incidentsLoaded = false;
let SERVICIOS = [];
let AGENTES = { agentes: [], empresas: {} };
let selectedServicio = null;

/* ---------- Plantillas reales de parte CECON ----------
   Cada plantilla define qué campos extra necesita y cómo
   construye el texto, siguiendo la fraseología real de los
   partes de servicio (descubiertos, retrasos, avisos al
   agente de guardia, alarmas reiteradas, fallo POAS, etc.) */
const TEMPLATES = {
  descubierto: {
    label: 'Descubierto de servicio',
    fields: [],
    gen: ctx => `Inspector de ${ctx.empresa || '(empresa)'} comunica descubierto el servicio ${ctx.servicioFull}${ctx.horario ? ' con horario (' + ctx.horario + ')' : ''}${ctx.vigilantes ? ', ' + ctx.vigilantes : ''}. ${ctx.agenteLine}`
  },
  retrasado: {
    label: 'Retraso en incorporación',
    fields: [],
    gen: ctx => `Inspector de ${ctx.empresa || '(empresa)'} comunica que el servicio ${ctx.servicioFull}${ctx.horario ? ' con horario (' + ctx.horario + ')' : ''} iniciará con retraso. ${ctx.agenteLine}`
  },
  falta_componente: {
    label: 'Falta de componente',
    fields: [{ id:'componenteFaltante', label:'Componente que falta', type:'select', optionsFrom:'componentes' }],
    gen: ctx => `Inspector de ${ctx.empresa || '(empresa)'} comunica que falta un componente ${ctx.componenteFaltante || ''} del servicio ${ctx.servicioFull}${ctx.horario ? ' con horario (' + ctx.horario + ')' : ''}. ${ctx.agenteLine}`
  },
  cambio_geo: {
    label: 'Cambio de geolocalizador',
    fields: [
      { id:'geoNuevo', label:'Nuevo geolocalizador (servicio)', type:'servicio' },
      { id:'geoMotivo', label:'Motivo (ej: averiado)', type:'text' }
    ],
    gen: ctx => `${ctx.servicioFull} comunica que porta el geolocalizador ${ctx.geoNuevo || '(servicio)'} ya que el ${ctx.servicioFull} se encuentra ${ctx.geoMotivo || '(motivo)'}.`
  },
  aviso_agente: {
    label: 'Aviso al agente de guardia',
    fields: [{ id:'asunto', label:'Asunto a comunicar', type:'text' }],
    gen: ctx => `${ctx.agenteLine}${ctx.asunto ? ' Asunto: ' + ctx.asunto : ''}`
  },
  ampliacion: {
    label: 'Ampliación de servicio',
    fields: [{ id:'causa', label:'Causa (ej: retraso en el tren)', type:'text' }],
    gen: ctx => `${ctx.servicioFull} de la empresa ${ctx.empresa || '(empresa)'} comunica a esta hora, ampliación de servicio por ${ctx.causa || '(causa)'}${ctx.horario ? ', servicio con horario (' + ctx.horario + ')' : ''}. ${ctx.agenteLine}`
  },
  inicio_media: {
    label: 'Inicio de media',
    fields: [{ id:'causa', label:'Causa (ej: retraso en el tren)', type:'text' }],
    gen: ctx => `${ctx.servicioFull} de la empresa ${ctx.empresa || '(empresa)'} comunica que inicia la media a esta hora por ${ctx.causa || '(causa)'}.`
  },
  policia: {
    label: 'Solicitud de Policía',
    fields: [{ id:'motivo', label:'Motivo', type:'text' }],
    gen: ctx => `${ctx.servicioFull} de la empresa ${ctx.empresa || '(empresa)'} solicita Policía en ${ctx.cuarto || '(estación)'} por ${ctx.motivo || '(motivo)'}. Se comunica a sala 091.`
  },
  recuperacion_objeto: {
    label: 'Recuperación de objeto',
    fields: [
      { id:'objeto', label:'Objeto recuperado', type:'text' },
      { id:'lugar', label:'Lugar donde se recupera', type:'text' }
    ],
    gen: ctx => `${ctx.servicioFull} de la empresa ${ctx.empresa || '(empresa)'} comunica que recupera un ${ctx.objeto || '(objeto)'} en ${ctx.lugar || '(lugar)'} y lo deposita en taquilla de ${ctx.cuarto || '(estación)'}.`
  },
  objeto_taquilla: {
    label: 'Objeto perdido avisado desde taquilla',
    fields: [
      { id:'objeto', label:'Objeto', type:'text' },
      { id:'lugar', label:'Lugar', type:'text' }
    ],
    gen: ctx => `Personal de taquilla de ${ctx.cuarto || '(estación)'} comunica que un viajero se ha dejado un ${ctx.objeto || '(objeto)'} en ${ctx.lugar || '(lugar)'}. Se comunica a ${ctx.servicioFull}.`
  },
  rotura_grafico: {
    label: 'Rotura de gráfico',
    fields: [{ id:'causa', label:'Causa', type:'text' }],
    gen: ctx => `${ctx.servicioFull} de la empresa ${ctx.empresa || '(empresa)'} rompe gráfico en ${ctx.cuarto || '(estación)'} por ${ctx.causa || '(causa)'}.`
  },
  acompanamiento: {
    label: 'Acompañamiento en recaudación',
    fields: [{ id:'presente', label:'El servicio ya está presente en la estación', type:'checkbox' }],
    gen: ctx => ctx.presente
      ? `Personal de taquilla de ${ctx.cuarto || '(estación)'} solicita acompañamiento en la recaudación por ${ctx.servicioFull} presente en la estación. Se comunica a ${ctx.servicioFull}.`
      : `Personal de taquilla de ${ctx.cuarto || '(estación)'} solicita acompañamiento en la recaudación. ${ctx.agenteLine} autoriza y se envía a ${ctx.servicioFull}.`
  },
  seguridad_taquilla: {
    label: 'Solicitud de seguridad (taquilla)',
    fields: [{ id:'motivo', label:'Motivo', type:'text' }],
    gen: ctx => `Personal de taquilla de ${ctx.cuarto || '(estación)'} solicita seguridad por ${ctx.motivo || '(motivo)'}. Se comunica a ${ctx.servicioFull}.`
  },
  asistencia_sanitaria: {
    label: 'Solicitud de asistencia sanitaria',
    fields: [
      { id:'afectado', label:'Persona afectada', type:'text' },
      { id:'motivo', label:'Motivo', type:'text' }
    ],
    gen: ctx => `Personal de taquilla de ${ctx.cuarto || '(estación)'} solicita asistencia sanitaria para ${ctx.afectado || '(afectado)'} por ${ctx.motivo || '(motivo)'}. Se comunica a ${ctx.servicioFull}.`
  },
  umv_cierre: {
    label: 'Cierre de estación (UMV)',
    fields: [],
    gen: ctx => `${ctx.servicioFull} inicia el cierre de las estaciones, consultado con puesto de mando, en ${ctx.cuarto || '(estación)'}.`
  },
  alarmas_reiteradas: {
    label: 'Alarmas reiteradas',
    fields: [
      { id:'central', label:'Central / cuarto', type:'text' },
      { id:'tipoSenal', label:'Tipo de señal (ej: Tamper, Alarma y Reposición)', type:'text' },
      { id:'parteDiana', label:'Nº parte DIANA', type:'text' },
      { id:'fechaParte', label:'Fecha del parte', type:'date' },
      { id:'estadoParte', label:'Estado del parte', type:'text' },
      { id:'incidenciaGI2', label:'Nº incidencia (GI2, opcional)', type:'text' }
    ],
    gen: ctx => `Se recibe en sala CRA de manera reiterada de la central ${ctx.central || '(central)'}, ${ctx.tipoSenal || '(tipo de señal)'}. Se revisan partes de avería localizando el parte DIANA ${ctx.parteDiana || '(nº)'} realizado el día ${ctx.fechaParte || '(fecha)'} en estado ${ctx.estadoParte || '(estado)'}${ctx.incidenciaGI2 ? ', informado de la misma incidencia (' + ctx.incidenciaGI2 + ')' : ''}. Revisando históricos de la central mencionada se puede comprobar la reiteración diaria de estas recepciones desde el día de la realización del parte DIANA.`
  },
  fallo_poas: {
    label: 'Fallo aplicación POAS',
    fields: [],
    gen: ctx => `Por inoperatividad en la aplicación POAS se revisa gráfico de vigilantes${ctx.agenteGuardia ? ', consultado con Agente de guardia, ' + ctx.agenteGuardia : ''}, y se comunica a ${ctx.servicioFull}.`
  },
  otro: {
    label: 'Otro (texto libre)',
    fields: [{ id:'descripcionLibre', label:'Descripción', type:'textarea' }],
    gen: ctx => ctx.descripcionLibre || ''
  }
};

async function initIncidents() {
  if (incidentsLoaded) { loadIncidentList(); return; }
  incidentsLoaded = true;

  await Promise.all([loadServicios(), loadAgentes()]);
  populateTypeSelect();
  populateFilterSelect();
  wireServicioAndAgenteInputs();

  // Set datetime default = ahora
  const dtInput = document.getElementById('incDateTime');
  if (dtInput) {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    dtInput.value = now.toISOString().slice(0, 16);
  }

  document.getElementById('incType')?.addEventListener('change', renderExtraFields);
  document.getElementById('generateBtn')?.addEventListener('click', generateIncidentText);
  document.getElementById('saveIncidentBtn')?.addEventListener('click', saveIncident);
  document.getElementById('copyIncidentBtn')?.addEventListener('click', copyIncidentText);
  document.getElementById('newIncidentBtn')?.addEventListener('click', resetForm);

  document.getElementById('incSearch')?.addEventListener('input', filterIncidents);
  document.getElementById('incFilter')?.addEventListener('change', filterIncidents);

  renderExtraFields();
  loadIncidentList();
}

async function loadServicios() {
  try {
    const r = await fetch('assets/data/servicios.json', { cache: 'no-store' });
    SERVICIOS = await r.json();
  } catch (e) {
    console.warn('[Informes] No se pudo cargar servicios.json:', e.message);
    SERVICIOS = [];
  }
  const dl = document.getElementById('serviciosList');
  if (dl) dl.innerHTML = SERVICIOS.map(s => `<option value="${esc(s.nombre)}">`).join('');
}

async function loadAgentes() {
  try {
    const r = await fetch('assets/data/agentes-guardia.json', { cache: 'no-store' });
    AGENTES = await r.json();
  } catch (e) {
    console.warn('[Informes] No se pudo cargar agentes-guardia.json:', e.message);
    AGENTES = { agentes: [], empresas: {} };
  }
  const dl = document.getElementById('agentesList');
  if (dl) dl.innerHTML = (AGENTES.agentes || []).map(a => `<option value="${esc(a.nombre)}">`).join('');
}

function populateTypeSelect() {
  const sel = document.getElementById('incType');
  if (!sel) return;
  sel.innerHTML = '<option value="">Seleccionar...</option>' +
    Object.entries(TEMPLATES).map(([key, t]) => `<option value="${key}">${esc(t.label)}</option>`).join('');
}

function populateFilterSelect() {
  const sel = document.getElementById('incFilter');
  if (!sel) return;
  sel.innerHTML = '<option value="">Todos</option>' +
    Object.entries(TEMPLATES).map(([key, t]) => `<option value="${key}">${esc(t.label)}</option>`).join('');
}

/* ---------- Servicio y agente: autocompletar info ---------- */
function esHorarioLaborable(dt) {
  const d = dt ? new Date(dt) : new Date();
  const dia = d.getDay(); // 0=domingo...6=sabado
  return dia >= 1 && dia <= 5;
}

function wireServicioAndAgenteInputs() {
  document.getElementById('incServicio')?.addEventListener('input', onServicioChange);
  document.getElementById('incDateTime')?.addEventListener('change', onServicioChange);
}

function onServicioChange() {
  const nombre = document.getElementById('incServicio')?.value.trim();
  selectedServicio = SERVICIOS.find(s => s.nombre === nombre) || null;
  renderServicioInfo();
}

function renderServicioInfo() {
  const box = document.getElementById('incServicioInfo');
  if (!box) return;
  if (!selectedServicio) { box.style.display = 'none'; box.innerHTML = ''; return; }

  const dt = document.getElementById('incDateTime')?.value;
  const laborable = esHorarioLaborable(dt);
  const horario = (laborable ? selectedServicio.horarioLV : selectedServicio.horarioSDF) || selectedServicio.horarioLV || selectedServicio.horarioSDF || '';

  const items = [
    ['Empresa', selectedServicio.empresa],
    ['Cuarto / Estación', selectedServicio.cuarto],
    ['Horario (' + (laborable ? 'L-V' : 'S-D-F') + ')', horario],
    ['Componente 1', selectedServicio.componente1],
    ['Componente 2', selectedServicio.componente2],
    ['Tel. 1', selectedServicio.tel1],
    ['Tel. 2', selectedServicio.tel2],
    ['Vigilantes', selectedServicio.vigilantes]
  ].filter(([,v]) => v);

  box.style.display = 'grid';
  box.innerHTML = items.map(([l,v]) => `
    <div class="si-item"><span class="si-label">${esc(l)}</span><span class="si-value">${esc(v)}</span></div>
  `).join('');
}

/* ---------- Campos dinámicos según plantilla ---------- */
function renderExtraFields() {
  const type = document.getElementById('incType')?.value;
  const container = document.getElementById('incExtraFields');
  if (!container) return;
  const tpl = TEMPLATES[type];
  if (!tpl || !tpl.fields.length) { container.innerHTML = ''; return; }

  container.innerHTML = tpl.fields.map(f => {
    const fullClass = (f.type === 'textarea') ? ' full' : '';
    if (f.type === 'select' && f.optionsFrom === 'componentes') {
      const opts = selectedServicio
        ? [selectedServicio.componente1, selectedServicio.componente2].filter(Boolean)
        : [];
      return `<div class="form-group${fullClass}">
        <label>${esc(f.label)}</label>
        <select id="ef_${f.id}">
          <option value="">Seleccionar...</option>
          ${opts.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('')}
        </select>
      </div>`;
    }
    if (f.type === 'servicio') {
      return `<div class="form-group${fullClass}">
        <label>${esc(f.label)}</label>
        <input type="text" id="ef_${f.id}" list="serviciosList">
      </div>`;
    }
    if (f.type === 'checkbox') {
      return `<div class="form-group${fullClass}">
        <label><input type="checkbox" id="ef_${f.id}"> ${esc(f.label)}</label>
      </div>`;
    }
    if (f.type === 'textarea') {
      return `<div class="form-group${fullClass}">
        <label>${esc(f.label)}</label>
        <textarea id="ef_${f.id}" rows="3"></textarea>
      </div>`;
    }
    if (f.type === 'date') {
      return `<div class="form-group${fullClass}">
        <label>${esc(f.label)}</label>
        <input type="date" id="ef_${f.id}">
      </div>`;
    }
    return `<div class="form-group${fullClass}">
      <label>${esc(f.label)}</label>
      <input type="text" id="ef_${f.id}">
    </div>`;
  }).join('');
}

function readExtraFields(type) {
  const tpl = TEMPLATES[type];
  const vals = {};
  if (!tpl) return vals;
  tpl.fields.forEach(f => {
    const el = document.getElementById('ef_' + f.id);
    if (!el) return;
    vals[f.id] = f.type === 'checkbox' ? el.checked : el.value.trim();
  });
  return vals;
}

/* ---------- Generar texto ---------- */
function buildContext(type) {
  const dt = document.getElementById('incDateTime')?.value;
  const laborable = esHorarioLaborable(dt);
  const agenteNombre = document.getElementById('incAgente')?.value.trim();
  const notifyMethod = document.getElementById('incNotifyMethod')?.value || 'telefono';

  const agenteLine = agenteNombre
    ? (notifyMethod === 'teams'
        ? `Se comunica por TEAMS al Agente de guardia, ${agenteNombre}.`
        : `Se comunica al Agente de guardia, ${agenteNombre}.`)
    : '';

  const ctx = {
    servicioFull: selectedServicio ? selectedServicio.nombre : '(servicio)',
    empresa: selectedServicio ? selectedServicio.empresa : '',
    cuarto: selectedServicio ? selectedServicio.cuarto : '',
    horario: selectedServicio ? (laborable ? selectedServicio.horarioLV : selectedServicio.horarioSDF) || '' : '',
    vigilantes: selectedServicio ? selectedServicio.vigilantes : '',
    agenteGuardia: agenteNombre,
    agenteLine,
    ...readExtraFields(type)
  };
  return ctx;
}

function generateIncidentText() {
  const guard = document.getElementById('incGuard')?.value.trim();
  const dt    = document.getElementById('incDateTime')?.value;
  const type  = document.getElementById('incType')?.value;
  const extra = document.getElementById('incDescription')?.value.trim();
  const textarea = document.getElementById('incGenerated');

  if (!guard || !dt || !type) {
    showToast('Rellena al menos: operador, fecha y tipo de parte', 'error');
    return;
  }

  const tpl = TEMPLATES[type];
  const ctx = buildContext(type);
  let cuerpo = tpl ? tpl.gen(ctx) : '';
  if (extra) cuerpo += `\n\nObservaciones: ${extra}`;

  const fecha = new Date(dt);
  const fechaStr = fecha.toLocaleDateString('es-ES', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  });
  const horaStr = fecha.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

  const texto = `INFORME DE INCIDENCIA — CECON · RENFE
${'─'.repeat(50)}
Fecha y hora: ${fechaStr} a las ${horaStr}h
Operador:     ${guard}
Tipo de parte: ${tpl ? tpl.label : type}
Servicio:     ${ctx.servicioFull}${ctx.empresa ? ' (' + ctx.empresa + ')' : ''}
${'─'.repeat(50)}
${cuerpo}
${'─'.repeat(50)}
Informe generado por AvizorCECON — ${new Date().toLocaleString('es-ES')}`;

  if (textarea) textarea.value = texto;
}

/* ---------- Guardar ---------- */
async function saveIncident() {
  const guard = document.getElementById('incGuard')?.value.trim();
  const dt    = document.getElementById('incDateTime')?.value;
  const type  = document.getElementById('incType')?.value;
  const post  = selectedServicio ? selectedServicio.nombre : '';
  const desc  = document.getElementById('incDescription')?.value.trim();
  const gen   = document.getElementById('incGenerated')?.value.trim();

  if (!guard || !dt || !type || !gen) {
    showToast('Genera el texto antes de guardar', 'error');
    return;
  }

  try {
    await supaFetch('incidents', {
      method: 'POST',
      body: JSON.stringify({
        guard_name: guard,
        incident_dt: new Date(dt).toISOString(),
        type,
        post,
        description: desc,
        generated_text: gen,
        created_by: currentProfile?.user_id,
        created_at: new Date().toISOString()
      })
    });
    showToast('Informe guardado');
    resetForm();
    loadIncidentList();
  } catch (e) {
    showToast('Error al guardar: ' + e.message, 'error');
  }
}

/* ---------- Copiar ---------- */
function copyIncidentText() {
  const text = document.getElementById('incGenerated')?.value;
  if (!text) { showToast('Genera el texto primero', 'error'); return; }
  navigator.clipboard.writeText(text).then(() => showToast('Texto copiado'));
}

/* ---------- Resetear formulario ---------- */
function resetForm() {
  ['incGuard','incServicio','incAgente','incDescription','incGenerated'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const sel = document.getElementById('incType');
  if (sel) sel.value = '';
  selectedServicio = null;
  renderServicioInfo();
  renderExtraFields();
  const dtInput = document.getElementById('incDateTime');
  if (dtInput) {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    dtInput.value = now.toISOString().slice(0, 16);
  }
}

/* ---------- Listar informes ---------- */
let allIncidents = [];

async function loadIncidentList() {
  const list = document.getElementById('incidentList');
  if (!list) return;
  list.innerHTML = '<p class="empty-state">Cargando...</p>';

  try {
    const res = await supaFetch('incidents?select=*&order=created_at.desc&limit=100');
    allIncidents = await res.json();
    renderIncidentList(allIncidents);
  } catch (e) {
    list.innerHTML = `<p class="empty-state" style="color:var(--red)">${e.message}</p>`;
  }
}

function renderIncidentList(items) {
  const list = document.getElementById('incidentList');
  if (!list) return;

  if (!items.length) {
    list.innerHTML = '<p class="empty-state">No hay informes guardados.</p>';
    return;
  }

  list.innerHTML = items.map(inc => `
    <div class="incident-item">
      <div class="incident-item-header">
        <strong>${esc(inc.guard_name)}</strong>
        <span class="badge badge-muted">${esc((TEMPLATES[inc.type] && TEMPLATES[inc.type].label) || inc.type)}</span>
      </div>
      <div class="incident-item-meta">
        <span>📅 ${formatDate(inc.incident_dt)}</span>
        ${inc.post ? `<span>📍 ${esc(inc.post)}</span>` : ''}
      </div>
      <div class="incident-item-desc">${esc(inc.description)}</div>
      <div class="incident-item-actions">
        <button class="btn-icon" onclick="expandIncident('${inc.id}')" title="Ver informe completo">📋</button>
        <button class="btn-icon" onclick="deleteIncident('${inc.id}')" title="Eliminar">🗑</button>
      </div>
    </div>
  `).join('');
}

function filterIncidents() {
  const q = document.getElementById('incSearch')?.value.toLowerCase() || '';
  const f = document.getElementById('incFilter')?.value || '';
  const filtered = allIncidents.filter(inc => {
    const matchType = !f || inc.type === f;
    const matchText = !q || inc.guard_name?.toLowerCase().includes(q) ||
                      inc.description?.toLowerCase().includes(q) ||
                      inc.post?.toLowerCase().includes(q);
    return matchType && matchText;
  });
  renderIncidentList(filtered);
}

function expandIncident(id) {
  const inc = allIncidents.find(i => i.id === id);
  if (!inc || !inc.generated_text) return;
  document.getElementById('incGenerated').value = inc.generated_text;
  document.getElementById('incGuard').value = inc.guard_name || '';
  document.getElementById('incServicio').value = inc.post || '';
  onServicioChange();
  document.getElementById('incDescription').value = inc.description || '';
  document.getElementById('incType').value = inc.type || '';
  renderExtraFields();
}

async function deleteIncident(id) {
  if (!confirm('¿Eliminar este informe?')) return;
  await supaFetch(`incidents?id=eq.${id}`, { method: 'DELETE' });
  loadIncidentList();
}

function formatDate(iso) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('es-ES', {
    day:'2-digit', month:'2-digit', year:'numeric',
    hour:'2-digit', minute:'2-digit'
  });
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}
