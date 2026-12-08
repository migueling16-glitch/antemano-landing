// Progreso: barra simple y stepper de pasos con nombre. La barra se llena con transform: scaleX (DISENO.md §3.5:
// nunca se anima width). Para el progreso por fases del flujo use ProgressRule (motion-flow.js).
import { html } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';

/** Barra de progreso. value/max o pct (0-1). */
export function Progress({ value = 0, max = 100, pct, label, showLabel = false, tone = 'brand', class: className }) {
  const ratio = pct != null ? pct : max ? value / max : 0;
  const percent = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  return html`<div class=${cx('progress', `progress--${tone}`, className)}>
    ${(label || showLabel) &&
    html`<div class="progress__meta"><span>${label}</span>${showLabel && html`<span>${percent}%</span>`}</div>`}
    <div class="progress__track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${percent} aria-label=${label || 'Progreso'}>
      <div class="progress__bar" style=${`--p:${percent / 100}`}></div>
    </div>
  </div>`;
}

/** Pasos nombrados. steps: [string | { label }], current: índice 0-based. compact: solo puntos + paso actual. */
export function Stepper({ steps = [], current = 0, compact = false, class: className }) {
  const items = steps.map((s) => (typeof s === 'string' ? { label: s } : s));
  return html`<ol class=${cx('stepper', compact && 'stepper--compact', className)}>
    ${items.map((step, i) => {
      const state = i < current ? 'done' : i === current ? 'current' : 'todo';
      return html`<li key=${i} class=${cx('stepper__item', `is-${state}`)} aria-current=${state === 'current' ? 'step' : undefined}>
        <span class="stepper__dot" aria-hidden="true">${state === 'done' ? html`<${Icon} name="check" size=${12} strokeWidth=${3} />` : i + 1}</span>
        <span class="stepper__label">${step.label}</span>
      </li>`;
    })}
  </ol>`;
}
