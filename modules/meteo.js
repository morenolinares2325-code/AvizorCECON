/* ==========================================
   AVIZORCECON — METEOROLOGÍA v8.3
   El mapa de Windy incrustado lo trae todo: nubes, lluvia,
   viento, temperatura, presión, modelo, altura y pronóstico
   horario, con su propio menú de capas y el detalle al pinchar
   en cualquier punto. Ya no hace falta pedir nada a Open-Meteo
   ni montar tarjetas propias por ciudad.

   El iframe tiene `loading="lazy"`, así que el navegador no lo
   carga hasta que la sección es visible — no afecta al
   rendimiento del mapa ferroviario, que es lo importante.
   ========================================== */
'use strict';

// No hay nada que inicializar por JS: el iframe de Windy se
// carga solo (lazy) cuando el usuario entra en la pestaña.
// Se deja la función vacía porque js/app.js la llama al
// cambiar de módulo (switchModule -> initMeteo()).
function initMeteo(){ /* noop: Windy se autogestiona */ }
