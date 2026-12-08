// Editor visual simple de condiciones (showIf de preguntas y "cuándo" de reglas de ruta).
// Condition = null | { q, op, value } | { all: [...] } | { any: [...] } (un nivel de grupos anidados).
import { html } from '../../vendor.js';
import * as E from '../../engine/index.js';
import { Button, Chip, IconButton, Input, Segmented, Select } from '../../ui/index.js';
import { conditionText, tagCatalog } from '../lib.js';

const YES_NO = [
  { value: 'true', label: 'Sí' },
  { value: 'false', label: 'No' },
];

const DEFAULT_LEAF = { q: 'segment', op: 'eq', value: 'nino' };

const asGroup = (cond) => (!cond ? { all: [] } : Array.isArray(cond.all) || Array.isArray(cond.any) ? cond : { all: [cond] });
const modeOf = (group) => (Array.isArray(group.any) ? 'any' : 'all');
const itemsOf = (group) => group[modeOf(group)] || [];
const isGroup = (cond) => Boolean(cond) && (Array.isArray(cond.all) || Array.isArray(cond.any));

function opsFor(subject, question) {
  if (subject === '*') return ['tag', 'ntag'];
  if (subject === 'segment') return ['eq', 'neq', 'in', 'nin'];
  if (!question) return ['answered'];
  switch (question.type) {
    case 'number':
      return ['eq', 'neq', 'gte', 'lte', 'answered'];
    case 'consent':
      return ['eq', 'answered'];
    case 'text':
    case 'contact':
      return ['answered'];
    case 'multi':
      return ['in', 'nin', 'tag', 'ntag', 'answered'];
    default:
      return ['eq', 'neq', 'in', 'nin', 'tag', 'ntag', 'answered'];
  }
}

function optionsFor(subject, question) {
  if (subject === 'segment') return E.SEGMENT_LIST.map((s) => ({ id: s.id, label: s.short }));
  return (question?.options || []).map((o) => ({ id: o.id, label: o.label }));
}

function defaultValue(op, subject, question, ctx, previous) {
  if (op === 'tag' || op === 'ntag') return ctx.tags[0]?.value || '';
  if (op === 'answered') return true;
  if (op === 'in' || op === 'nin') return previous != null && !Array.isArray(previous) && typeof previous !== 'boolean' ? [previous] : Array.isArray(previous) ? previous : [];
  if (question?.type === 'number' || op === 'gte' || op === 'lte') return Number.isFinite(Number(previous)) && previous !== '' ? Number(previous) : 0;
  if (question?.type === 'consent') return true;
  if (Array.isArray(previous) && previous.length) return previous[0];
  const options = optionsFor(subject, question);
  return options.some((o) => String(o.id) === String(previous)) ? previous : options[0]?.id ?? '';
}

/**
 * @param {{ value, onChange(cond), config, questions?: object[] (preguntas que se pueden usar), emptyLabel? }} props
 */
export function ConditionEditor({ value, onChange: save, config, questions, emptyLabel = 'Siempre' }) {
  // Un grupo «todas» vacío se guarda como null («Siempre»): así la lista de reglas detecta bien lo que nunca se evalúa.
  const onChange = (cond) => save(E.normalizeCondition(cond));
  const ctx = {
    config,
    questions: (questions || config.questions).map((q) => E.questionByKey(config, q.key)).filter(Boolean),
    tags: tagCatalog(config),
  };
  const mode = value ? modeOf(asGroup(value)) : 'none';
  const setMode = (next) => {
    if (next === 'none') return onChange(null);
    const items = itemsOf(asGroup(value));
    onChange({ [next]: items.length ? items : [{ ...DEFAULT_LEAF }] });
  };
  return html`<div class="adm-cond">
    <${Segmented}
      size="sm"
      label="Cuándo aplica"
      value=${mode}
      onChange=${setMode}
      options=${[
        { id: 'none', label: emptyLabel },
        { id: 'all', label: 'Se cumplen todas' },
        { id: 'any', label: 'Se cumple alguna' },
      ]}
    />
    ${mode !== 'none' && html`<${GroupEditor} group=${asGroup(value)} onChange=${onChange} ctx=${ctx} depth=${0} />`}
    <p class="adm-cond__text"><span class="text-muted">Se lee:</span> ${conditionText(value, config)}</p>
    ${E.isNeverTrue(value) &&
    html`<p class="field__error" role="alert">Hay un grupo «alguna» sin condiciones: así nunca se cumple. Agregue una condición o quite el grupo.</p>`}
  </div>`;
}

