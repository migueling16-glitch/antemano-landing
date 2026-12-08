// Motor de disponibilidad multi-sede.
//
// Slots = ventanas de la sede (horario semanal + días de visita) − fechas bloqueadas − citas del doctor
//         − traslados a otras sedes, respetando duración del tipo de cita, buffer, aviso mínimo,
//         cupo por día (visitDay.capacity / sede.maxPerDay) y lugares reservados para prioridad.
//
// El doctor es una sola persona: una cita en cualquier sede ocupa su tiempo, y un día de visita
// en una clínica aliada bloquea las demás sedes durante la visita ± el tiempo de traslado.
import { toDate, toISODate, startOfDay, addDays, addHours, atTime, timeToMinutes, minutesToTime, daysBetween, MINUTE } from './dates.js';
import { byId } from './util.js';

const INACTIVE_STATUSES = new Set(['cancelada']);

export const getSede = (config, id) => byId(config.sedes, id);
export const getType = (config, id) => byId(config.appointmentTypes, id);

/** Primer tipo de cita que no es control (para "próxima fecha" genérica). */
export function defaultTypeId(config) {
  const types = config.appointmentTypes || [];
  return (types.find((t) => t.id !== 'control') || types[0])?.id || null;
}

export function isBlocked(config, sedeId, date) {
  const ds = toISODate(date);
  return (config.blockedDates || []).some((b) => b.date === ds && (!b.sedeId || b.sedeId === sedeId));
}

/** Ventanas de atención de una sede en un día: [{ start, end, capacity, priorityReserve, kind }]. API pública (agenda y editor de sedes). */
export function windowsFor(sede, day) {
  const ds = toISODate(day);
  const dow = toDate(day).getDay();
  const out = [];
  for (const h of sede.weeklyHours || []) {
    if (Number(h.dow) === dow) out.push({ start: h.start, end: h.end, capacity: null, priorityReserve: 0, kind: 'weekly' });
  }
  for (const v of sede.visitDays || []) {
    if (v.date === ds) {
      out.push({
        start: v.start,
        end: v.end,
        capacity: v.capacity ?? null,
        priorityReserve: v.priorityReserve ?? 0,
        kind: 'visit',
      });
    }
  }
  return out.sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
}

function activeAppointments(appointments, excludeId) {
  return (appointments || []).filter((a) => !INACTIVE_STATUSES.has(a.status) && a.id !== excludeId);
}

/**
 * Cupo del día: { capacity, booked, bookedPriority, remaining, remainingStandard, reserve } (capacity null = sin tope).
 * Fuente de verdad: si ese día hay día(s) de visita, mandan su cupo y su reserva (sede.maxPerDay y
 * sede.priorityReserve solo se usan como valor por omisión de una visita sin cupo propio). En días de
 * horario semanal mandan sede.maxPerDay y sede.priorityReserve.
 * remaining: lugares libres en total (incluye la reserva para prioridad);
 * remainingStandard: los que puede reservar cualquier paciente. Al público se le muestra remainingStandard,
 * así "quedan N" coincide con los horarios que de verdad puede elegir.
 */
export function capacityFor(config, appointments, sedeId, date, { excludeAppointmentId } = {}) {
  const sede = getSede(config, sedeId);
  const ds = toISODate(date);
  const booked = activeAppointments(appointments, excludeAppointmentId).filter(
    (a) => a.sedeId === sedeId && toISODate(a.start) === ds,
  );
  const bookedPriority = booked.filter((a) => a.priority).length;
  if (!sede) return { capacity: 0, booked: booked.length, bookedPriority, remaining: 0, remainingStandard: 0, reserve: 0 };
  const windows = windowsFor(sede, date);
  const visits = windows.filter((w) => w.kind === 'visit');
  const sedeCap = Number(sede.maxPerDay) > 0 ? Number(sede.maxPerDay) : null;
  let capacity;
  let reserve;
  if (visits.length) {
    const caps = visits.map((w) => (w.capacity != null && w.capacity !== '' ? Number(w.capacity) : sedeCap));
    capacity = caps.some((c) => c == null) ? null : caps.reduce((a, b) => a + b, 0);
    reserve = visits.reduce((a, w) => a + (w.capacity != null && w.capacity !== '' ? Number(w.priorityReserve) || 0 : Number(sede.priorityReserve) || 0), 0);
  } else {
    capacity = sedeCap;
    reserve = Number(sede.priorityReserve) || 0;
  }
  if (capacity == null) {
    return { capacity: null, booked: booked.length, bookedPriority, remaining: null, remainingStandard: null, reserve };
  }
  reserve = Math.min(reserve, capacity);
  const remaining = Math.max(0, capacity - booked.length);
  const heldForPriority = Math.max(0, reserve - bookedPriority);
  return {
    capacity,
    booked: booked.length,
    bookedPriority,
    remaining,
    remainingStandard: Math.max(0, remaining - heldForPriority),
    reserve,
  };
}

