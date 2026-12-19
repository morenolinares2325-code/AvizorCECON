/* AVIZORCECON — MODULO LISTADO DE TRENES v1.0
   Buscador de material rodante: composicion de coches de la UT (unidad de
   tren) e informacion tecnica. Catalogo en construccion, se amplia en
   proximas versiones (Media Distancia, AVE/Larga Distancia, locomotoras de
   mercancias y maniobras). */

(function () {
  const CATEGORIA_LABEL = {
    cercanias: 'Cercanías',
    media_distancia: 'Media Distancia',
    ave_ld: 'AVE / Larga Distancia',
    locomotoras: 'Mercancías / Maniobras',
  };

  function normTxt(s) {
    return (s || '').toString().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // Dado lo que escribe el usuario, separa el codigo de serie (3 digitos) de
  // un posible numero de unidad/remolque a continuacion. Ej: "446100" ->
  // serie "446", numeroUnidad 100. "446" -> serie "446", sin numero.
  function parseConsulta(q) {
    const limpio = (q || '').replace(/\s+/g, '').toUpperCase();
    const m = limpio.match(/^(\d{3})[-\/]?(\d{1,4})?$/);
    if (m) return { serieTexto: m[1], numeroUnidad: m[2] ? parseInt(m[2], 10) : null };
    return { serieTexto: limpio, numeroUnidad: null };
  }

  function buscarSeries(query) {
    const q = normTxt(query);
    if (!q) return [];
    return TRENES_DATA.filter(s => {
      return normTxt(s.codigo).includes(q) || normTxt(s.nombre).includes(q);
    }).slice(0, 8);
  }

  function renderComposicion(serie, numeroUnidad) {
    if (!serie.formacion || !serie.formacion.length) {
      return '<p class="hint">Composición no disponible todavía para esta serie.</p>';
    }
    // Si hay formula y el usuario dio un numero de unidad, calculamos los
    // numeros de coche reales; si no, mostramos solo el tipo de cada coche
    // en su posicion (de cabeza a cola), que es lo minimo necesario para
    // poder decir "coche nº X vandalizado" en un parte.
    let filas;
    if (serie.formula && numeroUnidad) {
      const coches = serie.formula.calcular(numeroUnidad);
      // La UT se nombra por uno de estos coches (el que marca "rol" con
      // "(UT)"); lo destacamos pero SIN quitarlo de la lista: la numeración
      // completa de todos los coches, UT incluida, va siempre entera.
      filas = coches.map((c, i) => {
        const esUT = /\(UT\)/i.test(c.rol);
        return `
        <div class="tren-coche-row${esUT ? ' tren-coche-ut' : ''}">
          <span class="tren-coche-pos">Coche ${i + 1}</span>
          <span class="tren-coche-rol">${esc(c.rol)}</span>
          <span class="tren-coche-num">${esc(c.numero)}${esUT ? ' ★' : ''}</span>
        </div>`;
      }).join('');
      return `<div class="tren-composicion">${filas}</div>
        <p class="hint">${esc(serie.formula.descripcion)}</p>`;
    }
    filas = serie.formacion.map((rol, i) => `
      <div class="tren-coche-row">
        <span class="tren-coche-pos">Coche ${i + 1}</span>
        <span class="tren-coche-rol">${esc(rol)}</span>
      </div>`).join('');
    const avisoNumero = numeroUnidad
      ? '<p class="hint">Para esta serie no se calcula la numeración exacta de cada coche (varía por reformas históricas de la unidad); usa el orden de coches de abajo para identificar la posición en el parte.</p>'
      : '';
    return `<div class="tren-composicion">${filas}</div>${avisoNumero}`;
  }

  function renderFicha(serie, numeroUnidad) {
    if (serie.estado === 'pendiente') {
      return `<div class="tren-card tren-card-pendiente">
        <div class="tren-card-head">
          <span class="tren-card-serie">${esc(serie.codigo)}</span>
          <span class="tren-card-cat">${esc(serie.categoriaLabel || CATEGORIA_LABEL[serie.categoria] || '')}</span>
        </div>
        <h3>${esc(serie.nombre)}</h3>
        <p class="hint">⏳ Ficha técnica pendiente de completar en una próxima versión.</p>
      </div>`;
    }
    const utTxt = numeroUnidad ? `${esc(serie.codigo)}-${String(numeroUnidad).padStart(3, '0')}` : '';
    return `<div class="tren-card">
      <div class="tren-card-head">
        <span class="tren-card-serie">${esc(serie.codigo)}</span>
        <span class="tren-card-cat">${esc(CATEGORIA_LABEL[serie.categoria] || '')}</span>
      </div>
      ${utTxt ? `<div class="tren-ut-destacada">UT: <strong>${utTxt}</strong></div>` : ''}
      <h3>${esc(serie.nombre)}</h3>
      <div class="tren-card-meta">
        ${serie.fabricante ? `<span>🏭 ${esc(serie.fabricante)}</span>` : ''}
        ${serie.anios ? `<span>📅 ${esc(serie.anios)}</span>` : ''}
        ${serie.coches ? `<span>🚃 ${esc(String(serie.coches))} coches</span>` : ''}
      </div>
      <h4>Numeración completa de todos los coches (de cabeza a cola, UT incluida)</h4>
      ${renderComposicion(serie, numeroUnidad)}
      <h4>Prestaciones</h4>
      <div class="tren-card-meta">
        ${serie.velocidad ? `<span>⚡ ${esc(serie.velocidad)}</span>` : ''}
        ${serie.tension ? `<span>🔌 ${esc(serie.tension)}</span>` : ''}
        ${serie.anchoVia ? `<span>📏 ${esc(serie.anchoVia)}</span>` : ''}
        ${serie.potencia ? `<span>💪 ${esc(serie.potencia)}</span>` : ''}
        ${serie.capacidad ? `<span>🧍 ${esc(serie.capacidad)}</span>` : ''}
      </div>
      ${serie.notas ? `<p class="hint">${esc(serie.notas)}</p>` : ''}
    </div>`;
  }

  function mostrarResultado(query) {
    const cont = document.getElementById('trenesResultado');
    if (!cont) return;
    const { serieTexto, numeroUnidad } = parseConsulta(query);
    const exacto = TRENES_DATA.find(s => normTxt(s.codigo) === normTxt(serieTexto) || normTxt(s.codigo).split('/').includes(normTxt(serieTexto)));
    if (exacto) {
      cont.innerHTML = renderFicha(exacto, numeroUnidad);
      return;
    }
    const candidatas = buscarSeries(serieTexto);
    if (candidatas.length === 1) {
      cont.innerHTML = renderFicha(candidatas[0], numeroUnidad);
    } else if (candidatas.length > 1) {
      cont.innerHTML = `<p class="hint">Varias coincidencias, elige una:</p>
        <div class="tren-chips">${candidatas.map(s => `<button class="tren-chip" data-codigo="${esc(s.codigo)}">${esc(s.codigo)}</button>`).join('')}</div>`;
    } else {
      cont.innerHTML = `<p class="hint">No se encuentra la serie "${esc(serieTexto)}" en el catálogo todavía. Catálogo en construcción: se amplía en próximas versiones.</p>`;
    }
  }

  // ---- Autocompletado (mismo patron que el buscador de estaciones) ----
  let activeIdx = -1;
  let items = [];

  function hideSuggestions() {
    const box = document.getElementById('trenesSuggestions');
    if (box) { box.style.display = 'none'; box.innerHTML = ''; }
    activeIdx = -1;
    items = [];
  }

  function positionSuggestions() {
    const box = document.getElementById('trenesSuggestions');
    const input = document.getElementById('trenesSearchInput');
    if (!box || !input) return;
    const r = input.getBoundingClientRect();
    box.style.position = 'fixed';
    box.style.left = r.left + 'px';
    box.style.top = (r.bottom + 2) + 'px';
    box.style.width = r.width + 'px';
  }

  function renderSuggestions(query) {
    const box = document.getElementById('trenesSuggestions');
    if (!box) return;
    const { serieTexto } = parseConsulta(query);
    items = buscarSeries(serieTexto);
    if (!items.length) { hideSuggestions(); return; }
    box.innerHTML = items.map((s, i) => `
      <div class="search-suggestion-item" data-idx="${i}">
        <strong>${esc(s.codigo)}</strong> — ${esc(s.nombre)}
      </div>`).join('');
    box.style.display = 'block';
    activeIdx = -1;
    positionSuggestions();
    box.querySelectorAll('.search-suggestion-item').forEach(el => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const idx = parseInt(el.dataset.idx, 10);
        seleccionar(items[idx]);
      });
    });
  }

  function highlightActive() {
    const box = document.getElementById('trenesSuggestions');
    if (!box) return;
    box.querySelectorAll('.search-suggestion-item').forEach((el, i) => {
      el.classList.toggle('active', i === activeIdx);
      if (i === activeIdx) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function seleccionar(serie) {
    const input = document.getElementById('trenesSearchInput');
    if (input) input.value = serie.codigo;
    hideSuggestions();
    mostrarResultado(serie.codigo);
  }

  function wireBuscador() {
    const input = document.getElementById('trenesSearchInput');
    if (!input) return;
    input.addEventListener('input', () => {
      renderSuggestions(input.value);
      if (!input.value.trim()) {
        document.getElementById('trenesResultado').innerHTML = '';
      }
    });
    input.addEventListener('focus', () => { if (input.value.trim()) renderSuggestions(input.value); });
    input.addEventListener('blur', () => setTimeout(hideSuggestions, 150));
    input.addEventListener('keydown', (e) => {
      if (!items.length) {
        if (e.key === 'Enter') { e.preventDefault(); mostrarResultado(input.value); hideSuggestions(); }
        return;
      }
      if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = Math.min(activeIdx + 1, items.length - 1); highlightActive(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = Math.max(activeIdx - 1, 0); highlightActive(); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeIdx >= 0 && items[activeIdx]) seleccionar(items[activeIdx]);
        else { mostrarResultado(input.value); hideSuggestions(); }
      } else if (e.key === 'Escape') { hideSuggestions(); }
    });

    document.querySelectorAll('#trenesEjemplos .tren-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        input.value = btn.dataset.codigo;
        hideSuggestions();
        mostrarResultado(btn.dataset.codigo);
      });
    });
  }

  function initTrenes() {
    const cont = document.getElementById('trenesEjemplos');
    if (cont) {
      cont.innerHTML = TRENES_EJEMPLOS.map(c => `<button class="tren-chip" data-codigo="${esc(c)}">${esc(c)}</button>`).join('');
    }
    wireBuscador();
    window.addEventListener('resize', positionSuggestions);
  }

  // esc() ya existe como helper global en otros modulos de la app; si no
  // estuviera disponible por algun motivo, definimos un fallback minimo.
  if (typeof window.esc !== 'function' && typeof esc !== 'function') {
    window.esc = function (s) {
      return (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    };
  }

  document.addEventListener('DOMContentLoaded', () => {
    // El modulo "operations" (ahora Listado de trenes) puede no estar
    // presente si el usuario no ha abierto nunca esa pestaña; initTrenes
    // es barato de llamar siempre, las consultas al DOM son defensivas.
    initTrenes();
  });

  console.log('[AvizorCECON v12.6] Módulo Listado de trenes iniciado');
})();
