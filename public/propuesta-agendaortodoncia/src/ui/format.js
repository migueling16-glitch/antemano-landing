// Formateadores es-MX para la UI (re-exporta los del motor para que todo formatee igual).
export {
  fmtMoney, fmtMoneyRange, fmtDateLong, fmtDateShort, fmtDateNumeric, fmtTime, fmtDateTime,
  fmtDayDistance, fmtRelative, fmtDuration, fmtPhone, waLink, digitsOnly, pluralize, pct, capitalize,
} from '../engine/format.js';
export { toISODate, toDate, addDays, isSameDay, daysBetween, timeOf } from '../engine/dates.js';

/** Iniciales para avatares: "Jesús Rodríguez Ibarra" → "JR"; "Dr. Jesús Ibarra" → "JI". */
export function initials(name) {
  const words = String(name || '')
    .replace(/^(dr|dra|lic|ing)\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  const second = words.length > 2 ? words[1] : words.length > 1 ? words[words.length - 1] : '';
  return ((words[0]?.[0] || '') + (second?.[0] || '')).toUpperCase() || '?';
}
