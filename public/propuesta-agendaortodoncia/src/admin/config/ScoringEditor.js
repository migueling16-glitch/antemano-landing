// Scoring 0-100: pesos (máximo por dimensión), puntos de intención, logística, umbrales de nivel
// y el impacto en la bandeja antes de aplicarlo (rescoreAll).
import { html, useMemo } from '../../vendor.js';
import { useStore, rescoreAll } from '../../store.js';
import * as E from '../../engine/index.js';
import { Badge, Button, toast } from '../../ui/index.js';
import { TierChip } from '../chips.js';
import { appHref, leadName } from '../lib.js';
import { Group, CText, CNumber } from './fields.js';

const DIM_HELP = {
  clinical: 'Puntos de las opciones clínicas (p. ej., señales de alta evidencia).',
  intent: 'Se calcula sola con los puntos de abajo.',
  decisor: 'Puntos de la pregunta de decisor + bono por confirmar.',
  logistics: 'Sede con fecha próxima o sin ella (abajo).',
  payment: 'Puntos de la forma de pago.',
  source: 'Puntos de «¿cómo nos conoció?».',
};

export function ScoringEditor() {
  const scoring = useStore((s) => s.config.scoring);
  const dims = scoring.dimensions || [];
  const sumMax = dims.reduce((acc, d) => acc + (Number(d.max) || 0), 0);
  const { priority, standard } = scoring.thresholds || {};
  const badThresholds = Number(standard) >= Number(priority);
  return html`<div class="stack-lg">
    <div class="callout callout--brand">
      <p class="text-sm">
        El puntaje de prioridad es interno: ordena la lista de pacientes y reparte los lugares reservados. Nunca bloquea una reserva ni
        se muestra al paciente. Ajuste las prioridades cuando tenga 50 a 100 solicitudes.
      </p>
    </div>

    <${Group} icon="target" title="Puntos por criterio" subtitle="El máximo de cada criterio es cuánto pesa en el total">
      <div class="stack">
        ${dims.map(
          (d, i) => html`<div key=${d.id} class="adm-fields adm-fields--2 adm-dim-row">
            <${CText} path=${['scoring', 'dimensions', i, 'label']} label=${`Criterio (${d.id})`} hint=${DIM_HELP[d.id]} />
            <${CNumber} path=${['scoring', 'dimensions', i, 'max']} label="Máximo" unit="pts" min=${0} max=${100} />
          </div>`,
        )}
      </div>
      <div class=${`callout callout--${sumMax === 100 ? 'success' : 'warning'}`}>
        <p class="text-sm">
          Suma de máximos: <strong class="tabular">${sumMax}</strong>.
          ${sumMax === 100 ? ' Correcto: el puntaje va de 0 a 100.' : ' Conviene que sume 100: el total se topa en 100 y los niveles se calculan sobre esa escala.'}
        </p>
      </div>
    </${Group}>

    <${Group} icon="zap" title="Intención" subtitle="Qué tan cerca está de agendar">
      <div class="adm-fields adm-fields--2">
        <${CNumber} path="scoring.intent.slotChosen" label="Eligió horario" unit="pts" min=${0} max=${100} />
        <${CNumber} path="scoring.intent.completedNoSlot" label="Respondió todo, sin horario" unit="pts" min=${0} max=${100} />
        <${CNumber} path="scoring.intent.priceOnly" label="Solo preguntó precio" unit="pts" min=${0} max=${100} />
        <${CNumber} path="scoring.intent.curiosity" label="Curiosidad o perfil incompleto" unit="pts" min=${0} max=${100} />
        <${CNumber} path="scoring.intent.deadlineBonus" label="Bono por fecha límite (boda, evento)" unit="pts" min=${0} max=${20} />
      </div>
    </${Group}>

    <${Group} icon="map-pin" title="Logística y decisor">
      <div class="adm-fields adm-fields--3">
        <${CNumber} path="scoring.logistics.withDate" label="Sede con fecha y cupo próximos" unit="pts" min=${0} max=${100} />
        <${CNumber} path="scoring.logistics.withoutDate" label="Sede sin fecha próxima" unit="pts" min=${0} max=${100} />
        <${CNumber} path="scoring.decisorConfirmBonus" label="Bono si confirma la cita" unit="pts" min=${0} max=${20} hint="No aplica si el decisor no asistirá." />
      </div>
    </${Group}>

    <${Group} icon="filter" title="Niveles de prioridad" subtitle="Prioridad alta recibe los lugares reservados; prioridad baja recibe información para decidir con calma (y puede agendar igual)">
      <div class="adm-fields adm-fields--2">
        <${CNumber} path="scoring.thresholds.priority" label="Prioridad alta desde" unit="pts" min=${1} max=${100} />
        <${CNumber} path="scoring.thresholds.standard" label="Prioridad media desde" unit="pts" min=${0} max=${99} hint="Debajo de este valor: prioridad baja." />
      </div>
      ${badThresholds && html`<div class="callout callout--danger"><p class="text-sm">«Prioridad media» debe ser menor que «Prioridad alta».</p></div>`}
    </${Group}>

    <${Group} icon="users" title="Impacto en la lista de pacientes" subtitle="Cómo quedarían los pacientes actuales con estos valores">
      <${ImpactPanel} />
    </${Group}>
  </div>`;
}

