// Simulación del seguimiento por abandono (síntesis §5.5): a quien empezó a agendar y dejó de responder se le
// escriben como máximo 3 mensajes (1 h, día 2 y día 7) en 14 días. Qué se envía lo decide el motor (followUpPlan):
// sin aviso de privacidad aceptado no se le escribe; las plantillas de marketing solo con su permiso; tras BAJA o
// con una cita activa, nada. Cualquier respuesta del paciente detiene la secuencia.
// Puro: sin DOM ni vendor; los cambios al store pasan por env.actions.
import { followUpPlan, renderTemplate, templateVars, reminderStatusLabel, byId, toDate, FOLLOW_UP_LIMITS } from '../engine/index.js';
import { COPY } from './copy.js';
import { draft, note, ask, templateButtons } from './chat.js';

/** ¿Hay un seguimiento por abandono en curso en esta conversación? */
export const followUpRunning = (conv) => Boolean(conv?.followUp && !conv.followUp.done);

/** Momento del paso para el chat: "1 h después", "Día 2", "Día 7". */
export const followUpWhen = (trigger) => COPY.followUpWhen[trigger] || trigger;

/** Por qué no se envía un paso (status omitido_* del motor), en lenguaje del consultorio. */
export const followUpReason = (status) => COPY.followUpReasons[status] || reminderStatusLabel(status);

const later = (a, b) => (b && toDate(b) > toDate(a) ? b : a);

/**
 * Tope vigente (config.messaging.followUp), nunca mayor que el de la síntesis: 3 mensajes en 14 días.
 * Mismo criterio que el motor (followUpPlan); aquí solo se usa para los textos.
 */
export function followUpLimits(config) {
  const custom = config?.messaging?.followUp || {};
  const max = Number(custom.maxContacts);
  const days = Number(custom.windowDays);
  return {
    maxContacts: Number.isFinite(max) && max >= 0 ? Math.min(max, FOLLOW_UP_LIMITS.maxContacts) : FOLLOW_UP_LIMITS.maxContacts,
    windowDays: Number.isFinite(days) && days > 0 ? Math.min(days, FOLLOW_UP_LIMITS.windowDays) : FOLLOW_UP_LIMITS.windowDays,
  };
}

function finishFollowUp(c, env) {
  const fu = c.followUp;
  const { maxContacts, windowDays } = followUpLimits(env.getState().config);
  fu.done = true;
  fu.waiting = false;
  note(c, env, COPY.followUpEnd(fu.sent, maxContacts, windowDays), { tone: 'sim' });
}

/** Envía pasos hasta llegar a uno que espera respuesta (muta la copia `c`). */
export function runFollowUp(c, env) {
  const fu = c.followUp;
  while (fu && !fu.done && fu.index < fu.steps.length) {
    const { config, leads, appointments } = env.getState();
    const step = fu.steps[fu.index];
    fu.index += 1;
    const template = byId(config.messaging?.templates, step.templateId);
    const name = template?.name || step.templateId;
    const when = followUpWhen(step.trigger);
    const at = later(step.at, c.clock);

    if (step.status) {
      fu.results = { ...fu.results, [step.trigger]: step.status };
      note(c, env, COPY.followUpSkipped(when, name, followUpReason(step.status)), { at, tone: 'sim' });
      continue;
    }
    if (!template || template.enabled === false) continue;

    const lead = (fu.leadId && byId(leads, fu.leadId)) || fu.lead;
    const vars = templateVars(config, { lead, sedeId: fu.sedeId, now: toDate(at), appointments });
    const buttons = templateButtons(template);
    note(c, env, COPY.followUpStep(when, name, step.category === 'marketing'), { at, tone: 'sim', icon: 'bell' });
    ask(
      c,
      env,
      renderTemplate(template.body, vars),
      { buttons, at },
      { type: 'followup', trigger: step.trigger, yes: buttons.find((b) => b.id === 'book')?.id },
    );
    fu.results = { ...fu.results, [step.trigger]: 'enviado' };
    fu.sent += 1;
    fu.waiting = true;
    if (fu.leadId) env.actions.addLeadNote?.(fu.leadId, COPY.noteFollowUpSent(when, name));
    return c;
  }
  if (fu && !fu.done) finishFollowUp(c, env);
  return c;
}

