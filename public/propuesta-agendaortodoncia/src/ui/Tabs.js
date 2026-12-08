// Pestañas. tabs: [{ id, label, icon?, count? }]. onChange(id). variant: 'underline' | 'pills'.
// Teclado (patrón "tabs" de WAI-ARIA, activación automática): flechas izquierda/derecha, Inicio y Fin cambian de
// pestaña y llevan el foco a la nueva. idBase (opcional): cada pestaña lleva id `${idBase}-tab-${id}` y
// aria-controls `${idBase}-panel`; quien la usa pone ese id en su panel con role="tabpanel" y aria-labelledby
// (tabPanelProps(idBase, value) lo arma).
import { html } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';

/** Props del panel de unas pestañas con idBase: { id, role, 'aria-labelledby', tabindex }. */
export const tabPanelProps = (idBase, value) => ({
  id: `${idBase}-panel`,
  role: 'tabpanel',
  'aria-labelledby': `${idBase}-tab-${value}`,
  tabindex: '0',
});

export function Tabs({ tabs = [], value, onChange, variant = 'underline', label, idBase, class: className }) {
  const onKeyDown = (e) => {
    if (!tabs.length) return;
    const i = Math.max(0, tabs.findIndex((t) => t.id === value));
    const target = {
      ArrowRight: (i + 1) % tabs.length,
      ArrowLeft: (i - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (target == null) return;
    e.preventDefault();
    onChange?.(tabs[target].id);
    const list = e.currentTarget;
    // La pestaña nueva recibe tabindex 0 en el siguiente render: el foco la sigue (como Segmented).
    setTimeout(() => list.querySelector('[aria-selected="true"]')?.focus(), 0);
  };
  return html`<div class=${cx('tabs', `tabs--${variant}`, className)} role="tablist" aria-label=${label} onKeyDown=${onKeyDown}>
    ${tabs.map(
      (t) => html`<button
        key=${t.id}
        type="button"
        role="tab"
        id=${idBase ? `${idBase}-tab-${t.id}` : undefined}
        aria-controls=${idBase ? `${idBase}-panel` : undefined}
        aria-selected=${t.id === value ? 'true' : 'false'}
        tabindex=${t.id === value ? 0 : -1}
        class=${cx('tab', t.id === value && 'is-active')}
        onClick=${() => onChange?.(t.id)}
      >
        ${t.icon && html`<${Icon} name=${t.icon} size=${16} />`}
        <span>${t.label}</span>
        ${t.count != null && html`<span class="tab__count">${t.count}</span>`}
      </button>`,
    )}
  </div>`;
}