/**
 * Compara score, nivel y ruta guardados contra los que daría la configuración actual.
 * "Aplicar" recalcula la bandeja (rescoreAll). No cambia estados ni citas.
 */
export function ImpactPanel() {
  const config = useStore((s) => s.config);
  const leads = useStore((s) => s.leads);
  const appointments = useStore((s) => s.appointments);
  const rows = useMemo(() => {
    const now = new Date();
    return leads.map((lead) => ({ lead, next: E.rescoreLead(config, lead, { now, appointments, leads }) }));
  }, [config, leads, appointments]);

  const count = (pick, tier) => rows.filter((r) => pick(r)?.score?.tier === tier).length;
  const changed = rows.filter(
    ({ lead, next }) => lead.score?.total !== next.score.total || lead.score?.tier !== next.score.tier || lead.route?.ruleId !== next.route?.ruleId,
  );
  const apply = () => {
    rescoreAll();
    toast(`Lista recalculada: ${E.pluralize(changed.length, 'paciente actualizado', 'pacientes actualizados')}`, { tone: 'success' });
  };

  return html`<div class="stack">
    <div class="adm-tier-compare">
      ${E.TIER_LIST.map((t) => {
        const before = count((r) => r.lead, t.id);
        const after = count((r) => r.next, t.id);
        return html`<div key=${t.id} class="adm-tier-compare__item">
          <${TierChip} tier=${t.id} />
          <span class="tabular fw-800">${before}${after !== before ? html` → <span class="text-primary">${after}</span>` : ''}</span>
        </div>`;
      })}
    </div>
    ${changed.length === 0
      ? html`<p class="text-sm text-muted">Ningún paciente cambia con la configuración actual.</p>`
      : html`<ul class="list">
          ${changed.slice(0, 8).map(
            ({ lead, next }) => html`<li key=${lead.id}>
              <a class="list-item" href=${appHref('leads', lead.id)}>
                <span class="list-item__body">
                  <span class="list-item__title">${leadName(lead)}</span>
                  <span class="list-item__meta tabular">
                    Puntaje ${lead.score?.total ?? '—'} → ${next.score.total}
                    ${lead.route?.ruleId !== next.route?.ruleId ? ` · ruta ${lead.route?.ruleId || '—'} → ${next.route?.ruleId}` : ''}
                  </span>
                </span>
                ${lead.score?.tier !== next.score.tier && html`<${TierChip} size="sm" tier=${next.score.tier} />`}
              </a>
            </li>`,
          )}
          ${changed.length > 8 && html`<li class="text-sm text-muted">y ${E.pluralize(changed.length - 8, 'paciente más', 'pacientes más')}</li>`}
        </ul>`}
    <div class="cluster cluster--sm">
      <${Button} icon="refresh" onClick=${apply} disabled=${changed.length === 0}>
        Aplicar a la lista${changed.length ? ` (${changed.length})` : ''}
      </${Button}>
      <span class="text-xs text-muted">Solo recalcula prioridad y ruta. No cambia estados, citas ni notas.</span>
    </div>
  </div>`;
}
