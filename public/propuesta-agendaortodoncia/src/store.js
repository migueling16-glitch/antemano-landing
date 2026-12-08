// Estado global de la app: { config, leads, appointments, events, meta }.
// - Persistencia intercambiable (localStorage por defecto; adaptador Supabase de ejemplo para producción).
// - Sincronización entre pestañas con BroadcastChannel (+ evento 'storage' como respaldo).
// - Si localStorage falla, todo sigue funcionando en memoria.
// - Las acciones son funciones exportadas; los componentes leen con useStore(selector).
import { useReducer, useRef, useEffect } from './vendor.js';
import { buildSeed, buildConfig, upgradeConfig, SEED_VERSION } from './seed.js';
import {
  clone, uid, isSameDay, toDate, toISODate, fmtDateLong, fmtTime,
  buildLead, rescoreLead, buildAppointment, refreshReminders, nextMaxStage, rescheduledAppointment,
  isSlotAvailable, getType, getSede, APPOINTMENT_TO_LEAD_STATUS,
  planVisitMove, withVisitDayMoved, normalizeImportedRecords,
  LEAD_STATUSES, APPOINTMENT_STATUSES, LOSS_REASONS,
} from './engine/index.js';

export const STORAGE_KEY = 'drIbarra.agendado.v1';
export const SCHEMA_VERSION = 1;
const CHANNEL_NAME = 'drIbarra.agendado';
const MAX_EVENTS = 500;

// ---------------------------------------------------------------------------
// Adaptadores de persistencia
// Interfaz: { name, load() → payload|null|Promise, save(payload) → bool|Promise, clear(), publish(payload), subscribe(onRemote) → unsubscribe }
// payload = { schemaVersion, seedVersion, state }

