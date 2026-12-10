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

  // Carpetas de archivos
  document.getElementById('addFolderBtn')?.addEventListener('click', openAddFolderModal);
  document.getElementById('closeFolderModal')?.addEventListener('click', closeAddFolderModal);
  document.getElementById('cancelFolderBtn')?.addEventListener('click', closeAddFolderModal);
  document.getElementById('saveFolderBtn')?.addEventListener('click', uploadFolder);
  document.getElementById('addFolderModal')?.addEventListener('click', e => {
    if (e.target === e.currentTarget) closeAddFolderModal();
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

  loadFoldersForDate(date);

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

/* ========================================================
   CARPETAS DE ARCHIVOS — almacenadas en Supabase Storage
   (bucket "operativas"), organizadas por fecha/carpeta.
   ======================================================== */
const OPS_BUCKET = 'operativas';

function slugifyRuta(str) {
  return String(str || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '') || 'archivo';
}

function openAddFolderModal() {
  const modal = document.getElementById('addFolderModal');
  if (!modal) return;
  modal.classList.remove('hidden');
  const selDate = document.getElementById('opsDate')?.value || todayISO();
  const folderDate = document.getElementById('folderDate');
  if (folderDate) folderDate.value = selDate;
  document.getElementById('folderName')?.focus();
}

function closeAddFolderModal() {
  document.getElementById('addFolderModal')?.classList.add('hidden');
  document.getElementById('folderName').value = '';
  document.getElementById('folderFiles').value = '';
  document.getElementById('folderUploadProgress').textContent = '';
}

async function uploadFolder() {
  const date = document.getElementById('folderDate')?.value;
  const nombre = document.getElementById('folderName')?.value.trim();
  const filesInput = document.getElementById('folderFiles');
  const files = filesInput?.files;
  const progress = document.getElementById('folderUploadProgress');

  if (!date || !nombre || !files || !files.length) {
    showToast('Elige fecha, nombre de carpeta y al menos un archivo', 'error');
    return;
  }

  const carpetaSlug = slugifyRuta(nombre);
  let ok = 0, fail = 0;

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (progress) progress.textContent = `Subiendo ${i + 1}/${files.length}: ${file.name}...`;
    const path = `${date}/${carpetaSlug}/${slugifyRuta(file.name)}`;
    try {
      const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${OPS_BUCKET}/${path}`, {
        method: 'POST',
        headers: {
          'apikey': SUPABASE_ANON,
          'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
          'Content-Type': file.type || 'application/octet-stream',
          'x-upsert': 'true'
        },
        body: file
      });
      if (res.ok) ok++; else fail++;
    } catch (e) { fail++; }
  }

  if (progress) progress.textContent = '';
  if (ok) showToast(`Carpeta subida: ${ok} archivo(s)${fail ? `, ${fail} con error` : ''}`);
  else showToast('No se pudo subir ningún archivo. ¿Has ejecutado el script SQL del bucket?', 'error');

  closeAddFolderModal();
  if (document.getElementById('opsDate')) document.getElementById('opsDate').value = date;
  loadFoldersForDate(date);
}

async function loadFoldersForDate(date) {
  const container = document.getElementById('opsFoldersView');
  if (!container) return;
  container.innerHTML = '';

  let carpetas = [];
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${OPS_BUCKET}`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_ANON,
        'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ prefix: `${date}/`, limit: 100 })
    });
    if (!res.ok) return; // bucket aun no existe: no mostramos nada, sin error ruidoso
    const items = await res.json();
    // Las "carpetas" vienen como entradas con id === null
    carpetas = (items || []).filter(it => it.id === null).map(it => it.name);
  } catch (e) { return; }

  if (!carpetas.length) return;

  container.innerHTML = carpetas.map(c => `
    <div class="folder-card" data-carpeta="${esc(c)}">
      <div class="folder-card-header" onclick="toggleFolder('${esc(date)}','${esc(c)}')">
        <span class="folder-icon">📁</span>
        <span class="folder-name">${esc(c)}</span>
        <span class="folder-count" id="fc_${esc(date)}_${esc(c)}">...</span>
        <button class="btn-icon" onclick="event.stopPropagation(); deleteFolder('${esc(date)}','${esc(c)}')" title="Eliminar carpeta">🗑</button>
      </div>
      <div class="folder-files" id="ff_${esc(date)}_${esc(c)}"></div>
    </div>
  `).join('');

  carpetas.forEach(c => loadFolderFileCount(date, c));
}

async function listFolderFiles(date, carpeta) {
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${OPS_BUCKET}`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ prefix: `${date}/${carpeta}/`, limit: 200 })
  });
  if (!res.ok) return [];
  const items = await res.json();
  return (items || []).filter(it => it.id !== null);
}

async function loadFolderFileCount(date, carpeta) {
  const files = await listFolderFiles(date, carpeta);
  const el = document.getElementById(`fc_${date}_${carpeta}`);
  if (el) el.textContent = files.length + (files.length === 1 ? ' archivo' : ' archivos');
}

async function toggleFolder(date, carpeta) {
  const box = document.getElementById(`ff_${date}_${carpeta}`);
  if (!box) return;
  const isOpen = box.classList.contains('open');
  if (isOpen) { box.classList.remove('open'); return; }

  box.classList.add('open');
  box.innerHTML = '<p class="hint">Cargando archivos...</p>';
  const files = await listFolderFiles(date, carpeta);
  if (!files.length) { box.innerHTML = '<p class="hint">Carpeta vacía.</p>'; return; }

  box.innerHTML = files.map(f => {
    const url = `${SUPABASE_URL}/storage/v1/object/public/${OPS_BUCKET}/${date}/${carpeta}/${f.name}`;
    const size = f.metadata?.size ? formatFileSize(f.metadata.size) : '';
    return `<div class="folder-file-row">
      <a href="${url}" target="_blank" rel="noopener">📄 ${esc(f.name)}</a>
      <span class="file-size">${esc(size)}</span>
      <button class="btn-icon" onclick="deleteFile('${esc(date)}','${esc(carpeta)}','${esc(f.name)}')" title="Eliminar archivo">🗑</button>
    </div>`;
  }).join('');
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

async function deleteFile(date, carpeta, filename) {
  if (!confirm(`¿Eliminar "${filename}"?`)) return;
  await fetch(`${SUPABASE_URL}/storage/v1/object/${OPS_BUCKET}`, {
    method: 'DELETE',
    headers: {
      'apikey': SUPABASE_ANON,
      'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ prefixes: [`${date}/${carpeta}/${filename}`] })
  });
  toggleFolder(date, carpeta); // cerrar
  toggleFolder(date, carpeta); // reabrir recargado
  loadFolderFileCount(date, carpeta);
}

async function deleteFolder(date, carpeta) {
  if (!confirm(`¿Eliminar la carpeta "${carpeta}" y todo su contenido?`)) return;
  const files = await listFolderFiles(date, carpeta);
  const prefixes = files.map(f => `${date}/${carpeta}/${f.name}`);
  if (prefixes.length) {
    await fetch(`${SUPABASE_URL}/storage/v1/object/${OPS_BUCKET}`, {
      method: 'DELETE',
      headers: {
        'apikey': SUPABASE_ANON,
        'Authorization': `Bearer ${getToken() || SUPABASE_ANON}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ prefixes })
    });
  }
  showToast('Carpeta eliminada');
  loadFoldersForDate(date);
}