/** Lugares que quedan ese día en la sede (total, incluye los reservados para prioridad). null = sin tope. */
export function remainingCapacity(config, appointments, sedeId, date) {
  return capacityFor(config, appointments, sedeId, date).remaining;
}

/**
 * Minutos de traslado entre dos sedes (0 si es la misma). Cada sede guarda su tiempo de traslado (travelMinutes);
 * entre dos sedes se usa el mayor de los dos, igual que alrededor de los días de visita.
 */
export function travelMinutesBetween(a, b) {
  if (!a || !b || a.id === b.id) return 0;
  return Math.max(Number(a.travelMinutes) || 0, Number(b.travelMinutes) || 0);
}

/** Intervalos ocupados del doctor ese día, vistos desde `sede`: [{ start, end }] en ms (end incluye buffer/traslado). */
function doctorBusy(config, appointments, sede, day) {
  const ds = toISODate(day);
  const busy = [];
  for (const a of appointments) {
    if (toISODate(a.start) !== ds) continue;
    const apptSede = getSede(config, a.sedeId);
    const buffer = (Number(apptSede?.bufferMin) || 0) * MINUTE;
    // Una cita en OTRA sede también ocupa el traslado de ida y de vuelta (aunque las dos sedes tengan horario semanal).
    const travel = a.sedeId && a.sedeId !== sede.id ? travelMinutesBetween(apptSede || { id: a.sedeId }, sede) * MINUTE : 0;
    busy.push({ start: toDate(a.start).getTime() - travel, end: toDate(a.end).getTime() + buffer + travel });
  }
  for (const other of config.sedes || []) {
    if (other.id === sede.id || !other.active) continue;
    const travel = travelMinutesBetween(other, sede) * MINUTE;
    for (const v of other.visitDays || []) {
      if (v.date !== ds || isBlocked(config, other.id, ds)) continue;
      busy.push({ start: atTime(day, v.start).getTime() - travel, end: atTime(day, v.end).getTime() + travel });
    }
  }
  return busy;
}

/**
 * Horarios disponibles.
 * @param {object} opts { sedeId, typeId, fromDate?, days=14, priority=false, now=new Date(), excludeAppointmentId? }
 * remaining: lugares que puede usar este paciente (incluye la reserva si priority); remainingStandard: los que se
 * anuncian al público. Al paciente se le muestra remainingStandard para que el número coincida con la landing.
 * @returns {Array<{ start: string, end: string, date: string, time: string, sedeId: string, typeId: string, remaining: number|null, remainingStandard: number|null }>}
 */
