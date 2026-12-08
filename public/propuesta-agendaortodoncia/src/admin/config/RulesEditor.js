// Reglas de ruta (síntesis §5.4): en orden, gana la primera que coincide. Editor de condición y acción,
// modificadores M1–M4, mensajes de ruta y "Probar reglas" con un lead de ejemplo y su traza.
import { html, useState } from '../../vendor.js';
import { useStore, getState, updateConfig } from '../../store.js';
import { navigate } from '../../router.js';
import * as E from '../../engine/index.js';
import { Badge, Button, ConfirmDialog, EmptyState, IconButton, RouteBadge, Toggle, toast } from '../../ui/index.js';
import { appHref, conditionText, moveItem, saveAt, slugify, typeName, uniqueId } from '../lib.js';
import { ConditionEditor } from './ConditionEditor.js';
import { RuleTester } from './RuleTester.js';
import { ImpactPanel } from './ScoringEditor.js';
import { Group, CText, CNumber, CToggle, CSelect, CReadOnly } from './fields.js';
import { PriorityFlag } from '../chips.js';

const MODIFIER_HELP = {
  M1: 'Clínica aliada sin fecha con cupo dentro de las semanas de abajo: lista de espera y alternativa en el consultorio propio.',
  M2: 'Se agenda igual, como «pendiente de decisor». No cuenta como perfil completo.',
  M3: 'Puntaje bajo la prioridad media: recibe información para decidir con calma y puede agendar igual.',
  M4: 'Dos faltas sin aviso: se confirma por llamada. Anticipo solo si está activado en Ajustes.',
};

// Acciones que agendan: si la regla no fija el tipo de cita, el motor lo elige por la edad (typeIdForSegment).
const BOOKING_ACTIONS = new Set(['book', 'review', 'observe', 'control']);
const AUTO_TYPE_LABEL = 'Automático (según edad)';
const isAutoType = (action) => BOOKING_ACTIONS.has(action?.type) && !action?.appointmentTypeId;

/** "Niño/a o menor de 6 → Valoración de ortopedia · ..." con los tipos que el motor elegiría hoy. */
function autoTypeText(config) {
  const groups = [
    ['Niño/a', ['nino', 'menor6']],
    ['Adolescente o adulto', ['adolescente', 'adulto']],
    ['Ya es paciente', ['paciente']],
  ];
  return groups.map(([label, segments]) => `${label} → ${typeName(config, E.typeIdForSegment(config, segments[0]))}`).join(' · ');
}

/** Qué reglas y modificadores usan cada mensaje. */
function messageUsage(routing) {
  const usage = {};
  const add = (key, who) => key && (usage[key] = [...(usage[key] || []), who]);
  (routing.rules || []).forEach((r) => add(r.action?.messageKey, r.id));
  (routing.modifiers || []).forEach((m) => add(m.messageKey, m.id));
  return usage;
}

/**
 * Variantes de un mensaje de ruta según las respuestas (routing.messageVariants[key]), p. ej. «Es importante que
 * asista quien decide…» solo si decide otra persona. Gana la primera que coincide; si ninguna, el texto general.
 */
function MessageVariants({ messageKey, config }) {
  const variants = config.routing?.messageVariants?.[messageKey] || [];
  if (!variants.length) return null;
  return html`<div class="adm-list-editor">
    <div>
      <p class="field__label">Texto según el caso</p>
      <p class="field__hint">Si se cumple el caso, la landing y el bot dicen este texto; si no, el texto general de arriba.</p>
    </div>
    ${variants.map(
      (v, i) => html`<div key=${i} class="adm-item">
        <p class="text-sm fw-700">Si ${conditionText(v.when, config)}</p>
        <${CText} path=${['routing', 'messageVariants', messageKey, i, 'text']} label="Texto en este caso" multiline rows=${3} compliance />
      </div>`,
    )}
  </div>`;
}

export function RulesEditor({ params = [] }) {
  const id = params[0];
  if (id === 'probar') return html`<${TesterPage} />`;
  return id ? html`<${RuleDetail} key=${id} ruleId=${id} />` : html`<${RulesList} />`;
}

