// Utilidades del módulo APP del doctor (sin componentes): enlaces, nombres, mensajes sugeridos,
// condiciones legibles, caminos dentro de la config y descargas.
import { useEffect, useReducer, useRef, useState } from '../vendor.js';
import { updateConfig, getState } from '../store.js';
import * as E from '../engine/index.js';

// ---------------------------------------------------------------------------
// Enlaces y recursos

/** '#/app/leads/lead_1' a partir de ('leads', 'lead_1'). */
export function appHref(...parts) {
  const path = parts
    .filter((p) => p != null && p !== '')
    .map((p) => `/${encodeURIComponent(p)}`)
    .join('');
  return `#/app${path}`;
}

/** Inyecta una hoja de estilos una sola vez (la de ui/dom.js: main.js espera a que llegue antes de mostrar la app). */
export { ensureStylesheet } from '../ui/dom.js';

/** Descarga un texto como archivo. */
export function downloadText(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "Ahora" que se refresca solo (cada 30 s) para tiempos transcurridos y "hoy". */
export function useNow(intervalMs = 30000) {
  const [, tick] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return new Date();
}

// Borradores con guardado pendiente (esperando la pausa al escribir). Antes de cambiar la forma de una lista
// (borrar, mover, agregar) se resuelven todos: así un guardado tardío no cae en el elemento vecino.
const pendingDrafts = new Set();

const isPathPrefix = (prefix, path) => prefix.length <= path.length && prefix.every((k, i) => String(k) === String(path[i]));

/**
 * Guarda ya los borradores pendientes. cancel: camino (p. ej., ['sedes', 0, 'visitDays', 2]); los borradores
 * dentro de ese camino se descartan en vez de guardarse (el elemento se va a borrar).
 */
export function settleDrafts({ cancel } = {}) {
  const prefix = cancel == null ? null : toPath(cancel);
  for (const st of [...pendingDrafts]) {
    if (prefix && st.path && isPathPrefix(prefix, st.path)) st.cancel();
    else st.flush();
  }
}

/** ¿El campo que se desmonta sigue apuntando al mismo dato? (si su elemento se borró, el camino ya es de otro). */
function draftStillValid(st) {
  if (!st.path) return true;
  const config = getState().config;
  if (config === st.seenConfig) return true;
  if (getIn(config, st.path.slice(0, -1)) == null) return false;
  const current = getIn(config, st.path);
  if ((current != null && typeof current === 'object') || (st.value != null && typeof st.value === 'object')) return false;
  return String(current ?? '') === String(st.value ?? '');
}

/**
 * Borrador local de un valor guardado: se ve al instante mientras se escribe y se guarda con una pausa
 * (o al salir del campo / desmontar). canCommit(draft) puede impedir el guardado (p. ej., términos prohibidos).
 * path: camino en la config (opcional). Con él, borrar el elemento descarta su borrador y, al desmontar, solo se
 * guarda si el camino sigue siendo del mismo dato.
 * @returns {{ draft, onChange(next), onBlur(), set(next) }}
 */
export function useDraft(value, commit, { delay = 450, canCommit, path } = {}) {
  const [draft, setDraft] = useState(value);
  const ref = useRef(null);
  if (!ref.current) {
    const st = { editing: false, timer: null, draft: value };
    st.flush = () => {
      clearTimeout(st.timer);
      st.timer = null;
      pendingDrafts.delete(st);
      if (st.draft === st.value) return;
      if (st.canCommit && !st.canCommit(st.draft)) return;
      st.commit(st.draft);
    };
    st.cancel = () => {
      clearTimeout(st.timer);
      st.timer = null;
      pendingDrafts.delete(st);
      st.editing = false;
    };
    ref.current = st;
  }
  const st = ref.current;
  st.value = value;
  st.commit = commit;
  st.canCommit = canCommit;
  st.path = path == null ? null : toPath(path);
  st.seenConfig = getState().config;

  useEffect(() => {
    if (!st.editing && st.timer == null) {
      st.draft = value;
      setDraft(value);
    }
  }, [value]);
  useEffect(
    () => () => {
      if (st.timer == null) return;
      if (draftStillValid(st)) st.flush();
      else st.cancel();
    },
    [],
  );

  const set = (next, { immediate = false } = {}) => {
    st.editing = !immediate;
    st.draft = next;
    setDraft(next);
    clearTimeout(st.timer);
    if (immediate) st.flush();
    else {
      st.timer = setTimeout(st.flush, delay);
      pendingDrafts.add(st);
    }
  };
  return {
    draft,
    set,
    onChange: (next) => set(next),
    onBlur: () => {
      st.editing = false;
      if (st.timer != null) st.flush();
    },
  };
}

// ---------------------------------------------------------------------------
// Keys estables para listas editables (FAQs, días de visita, horarios...). Si cada elemento tiene un id único
// se usa ese; si no (textos sueltos, días de visita), se guarda una key por posición que sigue al elemento
// cuando se mueve o se borra desde la app.

const LIST_KEYS = new Map();
let keySeq = 0;
const newListKey = () => `k${(keySeq += 1).toString(36)}`;
const listPathId = (path) => toPath(path).join('.');

/** Keys estables para dibujar `list` (en el camino `path`). */
export function listKeys(path, list = []) {
  const ids = list.map((item) => (item && typeof item === 'object' && item.id != null && item.id !== '' ? `id:${item.id}` : null));
  if (ids.length && ids.every(Boolean) && new Set(ids).size === ids.length) return ids;
  const id = listPathId(path);
  let keys = LIST_KEYS.get(id) || [];
  if (keys.length !== list.length) {
    keys = keys.slice(0, list.length);
    while (keys.length < list.length) keys.push(newListKey());
    LIST_KEYS.set(id, keys);
  }
  return keys;
}

/** Ajusta las keys guardadas de una lista: fn(keys) → keys nuevas (mismo orden que la lista después del cambio). */
export function shiftListKeys(path, fn) {
  const id = listPathId(path);
  const keys = LIST_KEYS.get(id);
  if (keys) LIST_KEYS.set(id, fn([...keys]).map((k) => k || newListKey()));
}

// ---------------------------------------------------------------------------
// Nombres y textos de registros

export const leadName = (lead) => lead?.patient?.name || lead?.contact?.name || 'Sin nombre';

/** "Mamá: Laura Hernández" cuando quien agenda no es el paciente. */
export function leadContactLine(lead) {
  const c = lead?.contact || {};
  if (!c.name) return '';
  if (lead.patient?.name && lead.patient.name !== c.name) return `${c.relation || 'Contacto'}: ${c.name}`;
  return '';
}

export const sedeName = (config, id) => E.getSede(config, id)?.name || 'Sin sede';
export const typeName = (config, id) => E.getType(config, id)?.name || 'Cita';
export const ageText = (lead) => (lead?.patient?.age != null && lead.patient.age !== '' ? E.pluralize(Number(lead.patient.age), 'año') : '');

export const isActiveAppointment = (appt) => Boolean(appt) && !['cancelada', 'no_show', 'asistio'].includes(appt.status);

/** Minutos desde que llegó el lead. */
export const minutesSince = (value, now) => Math.max(0, (E.toDate(now) - E.toDate(value)) / 60000);

/** Tono del tiempo de espera de un lead sin respuesta (promesa: menos de 15 min). */
export function slaTone(lead, now) {
  const minutes = minutesSince(lead.createdAt, now);
  if (minutes <= 15) return 'success';
  if (minutes <= 60) return 'warning';
  return 'danger';
}

export const DOW_LABELS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
export const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Lunes de la semana de la fecha. */
export function startOfWeek(value) {
  const d = E.startOfDay(value);
  return E.addDays(d, -((d.getDay() + 6) % 7));
}

/** 'mi texto' → 'mi_texto' (para claves de preguntas e ids). */
export function slugify(text, max = 32) {
  return E.normalizeText(text)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max);
}

