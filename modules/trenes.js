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

  // Codigos de rol que de verdad se usan como sufijo en el material (ver
  // ROLE_CODES mas abajo): al final del numero de coche a veces se pone
  // una letra para distinguir el coche motor (M) del remolque (R) o del
  // remolque/motor con cabina (Rc/Mc) — "465050M" NO es el mismo coche
  // que "465050R", aunque compartan el mismo numero base de la UT.
  const LETRA_VALIDA = /^(MC|RC|RI|M|R)$/;

  // Dado lo que escribe el usuario, separa el codigo de serie (3 digitos),
  // un posible numero de unidad/remolque y, al final, una posible letra de
  // rol (M/R/Mc/Rc/Ri). Ej: "446100" -> serie "446", numeroUnidad 100.
  // "465050M" -> serie "465", numeroUnidad 50, letraRol "M".
  // "465-050-R" (con guiones) tambien se admite.
  function parseConsulta(q) {
    const limpio = (q || '').replace(/\s+/g, '').toUpperCase();
    const m = limpio.match(/^(\d{3})[-\/]?(\d{1,4})?[-\/]?([A-Z]{1,2})?$/);
    if (m) {
      const letra = m[3] && LETRA_VALIDA.test(m[3]) ? m[3] : null;
      return { serieTexto: m[1], numeroUnidad: m[2] ? parseInt(m[2], 10) : null, letraRol: letra };
    }
    return { serieTexto: limpio, numeroUnidad: null, letraRol: null };
  }

  // Extrae el codigo de rol (M/R/Mc/Rc/Ri) del final de un texto de rol
  // tipo "Motor (M)" o "Remolque con cabina (Rc)". Devuelve null si el rol
  // no tiene un codigo reconocido (ej. "Cabeza tractora (motor)" en AVE/
  // Talgo, que no sigue esta convencion de letra+numero).
  function letraDeRol(rol) {
    const m = String(rol || '').match(/\(([A-Za-z]{1,3})\)\s*$/);
    if (!m) return null;
    const cod = m[1].toUpperCase();
    return LETRA_VALIDA.test(cod) ? cod : null;
  }

  function buscarSeries(query) {
    const q = normTxt(query);
    if (!q) return [];
    return TRENES_DATA.filter(s => {
      return normTxt(s.codigo).includes(q) || normTxt(s.nombre).includes(q);
    }).slice(0, 8);
  }

  function renderComposicion(serie, numeroUnidad, letraRol) {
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
      // completa de todos los coches, UT incluida, va siempre entera. Si
      // ademas se pidio una letra de rol concreta (M/R/Mc/Rc), se destaca
      // tambien ese coche (puede coincidir con el de la UT o ser otro).
      filas = coches.map((c, i) => {
        const esUT = /\(UT\)/i.test(c.rol);
        const cod = letraDeRol(c.rol);
        const esBuscado = letraRol && cod === letraRol;
        const destacar = esUT || esBuscado;
        return `
        <div class="tren-coche-row${destacar ? ' tren-coche-ut' : ''}">
          <span class="tren-coche-pos">Coche ${i + 1}</span>
          <span class="tren-coche-rol">${esc(c.rol)}</span>
          <span class="tren-coche-num">${esc(c.numero)}${destacar ? ' ★' : ''}</span>
        </div>`;
      }).join('');
      return `<div class="tren-composicion">${filas}</div>
        <p class="hint">${esc(serie.formula.descripcion)}</p>`;
    }
    // Sin formula verificada: no se inventa un numero distinto por coche,
    // pero SI se aplica la convencion real de campo que confirmo el
    // usuario — el mismo numero de UT con una letra de rol al final
    // (465050M = coche motor, 465050R = coche remolque de esa misma UT).
    // Cuando varios coches comparten rol (ej. los dos motores de un
    // M-R-R-M) comparten tambien ese mismo numero+letra: en la practica no
    // se distinguen entre si por numeracion, solo por su posicion fisica
    // (cabeza/cola), que es justo lo que muestra esta lista.
    const basePadded = numeroUnidad ? String(numeroUnidad).padStart(3, '0') : null;
    filas = serie.formacion.map((rol, i) => {
      const cod = letraDeRol(rol);
      const numTxt = (basePadded && cod) ? `${serie.codigo}-${basePadded}${cod}` : '';
      const esBuscado = letraRol && cod === letraRol;
      return `
      <div class="tren-coche-row${esBuscado ? ' tren-coche-ut' : ''}">
        <span class="tren-coche-pos">Coche ${i + 1}</span>
        <span class="tren-coche-rol">${esc(rol)}</span>
        ${numTxt ? `<span class="tren-coche-num">${esc(numTxt)}${esBuscado ? ' ★' : ''}</span>` : ''}
      </div>`;
    }).join('');
    const avisoNumero = numeroUnidad
      ? '<p class="hint">Numeración por letra de rol (M = motor, R = remolque, Mc/Rc = con cabina) sobre el número de UT consultado: es la convención habitual de campo, pero puede variar en alguna unidad concreta por reformas históricas — contrástalo con la UT real si tienes alguna duda en un parte.</p>'
      : '';
    return `<div class="tren-composicion">${filas}</div>${avisoNumero}`;
  }

  const CATEGORIA_ACENTO = {
    cercanias: '#dc3545',
    media_distancia: '#ff6b35',
    ave_ld: '#8e44ad',
    locomotoras: '#6c757d',
  };
  const ROL_NOMBRE = { M: 'motor', R: 'remolque', MC: 'motor con cabina', RC: 'remolque con cabina', RI: 'remolque intermedio' };

  function renderFicha(serie, numeroUnidad, letraRol) {
    const acento = CATEGORIA_ACENTO[serie.categoria] || 'var(--accent-color,#2f81f7)';
    if (serie.estado === 'pendiente') {
      return `<div class="tren-card tren-card-pendiente" style="border-left-color:${acento}">
        <div class="tren-card-head">
          <span class="tren-card-serie">${esc(serie.codigo)}</span>
          <span class="tren-card-cat">${esc(serie.categoriaLabel || CATEGORIA_LABEL[serie.categoria] || '')}</span>
        </div>
        <h3>${esc(serie.nombre)}</h3>
        <p class="hint">⏳ Ficha técnica pendiente de completar en una próxima versión.</p>
      </div>`;
    }
    const basePadded = numeroUnidad ? String(numeroUnidad).padStart(3, '0') : '';
    const utTxt = numeroUnidad ? `${esc(serie.codigo)}-${basePadded}` : '';
    const rolTxt = letraRol ? (ROL_NOMBRE[letraRol] || letraRol.toLowerCase()) : '';
    return `<div class="tren-card" style="border-left-color:${acento}">
      <div class="tren-card-head">
        <span class="tren-card-serie">${esc(serie.codigo)}</span>
        <span class="tren-card-cat" style="color:${acento}">${esc(CATEGORIA_LABEL[serie.categoria] || '')}</span>
      </div>
      <h3>${esc(serie.nombre)}</h3>
      ${utTxt ? `<div class="tren-ut-destacada">
          <span class="tren-ut-label">UT consultada</span>
          <span class="tren-ut-num">${utTxt}${letraRol ? `<small>${esc(letraRol)}</small>` : ''}</span>
          ${rolTxt ? `<span class="tren-ut-rol">coche ${esc(rolTxt)}</span>` : ''}
        </div>` : ''}
      <div class="tren-card-tiles">
        ${serie.fabricante ? `<div class="tren-tile"><span class="tren-tile-ico">🏭</span><span class="tren-tile-label">Fabricante</span><span class="tren-tile-val">${esc(serie.fabricante)}</span></div>` : ''}
        ${serie.anios ? `<div class="tren-tile"><span class="tren-tile-ico">📅</span><span class="tren-tile-label">Años</span><span class="tren-tile-val">${esc(serie.anios)}</span></div>` : ''}
        ${serie.coches ? `<div class="tren-tile"><span class="tren-tile-ico">🚃</span><span class="tren-tile-label">Coches</span><span class="tren-tile-val">${esc(String(serie.coches))}</span></div>` : ''}
        ${serie.velocidad ? `<div class="tren-tile"><span class="tren-tile-ico">⚡</span><span class="tren-tile-label">Velocidad</span><span class="tren-tile-val">${esc(serie.velocidad)}</span></div>` : ''}
        ${serie.tension ? `<div class="tren-tile"><span class="tren-tile-ico">🔌</span><span class="tren-tile-label">Tensión</span><span class="tren-tile-val">${esc(serie.tension)}</span></div>` : ''}
        ${serie.anchoVia ? `<div class="tren-tile"><span class="tren-tile-ico">📏</span><span class="tren-tile-label">Ancho de vía</span><span class="tren-tile-val">${esc(serie.anchoVia)}</span></div>` : ''}
        ${serie.potencia ? `<div class="tren-tile"><span class="tren-tile-ico">💪</span><span class="tren-tile-label">Potencia</span><span class="tren-tile-val">${esc(serie.potencia)}</span></div>` : ''}
        ${serie.capacidad ? `<div class="tren-tile"><span class="tren-tile-ico">🧍</span><span class="tren-tile-label">Capacidad</span><span class="tren-tile-val">${esc(serie.capacidad)}</span></div>` : ''}
      </div>
      <h4>Numeración completa de todos los coches (de cabeza a cola, UT incluida)</h4>
      ${renderComposicion(serie, numeroUnidad, letraRol)}
      ${serie.notas ? `<h4>Notas</h4><p class="hint">${esc(serie.notas)}</p>` : ''}
    </div>`;
  }

  function mostrarResultado(query) {
    const cont = document.getElementById('trenesResultado');
    if (!cont) return;
    const { serieTexto, numeroUnidad, letraRol } = parseConsulta(query);
    const exacto = TRENES_DATA.find(s => normTxt(s.codigo) === normTxt(serieTexto) || normTxt(s.codigo).split('/').includes(normTxt(serieTexto)));
    if (exacto) {
      cont.innerHTML = renderFicha(exacto, numeroUnidad, letraRol);
      return;
    }
    const candidatas = buscarSeries(serieTexto);
    if (candidatas.length === 1) {
      cont.innerHTML = renderFicha(candidatas[0], numeroUnidad, letraRol);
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
