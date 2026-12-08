// Navegación del flujo de agendado (#/agendar), sin DOM ni vendor: qué pantalla se ve, qué clave lleva en la URL
// (?paso=<clave>; las sensibles como ?paso=caso-N), a qué pantalla regresa el botón Atrás del navegador y el progreso
// por fases.
// Es puro (solo motor), así que se puede probar en Node.
import { visibleQuestions, isVisited, RESERVED_KEYS } from '../engine/index.js';

/** Claves de las pantallas que no son preguntas. Las preguntas usan su propia clave (q.key). */
export const RESULT_STEP = 'resultado';
export const REVIEW_STEP = 'revision';

/**
 * Vista actual a partir del estado del flujo.
 * @returns {{ stage: 'perfil'|'cierre', list: object[], current: object|null, view: 'question'|'result'|'review', index: number }}
 */
export function deriveView(config, s) {
  const perfil = visibleQuestions(config, s.answers, 'web', 'perfil');
  const pending = perfil.some((q) => !isVisited(q, s.answers));
  const stage = s.stage === 'cierre' && s.intent && !pending ? 'cierre' : 'perfil';
  const list = stage === 'perfil' ? perfil : visibleQuestions(config, s.answers, 'web', 'cierre');
  const current = (s.cursor && list.find((q) => q.key === s.cursor)) || list.find((q) => !isVisited(q, s.answers)) || null;
  const view = current ? 'question' : stage === 'perfil' ? 'result' : 'review';
  const index = current ? list.indexOf(current) : -1;
  // Cuántas pantallas quedan contando como si autorizara el consentimiento de salud (que abre las preguntas del caso):
  // así el «Faltan N» no sube al contestarlo; si no autoriza, solo baja.
  let ahead = current ? list.length - index : 0;
  const consentKey = RESERVED_KEYS.healthConsent;
  if (current && stage === 'perfil' && !(consentKey in (s.answers || {}))) {
    const projected = visibleQuestions(config, { ...s.answers, [consentKey]: true }, 'web', 'perfil');
    const at = projected.findIndex((q) => q.key === current.key);
    if (at >= 0) ahead = projected.length - at;
  }
  return { stage, list, current, view, index, ahead };
}

/** Prefijo de las pantallas sensibles en la URL: ?paso=caso-1, caso-2… (nunca la clave de una pregunta de salud). */
export const CASE_STEP = 'caso';
const CASE_RE = /^caso-(\d+)$/;

/** Preguntas sensibles visibles de una lista, en orden (para numerar caso-1, caso-2…). */
const sensitiveOf = (list) => (list || []).filter((q) => q.sensitive);

/**
 * Clave de la pantalla para la URL: la clave de la pregunta, 'resultado' o 'revision'. Las preguntas sensibles van
 * como «caso-N» (N-ésima pregunta sensible visible): la URL, el historial y la analítica no delatan de qué trata.
 */
export function stepKey(view) {
  if (view.view === 'question') {
    const q = view.current;
    if (q?.sensitive) return `${CASE_STEP}-${sensitiveOf(view.list).indexOf(q) + 1}`;
    return q.key;
  }
  return view.view === 'result' ? RESULT_STEP : REVIEW_STEP;
}

/** ¿La clave de paso es de una pantalla sensible (caso-N)? */
export const isCaseStep = (paso) => CASE_RE.test(String(paso || ''));

/**
 * Estado que muestra la pantalla `paso` sin perder respuestas, o null si esa pantalla ya no aplica (cambió una
 * respuesta, falta contestar algo antes o es de un agendado anterior). Solo se puede ir a pantallas ya alcanzadas:
 * una pregunta contestada (o la primera pendiente), el resultado con el perfil completo y la revisión con todo listo.
 * Al volver a una pregunta contestada se entra en modo 'back': al contestarla se avanza por las siguientes en orden.
 */
