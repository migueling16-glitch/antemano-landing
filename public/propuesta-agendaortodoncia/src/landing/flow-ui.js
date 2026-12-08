// Piezas v2 del flujo #/agendar (REDISENO.md §5 y §9, «Regla y bata»): logotipo con la marca larga de la regla,
// regla de progreso, filas de opción, barra fija «Su horario / Continuar», botón único, casilla y línea legal.
// Sin íconos, chips, cajas ni sombras: el contraste sale del fondo (marino y blanco) y de la escala.
// Estilos en flow.css, bajo la clase raíz .bf (tokens propios: no tocan la landing vieja, la app ni el bot).
import { html, useRef } from '../vendor.js';
import { cx } from '../ui/index.js';
import { legalParts } from './flow-copy.js';
import { privacyHref } from './lib.js';

/** Flecha larga dibujada con CSS (36 × 1 px). */
export const Flecha = ({ class: className }) => html`<span class=${cx('bf-flecha', className)} aria-hidden="true"></span>`;

/** Logotipo del flujo: el nombre y la marca larga de la regla (1 × 20 px). */
export function Marca({ config, href = '#/' }) {
  const name = config?.doctor?.displayName || 'Dr. Jesús Ibarra';
  return html`<a class="bf-marca" href=${href} aria-label=${`${name}, inicio`}>${name}<span class="bf-marca__regla" aria-hidden="true"></span></a>`;
}

/**
 * La regla como barra de progreso: pista #C5CEDC y avance marino con su línea base de 2 px. El ancho del avance
 * se anima en 300 ms (nada con movimiento reducido). Se dice también en texto: «Paso N de M».
 */
export function ReglaProgreso({ current, total, fraction }) {
  const pct = Math.round(Math.min(1, Math.max(0, fraction ?? current / total)) * 10000) / 100;
  return html`<div
    class="bf-progreso"
    role="progressbar"
    aria-label="Avance"
    aria-valuemin="1"
    aria-valuemax=${total}
    aria-valuenow=${current}
    aria-valuetext=${`Paso ${current} de ${total}`}
  >
    <span class="bf-progreso__avance" style=${`width: ${pct}%`}></span>
  </div>`;
}

/** La regla completa (el avance al 100 %): firma de la confirmación. */
export const ReglaCompleta = ({ refEl }) => html`<div class="bf-regla" aria-hidden="true" ref=${refEl}></div>`;

/** Botón principal único (.bf-boton): inversión de su banda. Con href es un enlace. */
export function Boton({ href, children, class: className, disabled, busy, ...rest }) {
  const body = html`<span class="bf-boton__texto">${children}</span><${Flecha} />`;
  if (href) {
    return html`<a class=${cx('bf-boton', className)} href=${href} ...${rest}>${body}</a>`;
  }
  return html`<button
    type="button"
    class=${cx('bf-boton', busy && 'is-busy', className)}
    aria-disabled=${disabled ? 'true' : undefined}
    aria-busy=${busy ? 'true' : undefined}
    ...${rest}
    onClick=${(e) => {
      if (disabled || busy) {
        e.preventDefault();
        return;
      }
      rest.onClick?.(e);
    }}
  >${body}</button>`;
}

/** Enlace de texto (subrayado de 1 px). Con onClick es un <button> con apariencia de enlace. */
export function Enlace({ href, onClick, children, class: className, newTab = false, ...rest }) {
  if (href) {
    return html`<a
      class=${cx('bf-enlace', className)}
      href=${href}
      target=${newTab ? '_blank' : undefined}
      rel=${newTab ? 'noopener noreferrer' : undefined}
      onClick=${onClick}
      ...${rest}
    >${children}${newTab && html`<span class="sr-only"> (se abre en otra pestaña)</span>`}</a>`;
  }
  return html`<button type="button" class=${cx('bf-enlace', className)} onClick=${onClick} ...${rest}>${children}</button>`;
}

/**
 * Barra fija abajo (blanca, filete marino arriba): a la izquierda un rótulo y un valor en serif («Su horario» ·
 * «Mié 9 dic, 10:30»); a la derecha el botón. Va al final de la pantalla y se queda pegada mientras se desplaza.
 */
export function AccionBar({ label, value, live = false, children }) {
  return html`<div class="bf-accion">
    <div class="bf-col bf-accion__fila">
      ${(label || value) &&
      html`<p class="bf-accion__resumen" aria-live=${live ? 'polite' : undefined}>
        ${label && html`<span class="bf-etiqueta bf-gris">${label}</span>`}
        ${value && html`<span class="bf-titulo bf-accion__valor">${value}</span>`}
      </p>`}
      ${children}
    </div>
  </div>`;
}