function GroupEditor({ group, onChange, ctx, depth, onRemove }) {
  const mode = modeOf(group);
  const items = itemsOf(group);
  const setItems = (next) => onChange({ [mode]: next });
  const update = (i, next) => setItems(items.map((item, j) => (j === i ? next : item)));
  const remove = (i) => setItems(items.filter((_, j) => j !== i));
  return html`<div class=${depth ? 'adm-cond__group adm-cond__group--nested' : 'adm-cond__group'}>
    ${depth > 0 &&
    html`<div class="cluster cluster--between">
      <${Segmented}
        size="sm"
        label="Tipo de grupo"
        value=${mode}
        onChange=${(m) => onChange({ [m]: items })}
        options=${[{ id: 'all', label: 'Todas' }, { id: 'any', label: 'Alguna' }]}
      />
      <${IconButton} icon="trash" label="Quitar grupo" size="sm" onClick=${onRemove} />
    </div>`}
    ${items.map((item, i) =>
      isGroup(item)
        ? html`<${GroupEditor} key=${i} group=${item} onChange=${(next) => update(i, next)} onRemove=${() => remove(i)} ctx=${ctx} depth=${depth + 1} />`
        : html`<${LeafEditor} key=${i} leaf=${item} onChange=${(next) => update(i, next)} onRemove=${() => remove(i)} ctx=${ctx} joiner=${i > 0 ? (mode === 'all' ? 'y' : 'o') : ''} />`,
    )}
    <div class="cluster cluster--sm">
      <${Button} variant="ghost" size="sm" icon="plus" onClick=${() => setItems([...items, { ...DEFAULT_LEAF }])}>Condición</${Button}>
      ${depth === 0 && html`<${Button} variant="ghost" size="sm" icon="plus" onClick=${() => setItems([...items, { any: [{ ...DEFAULT_LEAF }] }])}>Grupo</${Button}>`}
    </div>
  </div>`;
}

function LeafEditor({ leaf, onChange, onRemove, ctx, joiner }) {
  const subject = leaf.q || 'segment';
  const question = ctx.questions.find((q) => q.key === subject) || null;
  const ops = opsFor(subject, question);
  const op = ops.includes(leaf.op) ? leaf.op : ops[0];

  const subjectOptions = [
    { value: 'segment', label: 'Segmento (calculado)' },
    { value: '*', label: 'Cualquier respuesta (etiquetas)' },
    ...ctx.questions.map((q) => ({ value: q.key, label: q.short || q.text })),
  ];
  if (!subjectOptions.some((o) => o.value === subject)) subjectOptions.push({ value: subject, label: `${subject} (no disponible)` });

  const setSubject = (q) => {
    const nextQuestion = ctx.questions.find((x) => x.key === q) || null;
    const nextOps = opsFor(q, nextQuestion);
    const nextOp = nextOps.includes(op) ? op : nextOps[0];
    onChange({ q, op: nextOp, value: defaultValue(nextOp, q, nextQuestion, ctx, undefined) });
  };
  const setOp = (nextOp) => onChange({ q: subject, op: nextOp, value: defaultValue(nextOp, subject, question, ctx, leaf.value) });
  const setValue = (value) => onChange({ q: subject, op, value });

  return html`<div class="adm-cond__leaf">
    ${joiner && html`<span class="adm-cond__joiner">${joiner}</span>`}
    <div class="adm-cond__controls">
      <${Select} aria-label="Pregunta o dato" value=${subject} onChange=${setSubject} options=${subjectOptions} />
      <${Select} aria-label="Operador" value=${op} onChange=${setOp} options=${ops.map((id) => ({ value: id, label: E.CONDITION_OPS[id]?.label || id }))} />
      <${ValueControl} op=${op} subject=${subject} question=${question} value=${leaf.value} onChange=${setValue} ctx=${ctx} />
    </div>
    <${IconButton} icon="x" label="Quitar condición" size="sm" onClick=${onRemove} />
  </div>`;
}

function ValueControl({ op, subject, question, value, onChange, ctx }) {
  if (op === 'tag' || op === 'ntag') {
    return html`<${Select} aria-label="Etiqueta" value=${value || ''} onChange=${onChange} options=${ctx.tags} placeholder="Elija etiqueta" />`;
  }
  if (op === 'answered' || question?.type === 'consent') {
    return html`<${Select} aria-label="Valor" value=${String(value !== false)} onChange=${(v) => onChange(v === 'true')} options=${YES_NO} />`;
  }
  if (question?.type === 'number' || op === 'gte' || op === 'lte') {
    return html`<${Input} type="number" aria-label="Valor" value=${value ?? ''} onChange=${(v) => onChange(v === '' ? 0 : v)} />`;
  }
  const options = optionsFor(subject, question);
  if (op === 'in' || op === 'nin') {
    const chosen = new Set(E.asArray(value).map(String));
    const toggle = (id) => onChange(chosen.has(String(id)) ? E.asArray(value).filter((v) => String(v) !== String(id)) : [...E.asArray(value), id]);
    return html`<div class="adm-chip-wrap adm-span-all" role="group" aria-label="Valores">
      ${options.map((o) => html`<${Chip} key=${o.id} selected=${chosen.has(String(o.id))} onClick=${() => toggle(o.id)}>${o.label}</${Chip}>`)}
      ${options.length === 0 && html`<span class="text-sm text-muted">Esta pregunta no tiene opciones.</span>`}
    </div>`;
  }
  if (options.length) {
    return html`<${Select} aria-label="Valor" value=${value == null ? '' : String(value)} onChange=${onChange} options=${options.map((o) => ({ value: o.id, label: o.label }))} />`;
  }
  return html`<${Input} aria-label="Valor" value=${value ?? ''} onChange=${onChange} />`;
}
