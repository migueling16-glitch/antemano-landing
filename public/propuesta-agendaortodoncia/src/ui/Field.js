// Campos de formulario con label real, ayuda y error.
// Convención: onChange(value) recibe el VALOR (no el evento) en todos los componentes de este archivo.
import { html, useId } from '../vendor.js';
import { cx } from './cx.js';

/** Envoltura: label + control + ayuda + error. `id` enlaza label y control. */
export function Field({ label, hint, error, id, required, optional, class: className, children }) {
  return html`<div class=${cx('field', error && 'field--error', className)}>
    ${label &&
    html`<label class="field__label" for=${id}>
      ${label}${required && html`<span class="field__req" aria-hidden="true"> *</span>`}
      ${optional && html`<span class="field__optional"> (opcional)</span>`}
    </label>`}
    ${children}
    ${hint && !error && html`<p class="field__hint" id=${id && `${id}-hint`}>${hint}</p>`}
    ${error && html`<p class="field__error" id=${id && `${id}-error`} role="alert">${error}</p>`}
  </div>`;
}

function describedBy(id, hint, error) {
  if (error) return `${id}-error`;
  if (hint) return `${id}-hint`;
  return undefined;
}

/** Input controlado. type: text | tel | email | number | date | time | url | search */
export function Input({ value, onChange, type = 'text', class: className, invalid, ...rest }) {
  return html`<input
    class=${cx('input', className)}
    type=${type}
    value=${value ?? ''}
    aria-invalid=${invalid ? 'true' : undefined}
    onInput=${(e) => onChange?.(type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
    ...${rest}
  />`;
}

/** Select controlado. options: [{ value, label }] o strings. `placeholder` agrega una primera opción vacía deshabilitada. */
export function Select({ value, onChange, options = [], placeholder, class: className, ...rest }) {
  return html`<select class=${cx('select', className)} value=${value ?? ''} onChange=${(e) => onChange?.(e.target.value)} ...${rest}>
    ${placeholder != null && html`<option value="" disabled=${value != null && value !== ''}>${placeholder}</option>`}
    ${options.map((o) => {
      const opt = typeof o === 'object' ? o : { value: o, label: o };
      return html`<option value=${opt.value} key=${opt.value}>${opt.label}</option>`;
    })}
  </select>`;
}

export function Textarea({ value, onChange, rows = 4, class: className, ...rest }) {
  return html`<textarea class=${cx('textarea', className)} rows=${rows} value=${value ?? ''} onInput=${(e) => onChange?.(e.target.value)} ...${rest}></textarea>`;
}

/** Interruptor accesible (role="switch"). */
export function Toggle({ checked, onChange, label, hint, disabled, class: className, id: idProp }) {
  const autoId = useId();
  const id = idProp || `tg-${autoId}`;
  return html`<div class=${cx('toggle', disabled && 'is-disabled', className)}>
    <button
      id=${id}
      type="button"
      role="switch"
      class="toggle__switch"
      aria-checked=${checked ? 'true' : 'false'}
      disabled=${disabled}
      onClick=${() => onChange?.(!checked)}
    >
      <span class="toggle__thumb" aria-hidden="true"></span>
    </button>
    ${(label || hint) &&
    html`<label class="toggle__text" for=${id}>
      ${label && html`<span class="toggle__label">${label}</span>`}
      ${hint && html`<span class="toggle__hint">${hint}</span>`}
    </label>`}
  </div>`;
}

/** Casilla con texto largo (consentimientos). Nunca premarcada por defecto. */
/** invalid + describedBy: para ligar la casilla a su mensaje de error (aria-invalid y aria-describedby). */
export function Checkbox({ checked = false, onChange, label, hint, required, disabled, invalid, describedBy: errorId, class: className, id: idProp }) {
  const autoId = useId();
  const id = idProp || `cb-${autoId}`;
  return html`<div class=${cx('checkbox', disabled && 'is-disabled', className)}>
    <input id=${id} type="checkbox" class="checkbox__input" checked=${checked} disabled=${disabled} required=${required} aria-invalid=${invalid ? 'true' : undefined} aria-describedby=${errorId || undefined} onChange=${(e) => onChange?.(e.target.checked)} />
    <label class="checkbox__text" for=${id}>
      <span class="checkbox__label">${label}${required && html`<span class="field__req" aria-hidden="true"> *</span>`}</span>
      ${hint && html`<span class="checkbox__hint">${hint}</span>`}
    </label>
  </div>`;
}

// Atajos label + control -----------------------------------------------------

export function TextField({ label, hint, error, required, optional, class: className, id: idProp, ...inputProps }) {
  const autoId = useId();
  const id = idProp || `f-${autoId}`;
  return html`<${Field} label=${label} hint=${hint} error=${error} id=${id} required=${required} optional=${optional} class=${className}>
    <${Input} id=${id} required=${required} invalid=${Boolean(error)} aria-describedby=${describedBy(id, hint, error)} ...${inputProps} />
  </${Field}>`;
}

export function SelectField({ label, hint, error, required, class: className, id: idProp, ...selectProps }) {
  const autoId = useId();
  const id = idProp || `f-${autoId}`;
  return html`<${Field} label=${label} hint=${hint} error=${error} id=${id} required=${required} class=${className}>
    <${Select} id=${id} required=${required} aria-invalid=${error ? 'true' : undefined} aria-describedby=${describedBy(id, hint, error)} ...${selectProps} />
  </${Field}>`;
}

export function TextareaField({ label, hint, error, required, optional, class: className, id: idProp, ...areaProps }) {
  const autoId = useId();
  const id = idProp || `f-${autoId}`;
  return html`<${Field} label=${label} hint=${hint} error=${error} id=${id} required=${required} optional=${optional} class=${className}>
    <${Textarea} id=${id} required=${required} aria-invalid=${error ? 'true' : undefined} aria-describedby=${describedBy(id, hint, error)} ...${areaProps} />
  </${Field}>`;
}

/** Número con botones − / + (cómodo en celular). */
export function NumberStepper({ value, onChange, min = 0, max = 999, step = 1, label, unit, id: idProp }) {
  const autoId = useId();
  const id = idProp || `ns-${autoId}`;
  const n = Number(value);
  const current = Number.isFinite(n) && value !== '' && value != null ? n : null;
  const set = (v) => onChange?.(Math.min(max, Math.max(min, v)));
  return html`<div class="number-stepper">
    ${label && html`<label class="field__label" for=${id}>${label}</label>`}
    <div class="number-stepper__row">
      <button type="button" class="btn btn--secondary btn--icon" aria-label="Menos" onClick=${() => set((current ?? min + step) - step)} disabled=${current != null && current <= min}>−</button>
      <input id=${id} class="input number-stepper__input" type="number" inputmode="numeric" min=${min} max=${max} value=${current ?? ''}
        onInput=${(e) => (e.target.value === '' ? onChange?.('') : set(Number(e.target.value)))} />
      <button type="button" class="btn btn--secondary btn--icon" aria-label="Más" onClick=${() => set((current ?? min) + (current == null ? 0 : step))} disabled=${current != null && current >= max}>+</button>
      ${unit && html`<span class="number-stepper__unit">${unit}</span>`}
    </div>
  </div>`;
}
