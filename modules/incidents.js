/* ==========================================
   AVIZORCECON — INCIDENTS MODULE v3
   Generación de partes con plantilla VS +
   Corrección de datos (servicios / agentes)
   persistida en Supabase.
   ========================================== */

let incidentsLoaded = false;
let SERVICIOS = [];
let AGENTES = [];
let selectedServicio = null;
let serviciosEditable = false; // true si la tabla servicios ya existe en Supabase

/* Agente de guardia "actual": fijo para todos los informes hasta que
   el operador lo cambie explicitamente (barra superior del formulario). */
let GUARDIA_ACTUAL = { nombre: '', tlf: '', aviso: 'telefono' };
let selectedGuardiaAgente = null;

/* ---------- Plantillas reales de parte CECON ---------- */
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
  await loadGuardiaActual();
  populateTypeSelect();
  populateFilterSelect();
  wireIncidentsSubnav();
  setupCombobox({
    inputId: 'incServicio', dropdownId: 'incServicioDropdown',
    getItems: q => filtrarServicios(q),
    getLabel: s => s.nombre,
    getSub: s => [s.empresa, s.cuarto].filter(Boolean).join(' · '),
    onSelect: s => { selectedServicio = s; renderServicioInfo(); }
  });
  setupCombobox({
    inputId: 'guardiaAgenteInput', dropdownId: 'guardiaAgenteDropdown',
    getItems: q => filtrarAgentes(q),
    getLabel: a => a.nombre,
    getSub: a => a.tlf ? 'Tel. ' + a.tlf : '',
    onSelect: a => { selectedGuardiaAgente = a; }
  });

  // Set datetime default = ahora
  const dtInput = document.getElementById('incDateTime');
  if (dtInput) {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    dtInput.value = now.toISOString().slice(0, 16);
  }

  document.getElementById('incServicio')?.addEventListener('input', () => {
    const nombre = document.getElementById('incServicio').value.trim();
    const match = SERVICIOS.find(s => s.nombre === nombre);
    selectedServicio = match || null;
    renderServicioInfo();
  });
  document.getElementById('incDateTime')?.addEventListener('change', renderServicioInfo);

  document.getElementById('incType')?.addEventListener('change', renderExtraFields);
  document.getElementById('generateBtn')?.addEventListener('click', generateIncidentText);
  document.getElementById('saveIncidentBtn')?.addEventListener('click', saveIncident);
  document.getElementById('copyIncidentBtn')?.addEventListener('click', copyIncidentText);
  document.getElementById('newIncidentBtn')?.addEventListener('click', resetForm);

  document.getElementById('incSearch')?.addEventListener('input', filterIncidents);
  document.getElementById('incFilter')?.addEventListener('change', filterIncidents);

  document.getElementById('corrServicioSearch')?.addEventListener('input', renderCorreccionServicios);
  document.getElementById('addServicioBtn')?.addEventListener('click', addServicioBlank);
  document.getElementById('addAgenteBtn')?.addEventListener('click', addAgenteBlank);

  document.getElementById('cambiarGuardiaBtn')?.addEventListener('click', openCambiarGuardiaModal);
  document.getElementById('closeCambiarGuardiaModal')?.addEventListener('click', closeCambiarGuardiaModal);
  document.getElementById('cancelCambiarGuardiaBtn')?.addEventListener('click', closeCambiarGuardiaModal);
  document.getElementById('guardarGuardiaBtn')?.addEventListener('click', guardarGuardiaActual);
  document.getElementById('cambiarGuardiaModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeCambiarGuardiaModal();
  });

  renderExtraFields();
  loadIncidentList();
}

