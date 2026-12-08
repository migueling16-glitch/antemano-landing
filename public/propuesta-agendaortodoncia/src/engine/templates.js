// Plantillas de mensajes y cadena de recordatorios (síntesis §5.5).
import { toDate, addHours, addDays, HOUR, DAY } from './dates.js';
import { fmtDateLong, fmtTime, fmtMoney, fmtPhone, waLink, capitalize } from './format.js';
import { byId, firstName } from './util.js';
import { nextVisit } from './availability.js';
import { weeklyHoursText } from './hours.js';
import { REMINDER_STATUSES } from './constants.js';

/** Variables disponibles en las plantillas (para el editor y la vista previa). */
export const TEMPLATE_VARIABLES = [
  { key: 'paciente', label: 'Nombre del paciente' },
  { key: 'tutor', label: 'Nombre (de pila) de quien agenda' },
  { key: 'nombre', label: 'Nombre completo de quien agenda' },
  { key: 'doctor', label: 'Nombre del doctor' },
  { key: 'sede', label: 'Nombre de la sede' },
  { key: 'direccion', label: 'Dirección de la sede' },
  { key: 'mapa', label: 'Enlace de mapa' },
  { key: 'telefono_sede', label: 'Teléfono de la sede' },
  { key: 'indicaciones', label: 'Cómo llegar / indicaciones de la sede' },
  { key: 'que_llevar', label: 'Qué llevar a la cita' },
  { key: 'fecha', label: 'Fecha de la cita (sábado 12 de diciembre)' },
  { key: 'hora', label: 'Hora de la cita' },
  { key: 'fecha_anterior', label: 'Fecha anterior (si la cita se movió)' },
  { key: 'hora_anterior', label: 'Hora anterior (si la cita se movió)' },
  { key: 'tipo_cita', label: 'Tipo de cita' },
  { key: 'duracion', label: 'Duración de la cita' },
  { key: 'precio_valoracion', label: 'Precio de la cita' },
  { key: 'whatsapp', label: 'WhatsApp del consultorio' },
  { key: 'respuesta', label: 'Promesa de tiempo de respuesta' },
  { key: 'horario', label: 'Horario de atención por WhatsApp' },
  { key: 'proxima_fecha', label: 'Próxima fecha disponible en la sede' },
  { key: 'aviso', label: 'Enlace al aviso de privacidad' },
  { key: 'resena', label: 'Enlace para dejar reseña' },
];

/**
 * Reemplaza {{variable}}. Variables conocidas sin valor → ''. Variables desconocidas se dejan tal cual
 * (así el doctor ve el error de dedo en la vista previa).
 * Bloques condicionales: {{#resena}}…{{/resena}} solo se muestra si la variable tiene valor
 * (p. ej., la frase de reseña desaparece mientras no haya enlace).
 */
