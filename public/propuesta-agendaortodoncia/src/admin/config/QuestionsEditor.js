// Preguntas del flujo (las mismas en landing y bot): orden, texto, tipo, canal, cuándo se muestran (showIf)
// y opciones con etiquetas y puntos por dimensión. Las claves reservadas no se borran (el motor las usa).
import { html, useState } from '../../vendor.js';
import { useStore, getState, updateConfig } from '../../store.js';
import { navigate } from '../../router.js';
import * as E from '../../engine/index.js';
import {
  Badge, Button, Checkbox, ChoiceGroup, ConfirmDialog, EmptyState, Icon, IconButton, NumberStepper, Textarea, Toggle, toast,
} from '../../ui/index.js';
import { appHref, conditionText, saveAt, uniqueId } from '../lib.js';
import { ConditionEditor } from './ConditionEditor.js';
import { Group, CText, CNumber, CToggle, CSelect, CReadOnly, TagsField, ObjectList, removeWithUndo } from './fields.js';

const PHASES = [
  { id: 'perfil', label: 'Perfil', hint: 'Antes de ver horarios. Definen segmento, prioridad y ruta.' },
  { id: 'cierre', label: 'Cierre', hint: 'Después de elegir horario.' },
];
const CHANNEL_OPTIONS = [
  { value: 'both', label: 'Landing y bot' },
  { value: 'web', label: 'Solo landing' },
  { value: 'bot', label: 'Solo bot de WhatsApp' },
];
const RESERVED = new Set(Object.values(E.RESERVED_KEYS));
// Reservadas que el flujo necesita siempre: no se pueden volver opcionales.
const CORE_REQUIRED = new Set([E.RESERVED_KEYS.who, E.RESERVED_KEYS.age, E.RESERVED_KEYS.sede, E.RESERVED_KEYS.healthConsent, E.RESERVED_KEYS.contact]);
const isTagLeaf = (l) => l.op === 'tag' || l.op === 'ntag';
const tagsOf = (q) => (q?.options || []).flatMap((o) => o.tags || []);
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const MAX_ROW_TITLE = 24; // título de fila en una lista de WhatsApp
const hasOptions = (type) => ['single', 'multi', 'sede'].includes(type);

/** Dónde se usa la clave de una pregunta (reglas de ruta y showIf de otras preguntas). */
export function questionRefs(config, key, selfId) {
  const questions = config.questions || [];
  // Una condición "cualquier pregunta tiene la etiqueta X" depende de esta pregunta si solo ella da esa etiqueta.
  const own = new Set(tagsOf(questions.find((q) => q.key === key)));
  const others = new Set(questions.filter((q) => q.key !== key).flatMap(tagsOf));
  const usesKey = (l) => l.q === key || (l.q === '*' && isTagLeaf(l) && own.has(l.value) && !others.has(l.value));
  const refs = [];
  for (const r of config.routing?.rules || []) if (E.leaves(r.when).some(usesKey)) refs.push(`regla ${r.id}`);
  for (const q of questions) {
    if (q.id !== selfId && E.leaves(q.showIf).some(usesKey)) refs.push(`pregunta «${q.short || q.text}»`);
  }
  return refs;
}

/** Condiciones que usan una opción concreta (por valor). */
const OPTION_ICONS = [
  { value: '', label: 'Sin ícono' },
  { value: 'child', label: 'Niño o niña' },
  { value: 'teen', label: 'Adolescente' },
  { value: 'adult', label: 'Adulto' },
  { value: 'family', label: 'Familia' },
  { value: 'patient', label: 'Paciente' },
  { value: 'car', label: 'Traslado' },
  { value: 'map-pin', label: 'Lugar' },
  { value: 'calendar', label: 'Fecha' },
  { value: 'chat', label: 'Conversación' },
];

