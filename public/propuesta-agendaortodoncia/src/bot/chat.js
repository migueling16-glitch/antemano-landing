// Primitivas de mensajes del simulador, con los límites reales de WhatsApp Business Platform:
// máximo 3 botones de respuesta rápida (20 caracteres) y listas de máximo 10 filas.
// Puro: sin DOM ni vendor.
//
// Mensaje: { id, from: 'in'|'out'|'system', at (ISO), text, header?, footer?, buttons?: [{ id, label }],
//            list?: { button, title, sections: [{ title, rows: [{ id, label, description?, reply? }] }] },
//            referral?: { kind, title }, icon?, tone? }
import { uid, toDate, normalizeText } from '../engine/index.js';
import { COPY } from './copy.js';
import { buttonIntent } from './intents.js';

export const MAX_BUTTONS = 3;
export const MAX_BUTTON_CHARS = 20;
export const MAX_LIST_ROWS = 10;
export const MAX_ROW_TITLE_CHARS = 24;
export const MAX_ROW_DESCRIPTION_CHARS = 72;
export const MAX_FOOTER_CHARS = 60;
export const MORE_ID = '__mas';
export const PREV_ID = '__antes';
const PAGE_SIZE = MAX_LIST_ROWS - 1;

/** Copia de trabajo: los manejadores mutan la copia, nunca la conversación original. */
export function draft(conv) {
  return {
    ...conv,
    answers: { ...conv.answers },
    ctx: { ...conv.ctx },
    contact: { ...conv.contact },
    messages: [...conv.messages],
    sim: conv.sim ? { ...conv.sim } : null,
    followUp: conv.followUp ? { ...conv.followUp } : null,
  };
}

/** Hora del mensaje: la indicada (simulación de recordatorios) o "ahora", sin retroceder el reloj del chat. */
function timeFor(c, env, at) {
  if (at) return toDate(at).toISOString();
  const now = toDate(env.now).getTime();
  const clock = c.clock ? toDate(c.clock).getTime() : 0;
  return new Date(Math.max(now, clock)).toISOString();
}

function push(c, env, message) {
  const { at, ...rest } = message;
  const m = { id: uid('m'), ...rest, at: timeFor(c, env, at) };
  c.messages.push(m);
  c.clock = m.at;
  return m;
}

/** Mensaje del consultorio (izquierda). */
export const say = (c, env, text, extra = {}) => (text ? push(c, env, { from: 'in', text, ...extra }) : null);
/** Mensaje del paciente (derecha). */
export const hear = (c, env, text, extra = {}) => push(c, env, { from: 'out', text, ...extra });
/** Aviso centrado del sistema. */
export const note = (c, env, text, extra = {}) => push(c, env, { from: 'system', text, ...extra });

/**
 * Mensaje interactivo: queda como el mensaje activo y define qué se espera del paciente.
 * awaiting: { type, ...datos }. yes/no: valor que toma un "sí"/"no" escrito. expectsText: acepta texto libre.
 */
export function ask(c, env, text, { buttons, list, header, footer, at } = {}, awaiting = null) {
  const m = push(c, env, { from: 'in', text, header, footer, buttons, list, at });
  c.awaiting = awaiting;
  c.activePromptId = m.id;
  c.lastPrompt = { text, header, footer, buttons, list, awaiting };
  return m;
}

/** Vuelve a enviar la pregunta activa (después de responder una duda a media conversación). */
export function reprompt(c, env) {
  if (!c.lastPrompt) return null;
  const { awaiting, ...content } = c.lastPrompt;
  return ask(c, env, content.text, content, awaiting);
}

/** Opciones tocables del mensaje activo (botones o filas de la lista). */
export function promptOptions(prompt) {
  if (!prompt) return [];
  if (prompt.buttons?.length) return prompt.buttons;
  return (prompt.list?.sections || []).flatMap((s) => s.rows);
}

// ---------------------------------------------------------------------------
// Constructores

export const button = (id, label) => ({ id: String(id), label: String(label) });

/** Botones con ids únicos (las plantillas del doctor pueden repetir la misma intención). */
export function uniqueButtons(list) {
  const seen = new Set();
  return list.slice(0, MAX_BUTTONS).map((b, i) => {
    const id = seen.has(b.id) ? `${b.id}_${i}` : b.id;
    seen.add(id);
    return { ...b, id };
  });
}

/**
 * Botones de una plantilla de config.messaging (el doctor escribe solo el texto): el id es la intención
 * que se reconoce en el texto ('confirm', 'reschedule', 'location', ...) o tpl_N si no se reconoce.
 */