export function renderTemplate(body = '', vars = {}) {
  return String(body ?? '')
    .replace(/\{\{#\s*([\w.]+)\s*\}\}([\s\S]*?)\{\{\/\s*\1\s*\}\}/g, (match, key, inner) => {
      if (!(key in vars)) return match;
      return vars[key] ? inner : '';
    })
    .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key) => {
      if (!(key in vars)) return match;
      const value = vars[key];
      return value == null ? '' : String(value);
    })
    .replace(/[ \t]+([,.;!?])/g, '$1')
    // «a las 10:00 a.m.. ¿Le queda bien?»: la hora ya trae su punto (fmtTime termina en «a.m.»).
    .replace(/([ap]\.\s?m\.)\./g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Variables obligatorias que una plantilla usa fuera de un bloque condicional y hoy están vacías. */
export function missingTemplateVars(body = '', vars = {}) {
  const outside = String(body ?? '').replace(/\{\{#\s*([\w.]+)\s*\}\}[\s\S]*?\{\{\/\s*\1\s*\}\}/g, '');
  const required = ['resena'];
  return required.filter((key) => new RegExp('\\{\\{\\s*' + key + '\\s*\\}\\}').test(outside) && !vars[key]);
}

/** Plantillas de marketing (seguimiento, recall): requieren opt-in y su categoría la confirma el BSP. */
export const isMarketingTemplate = (template) => template?.category === 'marketing';

/** Enlace del aviso integral para mensajes: URL pública si existe; si no, cómo encontrarlo. */
export function privacyLinkText(config) {
  const url = config.legal?.privacyFullUrl || '';
  return /^https?:\/\//i.test(url) ? url : 'nuestra página, sección "Aviso de privacidad"';
}

/**
 * Horario de atención por WhatsApp (messaging.businessHours): "Lun–Vie 09:00–19:30 · Sáb 09:00–18:00".
 * No es el horario de consulta de las sedes (ver hours.js: scheduleTexts, sedeHoursText).
 */
export function businessHoursText(config) {
  return weeklyHoursText(config?.messaging?.businessHours || []);
}

/**
 * Variables para renderizar una plantilla.
 * @param {object} data { lead?, appointment?, sedeId?, now?, appointments?, previousStart? }
 *   previousStart: fecha/hora anterior de una cita movida (por omisión, appointment.previousStart).
 */
export function templateVars(config, { lead = null, appointment = null, sedeId = null, now = new Date(), appointments = [], previousStart } = {}) {
  const sede = byId(config.sedes, appointment?.sedeId || sedeId || lead?.sedeId);
  const type = byId(config.appointmentTypes, appointment?.typeId || lead?.route?.action?.appointmentTypeId);
  const contactName = lead?.contact?.name || '';
  const next = sede ? nextVisit(config, sede.id, now, appointments) : null;
  // Mientras el doctor no confirme precios, también en WhatsApp van marcados como ejemplo.
  const example = config.settings?.pricesAreExamples !== false ? ' (precio de ejemplo)' : '';
  const price = type ? (Number(type.price) > 0 ? `${fmtMoney(type.price)}${example}` : 'sin costo adicional') : '';
  const before = previousStart ?? appointment?.previousStart ?? null;
  return {
    paciente: lead?.patient?.name || contactName || 'su paciente',
    tutor: firstName(contactName),
    nombre: contactName,
    doctor: config.doctor?.displayName || '',
    sede: sede?.name || '',
    direccion: [sede?.address, sede?.city].filter(Boolean).join(', '),
    mapa: sede?.mapsUrl || (sede ? 'ubicación por confirmar con la clínica' : ''),
    telefono_sede: sede?.phone ? fmtPhone(sede.phone) : '',
    indicaciones: sede?.arrivalNotes || '',
    que_llevar: config.messaging?.whatToBring || '',
    fecha: appointment ? fmtDateLong(appointment.start) : '',
    hora: appointment ? fmtTime(appointment.start) : '',
    fecha_anterior: before ? fmtDateLong(before) : '',
    hora_anterior: before ? fmtTime(before) : '',
    tipo_cita: type?.name || '',
    duracion: type ? `${type.durationMin} min` : '',
    precio_valoracion: price,
    whatsapp: fmtPhone(config.doctor?.whatsapp),
    respuesta: config.doctor?.responseTimePromise || '',
    horario: businessHoursText(config),
    proxima_fecha: next ? `${fmtDateLong(next.date)}${next.remainingStandard != null ? ` (quedan ${next.remainingStandard})` : ''}` : 'por publicar',
    aviso: privacyLinkText(config),
    resena: config.settings?.reviewUrl || '',
  };
}

export function templatesByTrigger(config, trigger) {
  return (config.messaging?.templates || []).filter((t) => t.trigger === trigger && t.enabled !== false);
}

/**
 * Cadena de recordatorios de una cita: [{ templateId, trigger, at (ISO), onlyIfUnconfirmed, skippedByMove? }] ordenada.
 * - on_book: al crear la cita.
 * - before_72h: 72 h antes; si ya pasó al agendar (o al mover la cita), 48 h antes; si también pasó, se omite.
 * - before_24h: solo si no ha confirmado (onlyIfUnconfirmed).
 * - before_3h: 3 h antes.
 * Cita movida (appointment.movedAt): los recordatorios cuya nueva hora quedó ANTES del momento en que se movió
 * nunca se enviaron; no salen en el plan (no se pueden enviar) salvo con includeSkipped, marcados skippedByMove.
 * @param {{ includeSkipped?: boolean }} opts
 */
export function reminderPlan(appointment, config, { includeSkipped = false } = {}) {
  const start = toDate(appointment.start);
  const created = toDate(appointment.createdAt || new Date());
  const movedAt = appointment.movedAt ? toDate(appointment.movedAt) : null;
  // Desde cuándo se puede enviar: al agendar o, si la cita se movió después, al moverla.
  const ref = movedAt && movedAt > created ? movedAt : created;
  const plan = [];
  for (const t of config.messaging?.templates || []) {
    if (t.enabled === false) continue;
    let at = null;
    if (t.trigger === 'on_book') at = created;
    else if (t.trigger === 'before_72h') {
      at = addHours(start, -72);
      if (at < ref) {
        const at48 = addHours(start, -48);
        if (at48 >= ref || at < created) at = at48;
      }
    } else if (t.trigger === 'before_24h') at = addHours(start, -24);
    else if (t.trigger === 'before_3h') at = addHours(start, -3);
    else continue;
    if (t.trigger !== 'on_book' && at < created) continue;
    const skippedByMove = t.trigger !== 'on_book' && at < ref;
    if (skippedByMove && !includeSkipped) continue;
    plan.push({
      templateId: t.id,
      trigger: t.trigger,
      at: at.toISOString(),
      onlyIfUnconfirmed: t.trigger === 'before_24h',
      ...(skippedByMove ? { skippedByMove: true } : {}),
    });
  }
  return plan.sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Recordatorios con estado según `now`: 'enviado' si ya pasó su hora, si no 'programado'.
 * - 'omitido_movida': la cita se movió y la nueva hora del recordatorio quedó en el pasado (nunca se envió).
 * - El de 24 h de una cita confirmada no se envía: se quita de la lista, o con includeSkipped queda 'omitido_confirmo'.
 * @param {{ includeSkipped?: boolean }} opts
 */
export function remindersWithStatus(appointment, config, now = new Date(), { includeSkipped = false } = {}) {
  const confirmed = ['confirmada', 'asistio'].includes(appointment.status);
  const t = toDate(now);
  const out = [];
  for (const r of reminderPlan(appointment, config, { includeSkipped: true })) {
    const { skippedByMove, ...rest } = r;
    const past = toDate(r.at) <= t;
    if (skippedByMove) {
      out.push({ ...rest, status: 'omitido_movida' });
      continue;
    }
    if (r.onlyIfUnconfirmed && confirmed && !past) {
      if (includeSkipped) out.push({ ...rest, status: 'omitido_confirmo' });
      continue;
    }
    out.push({ ...rest, status: past ? 'enviado' : 'programado' });
  }
  return out;
}

/** Etiqueta legible de un estado de recordatorio ("Programado", "Enviado (simulado)", "Omitido: la cita se movió"...). */
export function reminderStatusLabel(status) {
  if (REMINDER_STATUSES[status]) return REMINDER_STATUSES[status].label;
  if (!status) return '';
  return capitalize(String(status).replace(/_/g, ' '));
}

/** Tono de <Badge> para un estado de recordatorio. */
export function reminderStatusTone(status) {
  return REMINDER_STATUSES[status]?.tone || 'neutral';
}

/** ¿El recordatorio quedó omitido (no se envía)? */
export const isSkippedReminderStatus = (status) => String(status || '').startsWith('omitido');

// Seguimiento por abandono (síntesis §5.5): 1 h, día 2, día 7; máximo 3 contactos en 14 días.
export const FOLLOW_UP_OFFSETS = { abandon_1h: HOUR, abandon_d2: 2 * DAY, abandon_d7: 7 * DAY };
export const FOLLOW_UP_LIMITS = { maxContacts: 3, windowDays: 14 };

function followUpLimits(config) {
  const custom = config?.messaging?.followUp || {};
  const max = Number(custom.maxContacts);
  const days = Number(custom.windowDays);
  return {
    // Nunca más del tope de la síntesis aunque la config diga otra cosa.
    maxContacts: Number.isFinite(max) && max >= 0 ? Math.min(max, FOLLOW_UP_LIMITS.maxContacts) : FOLLOW_UP_LIMITS.maxContacts,
    windowDays: Number.isFinite(days) && days > 0 ? Math.min(days, FOLLOW_UP_LIMITS.windowDays) : FOLLOW_UP_LIMITS.windowDays,
  };
}

/**
 * Seguimiento a quien empezó y no agendó (abandono): 1 h, día 2, día 7; máximo 3 contactos en 14 días.
 * - Sin aviso de privacidad aceptado no se programa nada.
 * - Tras "BAJA" (consents.optOutAt) no se envía nada.
 * - Las plantillas de marketing (las que invitan a agendar) solo con consentimiento de marketing.
 * - Si el lead ya tiene una cita activa, no hay seguimiento por abandono.
 * @param {object} lead { createdAt, consents: { privacy, marketing, optOutAt }, appointmentId? } (sirve una conversación del bot)
 * @param {{ appointments?: object[], now?: Date, includeSkipped?: boolean }} opts
 *   appointments: para saber si la cita del lead sigue activa (sin la lista, appointmentId cuenta como agendado).
 *   now: agrega status 'enviado' | 'programado' a cada paso.
 *   includeSkipped: también devuelve los pasos que no se enviarán, con status 'omitido_*' (para explicar el porqué).
 * @returns {Array<{ templateId, trigger, at, category, status? }>}
 */
export function followUpPlan(lead, config, { appointments, now, includeSkipped = false } = {}) {
  const consents = lead?.consents || {};
  if (!consents.privacy || !lead?.createdAt) return [];
  const created = toDate(lead.createdAt);
  const booked = Boolean(lead.appointmentId) && (!appointments || appointments.some((a) => a.id === lead.appointmentId && a.status !== 'cancelada'));
  const { maxContacts, windowDays } = followUpLimits(config);
  const steps = (config?.messaging?.templates || [])
    .filter((t) => t.enabled !== false && FOLLOW_UP_OFFSETS[t.trigger])
    .map((t) => ({
      templateId: t.id,
      trigger: t.trigger,
      at: new Date(created.getTime() + FOLLOW_UP_OFFSETS[t.trigger]).toISOString(),
      category: t.category || 'utility',
    }))
    .sort((a, b) => a.at.localeCompare(b.at));
  const out = [];
  let sent = 0;
  for (const step of steps) {
    let skip = null;
    if (consents.optOutAt) skip = 'omitido_baja';
    else if (booked) skip = 'omitido_agendo';
    else if (step.category === 'marketing' && !consents.marketing) skip = 'omitido_sin_consentimiento';
    else if (sent >= maxContacts || toDate(step.at) - created > windowDays * DAY) skip = 'omitido_limite';
    if (skip) {
      if (includeSkipped) out.push({ ...step, status: skip });
      continue;
    }
    sent += 1;
    out.push(now ? { ...step, status: toDate(step.at) <= toDate(now) ? 'enviado' : 'programado' } : step);
  }
  return out;
}

/** Mismo plan con nombre explícito (abandono = empezó y no agendó). */
export const abandonmentPlan = followUpPlan;

// ---------------------------------------------------------------------------
// Textos editables del bot (config.messaging.botTexts). Claves y descripción en BOT_TEXT_LIST (constants.js).

/**
 * Texto del bot: el de la config si existe (con variables {{...}} resueltas), si no el de respaldo.
 * @param {string} key clave de COPY en src/bot/copy.js
 * @param {string|Function} fallback texto de respaldo; si es función se llama con vars (como COPY.confirmedThanks)
 * @param {object} vars variables de plantilla (templateVars)
 */
export function botText(config, key, fallback = '', vars = {}) {
  const custom = config?.messaging?.botTexts?.[key];
  if (typeof custom === 'string' && custom.trim()) return renderTemplate(custom, vars || {});
  return typeof fallback === 'function' ? fallback(vars || {}) : fallback;
}

// ---------------------------------------------------------------------------
// Aviso de cambio de fecha (lo envía el consultorio a mano por WhatsApp; nada se envía solo).

export const DATE_CHANGE_TRIGGER = 'date_change';
const DEFAULT_DATE_CHANGE_BODY =
  'Hola {{tutor}}. Por un cambio en la agenda del doctor, la cita de {{paciente}} en {{sede}}{{#fecha_anterior}} del {{fecha_anterior}} a las {{hora_anterior}}{{/fecha_anterior}} pasa al {{fecha}} a las {{hora}}. ¿Le queda bien? Si no, responda «Reprogramar» y le buscamos otro horario. Disculpe la molestia.';

/**
 * Mensaje de aviso de cambio de fecha listo para abrir en WhatsApp (plantilla 'date_change', categoría utility).
 * @param {object} data { lead, appointment, previousStart?, now?, appointments? }
 * @returns {{ text: string, templateId: string|null, category: string, buttons: string[], href: string|null }}
 */
export function dateChangeMessage(config, { lead = null, appointment = null, previousStart, now = new Date(), appointments = [] } = {}) {
  const template = templatesByTrigger(config, DATE_CHANGE_TRIGGER)[0] || null;
  const vars = templateVars(config, { lead, appointment, now, appointments, previousStart });
  const text = renderTemplate(template?.body || DEFAULT_DATE_CHANGE_BODY, vars);
  const phone = lead?.contact?.whatsapp;
  return {
    text,
    templateId: template?.id || null,
    category: template?.category || 'utility',
    buttons: template?.buttons || ['Confirmo', 'Reprogramar'],
    href: phone ? waLink(phone, text) : null,
  };
}

/** Fecha sugerida de recontacto para la cola de observación (90-180 días o a la edad indicada). */
export function observationRecontact(lead, { days = 120 } = {}) {
  return addDays(toDate(lead.createdAt), days).toISOString();
}