/* ---------- Agente de guardia actual (fijo, compartido via Supabase) ---------- */
async function loadGuardiaActual() {
  try {
    const r = await supaFetch('config_turno?select=*&id=eq.1');
    if (r.ok) {
      const rows = await r.json();
      if (rows.length) {
        GUARDIA_ACTUAL = {
          nombre: rows[0].agente_nombre || '',
          tlf: rows[0].agente_tlf || '',
          aviso: rows[0].aviso_por || 'telefono'
        };
        renderGuardiaBar();
        return;
      }
    }
  } catch (e) { /* tabla config_turno aun no existe: seguimos con respaldo local */ }

  try {
    const cached = JSON.parse(localStorage.getItem('cecon_guardia_actual') || 'null');
    if (cached && cached.nombre) { GUARDIA_ACTUAL = cached; renderGuardiaBar(); return; }
  } catch (e) { /* ignorar */ }

  if (AGENTES.length) {
    GUARDIA_ACTUAL = { nombre: AGENTES[0].nombre, tlf: AGENTES[0].tlf || '', aviso: 'telefono' };
  }
  renderGuardiaBar();
}

function renderGuardiaBar() {
  const n = document.getElementById('guardiaBarNombre');
  const a = document.getElementById('guardiaBarAviso');
  if (n) n.textContent = GUARDIA_ACTUAL.nombre || 'Sin asignar';
  if (a) a.textContent = GUARDIA_ACTUAL.aviso === 'teams' ? 'TEAMS' : 'Teléfono';
}

function openCambiarGuardiaModal() {
  const modal = document.getElementById('cambiarGuardiaModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  const input = document.getElementById('guardiaAgenteInput');
  if (input) input.value = GUARDIA_ACTUAL.nombre || '';
  const aviso = document.getElementById('guardiaAvisoSelect');
  if (aviso) aviso.value = GUARDIA_ACTUAL.aviso || 'telefono';
  selectedGuardiaAgente = AGENTES.find(a => a.nombre === GUARDIA_ACTUAL.nombre) || null;
}

function closeCambiarGuardiaModal() {
  document.getElementById('cambiarGuardiaModal')?.classList.add('hidden');
}

async function guardarGuardiaActual() {
  const nombre = document.getElementById('guardiaAgenteInput')?.value.trim();
  const aviso = document.getElementById('guardiaAvisoSelect')?.value || 'telefono';
  if (!nombre) { showToast('Indica el agente de guardia', 'error'); return; }

  const match = (selectedGuardiaAgente && selectedGuardiaAgente.nombre === nombre)
    ? selectedGuardiaAgente
    : AGENTES.find(a => a.nombre === nombre);
  GUARDIA_ACTUAL = { nombre, tlf: match ? (match.tlf || '') : '', aviso };

  try { localStorage.setItem('cecon_guardia_actual', JSON.stringify(GUARDIA_ACTUAL)); } catch (e) { /* ignorar */ }

  try {
    await supaFetch('config_turno?on_conflict=id', {
      method: 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        id: 1,
        agente_nombre: GUARDIA_ACTUAL.nombre,
        agente_tlf: GUARDIA_ACTUAL.tlf,
        aviso_por: GUARDIA_ACTUAL.aviso,
        updated_at: new Date().toISOString()
      })
    });
  } catch (e) { /* tabla config_turno aun no existe: se queda en este dispositivo */ }

  renderGuardiaBar();
  closeCambiarGuardiaModal();
  showToast('Agente de guardia actualizado');
}

/* ---------- Carga de datos: Supabase primero, JSON local de respaldo ---------- */
async function loadServicios() {
  try {
    const r = await supaFetch('servicios?select=*&order=nombre.asc');
    if (r.ok) {
      let rows = await r.json();
      serviciosEditable = true;
      if (!rows.length) rows = await seedServiciosEnBD();
      SERVICIOS = rows.map(rowToServicio);
      return;
    }
  } catch (e) { /* tabla aun no existe: seguimos con el catalogo local */ }

  serviciosEditable = false;
  try {
    const r = await fetch('assets/data/servicios.json', { cache: 'no-store' });
    SERVICIOS = await r.json();
  } catch (e) {
    console.warn('[Informes] No se pudo cargar servicios.json:', e.message);
    SERVICIOS = [];
  }
}

