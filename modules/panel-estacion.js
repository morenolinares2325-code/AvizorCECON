/* AVIZORCECON — MODULO PANELES DE ESTACION v1.0
   Abre el panel real de llegadas/salidas de una estacion de Adif (datos
   "Infotren Vista") en una pestaña nueva, con la estacion/vista/trafico
   que el usuario elija aqui mismo. Se usa el servicio de un tercero
   (Ferropanel, ferropanel.rubenbupe.com — no oficial, no afiliado a
   Adif): se comprobo que ese servicio bloquea ser incrustado en un
   iframe desde otro dominio, asi que esta seccion NO lo incrusta, solo
   prepara la URL correcta y la abre en pestaña aparte. */

(function () {
  function buildUrl() {
    const sel = document.getElementById('panelEstacionSelect');
    const manual = document.getElementById('panelEstacionCodigoManual');
    const vistaBtn = document.querySelector('#panelEstacionVista .seg-btn.active');
    const vista = vistaBtn ? vistaBtn.dataset.vista : 'departures';

    const stationCode = (manual && manual.value.trim()) ? manual.value.trim() : (sel ? sel.value : '');
    const traffic = [...document.querySelectorAll('#panelEstacionTraffic .panel-estacion-chip.active')]
      .map(c => c.dataset.val);

    const params = new URLSearchParams({
      interfaz: `adif-infotren-vista-${vista}`,
      stationCode: stationCode,
      traffic: traffic.join(','),
      languages: 'ESP',
      fontSize: '1',
      showHeader: 'true',
      showAccess: 'false',
      showPlatform: 'true',
      showProduct: 'true',
      showNumber: 'true',
      countdown: 'true',
      showAllTrains: 'false',
    });
    return `https://ferropanel.rubenbupe.com/panel?${params.toString()}`;
  }

  function wirePanelEstacion() {
    const vistaGroup = document.getElementById('panelEstacionVista');
    if (vistaGroup) {
      vistaGroup.querySelectorAll('.seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          vistaGroup.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
        });
      });
    }

    const trafficGroup = document.getElementById('panelEstacionTraffic');
    if (trafficGroup) {
      trafficGroup.querySelectorAll('.panel-estacion-chip').forEach(chip => {
        chip.addEventListener('click', () => chip.classList.toggle('active'));
      });
    }

    const btnAbrir = document.getElementById('panelEstacionAbrir');
    if (btnAbrir) {
      btnAbrir.addEventListener('click', () => {
        const sel = document.getElementById('panelEstacionSelect');
        const manual = document.getElementById('panelEstacionCodigoManual');
        const stationCode = (manual && manual.value.trim()) ? manual.value.trim() : (sel ? sel.value : '');
        if (!stationCode) {
          if (window.showToast) showToast('Elige una estación o escribe un código Adif.');
          return;
        }
        window.open(buildUrl(), '_blank', 'noopener');
      });
    }
  }

  document.addEventListener('DOMContentLoaded', wirePanelEstacion);

  console.log('[AvizorCECON v13.0] Módulo Paneles de Estación iniciado');
})();