export function slotsFor(config, appointments = [], opts = {}) {
  const { sedeId, typeId, days = 14, priority = false, now = new Date(), excludeAppointmentId } = opts;
  const sede = getSede(config, sedeId);
  const type = getType(config, typeId) || getType(config, defaultTypeId(config));
  // Sede "por confirmar" (sin dirección ni acuerdo): solo lista de espera, nunca horarios reservables.
  if (!sede || !sede.active || sede.toConfirm || !type) return [];
  const duration = (Number(type.durationMin) || 30) * MINUTE;
  const step = Number(sede.slotMinutes) || 30;
  const buffer = (Number(sede.bufferMin) || 0) * MINUTE;
  const earliest = addHours(now, Number(sede.minNoticeHours) || 0).getTime();
  const from = startOfDay(opts.fromDate ? toDate(opts.fromDate) : now);
  const appts = activeAppointments(appointments, excludeAppointmentId);
  const out = [];

  for (let i = 0; i < days; i++) {
    const day = addDays(from, i);
    const ds = toISODate(day);
    if (isBlocked(config, sede.id, ds)) continue;
    const windows = windowsFor(sede, day);
    if (!windows.length) continue;
    const cap = capacityFor(config, appts, sede.id, day);
    const remaining = priority ? cap.remaining : cap.remainingStandard;
    if (remaining !== null && remaining <= 0) continue;
    const busy = doctorBusy(config, appts, sede, day);
    const seenTimes = new Set();
    for (const w of windows) {
      const endMin = timeToMinutes(w.end);
      for (let m = timeToMinutes(w.start); m * MINUTE + duration <= endMin * MINUTE; m += step) {
        const time = minutesToTime(m);
        if (seenTimes.has(time)) continue;
        const start = atTime(day, time).getTime();
        const end = start + duration;
        if (start < earliest) continue;
        if (busy.some((b) => start < b.end && b.start < end + buffer)) continue;
        seenTimes.add(time);
        out.push({
          start: new Date(start).toISOString(),
          end: new Date(end).toISOString(),
          date: ds,
          time,
          sedeId: sede.id,
          typeId: type.id,
          remaining,
          remainingStandard: cap.remainingStandard,
        });
      }
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** ¿Ese horario exacto sigue disponible? (para validar antes de crear o mover una cita). */
export function isSlotAvailable(config, appointments, { sedeId, typeId, start, priority = false, now = new Date(), excludeAppointmentId }) {
  const target = toDate(start).getTime();
  return slotsFor(config, appointments, { sedeId, typeId, fromDate: start, days: 1, priority, now, excludeAppointmentId }).some(
    (s) => toDate(s.start).getTime() === target,
  );
}

/**
 * Tres horarios sugeridos. Prioridad: los 3 primeros espacios. Estándar: el más próximo primero
 * y luego variedad (otro día u otra parte del día).
 */
export function suggestThree(config, appointments = [], opts = {}) {
  const count = opts.count ?? 3;
  const slots = slotsFor(config, appointments, { days: 42, ...opts });
  if (opts.priority || slots.length <= count) return slots.slice(0, count);
  const picked = [slots[0]];
  const keyOf = (s) => `${s.date}-${timeToMinutes(s.time) < 14 * 60 ? 'am' : 'pm'}`;
  const usedKeys = new Set([keyOf(slots[0])]);
  const usedDates = new Set([slots[0].date]);
  for (const s of slots) {
    if (picked.length >= count) break;
    if (!usedDates.has(s.date)) {
      picked.push(s);
      usedDates.add(s.date);
      usedKeys.add(keyOf(s));
    }
  }
  for (const s of slots) {
    if (picked.length >= count) break;
    if (!usedKeys.has(keyOf(s))) {
      picked.push(s);
      usedKeys.add(keyOf(s));
    }
  }
  for (const s of slots) {
    if (picked.length >= count) break;
    if (!picked.includes(s)) picked.push(s);
  }
  return picked.sort((a, b) => a.start.localeCompare(b.start));
}

/**
 * Próximos días de atención de la sede (con cupo calculado), aunque estén llenos.
 * @returns {Array<{ date, start, end, kind, capacity, booked, remaining, remainingStandard }>}
 */
export function upcomingVisits(config, sedeId, now = new Date(), appointments = [], { limit = 4, days = 90 } = {}) {
  const sede = getSede(config, sedeId);
  if (!sede || !sede.active || sede.toConfirm) return [];
  const out = [];
  const today = startOfDay(now);
  for (let i = 0; i < days && out.length < limit; i++) {
    const day = addDays(today, i);
    if (isBlocked(config, sede.id, day)) continue;
    const windows = windowsFor(sede, day);
    if (!windows.length) continue;
    const last = windows[windows.length - 1];
    if (atTime(day, last.end) <= toDate(now)) continue;
    const cap = capacityFor(config, appointments, sede.id, day);
    out.push({
      date: toISODate(day),
      start: windows[0].start,
      end: last.end,
      kind: windows.some((w) => w.kind === 'visit') ? 'visit' : 'weekly',
      ...cap,
    });
  }
  return out;
}

/**
 * Próximo día con al menos un horario reservable (para "Próxima visita: sábado X, quedan N lugares").
 * @returns {{ date, firstSlot, start, end, kind, capacity, booked, remaining, remainingStandard, daysAway } | null}
 */
export function nextVisit(config, sedeId, now = new Date(), appointments = [], { typeId, priority = false, days = 120 } = {}) {
  const slots = slotsFor(config, appointments, { sedeId, typeId: typeId || defaultTypeId(config), now, days, priority });
  if (!slots.length) return null;
  const first = slots[0];
  const sede = getSede(config, sedeId);
  const windows = windowsFor(sede, first.date);
  return {
    date: first.date,
    firstSlot: first.start,
    start: windows[0]?.start,
    end: windows[windows.length - 1]?.end,
    kind: windows.some((w) => w.kind === 'visit') ? 'visit' : 'weekly',
    daysAway: daysBetween(now, first.date),
    ...capacityFor(config, appointments, sedeId, first.date),
  };
}

/** ¿Hay fecha reservable dentro de `withinDays`? (por defecto, waitlistWeeks de la config). */
export function hasUpcomingAvailability(config, sedeId, { now = new Date(), appointments = [], withinDays, priority = false } = {}) {
  const limit = withinDays ?? (Number(config.routing?.waitlistWeeks) || 4) * 7;
  const next = nextVisit(config, sedeId, now, appointments, { priority, days: limit + 1 });
  return Boolean(next && next.daysAway <= limit);
}

/** ¿La sede acepta citas? (activa y con dirección/acuerdo confirmados). */
export function isBookableSede(sede) {
  return Boolean(sede && sede.active && !sede.toConfirm);
}

/** ¿El consultorio está en horario de atención (mensajes)? */
export function isOpenNow(config, now = new Date()) {
  const d = toDate(now);
  const minutes = d.getHours() * 60 + d.getMinutes();
  return (config.messaging?.businessHours || []).some(
    (h) => Number(h.dow) === d.getDay() && minutes >= timeToMinutes(h.start) && minutes < timeToMinutes(h.end),
  );
}
