// Formateadores es-MX (Intl). Puros: sirven en el navegador y en Node.
import { toDate, daysBetween, MINUTE, HOUR } from './dates.js';

const LOCALE = 'es-MX';
const cache = new Map();

function formatter(key, factory) {
  if (!cache.has(key)) cache.set(key, factory());
  return cache.get(key);
}

/** Fecha válida o null (Intl lanza RangeError con fechas inválidas: los formateadores devuelven ''). */
function validDate(value) {
  if (value == null || value === '') return null;
  const d = toDate(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 400 → "$400"; null → "". */
export function fmtMoney(amount) {
  if (amount == null || amount === '' || !Number.isFinite(Number(amount))) return '';
  return formatter('money', () =>
    new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }),
  ).format(Number(amount));
}

/** (18000, 32000) → "$18,000 – $32,000"; con un solo valor: "Desde $18,000". */
export function fmtMoneyRange(from, to) {
  const a = fmtMoney(from);
  const b = fmtMoney(to);
  if (a && b && Number(from) !== Number(to)) return `${a} – ${b}`;
  if (a) return `Desde ${a}`;
  return b;
}

/** "sábado 12 de diciembre" */
export function fmtDateLong(value) {
  const date = validDate(value);
  if (!date) return '';
  const parts = formatter('dateLong', () =>
    new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }),
  ).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('weekday')} ${get('day')} de ${get('month')}`;
}

/** "sáb 12 dic" */
export function fmtDateShort(value) {
  const date = validDate(value);
  if (!date) return '';
  const parts = formatter('dateShort', () =>
    new Intl.DateTimeFormat(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' }),
  ).formatToParts(date);
  const get = (type) => (parts.find((p) => p.type === type)?.value || '').replace('.', '');
  return `${get('weekday')} ${get('day')} ${get('month')}`.trim();
}

/** "12/12/2026" */
export function fmtDateNumeric(value) {
  const date = validDate(value);
  if (!date) return '';
  return formatter('dateNum', () =>
    new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: '2-digit', year: 'numeric' }),
  ).format(date);
}

/** "10:30 a.m." */
export function fmtTime(value) {
  const date = validDate(value);
  if (!date) return '';
  return formatter('time', () =>
    new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit', hour12: true }),
  )
    .format(date)
    .replace(/ | /g, ' ');
}

/** "sábado 12 de diciembre, 10:30 a.m." */
export function fmtDateTime(value) {
  if (!validDate(value)) return '';
  return `${fmtDateLong(value)}, ${fmtTime(value)}`;
}

/** "hoy", "mañana", "ayer", "en 3 días", "hace 5 días". */
export function fmtDayDistance(value, now = new Date()) {
  const diff = daysBetween(now, value);
  if (diff === 0) return 'hoy';
  if (diff === 1) return 'mañana';
  if (diff === -1) return 'ayer';
  if (diff > 1) return `en ${diff} días`;
  return `hace ${-diff} días`;
}

/** "hace 5 min", "hace 2 h", "hace 3 días", "en 20 min". */
export function fmtRelative(value, now = new Date()) {
  const ms = toDate(value).getTime() - toDate(now).getTime();
  const abs = Math.abs(ms);
  const future = ms > 0;
  let text;
  if (abs < MINUTE) return future ? 'en unos segundos' : 'hace un momento';
  if (abs < HOUR) text = `${Math.round(abs / MINUTE)} min`;
  else if (abs < 24 * HOUR) text = `${Math.round(abs / HOUR)} h`;
  else {
    const days = Math.round(abs / (24 * HOUR));
    text = `${days} ${days === 1 ? 'día' : 'días'}`;
  }
  return future ? `en ${text}` : `hace ${text}`;
}

/** Segundos → "12 s", "4 min", "2 h 5 min". */
export function fmtDuration(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Solo dígitos. "618 164 1412" → "6181641412". */
export function digitsOnly(phone) {
  return String(phone || '').replace(/\D/g, '');
}

/**
 * Clave de comparación de un celular de México: 10 dígitos, sin lada de país (+52 / +521), espacios ni guiones.
 * "+52 1 618 555 0101", "52 618-555-0101" y "618 555 0101" → "6185550101". Vacío si no hay dígitos.
 */
export function normalizePhoneMX(phone) {
  let d = digitsOnly(phone);
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return d.length > 10 ? d.slice(-10) : d;
}

/** ¿Es el mismo celular? (compara la clave de 10 dígitos; un número vacío nunca coincide). */
export function samePhone(a, b) {
  const ka = normalizePhoneMX(a);
  return ka.length >= 7 && ka === normalizePhoneMX(b);
}

/** "526181641412" o "6181641412" → "618 164 1412". */
export function fmtPhone(phone) {
  let d = digitsOnly(phone);
  if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  if (d.length !== 10) return String(phone || '');
  return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
}

/** Enlace wa.me con texto precargado. Agrega lada 52 si el número es de 10 dígitos. */
export function waLink(phone, text = '') {
  let d = digitsOnly(phone);
  if (d.length === 10) d = `52${d}`;
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${d}${query}`;
}

export function pluralize(n, singular, plural = `${singular}s`) {
  return `${n} ${n === 1 ? singular : plural}`;
}

export function pct(value, digits = 0) {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

export function capitalize(text) {
  const s = String(text || '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