export function stateForStep(config, s, paso) {
  let key = String(paso || '');
  if (!key) return null;
  const reset = { cursor: null, mode: null, from: null };
  const perfil = visibleQuestions(config, s.answers, 'web', 'perfil');
  const caseMatch = CASE_RE.exec(key);
  if (caseMatch) {
    // caso-N: la N-ésima pregunta sensible visible con las respuestas actuales (las sensibles solo están en el perfil).
    const target = sensitiveOf(perfil)[Number(caseMatch[1]) - 1];
    if (!target) return null;
    key = target.key;
  }
  const perfilDone = perfil.every((q) => isVisited(q, s.answers));
  if (key === RESULT_STEP) return perfilDone ? { ...s, ...reset, stage: 'perfil' } : null;
  const cierre = s.intent && perfilDone ? visibleQuestions(config, s.answers, 'web', 'cierre') : null;
  if (key === REVIEW_STEP) return cierre && cierre.every((q) => isVisited(q, s.answers)) ? { ...s, ...reset, stage: 'cierre' } : null;

  const at = (stage, list) => {
    const index = list.findIndex((q) => q.key === key);
    if (index < 0) return undefined;
    const firstPending = list.findIndex((q) => !isVisited(q, s.answers));
    if (firstPending !== -1 && index > firstPending) return null;
    const onPending = index === firstPending;
    return { ...s, ...reset, stage, cursor: onPending ? null : key, mode: onPending ? null : 'back' };
  };
  const inPerfil = at('perfil', perfil);
  if (inPerfil !== undefined) return inPerfil;
  if (cierre) {
    const inCierre = at('cierre', cierre);
    if (inCierre !== undefined) return inCierre;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Progreso por fases. El total de preguntas cambia según el segmento (un niño tiene más preguntas que un adulto),
// así que no se muestra "Pregunta X de N": se muestran 4 fases fijas y, dentro de cada una, un avance que nunca
// llena la fase antes de pasar a la siguiente.

export const PHASES = ['Inicio', 'Su caso', 'Horario', 'Sus datos'];

/** Orden desde el que empieza "Su caso": el consentimiento de salud (o, si no existe, lo que va después de la sede). */
function caseStartOrder(config) {
  const questions = config.questions || [];
  const consent = questions.find((q) => q.key === RESERVED_KEYS.healthConsent);
  if (consent) return Number(consent.order ?? 0);
  const sede = questions.find((q) => q.key === RESERVED_KEYS.sede);
  return sede ? Number(sede.order ?? 0) + 0.5 : -Infinity;
}

const questionPhase = (q, boundary) => (Number(q.order ?? 0) < boundary ? 0 : 1);

/** Fase de la pantalla (0-3): Inicio (para quién, edad, sede), Su caso, Horario (resultado), Sus datos (cierre). */
export function phaseFor(config, view) {
  if (view.view === 'result') return 2;
  if (view.view === 'review' || view.stage === 'cierre') return 3;
  if (!view.current) return 0;
  return questionPhase(view.current, caseStartOrder(config));
}

/** Avance dentro de la fase, de 0 a 0.9 (la fase se completa al pasar a la siguiente). */
export function phaseFraction(config, view, phase = phaseFor(config, view)) {
  if (view.view === 'result') return 0.5;
  if (view.view === 'review') return 0.9;
  if (!view.current) return 0;
  if (phase === 3) {
    // Preguntas del cierre + la revisión final.
    const steps = view.list.length + 1;
    return steps > 1 ? (0.9 * Math.max(0, view.index)) / (steps - 1) : 0;
  }
  const boundary = caseStartOrder(config);
  const inPhase = view.list.filter((q) => questionPhase(q, boundary) === phase);
  const index = inPhase.indexOf(view.current);
  return inPhase.length && index > 0 ? (0.9 * index) / inPhase.length : 0;
}

/**
 * Cuánto falta, en palabras: «Faltan 4 preguntas para ver horarios», «Le faltan 2 pasos»
 * (vacío en el resultado y en la revisión, que ya dicen «Elija un horario» y «Último paso»).
 * Cuenta las pantallas que quedan de la lista visible (puede subir si una respuesta abre una pregunta de seguimiento).
 */
export function remainingText(view) {
  if (view.view === 'result') return ''; // El resultado ya dice «Elija un horario»; no se repite.
  if (view.view === 'review') return ''; // La revisión ya dice «Último paso» arriba del título.
  if (!view.current) return '';
  // En la primera pregunta todavía no se sabe para quién es (cambia cuántas siguen): sin número, para que no suba después.
  if (view.stage === 'perfil' && view.index === 0) return 'Unas preguntas cortas y verá los horarios';
  const left = Math.max(1, view.ahead ?? view.list.length - Math.max(0, view.index));
  if (view.stage === 'cierre') {
    const steps = left + 1; // + la revisión final
    return `Le faltan ${steps} pasos`;
  }
  return left === 1 ? 'Última pregunta antes de ver horarios' : `Faltan ${left} preguntas para ver horarios`;
}

// ---------------------------------------------------------------------------
// «Paso N de M» (REDISENO.md §9): pantallas del recorrido = preguntas del perfil + el horario (o el resultado) +
// preguntas del cierre. La confirmación no cuenta (lleva el folio). Las preguntas del caso se cuentan como si
// autorizara el consentimiento de salud (si no autoriza, M solo baja). Antes de saber para quién es, M es el mayor
// de los recorridos posibles: al contestar, el total baja o se queda, casi nunca sube.

function screensFor(config, answers) {
  const consentKey = RESERVED_KEYS.healthConsent;
  const projected = consentKey in answers ? answers : { ...answers, [consentKey]: true };
  const perfil = visibleQuestions(config, projected, 'web', 'perfil');
  const cierre = visibleQuestions(config, projected, 'web', 'cierre');
  return { perfil, cierre, total: perfil.length + 1 + cierre.length };
}

/**
 * @returns {{ current: number, total: number }} 1 ≤ current ≤ total.
 */
export function stepProgress(config, s, view = deriveView(config, s)) {
  const answers = s.answers || {};
  const { perfil, cierre } = screensFor(config, answers);
  let total = perfil.length + 1 + cierre.length;
  // Para quién y edad sin contestar (cambian el segmento): el recorrido más largo de sus respuestas posibles.
  const who = RESERVED_KEYS.who;
  const age = RESERVED_KEYS.age;
  const whoQ = perfil.find((q) => q.key === who);
  const whoIds = whoQ && !(who in answers) ? (whoQ.options || []).map((o) => o.id) : [answers[who]];
  const ageOpen = !(age in answers) && (whoQ ? true : perfil.some((q) => q.key === age));
  const ages = ageOpen ? [undefined, 5, 9, 14, 30] : [answers[age]];
  for (const id of whoIds) {
    for (const years of ages) {
      const probe = { ...answers };
      if (id !== undefined) probe[who] = id;
      if (years !== undefined) probe[age] = years;
      total = Math.max(total, screensFor(config, probe).total);
    }
  }
  let current;
  if (view.view === 'question' && view.current) {
    if (view.stage === 'perfil') {
      const at = perfil.findIndex((q) => q.key === view.current.key);
      current = (at >= 0 ? at : view.index) + 1;
    } else {
      const at = cierre.findIndex((q) => q.key === view.current.key);
      current = perfil.length + 1 + (at >= 0 ? at : view.index) + 1;
    }
  } else if (view.view === 'result') {
    current = perfil.length + 1;
  } else {
    current = total;
  }
  return { current: Math.min(Math.max(1, current), total), total };
}

/** Rótulo de fase del encabezado: "Su caso · Fase 2 de 4". */
export function phaseText(phase) {
  return `${PHASES[phase] || ''} · Fase ${phase + 1} de ${PHASES.length}`;
}

/** Texto accesible del progreso (aria-valuetext): "Fase 2 de 4, Su caso". */
export function phaseLabel(phase) {
  return `Fase ${phase + 1} de ${PHASES.length}, ${PHASES[phase] || ''}`;
}
