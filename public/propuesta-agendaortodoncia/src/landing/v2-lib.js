// Landing y páginas de sede v2 «Regla y bata» (REDISENO.md §8 y §10): textos aprobados y datos derivados.
// Sin componentes. Todo dato verificable sale de la config o del motor: nombre, cédula, institución, precio,
// WhatsApp, sedes (solo activas y confirmadas), direcciones, horarios y próximas fechas. Aquí solo viven los textos
// fijos del diseño aprobado y las reglas para elegir entre ellos y lo que el doctor haya editado en la app.
import { isPending, fmtMoney, fmtPhone, capitalize, normalizeText } from '../engine/index.js';
import { publicSedes, ownSede, valuationPrice, dayLabel, sedeAddress } from './lib.js';

// ---------------------------------------------------------------------------
// Textos aprobados (REDISENO.md §8). Mientras seed.js traiga los de fábrica de v1, la página usa estos; si el doctor
// edita un texto en la app (Configurar › Landing), gana lo que él escribió.

export const COPY = Object.freeze({
  heroTitle: 'Dientes derechos, *a tiempo.*',
  heroSubtitle: 'Ortodoncia para niños, adolescentes y adultos en Durango.',
  ctaPrimary: 'Agendar valoración',
  aTiempo: {
    figure: '7',
    title: 'años, a más tardar, para la primera revisión.',
    text: 'Si nota algo, puede venir antes.',
    source: 'Fuente: Asociación Americana de Ortodoncia',
  },
  trustLine: 'Le atiende en persona y explica sin tecnicismos.',
  valoracionTitle: 'La valoración',
  valoracionNote: 'No tiene que decidir ese día.',
  firstVisit: ['Platicamos', 'Revisión', 'Plan por escrito'],
  faqTitle: 'Preguntas',
  faqsLanding: [
    { id: 'duracion', q: '¿Cuánto dura?', a: 'Depende del caso. Se lo decimos en la valoración.' },
    { id: 'dolor', q: '¿Duele?', a: 'Puede haber molestia unos días al ajustar. Le explicamos cómo manejarla.' },
    { id: 'tarde', q: '¿Ya es tarde para mí?', a: 'Muchos adultos reciben ortodoncia. Lo revisamos en la valoración.' },
  ],
  valorar: { title: 'Valorar no es tratar.', text: 'Si lo mejor es esperar, se lo decimos y le recordamos cuándo volver.' },
});

// Textos de fábrica de v1 (seed.js, SEED_VERSION 11). Si el valor guardado es exactamente uno de estos, el doctor no
// lo editó: se muestra el texto aprobado de v2. Cuando seed.js traiga los de v2 (SEED_VERSION 12), esto deja de
// aplicar solo (ninguno coincide) y la página muestra lo que diga la config.
const V1_FACTORY = {
  heroTitle: ['Una valoración clara, con el costo por escrito.'],
  heroSubtitle: [
    'Para niñas, niños, adolescentes y adultos. El doctor le explica lo que encuentra, qué opciones hay y cuánto cuestan. Usted decide con calma.',
  ],
  trustLine: ['Le atiende el doctor en persona.'],
  ctaPrimary: ['Agendar mi valoración'],
  valorarTitle: ['Valorar no es tratar'],
  valorarText: ['A veces la mejor respuesta es esperar, y se lo decimos con claridad. Si es así, le recordamos cuándo volver.'],
  firstVisit: [['Platicamos', 'Revisión', 'Explicación', 'Resumen por escrito']],
};

const filled = (v) => typeof v === 'string' && v.trim() !== '';

/** Texto efectivo: el de la config si el doctor lo editó; el aprobado de v2 si sigue el de fábrica de v1 o está vacío. */
function pick(value, v1List, v2) {
  return filled(value) && !v1List.includes(value.trim()) ? value.trim() : v2;
}

