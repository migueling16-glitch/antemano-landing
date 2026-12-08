// Fábricas de registros (lead, cita) compartidas por el store y el seed, para que ambos
// produzcan exactamente la misma forma de datos y el mismo score/ruta.
import { evaluateLead } from './evaluate.js';
import { getSede, getType, defaultTypeId } from './availability.js';
import { remindersWithStatus } from './templates.js';
import { toLeadRoute, initialLeadStatus, hasModifier } from './routing.js';
import { questionByKey, answerLabel } from './flow.js';
import { toDate, addMinutes } from './dates.js';
import { uid } from './util.js';
import { normalizePhoneMX } from './format.js';
import { CHANNELS, RESERVED_KEYS, STATUS_RANK, TIERS, LEAD_STATUSES, APPOINTMENT_STATUSES, appointmentRank } from './constants.js';

/** Estado del lead que corresponde a cada estado de cita. */
export const APPOINTMENT_TO_LEAD_STATUS = {
  pendiente: 'agendado',
  por_aprobar: 'por_aprobar',
  confirmada: 'confirmado',
  asistio: 'asistio',
};

const iso = (value) => toDate(value).toISOString();

/**
 * Faltas sin aviso del lead (por id o por el mismo WhatsApp). El WhatsApp se compara normalizado a 10 dígitos
 * (sin +52/+521, espacios ni guiones): "+52 618 555 0101" y "618-555-0101" son la misma persona.
 */
export function noShowCount(lead, appointments = [], leads = []) {
  const phone = normalizePhoneMX(lead?.contact?.whatsapp);
  const matches = (l) => l.id === lead?.id || (phone.length >= 7 && normalizePhoneMX(l.contact?.whatsapp) === phone);
  const sameContact = new Set((leads || []).filter(matches).map((l) => l.id));
  if (lead?.id) sameContact.add(lead.id);
  return (appointments || []).filter((a) => sameContact.has(a.leadId) && a.status === 'no_show').length;
}

/**
 * Contexto de scoring derivado del estado actual del lead y su cita.
 * "Eligió horario" solo cuenta si su cita sigue activa (no cancelada); un horario elegido y luego cancelado,
 * o nunca apartado, no suma.
 */
export function leadContext(lead, appointments = []) {
  const appt = lead.appointmentId ? (appointments || []).find((a) => a.id === lead.appointmentId) : null;
  const active = Boolean(appt && appt.status !== 'cancelada');
  return {
    ...(lead.ctx || {}),
    slotChosen: active,
    confirmed: Boolean(active && ['confirmada', 'asistio'].includes(appt.status)),
  };
}

function sourceFromAnswers(config, answers) {
  const q = questionByKey(config, RESERVED_KEYS.source);
  return q && answers[RESERVED_KEYS.source] ? answerLabel(q, answers[RESERVED_KEYS.source]) : '';
}

/**
 * Crea un lead completo (con score, ruta, estado, consentimientos y línea de tiempo).
 * @param {object} input { answers, channel, source?, sedeId?, patient?, contact?, consents?, ctx?, status?, notes?,
 *                         flags?, createdAt?, contactedAt?, firstResponseSec?, id? }
 * @param {object} env { now, appointments, leads }
 */
