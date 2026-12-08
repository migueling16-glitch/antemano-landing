// Badges de estado. tone: neutral | brand | accent | success | warning | danger | info.
import { html } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';
import { LEAD_STATUSES, APPOINTMENT_STATUSES, TIERS, ROUTE_ACTIONS, SEGMENTS, CHANNELS } from '../engine/constants.js';

export function Badge({ tone = 'neutral', icon, dot = false, size, class: className, children, title }) {
  return html`<span class=${cx('badge', `badge--${tone}`, size === 'sm' && 'badge--sm', className)} title=${title}>
    ${dot && html`<span class="badge__dot" aria-hidden="true"></span>`}
    ${icon && html`<${Icon} name=${icon} size=${14} />`}
    ${children}
  </span>`;
}

export const LeadStatusBadge = ({ status, ...rest }) =>
  html`<${Badge} tone=${LEAD_STATUSES[status]?.tone || 'neutral'} dot ...${rest}>${LEAD_STATUSES[status]?.label || status}</${Badge}>`;

export const AppointmentStatusBadge = ({ status, short = true, ...rest }) => {
  const s = APPOINTMENT_STATUSES[status];
  return html`<${Badge} tone=${s?.tone || 'neutral'} dot ...${rest}>${(short ? s?.short : s?.label) || status}</${Badge}>`;
};

export const TierBadge = ({ tier, ...rest }) =>
  html`<${Badge} tone=${TIERS[tier]?.tone || 'neutral'} ...${rest}>${TIERS[tier]?.label || tier}</${Badge}>`;

export const RouteBadge = ({ action, ...rest }) =>
  html`<${Badge} tone=${ROUTE_ACTIONS[action]?.tone || 'neutral'} icon="route" ...${rest}>${ROUTE_ACTIONS[action]?.label || action}</${Badge}>`;

export const SegmentBadge = ({ segment, ...rest }) =>
  html`<${Badge} tone="neutral" ...${rest}>${SEGMENTS[segment]?.short || 'Sin segmento'}</${Badge}>`;

export const ChannelBadge = ({ channel, ...rest }) => {
  const icon = { whatsapp: 'whatsapp', web: 'monitor', aliada: 'building', telefono: 'phone' }[channel] || 'info';
  return html`<${Badge} tone="neutral" icon=${icon} ...${rest}>${CHANNELS[channel]?.label || channel}</${Badge}>`;
};

/** Score 0-100 en un anillo compacto, coloreado por tier. */
export function ScoreRing({ score, size = 44, class: className }) {
  const total = Math.round(score?.total ?? 0);
  const tier = score?.tier || 'nutrir';
  const r = 18;
  const c = 2 * Math.PI * r;
  return html`<span class=${cx('score-ring', `score-ring--${tier}`, className)} style=${`--size:${size}px`} title=${`${TIERS[tier]?.label || 'Prioridad'} · ${total} de 100`}>
    <svg viewBox="0 0 44 44" width=${size} height=${size} aria-hidden="true">
      <circle class="score-ring__track" cx="22" cy="22" r=${r} />
      <circle class="score-ring__value" cx="22" cy="22" r=${r} stroke-dasharray=${`${(c * total) / 100} ${c}`} />
    </svg>
    <span class="score-ring__label">${total}</span>
  </span>`;
}