export function templateButtons(template) {
  const labels = (template?.buttons || []).map((b) => String(typeof b === 'string' ? b : b?.label || '')).filter(Boolean);
  return uniqueButtons(labels.map((label, i) => button(buttonIntent(label) || `tpl_${i}`, label.slice(0, MAX_BUTTON_CHARS))));
}

/** ¿Caben como botones de respuesta rápida? (máx. 3, 20 caracteres cada uno). */
export function fitsButtons(options) {
  return options.length <= MAX_BUTTONS && options.every((o) => String(o.label).length <= MAX_BUTTON_CHARS);
}

// Palabras que no cambian el sentido al comparar el título de una fila con su descripción.
const FILLER_WORDS = new Set([
  'a', 'al', 'como', 'con', 'de', 'del', 'el', 'en', 'la', 'las', 'le', 'lo', 'los', 'me', 'mi', 'mis', 'muy', 'o', 'para',
  'pero', 'por', 'que', 'se', 'su', 'sus', 'un', 'una', 'y', 'ya', 'hasta', 'ano', 'anos', 'doctor', 'hijo', 'hija',
  'quiero', 'necesita', 'tengo', 'usa', 'especial', 'persona',
]);

function contentWords(text) {
  return normalizeText(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !FILLER_WORDS.has(w));
}

// Misma palabra, mismo género o número («otro» / «otra») o misma raíz («mastica» / «masticar», «recomendó» / «recomendaron»).
const stem = (w) => w.replace(/(os|as|es|o|a|s)$/, '');
const sameWord = (a, b) =>
  a === b || (a.length >= 4 && b.length >= 4 && (stem(a) === stem(b) || a.slice(0, 4) === b.slice(0, 4)));

/**
 * ¿La descripción de una fila solo repite su título? («Mi hijo/a (hasta 11)» / «Mi hijo o hija (hasta 11 años)»).
 * Sí cuando no agrega ninguna palabra con contenido; «Respira por la boca» / «… o ronca» agrega «ronca»: no la repite.
 */
export function repeatsTitle(title, description) {
  const words = contentWords(description);
  if (!words.length) return true;
  const titleWords = contentWords(String(title || '').replace(/…$/, ''));
  return words.every((w) => titleWords.some((t) => sameWord(t, w)));
}

/** Lista interactiva. Una descripción que solo repite el título de su fila se omite (WhatsApp la mostraría debajo). */
export function list(buttonLabel, sections, title) {
  const clean = sections
    .filter((s) => s.rows.length)
    .map((s) => ({
      ...s,
      rows: s.rows.map((r) => (r.description && repeatsTitle(r.label, r.description) ? { ...r, description: '' } : r)),
    }));
  return { button: buttonLabel, title: title || buttonLabel, sections: clean };
}

/** Una sola sección con paginación cuando hay más de 10 filas (9 + "Más opciones…"). */
export function pagedList(buttonLabel, rows, page = 0, title) {
  if (rows.length <= MAX_LIST_ROWS) return list(buttonLabel, [{ title: null, rows }], title);
  const pages = Math.ceil(rows.length / PAGE_SIZE);
  const current = Math.min(Math.max(page, 0), pages - 1);
  const slice = rows.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);
  if (current < pages - 1) slice.push({ id: MORE_ID, label: COPY.moreOptions, description: COPY.moreOptionsHint });
  else slice.push({ id: PREV_ID, label: COPY.previousOptions });
  return list(buttonLabel, [{ title: null, rows: slice }], title);
}

// Sin emojis en los botones ni en las listas: en WhatsApp solo 👍, 📍 y 📅, uno por mensaje como máximo, y los pone el
// texto, no las opciones (DISENO.md §6.2). Si una opción trae `emoji`, se ignora.
const withEmoji = (o, text) => text;
const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * Fila de lista a partir de una opción de pregunta. WhatsApp admite títulos de 24 caracteres y descripciones de 72:
 * si el texto no cabe se usa option.short (o se recorta) y el texto completo pasa a la descripción.
 */
export function optionRow(o) {
  const full = withEmoji(o, o.label);
  if (!o.short && full.length <= MAX_ROW_TITLE_CHARS) return { id: String(o.id), label: full, description: o.hint || '' };
  const title = clip(o.short ? withEmoji(o, o.short) : full, MAX_ROW_TITLE_CHARS);
  return { id: String(o.id), label: title, description: clip(o.hint || o.label, MAX_ROW_DESCRIPTION_CHARS) };
}