const ARROWS = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/**
 * Pista bajo la etiqueta de una opción. Corta («HASTA 11 AÑOS», «PRÓXIMA VISITA SÁB 12 DIC»): rótulo en mono, como
 * en la maqueta. Si es una frase (la descripción que el doctor escribió para el bot, p. ej. «Al morder, algunos
 * dientes…»), va en texto normal gris: una oración entera en mayúsculas mono no se lee bien.
 */
function Pista({ text }) {
  if (!text) return null;
  const t = String(text).trim();
  const frase = /[.!?]$/.test(t) || t.split(/\s+/).length > 5;
  return html`<span class=${cx('bf-opcion__pista', frase ? 'bf-opcion__nota' : 'bf-etiqueta')}>${t}</span>`;
}

/**
 * Filas de opción a todo lo ancho, con filete de 1 px (§9). Al elegir, la fila se invierte (marino con texto
 * blanco). Selección única (role="radio", patrón WAI-ARIA): un solo tope de tabulación; las flechas, Inicio y Fin
 * mueven el foco y marcan SIN avanzar (onPick(id, { source: 'arrow' })); clic, Enter o Espacio llegan como
 * onPick(id, { source: 'activate' }). Varias (multi): role="checkbox" con un cuadro de 20 px que se rellena.
 * options: [{ id, label, hint? }]
 */
export function OptionRows({ options = [], value, onPick, multi = false, labelledBy, describedBy, class: className }) {
  const listRef = useRef(null);
  const selected = new Set((multi ? value || [] : value != null && value !== '' ? [value] : []).map(String));
  const stop = multi ? null : String((options.find((o) => selected.has(String(o.id))) || options[0] || {}).id);
  const onKeyDown = multi
    ? undefined
    : (e) => {
        const step = ARROWS[e.key];
        if (!step && e.key !== 'Home' && e.key !== 'End') return;
        if (!options.length) return;
        e.preventDefault();
        const current = e.target?.closest?.('[data-opcion]')?.getAttribute('data-opcion');
        let i = options.findIndex((o) => String(o.id) === current);
        if (e.key === 'Home') i = 0;
        else if (e.key === 'End') i = options.length - 1;
        else i = i < 0 ? 0 : (i + step + options.length) % options.length;
        const next = options[i];
        onPick?.(next.id, { source: 'arrow' });
        [...(listRef.current?.querySelectorAll('[data-opcion]') || [])].find((el) => el.getAttribute('data-opcion') === String(next.id))?.focus();
      };
  return html`<div
    class=${cx('bf-opciones', multi && 'bf-opciones--multi', className)}
    role=${multi ? 'group' : 'radiogroup'}
    aria-labelledby=${labelledBy}
    aria-describedby=${describedBy || undefined}
    ref=${listRef}
    onKeyDown=${onKeyDown}
  >
    ${options.map((o) => {
      const on = selected.has(String(o.id));
      return html`<button
        key=${o.id}
        type="button"
        class=${cx('bf-opcion', on && 'is-on')}
        role=${multi ? 'checkbox' : 'radio'}
        data-opcion=${String(o.id)}
        aria-checked=${on ? 'true' : 'false'}
        tabindex=${multi ? undefined : String(o.id) === stop ? 0 : -1}
        onClick=${() => onPick?.(o.id, { source: 'activate' })}
      >
        <span class="bf-opcion__texto">
          <span class="bf-titulo">${o.label}</span>
          <${Pista} text=${o.hint} />
        </span>
        ${multi ? html`<span class="bf-cuadro" aria-hidden="true"></span>` : html`<${Flecha} />`}
      </button>`;
    })}
  </div>`;
}

/**
 * Filas de acción (resultados que no agendan): mismas filas, pero cada una hace algo (botón o enlace).
 * actions: [{ id, label, hint?, onClick?, href?, newTab? }]
 */
export function ActionRows({ actions = [], labelledBy }) {
  const list = actions.filter(Boolean);
  if (!list.length) return null;
  return html`<ul class="bf-opciones bf-opciones--acciones" aria-labelledby=${labelledBy}>
    ${list.map(
      (a) => html`<li key=${a.id}>
        ${a.href
          ? html`<a class="bf-opcion" href=${a.href} target=${a.newTab ? '_blank' : undefined} rel=${a.newTab ? 'noopener noreferrer' : undefined} onClick=${a.onClick}>
              <span class="bf-opcion__texto"><span class="bf-titulo">${a.label}</span><${Pista} text=${a.hint} /></span>
              <${Flecha} />
            </a>`
          : html`<button type="button" class="bf-opcion" onClick=${a.onClick}>
              <span class="bf-opcion__texto"><span class="bf-titulo">${a.label}</span><${Pista} text=${a.hint} /></span>
              <${Flecha} />
            </button>`}
      </li>`,
    )}
  </ul>`;
}

