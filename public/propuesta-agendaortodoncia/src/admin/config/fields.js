// Campos ligados a la configuración: cada uno lee un camino de `config` y guarda al instante con updateConfig
// (texto con una pausa breve; interruptores y listas al momento). La landing y el bot leen la misma config.
// compliance: el texto público se revisa contra la lista de palabras prohibidas (RLGSMP) y NO se guarda si tiene alguna.
import { html, useEffect, useState } from '../../vendor.js';
import { useStore } from '../../store.js';
import * as E from '../../engine/index.js';
import { Button, Card, CardHeader, Icon, IconButton, SelectField, TextField, TextareaField, Toggle, toast } from '../../ui/index.js';
import { useDraft, getIn, saveAt, toPath, moveItem, pushItem, removeItem, insertItem, listKeys, DOW_LABELS, DOW_ORDER } from '../lib.js';

const useConfigValue = (path) => useStore((s) => getIn(s.config, path));

/** Mensaje de error si el texto público trae términos prohibidos. */
export function complianceError(text, config) {
  const found = E.findBannedTerms(text || '', config);
  if (!found.length) return '';
  return `No se guarda. ${found.map((f) => E.termAdvice(f)).join(' ')}`;
}

// ---------------------------------------------------------------------------
// Campos simples

/**
 * Texto ligado a la config. validate(text) → '' o mensaje de error (si hay error, no se guarda).
 * multiline: textarea. type: text | url | email | tel | date | time.
 */
export function CText({ path, label, hint, multiline = false, rows = 3, compliance = false, validate, ...rest }) {
  const config = useStore((s) => s.config);
  const value = getIn(config, path) ?? '';
  const errorFor = (text) => (compliance ? complianceError(text, config) : '') || (validate ? validate(text) : '');
  const d = useDraft(value, (text) => saveAt(path, text), { canCommit: (text) => !errorFor(text), path });
  const error = errorFor(d.draft ?? '');
  const props = { label, hint, error, value: d.draft, onChange: d.onChange, onBlur: d.onBlur, ...rest };
  return multiline ? html`<${TextareaField} rows=${rows} ...${props} />` : html`<${TextField} ...${props} />`;
}

