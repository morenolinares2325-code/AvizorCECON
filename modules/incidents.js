/* ==========================================
   AVIZORCECON — INCIDENTS MODULE
   Generación y gestión de informes
   ========================================== */

let incidentsLoaded = false;

function initIncidents() {
  if (incidentsLoaded) { loadIncidentList(); return; }
  incidentsLoaded = true;

  // Set datetime default = ahora
  const dtInput = document.getElementById('incDateTime');
  if (dtInput) {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    dtInput.value = now.toISOString().slice(0, 16);
  }

  // Botones
  document.getElementById('generateBtn')?.addEventListener('click', generateIncidentText);
  document.getElementById('saveIncidentBtn')?.addEventListener('click', saveIncident);
  document.getElementById('copyIncidentBtn')?.addEventListener('click', copyIncidentText);
  document.getElementById('newIncidentBtn')?.addEventListener('click', resetForm);

  // Filtro
  document.getElementById('incSearch')?.addEventListener('input', filterIncidents);
  document.getElementById('incFilter')?.addEventListener('change', filterIncidents);

  loadIncidentList();
}

/* ---------- Generar texto ---------- */
function generateIncidentText() {
  const guard   = document.getElementById('incGuard')?.value.trim();
  const dt      = document.getElementById('incDateTime')?.value;
  const type    = document.getElementById('incType')?.value;
  const post    = document.getElementById('incPost')?.value.trim();
  const desc    = document.getElementById('incDescription')?.value.trim();
  const textarea = document.getElementById('incGenerated');

  if (!guard || !dt || !type || !desc) {
    showToast('Rellena al menos: vigilante, fecha, tipo y descripción', 'error');
    return;
  }

  const typeLabels = {
    delay:      'Descubierto / Retraso en incorporación',
    absence:    'Ausencia del servicio',
    incident:   'Incidencia en servicio',
    injury:     'Lesión / Baja',
    altercation:'Altercado / Incidencia de seguridad',
    alarm:      'Activación de alarma Integra',
    other:      'Otra incidencia'
  };

  const fecha = new Date(dt);
  const fechaStr = fecha.toLocaleDateString('es-ES', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  });
  const horaStr = fecha.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

  const texto = `INFORME DE INCIDENCIA — CECON · RENFE
${'─'.repeat(50)}
Fecha y hora: ${fechaStr} a las ${horaStr}h
Vigilante:    ${guard}
Tipo:         ${typeLabels[type] || type}
Puesto:       ${post || 'No especificado'}
${'─'.repeat(50)}
DESCRIPCIÓN:

${desc}

${'─'.repeat(50)}
Informe generado por AvizorCECON — ${new Date().toLocaleString('es-ES')}
Operador: ${currentProfile?.name || 'Operador CECON'}`;

  if (textarea) textarea.value = texto;
}

/* ---------- Guardar ---------- */
async function saveIncident() {
  const guard = document.getElementById('incGuard')?.value.trim();
  const dt    = document.getElementById('incDateTime')?.value;
  const type  = document.getElementById('incType')?.value;
  const post  = document.getElementById('incPost')?.value.trim();
  const desc  = document.getElementById('incDescription')?.value.trim();
  const gen   = document.getElementById('incGenerated')?.value.trim();

  if (!guard || !dt || !type || !desc) {
    showToast('Rellena los campos obligatorios', 'error');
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
  ['incGuard','incPost','incDescription','incGenerated'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const sel = document.getElementById('incType');
  if (sel) sel.value = '';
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

  const typeLabels = {
    delay:'Descubierto', absence:'Ausencia', incident:'Incidencia',
    injury:'Lesión', altercation:'Altercado', alarm:'Alarma', other:'Otro'
  };
  const typeBadge = {
    delay:'orange', absence:'blue', incident:'red',
    injury:'red', altercation:'red', alarm:'orange', other:'muted'
  };

  list.innerHTML = items.map(inc => `
    <div class="incident-item">
      <div class="incident-item-header">
        <strong>${esc(inc.guard_name)}</strong>
        <span class="badge badge-${typeBadge[inc.type] || 'muted'}">${typeLabels[inc.type] || inc.type}</span>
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
  document.getElementById('incPost').value = inc.post || '';
  document.getElementById('incDescription').value = inc.description || '';
  document.getElementById('incType').value = inc.type || '';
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