/** Textos de la landing ya resueltos (config editada o texto aprobado). */
export function landingCopy(config) {
  const l = config.landing || {};
  const steps = (l.firstVisit || []).map((s) => String(s?.title || '').trim()).filter(Boolean);
  const stepsAreV1 = !steps.length || V1_FACTORY.firstVisit.some((list) => list.join('|') === steps.join('|'));
  const valorar = l.valorarNoEsTratar || {};
  const aTiempo = l.aTiempo && filled(l.aTiempo.title) ? { ...COPY.aTiempo, ...l.aTiempo } : COPY.aTiempo;
  const faqs = Array.isArray(l.faqsLanding) && l.faqsLanding.length ? l.faqsLanding : COPY.faqsLanding;
  return {
    heroTitle: pick(l.heroTitle, V1_FACTORY.heroTitle, COPY.heroTitle),
    heroSubtitle: pick(l.heroSubtitle, V1_FACTORY.heroSubtitle, COPY.heroSubtitle),
    ctaPrimary: pick(l.ctaPrimary, V1_FACTORY.ctaPrimary, COPY.ctaPrimary),
    trustLine: pick(l.trustLine, V1_FACTORY.trustLine, COPY.trustLine),
    steps: stepsAreV1 ? COPY.firstVisit : steps,
    // Si el doctor dejó vacío el título de «Valorar no es tratar», el cierre usa el texto aprobado (el cierre es
    // obligatorio en v2: lleva el último botón de la página).
    valorar: {
      title: pick(valorar.title, V1_FACTORY.valorarTitle, COPY.valorar.title),
      text: pick(valorar.text, V1_FACTORY.valorarText, COPY.valorar.text),
    },
    aTiempo,
    aaoUrl: l.aao?.url || '',
    faqs,
  };
}

/**
 * Titular con un tramo en itálica marcado con asteriscos: 'Dientes derechos, *a tiempo.*' →
 * { lead: 'Dientes derechos,', em: 'a tiempo.' }. Sin asteriscos, todo va en lead.
 */
export function splitTitle(text) {
  const m = /^(.*?)\*([^*]+)\*\s*(.*)$/.exec(String(text || ''));
  if (!m) return { lead: String(text || ''), em: '', tail: '' };
  return { lead: m[1].trim(), em: m[2].trim(), tail: m[3].trim() };
}

// ---------------------------------------------------------------------------
// Orden de secciones (REDISENO.md §8 y §13: migración del orden de v1)

export const V2_SECTIONS = ['hero', 'a_tiempo', 'doctor', 'valoracion', 'sedes', 'faq', 'cierre'];
const V1_FACTORY_ORDER = ['hero', 'para_quien', 'doctor', 'primera_cita', 'valorar', 'precios', 'sedes', 'senales', 'casos', 'faq', 'cierre', 'legal'];
const V1_TO_V2 = { primera_cita: 'valoracion', precios: 'valoracion', valorar: 'cierre' };

/**
 * Secciones activas en orden. Orden de fábrica (v1 o v2) → el de v2. Orden editado en la app: primera_cita y
 * precios → valoracion; valorar → cierre; fuera para_quien, senales y casos; a_tiempo después del hero.
 * Activación: la de la config; valoracion sigue activa mientras precios o primera_cita lo estén.
 */
export function v2Order(config) {
  const l = config.landing || {};
  const enabled = l.sectionsEnabled || {};
  const saved = (l.sectionsOrder || []).filter((id) => id !== 'legal');
  let order;
  if (!saved.length || saved.join('|') === V1_FACTORY_ORDER.filter((id) => id !== 'legal').join('|')) {
    order = [...V2_SECTIONS];
  } else {
    order = [];
    for (const raw of saved) {
      const id = V1_TO_V2[raw] || raw;
      if (V2_SECTIONS.includes(id) && !order.includes(id)) order.push(id);
    }
    if (!order.includes('a_tiempo')) order.splice(order.indexOf('hero') + 1, 0, 'a_tiempo');
  }
  const isOn = (id) => {
    if (enabled[id] != null) return enabled[id] !== false;
    if (id === 'valoracion') return enabled.precios !== false || enabled.primera_cita !== false;
    return true;
  };
  return order.filter(isOn);
}

