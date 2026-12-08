// Textos v2 del flujo #/agendar (REDISENO.md §9, «Regla y bata»): pregunta de 6 palabras o menos y ayuda de 10 o
// menos. Solo sustituyen los textos de FÁBRICA (los de seed.js): si el doctor editó una pregunta o una opción en la
// app, se respeta lo suyo. El bot sigue con sus textos completos (esta capa es solo de la página).
// Puro (motor + seed, sin DOM ni vendor): lo prueban los tests en Node.
import { buildConfig } from '../seed.js';
import { questionText, questionHelp, isPending, RESERVED_KEYS } from '../engine/index.js';

/** Preguntas de fábrica por clave (se construyen una vez, al primer uso). */
let factoryQuestions = null;
function factory(key) {
  if (!factoryQuestions) factoryQuestions = new Map((buildConfig(new Date()).questions || []).map((q) => [q.key, q]));
  return factoryQuestions.get(key) || null;
}

/**
 * Texto v2 por pregunta. `text` y `help` sustituyen a los de fábrica; sin `text`, se usa el del motor (con sus
 * variantes, p. ej. «¿Qué edad tiene su hijo o hija?»). `help: ''` quita la ayuda.
 */
export const V2_QUESTIONS = {
  para_quien: { text: '¿Para quién es la cita?', help: '' },
  edad: { help: '' },
  sede: { help: '' },
  [RESERVED_KEYS.healthConsent]: { text: '¿Autoriza usar sus datos de salud?', help: 'Solo para preparar la valoración. Si no, puede agendar igual.' },
  ninos_senales: { text: '¿Qué ha notado?', help: 'Marque las que vea. No es un diagnóstico.' },
  dedo_edad: { text: '¿Hasta cuándo usó dedo o chupón?', help: '' },
  ronca_pediatra: { text: '¿Un pediatra revisó su respiración?', help: 'Opcional.' },
  revisado_antes: { text: '¿Ya lo revisó otro dentista?', help: 'Opcional.' },
  teen_motivo: { text: '¿Qué le preocupa más?', help: '' },
  teen_quiere: { text: '¿Su hijo o hija quiere tratarse?', help: 'Funciona mejor cuando colabora.' },
  teen_molesta: { text: '¿Qué le molesta de su sonrisa?', help: 'Opcional. Solo lo lee el doctor.' },
  adulto_motivo: { text: '¿Qué le preocupa más?', help: '' },
  adulto_preferencia: { text: '¿Tiene alguna preferencia?', help: 'El doctor le dirá qué aplica.' },
  adulto_banderas: { text: '¿Encías, dientes perdidos o tratamientos pendientes?', help: '' },
  fecha_importante: { text: '¿Tiene un evento importante cerca?', help: 'Opcional. Para ofrecerle fechas a tiempo.' },
  paciente_necesita: { text: '¿En qué le ayudamos?', help: '' },
  decisor: { text: '¿Quién lo lleva y quién decide?', help: 'Si decide otra persona, la invitamos.' },
  pago: { text: '¿Cómo prefiere pagar?', help: 'Opcional. No le pedimos montos.' },
  fuente: { text: '¿Cómo nos conoció?', help: 'Opcional.' },
  [RESERVED_KEYS.contact]: {
    text: '¿A nombre de quién la apartamos?',
    help: 'Le confirmamos por WhatsApp.',
    textNoBooking: '¿A quién le escribimos?',
    helpNoBooking: 'Le escribimos en horario de atención.',
    textWaitlist: '¿A quién le avisamos?',
    helpWaitlist: 'Le escribimos cuando haya fecha.',
  },
};

/** Pantalla de horario (no es una pregunta del config). */
export const SCHEDULE_TITLE = '¿Qué día le conviene?';

/** «Para quién»: etiqueta corta y pista en mono (§9). «Ya soy paciente» va como enlace bajo las filas. */
export const V2_PARA_QUIEN = {
  hijo: { label: 'Mi hijo o hija', hint: 'Hasta 11 años' },
  adolescente: { label: 'Mi hijo o hija adolescente', hint: '12 a 17 años' },
  yo: { label: 'Para mí', hint: '18 años o más' },
  familiar: { label: 'Otro familiar', hint: '' },
  paciente: { label: 'Ya soy paciente', hint: '' },
};
/** Opción de «Para quién» que se dibuja como enlace y no como fila. */
export const PATIENT_OPTION = 'paciente';

const sameText = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();

/** ¿La pregunta conserva el texto (o la ayuda) de fábrica? */
function untouched(q, field) {
  const f = factory(q?.key);
  return Boolean(f) && sameText(q?.[field], f[field]);
}