function optionRefs(config, key, optionId) {
  const questions = config.questions || [];
  const question = questions.find((q) => q.key === key);
  const option = (question?.options || []).find((o) => String(o.id) === String(optionId));
  const optionTags = new Set(option?.tags || []);
  // Etiquetas que da otra opción (de esta pregunta o, para '*', de cualquier pregunta): quitar esta no rompe la condición.
  const elsewhere = (tag, anyQuestion) =>
    questions.some((q) => (anyQuestion || q.key === key) && (q.options || []).some((o) => o !== option && (o.tags || []).includes(tag)));
  const byTag = (l) => isTagLeaf(l) && (l.q === key || l.q === '*') && optionTags.has(l.value) && !elsewhere(l.value, l.q === '*');
  const byValue = (l) => l.q === key && !isTagLeaf(l) && E.asArray(l.value).map(String).includes(String(optionId));
  const uses = (cond) => E.leaves(cond).some((l) => byValue(l) || byTag(l));
  return [
    ...(config.routing?.rules || []).filter((r) => uses(r.when)).map((r) => `regla ${r.id}`),
    ...(config.questions || []).filter((q) => uses(q.showIf)).map((q) => `pregunta «${q.short || q.text}»`),
  ];
}

/** Preguntas cuya condición usa una pregunta que va después (no se cumpliría nunca). */
function lateRefs(config, question) {
  const orderOf = new Map((config.questions || []).map((q) => [q.key, q.order ?? 0]));
  return E.leaves(question.showIf)
    .map((l) => l.q)
    .filter((k) => orderOf.has(k) && orderOf.get(k) >= (question.order ?? 0));
}

export function QuestionsEditor({ params = [] }) {
  const id = params[0];
  return id ? html`<${QuestionDetail} key=${id} questionId=${id} />` : html`<${QuestionsList} />`;
}

// ---------------------------------------------------------------------------
// Lista por fase

function reorder(phaseList, from, to) {
  if (to < 0 || to >= phaseList.length) return;
  const ids = phaseList.map((q) => q.id);
  const [moved] = ids.splice(from, 1);
  ids.splice(to, 0, moved);
  const values = phaseList.map((q) => q.order ?? 0).sort((a, b) => a - b);
  for (let i = 1; i < values.length; i++) if (values[i] <= values[i - 1]) values[i] = values[i - 1] + 1;
  updateConfig((c) => {
    ids.forEach((qid, i) => {
      const q = c.questions.find((x) => x.id === qid);
      if (q) q.order = values[i];
    });
  });
}

/** Errores que rompen el flujo (preguntas reservadas). */
function ConfigErrors({ config, keyFilter }) {
  const errors = E.validateConfig(config).filter((e) => !keyFilter || e.key === keyFilter);
  if (!errors.length) return null;
  return html`<div class="callout callout--danger" role="alert">
    <${Icon} name="alert" size=${18} />
    <div>
      <p class="callout__title">Hay que corregir esto para que el flujo funcione</p>
      <ul class="adm-bullets text-sm">${errors.map((e, i) => html`<li key=${i}>${e.message}</li>`)}</ul>
    </div>
  </div>`;
}