// ---------------------------------------------------------------------------
// Doctor y sello legal (RLGSMP art. 19). Lo que falta se dice «pendiente»: nunca un número ni una institución de relleno.

export const PENDIENTE = 'pendiente';

/** Partes del sello: nombre completo, institución del título y cédula (y la especialidad solo si está verificada). */
export function legalSeal(config) {
  const d = config.doctor || {};
  const value = (v) => (isPending(v) ? PENDIENTE : String(v).trim());
  const seal = {
    name: d.fullName || d.displayName || '',
    institution: value(d.titleInstitution),
    cedula: value(d.cedulaProfesional),
    specialty: null,
  };
  if (d.especialidadVerificada && !isPending(d.cedulaEspecialidad)) {
    seal.specialty = { institution: value(d.specialtyInstitution), cedula: value(d.cedulaEspecialidad) };
  }
  return seal;
}

/** «Dr. Jesús» / «Rodríguez Ibarra»: el nombre en dos renglones (después del título y el primer nombre). */
export function nameLines(fullName) {
  const words = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 3) return [words.join(' ')];
  const cut = /^(dr|dra)\.?$/i.test(words[0]) ? 2 : 1;
  return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}

/** Número de WhatsApp para mostrar: «618 164 1412». */
export const whatsappDisplay = (config) => fmtPhone(config.doctor?.whatsapp || '');

/** «$400» o '' si no hay precio publicado. */
export const priceText = (config) => {
  const p = valuationPrice(config);
  return p ? fmtMoney(p) : '';
};

// ---------------------------------------------------------------------------
// Sedes

const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Días de consulta de un horario semanal: «Lun a sáb», «Sáb», «Lun, mié y vie»; '' sin horario. */
export function daysLabel(weeklyHours = []) {
  const days = [...new Set((weeklyHours || []).map((h) => Number(h?.dow)).filter((d) => d >= 0 && d <= 6))]
    .map((d) => (d === 0 ? 7 : d)) // la semana empieza en lunes
    .sort((a, b) => a - b);
  if (!days.length) return '';
  const name = (d) => DOW[d % 7];
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  let text;
  if (days.length === 1) text = name(days[0]);
  else if (contiguous && days.length > 2) text = `${name(days[0])} a ${name(days[days.length - 1])}`;
  else text = `${days.slice(0, -1).map(name).join(', ')} y ${name(days[days.length - 1])}`;
  return capitalize(text);
}

/** «Súchil, Dgo.» → «Súchil». */
export const cityShort = (sede) => String(sede?.city || '').replace(/,\s*[^,]+$/, '').trim();

/**
 * Dirección corta para Lugares (§8): `sede.addressShort` si existe; si no, la calle sin la esquina ni el prefijo
 * «C.» ni «No.», más la zona cuando no la dice ya el nombre de la sede. «Juana E. García esq. C. Fray Diego de la
 * Cadena 226B, Barrio de Analco» → «Fray Diego de la Cadena 226B»; «C. 16 de Septiembre No. 2, Zona Centro» →
 * «16 de Septiembre 2, Centro». '' si la dirección está por confirmar.
 */
export function addressShort(sede) {
  if (sede?.addressShort) return sede.addressShort;
  if (!sedeAddress(sede)) return '';
  const [street = '', zone = ''] = String(sede.address).split(',').map((s) => s.trim());
  const clean = street
    .replace(/^.*\besq\.\s*/i, '')
    .replace(/^(c\.|calle)\s+/i, '')
    .replace(/\bno\.\s*/i, '')
    .trim();
  const zoneShort = zone.replace(/^(zona|barrio de|barrio|col\.|colonia)\s+/i, '').trim();
  const implied = zoneShort && normalizeText(sede.name || '').includes(normalizeText(zoneShort));
  return zoneShort && !implied ? `${clean}, ${zoneShort}` : clean;
}

