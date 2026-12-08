// Tarjetas y secciones.
import { html } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';
import { Reveal, useTrack } from './motion.js';

/**
 * @param {{ as?: 'div'|'section'|'article'|'a'|'button', href?, onClick?, interactive?, flat?, tone?: 'brand'|'accent'|'warning'|'danger'|'success'|'info', padded?: boolean, class?, children }} props
 */
export function Card({ as, href, onClick, interactive, flat, tone, padded = true, class: className, children, ...rest }) {
  const Tag = as || (href ? 'a' : onClick ? 'button' : 'div');
  const classes = cx('card', (interactive || href || onClick) && 'card--interactive', flat && 'card--flat', tone && `card--${tone}`, !padded && 'card--flush', className);
  return html`<${Tag} class=${classes} href=${href} onClick=${onClick} type=${Tag === 'button' ? 'button' : undefined} ...${rest}>${children}</${Tag}>`;
}

/** Encabezado de tarjeta: título, subtítulo, ícono y acción a la derecha. */
export function CardHeader({ title, subtitle, icon, action, class: className }) {
  return html`<div class=${cx('card__header', className)}>
    ${icon && html`<span class="card__icon"><${Icon} name=${icon} size=${20} /></span>`}
    <div class="card__heading">
      <h3 class="card__title">${title}</h3>
      ${subtitle && html`<p class="card__subtitle">${subtitle}</p>`}
    </div>
    ${action && html`<div class="card__action">${action}</div>`}
  </div>`;
}

/**
 * Sección de página con rótulo (eyebrow), título e introducción.
 * - track: clave del evento section_view (true usa el id); onSeen(clave) se llama UNA vez al estar ≥ 15 % visible.
 * - reveal (true por defecto): la cabecera se revela al entrar en vista. reveal={false} en precios, cierre y legal.
 * - rule: filete ocre de 32 px bajo el rótulo (solo secciones de confianza: doctor, precios, cierre).
 * - headingId: id del h2 (la sección lo usa en aria-labelledby).
 */
export function Section({ id, eyebrow, title, intro, class: className, children, tone, track, onSeen, reveal = true, rule = false, headingId }) {
  const key = track === true ? id : track || null;
  const ref = useTrack(key, onSeen);
  const hId = headingId || (id && title ? `${id}-title` : undefined);
  const head = (eyebrow || title || intro) && html`
    ${eyebrow && html`<p class="eyebrow">${eyebrow}</p>`}
    ${rule && html`<span class="rule-gold" aria-hidden="true"></span>`}
    ${title && html`<h2 class="h2" id=${hId}>${title}</h2>`}
    ${intro && html`<p class="lead">${intro}</p>`}`;
  return html`<section ref=${ref} id=${id} class=${cx('section', tone && `section--${tone}`, className)} aria-labelledby=${title ? hId : undefined}>
    <div class="container">
      ${head &&
      (reveal
        ? html`<${Reveal} as="header" class="section__header">${head}</${Reveal}>`
        : html`<header class="section__header">${head}</header>`)}
      ${children}
    </div>
  </section>`;
}

/** Métrica: número grande + etiqueta + nota. */
export function Stat({ label, value, note, icon, tone, class: className }) {
  return html`<div class=${cx('stat', tone && `stat--${tone}`, className)}>
    ${icon && html`<span class="stat__icon"><${Icon} name=${icon} size=${18} /></span>`}
    <span class="stat__value">${value}</span>
    <span class="stat__label">${label}</span>
    ${note && html`<span class="stat__note">${note}</span>`}
  </div>`;
}
