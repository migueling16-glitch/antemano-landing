// Botones (DISENO.md §5.1). Tres niveles:
//   1 · primary   — sólido pino. UNO solo por pantalla visible ("Agendar mi valoración", "Continuar", "Confirmar mi cita").
//   2 · secondary — superficie con contorno de control ("Escribir por WhatsApp", "Agendar en [sede]", "Compartir…").
//   3 · link      — texto pino subrayado con 44 px de área táctil ("Verificar", "Cambiar", "Ver cómo llegar").
// Compatibilidad: 'whatsapp' es un nivel 2 con el ícono verde (ya no es un botón verde sólido); 'accent' se ve como
// nivel 2 (el barro no es color de botón); 'ghost' y 'danger' siguen igual. size: sm (44) | md (48) | lg (52).
// Con `href` se renderiza como <a>: los http(s) abren en pestaña nueva; `external` lo fuerza (o lo evita con false).
// Deshabilitado y cargando usan aria-disabled (siguen enfocables y leen el motivo en `title`); el clic se ignora.
// Texto largo: class="btn--wrap" lo baja de línea en vez de cortarlo (por defecto en el área del paciente).
import { html } from '../vendor.js';
import { Icon } from './Icon.js';
import { cx } from './cx.js';

const blockEvent = (e) => {
  e.preventDefault();
  e.stopPropagation();
};

/**
 * @param {{ variant?: 'primary'|'secondary'|'link'|'whatsapp'|'ghost'|'danger'|'accent', size?: 'sm'|'md'|'lg', block?, icon?,
 *   iconRight?, href?, external?, type?, disabled?, loading?, loadingText?, onClick?, class?, children, ...rest }} props
 * loadingText: lo que dice mientras espera (p. ej. "Enviando…"); sin él conserva su texto.
 */
export function Button({
  variant = 'primary', size = 'md', block = false, icon, iconRight, href, external, type = 'button',
  disabled = false, loading = false, loadingText, onClick, class: className, children, ...rest
}) {
  const classes = cx('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, block && 'btn--block', loading && 'is-loading', className);
  const iconSize = size === 'sm' ? 16 : size === 'lg' ? 22 : 18;
  const leftIcon = icon ?? (variant === 'whatsapp' ? 'whatsapp' : null);
  const label = loading && loadingText ? loadingText : children;
  const content = html`
    ${loading ? html`<span class="btn__spinner" aria-hidden="true"></span>` : leftIcon && html`<${Icon} name=${leftIcon} size=${iconSize} />`}
    ${label != null && label !== false && html`<span class="btn__label">${label}</span>`}
    ${iconRight && html`<${Icon} name=${iconRight} size=${iconSize} class="btn__icon-right" />`}
  `;
  const inert = disabled || loading;
  if (href) {
    const isExternal = external ?? /^https?:/.test(href);
    return html`<a
      class=${classes}
      href=${inert ? undefined : href}
      role=${inert ? 'link' : undefined}
      aria-disabled=${inert ? 'true' : undefined}
      aria-busy=${loading ? 'true' : undefined}
      tabindex=${inert ? 0 : undefined}
      target=${isExternal ? '_blank' : undefined}
      rel=${isExternal ? 'noopener noreferrer' : undefined}
      onClick=${inert ? blockEvent : onClick}
      ...${rest}
      >${content}</a
    >`;
  }
  return html`<button
    class=${classes}
    type=${type}
    aria-disabled=${inert ? 'true' : undefined}
    aria-busy=${loading ? 'true' : undefined}
    onClick=${inert ? blockEvent : onClick}
    ...${rest}
  >
    ${content}
  </button>`;
}

/** Botón cuadrado solo con ícono. `label` es obligatorio (accesibilidad). */
export function IconButton({ icon, label, variant = 'ghost', size = 'md', class: className, ...rest }) {
  return html`<${Button}
    variant=${variant}
    size=${size}
    icon=${icon}
    class=${cx('btn--icon', className)}
    aria-label=${label}
    title=${label}
    ...${rest}
  />`;
}
