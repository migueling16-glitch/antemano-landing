// Modal centrado y hoja inferior (sheet). Cierra con Escape y clic en el fondo; bloquea el scroll del body y
// atrapa el foco (Tab no sale del diálogo); al cerrar, el foco vuelve a donde estaba.
// Se dibuja en un contenedor propio al final de <body> (Portal): así position:fixed no se descoloca cuando un
// ancestro tiene transform o filter (.animate-in, .card--interactive:hover, .topbar con backdrop-filter).
import { html, render, useEffect, useLayoutEffect, useRef, useId } from '../vendor.js';
import { cx } from './cx.js';
import { IconButton } from './Button.js';

let openCount = 0;
// Diálogos abiertos, del más viejo al más nuevo: solo el de arriba atiende Escape y atrapa el Tab.
const stack = [];

const FOCUSABLE = 'a[href], area[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Elementos enfocables y visibles dentro del panel, en orden de tabulación del documento. */
function focusablesIn(panel) {
  return [...panel.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[inert]') && el.getClientRects().length > 0);
}

function useOverlay(open, onClose, panelRef) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const entry = { panelRef };
    stack.push(entry);
    openCount += 1;
    document.body.classList.add('has-overlay');
    const onKey = (e) => {
      if (stack[stack.length - 1] !== entry) return;
      const panel = panelRef.current;
      if (e.key === 'Escape') {
        closeRef.current?.();
        return;
      }
      // Foco atrapado (WCAG 2.4.3): Tab y Mayús+Tab dan la vuelta dentro del diálogo, nunca salen a la página.
      if (e.key !== 'Tab' || !panel) return;
      const items = focusablesIn(panel);
      if (!items.length) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!panel.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const focusable = panelRef.current?.querySelector('[autofocus], input, select, textarea, button:not([data-close])');
    (focusable || panelRef.current)?.focus?.();
    return () => {
      document.removeEventListener('keydown', onKey);
      const at = stack.indexOf(entry);
      if (at >= 0) stack.splice(at, 1);
      openCount -= 1;
      if (openCount <= 0) document.body.classList.remove('has-overlay');
      previous?.focus?.();
    };
  }, [open]);
}

/**
 * Dibuja a sus hijos en un contenedor al final de <body>. La app no usa contextos de Preact,
 * así que basta un render() aparte (sin preact/compat).
 */
export function Portal({ children }) {
  const hostRef = useRef(null);
  if (!hostRef.current && typeof document !== 'undefined') {
    hostRef.current = document.createElement('div');
    hostRef.current.className = 'portal-root';
  }
  useLayoutEffect(() => {
    const host = hostRef.current;
    document.body.appendChild(host);
    return () => {
      render(null, host);
      host.remove();
    };
  }, []);
  useLayoutEffect(() => {
    render(children, hostRef.current);
  });
  return null;
}

/**
 * @param {{ open: boolean, onClose: fn, title?, description?, footer?, size?: 'sm'|'md'|'lg', variant?: 'modal'|'sheet', children }} props
 */
export function Modal({ open, onClose, title, description, footer, size = 'md', variant = 'modal', class: className, children }) {
  const panelRef = useRef(null);
  const titleId = useId();
  useOverlay(open, onClose, panelRef);
  if (!open) return null;
  return html`<${Portal}><div class=${cx('overlay', `overlay--${variant}`)} onClick=${(e) => e.target === e.currentTarget && onClose?.()}>
    <div
      ref=${panelRef}
      class=${cx(variant === 'sheet' ? 'sheet' : 'modal', `modal--${size}`, className)}
      role="dialog"
      aria-modal="true"
      aria-labelledby=${title ? `mt-${titleId}` : undefined}
      tabindex="-1"
    >
      ${variant === 'sheet' && html`<div class="sheet__grabber" aria-hidden="true"></div>`}
      ${(title || onClose) &&
      html`<header class="modal__header">
        <div>
          ${title && html`<h2 class="modal__title" id=${`mt-${titleId}`}>${title}</h2>`}
          ${description && html`<p class="modal__description">${description}</p>`}
        </div>
        ${onClose && html`<${IconButton} icon="x" label="Cerrar" data-close onClick=${onClose} />`}
      </header>`}
      <div class="modal__body">${children}</div>
      ${footer && html`<footer class="modal__footer">${footer}</footer>`}
    </div>
  </div></${Portal}>`;
}

/** Hoja que sube desde abajo (en escritorio se ve como modal). */
export const Sheet = (props) => html`<${Modal} ...${props} variant="sheet" />`;

/** Confirmación simple. onConfirm se llama al aceptar. */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false }) {
  return html`<${Modal}
    open=${open}
    onClose=${onClose}
    title=${title}
    size="sm"
    footer=${html`
      <button type="button" class="btn btn--ghost" onClick=${onClose}>${cancelLabel}</button>
      <button type="button" class=${cx('btn', danger ? 'btn--danger' : 'btn--primary')} onClick=${() => { onConfirm?.(); onClose?.(); }}>${confirmLabel}</button>
    `}
  >
    ${children}
  </${Modal}>`;
}