export function buildLead(config, input = {}, { now = new Date(), appointments = [], leads = [] } = {}) {
  const answers = { ...(input.answers || {}) };
  const contactAnswer = answers[RESERVED_KEYS.contact] || {};
  const channel = input.channel || 'web';
  const createdAt = iso(input.createdAt || now);
  const contact = {
    name: input.contact?.name || contactAnswer.name || '',
    whatsapp: input.contact?.whatsapp || contactAnswer.whatsapp || '',
    relation: input.contact?.relation || contactAnswer.relation || '',
  };
  const ctx = { completed: false, priceOnly: false, deadline: false, ...(input.ctx || {}) };
  const id = input.id || uid('lead');
  const evaluation = evaluateLead(config, answers, {
    ...ctx,
    now,
    appointments,
    noShows: noShowCount({ id, contact }, appointments, leads),
  });
  const segment = evaluation.segment;
  const ageAnswer = answers[RESERVED_KEYS.age];
  const patient = {
    name: input.patient?.name || contactAnswer.patientName || (segment === 'adulto' && answers[RESERVED_KEYS.who] === 'yo' ? contact.name : ''),
    age: ageAnswer != null && ageAnswer !== '' ? Number(ageAnswer) : input.patient?.age ?? null,
  };
  const sedeId = getSede(config, answers[RESERVED_KEYS.sede])?.id || input.sedeId || null;
  const route = toLeadRoute(evaluation.route);
  const status = input.status || initialLeadStatus(evaluation.route, { booked: false });
  const channelLabel = CHANNELS[channel]?.label || channel;

  return {
    id,
    createdAt,
    updatedAt: createdAt,
    channel,
    source: input.source || sourceFromAnswers(config, answers) || channelLabel,
    sedeId,
    segment,
    patient,
    contact,
    answers,
    // Modelo de consentimiento (LFPDPPP): cada finalidad por separado, nada se da por aceptado.
    // privacy solo es true si la persona aceptó el aviso (casilla en la web, botón "Acepto el aviso" en el bot).
    // method/ip/phoneVerifiedAt documentan cómo se obtuvo; la forma definitiva (OTP, firma) está pendiente de criterio legal.
    consents: {
      privacy: Boolean(input.consents?.privacy ?? contactAnswer.privacy ?? false),
      health: answers[RESERVED_KEYS.healthConsent] === true,
      marketing: Boolean(input.consents?.marketing ?? contactAnswer.marketing ?? false),
      transfers: Boolean(input.consents?.transfers ?? contactAnswer.transfers ?? false),
      method: input.consents?.method || (channel === 'whatsapp' ? 'boton_whatsapp' : channel === 'web' ? 'casilla_web' : 'registro_consultorio'),
      noticeVersion: config.legal?.version || 'v1',
      at: createdAt,
      ip: input.consents?.ip ?? null,
      phoneVerifiedAt: input.consents?.phoneVerifiedAt ?? (channel === 'whatsapp' ? createdAt : null),
      optOutAt: input.consents?.optOutAt ?? null,
      pendingLegal: 'OTP/firma',
      version: config.legal?.version || 'v1',
      channel,
    },
    ctx,
    score: evaluation.score,
    route,
    status,
    maxStage: STATUS_RANK[status] ?? 0,
    lossReason: input.lossReason || null,
    notes: input.notes || '',
    appointmentId: null,
    flags: {
      expectationsSent: false,
      decisorConfirmed: false,
      waitlist: hasModifier(route, 'M1'),
      ...(input.flags || {}),
    },
    contactedAt: input.contactedAt ? iso(input.contactedAt) : null,
    firstResponseSec: input.firstResponseSec ?? null,
    timeline: [
      { at: createdAt, text: `Nueva solicitud desde ${channelLabel}` },
      { at: createdAt, text: `Ruta ${route.ruleId} · ${route.ruleName} — puntaje ${evaluation.score.total} (${TIERS[evaluation.score.tier]?.label || evaluation.score.tier})` },
    ],
  };
}

/** Recalcula score y ruta del lead con la config y citas actuales (no cambia su estado). */
export function rescoreLead(config, lead, { now = new Date(), appointments = [], leads = [] } = {}) {
  const ctx = leadContext(lead, appointments);
  const evaluation = evaluateLead(config, lead.answers || {}, {
    ...ctx,
    now,
    appointments,
    noShows: noShowCount(lead, appointments, leads),
  });
  const route = toLeadRoute(evaluation.route);
  return {
    ...lead,
    segment: evaluation.segment,
    score: evaluation.score,
    route,
    flags: { ...lead.flags, waitlist: hasModifier(route, 'M1') && !lead.appointmentId },
  };
}

