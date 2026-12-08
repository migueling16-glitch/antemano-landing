// Ficha de renglones etiqueta–valor y chips de estado del dato (DISENO.md §5.4, injerto B).
// El chip va pegado al valor, en el mismo renglón. Nada de esto se anima nunca.
import { html } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';

const CHIP_STATES = {
  ejemplo: { cls: 'ejemplo', text: 'de ejemplo' },
  example: { cls: 'ejemplo', text: 'de ejemplo' },
  'por-confirmar': { cls: 'por-confirmar', text: 'por confirmar' },
  porConfirmar: { cls: 'por-confirmar', text: 'por confirmar' },
  pending: { cls: 'por-confirmar', text: 'por confirmar' },
  confirmado: { cls: 'confirmado', text: 'Fecha confirmada' },
  confirmed: { cls: 'confirmado', text: 'Fecha confirmada' },
};

/**
 * Chip de estado del dato. state: 'ejemplo' | 'por-confirmar' | 'confirmado' (acepta 'example', 'pending', 'confirmed').
 * children sustituye al texto por defecto ("de ejemplo", "por confirmar", "Fecha confirmada").
 */
export function DataChip({ state = 'ejemplo', class: className, children }) {
  const s = CHIP_STATES[state] || CHIP_STATES.ejemplo;
  return html`<span class=${cx('chip-state', `chip-state--${s.cls}`, className)}>
    ${s.cls === 'confirmado' && html`<${Icon} name="check" size=${14} strokeWidth=${2.5} />`}${children ?? s.text}
  </span>`;
}

/**
 * Ficha: lista <dl> de renglones. Con title, se envuelve en <div class="ficha-block"> con el título arriba.
 * class va en el elemento exterior.
 */
export function Ficha({ title, class: className, children, ...rest }) {
  if (!title) return html`<dl class=${cx('ficha', className)} ...${rest}>${children}</dl>`;
  return html`<div class=${cx('ficha-block', className)} ...${rest}>
    <p class="ficha__title">${title}</p>
    <dl class="ficha">${children}</dl>
  </div>`;
}

/**
 * Renglón de ficha. label: etiqueta; children: el valor.
 * chip: estado del dato ('ejemplo' | 'por-confirmar' | 'confirmado') o un elemento ya armado.
 * icon: nombre de ícono de línea a la izquierda de la etiqueta. action: enlace o botón a la derecha (p. ej., "Cambiar").
 * late: reserva 44 px para un dato que llega después del primer pintado (quien lo llena le pone .m-late).
 */
export function FichaRow({ label, children, chip, icon, action, late = false, class: className }) {
  const chipEl = typeof chip === 'string' ? html`<${DataChip} state=${chip} />` : chip;
  return html`<div class=${cx('ficha__row', late && 'ficha__row--late', className)}>
    <dt class="ficha__label">${icon && html`<${Icon} name=${icon} size=${18} class="ficha__icon" />`}${label}</dt>
    <dd class="ficha__value">${children}${chipEl && html` ${chipEl}`}${action && html`<span class="ficha__action">${action}</span>`}</dd>
  </div>`;
}
