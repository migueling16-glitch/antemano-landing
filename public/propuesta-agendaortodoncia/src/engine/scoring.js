// Lead scoring 0-100 (síntesis §5.3). Puntaje oculto al paciente; sirve para ordenar y repartir cupos.
//
// Cómo se calcula cada dimensión (config.scoring.dimensions):
//   - Por pregunta visible se toma la opción elegida con más puntos en esa dimensión (option.points[dim]).
//   - Entre preguntas se suman. Al final cada dimensión se topa a su `max`.
//   - 'intent' (intención) sale del contexto: eligió horario / completó sin horario / solo precio / curiosidad,
//     + bono por fecha límite (ctx.deadline o etiqueta 'deadline'), sin pasar el tope.
//   - 'logistics': las sedes reales valen withDate si hay fecha con cupo dentro de waitlistWeeks
//     (o ya eligió horario) y withoutDate si no; "Otra ciudad" trae sus propios puntos.
//   - 'decisor': puntos de la opción + bono si confirmó la cita (ctx.confirmed), salvo decisor ausente.
import { visibleQuestions, selectedOptions, collectTags } from './flow.js';
import { hasUpcomingAvailability, getSede } from './availability.js';
import { clamp, hasValue } from './util.js';
import { SCORE_DIMENSIONS as D } from './constants.js';

const finiteOr = (value, fallback) => (value !== '' && value != null && Number.isFinite(Number(value)) ? Number(value) : fallback);

/** Umbrales efectivos (70 / 40 si faltan). Única fuente para tierFor y el modificador M3. */
export function tierThresholds(thresholds = {}) {
  return { priority: finiteOr(thresholds?.priority, 70), standard: finiteOr(thresholds?.standard, 40) };
}

/** 'prioridad' | 'estandar' | 'nutrir' */
export function tierFor(total, thresholds) {
  const t = tierThresholds(thresholds);
  if (total >= t.priority) return 'prioridad';
  if (total >= t.standard) return 'estandar';
  return 'nutrir';
}

function intentPoints(intent, ctx) {
  if (ctx.slotChosen) return [intent.slotChosen, 'Eligió horario'];
  if (ctx.completed) return [intent.completedNoSlot, 'Respondió todo, sin elegir horario'];
  if (ctx.priceOnly) return [intent.priceOnly, 'Solo preguntó precio'];
  return [intent.curiosity, 'Curiosidad o perfil incompleto'];
}

/**
 * @param {object} ctx { slotChosen, completed, priceOnly, confirmed, deadline, now, appointments }
 * @returns {{ total: number, tier: string, breakdown: Array<{ dim, label, points, max, reason }> }}
 */
export function computeScore(config, answers = {}, ctx = {}) {
  const sc = config.scoring;
  const dims = sc.dimensions || [];
  const raw = Object.fromEntries(dims.map((d) => [d.id, { points: 0, reasons: [] }]));
  const add = (dim, points, reason) => {
    if (!raw[dim] || !points) return;
    raw[dim].points += points;
    raw[dim].reasons.push(`${reason} (+${points})`);
  };
  const tags = new Set(collectTags(config, answers));

  for (const q of visibleQuestions(config, answers, 'any')) {
    const value = answers[q.key];
    if (!hasValue(value)) continue;
    if (q.type === 'sede') {
      const sede = getSede(config, value);
      if (sede) {
        const ok = ctx.slotChosen || hasUpcomingAvailability(config, sede.id, { now: ctx.now, appointments: ctx.appointments });
        const points = ok ? sc.logistics?.withDate ?? 20 : sc.logistics?.withoutDate ?? 12;
        add(D.logistics, points, `${sede.name}: ${ok ? 'con fecha y cupo próximos' : 'sin fecha próxima publicada'}`);
        continue;
      }
    }
    const chosen = selectedOptions(q, value);
    for (const d of dims) {
      let best = null;
      for (const option of chosen) {
        const p = Number(option.points?.[d.id]) || 0;
        if (p > 0 && (!best || p > best.points)) best = { points: p, label: option.label };
      }
      if (best) add(d.id, best.points, best.label);
    }
  }

  if (raw[D.intent] && sc.intent) {
    const [points, reason] = intentPoints(sc.intent, ctx);
    add(D.intent, points, reason);
    if (ctx.deadline || tags.has('deadline')) add(D.intent, sc.intent.deadlineBonus, 'Fecha límite declarada');
  }
  if (raw[D.decisor] && ctx.confirmed && !tags.has('decisor_ausente')) {
    add(D.decisor, sc.decisorConfirmBonus ?? 5, 'Confirmó la cita');
  }

  const breakdown = dims.map((d) => ({
    dim: d.id,
    label: d.label,
    points: clamp(raw[d.id].points, 0, Number(d.max) || 0),
    max: Number(d.max) || 0,
    reason: raw[d.id].reasons.join(' · ') || 'Sin datos',
  }));
  const total = clamp(Math.round(breakdown.reduce((acc, b) => acc + b.points, 0)), 0, 100);
  return { total, tier: tierFor(total, sc.thresholds), breakdown };
}
