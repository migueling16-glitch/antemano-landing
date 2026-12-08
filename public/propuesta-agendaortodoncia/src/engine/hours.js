// Horarios legibles. Hay dos horarios distintos y no se deben confundir:
//   - Horario de atención por WhatsApp (config.messaging.businessHours): cuando una persona responde mensajes.
//     Lo usan el bot («fuera de horario») y la variable {{horario}} de las plantillas.
//   - Horario de consulta de cada sede (sede.weeklyHours + sede.visitDays): cuando el doctor atiende pacientes.
//     Lo muestra la landing y es lo que alimenta el calendario.
// Por defecto el de atención cubre al de consulta, para que el bot nunca diga «fuera de horario» mientras el doctor
// está consultando. uncoveredConsultHours() dice qué partes del horario de consulta quedan fuera del de atención.
import { toDate, toISODate, startOfDay, addDays, timeToMinutes, minutesToTime } from './dates.js';
import { fmtDateShort } from './format.js';

export const BUSINESS_HOURS_LABEL = 'Horario de atención por WhatsApp';
export const CONSULT_HOURS_LABEL = 'Horario de consulta';

const DOW_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function validRanges(hours) {
  return (hours || []).filter((h) => {
    const dow = Number(h?.dow);
    return h && Number.isInteger(dow) && dow >= 0 && dow <= 6 && h.start && h.end && timeToMinutes(h.end) > timeToMinutes(h.start);
  });
}

/**
 * Agrupa un horario semanal por días con los mismos rangos.
 * @param {Array<{dow,start,end}>} hours
 * @param {{ dayRange?: string }} opts separador de días contiguos ('–' → "Lun–Vie"; ' a ' → "Lun a Vie").
 * @returns {Array<{ days: string, ranges: string, dows: number[] }>}
 */
export function weeklyHoursGroups(hours = [], { dayRange = '–' } = {}) {
  const byDay = new Map();
  for (const h of validRanges(hours)) {
    const dow = Number(h.dow);
    byDay.set(dow, [...(byDay.get(dow) || []), h]);
  }
  const groups = new Map();
  for (const [dow, list] of [...byDay.entries()].sort((a, b) => a[0] - b[0])) {
    const ranges = [...list]
      .sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start))
      .map((r) => `${r.start}–${r.end}`)
      .join(' y ');
    groups.set(ranges, [...(groups.get(ranges) || []), dow]);
  }
  return [...groups.entries()].map(([ranges, dows]) => {
    const contiguous = dows.every((d, i) => i === 0 || d === dows[i - 1] + 1);
    const days = contiguous && dows.length > 2 ? `${DOW_SHORT[dows[0]]}${dayRange}${DOW_SHORT[dows[dows.length - 1]]}` : dows.map((d) => DOW_SHORT[d]).join(', ');
    return { days, ranges, dows };
  });
}

/** ['Lun–Vie 10:00–14:00 y 16:00–19:30', 'Sáb 09:00–13:00'] */
export function weeklyHoursLines(hours = [], opts = {}) {
  return weeklyHoursGroups(hours, opts).map((g) => `${g.days} ${g.ranges}`);
}

/** "Lun–Vie 10:00–14:00 y 16:00–19:30 · Sáb 09:00–13:00" ('' si no hay horario). */
export function weeklyHoursText(hours = [], opts = {}) {
  return weeklyHoursLines(hours, opts).join(' · ');
}

/** Rótulo del horario de mensajes (editable en config.messaging.businessHoursLabel). */
export function businessHoursLabel(config) {
  const label = config?.messaging?.businessHoursLabel;
  return typeof label === 'string' && label.trim() ? label.trim() : BUSINESS_HOURS_LABEL;
}

/** Horario de consulta semanal de una sede en texto ('' si solo tiene días de visita). */
export function sedeHoursText(sede, opts = {}) {
  return weeklyHoursText(sede?.weeklyHours || [], opts);
}