function QuestionsList() {
  const config = useStore((s) => s.config);
  const sorted = [...config.questions].sort(byOrder);
  const add = () => {
    const c = getState().config;
    const perfil = c.questions.filter((q) => (q.phase || 'perfil') === 'perfil');
    const id = uniqueId('q_nueva', c.questions.map((q) => q.id));
    const key = uniqueId('pregunta_nueva', c.questions.map((q) => q.key));
    saveAt('questions', [
      ...c.questions,
      {
        id, key, order: Math.max(0, ...perfil.map((q) => q.order ?? 0)) + 1, phase: 'perfil', type: 'single', channel: 'both',
        short: 'Pregunta nueva', text: '', help: '', required: false, sensitive: false, showIf: null,
        options: [{ id: 'opcion_1', label: 'Opción 1', icon: '', hint: '', tags: [], points: {} }],
      },
    ]);
    navigate(`/app/config/preguntas/${id}`);
  };
  return html`<div class="stack-lg">
    <${ConfigErrors} config=${config} />
    <div class="callout callout--brand">
      <p class="text-sm">
        Las mismas preguntas se usan en la landing (una por pantalla) y en el bot (botones o lista). Se muestran en este orden y solo si
        se cumple su condición. Las marcadas con <${Icon} name="lock" size=${14} /> las usa el motor: se editan, pero no se borran.
      </p>
    </div>
    ${PHASES.map((phase) => {
      const list = sorted.filter((q) => (q.phase || 'perfil') === phase.id);
      return html`<${Group} key=${phase.id} icon="list" title=${`${phase.label} (${list.length})`} subtitle=${phase.hint}>
        <ul class="list">
          ${list.map((q, i) => {
            const late = lateRefs(config, q);
            return html`<li key=${q.id} class="list-item adm-lead-row">
              <a class="adm-lead-row__main" href=${appHref('config', 'preguntas', q.id)}>
                <span class="adm-q-num tabular">${i + 1}</span>
                <span class="list-item__body">
                  <span class="list-item__title">
                    ${RESERVED.has(q.key) && html`<${Icon} name="lock" size=${14} /> `}${q.short || q.text || q.key}
                  </span>
                  <span class="list-item__meta">${q.text}</span>
                  <span class="adm-row-badges">
                    <${Badge} size="sm" tone="neutral">${E.QUESTION_TYPES[q.type]?.label || q.type}</${Badge}>
                    ${q.channel && q.channel !== 'both' && html`<${Badge} size="sm" tone="info">${q.channel === 'web' ? 'Solo landing' : 'Solo bot'}</${Badge}>`}
                    ${q.sensitive && html`<${Badge} size="sm" tone="warning">Dato de salud</${Badge}>`}
                    ${!q.required && html`<${Badge} size="sm" tone="neutral">Opcional</${Badge}>`}
                    ${q.showIf && html`<span class="text-xs text-muted">Si: ${conditionText(q.showIf, config)}</span>`}
                  </span>
                  ${late.length > 0 &&
                  html`<span class="text-xs text-danger">Su condición usa una pregunta que va después (${late.join(', ')}): no se mostrará.</span>`}
                </span>
              </a>
              <div class="adm-lead-row__side adm-item-controls">
                <${IconButton} icon="chevron-up" label="Subir" size="sm" disabled=${i === 0} onClick=${() => reorder(list, i, i - 1)} />
                <${IconButton} icon="chevron-down" label="Bajar" size="sm" disabled=${i === list.length - 1} onClick=${() => reorder(list, i, i + 1)} />
              </div>
            </li>`;
          })}
        </ul>
      </${Group}>`;
    })}
    <div><${Button} variant="secondary" icon="plus" onClick=${add}>Agregar pregunta</${Button}></div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Detalle

function QuestionDetail({ questionId }) {
  const config = useStore((s) => s.config);
  const leads = useStore((s) => s.leads);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const index = config.questions.findIndex((q) => q.id === questionId);
  if (index < 0) {
    return html`<${EmptyState} icon="list" title="No encontramos esa pregunta" action=${html`<${Button} href=${appHref('config', 'preguntas')} variant="secondary">Ver preguntas</${Button}>`} />`;
  }
  const q = config.questions[index];
  const base = ['questions', index];
  const p = (k) => [...base, k];
  const reserved = RESERVED.has(q.key);
  const refs = questionRefs(config, q.key, q.id);
  const answered = leads.some((l) => l.answers && q.key in l.answers);
  const keyLocked = reserved || refs.length > 0 || answered;
  const earlier = config.questions.filter((x) => x.id !== q.id && (x.order ?? 0) < (q.order ?? 0));
  const late = lateRefs(config, q);
  const isWho = q.key === E.RESERVED_KEYS.who;
  const dims = (config.scoring?.dimensions || []).filter((d) => d.id !== 'intent');
  const typeOptions = E.QUESTION_TYPE_LIST.filter((t) => t.id === q.type || !['contact', 'sede'].includes(t.id)).map((t) => ({ value: t.id, label: t.label }));

  const keyError = (t) => {
    if (!/^[a-z][a-z0-9_]*$/.test(t)) return 'Minúsculas, números y guion bajo; empieza con letra';
    if (config.questions.some((x) => x.id !== q.id && x.key === t)) return 'Otra pregunta ya usa esa clave';
    return '';
  };
  const removeOption = (i) => {
    const option = q.options[i];
    const uses = optionRefs(getState().config, q.key, option.id);
    if (uses.length) return toast(`No se puede quitar: la usa ${uses.join(', ')}. Cambie esas condiciones primero.`, { tone: 'warning', duration: 6000 });
    removeWithUndo(p('options'), i, 'Opción eliminada');
  };
  const remove = () => {
    updateConfig((c) => {
      c.questions = c.questions.filter((x) => x.id !== q.id);
    });
    toast('Pregunta eliminada', { tone: 'neutral' });
    navigate('/app/config/preguntas');
  };

  const optionFields = [
    { key: 'label', label: 'Texto de la opción', compliance: true, wide: true },
    ['single', 'multi'].includes(q.type) && {
      key: 'short',
      label: `Texto corto para WhatsApp (máx. ${MAX_ROW_TITLE})`,
      hint: 'Título de la fila en la lista del bot. Si lo deja vacío y el texto no cabe, se recorta.',
      compliance: true,
      wide: true,
      validate: (t) => (t.length > MAX_ROW_TITLE ? `Máximo ${MAX_ROW_TITLE} caracteres` : ''),
    },
    { key: 'hint', label: 'Aclaración (opcional)', compliance: true, wide: true },
    {
      key: 'icon',
      label: 'Ícono (opcional)',
      type: 'select',
      hint: 'Ícono de línea que acompaña la opción en la landing. No se usan emojis.',
      options: OPTION_ICONS,
      parse: (v) => v || '',
    },
    { key: 'id', render: (path) => html`<${CReadOnly} path=${path} label="Id" hint="Lo usan las condiciones." />` },
    { key: 'tags', wide: true, render: (path) => html`<${TagsField} path=${path} />` },
    { key: 'points', wide: true, render: (path) => html`<${PointsField} path=${path} dims=${dims} />` },
    q.type === 'multi' && { key: 'exclusive', label: 'Excluye a las demás (p. ej., «Nada en especial»)', type: 'toggle', wide: true },
    isWho && {
      key: 'segment',
      label: 'Segmento si no hay edad',
      type: 'select',
      wide: true,
      options: [{ value: '', label: 'Ninguno (lo decide la edad)' }, ...E.SEGMENT_LIST.map((s) => ({ value: s.id, label: s.label }))],
      parse: (v) => v || null,
    },
  ].filter(Boolean);

  return html`<div class="stack-lg">
    <${ConfigErrors} config=${config} keyFilter=${reserved ? q.key : null} />
    ${reserved &&
    html`<div class="callout callout--brand">
      <p class="text-sm">
        <${Icon} name="lock" size=${14} /> Pregunta del motor (<code>${q.key}</code>): puede cambiar textos y opciones, pero no la clave, el
        tipo, la fase, el canal, si es dato de salud ni cuándo se muestra.
      </p>
    </div>`}

    <${Group} icon="message" title="Pregunta">
      <${CText} path=${p('text')} label="Texto de la pregunta" multiline rows=${2} compliance />
      <div class="adm-fields adm-fields--2">
        <${CText} path=${p('short')} label="Nombre corto (bandeja y reglas)" />
        ${keyLocked
          ? html`<${CReadOnly}
              path=${p('key')}
              label="Clave"
              hint=${reserved ? 'Reservada por el motor.' : refs.length ? `La usan: ${refs.join(', ')}.` : 'Ya hay pacientes con respuesta.'}
            />`
          : html`<${CText} path=${p('key')} label="Clave" validate=${keyError} hint="Interna. Se usa en condiciones y respuestas." />`}
      </div>
      <${CText} path=${p('help')} label="Ayuda bajo la pregunta" multiline rows=${2} compliance />
      ${(q.textVariants || []).length > 0 && html`<${TextVariants} base=${p('textVariants')} variants=${q.textVariants} config=${config} />`}
      ${q.type === 'contact' &&
      html`<div class="adm-fields adm-fields--2">
        <${CText} path=${p('textNoBooking')} label="Texto si no se aparta cita" hint="Urgencia, referir o llamada." compliance />
        <${CText} path=${p('helpNoBooking')} label="Ayuda si no se aparta cita" compliance />
        <${CText} path=${p('textWaitlist')} label="Texto para lista de espera" compliance />
        <${CText} path=${p('helpWaitlist')} label="Ayuda para lista de espera" compliance />
      </div>`}
      <div class="adm-fields adm-fields--3">
        ${reserved
          ? html`<div class="field"><p class="field__label">Tipo</p><p class="text-sm">${E.QUESTION_TYPES[q.type]?.label || q.type}</p></div>`
          : html`<${CSelect} path=${p('type')} label="Tipo" options=${typeOptions} />`}
        ${reserved
          ? html`<div class="field"><p class="field__label">Fase</p><p class="text-sm">${PHASES.find((ph) => ph.id === (q.phase || 'perfil'))?.label}</p></div>
              <div class="field"><p class="field__label">Canal</p><p class="text-sm">${CHANNEL_OPTIONS.find((c) => c.value === (q.channel || 'both'))?.label}</p></div>`
          : html`<${CSelect} path=${p('phase')} label="Fase" options=${PHASES.map((ph) => ({ value: ph.id, label: ph.label }))} />
              <${CSelect} path=${p('channel')} label="Canal" options=${CHANNEL_OPTIONS} />`}
      </div>
      <div class="adm-fields adm-fields--2">
        <${CToggle} path=${p('required')} label="Obligatoria" disabled=${CORE_REQUIRED.has(q.key)} />
        <${CToggle}
          path=${p('sensitive')}
          label="Dato de salud (sensible)"
          hint=${reserved ? 'Fijo en preguntas del motor.' : 'Solo se pregunta si autorizó el uso de datos de salud.'}
          disabled=${reserved}
        />
        ${!reserved && ['single', 'multi'].includes(q.type) &&
        html`<${Toggle}
          checked=${q.role === 'motivo'}
          onChange=${(on) => saveAt(p('role'), on ? 'motivo' : null)}
          label="Es el motivo de consulta"
          hint="Se muestra como «Motivo» en la ficha y cuenta para «Cita bien perfilada»."
        />`}
      </div>
      ${q.type === 'number' &&
      html`<div class="adm-fields adm-fields--3">
        <${CText} path=${p('unit')} label="Unidad" placeholder="años" />
        <${CNumber} path=${p('min')} label="Mínimo" allowEmpty />
        <${CNumber} path=${p('max')} label="Máximo" allowEmpty />
      </div>`}
      <${CNumber} path=${p('order')} label="Posición (orden)" hint="Menor = antes. También puede subir o bajar en la lista." />
    </${Group}>

    <${Group} icon="filter" title="Cuándo se muestra" subtitle="Solo con respuestas de preguntas anteriores o el segmento calculado">
      ${reserved
        ? html`<p class="text-sm">${q.showIf ? conditionText(q.showIf, config) : 'Siempre'} <span class="text-muted">(fijo en preguntas del motor)</span></p>`
        : html`<${ConditionEditor}
            value=${q.showIf}
            onChange=${(cond) => saveAt(p('showIf'), cond)}
            config=${config}
            questions=${earlier}
            emptyLabel="Siempre"
          />`}
      ${late.length > 0 && html`<div class="callout callout--danger"><p class="text-sm">La condición usa ${late.join(', ')}, que va después: nunca se cumplirá. Cambie el orden o la condición.</p></div>`}
    </${Group}>

    ${hasOptions(q.type) &&
    html`<${Group} icon="list" title=${`Opciones (${q.options?.length || 0})`} subtitle="Etiquetas para reglas; puntos para la prioridad (se toma la opción con más puntos por criterio)">
      ${q.type === 'sede' && html`<p class="text-sm text-muted">Las sedes activas se agregan solas. Aquí van solo opciones extra (p. ej., «Otra ciudad»).</p>`}
      <${ObjectList}
        path=${p('options')}
        columns=${2}
        fields=${optionFields}
        onRemove=${removeOption}
        itemTitle=${(o) => o.label || 'Opción nueva'}
        newItem=${() => {
          const ids = (getState().config.questions[index]?.options || []).map((o) => String(o.id));
          return { id: uniqueId(`opcion_${ids.length + 1}`, ids), label: '', icon: '', hint: '', tags: [], points: {} };
        }}
        addLabel="Agregar opción"
      />
    </${Group}>`}

    <${Group} icon="eye" title="Vista previa" subtitle="Así se ve en la landing. En WhatsApp: botones si son 3 opciones cortas; si no, lista.">
      <${QuestionPreview} key=${`${q.id}-${q.type}`} question=${E.questionByKey(config, q.key) || q} config=${config} />
    </${Group}>

    ${!reserved &&
    html`<${Group} icon="trash" title="Eliminar pregunta">
      ${refs.length
        ? html`<p class="text-sm text-muted">No se puede eliminar: la usan ${refs.join(', ')}.</p>`
        : html`<div><${Button} variant="danger" size="sm" icon="trash" onClick=${() => setConfirmDelete(true)}>Eliminar pregunta</${Button}></div>`}
    </${Group}>`}

    <${ConfirmDialog} open=${confirmDelete} onClose=${() => setConfirmDelete(false)} onConfirm=${remove} title="¿Eliminar la pregunta?" confirmLabel="Eliminar" danger>
      <p>Deja de preguntarse en la landing y el bot. Las respuestas que ya dieron los pacientes no se borran.</p>
    </${ConfirmDialog}>
  </div>`;
}

/**
 * Variantes del texto según el caso (question.textVariants): p. ej., «¿Qué edad tiene?» si la valoración es para quien
 * escribe. Gana la primera que coincide; si ninguna, se usa el texto general. La landing y el bot usan las mismas.
 */
function TextVariants({ base, variants, config }) {
  return html`<div class="adm-list-editor">
    <div>
      <p class="field__label">Texto según el caso</p>
      <p class="field__hint">Si se cumple el caso, la landing y el bot preguntan así; si ninguno aplica, usan el texto de arriba.</p>
    </div>
    ${variants.map(
      (v, i) => html`<div key=${i} class="adm-item">
        <p class="text-sm fw-700">Si ${conditionText(v.when, config)}</p>
        <${CText} path=${[...base, i, 'text']} label="Texto en este caso" multiline rows=${2} compliance />
        ${v.help != null && html`<${CText} path=${[...base, i, 'help']} label="Ayuda en este caso" multiline rows=${2} compliance />`}
      </div>`,
    )}
  </div>`;
}

/** Puntos de una opción por dimensión del puntaje (la intención se calcula sola). */
function PointsField({ path, dims }) {
  return html`<div class="field">
    <p class="field__label">Puntos para la prioridad</p>
    <div class="adm-fields adm-fields--3">
      ${dims.map((d) => html`<${CNumber} key=${d.id} path=${[...path, d.id]} label=${d.label} min=${0} max=${Number(d.max) || 100} allowEmpty />`)}
    </div>
    <p class="field__hint">Vacío o 0: no suma. Cada criterio se topa en su máximo (ver Puntaje de prioridad).</p>
  </div>`;
}

function QuestionPreview({ question: q, config }) {
  const [value, setValue] = useState(q.type === 'multi' ? [] : undefined);
  let control;
  if (q.type === 'single' || q.type === 'sede') {
    control = html`<${ChoiceGroup} options=${q.options || []} value=${value} onChange=${setValue} label=${q.text} />`;
  } else if (q.type === 'multi') {
    control = html`<${ChoiceGroup} multi options=${q.options || []} value=${value} onChange=${setValue} label=${q.text} />`;
  } else if (q.type === 'number') {
    control = html`<${NumberStepper} value=${value ?? ''} onChange=${setValue} min=${q.min ?? 0} max=${q.max ?? 999} unit=${q.unit} label=${q.short || q.text} />`;
  } else if (q.type === 'text') {
    control = html`<${Textarea} rows=${3} value=${value ?? ''} onChange=${setValue} aria-label=${q.text} />`;
  } else if (q.type === 'consent') {
    control = html`<${Checkbox} checked=${value === true} onChange=${setValue} label=${config.legal?.healthConsentText || 'Autorizo'} />`;
  } else {
    control = html`<ul class="text-sm text-muted">${(q.fields || []).map((f) => html`<li key=${f}>${f}</li>`)}</ul>`;
  }
  return html`<div class="adm-q-preview">
    <p class="h4">${q.text || html`<span class="text-subtle">Sin texto</span>`}</p>
    ${q.help && html`<p class="text-sm text-muted">${q.help}</p>`}
    ${control}
  </div>`;
}