export function createLocalAdapter({ key = STORAGE_KEY, channelName = CHANNEL_NAME } = {}) {
  let channel = null;
  try {
    channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;
  } catch {
    channel = null;
  }
  return {
    name: 'localStorage',
    load() {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    save(payload) {
      try {
        localStorage.setItem(key, JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    },
    clear() {
      try {
        localStorage.removeItem(key);
      } catch {
        /* sin almacenamiento: nada que borrar */
      }
    },
    publish(payload) {
      try {
        channel?.postMessage(payload);
      } catch {
        /* canal no disponible */
      }
    },
    subscribe(onRemote) {
      const onMessage = (event) => onRemote(event.data);
      const onStorage = (event) => {
        if (event.key !== key || !event.newValue) return;
        try {
          onRemote(JSON.parse(event.newValue));
        } catch {
          /* valor corrupto: se ignora */
        }
      };
      channel?.addEventListener('message', onMessage);
      if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
      return () => {
        channel?.removeEventListener('message', onMessage);
        if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
      };
    },
  };
}

export function createMemoryAdapter() {
  let saved = null;
  return {
    name: 'memory',
    load: () => saved,
    save: (payload) => {
      saved = payload;
      return true;
    },
    clear: () => {
      saved = null;
    },
    publish: () => {},
    subscribe: () => () => {},
  };
}

/**
 * Adaptador de producción (ejemplo, no se usa en el prototipo):
 *   import { createClient } from '@supabase/supabase-js';
 *   setPersistence(createSupabaseAdapter(createClient(SUPABASE_URL, SUPABASE_ANON_KEY)));
 * Guarda el documento completo en una fila (útil para un piloto). En producción el modelo se separa en tablas
 * (locations, visit_days, appointment_types, form_questions, routing_rules, leads, appointments, consents, ...)
 * con RLS por rol y sede (síntesis §7.2).
 */
export function createSupabaseAdapter(client, { table = 'app_state', rowId = 'main' } = {}) {
  let realtime = null;
  return {
    name: 'supabase',
    async load() {
      const { data, error } = await client.from(table).select('payload').eq('id', rowId).maybeSingle();
      if (error) throw error;
      return data?.payload ?? null;
    },
    async save(payload) {
      const { error } = await client.from(table).upsert({ id: rowId, payload, updated_at: new Date().toISOString() });
      return !error;
    },
    clear() {
      return client.from(table).delete().eq('id', rowId);
    },
    publish() {
      /* Supabase Realtime avisa a los demás clientes */
    },
    subscribe(onRemote) {
      realtime = client
        .channel(`${table}:${rowId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table, filter: `id=eq.${rowId}` }, (msg) => {
          if (msg.new?.payload) onRemote(msg.new.payload);
        })
        .subscribe();
      return () => client.removeChannel(realtime);
    },
  };
}

// ---------------------------------------------------------------------------
// Núcleo

let adapter = null;
let state = null;
let unsubscribeRemote = null;
const listeners = new Set();
const resetHandlers = new Set();

const nowISO = () => new Date().toISOString();
const isThenable = (value) => value && typeof value.then === 'function';

function toPayload(s) {
  return { schemaVersion: SCHEMA_VERSION, seedVersion: SEED_VERSION, state: s };
}

const isPlainObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Completa con los valores de fábrica las claves que no existen en la config guardada (las listas se respetan). */
function fillDefaults(saved, defaults) {
  if (!isPlainObject(saved) || !isPlainObject(defaults)) return saved ?? defaults;
  const out = { ...saved };
  for (const [key, value] of Object.entries(defaults)) {
    if (!(key in out)) out[key] = clone(value);
    else if (isPlainObject(out[key]) && isPlainObject(value)) out[key] = fillDefaults(out[key], value);
  }
  return out;
}

/**
 * Migra un payload guardado/importado a la versión actual.
 * - schemaVersion mayor que la de esta app → se rechaza (no se sabe leer).
 * - Otro SEED_VERSION: si el doctor no cambió nada se regenera; si cambió (dirty) se conserva su config,
 *   leads y citas, y solo se agregan las claves nuevas de la config de fábrica.
 * @returns {{ state?: object, error?: string }}
 */
export function migrate(payload, now = new Date()) {
  const s = payload?.state || null;
  if (!s?.config) return { error: 'Sin datos.' };
  const schema = Number(payload.schemaVersion ?? SCHEMA_VERSION);
  if (schema > SCHEMA_VERSION) return { error: `El archivo es de una versión más nueva (${schema}) que esta app (${SCHEMA_VERSION}).` };
  let next = { leads: [], appointments: [], events: [], ...s, meta: { rev: 0, ...(s.meta || {}) } };
  if (payload.seedVersion !== SEED_VERSION) {
    if (!next.meta.dirty) return { error: 'Datos de demostración de otra versión.' };
    const defaults = buildConfig(now);
    next = {
      ...next,
      // Claves nuevas de fábrica + listas al día (acciones del menú, variantes de texto, plantillas nuevas) sin pisar ediciones.
      config: upgradeConfig(fillDefaults(next.config, defaults), defaults),
      meta: { ...next.meta, seedVersion: SEED_VERSION, migratedFrom: payload.seedVersion ?? null },
    };
  }
  return { state: next };
}

/** Acepta un payload guardado (migrándolo si hace falta). Si no hubo cambios del usuario y es de otro día, se regenera. */
function hydrate(payload, now = new Date()) {
  const { state: s } = migrate(payload, now);
  if (!s) return null;
  if (!s.meta?.dirty && s.meta?.seededAt && !isSameDay(s.meta.seededAt, now)) return null;
  return s;
}

const revOf = (s) => Number(s?.meta?.rev) || 0;

/**
 * Antes de una acción que escribe: si otra pestaña guardó una versión más nueva, se parte de ella
 * (así la disponibilidad se valida contra las citas más recientes y no se pisa el cambio ajeno).
 */
function pull() {
  let stored = null;
  try {
    stored = adapter?.load();
  } catch {
    stored = null;
  }
  if (!stored || isThenable(stored)) return;
  const { state: s } = migrate(stored);
  if (s && revOf(s) > revOf(state)) state = s;
}

function notify() {
  for (const fn of listeners) fn(state);
}

function persist() {
  const payload = toPayload(state);
  try {
    const result = adapter?.save(payload);
    if (isThenable(result)) result.catch(() => {});
  } catch {
    /* sin persistencia: el estado sigue en memoria */
  }
  return payload;
}

/**
 * Reemplaza el estado.
 * @param {object} next nuevo estado completo
 * @param {{ persist?: boolean, broadcast?: boolean, dirty?: boolean }} opts
 */
function commit(next, { persist: shouldPersist = true, broadcast = true, dirty = true } = {}) {
  const rev = Math.max(revOf(next), revOf(state)) + (shouldPersist ? 1 : 0);
  state = { ...next, meta: { ...next.meta, rev, updatedAt: nowISO(), dirty: dirty || Boolean(next.meta?.dirty) } };
  if (shouldPersist) {
    const payload = persist();
    if (broadcast) adapter?.publish(payload);
  }
  notify();
  return state;
}

function onRemote(payload) {
  const incoming = payload?.state;
  if (!incoming?.config || payload.schemaVersion !== SCHEMA_VERSION || payload.seedVersion !== SEED_VERSION) return;
  const wasReset = incoming.meta?.seededAt !== state?.meta?.seededAt;
  // Solo versiones más nuevas (rev monotónico); un reinicio de demo siempre se acepta.
  if (!wasReset && revOf(incoming) <= revOf(state)) return;
  state = incoming;
  if (wasReset) runResetHandlers();
  notify();
}

function connect(nextAdapter) {
  unsubscribeRemote?.();
  adapter = nextAdapter;
  let loaded = null;
  try {
    loaded = adapter.load();
  } catch {
    loaded = null;
  }
  if (isThenable(loaded)) {
    state = state || buildSeed(new Date());
    loaded
      .then((payload) => {
        const s = hydrate(payload);
        if (s) commit(s, { persist: false, dirty: Boolean(s.meta?.dirty) });
      })
      .catch(() => {});
  } else {
    const s = hydrate(loaded);
    state = s || buildSeed(new Date());
    if (!s) persist();
  }
  try {
    unsubscribeRemote = adapter.subscribe(onRemote);
  } catch {
    unsubscribeRemote = null;
  }
}

/** Cambia el adaptador de persistencia (p. ej., Supabase en producción). */
export function setPersistence(nextAdapter) {
  connect(nextAdapter);
  notify();
}

export function getPersistenceName() {
  return adapter?.name || 'memory';
}

connect(typeof localStorage !== 'undefined' ? createLocalAdapter() : createMemoryAdapter());

// ---------------------------------------------------------------------------
// Lectura

export const getState = () => state;
export const getConfig = () => state.config;

/** Suscripción manual (fuera de componentes). Devuelve la función para desuscribirse. */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Hook: devuelve selector(state) y re-renderiza cuando cambia (comparación por referencia).
 * Ej.: const config = useStore((s) => s.config);
 */
export function useStore(selector = (s) => s) {
  const [, force] = useReducer((n) => n + 1, 0);
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const selected = selector(state);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  useEffect(() => {
    const check = (s) => {
      if (!Object.is(selectorRef.current(s), selectedRef.current)) force();
    };
    const unsubscribe = subscribe(check);
    check(state);
    return unsubscribe;
  }, []);
  return selected;
}

export const useConfig = () => useStore((s) => s.config);

export const selectLead = (s, id) => s.leads.find((l) => l.id === id) || null;
export const selectAppointment = (s, id) => s.appointments.find((a) => a.id === id) || null;
export const selectLeadAppointment = (s, lead) => (lead?.appointmentId ? selectAppointment(s, lead.appointmentId) : null);
export const selectLeadsByScore = (s) =>
  [...s.leads].sort((a, b) => (b.score?.total || 0) - (a.score?.total || 0) || b.createdAt.localeCompare(a.createdAt));
export const selectSede = (config, id) => getSede(config, id);
export const selectType = (config, id) => getType(config, id);

// ---------------------------------------------------------------------------
// Acciones

function withEvent(events, type, data = {}) {
  return [{ id: uid('ev'), at: nowISO(), type, ...data }, ...(events || [])].slice(0, MAX_EVENTS);
}

function stamp(lead, text) {
  return { ...lead, updatedAt: nowISO(), timeline: [...(lead.timeline || []), { at: nowISO(), text }] };
}

function replaceById(list, item) {
  return list.map((x) => (x.id === item.id ? item : x));
}

function rescore(lead, appointments, leads) {
  return rescoreLead(state.config, lead, { now: new Date(), appointments, leads });
}

/** Registra un evento (analítica simple). */
export function logEvent(type, data = {}) {
  pull();
  commit({ ...state, events: withEvent(state.events, type, data) });
}

/**
 * Crea un lead calculando segmento, score, ruta y estado con el motor.
 * @param {object} input { answers, channel:'web'|'whatsapp'|'aliada'|'telefono', source?, ctx?: { completed, priceOnly, deadline },
 *                         contact?, patient?, consents?, notes?, flags?, firstResponseSec? }
 * @returns {object} lead creado
 */
export function createLead(input) {
  pull();
  const lead = buildLead(state.config, input, { now: new Date(), appointments: state.appointments, leads: state.leads });
  commit({
    ...state,
    leads: [lead, ...state.leads],
    events: withEvent(state.events, 'lead_created', { leadId: lead.id, channel: lead.channel }),
  });
  return lead;
}

/**
 * Actualiza un lead. patch = objeto parcial o fn(lead) → parcial.
 * Si cambian `answers` o `ctx` (o rescore: true) se recalculan score y ruta.
 * @returns {object|null} lead actualizado
 */
export function updateLead(id, patch, { rescore: forceRescore = false, note } = {}) {
  pull();
  const current = selectLead(state, id);
  if (!current) return null;
  const partial = typeof patch === 'function' ? patch(current) : patch;
  let lead = { ...current, ...partial, updatedAt: nowISO() };
  if (forceRescore || 'answers' in (partial || {}) || 'ctx' in (partial || {})) lead = rescore(lead, state.appointments, state.leads);
  if (note) lead = stamp(lead, note);
  commit({ ...state, leads: replaceById(state.leads, lead) });
  return lead;
}

/** Agrega una entrada a la línea de tiempo del lead. */
export function addLeadNote(id, text) {
  return updateLead(id, (lead) => stamp(lead, text));
}

/** Marca el primer contacto humano (para el SLA). */
export function markContacted(id) {
  return updateLead(id, (lead) => ({ ...stamp(lead, 'Contactado por el consultorio'), contactedAt: lead.contactedAt || nowISO() }));
}

const LEAD_TO_APPOINTMENT_STATUS = { confirmado: 'confirmada', asistio: 'asistio' };

/**
 * Cambia el estado del lead. 'perdido' exige lossReason (ver LOSS_REASONS).
 * Sincroniza la cita: confirmado → confirmada, asistio → asistio; perdido cancela la cita futura.
 * @returns {{ ok: boolean, error?: string, lead?: object }}
 */
export function setLeadStatus(id, status, { lossReason = null, note = '' } = {}) {
  pull();
  const current = selectLead(state, id);
  if (!current) return { ok: false, error: 'No se encontró al paciente.' };
  if (!LEAD_STATUSES[status]) return { ok: false, error: `Estado desconocido: ${status}` };
  if (status === 'perdido' && !LOSS_REASONS[lossReason]) return { ok: false, error: 'Elija el motivo de pérdida.' };

  let appointments = state.appointments;
  const appt = current.appointmentId ? selectAppointment(state, current.appointmentId) : null;
  let nextAppt = appt;
  if (appt && LEAD_TO_APPOINTMENT_STATUS[status] && appt.status !== LEAD_TO_APPOINTMENT_STATUS[status]) {
    nextAppt = withAppointmentStatus(appt, LEAD_TO_APPOINTMENT_STATUS[status]);
  } else if (appt && status === 'perdido' && toDate(appt.start) > new Date() && appt.status !== 'cancelada') {
    nextAppt = withAppointmentStatus(appt, 'cancelada');
  }
  if (nextAppt !== appt) appointments = replaceById(appointments, nextAppt);

  const label = LEAD_STATUSES[status].label;
  const reason = status === 'perdido' ? ` (${LOSS_REASONS[lossReason].label})` : '';
  let lead = stamp(
    { ...current, status, lossReason: status === 'perdido' ? lossReason : null },
    `Estado: ${label}${reason}${note ? ` — ${note}` : ''}`,
  );
  lead.maxStage = nextMaxStage(lead, nextAppt);
  lead = rescore(lead, appointments, state.leads);
  commit({
    ...state,
    appointments,
    leads: replaceById(state.leads, lead),
    events: withEvent(state.events, 'lead_status', { leadId: id, status, lossReason }),
  });
  return { ok: true, lead };
}

function withAppointmentStatus(appt, status) {
  let next = { ...appt, status };
  if (status === 'confirmada' && !appt.confirmedAt) next.confirmedAt = nowISO();
  if (status === 'confirmada' || status === 'asistio') {
    next.reminders = (appt.reminders || []).map((r) =>
      r.status === 'enviado' && (r.trigger === 'before_72h' || r.trigger === 'before_24h') ? { ...r, status: 'respondido' } : r,
    );
  }
  next.reminders = refreshReminders(state.config, next);
  return next;
}

/**
 * Crea una cita validando disponibilidad (salvo force). Cancela la cita activa anterior del lead,
 * vincula la cita al lead, actualiza su estado y recalcula su score.
 * @param {object} input { leadId?, sedeId, typeId, start (ISO), priority?, status? }
 * @returns {{ ok: boolean, error?: string, appointment?: object, lead?: object }}
 */
export function createAppointment(input, { force = false, expectationsSent = true } = {}) {
  pull();
  const now = new Date();
  const lead = input.leadId ? selectLead(state, input.leadId) : null;
  const priority = input.priority ?? Boolean(lead?.route?.action?.priority || lead?.score?.tier === 'prioridad');
  const typeId = input.typeId || lead?.route?.action?.appointmentTypeId;
  const sede = getSede(state.config, input.sedeId);
  if (!sede) return { ok: false, error: 'Sede no encontrada.' };
  if (sede.toConfirm && !force) return { ok: false, error: 'Esta sede aún no tiene dirección confirmada: solo lista de espera.' };
  let appointments = [...state.appointments];
  const previous = lead?.appointmentId ? appointments.find((a) => a.id === lead.appointmentId) : null;
  const previousActive = previous && !['cancelada', 'asistio', 'no_show'].includes(previous.status) ? previous : null;
  // Al reprogramar, la cita activa del propio lead no ocupa el horario (se cancela al crear la nueva).
  const excludeAppointmentId = input.excludeAppointmentId ?? previousActive?.id;
  if (!force && !isSlotAvailable(state.config, state.appointments, { sedeId: input.sedeId, typeId, start: input.start, priority, now, excludeAppointmentId })) {
    return { ok: false, error: 'Ese horario ya no está disponible. Elija otro, por favor.' };
  }
  const status = input.status || (lead?.route?.action?.type === 'review' ? 'por_aprobar' : undefined);
  const { excludeAppointmentId: _ignored, ...apptInput } = input;
  const appointment = buildAppointment(state.config, { ...apptInput, typeId, priority, status }, { now });

  if (previousActive) appointments = replaceById(appointments, { ...previousActive, status: 'cancelada' });
  appointments.push(appointment);

  let leads = state.leads;
  let updatedLead = null;
  if (lead) {
    const type = getType(state.config, appointment.typeId);
    const sedeChanged = lead.sedeId !== appointment.sedeId;
    updatedLead = stamp(
      {
        ...lead,
        appointmentId: appointment.id,
        status: APPOINTMENT_TO_LEAD_STATUS[appointment.status] || 'agendado',
        flags: { ...lead.flags, expectationsSent: lead.flags?.expectationsSent || expectationsSent, waitlist: false },
        // El perfil (punto 5) compara la sede del lead con la de su cita: se mantienen iguales.
        ...(sedeChanged ? { sedeId: appointment.sedeId, answers: { ...lead.answers, sede: appointment.sedeId } } : {}),
      },
      `${previous ? 'Cita reprogramada' : 'Cita agendada'}: ${type?.name || 'cita'}`,
    );
    if (sedeChanged) updatedLead = stamp(updatedLead, `Sede cambiada a ${sede.name}`);
    updatedLead.maxStage = nextMaxStage(updatedLead, appointment);
    updatedLead = rescore(updatedLead, appointments, leads);
    leads = replaceById(leads, updatedLead);
  }
  commit({
    ...state,
    appointments,
    leads,
    events: withEvent(state.events, 'appointment_created', { appointmentId: appointment.id, leadId: lead?.id || null }),
  });
  return { ok: true, appointment, lead: updatedLead };
}

const APPOINTMENT_TO_LEAD_ON_CHANGE = { ...APPOINTMENT_TO_LEAD_STATUS, no_show: 'nuevo', cancelada: 'nuevo' };

/**
 * Actualiza una cita. Si cambia `start` se valida (salvo force) y se recalculan fin y recordatorios.
 * Si cambia `status` se sincroniza el lead (confirmada → confirmado, no_show → nuevo, ...).
 * @returns {{ ok: boolean, error?: string, appointment?: object }}
 */
export function updateAppointment(id, patch, { force = false, note } = {}) {
  pull();
  const current = selectAppointment(state, id);
  if (!current) return { ok: false, error: 'No se encontró la cita.' };
  const partial = typeof patch === 'function' ? patch(current) : patch;
  if (partial.status && !APPOINTMENT_STATUSES[partial.status]) return { ok: false, error: `Estado desconocido: ${partial.status}` };
  let next = { ...current, ...partial };

  const moved = partial.start && toDate(partial.start).getTime() !== toDate(current.start).getTime();
  const sedeChanged = partial.sedeId && partial.sedeId !== current.sedeId;
  if (moved || sedeChanged || (partial.typeId && partial.typeId !== current.typeId)) {
    if (!force && getSede(state.config, next.sedeId)?.toConfirm) return { ok: false, error: 'Esta sede aún no tiene dirección confirmada.' };
    const args = { sedeId: next.sedeId, typeId: next.typeId, start: next.start, priority: next.priority, now: new Date(), excludeAppointmentId: id };
    if (!force && !isSlotAvailable(state.config, state.appointments, args)) {
      return { ok: false, error: 'Ese horario ya no está disponible.' };
    }
    const type = getType(state.config, next.typeId);
    next.start = toDate(next.start).toISOString();
    next.end = new Date(toDate(next.start).getTime() + (Number(type?.durationMin) || 30) * 60000).toISOString();
    // Al mover: los recordatorios que quedan en el pasado no se enviaron → 'omitido_movida' (ver refreshReminders).
    if (moved || sedeChanged) next = { ...next, movedAt: nowISO(), previousStart: current.start };
  }
  // Una cita movida de fecha u hora vuelve a pedir confirmación (la anterior era para otro horario).
  const resetConfirmation = (moved || sedeChanged) && !partial.status && ['confirmada', 'pendiente'].includes(current.status);
  if (resetConfirmation) next = { ...next, status: 'pendiente', confirmedAt: null };
  const statusChanged = next.status !== current.status;
  if (partial.status && partial.status !== current.status) next = withAppointmentStatus(next, partial.status);
  else next.reminders = refreshReminders(state.config, next);

  let leads = state.leads;
  const lead = next.leadId ? selectLead(state, next.leadId) : null;
  // El estado del lead solo sigue a su cita vigente (no a una cita vieja ya reemplazada).
  const isCurrentAppointment = lead?.appointmentId === id;
  if (lead) {
    let updated = lead;
    if (statusChanged && isCurrentAppointment) {
      const leadStatus = APPOINTMENT_TO_LEAD_ON_CHANGE[next.status];
      const label = APPOINTMENT_STATUSES[next.status].label;
      const movedText = resetConfirmation ? 'Cita movida; vuelve a pendiente de confirmar' : `Cita: ${label}`;
      updated = stamp({ ...lead, status: leadStatus || lead.status }, `${movedText}${note ? ` — ${note}` : ''}`);
    } else if (statusChanged) {
      updated = stamp(lead, `Cita anterior: ${APPOINTMENT_STATUSES[next.status].label}${note ? ` — ${note}` : ''}`);
    } else if (moved || sedeChanged) {
      updated = stamp(lead, `Cita movida${note ? ` — ${note}` : ''}`);
    }
    // El perfil (§5.1, punto 5) compara la sede del lead con la de su cita: se mantienen iguales.
    if (sedeChanged && lead.appointmentId === id) {
      updated = { ...updated, sedeId: next.sedeId, answers: { ...updated.answers, sede: next.sedeId } };
    }
    updated.maxStage = nextMaxStage(updated, next);
    const appointments = replaceById(state.appointments, next);
    leads = replaceById(leads, rescore(updated, appointments, leads));
  }
  commit({
    ...state,
    appointments: replaceById(state.appointments, next),
    leads,
    events: withEvent(state.events, 'appointment_updated', { appointmentId: id, status: next.status }),
  });
  return { ok: true, appointment: next };
}

/** El doctor aprueba una cita "por aprobar" (ruta R9). Queda pendiente de confirmar por el paciente. */
export function approveAppointment(id) {
  return updateAppointment(id, { status: 'pendiente' }, { note: 'aprobada por el doctor' });
}

/** El paciente confirma (botón "Confirmo" del recordatorio o del bot). */
export function confirmAppointment(id, { via = 'whatsapp' } = {}) {
  return updateAppointment(id, { status: 'confirmada' }, { note: `confirmó por ${via}` });
}

/**
 * Marca un recordatorio como enviado (en producción lo hace el cron de recordatorios; el simulador del bot
 * lo marca con simulated: true porque adelanta el reloj).
 * Al confirmar la cita, los de 72 h y 24 h enviados pasan a 'respondido'.
 * @returns {{ ok: boolean, error?: string, appointment?: object }}
 */
export function markReminderSent(appointmentId, templateId, { simulated = false } = {}) {
  pull();
  const current = selectAppointment(state, appointmentId);
  if (!current) return { ok: false, error: 'No se encontró la cita.' };
  const reminders = (current.reminders || []).map((r) =>
    r.templateId === templateId && r.status === 'programado' ? { ...r, status: 'enviado', sentAt: nowISO(), simulated } : r,
  );
  const next = { ...current, reminders };
  commit({ ...state, appointments: replaceById(state.appointments, next) });
  return { ok: true, appointment: next };
}

/**
 * Mueve las citas activas (pendiente, por aprobar, confirmada) de un día de visita a otro día en la misma sede.
 * Conserva la hora si hay lugar; si no, usa el horario libre más cercano de ese día (allowTimeChange) o la deja
 * en conflictos. No envía nada: para avisar a cada paciente use dateChangeMessage(config, { lead, appointment }).
 * Cada cita movida vuelve a "pendiente de confirmar" (si estaba pendiente o confirmada), guarda previousStart y movedAt,
 * y recalcula recordatorios (los que quedaron en el pasado → 'omitido_movida'). Se anota en la línea de tiempo del lead.
 * @param {string} sedeId
 * @param {string|Date} fromDate día viejo ('YYYY-MM-DD')
 * @param {string|Date} toDate día nuevo ('YYYY-MM-DD'); la config ya debe tener ese día (o use moveVisitDay: true)
 * @param {{ allowTimeChange?: boolean, moveVisitDay?: boolean }} opts moveVisitDay: además cambia la fecha del día de visita en la config.
 * @returns {{ ok: boolean, error?: string,
 *   moved: Array<{ appointmentId, leadId, previousStart, start, end, keptTime }>,
 *   conflicts: Array<{ appointmentId, leadId, start, code, reason }> }}
 */
export function moveVisitAppointments(sedeId, fromDate, toDate, { allowTimeChange = true, moveVisitDay = false } = {}) {
  pull();
  const now = new Date();
  if (!getSede(state.config, sedeId)) return { ok: false, error: 'Sede no encontrada.', moved: [], conflicts: [] };
  if (toISODate(fromDate) === toISODate(toDate)) return { ok: false, error: 'La fecha nueva es la misma.', moved: [], conflicts: [] };
  let config = state.config;
  let configChanged = false;
  if (moveVisitDay) {
    const result = withVisitDayMoved(config, sedeId, fromDate, toDate);
    config = result.config;
    configChanged = result.changed;
  }
  const plan = planVisitMove(config, state.appointments, { sedeId, fromDate, toDate, now, allowTimeChange });
  if (!plan.moves.length && !plan.conflicts.length && !configChanged) return { ok: true, moved: [], conflicts: [] };

  let appointments = state.appointments;
  let leads = state.leads;
  const rescoreQueue = new Set();
  const fromText = fmtDateLong(plan.from);
  const toText = fmtDateLong(plan.to);
  for (const m of plan.moves) {
    const current = appointments.find((a) => a.id === m.appointmentId);
    const next = rescheduledAppointment(config, current, m.start, { now });
    appointments = replaceById(appointments, next);
    const lead = next.leadId ? leads.find((l) => l.id === next.leadId) : null;
    if (!lead) continue;
    const hour = m.keptTime ? `a la misma hora (${fmtTime(m.start)})` : `a las ${fmtTime(m.start)} (antes ${fmtTime(m.previousStart)})`;
    let updated = stamp(lead, `Día de visita movido: su cita pasó del ${fromText} al ${toText}, ${hour}. Falta avisarle por WhatsApp.`);
    if (lead.appointmentId === next.id && next.status !== current.status) {
      updated = { ...updated, status: APPOINTMENT_TO_LEAD_STATUS[next.status] || updated.status };
    }
    updated.maxStage = nextMaxStage(updated, next);
    leads = replaceById(leads, updated);
    rescoreQueue.add(updated.id);
  }
  for (const c of plan.conflicts) {
    const lead = c.leadId ? leads.find((l) => l.id === c.leadId) : null;
    if (!lead) continue;
    leads = replaceById(leads, stamp(lead, `No se pudo mover su cita del ${fromText} al ${toText}: ${c.reason} Hay que reagendarla a mano.`));
  }
  leads = leads.map((l) => (rescoreQueue.has(l.id) ? rescoreLead(config, l, { now, appointments, leads }) : l));

  // «Deshacer último cambio» regresa juntos el día de visita y sus citas (si nadie las volvió a tocar).
  if (configChanged || plan.moves.length) {
    rememberForUndo(state.config, {
      visitMove: {
        moves: plan.moves.map((m) => ({
          before: state.appointments.find((a) => a.id === m.appointmentId),
          after: appointments.find((a) => a.id === m.appointmentId),
        })),
      },
    });
  }
  commit({
    ...state,
    config,
    appointments,
    leads,
    events: withEvent(state.events, 'visit_moved', { sedeId, from: plan.from, to: plan.to, moved: plan.moves.length, conflicts: plan.conflicts.length }),
  });
  return { ok: true, moved: plan.moves, conflicts: plan.conflicts };
}

/**
 * Edita la configuración. fn recibe un borrador (copia profunda) y puede mutarlo o devolver uno nuevo.
 * Ej.: updateConfig((c) => { c.landing.heroTitle = 'Nuevo título'; });
 */
export function updateConfig(fn) {
  pull();
  const before = state.config;
  const draft = clone(before);
  const result = fn(draft);
  const config = result && typeof result === 'object' ? result : draft;
  rememberForUndo(before);
  commit({ ...state, config, events: withEvent(state.events, 'config_updated') });
  return config;
}

// Deshacer en la configuración: guarda la config previa a cada ráfaga de cambios
// (escribir un texto letra por letra cuenta como un solo cambio). Vive en memoria de esta pestaña.
// Cada entrada: { config, visitMove?: { moves: [{ before, after }] } } (mover un día de visita con sus citas).
const UNDO_LIMIT = 20;
const UNDO_BURST_MS = 2500;
let undoStack = [];
let lastConfigEditAt = 0;

/** extra (p. ej. visitMove) siempre abre una entrada nueva; lo que se edite justo después se junta con ella. */
function rememberForUndo(previous, extra = null) {
  const t = Date.now();
  if (extra || t - lastConfigEditAt > UNDO_BURST_MS) undoStack = [...undoStack, { config: previous, ...extra }].slice(-UNDO_LIMIT);
  lastConfigEditAt = t;
}

/** La cita sigue como la dejó el cambio de día de visita (nadie la confirmó, movió ni canceló después). */
const untouchedSince = (current, after) =>
  Boolean(current && after) && current.start === after.start && current.status === after.status && current.sedeId === after.sedeId;

/** Regresa al día anterior las citas que movió un cambio de día de visita y lo anota en la ficha de cada paciente. */
function undoVisitMove(visitMove, appointments, leads) {
  const restored = [];
  for (const { before, after } of visitMove?.moves || []) {
    const current = appointments.find((a) => a.id === after?.id);
    if (!before || !untouchedSince(current, after)) continue;
    appointments = replaceById(appointments, before);
    restored.push(before);
  }
  const touched = new Set();
  for (const appt of restored) {
    const lead = appt.leadId ? leads.find((l) => l.id === appt.leadId) : null;
    if (!lead) continue;
    let updated = stamp(lead, `Se deshizo el cambio del día de visita: su cita regresó a su fecha (${fmtDateLong(appt.start)}, ${fmtTime(appt.start)}).`);
    if (lead.appointmentId === appt.id) updated = { ...updated, status: APPOINTMENT_TO_LEAD_STATUS[appt.status] || updated.status };
    leads = replaceById(leads, updated);
    touched.add(updated.id);
  }
  return { appointments, leads, restored: restored.length, touched };
}

/** ¿Hay un cambio de configuración que deshacer en esta pestaña? */
export function canUndoConfig() {
  return undoStack.length > 0;
}

/** Regresa la configuración a como estaba antes del último cambio. */
export function undoConfig() {
  if (!undoStack.length) return false;
  pull();
  const entry = undoStack[undoStack.length - 1];
  undoStack = undoStack.slice(0, -1);
  lastConfigEditAt = 0;
  if (!entry.visitMove) {
    commit({ ...state, config: entry.config, events: withEvent(state.events, 'config_undo') });
    return true;
  }
  const config = entry.config;
  const undone = undoVisitMove(entry.visitMove, state.appointments, state.leads);
  const now = new Date();
  const leads = undone.leads.map((l) =>
    undone.touched.has(l.id) ? rescoreLead(config, l, { now, appointments: undone.appointments, leads: undone.leads }) : l,
  );
  commit({
    ...state,
    config,
    appointments: undone.appointments,
    leads,
    events: withEvent(state.events, 'config_undo', { visitMove: true, restored: undone.restored }),
  });
  return true;
}

/** Recalcula score y ruta de todos los leads con la configuración actual. */
export function rescoreAll() {
  const leads = state.leads.map((l) => rescore(l, state.appointments, state.leads));
  commit({ ...state, leads });
}

/**
 * Los módulos registran aquí lo que guardan aparte del store (borrador del flujo, conversación del bot)
 * para limpiarlo al reiniciar la demo, también cuando el reinicio llega desde otra pestaña.
 * @returns {() => void} función para darse de baja
 */
export function onDemoReset(handler) {
  resetHandlers.add(handler);
  return () => resetHandlers.delete(handler);
}

const LOCAL_KEY_PREFIX = 'drIbarra.';
const KEEP_KEYS = new Set([STORAGE_KEY, 'drIbarra.theme']);

/** Borra lo guardado por los módulos (prefijo drIbarra.) aunque el módulo no se haya cargado en esta pestaña. */
function clearModuleStorage() {
  for (const storage of [globalThis.localStorage, globalThis.sessionStorage]) {
    try {
      if (!storage) continue;
      const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
      keys.filter((k) => k?.startsWith(LOCAL_KEY_PREFIX) && !KEEP_KEYS.has(k)).forEach((k) => storage.removeItem(k));
    } catch {
      /* sin almacenamiento: los módulos limpian su copia en memoria con onDemoReset */
    }
  }
}

function runResetHandlers() {
  clearModuleStorage();
  for (const handler of resetHandlers) {
    try {
      handler();
    } catch {
      /* un módulo que falla al limpiar no detiene el reinicio */
    }
  }
}

/** Regenera los datos de demostración (fechas relativas a hoy) y limpia borradores y conversaciones. */
export function resetDemo() {
  runResetHandlers();
  undoStack = [];
  commit(buildSeed(new Date()), { dirty: false });
  return state;
}

/** Partes de la configuración sin las que las pantallas no pueden funcionar (validación ligera al importar). */
const REQUIRED_CONFIG = [
  ['doctor', (c) => c.doctor && typeof c.doctor === 'object'],
  ['landing', (c) => c.landing && typeof c.landing === 'object'],
  ['legal', (c) => c.legal && typeof c.legal === 'object'],
  ['messaging.templates', (c) => Array.isArray(c.messaging?.templates)],
  ['questions', (c) => Array.isArray(c.questions) && c.questions.every((q) => q && q.key && q.type)],
  ['sedes', (c) => Array.isArray(c.sedes) && c.sedes.every((x) => x && x.id)],
  ['appointmentTypes', (c) => Array.isArray(c.appointmentTypes) && c.appointmentTypes.every((t) => t && t.id)],
  ['services', (c) => Array.isArray(c.services)],
  ['scoring.dimensions', (c) => Array.isArray(c.scoring?.dimensions)],
  ['routing.rules', (c) => Array.isArray(c.routing?.rules)],
];

function missingConfigParts(config) {
  return REQUIRED_CONFIG.filter(([, ok]) => !ok(config)).map(([name]) => name);
}

/** JSON descargable de todo el estado. */
export function exportJSON() {
  return JSON.stringify({ ...toPayload(state), exportedAt: nowISO() }, null, 2);
}

/**
 * Importa un JSON exportado (o un estado "pelón"). Valida la config (partes mínimas) y cada lead y cita
 * (normalizeImportedRecords); si algo no se puede leer, no carga nada y explica qué registro falló.
 * @returns {{ ok: boolean, error?: string, errors?: string[], fixes?: string[] }} fixes: ajustes hechos al importar (para avisar).
 */
export function importJSON(text) {
  let parsed;
  try {
    parsed = typeof text === 'string' ? JSON.parse(text) : text;
  } catch {
    return { ok: false, error: 'El archivo no es un JSON válido.' };
  }
  const raw = parsed?.state || parsed;
  if (!raw?.config || !Array.isArray(raw.leads) || !Array.isArray(raw.appointments)) {
    return { ok: false, error: 'No parece un respaldo de esta app: le falta la configuración, la lista de pacientes o la de citas.' };
  }
  // Un estado "pelón" se trata como de esta versión; uno exportado pasa por migrate (rechaza versiones futuras).
  const payload = parsed?.state
    ? { ...parsed, state: { ...raw, meta: { ...(raw.meta || {}), dirty: true } } }
    : { schemaVersion: SCHEMA_VERSION, seedVersion: SEED_VERSION, state: { ...raw, meta: { ...(raw.meta || {}), dirty: true } } };
  const { state: incoming, error } = migrate(payload);
  if (!incoming) return { ok: false, error: error || 'No se pudo leer el archivo.' };
  const missing = missingConfigParts(incoming.config);
  if (missing.length) return { ok: false, error: `La configuración está incompleta: falta ${missing.join(', ')}.` };
  // Leads y citas: se validan y normalizan uno por uno (fechas, respuestas, línea de tiempo, consentimientos, estados).
  const records = normalizeImportedRecords(incoming, { config: incoming.config, now: new Date() });
  if (!records.ok) return { ok: false, error: records.error, errors: records.errors };
  commit({
    config: incoming.config,
    leads: records.leads,
    appointments: records.appointments,
    events: records.events,
    meta: { ...(incoming.meta || {}), seedVersion: SEED_VERSION, seededAt: incoming.meta?.seededAt || nowISO() },
  });
  return { ok: true, fixes: records.fixes };
}

if (typeof window !== 'undefined') {
  window.__drIbarra = { getState, resetDemo, exportJSON };
}