/** Casilla v2: cuadro de 20 px con filete de 1 px que se rellena de marino. El input real queda accesible. */
export function Casilla({ checked, onChange, invalid = false, describedBy, required = false, children }) {
  return html`<label class=${cx('bf-casilla', invalid && 'is-invalid')}>
    <input
      class="bf-casilla__input"
      type="checkbox"
      checked=${Boolean(checked)}
      required=${required}
      aria-invalid=${invalid ? 'true' : undefined}
      aria-describedby=${describedBy}
      onChange=${(e) => onChange?.(e.currentTarget.checked)}
    />
    <span class="bf-cuadro" aria-hidden="true"></span>
    <span class="bf-casilla__texto">${children}</span>
  </label>`;
}

/**
 * Pie del flujo: una sola línea legal en etiqueta (§9): nombre, institución y cédula (o «pendiente») y el aviso
 * de privacidad, que abre en otra pestaña para no perder lo capturado.
 */
export function LegalLine({ config }) {
  const parts = legalParts(config);
  return html`<footer class="bf-pie">
    <div class="bf-col">
      <p class="bf-etiqueta bf-gris">
        ${parts.map((p) => html`<span class="bf-nowrap">${p}</span>${' · '}`)}
        <a href=${privacyHref(config)} target="_blank" rel="noopener">Aviso de privacidad<span class="sr-only"> (se abre en otra pestaña)</span></a>
      </p>
    </div>
  </footer>`;
}

/**
 * Pantalla del flujo: la columna con el título y el contenido, y la barra fija (si la hay) a todo lo ancho.
 * La columna crece para que la barra quede abajo aunque el contenido sea corto.
 */
export function Pantalla({ head, children, bar }) {
  return html`<div class="bf-col bf-pantalla">${head}${children}</div>${bar || null}`;
}

/**
 * Rejilla de radios (edades, días y horas): un solo tope de tabulación; las flechas, Inicio y Fin marcan SIN
 * avanzar (onPick(id, { source: 'arrow' })); clic, Enter o Espacio llegan como { source: 'activate' }.
 * items: [{ id, label (contenido), aria? (nombre accesible) }]
 */
export function RadioGrid({ items = [], value, onPick, labelledBy, label, class: className, itemClass }) {
  const listRef = useRef(null);
  const current = value != null ? String(value) : null;
  const stop = String((items.find((it) => String(it.id) === current) || items[0] || {}).id);
  const onKeyDown = (e) => {
    const step = ARROWS[e.key];
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    if (!items.length) return;
    e.preventDefault();
    const at = e.target?.closest?.('[data-id]')?.getAttribute('data-id');
    let i = items.findIndex((it) => String(it.id) === at);
    if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = items.length - 1;
    else i = i < 0 ? 0 : (i + step + items.length) % items.length;
    const next = items[i];
    onPick?.(next.id, { source: 'arrow' });
    [...(listRef.current?.querySelectorAll('[data-id]') || [])].find((el) => el.getAttribute('data-id') === String(next.id))?.focus();
  };
  return html`<div class=${className} role="radiogroup" aria-labelledby=${labelledBy} aria-label=${labelledBy ? undefined : label} ref=${listRef} onKeyDown=${onKeyDown}>
    ${items.map((it) => {
      const on = String(it.id) === current;
      return html`<button
        key=${it.id}
        type="button"
        role="radio"
        class=${cx(itemClass, on && 'is-on')}
        data-id=${String(it.id)}
        aria-checked=${on ? 'true' : 'false'}
        aria-label=${it.aria}
        tabindex=${String(it.id) === stop ? 0 : -1}
        onClick=${() => onPick?.(it.id, { source: 'activate' })}
      >${it.label}</button>`;
    })}
  </div>`;
}

/** Campo de texto v2: rótulo en etiqueta y línea inferior de 2 px marino. El error va en rojo y con palabras. */
export function Campo({ id, label, value, onInput, error, hint, type = 'text', inputRef, ...rest }) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const described = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;
  return html`<div class=${cx('bf-campo', error && 'is-invalid')}>
    <label class="bf-etiqueta bf-campo__rotulo" for=${id}>${label}</label>
    <input
      id=${id}
      class="bf-campo__input"
      type=${type}
      value=${value ?? ''}
      aria-invalid=${error ? 'true' : undefined}
      aria-describedby=${described}
      ref=${inputRef}
      onInput=${(e) => onInput?.(e.currentTarget.value)}
      ...${rest}
    />
    ${hint && html`<p class="bf-etiqueta bf-gris bf-campo__pista" id=${hintId}>${hint}</p>`}
    ${error && html`<p class="bf-error" id=${errorId}>${error}</p>`}
  </div>`;
}

/** Aviso en línea (sin caja ni ícono): filete marino a la izquierda y texto en cuerpo. role="status" o "alert". */
export function Aviso({ role = 'status', children, class: className }) {
  return html`<div class=${cx('bf-aviso', className)} role=${role}>${children}</div>`;
}