/** Id corto único dentro de una lista. */
export function uniqueId(base, taken) {
  const used = new Set(taken);
  const root = base || 'item';
  if (!used.has(root)) return root;
  let n = 2;
  while (used.has(`${root}_${n}`)) n += 1;
  return `${root}_${n}`;
}

// ---------------------------------------------------------------------------
// Mensajes de WhatsApp sugeridos

export const ROUTE_MESSAGE = 'ruta';

/** Plantilla que conviene enviar según el momento del lead. */
export function suggestedMessageId(config, lead, appt) {
  const first = (trigger) => E.templatesByTrigger(config, trigger)[0]?.id || null;
  const routeType = lead?.route?.action?.type;
  if (['urgent', 'refer', 'orient'].includes(routeType) && !isActiveAppointment(appt)) return ROUTE_MESSAGE;
  if (appt?.status === 'no_show') return first('no_show') || ROUTE_MESSAGE;
  if (lead?.status === 'plan_presentado') return first('plan_7d') || first('after_visit') || ROUTE_MESSAGE;
  if (appt?.status === 'asistio' || lead?.status === 'asistio') return first('after_visit') || ROUTE_MESSAGE;
  if (appt?.status === 'confirmada') return first('before_3h') || first('on_book') || ROUTE_MESSAGE;
  if (isActiveAppointment(appt)) return first('before_72h') || first('on_book') || ROUTE_MESSAGE;
  return first('abandon_1h') || ROUTE_MESSAGE;
}