/**
 * Crea una cita (sin validar disponibilidad; eso lo hace quien llama con isSlotAvailable).
 * @param {object} input { leadId, sedeId, typeId, start, priority?, status?, createdAt?, notes?, id? }
 */
export function buildAppointment(config, input, { now = new Date() } = {}) {
  const type = getType(config, input.typeId) || getType(config, defaultTypeId(config));
  const start = toDate(input.start);
  const status = input.status || (type?.requiresDoctorApproval ? 'por_aprobar' : 'pendiente');
  const appointment = {
    id: input.id || uid('cita'),
    leadId: input.leadId || null,
    sedeId: input.sedeId,
    typeId: type?.id || input.typeId,
    start: start.toISOString(),
    end: addMinutes(start, Number(type?.durationMin) || 30).toISOString(),
    status,
    priority: Boolean(input.priority),
    createdAt: iso(input.createdAt || now),
    confirmedAt: ['confirmada', 'asistio'].includes(status) ? iso(input.confirmedAt || now) : null,
    notes: input.notes || '',
    reminders: [],
  };
  appointment.reminders = remindersWithStatus(appointment, config, now);
  return appointment;
}

// Avance de un recordatorio. Los omitidos (omitido_*) valen 0: nunca se enviaron.
const REMINDER_RANK = { programado: 0, enviado: 1, respondido: 2 };

/**
 * Recalcula los recordatorios de una cita (p. ej., tras reprogramar o confirmar).
 * Conserva el avance ya registrado (enviado/respondido) de cada recordatorio mientras su hora no cambie;
 * si la cita se movió, la cadena empieza de nuevo y los que quedaron en el pasado sin enviarse quedan
 * 'omitido_movida' (requiere appointment.movedAt; ver rescheduledAppointment).
 * @param {{ includeSkipped?: boolean }} opts includeSkipped: también el de 24 h omitido porque ya confirmó ('omitido_confirmo').
 */
export function refreshReminders(config, appointment, now = new Date(), { includeSkipped = false } = {}) {
  const previous = new Map((appointment.reminders || []).map((r) => [r.templateId, r]));
  return remindersWithStatus(appointment, config, now, { includeSkipped }).map((r) => {
    const before = previous.get(r.templateId);
    const keep = before && before.at === r.at && (REMINDER_RANK[before.status] ?? 0) > (REMINDER_RANK[r.status] ?? 0);
    if (!keep) return r;
    return { ...r, status: before.status, ...(before.sentAt ? { sentAt: before.sentAt } : {}), ...(before.simulated ? { simulated: true } : {}) };
  });
}

/**
 * Cita movida a otra fecha u hora (puro: no valida disponibilidad, eso lo hace quien llama).
 * - movedAt = ahora y previousStart = inicio anterior (para el aviso al paciente y los recordatorios).
 * - Una cita pendiente o confirmada vuelve a "pendiente de confirmar" (la confirmación era para otro horario).
 * - Recalcula recordatorios: los que quedaron en el pasado sin enviarse → 'omitido_movida'.
 * @param {{ now?: Date, sedeId?: string, resetConfirmation?: boolean }} opts
 */
export function rescheduledAppointment(config, appointment, start, { now = new Date(), sedeId, resetConfirmation = true } = {}) {
  const type = getType(config, appointment.typeId);
  const s = toDate(start);
  let next = {
    ...appointment,
    sedeId: sedeId || appointment.sedeId,
    start: s.toISOString(),
    end: addMinutes(s, Number(type?.durationMin) || 30).toISOString(),
    movedAt: toDate(now).toISOString(),
    previousStart: appointment.start,
  };
  if (resetConfirmation && ['confirmada', 'pendiente'].includes(appointment.status)) next = { ...next, status: 'pendiente', confirmedAt: null };
  next.reminders = refreshReminders(config, next, now);
  return next;
}

