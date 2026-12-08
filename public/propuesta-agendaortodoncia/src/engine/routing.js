// Enrutamiento (síntesis §5.4): reglas en orden, gana la primera que coincide; R11 por defecto.
// Después se aplican modificadores M1–M4. Cada resultado trae una traza legible.
import { explain, evaluate } from './conditions.js';
import { visibleQuestions, factsFor, collectTags } from './flow.js';
import { computeScore, tierThresholds } from './scoring.js';
import { getSede, hasUpcomingAvailability, defaultTypeId } from './availability.js';
import { renderTemplate } from './templates.js';

/** Id de la regla de respaldo: se aplica si ninguna regla coincide. Nunca se reutiliza para reglas nuevas. */
export const FALLBACK_RULE_ID = 'R11';

const FALLBACK_RULE = {
  id: FALLBACK_RULE_ID,
  name: 'Por defecto',
  when: null,
  // Tipo de cita null = según el segmento (ver typeIdForSegment).
  action: { type: 'book', appointmentTypeId: null, priority: false, messageKey: 'default' },
};

const BOOKING_ACTIONS = new Set(['book', 'review', 'observe', 'control']);

/** ¿Es el id reservado de la regla de respaldo? */
export const isFallbackRuleId = (id) => id === FALLBACK_RULE_ID || id === 'FALLBACK';

/**
 * Id para una regla nueva: R<n> con n mayor que cualquier id R<n> existente (y que el respaldo R11).
 * Nunca devuelve R11/FALLBACK ni un id ya usado. usedIds: ids que ya no están en la lista pero quedaron en la
 * traza de leads (p. ej., lead.route.ruleId), para no reutilizarlos.
 */
export function nextRuleId(rules = [], usedIds = []) {
  const taken = new Set([...(rules || []).map((r) => String(r?.id ?? '')), ...(usedIds || []).map(String), FALLBACK_RULE_ID, 'FALLBACK']);
  const numbers = [...taken].map((id) => /^R(\d+)$/.exec(id)).filter(Boolean).map((m) => Number(m[1]));
  let n = Math.max(Number(FALLBACK_RULE_ID.slice(1)), ...numbers);
  let id;
  do {
    n += 1;
    id = `R${n}`;
  } while (taken.has(id));
  return id;
}

// Valoración que corresponde a cada segmento cuando la regla no fija el tipo de cita.
const TYPE_BY_SEGMENT = {
  nino: 'val_ortopedia',
  menor6: 'val_ortopedia',
  adolescente: 'val_ortodoncia',
  adulto: 'val_ortodoncia',
  paciente: 'control',
};
// Sin segmento (p. ej., "otro familiar" sin edad): la valoración general de ortodoncia (revisa dientes y mordida a cualquier edad).
const GENERAL_TYPE_ID = 'val_ortodoncia';

/** Tipo de cita por segmento: niño/menor de 6 → ortopedia; adolescente/adulto → ortodoncia; paciente → control. */
export function typeIdForSegment(config, segment) {
  const types = config?.appointmentTypes || [];
  const has = (id) => types.some((t) => t.id === id);
  const preferred = TYPE_BY_SEGMENT[segment];
  if (preferred && has(preferred)) return preferred;
  if (has(GENERAL_TYPE_ID)) return GENERAL_TYPE_ID;
  return defaultTypeId(config);
}

function modifierConfig(config, id) {
  const found = (config.routing?.modifiers || []).find((m) => m.id === id);
  return found || { id, name: id, enabled: true, messageKey: null };
}

/**
 * Variante de un mensaje de ruta según las respuestas: routing.messageVariants[key] = [{ when: Condition, text }]
 * (como question.textVariants). Gana la primera cuyo `when` se cumple; si ninguna, routing.messages[key].
 * P. ej., «Es importante que asista quien decide…» solo si decide otra persona.
 * @param {object} facts respuestas + segmento (factsFor). questions: preguntas visibles (para condiciones con etiquetas).
 */
export function routeMessageVariant(config, key, facts = {}, questions = []) {
  const variants = config.routing?.messageVariants?.[key];
  if (!key || !Array.isArray(variants)) return null;
  return variants.find((v) => v && v.when && typeof v.text === 'string' && v.text.trim() && evaluate(v.when, facts, questions)) || null;
}

/** Texto (sin variables) del mensaje de ruta `key` para estas respuestas. */
export function routeMessageText(config, key, answers = {}) {
  if (!key) return '';
  const variant = routeMessageVariant(config, key, factsFor(config, answers), visibleQuestions(config, answers, 'any'));
  return variant ? variant.text : config.routing?.messages?.[key] || '';
}

function messageFor(config, key, vars = {}, facts = null, questions = []) {
  const variant = facts ? routeMessageVariant(config, key, facts, questions) : null;
  const text = variant ? variant.text : config.routing?.messages?.[key] || '';
  return renderTemplate(text, vars);
}

