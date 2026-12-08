// Teléfono simulado estilo WhatsApp + piezas de chat (burbujas, botones de respuesta, lista, "escribiendo…").
// Desde la vista del paciente: mensajes del consultorio/bot a la izquierda ('in'), del paciente a la derecha ('out').
import { html, useEffect, useRef } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';
import { Avatar } from './Avatar.js';
import { motionMode } from './motion.js';

/**
 * @param {{ title, subtitle?, avatarName?, photoUrl?, verified?, onBack?, footer?, overlay?, scrollKey?, bare?, class?, children }} props
 * - footer: contenido del pie (por defecto, caja de texto deshabilitada).
 * - overlay: algo que se muestra encima del chat dentro de la pantalla (p. ej., <WaListSheet>).
 * - scrollKey: al cambiar, el chat se desplaza al final.
 * - bare: sin marco de teléfono (solo la pantalla; útil en celulares reales).
 */
export function PhoneFrame({ title, subtitle = 'en línea', avatarName, photoUrl, verified = false, onBack, footer, overlay, scrollKey, bare = false, class: className, children }) {
  const chatRef = useRef(null);
  useEffect(() => {
    const el = chatRef.current;
    // Desplazamiento suave solo con movimiento completo (sistema o interruptor "Reducir animaciones": al instante).
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: motionMode() === 'full' ? 'smooth' : 'auto' });
  }, [scrollKey]);
  return html`<div class=${cx('phone', bare && 'phone--bare', className)}>
    <div class="phone__screen">
      <header class="wa-header">
        ${onBack
          ? html`<button type="button" class="wa-header__back" aria-label="Atrás" onClick=${onBack}><${Icon} name="arrow-left" size=${20} /></button>`
          : html`<span class="wa-header__back" aria-hidden="true"><${Icon} name="arrow-left" size=${20} /></span>`}
        <${Avatar} name=${avatarName || title} photoUrl=${photoUrl} size=${36} tone="wa" />
        <div class="wa-header__text">
          <span class="wa-header__title">${title}${verified && html`<span class="wa-verified" title="Cuenta de empresa"><${Icon} name="check" size=${10} strokeWidth=${3.5} /></span>`}</span>
          <span class="wa-header__subtitle">${subtitle}</span>
        </div>
        <span class="wa-header__icons" aria-hidden="true"><${Icon} name="video" size=${20} /><${Icon} name="phone" size=${18} /><${Icon} name="more-vertical" size=${20} /></span>
      </header>
      <div class="wa-chat" ref=${chatRef} role="log" aria-live="polite">${children}</div>
      ${overlay}
      <footer class="wa-footer">
        ${footer ||
        html`<div class="wa-input" aria-hidden="true"><${Icon} name="smile" size=${20} /><span>Mensaje</span><${Icon} name="paperclip" size=${18} /><${Icon} name="camera" size=${18} /></div>
          <span class="wa-mic" aria-hidden="true"><${Icon} name="mic" size=${20} /></span>`}
      </footer>
    </div>
  </div>`;
}

/**
 * Burbuja. from: 'in' (consultorio) | 'out' (paciente). status (solo 'out'): 'sent' | 'delivered' | 'read'.
 * buttons: [{ id, label }] botones de respuesta rápida pegados a la burbuja (máx. 3, como WhatsApp).
 */
export function WaBubble({ from = 'in', time, status = 'read', buttons, onButton, disabledButtons = false, children, class: className }) {
  return html`<div class=${cx('wa-row', `wa-row--${from}`, className)}>
    <div class="wa-bubble-wrap">
      <div class=${cx('wa-bubble', `wa-bubble--${from}`)}>
        <div class="wa-bubble__text">${children}</div>
        <span class="wa-bubble__meta">
          ${time}
          ${from === 'out' && html`<span class=${cx('wa-ticks', status === 'read' && 'is-read')}><${Icon} name=${status === 'sent' ? 'check' : 'check-double'} size=${14} /></span>`}
        </span>
      </div>
      ${buttons?.length > 0 &&
      html`<div class="wa-buttons">
        ${buttons.map(
          (b) => html`<button key=${b.id} type="button" class="wa-button" disabled=${disabledButtons} onClick=${() => onButton?.(b)}>
            ${b.icon && html`<${Icon} name=${b.icon} size=${16} />`}${b.label}
          </button>`,
        )}
      </div>`}
    </div>
  </div>`;
}

/** Botón "Ver opciones" de un mensaje tipo lista. */
export function WaListButton({ label = 'Ver opciones', onClick, disabled }) {
  return html`<button type="button" class="wa-button wa-button--list" onClick=${onClick} disabled=${disabled}>
    <${Icon} name="list" size=${16} />${label}
  </button>`;
}

/**
 * Hoja de lista dentro del teléfono (pásela como `overlay` de PhoneFrame).
 * rows: [{ id, label, description? }] o sections: [{ title, rows }]
 */
export function WaListSheet({ open, title = 'Opciones', rows, sections, onPick, onClose }) {
  if (!open) return null;
  const groups = sections || [{ title: null, rows: rows || [] }];
  return html`<div class="wa-sheet-backdrop" onClick=${(e) => e.target === e.currentTarget && onClose?.()}>
    <div class="wa-sheet" role="dialog" aria-label=${title}>
      <header class="wa-sheet__header">
        <button type="button" class="wa-sheet__close" aria-label="Cerrar" onClick=${onClose}><${Icon} name="x" size=${20} /></button>
        <span>${title}</span>
      </header>
      <div class="wa-sheet__body">
        ${groups.map(
          (g, gi) => html`<div key=${gi} class="wa-sheet__group">
            ${g.title && html`<p class="wa-sheet__group-title">${g.title}</p>`}
            ${g.rows.map(
              (r) => html`<button key=${r.id} type="button" class="wa-sheet__row" onClick=${() => onPick?.(r)}>
                <span class="wa-sheet__row-label">${r.label}</span>
                ${r.description && html`<span class="wa-sheet__row-desc">${r.description}</span>`}
                <span class="wa-sheet__radio" aria-hidden="true"></span>
              </button>`,
            )}
          </div>`,
        )}
      </div>
    </div>
  </div>`;
}

/** Indicador "escribiendo…". */
export const WaTyping = () =>
  html`<div class="wa-row wa-row--in"><div class="wa-bubble wa-bubble--in wa-typing" aria-label="Escribiendo"><span></span><span></span><span></span></div></div>`;

/** Aviso centrado (fecha, cifrado, eventos del sistema). */
export const WaSystem = ({ children, tone }) => html`<div class=${cx('wa-system', tone && `wa-system--${tone}`)}><span>${children}</span></div>`;