async function seedServiciosEnBD() {
  try {
    const r = await fetch('assets/data/servicios.json', { cache: 'no-store' });
    const seed = await r.json();
    const payload = seed.map(s => ({
      nombre: s.nombre, componente1: s.componente1, componente2: s.componente2,
      tel1: s.tel1, tel2: s.tel2, horario_lv: s.horarioLV, horario_sdf: s.horarioSDF,
      cuarto: s.cuarto, empresa: s.empresa, vigilantes: s.vigilantes
    }));
    const ins = await supaFetch('servicios', { method: 'POST', body: JSON.stringify(payload) });
    if (ins.ok) return await ins.json();
  } catch (e) { console.warn('[Informes] No se pudo sembrar servicios en la BD:', e.message); }
  return [];
}

function rowToServicio(r) {
  return {
    id: r.id, nombre: r.nombre, componente1: r.componente1 || '', componente2: r.componente2 || '',
    tel1: r.tel1 || '', tel2: r.tel2 || '', horarioLV: r.horario_lv || '', horarioSDF: r.horario_sdf || '',
    cuarto: r.cuarto || '', empresa: r.empresa || '', vigilantes: r.vigilantes || ''
  };
}

async function loadAgentes() {
  try {
    const r = await supaFetch('agentes_guardia?select=*&order=nombre.asc');
    if (r.ok) {
      let rows = await r.json();
      if (!rows.length) rows = await seedAgentesEnBD();
      AGENTES = rows.map(a => ({ id: a.id, nombre: a.nombre, tlf: a.tlf || '' }));
      return;
    }
  } catch (e) { /* tabla aun no existe */ }

  try {
    const r = await fetch('assets/data/agentes-guardia.json', { cache: 'no-store' });
    const data = await r.json();
    AGENTES = (data.agentes || []);
  } catch (e) {
    console.warn('[Informes] No se pudo cargar agentes-guardia.json:', e.message);
    AGENTES = [];
  }
}

