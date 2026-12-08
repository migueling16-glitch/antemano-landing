// Selección: chips, grupo de opciones grandes (una pregunta por pantalla) y control segmentado.
// onChange(value) recibe el valor: id (single) o lista de ids (multi).
// DISENO.md §3.4: la selección es una capa ::before que solo cambia de opacidad (cero reflujo) y la palomita
// siempre está dibujada (CSS la muestra u oculta). El avance automático lo decide quien usa el grupo (M.advance).
import { html } from '../vendor.js';
import { cx } from './cx.js';
import { Icon } from './Icon.js';

/** Chip seleccionable (filtros). */
export function Chip({ selected = false, onClick, icon, count, class: className, children, ...rest }) {
  return html`<button type="button" class=${cx('chip', selected && 'chip--selected', className)} aria-pressed=${selected ? 'true' : 'false'} onClick=${onClick} ...${rest}>
    ${icon && html`<${Icon} name=${icon} size=${16} />`}
    <span>${children}</span>
    ${count != null && html`<span class="chip__count">${count}</span>`}
  </button>`;
}

/**
 * Opciones grandes tocables (preguntas del flujo).
 * options: [{ id, label, icon?, hint?, exclusive?, disabled? }]. Con multi, una opción `exclusive` limpia las demás.
 * icon: pictograma de línea de Icon.js (24 px, a la izquierda). `emoji` ya no se dibuja (sin emojis en la landing ni en el flujo).
 * disabled (por opción): aria-disabled="true", sigue enfocable y no cambia el valor.
 * layout: 'list' (default) | 'grid' | 'chips'
 * Teclado en selección única (patrón radio de WAI-ARIA): un solo tope de tabulación (la opción marcada o la primera);
 * flechas, Inicio y Fin mueven el foco y marcan. onChange(id, { source: 'arrow' }) avisa que vino de las flechas:
 * quien avanza solo al elegir (el flujo) no avanza con ellas, para que se pueda recorrer la lista con calma
 * (WCAG 3.2.2). Clic, Enter o Espacio llegan como onChange(id, { source: 'activate' }).
 * describedBy: id de un texto que explica qué pasa al elegir (aria-describedby del grupo).
 */
export function ChoiceGroup({ options = [], value, onChange, multi = false, layout = 'list', name, label, describedBy, class: className }) {
  const selected = new Set((multi ? value || [] : value != null ? [value] : []).map(String));
  const enabled = options.filter((o) => !o.disabled);
  const toggle = (option) => {
    if (option.disabled) return;
    const id = String(option.id);
    if (!multi) return onChange?.(option.id, { source: 'activate' });
    if (option.exclusive) return onChange?.(selected.has(id) ? [] : [option.id]);
    const exclusiveIds = new Set(options.filter((o) => o.exclusive).map((o) => String(o.id)));
    const next = new Set([...selected].filter((x) => !exclusiveIds.has(x)));
    next.has(id) ? next.delete(id) : next.add(id);
    onChange?.(options.filter((o) => next.has(String(o.id))).map((o) => o.id));
  };
  // Tope de tabulación del grupo (solo selección única): la opción marcada o, si no hay, la primera disponible.
  const stop = multi ? null : String((enabled.find((o) => selected.has(String(o.id))) || enabled[0] || {}).id);
  const onKeyDown = multi
    ? undefined
    : (e) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!step && e.key !== 'Home' && e.key !== 'End') return;
        if (!enabled.length) return;
        e.preventDefault();
        const current = e.target?.closest?.('[data-choice]')?.getAttribute('data-choice');
        let i = enabled.findIndex((o) => String(o.id) === current);
        if (e.key === 'Home') i = 0;
        else if (e.key === 'End') i = enabled.length - 1;
        else i = i < 0 ? 0 : (i + step + enabled.length) % enabled.length;
        const next = enabled[i];
        const group = e.currentTarget;
        onChange?.(next.id, { source: 'arrow' });
        [...group.querySelectorAll('[data-choice]')].find((el) => el.getAttribute('data-choice') === String(next.id))?.focus();
      };
  return html`<div
    class=${cx('choice-group', `choice-group--${layout}`, className)}
    role=${multi ? 'group' : 'radiogroup'}
    aria-label=${label || name}
    aria-describedby=${describedBy || undefined}
    onKeyDown=${onKeyDown}
  >
    ${options.map((option) => {
      const isOn = selected.has(String(option.id));
      return html`<button
        key=${option.id}
        type="button"
        class=${cx('choice', isOn && 'choice--selected')}
        role=${multi ? 'checkbox' : 'radio'}
        data-choice=${String(option.id)}
        aria-checked=${isOn ? 'true' : 'false'}
        aria-disabled=${option.disabled ? 'true' : undefined}
        tabindex=${multi ? undefined : String(option.id) === stop ? 0 : -1}
        onClick=${() => toggle(option)}
      >
        ${option.icon && html`<span class="choice__icon" aria-hidden="true"><${Icon} name=${option.icon} size=${24} /></span>`}
        <span class="choice__body">
          <span class="choice__label">${option.label}</span>
          ${option.hint && html`<span class="choice__hint">${option.hint}</span>`}
        </span>
        <span class=${cx('choice__mark', multi ? 'choice__mark--box' : 'choice__mark--radio')} aria-hidden="true">
          <span class="choice__check"><${Icon} name="check" size=${14} strokeWidth=${3} /></span>
        </span>
      </button>`;
    })}
  </div>`;
}

/** Control segmentado (2-4 opciones cortas). options: [{ id, label, icon? }] */
export function Segmented({ options = [], value, onChange, label, size, class: className }) {
  const onKeyDown = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = options.findIndex((o) => o.id === value);
    const step = e.key === 'ArrowRight' ? 1 : -1;
    const next = options[(i + step + options.length) % options.length];
    if (!next) return;
    e.preventDefault();
    onChange?.(next.id);
    const group = e.currentTarget;
    setTimeout(() => group.querySelector('[aria-checked="true"]')?.focus(), 0);
  };
  const hasValue = options.some((o) => o.id === value);
  return html`<div class=${cx('segmented', size === 'sm' && 'segmented--sm', className)} role="radiogroup" aria-label=${label} onKeyDown=${onKeyDown}>
    ${options.map(
      (o) => html`<button
        key=${o.id}
        type="button"
        role="radio"
        aria-checked=${value === o.id ? 'true' : 'false'}
        tabindex=${value === o.id || (!hasValue && o === options[0]) ? 0 : -1}
        class=${cx('segmented__item', value === o.id && 'is-active')}
        onClick=${() => onChange?.(o.id)}
      >
        ${o.icon && html`<${Icon} name=${o.icon} size=${16} />`}<span>${o.label}</span>
      </button>`,
    )}
  </div>`;
}