// ---------------------------------------------------------------------------
// Lista

function RulesList() {
  const config = useStore((s) => s.config);
  const routing = config.routing;
  const rules = routing.rules || [];
  const usage = messageUsage(routing);

  const add = () => {
    const state = getState();
    // Id nuevo que nunca choca con R11 (respaldo), con reglas existentes ni con ids que quedaron en leads.
    const usedIds = state.leads.map((l) => l.route?.ruleId).filter(Boolean);
    const id = E.nextRuleId(state.config.routing.rules, usedIds);
    updateConfig((draft) => {
      const list = draft.routing.rules;
      const defaultIndex = list.findIndex((r) => E.isAlwaysTrue(r.when));
      const rule = {
        id, name: 'Regla nueva', enabled: false,
        when: { q: 'segment', op: 'eq', value: 'nino' },
        // Sin tipo fijo: el motor elige la valoración según la edad.
        action: { type: 'book', appointmentTypeId: null, priority: false, messageKey: 'default' },
      };
      list.splice(defaultIndex >= 0 ? defaultIndex : list.length, 0, rule);
    });
    toast(`Regla ${id} creada desactivada: configúrela y actívela.`, { tone: 'info' });
    navigate(`/app/config/reglas/${id}`);
  };

  return html`<div class="stack-lg">
    <div class="callout callout--brand">
      <p class="text-sm">
        Se evalúan de arriba abajo y gana la primera que coincide. Después se aplican los modificadores. Una regla sin condición
        («Siempre») atrapa todo lo que llega a ella: déjela al final.
      </p>
      <div class="cluster cluster--sm">
        <${Button} size="sm" icon="play" href=${appHref('config', 'reglas', 'probar')}>Probar reglas</${Button}>
      </div>
    </div>

    <${Group} icon="route" title=${`Reglas (${rules.length})`} subtitle="Orden de evaluación">
      <ul class="list">
        ${rules.map((r, i) => {
          const after = rules.slice(0, i).find((x) => x.enabled !== false && E.isAlwaysTrue(x.when));
          return html`<li key=${r.id} class=${`list-item adm-lead-row${r.enabled === false ? ' is-muted' : ''}`}>
            <a class="adm-lead-row__main" href=${appHref('config', 'reglas', r.id)}>
              <span class="adm-q-num">${r.id}</span>
              <span class="list-item__body">
                <span class="list-item__title">${r.name}</span>
                <span class="list-item__meta">Si: ${conditionText(r.when, config)}</span>
                <span class="adm-row-badges">
                  <${RouteBadge} action=${r.action?.type} size="sm" />
                  ${r.action?.appointmentTypeId && html`<${Badge} size="sm" tone="neutral">${typeName(config, r.action.appointmentTypeId)}</${Badge}>`}
                  ${isAutoType(r.action) && html`<${Badge} size="sm" tone="neutral" title=${autoTypeText(config)}>${AUTO_TYPE_LABEL}</${Badge}>`}
                  ${E.isFallbackRuleId(r.id) && html`<${Badge} size="sm" tone="info">Respaldo</${Badge}>`}
                  ${r.action?.priority && html`<${PriorityFlag} size="sm" />`}
                  ${r.enabled === false && html`<${Badge} size="sm" tone="neutral">Desactivada</${Badge}>`}
                </span>
                ${after && html`<span class="text-xs text-danger">Nunca se evalúa: ${after.id} («Siempre») va antes.</span>`}
                ${!after && r.enabled !== false && E.isNeverTrue(r.when) && html`<span class="text-xs text-danger">Nunca coincide: tiene un grupo «alguna» vacío.</span>`}
              </span>
            </a>
            <div class="adm-lead-row__side adm-rule-side">
              <${Toggle} checked=${r.enabled !== false} onChange=${(on) => saveAt(['routing', 'rules', i, 'enabled'], on)} label="Activa" />
              <div class="adm-item-controls">
                <${IconButton} icon="chevron-up" label=${`Subir ${r.id}`} size="sm" disabled=${i === 0} onClick=${() => moveItem('routing.rules', i, i - 1)} />
                <${IconButton} icon="chevron-down" label=${`Bajar ${r.id}`} size="sm" disabled=${i === rules.length - 1} onClick=${() => moveItem('routing.rules', i, i + 1)} />
              </div>
            </div>
          </li>`;
        })}
      </ul>
      <div><${Button} variant="secondary" size="sm" icon="plus" onClick=${add}>Agregar regla</${Button}></div>
    </${Group}>

    <${Group} icon="sparkles" title="Modificadores" subtitle="Se aplican sobre la regla ganadora">
      ${(routing.modifiers || []).map(
        (m, i) => html`<div key=${m.id} class="adm-item">
          <div class="adm-item__head">
            <span class="fw-700">${m.id}</span>
            <${CToggle} path=${['routing', 'modifiers', i, 'enabled']} label="Activo" />
          </div>
          <${CText} path=${['routing', 'modifiers', i, 'name']} label="Nombre" hint=${MODIFIER_HELP[m.id]} />
          ${m.messageKey &&
          html`<${CText} path=${['routing', 'messages', m.messageKey]} label="Mensaje al paciente" multiline rows=${2} compliance hint=${m.id === 'M1' ? 'Variable: {{sede}}' : ''} />`}
          ${m.id === 'M1' &&
          html`<${CNumber} path="routing.waitlistWeeks" label="Semanas para considerar «sin fecha próxima»" unit="semanas" min=${1} max=${26} />`}
        </div>`,
      )}
    </${Group}>

    <${Group} icon="message" title="Mensajes de ruta" subtitle="Lo que lee el paciente en el resultado (landing y bot)">
      ${Object.keys(routing.messages || {}).map(
        (key) => html`<div key=${key} class="stack-sm">
          <${CText}
            path=${['routing', 'messages', key]}
            label=${`${key}${usage[key] ? ` · ${usage[key].join(', ')}` : ' · sin uso'}`}
            multiline
            rows=${2}
            compliance
          />
          <${MessageVariants} messageKey=${key} config=${config} />
        </div>`,
      )}
    </${Group}>

    <${Group} icon="users" title="Impacto en la lista de pacientes" subtitle="Ruta y prioridad de los pacientes actuales con estas reglas">
      <${ImpactPanel} />
    </${Group}>
  </div>`;
}