async function seedAgentesEnBD() {
  try {
    const r = await fetch('assets/data/agentes-guardia.json', { cache: 'no-store' });
    const data = await r.json();
    const payload = (data.agentes || []).map(a => ({ nombre: a.nombre, tlf: a.tlf }));
    const ins = await supaFetch('agentes_guardia', { method: 'POST', body: JSON.stringify(payload) });
    if (ins.ok) return await ins.json();
  } catch (e) { console.warn('[Informes] No se pudo sembrar agentes en la BD:', e.message); }
  return [];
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

/* ---------- Combobox generico de busqueda en vivo ---------- */
function setupCombobox({ inputId, dropdownId, getItems, getLabel, getSub, onSelect }) {
  const input = document.getElementById(inputId);
  const dropdown = document.getElementById(dropdownId);
  if (!input || !dropdown) return;

  function render(q) {
    const items = getItems(q);
    if (!items.length) { dropdown.style.display = 'none'; dropdown.innerHTML = ''; return; }
    dropdown.innerHTML = items.map((it, i) => `
      <div class="combo-item" data-idx="${i}">${esc(getLabel(it))}${getSub && getSub(it) ? `<span class="ci-sub">${esc(getSub(it))}</span>` : ''}</div>
    `).join('');
    dropdown.style.display = 'block';
    [...dropdown.querySelectorAll('.combo-item')].forEach((el, i) => {
      el.addEventListener('mousedown', ev => {
        ev.preventDefault();
        input.value = getLabel(items[i]);
        dropdown.style.display = 'none';
        onSelect(items[i]);
      });
    });
  }

  input.addEventListener('input', () => render(input.value.trim()));
  input.addEventListener('focus', () => render(input.value.trim()));
  input.addEventListener('blur', () => setTimeout(() => { dropdown.style.display = 'none'; }, 150));
}

function filtrarServicios(q) {
  if (!q) return SERVICIOS.slice(0, 10);
  const nq = normTxt(q);
  return SERVICIOS.filter(s => normTxt(s.nombre).includes(nq)).slice(0, 20);
}

function filtrarAgentes(q) {
  if (!q) return AGENTES.slice(0, 10);
  const nq = normTxt(q);
  return AGENTES.filter(a => normTxt(a.nombre).includes(nq)).slice(0, 20);
}

/* ---------- Servicio seleccionado: autocompletar info ---------- */
function esHorarioLaborable(dt) {
  const d = dt ? new Date(dt) : new Date();
  const dia = d.getDay();
  return dia >= 1 && dia <= 5;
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
  ].filter(([, v]) => v);

  box.style.display = 'grid';
  box.innerHTML = items.map(([l, v]) => `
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
      return `<div class="form-group${fullClass} combo-wrap">
        <label>${esc(f.label)}</label>
        <input type="text" id="ef_${f.id}" autocomplete="off">
        <div id="ef_${f.id}_dd" class="combo-dropdown"></div>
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

  // Enganchar combobox a los campos de tipo "servicio" recien creados
  tpl.fields.filter(f => f.type === 'servicio').forEach(f => {
    setupCombobox({
      inputId: `ef_${f.id}`, dropdownId: `ef_${f.id}_dd`,
      getItems: q => filtrarServicios(q),
      getLabel: s => s.nombre,
      getSub: s => [s.empresa, s.cuarto].filter(Boolean).join(' · '),
      onSelect: () => {}
    });
  });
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
  const agenteNombre = GUARDIA_ACTUAL.nombre || '';
  const notifyMethod = GUARDIA_ACTUAL.aviso || 'telefono';

  const agenteLine = agenteNombre
    ? (notifyMethod === 'teams'
        ? `Se comunica por TEAMS al Agente de guardia, ${agenteNombre}.`
        : `Se comunica al Agente de guardia, ${agenteNombre}.`)
    : '';

  return {
    servicioFull: selectedServicio ? selectedServicio.nombre : '(servicio)',
    empresa: selectedServicio ? selectedServicio.empresa : '',
    cuarto: selectedServicio ? selectedServicio.cuarto : '',
    horario: selectedServicio ? (laborable ? selectedServicio.horarioLV : selectedServicio.horarioSDF) || '' : '',
    vigilantes: selectedServicio ? selectedServicio.vigilantes : '',
    agenteGuardia: agenteNombre,
    agenteLine,
    ...readExtraFields(type)
  };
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
  const fechaStr = fecha.toLocaleDateString('es-ES', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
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

/* ---------- Guardar / listar informes (sin cambios de fondo) ---------- */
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
        type, post,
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

function copyIncidentText() {
  const text = document.getElementById('incGenerated')?.value;
  if (!text) { showToast('Genera el texto primero', 'error'); return; }
  navigator.clipboard.writeText(text).then(() => showToast('Texto copiado'));
}

function resetForm() {
  ['incGuard','incServicio','incDescription','incGenerated'].forEach(id => {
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
  if (!items.length) { list.innerHTML = '<p class="empty-state">No hay informes guardados.</p>'; return; }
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
  selectedServicio = SERVICIOS.find(s => s.nombre === inc.post) || null;
  renderServicioInfo();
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
  return new Date(iso).toLocaleString('es-ES', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' });
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}

/* ========================================================
   CORRECCIÓN DE DATOS — editar/añadir servicios y agentes
   ======================================================== */
function wireIncidentsSubnav() {
  document.querySelectorAll('.incidents-subnav .source-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.incidents-subnav .source-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const view = btn.dataset.incview;
      const vGenerar = document.getElementById('incidentsGenerarView');
      const vCorreccion = document.getElementById('incidentsCorreccionView');
      const nuevoBtn = document.getElementById('newIncidentBtn');
      if (vGenerar) vGenerar.style.display = view === 'generar' ? '' : 'none';
      if (vCorreccion) vCorreccion.style.display = view === 'correccion' ? '' : 'none';
      if (nuevoBtn) nuevoBtn.style.display = view === 'generar' ? '' : 'none';
      if (view === 'correccion') { renderCorreccionServicios(); renderCorreccionAgentes(); }
    });
  });
}

function renderCorreccionServicios() {
  const list = document.getElementById('correccionServiciosList');
  const countEl = document.getElementById('corrServiciosCount');
  if (!list) return;
  const q = document.getElementById('corrServicioSearch')?.value.trim() || '';
  const items = q ? filtrarServicios(q).concat(SERVICIOS.filter(s => normTxt(s.nombre).includes(normTxt(q))).slice(20, 60)) : SERVICIOS.slice(0, 60);
  if (countEl) countEl.textContent = SERVICIOS.length;

  if (!serviciosEditable) {
    list.innerHTML = `<p class="empty-state">La tabla de servicios aún no existe en la base de datos. Ejecuta el script SQL que te he pasado y recarga la página para poder editar aquí.</p>`;
    return;
  }

  if (!items.length) { list.innerHTML = '<p class="empty-state">Sin resultados.</p>'; return; }

  list.innerHTML = items.map(s => servicioCardHtml(s)).join('');
  items.forEach(s => {
    document.getElementById(`guardarServicio_${s.id}`)?.addEventListener('click', () => guardarServicio(s.id));
    document.getElementById(`borrarServicio_${s.id}`)?.addEventListener('click', () => borrarServicio(s.id));
  });
}

function servicioCardHtml(s) {
  const fields = [
    ['nombre','Nombre'], ['empresa','Empresa'], ['cuarto','Cuarto/Estación'],
    ['horarioLV','Horario L-V'], ['horarioSDF','Horario S-D-F'],
    ['componente1','Componente 1'], ['componente2','Componente 2'],
    ['tel1','Tel. 1'], ['tel2','Tel. 2'], ['vigilantes','Vigilantes']
  ];
  return `<div class="correccion-item" data-id="${s.id}">
    <div class="correccion-item-title">${esc(s.nombre)}</div>
    <div class="correccion-item-grid">
      ${fields.map(([k,l]) => `<label>${esc(l)}<input type="text" id="cf_${s.id}_${k}" value="${esc(s[k]||'')}"></label>`).join('')}
    </div>
    <div class="correccion-item-actions">
      <button class="btn-secondary" id="borrarServicio_${s.id}">Eliminar</button>
      <button class="btn-primary" id="guardarServicio_${s.id}">Guardar cambios</button>
    </div>
  </div>`;
}

async function guardarServicio(id) {
  const fields = ['nombre','empresa','cuarto','horarioLV','horarioSDF','componente1','componente2','tel1','tel2','vigilantes'];
  const vals = {};
  fields.forEach(k => { vals[k] = document.getElementById(`cf_${id}_${k}`)?.value.trim() || ''; });

  const payload = {
    nombre: vals.nombre, empresa: vals.empresa, cuarto: vals.cuarto,
    horario_lv: vals.horarioLV, horario_sdf: vals.horarioSDF,
    componente1: vals.componente1, componente2: vals.componente2,
    tel1: vals.tel1, tel2: vals.tel2, vigilantes: vals.vigilantes,
    updated_at: new Date().toISOString()
  };

  try {
    const r = await supaFetch(`servicios?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rows = await r.json();
    const idx = SERVICIOS.findIndex(s => s.id === id);
    if (idx >= 0 && rows[0]) SERVICIOS[idx] = rowToServicio(rows[0]);
    showToast('Servicio guardado');
  } catch (e) {
    showToast('Error al guardar servicio: ' + e.message, 'error');
  }
}

async function borrarServicio(id) {
  if (!confirm('¿Eliminar este servicio del catálogo?')) return;
  try {
    const r = await supaFetch(`servicios?id=eq.${id}`, { method: 'DELETE' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    SERVICIOS = SERVICIOS.filter(s => s.id !== id);
    renderCorreccionServicios();
    showToast('Servicio eliminado');
  } catch (e) {
    showToast('Error al eliminar: ' + e.message, 'error');
  }
}

async function addServicioBlank() {
  if (!serviciosEditable) { showToast('Primero ejecuta el script SQL y recarga la página', 'error'); return; }
  const nombre = prompt('Nombre / indicativo del nuevo servicio (ej: M-NUEVO-CUT-M):');
  if (!nombre || !nombre.trim()) return;
  try {
    const r = await supaFetch('servicios', { method: 'POST', body: JSON.stringify([{ nombre: nombre.trim() }]) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rows = await r.json();
    SERVICIOS.unshift(rowToServicio(rows[0]));
    document.getElementById('corrServicioSearch').value = '';
    renderCorreccionServicios();
    showToast('Servicio añadido — rellena sus datos y guarda');
  } catch (e) {
    showToast('Error al añadir servicio: ' + e.message, 'error');
  }
}

function renderCorreccionAgentes() {
  const list = document.getElementById('correccionAgentesList');
  const countEl = document.getElementById('corrAgentesCount');
  if (!list) return;
  if (countEl) countEl.textContent = AGENTES.length;

  if (!serviciosEditable) {
    list.innerHTML = `<p class="empty-state">Ejecuta el script SQL para poder editar los agentes aquí.</p>`;
    return;
  }
  if (!AGENTES.length) { list.innerHTML = '<p class="empty-state">Sin agentes.</p>'; return; }

  list.innerHTML = AGENTES.map(a => `
    <div class="correccion-item" data-id="${a.id}">
      <div class="correccion-item-grid">
        <label>Nombre<input type="text" id="af_${a.id}_nombre" value="${esc(a.nombre)}"></label>
        <label>Teléfono<input type="text" id="af_${a.id}_tlf" value="${esc(a.tlf)}"></label>
      </div>
      <div class="correccion-item-actions">
        <button class="btn-secondary" id="borrarAgente_${a.id}">Eliminar</button>
        <button class="btn-primary" id="guardarAgente_${a.id}">Guardar</button>
      </div>
    </div>
  `).join('');

  AGENTES.forEach(a => {
    document.getElementById(`guardarAgente_${a.id}`)?.addEventListener('click', () => guardarAgente(a.id));
    document.getElementById(`borrarAgente_${a.id}`)?.addEventListener('click', () => borrarAgente(a.id));
  });
}

async function guardarAgente(id) {
  const nombre = document.getElementById(`af_${id}_nombre`)?.value.trim();
  const tlf = document.getElementById(`af_${id}_tlf`)?.value.trim();
  try {
    const r = await supaFetch(`agentes_guardia?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify({ nombre, tlf, updated_at: new Date().toISOString() }) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const idx = AGENTES.findIndex(a => a.id === id);
    if (idx >= 0) { AGENTES[idx].nombre = nombre; AGENTES[idx].tlf = tlf; }
    showToast('Agente guardado');
  } catch (e) {
    showToast('Error al guardar agente: ' + e.message, 'error');
  }
}

async function borrarAgente(id) {
  if (!confirm('¿Eliminar este agente de guardia?')) return;
  try {
    const r = await supaFetch(`agentes_guardia?id=eq.${id}`, { method: 'DELETE' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    AGENTES = AGENTES.filter(a => a.id !== id);
    renderCorreccionAgentes();
    showToast('Agente eliminado');
  } catch (e) {
    showToast('Error al eliminar: ' + e.message, 'error');
  }
}

async function addAgenteBlank() {
  if (!serviciosEditable) { showToast('Primero ejecuta el script SQL y recarga la página', 'error'); return; }
  const nombre = prompt('Nombre del nuevo agente de guardia (ej: Sr./Sra. Apellido):');
  if (!nombre || !nombre.trim()) return;
  try {
    const r = await supaFetch('agentes_guardia', { method: 'POST', body: JSON.stringify([{ nombre: nombre.trim() }]) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rows = await r.json();
    AGENTES.unshift({ id: rows[0].id, nombre: rows[0].nombre, tlf: rows[0].tlf || '' });
    renderCorreccionAgentes();
    showToast('Agente añadido — rellena su teléfono y guarda');
  } catch (e) {
    showToast('Error al añadir agente: ' + e.message, 'error');
  }
}
