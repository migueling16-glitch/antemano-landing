// Marca del consultorio (DISENO.md §5.2): un arco pino con "JI" en Fraunces. Sustituye al diente (BrandMark de la landing).
// Tamaños del sistema: 32 (barra superior), 40 (firma del doctor), 192 (perfil de WhatsApp y favicon). Otros, por --arch.
import { html } from '../vendor.js';
import { cx } from './cx.js';

const SIZES = new Set([32, 40, 192]);

/**
 * @param {{ size?: number, label?: string, class?: string }} props
 * Sin label es decorativo (aria-hidden), porque el nombre del doctor va al lado. Con label, role="img".
 */
export function BrandArch({ size = 32, label, class: className }) {
  const n = Number(size) || 32;
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' };
  return html`<span
    class=${cx('brand-arch', SIZES.has(n) && `brand-arch--${n}`, className)}
    style=${SIZES.has(n) ? undefined : `--arch:${n}px`}
    ...${a11y}
  >JI</span>`;
}
