/* ==========================================
   AVIZORCECON — OPERATIONS MODULE
   Operativa del día — visualizar y añadir
   ========================================== */

let opsLoaded = false;
let allOps = [];

function initOperations() {
  if (opsLoaded) { refreshOpsDayList(); return; }
  opsLoaded = true;

  // Set date = hoy
  const dateInput = document.getElementById('opsDate');
  if (dateInput) {
    dateInput.value = todayISO();
    dateInput.addEventListener('change', () => loadOpsForDate(dateInput.value));
  }

  // Botón añadir
  document.getElementById('addOpBtn')?.addEventListener('click', openAddOpModal);
  document.getElementById('closeOpModal')?.addEventListener('click', closeAddOpModal);
  document.getElementById('cancelOpBtn')?.addEventListener('click', closeAddOpModal);
  document.getElementById('saveOpBtn')?.addEventListener('click', saveOperation);

  // Modal overlay click
  document.getElementById('addOpModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeAddOpModal();
  });

  loadAllOps();
}

/* ---------- Cargar todas las operativas ---------- */
async function loadAllOps() {
  try {
    const res = await supaFetch('operations?select=*&order=op_date.desc');
    allOps = await res.json();
    refreshOpsDayList();
    // Cargar la del día actual si existe
    const today = document.getElementById('opsDate')?.value || todayISO();
    loadOpsForDate(today);
  } catch {}
}

/* ---------- Lista de días con operativa ---------- */
function refreshOpsDayList() {
  const list = document.getElementById('opsDayList');
  if (!list) return;

  const days = [...new Set(allOps.map(o => o.op_date))].sort().reverse().slice(0, 30);

  if (!days.length) {
    list.innerHTML = '<p class="hint">No hay operativas guardadas.</p>';
    return;
  }

  list.innerHTML = days.map(d => {
    const count = allOps.filter(o => o.op_date === d).length;
    return `
      <div class="ops-day-item" onclick="loadOpsForDate('${d}')">
        <span class="ops-day-date">${formatDateShort(d)}</span>
        <span class="badge badge-blue">${count}</span>
      </div>
    `;
  }).join('');
}

/* ---------- Cargar operativas de un día ---------- */
function loadOpsForDate(date) {
  const view = document.getElementById('opsView');
  if (!view) return;

  const ops = allOps.filter(o => o.op_date === date);

  if (!ops.length) {
    view.innerHTML = `
      <div class="empty-state-large">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="1.5">
          <rect x="3" y="4" width="18" height="18" rx="2"/>
          <line x1="16" y1="2" x2="16" y2="6"/>
          <line x1="8" y1="2" x2="8" y2="6"/>
          <line x1="3" y1="10" x2="21" y2="10"/>
        </svg>
        <p>No hay operativa para ${formatDateLong(date)}</p>
        <p class="hint">Pulsa "Añadir operativa" para crear una</p>
      </div>
    `;
    return;
  }

  view.innerHTML = ops.map(op => `
    <div class="op-card">
      <div class="op-card-header">
        <h3>${esc(op.title)}</h3>
        <div class="op-card-actions">
          <button class="btn-icon" onclick="copyOp('${op.id}')" title="Copiar texto">📋</button>
          <button class="btn-icon" onclick="deleteOp('${op.id}')" title="Eliminar">🗑</button>
        </div>
      </div>
      <div class="op-card-meta">
        📅 ${formatDateLong(op.op_date)} · Añadida por ${esc(op.created_by_name || 'Operador')}
      </div>
      <pre class="op-card-content">${esc(op.content)}</pre>
    </div>
  `).join('');
}

/* ---------- Modal ---------- */
function openAddOpModal() {
  const modal = document.getElementById('addOpModal');
  if (!modal) return;
  modal.classList.remove('hidden');

  // Fecha = seleccionada
  const selDate = document.getElementById('opsDate')?.value || todayISO();
  const opDate = document.getElementById('opDate');
  if (opDate) opDate.value = selDate;

  document.getElementById('opTitle')?.focus();
}

function closeAddOpModal() {
  document.getElementById('addOpModal')?.classList.add('hidden');
  document.getElementById('opTitle').value = '';
  document.getElementById('opContent').value = '';
}

/* ---------- Guardar ---------- */
async function saveOperation() {
  const date    = document.getElementById('opDate')?.value;
  const title   = document.getElementById('opTitle')?.value.trim();
  const content = document.getElementById('opContent')?.value.trim();

  if (!date || !title || !content) {
    showToast('Rellena todos los campos', 'error');
    return;
  }

  try {
    const res = await supaFetch('operations', {
      method: 'POST',
      body: JSON.stringify({
        op_date: date,
        title,
        content,
        created_by: currentProfile?.user_id,
        created_by_name: currentProfile?.name,
        created_at: new Date().toISOString()
      })
    });
    const created = await res.json();
    allOps.unshift(Array.isArray(created) ? created[0] : created);
    refreshOpsDayList();
    closeAddOpModal();
    // Ir al día recién creado
    if (document.getElementById('opsDate')) {
      document.getElementById('opsDate').value = date;
    }
    loadOpsForDate(date);
    showToast('Operativa guardada');
  } catch (e) {
    showToast('Error: ' + e.message, 'error');
  }
}

/* ---------- Copiar y eliminar ---------- */
function copyOp(id) {
  const op = allOps.find(o => o.id === id);
  if (!op) return;
  navigator.clipboard.writeText(`${op.title}\n\n${op.content}`)
    .then(() => showToast('Operativa copiada'));
}

async function deleteOp(id) {
  if (!confirm('¿Eliminar esta operativa?')) return;
  await supaFetch(`operations?id=eq.${id}`, { method: 'DELETE' });
  allOps = allOps.filter(o => o.id !== id);
  refreshOpsDayList();
  const date = document.getElementById('opsDate')?.value || todayISO();
  loadOpsForDate(date);
}

/* ---------- Utilidades ---------- */
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatDateShort(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('es-ES', {
    day: '2-digit', month: 'short'
  });
}

function formatDateLong(iso) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('es-ES', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  });
}

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}