/** Días de visita futuros de una sede (desde hoy): [{ date, start, end, capacity }] ordenados. */
export function upcomingVisitDays(sede, now = new Date()) {
  const today = toISODate(now);
  return (sede?.visitDays || [])
    .filter((v) => v?.date && v.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || timeToMinutes(a.start) - timeToMinutes(b.start));
}

/**
 * Los dos horarios con su rótulo, para mostrarlos juntos sin que se contradigan (landing, bot, editor).
 * @returns {{
 *   whatsapp: { label: string, text: string },
 *   sedes: Array<{ sedeId, name, kind, label, text, visitDays: Array<{date,start,end}>, visitText: string }>
 * }}
 */
export function scheduleTexts(config, { now = new Date(), visitLimit = 3 } = {}) {
  const sedes = (config?.sedes || [])
    .filter((s) => s.active)
    .map((s) => {
      const visits = s.toConfirm ? [] : upcomingVisitDays(s, now).slice(0, visitLimit);
      return {
        sedeId: s.id,
        name: s.name,
        kind: s.kind,
        label: CONSULT_HOURS_LABEL,
        text: sedeHoursText(s),
        visitDays: visits.map((v) => ({ date: v.date, start: v.start, end: v.end })),
        visitText: visits.map((v) => `${fmtDateShort(v.date)} ${v.start}–${v.end}`).join(' · '),
      };
    });
  return {
    whatsapp: { label: businessHoursLabel(config), text: weeklyHoursText(config?.messaging?.businessHours || []) },
    sedes,
  };
}

/** Resta a [start, end) (minutos) los intervalos `cover`. Devuelve los huecos que quedan. */
function subtract(start, end, cover) {
  let gaps = [[start, end]];
  for (const [cs, ce] of cover) {
    gaps = gaps.flatMap(([s, e]) => {
      if (ce <= s || cs >= e) return [[s, e]];
      const out = [];
      if (cs > s) out.push([s, cs]);
      if (ce < e) out.push([ce, e]);
      return out;
    });
  }
  return gaps.filter(([s, e]) => e > s);
}

/**
 * Partes del horario de consulta (horario semanal y días de visita próximos de sedes activas y confirmadas)
 * que quedan fuera del horario de atención por WhatsApp. Vacío = el bot nunca contradice a la landing.
 * @returns {Array<{ sedeId, sedeName, kind:'weekly'|'visit', dow, date: string|null, start, end, text }>}
 */
export function uncoveredConsultHours(config, { now = new Date(), days = 90, includeVisitDays = true } = {}) {
  const business = validRanges(config?.messaging?.businessHours || []);
  const coverFor = (dow) =>
    business.filter((h) => Number(h.dow) === dow).map((h) => [timeToMinutes(h.start), timeToMinutes(h.end)]);
  const out = [];
  const push = (sede, kind, dow, date, s, e) => {
    const start = minutesToTime(s);
    const end = minutesToTime(e);
    const when = date ? fmtDateShort(date) : DOW_SHORT[dow];
    out.push({ sedeId: sede.id, sedeName: sede.name, kind, dow, date, start, end, text: `${sede.name}: ${when} ${start}–${end}` });
  };
  const limit = toISODate(addDays(startOfDay(now), days));
  for (const sede of config?.sedes || []) {
    if (!sede.active || sede.toConfirm) continue;
    for (const h of validRanges(sede.weeklyHours)) {
      const dow = Number(h.dow);
      for (const [s, e] of subtract(timeToMinutes(h.start), timeToMinutes(h.end), coverFor(dow))) push(sede, 'weekly', dow, null, s, e);
    }
    if (!includeVisitDays) continue;
    for (const v of upcomingVisitDays(sede, now)) {
      if (v.date > limit || !v.start || !v.end) continue;
      const dow = toDate(v.date).getDay();
      for (const [s, e] of subtract(timeToMinutes(v.start), timeToMinutes(v.end), coverFor(dow))) push(sede, 'visit', dow, v.date, s, e);
    }
  }
  return out;
}
