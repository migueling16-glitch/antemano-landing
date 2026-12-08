// Notificaciones breves. Monte <ToastHost /> una vez (main.js ya lo hace) y llame toast('Guardado').
import { html, useEffect, useState } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';

let items = [];
const subscribers = new Set();
const emit = () => subscribers.forEach((fn) => fn(items));
const ICONS = { success: 'check-circle', danger: 'alert', warning: 'alert', info: 'info', neutral: 'info' };

export function dismissToast(id) {
  items = items.filter((t) => t.id !== id);
  emit();
}

/**
 * @param {string} message
 * @param {{ tone?: 'neutral'|'success'|'warning'|'danger'|'info', duration?: number, action?: { label, onClick } }} opts
 * @returns {number} id
 */
export function toast(message, { tone = 'neutral', duration = 3200, action } = {}) {
  const id = Date.now() + Math.random();
  items = [...items.slice(-3), { id, message, tone, action }];
  emit();
  if (duration > 0) setTimeout(() => dismissToast(id), duration);
  return id;
}

export function ToastHost() {
  const [list, setList] = useState(items);
  useEffect(() => {
    subscribers.add(setList);
    return () => subscribers.delete(setList);
  }, []);
  return html`<div class="toast-host" aria-live="polite" aria-atomic="false">
    ${list.map(
      (t) => html`<div key=${t.id} class=${cx('toast', `toast--${t.tone}`)} role="status">
        <${Icon} name=${ICONS[t.tone] || 'info'} size=${18} />
        <span class="toast__message">${t.message}</span>
        ${t.action && html`<button type="button" class="toast__action" onClick=${() => { t.action.onClick?.(); dismissToast(t.id); }}>${t.action.label}</button>`}
        <button type="button" class="toast__close" aria-label="Cerrar aviso" onClick=${() => dismissToast(t.id)}><${Icon} name="x" size=${16} /></button>
      </div>`,
    )}
  </div>`;
}
