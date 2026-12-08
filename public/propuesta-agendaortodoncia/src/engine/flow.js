// Flujo de preguntas: visibilidad, siguiente pregunta, progreso y segmento.
// Lo usan igual la landing (channel 'web') y el bot (channel 'bot'). 'any' ignora el canal.
//
// Reglas de visibilidad, en orden:
//   1. canal (q.channel: 'both' | 'web' | 'bot'),
//   2. fase (q.phase: 'perfil' antes del resultado | 'cierre' después de elegir horario),
//   3. preguntas sensibles (q.sensitive) solo si answers.consent_salud === true,
//   4. q.showIf evaluado SOLO con respuestas de preguntas visibles anteriores (cascada),
//      más el hecho derivado `segment`.
import { evaluate } from './conditions.js';
import { asArray, hasValue } from './util.js';
import { SEGMENTS, RESERVED_KEYS } from './constants.js';

const FALLBACK_SEGMENT_BY_OPTION = { hijo: 'nino', adolescente: 'adolescente', yo: 'adulto', paciente: 'paciente' };

/**
 * Segmento a partir de "¿para quién?" + edad. La edad manda; "paciente actual" gana siempre.
 * Con `config`, usa option.segment de la pregunta para_quien (editable); si no, ids por defecto.
 * @returns {'nino'|'adolescente'|'adulto'|'menor6'|'paciente'|null}
 */
export function segmentFromAnswers(answers = {}, config = null) {
  const who = answers[RESERVED_KEYS.who];
  const whoQuestion = config?.questions?.find((q) => q.key === RESERVED_KEYS.who);
  const whoOption = whoQuestion?.options?.find((o) => o.id === who);
  const whoSegment = whoOption ? whoOption.segment ?? null : FALLBACK_SEGMENT_BY_OPTION[who] ?? null;
  if (whoSegment === 'paciente') return 'paciente';
  const age = hasValue(answers[RESERVED_KEYS.age]) ? Number(answers[RESERVED_KEYS.age]) : NaN;
  if (Number.isFinite(age)) {
    if (age < 6) return 'menor6';
    if (age <= 11) return 'nino';
    if (age <= 17) return 'adolescente';
    return 'adulto';
  }
  return whoSegment;
}

export function segmentLabel(segment) {
  return SEGMENTS[segment]?.label || 'Sin definir';
}

// ---------------------------------------------------------------------------
// Texto de la pregunta según el contexto (p. ej., "¿Qué edad tiene?" si la valoración es "Para mí").
//   question.textVariants = [{ when: Condition, text?, help? }] — gana la primera cuyo `when` se cumple;
//   si ninguna, question.text / question.help. Un `when` vacío se ignora (para eso está question.text).
//   `when` se evalúa con las respuestas + el hecho derivado `segment` (igual que showIf).

/** Variante de texto que aplica a estas respuestas, o null. */
export function questionVariant(question, answers = {}, config = null) {
  const variants = Array.isArray(question?.textVariants) ? question.textVariants : [];
  if (!variants.length) return null;
  const facts = { ...answers };
  if (!('segment' in facts)) facts.segment = segmentFromAnswers(answers, config);
  const questions = config?.questions || [];
  return variants.find((v) => v && v.when && evaluate(v.when, facts, questions)) || null;
}

/** Texto de la pregunta para estas respuestas. config es opcional (solo hace falta para condiciones con etiquetas). */
export function questionText(question, answers = {}, config = null) {
  const variant = questionVariant(question, answers, config);
  const text = typeof variant?.text === 'string' && variant.text.trim() ? variant.text : question?.text;
  return text || '';
}

/** Ayuda de la pregunta para estas respuestas (la variante puede traer su propia ayuda; '' la quita). */
export function questionHelp(question, answers = {}, config = null) {
  const variant = questionVariant(question, answers, config);
  if (variant && typeof variant.help === 'string') return variant.help;
  return question?.help || '';
}

/** { text, help } de una vez. */
export function questionCopy(question, answers = {}, config = null) {
  return { text: questionText(question, answers, config), help: questionHelp(question, answers, config) };
}