// ---------------------------------------------------------------------------
// Importación: valida y normaliza leads y citas de un JSON antes de cargarlo (para no romper las pantallas).

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const validISO = (v) => {
  if (v == null || v === '') return null;
  const d = toDate(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const str = (v) => (v == null ? '' : String(v));

function leadLabel(lead, i) {
  const name = isObj(lead) ? lead.patient?.name || lead.contact?.name : '';
  return `Paciente ${i + 1}${name ? ` (${String(name).slice(0, 40)})` : ''}`;
}

/**
 * Valida y normaliza leads, citas y eventos importados.
 * Normaliza lo que se puede completar sin inventar datos (listas y objetos vacíos, fechas a ISO, score y ruta
 * recalculados con la config) y rechaza lo que no (sin id, ids repetidos, fechas inválidas, estados desconocidos).
 * @param {{ leads, appointments, events }} data
 * @param {{ config?: object, now?: Date }} env config para recalcular score/ruta si faltan.
 * @returns {{ ok: true, leads, appointments, events, fixes: string[] } | { ok: false, error: string, errors: string[] }}
 */
export function normalizeImportedRecords(data = {}, { config = null, now = new Date() } = {}) {
  const errors = [];
  const fixes = [];
  // `errors` se muestra tal cual en la app del doctor: mensajes legibles, no claves internas.
  const missing = (error) => ({ ok: false, error, errors: [error] });
  if (!Array.isArray(data?.leads)) return missing('Falta la lista de pacientes en el archivo.');
  if (!Array.isArray(data?.appointments)) return missing('Falta la lista de citas en el archivo.');

  // Citas
  const apptIds = new Set();
  const appointments = [];
  data.appointments.forEach((raw, i) => {
    const label = `Cita ${i + 1}`;
    if (!isObj(raw)) return errors.push(`${label}: no es un registro válido`);
    const id = str(raw.id).trim();
    if (!id) return errors.push(`${label}: no tiene id`);
    if (apptIds.has(id)) return errors.push(`${label}: id repetido (${id})`);
    apptIds.add(id);
    const start = validISO(raw.start);
    if (!start) return errors.push(`${label}: fecha u hora inválida`);
    if (!str(raw.sedeId)) return errors.push(`${label}: no tiene sede`);
    const status = raw.status == null || raw.status === '' ? 'pendiente' : String(raw.status);
    if (!APPOINTMENT_STATUSES[status]) return errors.push(`${label}: estado desconocido «${status}»`);
    const type = config ? getType(config, raw.typeId) : null;
    let end = validISO(raw.end);
    if (!end || end <= start) end = addMinutes(start, Number(type?.durationMin) || 30).toISOString();
    appointments.push({
      ...raw,
      id,
      leadId: raw.leadId == null || raw.leadId === '' ? null : String(raw.leadId),
      sedeId: String(raw.sedeId),
      typeId: raw.typeId == null ? null : String(raw.typeId),
      start,
      end,
      status,
      priority: Boolean(raw.priority),
      createdAt: validISO(raw.createdAt) || start,
      confirmedAt: validISO(raw.confirmedAt),
      notes: str(raw.notes),
      reminders: Array.isArray(raw.reminders) ? raw.reminders.filter((r) => isObj(r) && r.templateId) : [],
    });
  });

  // Leads
  const leadIds = new Set();
  const leads = [];
  data.leads.forEach((raw, i) => {
    const label = leadLabel(raw, i);
    if (!isObj(raw)) return errors.push(`${label}: no es un registro válido`);
    const id = str(raw.id).trim();
    if (!id) return errors.push(`${label}: no tiene id`);
    if (leadIds.has(id)) return errors.push(`${label}: id repetido (${id})`);
    leadIds.add(id);
    const createdAt = validISO(raw.createdAt);
    if (!createdAt) return errors.push(`${label}: fecha de registro inválida`);
    if (raw.answers != null && !isObj(raw.answers)) return errors.push(`${label}: las respuestas no tienen el formato esperado`);
    if (raw.consents != null && !isObj(raw.consents)) return errors.push(`${label}: los consentimientos no tienen el formato esperado`);
    if (raw.timeline != null && !Array.isArray(raw.timeline)) return errors.push(`${label}: la línea de tiempo no tiene el formato esperado`);
    const status = raw.status == null || raw.status === '' ? 'nuevo' : String(raw.status);
    if (!LEAD_STATUSES[status]) return errors.push(`${label}: estado desconocido «${status}»`);
    const consents = raw.consents || {};
    const contact = isObj(raw.contact) ? raw.contact : {};
    const patient = isObj(raw.patient) ? raw.patient : {};
    const age = patient.age == null || patient.age === '' ? null : Number(patient.age);
    let appointmentId = raw.appointmentId == null || raw.appointmentId === '' ? null : String(raw.appointmentId);
    if (appointmentId && !apptIds.has(appointmentId)) {
      fixes.push(`${label}: su cita ${appointmentId} no venía en el archivo; se quitó la referencia`);
      appointmentId = null;
    }
    leads.push({
      ...raw,
      id,
      createdAt,
      updatedAt: validISO(raw.updatedAt) || createdAt,
      channel: str(raw.channel) || 'web',
      source: str(raw.source),
      status,
      answers: raw.answers || {},
      contact: { ...contact, name: str(contact.name), whatsapp: str(contact.whatsapp), relation: str(contact.relation) },
      patient: { ...patient, name: str(patient.name), age: Number.isFinite(age) ? age : null },
      consents: {
        ...consents,
        privacy: Boolean(consents.privacy),
        health: Boolean(consents.health),
        marketing: Boolean(consents.marketing),
        transfers: Boolean(consents.transfers),
        optOutAt: validISO(consents.optOutAt),
      },
      timeline: (raw.timeline || [])
        .map((t) => (typeof t === 'string' ? { at: createdAt, text: t } : isObj(t) && t.text != null ? { ...t, at: validISO(t.at) || createdAt, text: String(t.text) } : null))
        .filter(Boolean),
      flags: isObj(raw.flags) ? raw.flags : {},
      notes: str(raw.notes),
      lossReason: raw.lossReason || null,
      appointmentId,
      contactedAt: validISO(raw.contactedAt),
      maxStage: Number.isFinite(Number(raw.maxStage)) ? Number(raw.maxStage) : STATUS_RANK[status] ?? 0,
    });
  });

  if (errors.length) {
    const shown = errors.slice(0, 5).join('; ');
    const more = errors.length > 5 ? ` y ${errors.length - 5} más` : '';
    return { ok: false, error: `El archivo tiene ${errors.length === 1 ? 'un dato' : 'datos'} que la app no puede leer: ${shown}${more}.`, errors };
  }

  // Score, ruta y segmento: si faltan o están dañados se recalculan con la config importada.
  const scored = leads.map((lead) => {
    const okScore = isObj(lead.score) && Number.isFinite(Number(lead.score.total)) && Array.isArray(lead.score.breakdown) && lead.score.tier;
    const okRoute = isObj(lead.route) && lead.route.ruleId && isObj(lead.route.action);
    if (okScore && okRoute && 'segment' in lead) return lead;
    if (!config) return { ...lead, score: okScore ? lead.score : { total: 0, tier: 'nutrir', breakdown: [] }, route: okRoute ? lead.route : null };
    fixes.push(`${leadLabel(lead, leads.indexOf(lead))}: se recalculó su prioridad y ruta`);
    return rescoreLead(config, lead, { now, appointments, leads });
  });

  const events = Array.isArray(data.events) ? data.events.filter((e) => isObj(e) && validISO(e.at)) : [];
  return { ok: true, leads: scored, appointments, events, fixes };
}

/** Etapa máxima alcanzada combinando estado del lead y de su cita. */
export function nextMaxStage(lead, appointment) {
  return Math.max(
    Number(lead.maxStage) || 0,
    STATUS_RANK[lead.status] ?? 0,
    appointmentRank(appointment),
  );
}