function computeModifiers(config, facts, tags, action, score, ctx, questions = []) {
  const out = [];
  const push = (id, extra = {}) => {
    const m = modifierConfig(config, id);
    if (m.enabled === false) return;
    out.push({ id, label: m.name, message: m.messageKey ? messageFor(config, m.messageKey, extra.vars, facts, questions) : '', ...extra });
  };
  const booking = BOOKING_ACTIONS.has(action.type);

  // M1. Sede aliada sin visita con cupo en las próximas N semanas → lista de espera + alternativa propia.
  const sede = getSede(config, facts.sede);
  if (booking && sede && sede.kind === 'aliada' && config.settings?.waitlistEnabled !== false) {
    const ok = hasUpcomingAvailability(config, sede.id, { now: ctx.now, appointments: ctx.appointments, priority: action.priority });
    if (!ok) {
      const alternative = (config.sedes || []).find((s) => s.kind === 'propia' && s.active);
      push('M1', { waitlist: true, sedeId: sede.id, alternativeSedeId: alternative?.id || null, vars: { sede: sede.name } });
    }
  }
  // M2. El decisor no asistirá → se agenda igual, "pendiente de decisor". No cuenta como perfil completo.
  if (['book', 'review', 'observe'].includes(action.type) && tags.has('decisor_ausente')) {
    push('M2', { pendingDecisor: true });
  }
  // M3. Score bajo el umbral estándar → Nutrir (nunca bloquea la reserva).
  const { standard } = tierThresholds(config.scoring?.thresholds);
  if (['book', 'review', 'observe', 'orient'].includes(action.type) && score && score.total < standard) {
    push('M3', { nurture: true });
  }
  // M4. Reincidente (2+ faltas sin aviso) → confirmar por llamada; anticipo solo si está activado.
  if (booking && Number(ctx.noShows) >= 2) {
    push('M4', { confirmByCall: true, depositRequired: Boolean(config.settings?.depositsEnabled) });
  }
  return out;
}

/**
 * @param {object} score resultado de computeScore (si es null se calcula).
 * @param {object} ctx { now, appointments, noShows, slotChosen, completed, ... }
 * @returns {{ ruleId, ruleName, rule: {id,name}, action, message, trace: string[], modifiers: object[] }}
 */
export function route(config, answers = {}, score = null, ctx = {}) {
  const questions = visibleQuestions(config, answers, 'any');
  const facts = factsFor(config, answers);
  const tags = new Set(collectTags(config, answers));
  const tagLabels = config.tagLabels || {};
  const trace = [];
  let matched = null;

  for (const rule of config.routing?.rules || []) {
    if (rule.enabled === false) {
      trace.push(`– ${rule.id} · ${rule.name}: desactivada`);
      continue;
    }
    const { ok, text } = explain(rule.when, facts, questions, { tagLabels });
    trace.push(`${ok ? '✓' : '✗'} ${rule.id} · ${rule.name}: ${text}`);
    if (ok) {
      matched = rule;
      break;
    }
  }
  if (!matched) {
    matched = FALLBACK_RULE;
    trace.push(`✓ ${FALLBACK_RULE.id} · ${FALLBACK_RULE.name} (ninguna regla coincidió)`);
  }

  const action = { ...FALLBACK_RULE.action, ...matched.action };
  // Regla que agenda sin tipo de cita fijo (como el respaldo R11): el tipo sale del segmento.
  if (BOOKING_ACTIONS.has(action.type) && !action.appointmentTypeId) {
    action.appointmentTypeId = typeIdForSegment(config, facts.segment);
    action.typeBySegment = true;
  }
  const finalScore = score || computeScore(config, answers, ctx);
  const modifiers = computeModifiers(config, facts, tags, action, finalScore, ctx, questions);
  modifiers.forEach((m) => trace.push(`+ ${m.id} · ${m.label}`));

  return {
    ruleId: matched.id,
    ruleName: matched.name,
    rule: { id: matched.id, name: matched.name },
    action,
    message: messageFor(config, action.messageKey, { sede: getSede(config, facts.sede)?.name || '' }, facts, questions),
    trace,
    modifiers,
  };
}

/** Prueba una regla aislada contra unas respuestas (para el botón "probar regla" del editor). */
export function testRule(config, rule, answers = {}) {
  const questions = visibleQuestions(config, answers, 'any');
  const facts = factsFor(config, answers);
  return explain(rule.when, facts, questions, { tagLabels: config.tagLabels || {} });
}

export function hasModifier(routeResult, id) {
  return Boolean(routeResult?.modifiers?.some((m) => m.id === id));
}

/**
 * Estado inicial del lead según la ruta.
 * @param {{ booked?: boolean }} opts booked = ya tiene cita.
 */
export function initialLeadStatus(routeResult, { booked = false } = {}) {
  const type = routeResult?.action?.type;
  if (type === 'urgent') return 'urgente';
  if (type === 'refer') return 'referido';
  if (booked) return type === 'review' ? 'por_aprobar' : 'agendado';
  if (type === 'observe') return 'observacion';
  if (hasModifier(routeResult, 'M3')) return 'nutrir';
  return 'nuevo';
}

/** Forma compacta que se guarda en lead.route. */
export function toLeadRoute(routeResult) {
  if (!routeResult) return null;
  const { ruleId, ruleName, action, trace, modifiers, message } = routeResult;
  return { ruleId, ruleName, action, trace, modifiers, message };
}