/**
 * Arranca el seguimiento sobre una copia ya en edición.
 * @param {{ lead: object, leadId?: string|null, sedeId?: string|null }} data
 *   lead: el del store o la vista previa de la conversación (consents, contact, sedeId, appointmentId).
 *   sedeId: sede para {{sede}} y {{proxima_fecha}} (la del lead o la propia si no eligió).
 */
export function beginFollowUp(c, env, { lead, leadId = null, sedeId = null }) {
  const { config, appointments } = env.getState();
  // El reloj del seguimiento empieza cuando dejó de responder (el último mensaje del chat).
  const abandonAt = toDate(c.clock || env.now).toISOString();
  const privacy = Boolean(lead?.consents?.privacy);
  const steps = followUpPlan({ ...lead, createdAt: abandonAt }, config, { appointments, includeSkipped: true });
  c.followUp = {
    leadId,
    sedeId,
    // Solo lo necesario para {{tutor}} y {{paciente}} si el lead no está en el store.
    lead: { contact: { name: lead?.contact?.name || '' }, patient: { name: lead?.patient?.name || '' }, sedeId },
    abandonAt,
    privacy,
    steps,
    index: 0,
    results: {},
    sent: 0,
    waiting: false,
    done: false,
    stoppedBy: null,
  };
  const { maxContacts, windowDays } = followUpLimits(config);
  note(c, env, COPY.followUpStart(maxContacts, windowDays), { tone: 'sim' });

  if (!privacy) {
    note(c, env, COPY.followUpNoPrivacy, { tone: 'sim' });
    c.followUp.done = true;
    return c;
  }
  if (steps.length && steps.every((s) => s.status)) {
    // Nada que enviar (BAJA, ya agendó, sin permiso de marketing): un solo aviso con el motivo.
    const reasons = [...new Set(steps.map((s) => followUpReason(s.status)))].join('. ');
    c.followUp.results = Object.fromEntries(steps.map((s) => [s.trigger, s.status]));
    c.followUp.index = steps.length;
    note(c, env, COPY.followUpNone(reasons), { tone: 'sim' });
    c.followUp.done = true;
    return c;
  }
  return runFollowUp(c, env);
}

/** Botón "Avanzar sin responder" durante el seguimiento: el paciente no contesta y sale el siguiente mensaje. */
export function advanceFollowUpSim(conv, env) {
  if (!followUpRunning(conv)) return conv;
  const c = draft(conv);
  if (c.followUp.waiting) note(c, env, COPY.followUpNoAnswer, { tone: 'sim' });
  c.followUp.waiting = false;
  return runFollowUp(c, env);
}

/**
 * El paciente respondió (o pidió BAJA): se detiene la secuencia (muta la copia `c`).
 * El mensaje que contestó queda "Respondió"; los que faltaban, "Cancelado" (u "Omitido: pidió BAJA").
 * @param {'respondido'|'baja'} reason
 */
export function stopFollowUp(c, env, reason = 'respondido') {
  const fu = c.followUp;
  if (!fu || fu.done) return;
  const results = { ...fu.results };
  const current = fu.waiting ? fu.steps[fu.index - 1] : null;
  if (current) results[current.trigger] = 'respondido';
  for (const step of fu.steps.slice(fu.index)) {
    results[step.trigger] = step.status || (reason === 'baja' ? 'omitido_baja' : 'cancelado');
  }
  c.followUp = { ...fu, results, index: fu.steps.length, waiting: false, done: true, stoppedBy: reason };
  note(c, env, reason === 'baja' ? COPY.followUpStoppedOptOut : COPY.followUpStopped, { tone: 'sim' });
}
