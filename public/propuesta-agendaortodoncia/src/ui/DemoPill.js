// Píldora flotante para volver a la portada de la demo. Los módulos pueden incluirla opcionalmente.
import { html } from '../vendor.js';
import { Icon } from './Icon.js';
import { cx } from './cx.js';

export function DemoPill({ position = 'bottom-left', class: className }) {
  return html`<a class=${cx('demo-pill', `demo-pill--${position}`, className)} href="#/demo" aria-label="Volver a la portada de la demo">
    <${Icon} name="grid" size=${16} /><span>Demo</span>
  </a>`;
}
