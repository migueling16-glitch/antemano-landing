// Estados vacíos y placeholder "En construcción".
import { html } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';

export function EmptyState({ icon = 'inbox', title, text, action, compact = false, class: className }) {
  return html`<div class=${cx('empty', compact && 'empty--compact', className)}>
    <span class="empty__icon" aria-hidden="true"><${Icon} name=${icon} size=${compact ? 22 : 28} /></span>
    ${title && html`<p class="empty__title">${title}</p>`}
    ${text && html`<p class="empty__text">${text}</p>`}
    ${action && html`<div class="empty__action">${action}</div>`}
  </div>`;
}

/** Placeholder para módulos aún no construidos. */
export function UnderConstruction({ title = 'En construcción', text = 'Este módulo se está construyendo.' }) {
  return html`<main class="page page--center">
    <div class="container container--narrow">
      <${EmptyState}
        icon="sparkles"
        title=${title}
        text=${text}
        action=${html`<a class="btn btn--secondary" href="#/demo">Volver a la demo</a>`}
      />
    </div>
  </main>`;
}