function TesterPage() {
  return html`<div class="stack-lg">
    <${Group} icon="play" title="Probar reglas" subtitle="Elija un caso o un paciente y cambie respuestas: verá qué regla gana y por qué">
      <${RuleTester} />
    </${Group}>
  </div>`;
}

// ---------------------------------------------------------------------------
// Detalle

function RuleDetail({ ruleId }) {
  const config = useStore((s) => s.config);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const rules = config.routing.rules || [];
  const index = rules.findIndex((r) => r.id === ruleId);
  if (index < 0) {
    return html`<${EmptyState} icon="route" title="No encontramos esa regla" action=${html`<${Button} href=${appHref('config', 'reglas')} variant="secondary">Ver reglas</${Button}>`} />`;
  }
  const rule = rules[index];
  const base = ['routing', 'rules', index];
  const a = (k) => [...base, 'action', k];
  const messages = config.routing.messages || {};
  const messageKey = rule.action?.messageKey;
  const usage = messageUsage(config.routing);
  const needsType = BOOKING_ACTIONS.has(rule.action?.type);
  const fallback = E.isFallbackRuleId(rule.id);

  const newMessage = () => {
    const key = uniqueId(slugify(rule.name) || 'mensaje', Object.keys(messages));
    updateConfig((c) => {
      c.routing.messages[key] = '';
      c.routing.rules[index].action.messageKey = key;
    });
  };
  const remove = () => {
    if (E.isFallbackRuleId(ruleId)) return;
    updateConfig((c) => {
      c.routing.rules = c.routing.rules.filter((r) => r.id !== ruleId);
    });
    toast(`Regla ${ruleId} eliminada`, { tone: 'neutral' });
    navigate('/app/config/reglas');
  };

  return html`<div class="stack-lg">
    <${Group} icon="route" title=${`${rule.id} · ${rule.name}`} subtitle=${`Posición ${index + 1} de ${rules.length}`}>
      <div class="adm-fields adm-fields--2">
        <${CText} path=${[...base, 'name']} label="Nombre" />
        <${CReadOnly} path=${[...base, 'id']} label="Id" hint="Aparece en la traza y en la lista de pacientes." />
      </div>
      <${CToggle} path=${[...base, 'enabled']} label="Regla activa" />
    </${Group}>

    <${Group} icon="filter" title="Cuándo aplica">
      <${ConditionEditor}
        value=${rule.when}
        onChange=${(cond) => saveAt([...base, 'when'], cond)}
        config=${config}
        emptyLabel="Siempre"
      />
    </${Group}>

    <${Group} icon="target" title="Qué hace">
      <div class="adm-fields adm-fields--2">
        <${CSelect} path=${a('type')} label="Acción" options=${E.ROUTE_ACTION_LIST.map((x) => ({ value: x.id, label: x.label }))} />
        <${CSelect}
          path=${a('appointmentTypeId')}
          label="Tipo de cita"
          options=${[{ value: '', label: needsType ? AUTO_TYPE_LABEL : 'Sin cita' }, ...config.appointmentTypes.map((t) => ({ value: t.id, label: t.name }))]}
          parse=${(v) => v || null}
          hint=${needsType && !rule.action?.appointmentTypeId ? `Según la edad del paciente: ${autoTypeText(config)}.` : ''}
        />
      </div>
      <${CToggle} path=${a('priority')} label="Ofrecer lugares de prioridad" hint="Ve los primeros espacios y los lugares reservados de cada día." />
      <div class="adm-fields adm-fields--2">
        <${CSelect}
          path=${a('messageKey')}
          label="Mensaje al paciente"
          options=${Object.keys(messages).map((k) => ({ value: k, label: `${k}${usage[k] ? ` (${usage[k].join(', ')})` : ''}` }))}
        />
        <div class="adm-align-end"><${Button} variant="ghost" size="sm" icon="plus" onClick=${newMessage}>Mensaje nuevo</${Button}></div>
      </div>
      ${messageKey &&
      html`<${CText}
        key=${messageKey}
        path=${['routing', 'messages', messageKey]}
        label=${`Texto de «${messageKey}»`}
        multiline
        rows=${3}
        compliance
        hint=${(usage[messageKey] || []).length > 1 ? `También lo usan: ${usage[messageKey].filter((x) => x !== rule.id).join(', ')}.` : 'Orienta, no diagnostica.'}
      />`}
      ${messageKey && html`<${MessageVariants} key=${`v-${messageKey}`} messageKey=${messageKey} config=${config} />`}
    </${Group}>

    <${Group} icon="play" title="Probar esta regla" subtitle="Dice si coincide con el ejemplo y qué regla gana en total">
      <${RuleTester} ruleId=${rule.id} />
    </${Group}>

    <${Group} icon="trash" title="Eliminar regla">
      ${fallback
        ? html`<p class="text-sm text-muted">
            ${rule.id} es la regla de respaldo: atiende a quien no coincide con ninguna otra regla, así nadie se queda sin camino.
            No se puede eliminar; puede cambiar su acción o su mensaje.
          </p>`
        : html`<div><${Button} variant="danger" size="sm" icon="trash" onClick=${() => setConfirmDelete(true)}>Eliminar ${rule.id}</${Button}></div>`}
    </${Group}>

    <${ConfirmDialog} open=${confirmDelete} onClose=${() => setConfirmDelete(false)} onConfirm=${remove} title=${`¿Eliminar ${rule.id}?`} confirmLabel="Eliminar" danger>
      <p>Los pacientes que hoy caen en esta regla pasarán a la siguiente que coincida al recalcular la lista.</p>
    </${ConfirmDialog}>
  </div>`;
}