/** Opciones dinámicas para preguntas tipo 'sede' (sedes activas). */
export function sedeOptions(config) {
  return (config.sedes || [])
    .filter((s) => s.active)
    .map((s) => ({
      id: s.id,
      label: s.name,
      hint: [s.city, s.toConfirm ? 'por confirmar' : ''].filter(Boolean).join(' · '),
      emoji: s.kind === 'propia' ? '🏠' : '🤝',
      tags: ['sede', `sede_${s.kind}`],
      points: {},
      sedeId: s.id,
    }));
}

/** Devuelve la pregunta con `options` resueltas (para 'sede': sedes activas + opciones fijas). */
export function resolveQuestion(config, question) {
  if (question.type !== 'sede') return question;
  return { ...question, options: [...sedeOptions(config), ...(question.options || [])] };
}

export function questionByKey(config, key) {
  const q = (config.questions || []).find((x) => x.key === key);
  return q ? resolveQuestion(config, q) : null;
}

function sortedQuestions(config) {
  return [...(config.questions || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

function channelMatches(question, channel) {
  if (channel === 'any') return true;
  return !question.channel || question.channel === 'both' || question.channel === channel;
}

/**
 * Preguntas visibles (ya resueltas) para estas respuestas.
 * @param {'web'|'bot'|'any'} channel
 * @param {'perfil'|'cierre'} [phase] si se omite, todas las fases.
 */
export function visibleQuestions(config, answers = {}, channel = 'web', phase) {
  const segment = segmentFromAnswers(answers, config);
  const consent = answers[RESERVED_KEYS.healthConsent] === true;
  const visible = [];
  const seenQuestions = [];
  const seen = { segment };
  for (const raw of sortedQuestions(config)) {
    if (!channelMatches(raw, channel)) continue;
    if (raw.sensitive && !consent) continue;
    const q = resolveQuestion(config, raw);
    if (!evaluate(q.showIf, seen, seenQuestions)) continue;
    seenQuestions.push(q);
    if (q.key in answers) seen[q.key] = answers[q.key];
    if (phase && (q.phase || 'perfil') !== phase) continue;
    visible.push(q);
  }
  return visible;
}

/** Respuestas de preguntas visibles + hechos derivados (segment). Es lo que ven scoring y rutas. */
export function factsFor(config, answers = {}) {
  const facts = { segment: segmentFromAnswers(answers, config) };
  for (const q of visibleQuestions(config, answers, 'any')) {
    if (q.key in answers) facts[q.key] = answers[q.key];
  }
  return facts;
}

/** Quita respuestas de preguntas que ya no aplican (p. ej., cambió "¿para quién?"). */
export function pruneAnswers(config, answers = {}) {
  const facts = factsFor(config, answers);
  delete facts.segment;
  return facts;
}

/** ¿La respuesta es válida y completa para esta pregunta? */
export function isAnswered(question, value) {
  switch (question.type) {
    case 'consent':
      return typeof value === 'boolean';
    case 'contact':
      return Boolean(value && hasValue(value.name));
    case 'number':
      return hasValue(value) && Number.isFinite(Number(value));
    case 'multi':
      return asArray(value).length > 0;
    default:
      return hasValue(value);
  }
}

/** Visitada = tiene clave en answers y, si es obligatoria, respuesta válida. Las opcionales se saltan con ''. */
export function isVisited(question, answers = {}) {
  if (!(question.key in answers)) return false;
  return question.required ? isAnswered(question, answers[question.key]) : true;
}

/** Siguiente pregunta pendiente o null si ya no hay más (en ese canal/fase). */
export function nextQuestion(config, answers = {}, channel = 'web', phase) {
  return visibleQuestions(config, answers, channel, phase).find((q) => !isVisited(q, answers)) || null;
}

/** Progreso de la fase: { done, total, pct (0-1), index (1-based de la pregunta actual) }. */
export function progress(config, answers = {}, channel = 'web', phase) {
  const list = visibleQuestions(config, answers, channel, phase);
  const done = list.filter((q) => isVisited(q, answers)).length;
  const total = list.length;
  return { done, total, pct: total ? done / total : 1, index: Math.min(done + 1, total) };
}

export function selectedOptions(question, value) {
  const chosen = asArray(value).map(String);
  return (question.options || []).filter((o) => chosen.includes(String(o.id)));
}

/** Etiquetas (tags) de todas las opciones elegidas en preguntas visibles. */
export function collectTags(config, answers = {}) {
  const tags = new Set();
  for (const q of visibleQuestions(config, answers, 'any')) {
    for (const option of selectedOptions(q, answers[q.key])) (option.tags || []).forEach((t) => tags.add(t));
  }
  return [...tags];
}

/** Texto legible de una respuesta. */
export function answerLabel(question, value) {
  if (!question) return '';
  if (!hasValue(value) && typeof value !== 'boolean') return '—';
  switch (question.type) {
    case 'consent':
      return value === true ? 'Aceptó' : 'No aceptó';
    case 'contact': {
      const parts = [value.name, value.relation, value.whatsapp].filter(hasValue);
      return parts.join(' · ');
    }
    case 'number':
      return `${value}${question.unit ? ` ${question.unit}` : ''}`;
    case 'text':
      return String(value);
    default: {
      const labels = selectedOptions(question, value).map((o) => o.label);
      return labels.length ? labels.join(', ') : asArray(value).join(', ');
    }
  }
}

/** Resumen de respuestas visibles: [{ key, short, text, label }]. */
export function answerSummary(config, answers = {}) {
  return visibleQuestions(config, answers, 'any')
    .filter((q) => q.key in answers)
    .map((q) => ({ key: q.key, short: q.short || q.text, text: q.text, label: answerLabel(q, answers[q.key]) }));
}

// Fase obligatoria de cada pregunta reservada (el motor depende de ellas).
export const RESERVED_PHASE = {
  [RESERVED_KEYS.who]: 'perfil',
  [RESERVED_KEYS.age]: 'perfil',
  [RESERVED_KEYS.sede]: 'perfil',
  [RESERVED_KEYS.healthConsent]: 'perfil',
  [RESERVED_KEYS.decisor]: 'perfil',
  // Forma de pago después de elegir horario: primero se ve el precio y el horario.
  [RESERVED_KEYS.payment]: 'cierre',
  [RESERVED_KEYS.source]: 'cierre',
  [RESERVED_KEYS.contact]: 'cierre',
};

const RESERVED_SET = new Set(Object.values(RESERVED_KEYS));
export const isReservedKey = (key) => RESERVED_SET.has(key);

/**
 * Revisa que la configuración de preguntas no rompa el flujo:
 * - el consentimiento de salud no puede ser sensible (pediría consentimiento para preguntar por el consentimiento);
 * - las preguntas reservadas deben existir, verse en la landing (canal web o ambos), no ser sensibles y estar en su fase.
 * @returns {Array<{ key, message }>} vacío si todo está bien.
 */
export function validateConfig(config) {
  const errors = [];
  const questions = config?.questions || [];
  for (const [key, phase] of Object.entries(RESERVED_PHASE)) {
    const q = questions.find((x) => x.key === key);
    if (!q) {
      if (key !== RESERVED_KEYS.decisor && key !== RESERVED_KEYS.payment) errors.push({ key, message: `Falta la pregunta reservada «${key}».` });
      continue;
    }
    if (q.sensitive) {
      errors.push({
        key,
        message: key === RESERVED_KEYS.healthConsent
          ? 'El consentimiento de salud no puede ser sensible: nunca se mostraría.'
          : `La pregunta «${key}» es reservada y no puede ser sensible.`,
      });
    }
    if (q.channel && q.channel !== 'both' && q.channel !== 'web') errors.push({ key, message: `La pregunta «${key}» debe verse en la landing (canal web o ambos).` });
    if ((q.phase || 'perfil') !== phase) errors.push({ key, message: `La pregunta «${key}» debe ir en la fase «${phase}».` });
  }
  return errors;
}
