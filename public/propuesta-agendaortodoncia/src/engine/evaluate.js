// Evaluación completa de un lead: segmento + score + ruta con el mismo contexto.
import { computeScore } from './scoring.js';
import { route } from './routing.js';
import { segmentFromAnswers } from './flow.js';

/**
 * @param {object} ctx { slotChosen, completed, priceOnly, confirmed, deadline, now, appointments, noShows }
 * @returns {{ segment, score, route }}
 */
export function evaluateLead(config, answers = {}, ctx = {}) {
  const score = computeScore(config, answers, ctx);
  return { segment: segmentFromAnswers(answers, config), score, route: route(config, answers, score, ctx) };
}
