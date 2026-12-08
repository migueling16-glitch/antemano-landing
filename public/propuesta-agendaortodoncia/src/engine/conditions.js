// Evaluador de condiciones (showIf de preguntas y `when` de reglas de ruta).
//
// Condition = { all: [Condition] } | { any: [Condition] } | { q, op, value }
//   q: clave de respuesta ('para_quien', 'edad', ...), 'segment' (derivado) o '*' (cualquier pregunta, solo para tag/ntag)
//   op: eq | neq | in | nin | gte | lte | answered | tag | ntag
//   - eq/neq con respuestas múltiples: "la lista incluye el valor".
//   - in/nin: alguna opción elegida ∈ value (lista).
//   - tag/ntag: alguna (ninguna) opción elegida tiene la etiqueta `value`.
//   - {all: []} es verdadero; {any: []} es falso; null/undefined es verdadero.
import { asArray, hasValue } from './util.js';
import { SEGMENTS, CONDITION_OPS } from './constants.js';

export function evaluate(condition, answers = {}, questions = []) {
  if (!condition) return true;
  if (Array.isArray(condition.all)) return condition.all.every((c) => evaluate(c, answers, questions));
  if (Array.isArray(condition.any)) return condition.any.some((c) => evaluate(c, answers, questions));
  return evaluateLeaf(condition, answers, questions);
}

function matchesValue(answer, value) {
  if (Array.isArray(answer)) return answer.some((a) => String(a) === String(value));
  if (answer == null || value == null) return answer === value;
  return answer === value || String(answer) === String(value);
}

/** Opciones elegidas (en preguntas con `options`) que tienen la etiqueta `tag`. */
export function optionsWithTag(qKey, tag, answers = {}, questions = []) {
  const scope = !qKey || qKey === '*' ? questions : questions.filter((q) => q.key === qKey);
  const hits = [];
  for (const q of scope) {
    const chosen = asArray(answers[q.key]).map(String);
    if (!chosen.length || !q.options) continue;
    for (const option of q.options) {
      if (chosen.includes(String(option.id)) && (option.tags || []).includes(tag)) hits.push(option);
    }
  }
  return hits;
}

function evaluateLeaf({ q, op, value }, answers, questions) {
  if (op === 'tag' || op === 'ntag') {
    const found = optionsWithTag(q, value, answers, questions).length > 0;
    return op === 'tag' ? found : !found;
  }
  const answer = answers[q];
  switch (op) {
    case 'answered':
      return hasValue(answer) === (value === undefined ? true : Boolean(value));
    case 'eq':
      return matchesValue(answer, value);
    case 'neq':
      return !matchesValue(answer, value);
    case 'in':
      return asArray(answer).some((a) => asArray(value).some((v) => String(v) === String(a)));
    case 'nin':
      return !asArray(answer).some((a) => asArray(value).some((v) => String(v) === String(a)));
    case 'gte':
      return hasValue(answer) && Number(answer) >= Number(value);
    case 'lte':
      return hasValue(answer) && Number(answer) <= Number(value);
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Explicación legible (para la traza de ruta y el editor de reglas).

function questionLabel(qKey, questions) {
  if (qKey === 'segment') return 'Segmento';
  if (!qKey || qKey === '*') return 'Respuestas';
  const q = questions.find((x) => x.key === qKey);
  return q ? q.short || q.text : qKey;
}

function valueLabel(qKey, value, questions) {
  if (qKey === 'segment') return SEGMENTS[value]?.short || String(value);
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  const q = questions.find((x) => x.key === qKey);
  const option = q?.options?.find((o) => String(o.id) === String(value));
  return option ? option.label : String(value);
}

function listLabel(qKey, values, questions) {
  return asArray(values).map((v) => valueLabel(qKey, v, questions)).join(', ');
}

/**
 * Explica una condición contra unas respuestas.
 * @returns {{ ok: boolean, text: string }}
 */
export function explain(condition, answers = {}, questions = [], { tagLabels = {} } = {}) {
  if (!condition) return { ok: true, text: 'siempre aplica' };
  if (Array.isArray(condition.all) || Array.isArray(condition.any)) {
    const isAll = Array.isArray(condition.all);
    const children = (isAll ? condition.all : condition.any).map((c) => explain(c, answers, questions, { tagLabels }));
    const ok = isAll ? children.every((c) => c.ok) : children.some((c) => c.ok);
    const body = children.map((c) => `${c.ok ? '✓' : '✗'} ${c.text}`).join('; ');
    return { ok, text: isAll ? body : `alguna de: ${body}` };
  }
  const ok = evaluate(condition, answers, questions);
  return { ok, text: describeLeaf(condition, answers, questions, tagLabels, ok) };
}

function describeLeaf(cond, answers, questions, tagLabels, ok) {
  const { q, op, value } = cond;
  const label = questionLabel(q, questions);
  if (op === 'tag' || op === 'ntag') {
    const tag = tagLabels[value] || value;
    const hits = optionsWithTag(q, value, answers, questions).map((o) => o.label);
    const where = q && q !== '*' ? ` en «${label}»` : '';
    if (op === 'tag') return hits.length ? `tiene «${tag}»${where} (${hits.join(', ')})` : `ninguna respuesta con «${tag}»${where}`;
    return hits.length ? `tiene «${tag}»${where} (${hits.join(', ')})` : `sin «${tag}»${where}`;
  }
  const actual = hasValue(answers[q]) ? listLabel(q, answers[q], questions) : 'sin respuesta';
  const opLabel = CONDITION_OPS[op]?.label || op;
  if (op === 'answered') return `${label} ${value === false ? 'sin responder' : 'respondida'}`;
  const expected = op === 'in' || op === 'nin' ? listLabel(q, value, questions) : valueLabel(q, value, questions);
  const base = `${label} ${opLabel} ${expected}`;
  return ok ? `${base} (${actual})` : `${base} — respondió: ${actual}`;
}

/** Recorre una condición y devuelve las hojas (útil para editores). */
export function leaves(condition) {
  if (!condition) return [];
  if (Array.isArray(condition.all)) return condition.all.flatMap(leaves);
  if (Array.isArray(condition.any)) return condition.any.flatMap(leaves);
  return [condition];
}

/** ¿La condición se cumple siempre? (null, o un grupo «todas» vacío o hecho solo de grupos así). */
export function isAlwaysTrue(condition) {
  if (!condition) return true;
  if (Array.isArray(condition.all)) return condition.all.every(isAlwaysTrue);
  if (Array.isArray(condition.any)) return condition.any.some(isAlwaysTrue);
  return false;
}

/** ¿La condición no se cumple nunca por su forma? (un grupo «alguna» vacío, o un «todas» que contiene uno). */
export function isNeverTrue(condition) {
  if (!condition) return false;
  if (Array.isArray(condition.any)) return condition.any.length === 0 || condition.any.every(isNeverTrue);
  if (Array.isArray(condition.all)) return condition.all.some(isNeverTrue);
  return false;
}

/**
 * Forma limpia para guardar: quita grupos «todas» vacíos anidados y, si arriba no queda ninguna condición,
 * devuelve null («Siempre»). Un grupo «alguna» vacío se conserva para que el editor avise.
 */
export function normalizeCondition(condition) {
  if (!condition) return null;
  if (Array.isArray(condition.all)) {
    const items = condition.all.map(normalizeCondition).filter((c) => c !== null);
    return items.length ? { all: items } : null;
  }
  if (Array.isArray(condition.any)) return { any: condition.any.map((c) => normalizeCondition(c) ?? { all: [] }) };
  return condition;
}
