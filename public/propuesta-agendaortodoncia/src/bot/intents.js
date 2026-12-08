// Interpretación de texto libre (síntesis §4.3: "la IA solo clasifica la intención y responde FAQ con los
// textos que aprobó el doctor"). Aquí es un clasificador simple por palabras clave; en producción se puede
// cambiar por un LLM acotado sin tocar el resto del bot. Puro: sin DOM ni vendor.
import { normalizeText } from '../engine/index.js';

/** Minúsculas, sin acentos, sin signos ni emojis, espacios simples. */
export function clean(text) {
  return normalizeText(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PATTERNS = {
  // BAJA / STOP: dejar de recibir mensajes opcionales. MIS DATOS: derechos ARCO.
  optout: /^(baja|stop|cancelar suscripcion|ya no me manden|no me manden mas|no quiero recibir)\b/,
  datos: /\b(mis datos|derechos arco|arco|borrar mis datos)\b/,
  human: /\b(persona|humano|humana|asesor|asesora|alguien|operador|operadora|recepcion|secretaria|hablar con)\b/,
  menu: /^(menu|inicio|opciones|volver|regresar)\b/,
  location: /\b(ubicacion|direccion|donde estan|donde queda|donde se ubican|mapa|como llego|llegar|domicilio)\b/,
  prices: /\b(precio|precios|costo|costos|cuesta|cuestan|cobran|pago|pagos|pagar|mensualidad|mensualidades|tarifa)\b/,
  book: /\b(agendar|agenda|cita|valoracion|apartar|reservar)\b/,
  greeting: /^(hola|buenas|buen dia|buenos dias|buenas tardes|buenas noches|que tal)\b/,
  thanks: /\b(gracias)\b/,
};

const YES = /^(si|sip|claro|ok|okay|okey|va|vale|de acuerdo|correcto|confirmo|confirmado|ahi estare|alli estare|perfecto|listo|sale|por supuesto|acepto|autorizo)\b/;
const NO = /^(no|nop|nel|todavia no|aun no|prefiero no|ahorita no)\b/;
const DONE = /^(es todo|eso es todo|nada mas|ya|ya es todo|ninguno|ninguna|solo eso)\b/;

export const isYes = (t) => YES.test(t);
export const isNo = (t) => NO.test(t);
export const isDone = (t) => DONE.test(t);

/** Intención global del mensaje (ya limpio). Orden = prioridad. */
export function detectIntent(t) {
  for (const id of ['optout', 'datos', 'human', 'menu', 'location', 'prices', 'book', 'greeting', 'thanks']) {
    if (PATTERNS[id].test(t)) return id;
  }
  return null;
}

/** ¿Es un comando corto ("persona", "menú", "baja", "mis datos") y no la respuesta a una pregunta abierta? */
export function isCommand(t, intent) {
  return ['human', 'menu', 'optout', 'datos'].includes(intent) && t.split(' ').length <= 4;
}

// ---------------------------------------------------------------------------
// Coincidencia con las opciones del mensaje activo

/**
 * Busca la opción que el paciente escribió en vez de tocarla.
 * strict: solo coincidencia exacta del texto (cuando se espera texto libre, p. ej., la edad).
 * @param {Array<{id, label}>} options
 */
export function matchOption(t, options = [], { strict = false } = {}) {
  if (!t) return null;
  const labeled = options.map((o) => ({ option: o, label: clean(o.label) }));
  const exact = labeled.find((o) => o.label === t);
  if (exact || strict) return exact?.option || null;
  if (/^\d{1,2}$/.test(t)) return options[Number(t) - 1] || null;
  if (t.length >= 4) {
    const partial = labeled.filter((o) => o.label.includes(t));
    if (partial.length === 1) return partial[0].option;
  }
  const inside = labeled.filter((o) => o.label.length >= 4 && t.includes(o.label));
  return inside.length === 1 ? inside[0].option : null;
}

// ---------------------------------------------------------------------------
// Preguntas frecuentes aprobadas (config.landing.faqs)

const FAQ_STOPWORDS = new Set([
  'para', 'como', 'cuanto', 'cuanta', 'tiene', 'tengo', 'puedo', 'pueden', 'puede', 'esta', 'este', 'esto', 'pasa',
  'ortodoncia', 'ortodoncista', 'tratamiento', 'doctor', 'hijo', 'hija', 'cita', 'pagar', 'mensualidades', 'decir',
  'quiero', 'saber', 'hola', 'buenas', 'favor',
]);
const stem = (word) => word.slice(0, 5);
const keywords = (text) => [...new Set(clean(text).split(' ').filter((w) => w.length >= 4 && !FAQ_STOPWORDS.has(w)).map(stem))];

/** La FAQ con más palabras clave en común (al menos una) o null. */
export function matchFaq(t, faqs = []) {
  const words = new Set(keywords(t));
  if (!words.size) return null;
  let best = null;
  for (const faq of faqs) {
    const hits = keywords(faq.q).filter((k) => words.has(k)).length;
    if (hits > 0 && (!best || hits > best.hits)) best = { faq, hits };
  }
  return best?.faq || null;
}

// ---------------------------------------------------------------------------
// Botones de plantillas (editables por el doctor): se interpretan por su texto.

const BUTTON_INTENTS = [
  ['confirm', /confirm/],
  ['reschedule', /reprogram|reagend|cambiar/],
  ['location', /ubicacion|mapa|llegar|direccion/],
  ['onway', /camino/],
  ['decline', /no me interesa/],
  ['human', /duda|persona|hablar/],
  ['book', /agendar/],
  ['prices', /precio/],
  ['sedes', /fecha|sede/],
];

/** 'confirm' | 'reschedule' | 'location' | 'onway' | 'decline' | 'human' | 'book' | 'prices' | 'sedes' | null */
export function buttonIntent(label) {
  const t = clean(label);
  return BUTTON_INTENTS.find(([, re]) => re.test(t))?.[0] || null;
}
