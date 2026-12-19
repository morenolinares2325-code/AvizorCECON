/* AVIZORCECON — DATOS DE MATERIAL RODANTE v1.0
   Ficha técnica de series de Renfe: composición de coches, formación de la UT
   y prestaciones. Catálogo en construcción: se amplía por tandas en próximas
   versiones. Cuando una serie no tiene "formula" verificada, se muestra la
   composición habitual pero SIN calcular números de coche concretos, para no
   dar por buena una numeración que varía unidad a unidad (reformas/cambios
   de serie a lo largo de los años). */

const TRENES_DATA = [
  // ===================== CERCANÍAS (EMU) =====================
  {
    codigo: '446',
    nombre: 'Civia (1ª generación)',
    categoria: 'cercanias',
    fabricante: 'CAF / MACOSA / MTM / Cenemesa / Conelec / Melco',
    anios: '1989–1993 (remodelada en 2005)',
    coches: 3,
    formacion: ['Motor (M)', 'Remolque (R)', 'Motor (M)'],
    potencia: '2.400 kW',
    velocidad: '100 km/h',
    tension: '3.000 Vcc',
    anchoVia: '1.668 mm',
    notas: 'Puede circular en mando múltiple hasta 3 unidades. Serie en retirada progresiva, sustituida por Civia más recientes.',
    formula: {
      descripcion: 'Se nombra por el coche remolque (R). Si el remolque es el nº N, los dos motores son 2N-1 (impar) y 2N (par).',
      calcular(n) {
        const m1 = 2 * n - 1, m2 = 2 * n;
        return [
          { rol: 'Motor', numero: `446-${String(m1).padStart(3, '0')}` },
          { rol: 'Remolque (UT)', numero: `446-${String(n).padStart(3, '0')}` },
          { rol: 'Motor', numero: `446-${String(m2).padStart(3, '0')}` },
        ];
      }
    }
  },
  {
    codigo: '447',
    nombre: 'Civia (2ª generación)',
    categoria: 'cercanias',
    fabricante: 'CAF, Alstom, Siemens, ABB, Adtranz',
    anios: '1992–2001',
    coches: 3,
    formacion: ['Motor (M)', 'Remolque (R)', 'Motor (M)'],
    potencia: '2.400 kW',
    velocidad: '100 km/h',
    tension: '3.000 Vcc',
    anchoVia: '1.668 mm',
    notas: 'Visualmente casi idéntica a la 446 (en la 447 las letras M/R del rotulado van ambas en amarillo, en la 446 van en rojo y blanco). Se asume la misma lógica de numeración que la 446; confirmar caso a caso si hay dudas.',
    formula: {
      descripcion: 'Misma lógica que la 446: remolque nº N, motores 2N-1 y 2N.',
      calcular(n) {
        const m1 = 2 * n - 1, m2 = 2 * n;
        return [
          { rol: 'Motor', numero: `447-${String(m1).padStart(3, '0')}` },
          { rol: 'Remolque (UT)', numero: `447-${String(n).padStart(3, '0')}` },
          { rol: 'Motor', numero: `447-${String(m2).padStart(3, '0')}` },
        ];
      }
    }
  },
  {
    codigo: '463',
    nombre: 'Civia I',
    categoria: 'cercanias',
    fabricante: 'CAF / Siemens / Alstom',
    anios: '2002–2010',
    coches: 3,
    formacion: ['Motor (M)', 'Remolque (R)', 'Motor (M)'],
    velocidad: '120 km/h (160 km/h con electrificación 25kV)',
    tension: '3.000 Vcc',
    anchoVia: '1.668 mm',
    notas: 'La numeración exacta de cada coche varía según el lote y las reformas sufridas a lo largo de los años (algunas unidades 463 se ampliaron a 464 o 465 añadiendo coches intermedios), por lo que aquí se muestra la composición habitual, sin calcular números de coche concretos.',
  },
  {
    codigo: '464',
    nombre: 'Civia II',
    categoria: 'cercanias',
    fabricante: 'CAF / Siemens / Alstom',
    anios: '2004–2010',
    coches: 4,
    formacion: ['Motor (M)', 'Remolque (R)', 'Remolque (R)', 'Motor (M)'],
    velocidad: '120 km/h (160 km/h con electrificación 25kV)',
    tension: '3.000 Vcc',
    anchoVia: '1.668 mm',
    notas: 'Igual que la 463: la numeración concreta por coche varía por reformas e historial de cada unidad.',
  },
  {
    codigo: '465',
    nombre: 'Civia III/IV/V',
    categoria: 'cercanias',
    fabricante: 'CAF / Siemens / Alstom',
    anios: '2007–2013',
    coches: 5,
    formacion: ['Motor (M)', 'Remolque (R)', 'Remolque (R)', 'Remolque (R)', 'Motor (M)'],
    velocidad: '120 km/h (160 km/h con electrificación 25kV)',
    tension: '3.000 Vcc',
    anchoVia: '1.668 mm',
    capacidad: 'Hasta 997 plazas (277 sentadas) en composición de 5 coches',
    notas: 'Todas las composiciones en Cercanías Madrid son de 5 coches. Igual que la 463/464: numeración concreta por coche variable según historial de cada unidad.',
  },
  {
    codigo: '449',
    nombre: 'Civia (Media Distancia / Cercanías)',
    categoria: 'cercanias',
    fabricante: 'CAF',
    anios: '2010–2011',
    coches: 5,
    formacion: ['Motor (M)', 'Remolque (R)', 'Motor (M)', 'Remolque (R)', 'Remolque (R)'],
    potencia: '2.400 kW',
    velocidad: '160 km/h',
    tension: '3.000 Vcc',
    anchoVia: '1.668 mm',
    capacidad: '261 plazas',
    notas: 'Mantenida por Actren. Composición fija de 5 coches, no se mezclan ramas; la numeración exacta por coche está pendiente de confirmar.',
  },
  {
    codigo: '440/470',
    nombre: 'Serie 440/470',
    categoria: 'cercanias',
    fabricante: 'CAF, Macosa',
    anios: '1974–1985 (440) / posteriores (470)',
    coches: 3,
    formacion: ['Motor con cabina (M)', 'Remolque intermedio (Ri)', 'Remolque con cabina (Rc)'],
    potencia: '1.160 kW',
    velocidad: '140 km/h',
    tension: '3.000 Vcc',
    anchoVia: '1.668 mm',
    notas: 'Material histórico, en retirada; algunas unidades circulan en composición corta de 2 coches (M-Rc).',
  },

  // ===================== MEDIA DISTANCIA / LARGA DISTANCIA =====================
  {
    codigo: '592',
    nombre: 'Serie 592 (diésel, Media Distancia)',
    categoria: 'media_distancia',
    categoriaLabel: 'Media Distancia',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },
  {
    codigo: '598/599',
    nombre: 'Serie 598/599 (diésel, Media Distancia)',
    categoria: 'media_distancia',
    categoriaLabel: 'Media Distancia',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },

  // ===================== AVE / ALTA VELOCIDAD =====================
  {
    codigo: '104',
    nombre: 'Avant (alta velocidad regional)',
    categoria: 'ave_ld',
    categoriaLabel: 'AVE / Larga Distancia',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },
  {
    codigo: '100/102/103',
    nombre: 'AVE (TGV / Talgo 350 / ICE3)',
    categoria: 'ave_ld',
    categoriaLabel: 'AVE / Larga Distancia',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },
  {
    codigo: '112/130',
    nombre: 'AVE / Larga Distancia (Alvia / Talgo 250)',
    categoria: 'ave_ld',
    categoriaLabel: 'AVE / Larga Distancia',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },

  // ===================== LOCOMOTORAS (MERCANCÍAS / MANIOBRAS) =====================
  {
    codigo: '253/254',
    nombre: 'Locomotora Vectron / Eléctrica de mercancías',
    categoria: 'locomotoras',
    categoriaLabel: 'Mercancías / Maniobras',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },
  {
    codigo: '269',
    nombre: 'Locomotora eléctrica (mercancías/maniobras)',
    categoria: 'locomotoras',
    categoriaLabel: 'Mercancías / Maniobras',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },
  {
    codigo: '310/311/313',
    nombre: 'Locomotora diésel de maniobras',
    categoria: 'locomotoras',
    categoriaLabel: 'Mercancías / Maniobras',
    estado: 'pendiente',
    notas: 'Ficha técnica pendiente de completar en una próxima versión.',
  },
];

// Ejemplos rápidos que se muestran como chips bajo el buscador.
const TRENES_EJEMPLOS = ['446', '447', '449', '463', '464', '465'];