/** Dirección completa para la página de sede, sin el estado: «C. 16 de Septiembre No. 2, Zona Centro, Súchil». */
export function addressLong(sede) {
  if (!sedeAddress(sede)) return '';
  return [sede.address, cityShort(sede)].filter(Boolean).join(', ');
}

/** Última frase de las indicaciones de llegada («… llegue 10 minutos antes.»), con mayúscula inicial. */
export function arrivalLine(sede) {
  const parts = String(sede?.arrivalNotes || '').trim().split(/(?<=\.)\s+/).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  return last.split(/\s+/).length >= 3 ? capitalize(last) : capitalize(String(sede?.arrivalNotes || '').trim());
}

/**
 * Dato de una sede para la ficha del héroe y Lugares: horario semanal → «Lun a sáb»; días de visita → la próxima
 * fecha con cupo («Sáb 12 dic», «Hoy», «Mañana») o «Lista de espera» si no hay.
 * @param {object} sede
 * @param {{ next: object|null }|undefined} info el renglón de nextDatesBySede para esa sede
 */
export function sedeDato(sede, info, now = new Date()) {
  const weekly = daysLabel(sede.weeklyHours);
  if (weekly) return weekly;
  if (info?.next) return dayLabel(info.next.date, now);
  return 'Lista de espera';
}

/** Sedes públicas (activas y confirmadas) en el orden de la config, con su dato y su próxima fecha. */
export function placesFor(config, nextDates = [], now = new Date()) {
  const byId = new Map(nextDates.map((it) => [it.sede.id, it]));
  return publicSedes(config).map((sede) => {
    const info = byId.get(sede.id);
    return { sede, info, dato: sedeDato(sede, info, now), short: addressShort(sede) };
  });
}

const COUNT_WORDS = ['', 'Un', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis'];

/** «Dos lugares, el mismo doctor.» con el número real de sedes publicadas. */
export function placesTitle(n) {
  if (n === 1) return 'Un lugar, el doctor en persona.';
  return `${COUNT_WORDS[n] || n} lugares, el mismo doctor.`;
}

/** Ciudad del consultorio propio («Durango») para el descriptor del logotipo y la página de sede. */
export const homeCity = (config) => cityShort(ownSede(config)) || 'Durango';

// ---------------------------------------------------------------------------
// Fotos (assets/fotos, REDISENO.md §6). Rutas relativas al documento: funcionan bajo cualquier sub-ruta (<base href>).

export const FOTOS = Object.freeze({
  heroe: { src: 'assets/fotos/doctor-hero-marino.jpg', width: 2400, height: 1357 },
  arcos: { src: 'assets/fotos/detalle-arcos.jpg', width: 1400, height: 1750, alt: 'Tres arcos de alambre de ortodoncia, de menor a mayor' },
  retrato: { src: 'assets/fotos/doctor-retrato-vertical.jpg', width: 1400, height: 1750 },
  espejo: { src: 'assets/fotos/detalle-espejo-explorador.jpg', width: 1400, height: 1750, alt: 'Espejo y explorador dentales, uno junto al otro' },
  pinza: { src: 'assets/fotos/detalle-pinza-bracket.jpg', width: 1400, height: 1400, alt: 'Pinza de ortodoncia sosteniendo un bracket' },
});

/** Texto alternativo del doctor: «El Dr. Jesús Rodríguez Ibarra, con bata blanca sobre uniforme azul marino». */
export const doctorAlt = (config, retrato = false) => {
  const name = config.doctor?.fullName || config.doctor?.displayName || 'doctor';
  return `${retrato ? 'Retrato del' : 'El'} ${name.replace(/^el\s+/i, '')}, con bata blanca sobre uniforme azul marino`;
};
