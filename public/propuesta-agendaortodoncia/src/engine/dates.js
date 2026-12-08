// Fechas en hora LOCAL del navegador. 'YYYY-MM-DD' siempre se interpreta como fecha local
// (new Date('2026-12-12') la tomaría como UTC y en México caería en el día anterior).

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const pad = (n) => String(n).padStart(2, '0');

/** Acepta Date, ISO completo, 'YYYY-MM-DD' o timestamp. Siempre devuelve un Date nuevo. */
export function toDate(value) {
  if (value instanceof Date) return new Date(value.getTime());
  if (typeof value === 'string' && DATE_ONLY.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

/** 'YYYY-MM-DD' en hora local. */
export function toISODate(value) {
  const d = toDate(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function startOfDay(value) {
  const d = toDate(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(value, n) {
  const d = toDate(value);
  d.setDate(d.getDate() + n);
  return d;
}

export function addMinutes(value, n) {
  return new Date(toDate(value).getTime() + n * MINUTE);
}

export function addHours(value, n) {
  return new Date(toDate(value).getTime() + n * HOUR);
}

/** 'HH:MM' → minutos desde medianoche. */
export function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** minutos desde medianoche → 'HH:MM'. */
export function minutesToTime(minutes) {
  const m = Math.max(0, Math.round(minutes));
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** Date local con la hora 'HH:MM' sobre el día dado. */
export function atTime(day, hhmm) {
  const d = startOfDay(day);
  d.setMinutes(timeToMinutes(hhmm));
  return d;
}

/** 'HH:MM' local de una fecha. */
export function timeOf(value) {
  const d = toDate(value);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function isSameDay(a, b) {
  return toISODate(a) === toISODate(b);
}

/** Diferencia en días de calendario (b - a), ignorando la hora. */
export function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY);
}

/** Próximas `count` fechas con día de semana `dow` (0 = domingo). Por defecto excluye hoy. */
export function upcomingWeekdays(from, dow, count = 1, { includeToday = false } = {}) {
  const out = [];
  let d = startOfDay(from);
  if (!includeToday) d = addDays(d, 1);
  while (out.length < count) {
    if (d.getDay() === dow) out.push(new Date(d));
    d = addDays(d, 1);
  }
  return out;
}

/** El día hábil (lunes a viernes) más cercano hacia atrás, incluido el propio día. */
export function previousWeekday(value) {
  let d = startOfDay(value);
  while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, -1);
  return d;
}
