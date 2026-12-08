// Utilidades puras compartidas por el motor (sin DOM, sin dependencias).

export function uid(prefix = 'id') {
  const time = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${time}${rand}`;
}

export function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

export function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/** Convierte un valor en lista: null/'' → [], escalar → [escalar]. */
export function asArray(value) {
  if (value == null || value === '') return [];
  return Array.isArray(value) ? value : [value];
}

/** true si el valor cuenta como "respondido" (no vacío). */
export function hasValue(value) {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  return true;
}

export function byId(list, id) {
  return (list || []).find((item) => item.id === id) || null;
}

export function groupBy(list, keyFn) {
  const out = {};
  for (const item of list || []) {
    const key = keyFn(item) ?? 'sin_dato';
    (out[key] ||= []).push(item);
  }
  return out;
}

export function sum(list, fn = (x) => x) {
  return (list || []).reduce((acc, item) => acc + (Number(fn(item)) || 0), 0);
}

export function median(numbers) {
  const sorted = (numbers || []).filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Quita acentos y pasa a minúsculas (para comparar textos). */
export function normalizeText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function firstName(fullName) {
  return String(fullName || '').trim().split(/\s+/)[0] || '';
}