const TIME = /^\d{2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const CTime = (props) => html`<${CText} type="time" validate=${(t) => (TIME.test(t) ? '' : 'Hora incompleta')} ...${props} />`;
export const CDate = (props) => html`<${CText} type="date" validate=${(t) => (DATE.test(t) ? '' : 'Fecha incompleta')} ...${props} />`;

/**
 * Número ligado a la config, con rango opcional. allowEmpty: vacío se guarda como null.
 * validate(n) → '' o mensaje (reglas que dependen de otro campo, p. ej., reserva ≤ cupo); con error no se guarda.
 */
export function CNumber({ path, label, hint, min, max, step = 1, unit, allowEmpty = false, validate, ...rest }) {
  const value = useConfigValue(path);
  const errorFor = (n) => {
    if (allowEmpty && (n === '' || n == null)) return '';
    if (n === '' || n == null || !Number.isFinite(Number(n))) return 'Escriba un número';
    if (min != null && n < min) return `Mínimo ${min}`;
    if (max != null && n > max) return `Máximo ${max}`;
    return validate ? validate(Number(n)) || '' : '';
  };
  const save = (n) => saveAt(path, n === '' || n == null ? null : Number(n));
  const d = useDraft(value ?? '', save, { delay: 350, canCommit: (n) => !errorFor(n), path });
  const error = d.draft === '' ? '' : errorFor(d.draft);
  // Si el error dependía de otro campo y ya se corrigió allá, se guarda lo que quedó escrito aquí.
  useEffect(() => {
    if (!error && d.draft !== '' && String(d.draft) !== String(value ?? '')) d.set(d.draft);
  }, [error]);
  return html`<${TextField}
    type="number"
    inputmode="decimal"
    label=${unit ? `${label} (${unit})` : label}
    hint=${hint}
    error=${error}
    value=${d.draft}
    onChange=${d.onChange}
    onBlur=${d.onBlur}
    min=${min}
    max=${max}
    step=${step}
    ...${rest}
  />`;
}

export function CToggle({ path, label, hint, disabled, onChanged }) {
  const value = Boolean(useConfigValue(path));
  const onChange = (next) => {
    saveAt(path, next);
    onChanged?.(next);
  };
  return html`<${Toggle} checked=${value} onChange=${onChange} label=${label} hint=${hint} disabled=${disabled} />`;
}

/** Select ligado a la config. parse convierte el string elegido (p. ej., '' → null). */
export function CSelect({ path, label, hint, options, parse, ...rest }) {
  const value = useConfigValue(path);
  return html`<${SelectField}
    label=${label}
    hint=${hint}
    value=${value == null ? '' : String(value)}
    onChange=${(v) => saveAt(path, parse ? parse(v) : v)}
    options=${options}
    ...${rest}
  />`;
}

/** Valor de solo lectura (ids internos que usan reglas y citas). */
export function CReadOnly({ path, label, hint }) {
  const value = useConfigValue(path);
  return html`<div class="field">
    <p class="field__label">${label}</p>
    <p class="adm-mono text-sm">${value == null || value === '' ? '—' : String(value)}</p>
    ${hint && html`<p class="field__hint">${hint}</p>`}
  </div>`;
}

/** Etiquetas separadas por coma → lista. */
export function TagsField({ path, label = 'Etiquetas', hint = 'Separe con comas. Las reglas y el puntaje de prioridad las usan.' }) {
  const list = useConfigValue(path) || [];
  const d = useDraft(
    list.join(', '),
    (text) => saveAt(path, [...new Set(String(text).split(',').map((t) => t.trim()).filter(Boolean))]),
    { path },
  );
  return html`<${TextField} label=${label} hint=${hint} value=${d.draft} onChange=${d.onChange} onBlur=${d.onBlur} placeholder="orto, alta_evidencia" />`;
}

// ---------------------------------------------------------------------------
// Agrupadores y listas

/** Tarjeta de un grupo de campos. */
/**
 * Grupo de campos. `why`: la referencia legal o el motivo, en un «¿Por qué?» plegado para no llenar la pantalla
 * de siglas (el subtítulo se queda en palabras simples).
 */
export function Group({ title, subtitle, icon, action, id, why, children }) {
  return html`<${Card} id=${id} class="adm-group">
    <${CardHeader} title=${title} subtitle=${subtitle} icon=${icon} action=${action} />
    <div class="stack">
      ${why && html`<${WhyNote}>${why}</${WhyNote}>`}
      ${children}
    </div>
  </${Card}>`;
}

/** «¿Por qué?» plegado: referencia legal o motivo de una regla, sin estorbar. */
export function WhyNote({ label = '¿Por qué?', children }) {
  return html`<details class="adm-legal">
    <summary><${Icon} name="info" size=${14} />${label}</summary>
    <div class="adm-legal__body">${children}</div>
  </details>`;
}

/**
 * Quita un elemento con opción de deshacer. Lo que se estaba escribiendo en ese elemento se descarta
 * (antes podía guardarse tarde sobre el elemento vecino).
 */
export function removeWithUndo(path, index, label = 'Elemento eliminado') {
  const removed = removeItem(path, index);
  if (removed === undefined) return;
  toast(label, {
    tone: 'neutral',
    duration: 6000,
    action: { label: 'Deshacer', onClick: () => insertItem(path, index, removed) },
  });
}

/**
 * Botones subir / bajar / eliminar de un elemento de lista.
 * name: nombre del elemento para el lector de pantalla («Eliminar «Precios y pagos»» en vez de solo «Eliminar»).
 */
export function ItemControls({ path, index, length, removable = true, removeLabel = 'Eliminar', onRemove, name }) {
  const named = (verb) => (name ? `${verb} «${name}»` : verb);
  return html`<div class="adm-item-controls">
    <${IconButton} icon="chevron-up" label=${named('Subir')} size="sm" disabled=${index === 0} onClick=${() => moveItem(path, index, index - 1)} />
    <${IconButton} icon="chevron-down" label=${named('Bajar')} size="sm" disabled=${index >= length - 1} onClick=${() => moveItem(path, index, index + 1)} />
    ${removable &&
    html`<${IconButton} icon="trash" label=${named(removeLabel)} size="sm" onClick=${() => (onRemove ? onRemove(index) : removeWithUndo(path, index))} />`}
  </div>`;
}

/** Lista de textos (p. ej., checklist de señales, "qué incluye"). */
export function StringList({ path, label, hint, addLabel = 'Agregar', compliance = false, placeholder, max, newValue = '' }) {
  const list = useConfigValue(path) || [];
  const base = toPath(path);
  const keys = listKeys(base, list);
  return html`<div class="adm-list-editor">
    <div>
      <p class="field__label">${label}</p>
      ${hint && html`<p class="field__hint">${hint}</p>`}
    </div>
    ${list.map(
      (_, i) => html`<div key=${keys[i]} class="adm-list-row">
        <div class="grow">
          <${CText} path=${[...base, i]} aria-label=${`${label} ${i + 1}`} compliance=${compliance} placeholder=${placeholder} />
        </div>
        <${ItemControls} path=${base} index=${i} length=${list.length} name=${(list[i] && String(list[i]).slice(0, 40)) || `${label} ${i + 1}`} />
      </div>`,
    )}
    <div>
      <${Button} variant="ghost" size="sm" icon="plus" disabled=${Boolean(max) && list.length >= max} onClick=${() => pushItem(base, newValue)}>
        ${addLabel}${max ? ` (máx. ${max})` : ''}
      </${Button}>
    </div>
  </div>`;
}

function fieldFor(f, path) {
  const common = { path, label: f.label, hint: f.hint };
  if (f.render) return f.render(path);
  if (f.type === 'toggle') return html`<${CToggle} ...${common} />`;
  if (f.type === 'number') return html`<${CNumber} ...${common} min=${f.min} max=${f.max} unit=${f.unit} allowEmpty=${f.allowEmpty} />`;
  if (f.type === 'date') return html`<${CDate} ...${common} />`;
  if (f.type === 'select') return html`<${CSelect} ...${common} options=${f.options} parse=${f.parse} />`;
  if (f.type === 'strings') return html`<${StringList} ...${common} compliance=${f.compliance} addLabel=${f.addLabel} />`;
  return html`<${CText} ...${common} multiline=${f.type === 'textarea'} rows=${f.rows || 3} compliance=${f.compliance} placeholder=${f.placeholder} validate=${f.validate} />`;
}

/** Nombre corto de un elemento para las etiquetas accesibles (itemTitle puede devolver texto o nada). */
function itemName(title, i) {
  const text = typeof title === 'string' || typeof title === 'number' ? String(title).trim() : '';
  return text ? text.slice(0, 40) : `elemento ${i + 1}`;
}

/**
 * Lista de objetos editables (propuestas de valor, FAQs, testimonios...).
 * fields: [{ key, label, type?: 'text'|'textarea'|'number'|'toggle'|'select'|'strings', compliance?, validate?, wide?, more? }]
 * Con `itemSummary` cada elemento se muestra plegado en un renglón («Ortopedia · $8,000 – $18,000 · …») y se
 * abre al tocarlo; los campos con `more: true` van dentro de «Más» (`moreLabel`). Un elemento recién agregado se abre solo.
 */
export function ObjectList({ path, label, hint, fields, newItem, itemTitle, itemSummary, moreLabel = 'Más', addLabel = 'Agregar', max, columns = 1, onRemove, canRemove }) {
  const list = useConfigValue(path) || [];
  const base = toPath(path);
  const keys = listKeys(base, list);
  const [openKeys, setOpenKeys] = useState(() => new Set());
  const [openIndex, setOpenIndex] = useState(null);
  const newKey = openIndex != null ? keys[openIndex] : null;
  useEffect(() => {
    if (!newKey) return;
    setOpenKeys((s) => new Set(s).add(newKey));
    setOpenIndex(null);
  }, [newKey]);
  const folding = typeof itemSummary === 'function';
  const toggle = (key) =>
    setOpenKeys((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const add = () => {
    setOpenIndex(list.length);
    pushItem(base, newItem());
  };
  const main = fields.filter((f) => !(folding && f.more));
  const more = folding ? fields.filter((f) => f.more) : [];
  const renderFields = (list_, i) =>
    html`<div class=${`adm-fields adm-fields--${columns}`}>
      ${list_.map((f) => html`<div key=${f.key} class=${f.wide ? 'adm-span-all' : ''}>${fieldFor(f, [...base, i, f.key])}</div>`)}
    </div>`;
  return html`<div class="adm-list-editor">
    ${(label || hint) &&
    html`<div>
      ${label && html`<p class="field__label">${label}</p>`}
      ${hint && html`<p class="field__hint">${hint}</p>`}
    </div>`}
    ${list.map((item, i) => {
      const title = (itemTitle && itemTitle(item, i)) || `#${i + 1}`;
      const open = !folding || openKeys.has(keys[i]);
      return html`<div key=${keys[i]} class=${folding ? `adm-item adm-item--fold${open ? ' is-open' : ''}` : 'adm-item'}>
        <div class="adm-item__head">
          ${folding
            ? html`<button type="button" class="adm-item__toggle" aria-expanded=${open} onClick=${() => toggle(keys[i])}>
                <span class="adm-item__chevron" aria-hidden="true"></span>
                <span class="adm-item__heading">
                  <span class="fw-700 adm-item__title">${title}</span>
                  <span class="adm-item__line">${itemSummary(item, i)}</span>
                </span>
              </button>`
            : html`<span class="fw-700 truncate">${title}</span>`}
          <${ItemControls}
            path=${base}
            index=${i}
            length=${list.length}
            onRemove=${onRemove}
            removable=${canRemove ? canRemove(item, i) : true}
            name=${itemName(itemTitle ? itemTitle(item, i) : '', i)}
          />
        </div>
        ${open && renderFields(main, i)}
        ${open &&
        more.length > 0 &&
        html`<details class="adm-details">
          <summary>${moreLabel}</summary>
          ${renderFields(more, i)}
        </details>`}
      </div>`;
    })}
    <div>
      <${Button} variant="secondary" size="sm" icon="plus" disabled=${Boolean(max) && list.length >= max} onClick=${add}>
        ${addLabel}
      </${Button}>
    </div>
  </div>`;
}

/** Horario semanal [{ dow, start, end }] (sedes propias y horario de atención de mensajes). */
export function WeeklyHours({ path, label, hint }) {
  const list = useConfigValue(path) || [];
  const base = toPath(path);
  const keys = listKeys(base, list);
  return html`<div class="adm-list-editor">
    <div>
      <p class="field__label">${label}</p>
      ${hint && html`<p class="field__hint">${hint}</p>`}
    </div>
    <div class="adm-week-hours">
      ${DOW_ORDER.map((dow) => {
        const rows = list.map((h, i) => ({ h, i })).filter(({ h }) => Number(h.dow) === dow);
        return html`<div key=${dow} class="adm-week-hours__day">
          <p class="fw-700 text-sm">${DOW_LABELS[dow]}</p>
          <div class="stack-sm">
            ${rows.length === 0 && html`<p class="text-sm text-subtle">Cerrado</p>`}
            ${rows.map(
              ({ h, i }) => html`<div key=${keys[i]} class="adm-time-row">
                <${CTime} path=${[...base, i, 'start']} aria-label=${`${DOW_LABELS[dow]}: inicio`} />
                <span aria-hidden="true">–</span>
                <${CTime} path=${[...base, i, 'end']} aria-label=${`${DOW_LABELS[dow]}: fin`} />
                <${IconButton} icon="trash" label="Quitar horario" size="sm" onClick=${() => removeWithUndo(base, i, 'Horario quitado')} />
                ${E.timeToMinutes(h.end) <= E.timeToMinutes(h.start) && html`<p class="field__error adm-span-all">El fin debe ser después del inicio.</p>`}
              </div>`,
            )}
            <div>
              <${Button} variant="link" size="sm" icon="plus" onClick=${() => pushItem(base, { dow, start: rows.length ? '16:00' : '10:00', end: rows.length ? '19:00' : '14:00' })}>
                Agregar horario
              </${Button}>
            </div>
          </div>
        </div>`;
      })}
    </div>
  </div>`;
}
