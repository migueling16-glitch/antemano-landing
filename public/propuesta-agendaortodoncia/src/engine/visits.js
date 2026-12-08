// Mover un día de visita (clínica aliada) con sus citas. Puro: el store aplica el plan.
// Nada se envía solo: el consultorio avisa a cada paciente con dateChangeMessage() (templates.js).
import { toDate, toISODate, startOfDay, atTime, timeOf, timeToMinutes, addMinutes } from './dates.js';
import { getSede, getType, slotsFor, isSlotAvailable, isBlocked, windowsFor, capacityFor } from './availability.js';

/** Estados de cita que se mueven con el día (las canceladas, asistidas y faltas se quedan donde estaban). */
export const MOVABLE_APPOINTMENT_STATUSES = ['pendiente', 'por_aprobar', 'confirmada'];

/** Citas activas de una sede en un día, ordenadas por hora (las que se verían afectadas al mover ese día). */
export function appointmentsOnDay(appointments = [], sedeId, date) {
  const ds = toISODate(date);
  return (appointments || [])
    .filter((a) => a.sedeId === sedeId && MOVABLE_APPOINTMENT_STATUSES.includes(a.status) && toISODate(a.start) === ds)
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Motivo legible de por qué una cita no cupo en el día nuevo. */
function conflictReason(config, appointments, { sede, to, now, appointment }) {
  if (!sede) return { code: 'sede', text: 'La sede no existe.' };
  if (sede.toConfirm || !sede.active) return { code: 'sede', text: 'La sede no acepta citas (inactiva o por confirmar).' };
  if (to < toISODate(now)) return { code: 'pasado', text: 'La fecha nueva ya pasó.' };
  if (isBlocked(config, sede.id, to)) return { code: 'bloqueado', text: 'Ese día está bloqueado en la agenda.' };
  if (!windowsFor(sede, to).length) return { code: 'sin_horario', text: 'Ese día no hay horario de atención en la sede.' };
  const cap = capacityFor(config, appointments, sede.id, to, { excludeAppointmentId: appointment.id });
  const left = appointment.priority ? cap.remaining : cap.remainingStandard;
  if (left !== null && left <= 0) return { code: 'cupo', text: 'Ya no queda cupo ese día.' };
  return { code: 'horario', text: 'No queda un horario libre ese día para esta cita.' };
}

/**
 * Plan para mover las citas activas de un día de visita a otro día (misma sede).
 * Conserva la hora si sigue disponible; si no (y allowTimeChange), usa el horario libre más cercano de ese día;
 * si no cabe, va a conflictos. Las citas con prioridad eligen primero. No modifica nada.
 * La config debe tener ya el día nuevo (visitDays con la fecha nueva o horario semanal ese día).
 * @param {{ sedeId, fromDate, toDate, now?, allowTimeChange? }} opts
 * @returns {{ from: string, to: string,
 *   moves: Array<{ appointmentId, leadId, previousStart, start, end, keptTime: boolean }>,
 *   conflicts: Array<{ appointmentId, leadId, start, reason: string, code: string }> }}
 */
export function planVisitMove(config, appointments = [], { sedeId, fromDate, toDate: target, now = new Date(), allowTimeChange = true } = {}) {
  const from = toISODate(fromDate);
  const to = toISODate(target);
  const sede = getSede(config, sedeId);
  const affected = appointmentsOnDay(appointments, sedeId, from).sort(
    (a, b) => Number(Boolean(b.priority)) - Number(Boolean(a.priority)) || a.start.localeCompare(b.start),
  );
  const moves = [];
  const conflicts = [];
  if (from === to) {
    for (const a of affected) conflicts.push({ appointmentId: a.id, leadId: a.leadId || null, start: a.start, code: 'misma_fecha', reason: 'La fecha nueva es la misma.' });
    return { from, to, moves, conflicts };
  }
  let working = [...(appointments || [])];
  for (const a of affected) {
    const args = { sedeId, typeId: a.typeId, priority: Boolean(a.priority), now, excludeAppointmentId: a.id };
    const sameTime = atTime(startOfDay(to), timeOf(a.start));
    let start = null;
    let keptTime = false;
    if (sede && isSlotAvailable(config, working, { ...args, start: sameTime })) {
      start = sameTime;
      keptTime = true;
    } else if (sede && allowTimeChange) {
      const target = timeToMinutes(timeOf(a.start));
      const options = slotsFor(config, working, { ...args, fromDate: to, days: 1 }).sort(
        (x, y) => Math.abs(timeToMinutes(x.time) - target) - Math.abs(timeToMinutes(y.time) - target) || x.start.localeCompare(y.start),
      );
      if (options.length) start = toDate(options[0].start);
    }
    if (!start) {
      const reason = conflictReason(config, working, { sede, to, now, appointment: a });
      conflicts.push({ appointmentId: a.id, leadId: a.leadId || null, start: a.start, code: reason.code, reason: reason.text });
      continue;
    }
    const type = getType(config, a.typeId);
    const startISO = start.toISOString();
    const endISO = addMinutes(start, Number(type?.durationMin) || 30).toISOString();
    moves.push({ appointmentId: a.id, leadId: a.leadId || null, previousStart: a.start, start: startISO, end: endISO, keptTime });
    working = working.map((x) => (x.id === a.id ? { ...x, start: startISO, end: endISO } : x));
  }
  const order = new Map(affected.map((a, i) => [a.id, i]));
  moves.sort((x, y) => x.start.localeCompare(y.start) || order.get(x.appointmentId) - order.get(y.appointmentId));
  return { from, to, moves, conflicts };
}

/**
 * Cambia la fecha de un día de visita en la config (copia nueva; no toca citas).
 * @returns {{ config: object, changed: boolean }} changed=false si no había visita ese día o ya existe una en la fecha nueva.
 */
export function withVisitDayMoved(config, sedeId, fromDate, toDate) {
  const from = toISODate(fromDate);
  const to = toISODate(toDate);
  const sede = getSede(config, sedeId);
  if (!sede || from === to) return { config, changed: false };
  const visits = sede.visitDays || [];
  if (!visits.some((v) => v.date === from) || visits.some((v) => v.date === to)) return { config, changed: false };
  const sedes = (config.sedes || []).map((s) =>
    s.id === sedeId ? { ...s, visitDays: visits.map((v) => (v.date === from ? { ...v, date: to } : v)).sort((a, b) => a.date.localeCompare(b.date)) } : s,
  );
  return { config: { ...config, sedes }, changed: true };
}