export function messageOptions(config, lead) {
  const routeLabel = lead?.route ? `Mensaje de la ruta (${lead.route.ruleId})` : 'Mensaje de la ruta';
  return [
    { value: ROUTE_MESSAGE, label: routeLabel },
    ...(config.messaging?.templates || []).map((t) => ({ value: t.id, label: `${t.name}${t.enabled === false ? ' (apagada)' : ''}` })),
  ];
}

/** Texto listo para enviar por WhatsApp (plantilla renderizada o mensaje de la ruta). */
export function composeMessage(config, { lead, appointment = null, templateId, now = new Date(), appointments = [] }) {
  const vars = E.templateVars(config, { lead, appointment, now, appointments });
  if (templateId === ROUTE_MESSAGE) {
    const greeting = vars.tutor ? `Hola ${vars.tutor}, ` : 'Hola, ';
    return `${greeting}le escribe el consultorio del ${vars.doctor}. ${lead?.route?.message || ''}`.trim();
  }
  const template = (config.messaging?.templates || []).find((t) => t.id === templateId);
  return template ? E.renderTemplate(template.body, vars) : '';
}

// ---------------------------------------------------------------------------
// Condiciones en lenguaje claro (sin respuestas: para listas y editores)

function subjectLabel(config, q) {
  if (q === 'segment') return 'Segmento';
  if (!q || q === '*') return 'Alguna respuesta';
  const question = E.questionByKey(config, q);
  return question ? question.short || question.text : q;
}

function valueText(config, q, value) {
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  if (q === 'segment') return E.SEGMENTS[value]?.short || String(value);
  const option = E.questionByKey(config, q)?.options?.find((o) => String(o.id) === String(value));
  return option ? option.label : String(value);
}

export function tagLabel(config, tag) {
  return config.tagLabels?.[tag] || tag;
}

function leafText(config, leaf) {
  const { q, op, value } = leaf || {};
  const subject = subjectLabel(config, q);
  if (op === 'tag') return `${subject} tiene «${tagLabel(config, value)}»`;
  if (op === 'ntag') return `${subject} sin «${tagLabel(config, value)}»`;
  if (op === 'answered') return `${subject} ${value === false ? 'sin responder' : 'respondida'}`;
  const opLabel = E.CONDITION_OPS[op]?.label || op;
  const shown = op === 'in' || op === 'nin' ? E.asArray(value).map((v) => valueText(config, q, v)).join(', ') || '(nada)' : valueText(config, q, value);
  return `${subject} ${opLabel} ${shown}`;
}

