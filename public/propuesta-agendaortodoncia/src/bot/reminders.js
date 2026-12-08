// Simulación de la cadena de recordatorios (síntesis §5.5): avanza el reloj del chat y envía cada
// plantilla de config.messaging en el momento que calcula reminderPlan (72 h → 48 h si se agendó tarde,
// 24 h solo si no confirmó, 3 h con cómo llegar). Responder «Confirmo» confirma la cita en el store.
// Puro: sin DOM ni vendor; los cambios al store pasan por env.actions.
import { reminderPlan, renderTemplate, templateVars, byId, toDate, HOUR } from '../engine/index.js';
import { COPY } from './copy.js';
import { draft, say, note, ask, templateButtons } from './chat.js';

const SIMULABLE = new Set(['pendiente', 'por_aprobar', 'confirmada']);
export const CONFIRMED = new Set(['confirmada', 'asistio']);

export function findAppointment(env, id) {
  return id ? byId(env.getState().appointments, id) : null;
}

/** ¿Se puede simular? Cita activa y futura. */
export function canSimulateReminders(appointment, now = new Date()) {
  return Boolean(appointment && SIMULABLE.has(appointment.status) && toDate(appointment.start) > toDate(now));
}

/** Pasos de la simulación: aprobación del doctor (si aplica) + recordatorios después del de "al agendar". */
export function simulationSteps(config, appointment) {
  const steps = appointment.status === 'por_aprobar' ? [{ kind: 'approval' }] : [];
  for (const r of reminderPlan(appointment, config)) {
    if (r.trigger !== 'on_book') steps.push({ kind: 'reminder', ...r });
  }
  return steps;
}

const later = (a, b) => (b && toDate(b) > toDate(a) ? b : a);
const hoursBefore = (at, start) => `${Math.round((toDate(start) - toDate(at)) / HOUR)} h antes de la cita`;

function varsAt(env, appointment, at) {
  const { config, appointments, leads } = env.getState();
  const lead = byId(leads, appointment.leadId);
  return templateVars(config, { lead, appointment, now: toDate(at || env.now), appointments });
}

function finish(c, env) {
  const appt = findAppointment(env, c.sim.appointmentId);
  c.sim.done = true;
  c.sim.waiting = false;
  note(c, env, appt && CONFIRMED.has(appt.status) ? COPY.simEndConfirmed : COPY.simEndUnconfirmed, { tone: 'sim' });
}

/** Procesa pasos hasta llegar a un recordatorio que espera respuesta (muta la copia `c`). */
export function runSim(c, env) {
  const sim = c.sim;
  while (sim && !sim.done && sim.index < sim.steps.length) {
    const { config } = env.getState();
    const appt = findAppointment(env, sim.appointmentId);
    if (!appt || appt.status === 'cancelada') break;
    const step = sim.steps[sim.index];
    sim.index += 1;

    if (step.kind === 'approval') {
      if (appt.status === 'por_aprobar') {
        note(c, env, COPY.simApproval, { tone: 'sim' });
        env.actions.approveAppointment(appt.id);
        say(c, env, COPY.approved(varsAt(env, findAppointment(env, appt.id))));
      }
      continue;
    }

    const template = byId(config.messaging?.templates, step.templateId);
    if (!template || template.enabled === false) continue;
    const at = later(step.at, c.clock);
    const when = hoursBefore(step.at, appt.start);
    if (step.onlyIfUnconfirmed && CONFIRMED.has(appt.status)) {
      note(c, env, COPY.simSkipped(when), { at, tone: 'sim' });
      continue;
    }
    note(c, env, COPY.simStep(when, template.name), { at, tone: 'sim', icon: 'bell' });
    ask(
      c,
      env,
      renderTemplate(template.body, varsAt(env, appt, at)),
      { buttons: templateButtons(template), at },
      { type: 'reminder', trigger: step.trigger, yes: 'confirm' },
    );
    env.actions.markReminderSent?.(appt.id, step.templateId, { simulated: true });
    sim.sent = [...(sim.sent || []), step.trigger];
    sim.waiting = true;
    return c;
  }
  if (sim && !sim.done) finish(c, env);
  return c;
}

/** Arranca la simulación sobre una copia ya en edición. */
export function beginSim(c, env, appointment) {
  const { config } = env.getState();
  c.sim = { appointmentId: appointment.id, steps: simulationSteps(config, appointment), index: 0, sent: [], waiting: false, done: false };
  note(c, env, COPY.simStart, { tone: 'sim' });
  return runSim(c, env);
}

/** Botón "Simular recordatorios". */
export function startReminderSim(conv, env) {
  const appt = findAppointment(env, conv.appointmentId);
  if (!canSimulateReminders(appt, env.now)) return conv;
  return beginSim(draft(conv), env, appt);
}

/** Botón "Avanzar sin responder": el paciente no contesta y sigue el siguiente recordatorio. */
export function advanceReminderSim(conv, env) {
  if (!conv.sim || conv.sim.done) return conv;
  const c = draft(conv);
  if (c.sim.waiting) note(c, env, COPY.simNoAnswer, { tone: 'sim' });
  c.sim.waiting = false;
  return runSim(c, env);
}

/** Después de que el paciente responde a un recordatorio, sigue la cadena (muta `c`). */
export function continueSim(c, env) {
  if (c.sim && !c.sim.done && c.sim.waiting) {
    c.sim.waiting = false;
    runSim(c, env);
  }
  return c;
}

export function stopSim(c, env, text) {
  if (!c.sim || c.sim.done) return;
  note(c, env, text, { tone: 'sim' });
  c.sim.done = true;
  c.sim.waiting = false;
}
