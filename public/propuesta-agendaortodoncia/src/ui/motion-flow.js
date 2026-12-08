// Movimiento del flujo de agendado (DISENO.md §3.2): entrada de pregunta, progreso por fases, pico de la
// confirmación y animación imperativa. Solo lo importan BookingFlow.js y flow-finish.js (ruta #/agendar, que main.js
// carga con import()): la landing no lo descarga. El núcleo (modo, revelado, medición) está en ./motion.js.
import { html, useRef } from '../vendor.js';
import { cx } from './cx.js';
import { M, motionMode, onMotionModeChange } from './motion.js';

/**
 * Entrada de la pregunta del flujo (sin animación de salida). dir: 'fwd' | 'back' | 'none'.
 * El primer montaje nunca anima, aunque llegue dir='fwd'.
 */
export function StepTransition({ stepKey, dir = 'fwd', class: className, children }) {
  const first = useRef({ key: stepKey, changed: false });
  if (stepKey !== first.current.key) first.current.changed = true;
  const effective = first.current.changed ? dir : 'none';
  return html`<div key=${String(stepKey)} class=${cx('m-step', className)} data-dir=${effective}>${children}</div>`;
}

/**
 * Regla de progreso por fases (tramos con scaleX y palomita al cerrar cada fase).
 * phases: nombres (o { label }); current: índice 0-based; fraction: avance 0-1 dentro de esa fase.
 * label: aria-valuetext ("Fase 2 de 4, Su caso"); name: aria-label del progressbar.
 */
export function ProgressRule({ phases = [], current = 0, fraction = 0, label, name = 'Avance', class: className }) {
  const items = phases.map((p) => (typeof p === 'string' ? p : p?.label || ''));
  const n = Math.max(1, items.length);
  const cur = Math.min(Math.max(0, Number(current) || 0), n - 1);
  const frac = Math.min(1, Math.max(0, Number(fraction) || 0));
  const pct = Math.round(((cur + frac) / n) * 100);
  const text = label || `Fase ${cur + 1} de ${n}${items[cur] ? `, ${items[cur]}` : ''}`;
  return html`<div
    class=${cx('m-rule', className)}
    style=${`--n:${n}`}
    role="progressbar"
    aria-label=${name}
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow=${pct}
    aria-valuetext=${text}
  >
    ${items.map((item, i) => {
      const done = i < cur || (i === cur && frac >= 1);
      const p = i < cur ? 1 : i === cur ? Math.max(0.12, frac) : 0;
      return html`<span key=${i} class=${cx('m-rule__seg', done && 'is-done', i === cur && 'is-current')}>
        <span class="m-rule__fill" style=${`--p:${p}`}></span>
        <span class="m-rule__tick" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5" /></svg></span>
      </span>`;
    })}
  </div>`;
}

/** Círculo pino suave + palomita trazada: el pico de la confirmación (una vez por cita; play=false si ya se mostró). */
export function ConfirmMark({ play = true, size = 56 }) {
  return html`<svg class=${cx('m-confirm', play && 'm-confirm--play')} width=${size} height=${size} viewBox="0 0 56 56" aria-hidden="true" focusable="false">
    <circle class="m-confirm__disc" cx="28" cy="28" r="28" />
    <path class="m-confirm__check" d="M17 29.5l7.5 7.5L40 21" pathLength="24" />
  </svg>`;
}

/** El hilo que subraya el título de la confirmación. */
export function Underline({ play = true }) {
  return html`<span class=${cx('m-underline', play && 'm-underline--play')} aria-hidden="true"></span>`;
}

const running = new Set();
let stopListening = null;

/**
 * Animación única con WAAPI (casos imperativos, p. ej. un "Dato útil" que se inserta tras una respuesta).
 * En 'reduced' no anima y se cancela si el modo pasa a 'reduced'. Siempre resuelve.
 * @returns {Promise<void>}
 */
export function animateOnce(el, keyframes, { duration = M.base, easing = 'cubic-bezier(0.2, 0.7, 0.2, 1)', delay = 0 } = {}) {
  if (!el || typeof el.animate !== 'function' || motionMode() === 'reduced') return Promise.resolve();
  if (!stopListening) {
    stopListening = onMotionModeChange((mode) => {
      if (mode === 'reduced') running.forEach((a) => a.cancel());
    });
  }
  const anim = el.animate(keyframes, { duration, easing, delay, fill: 'none' });
  running.add(anim);
  const done = () => {
    running.delete(anim);
  };
  return anim.finished.then(done, done);
}