/**
 * { title, text } de la pregunta para la página: v2 si el texto de fábrica no se editó; si no, el del doctor.
 * intent: 'book' | 'waitlist' | 'contact' (la pregunta de contacto cambia cuando no se aparta cita).
 */
export function questionCopyV2(q, answers = {}, config = null, intent = 'book') {
  const v2 = V2_QUESTIONS[q?.key] || {};
  let title = v2.text && untouched(q, 'text') ? v2.text : questionText(q, answers, config);
  let text = 'help' in v2 && untouched(q, 'help') ? v2.help : questionHelp(q, answers, config);
  if (q?.type === 'contact' && intent && intent !== 'book') {
    const waitlist = intent === 'waitlist';
    const tKey = waitlist ? 'textWaitlist' : 'textNoBooking';
    const hKey = waitlist ? 'helpWaitlist' : 'helpNoBooking';
    title = v2[tKey] && untouched(q, tKey) ? v2[tKey] : q[tKey] || title;
    text = v2[hKey] && untouched(q, hKey) ? v2[hKey] : q[hKey] ?? text;
  }
  return { title, text: text || '' };
}

/**
 * Opciones como se ven en la página: etiqueta corta (`short`, la misma de las filas del bot) y su pista. Para
 * «Para quién», las etiquetas y pistas de §9. Si el doctor editó la etiqueta, se usa la suya completa.
 */
export function optionsV2(q) {
  const f = factory(q?.key);
  return (q?.options || []).map((o) => {
    const fo = f?.options?.find((x) => x.id === o.id);
    const isFactory = Boolean(fo) && sameText(o.label, fo.label);
    if (q.key === 'para_quien' && isFactory && V2_PARA_QUIEN[o.id]) return { ...o, ...V2_PARA_QUIEN[o.id] };
    const label = isFactory && o.short ? o.short : o.label;
    return { ...o, label };
  });
}

// ---------------------------------------------------------------------------
// Resultados que no agendan (salidas honestas), en corto. El mensaje largo de la ruta (config) va debajo.

export const RESULT_TITLES = {
  urgent: 'Conviene atenderlo pronto.',
  refer: 'Esto lo atiende un dentista general.',
  orient: 'Le orientamos antes de que viaje.',
  noSede: 'Elija un lugar.',
};

/** «Sin fecha en CDent Súchil por ahora.» (lista de espera, modificador M1). */
export const waitlistTitle = (sede) => `Sin fecha en ${sede?.name || 'esta sede'} por ahora.`;

// ---------------------------------------------------------------------------
// Línea legal del pie (§8 «Mínimos legales»): nombre, institución y cédula. Lo que falta dice «pendiente»; nunca
// un número o una institución inventados.

export const LEGAL_PENDING = 'pendiente';

/** ['Dr. Jesús Rodríguez Ibarra', 'Título: pendiente', 'Céd. prof. pendiente'] */
export function legalParts(config) {
  const d = config?.doctor || {};
  const institution = isPending(d.titleInstitution) ? LEGAL_PENDING : String(d.titleInstitution).trim();
  const cedula = isPending(d.cedulaProfesional) ? LEGAL_PENDING : String(d.cedulaProfesional).trim();
  return [d.fullName || d.displayName || 'Dr. Jesús Rodríguez Ibarra', `Título: ${institution}`, `Céd. prof. ${cedula}`];
}

// ---------------------------------------------------------------------------
// Utilidades de texto

/** Palabras con letra o número (la misma cuenta de REDISENO.md §8). */
export function countWords(text) {
  return String(text || '')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const DOW = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/** Días de consulta de una sede propia en corto: «Lun a sáb», «Lun, mié y vie». '' si no tiene horario semanal. */
export function weekdaysText(sede) {
  const days = [...new Set((sede?.weeklyHours || []).map((h) => Number(h.dow)))].filter((n) => n >= 0 && n <= 6).sort((a, b) => a - b);
  if (!days.length) return '';
  const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  const low = (i) => DOW[i].toLowerCase();
  if (days.length >= 3 && contiguous) return `${DOW[days[0]]} a ${low(days[days.length - 1])}`;
  if (days.length === 1) return DOW[days[0]];
  return `${days.slice(0, -1).map((d, i) => (i === 0 ? DOW[d] : low(d))).join(', ')} y ${low(days[days.length - 1])}`;
}

/** 'HH:MM' de una fecha (24 h, como en la maqueta). */
export function hhmm(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