/** "Segmento es igual a Niño/a y Alguna respuesta tiene «urgencia»". */
export function conditionText(cond, config, nested = false) {
  if (!cond) return 'Siempre';
  const isGroup = Array.isArray(cond.all) || Array.isArray(cond.any);
  if (!isGroup) return leafText(config, cond);
  const items = cond.all || cond.any;
  if (!items.length) return cond.all ? 'Siempre' : 'Nunca';
  const text = items.map((c) => conditionText(c, config, true)).join(cond.all ? ' y ' : ' o ');
  return nested && items.length > 1 ? `(${text})` : text;
}

/** Claves de pregunta que usa una condición. */
export const conditionKeys = (cond) => E.leaves(cond).map((l) => l.q);

/** Etiquetas conocidas (de opciones, sedes y tagLabels) para los editores. */
export function tagCatalog(config) {
  const tags = new Set(Object.keys(config.tagLabels || {}));
  for (const q of config.questions || []) for (const o of q.options || []) (o.tags || []).forEach((t) => tags.add(t));
  ['sede', 'sede_propia', 'sede_aliada'].forEach((t) => tags.add(t));
  return [...tags].sort().map((id) => ({ value: id, label: config.tagLabels?.[id] ? `${config.tagLabels[id]} · ${id}` : id }));
}

// ---------------------------------------------------------------------------
// Caminos dentro de la configuración. path: ['landing', 'faqs', 2, 'q'] o 'landing.faqs.2.q'

export function toPath(path) {
  if (Array.isArray(path)) return path;
  return String(path)
    .split('.')
    .map((k) => (/^\d+$/.test(k) ? Number(k) : k));
}

export function getIn(obj, path) {
  return toPath(path).reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

export function setIn(obj, path, value) {
  const keys = toPath(path);
  let target = obj;
  keys.slice(0, -1).forEach((key, i) => {
    if (target[key] == null) target[key] = typeof keys[i + 1] === 'number' ? [] : {};
    target = target[key];
  });
  target[keys[keys.length - 1]] = value;
}

/** Guarda un valor de la config al instante (updateConfig persiste y avisa a las otras pestañas). */
export function saveAt(path, value) {
  updateConfig((c) => {
    setIn(c, path, value);
  });
}

/** Muta la lista en `path` con fn(lista). Antes guarda los borradores pendientes (las posiciones van a cambiar). */
export function editList(path, fn) {
  settleDrafts();
  updateConfig((c) => {
    let list = getIn(c, path);
    if (!Array.isArray(list)) {
      list = [];
      setIn(c, path, list);
    }
    fn(list);
  });
}

export const moveItem = (path, from, to) =>
  editList(path, (list) => {
    if (from < 0 || from >= list.length || to < 0 || to >= list.length) return;
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item);
    shiftListKeys(path, (keys) => {
      const [key] = keys.splice(from, 1);
      keys.splice(to, 0, key);
      return keys;
    });
  });

/** Quita un elemento. Lo que se estaba escribiendo en ese elemento se descarta (no cae en el vecino). */
export function removeItem(path, index) {
  settleDrafts({ cancel: [...toPath(path), index] });
  let removed;
  editList(path, (list) => {
    if (index < 0 || index >= list.length) return;
    [removed] = list.splice(index, 1);
    shiftListKeys(path, (keys) => {
      keys.splice(index, 1);
      return keys;
    });
  });
  return removed;
}

/** Vuelve a poner un elemento quitado (Deshacer). */
export function insertItem(path, index, item) {
  editList(path, (list) => {
    const at = Math.max(0, Math.min(index, list.length));
    list.splice(at, 0, item);
    shiftListKeys(path, (keys) => {
      keys.splice(Math.min(at, keys.length), 0, null);
      return keys;
    });
  });
}

export const pushItem = (path, item) => editList(path, (list) => list.push(item));
