// "Probar reglas": un lead de ejemplo (de la bandeja o un caso tipo) con respuestas editables.
// Muestra qué regla gana, la traza, los modificadores y el score, con la configuración que se está editando.
import { html, useMemo, useState } from '../../vendor.js';
import { useStore } from '../../store.js';
import * as E from '../../engine/index.js';
import { Badge, Chip, Input, Select } from '../../ui/index.js';
import { leadName } from '../lib.js';
import { RouteSummary } from '../parts.js';

// Casos tipo (ids del seed). Se podan con la config actual: si el doctor borró una opción, desaparece sin error.
export const SAMPLE_CASES = [
  { id: 'nino_alta', label: 'Niño de 8 con mordida cruzada', answers: { para_quien: 'hijo', edad: 8, sede: 'analco', consent_salud: true, ninos_senales: ['mordida_cruzada'], revisado_antes: 'no', decisor: 'yo_decido', pago: 'mensualidades' } },
  { id: 'nino_revision', label: 'Niño de 9, solo revisión', answers: { para_quien: 'hijo', edad: 9, sede: 'analco', consent_salud: true, ninos_senales: ['nada'], revisado_antes: 'no', decisor: 'yo_decido', pago: 'opciones' } },
  { id: 'menor6', label: 'Niña de 4 años', answers: { para_quien: 'hijo', edad: 4, sede: 'analco', consent_salud: true, ninos_senales: ['nada'], revisado_antes: 'no', decisor: 'yo_decido', pago: 'opciones' } },
  { id: 'teen', label: 'Adolescente que "no mucho" quiere', answers: { para_quien: 'adolescente', edad: 14, sede: 'suchil', consent_salud: true, teen_motivo: 'estetica', teen_quiere: 'no_mucho', decisor: 'otra_persona', pago: 'mensualidades' } },
  { id: 'adulto_bandera', label: 'Adulto con encías o ATM', answers: { para_quien: 'yo', edad: 42, sede: 'analco', consent_salud: true, adulto_motivo: 'atm', adulto_preferencia: 'recomiende', adulto_banderas: 'si', fecha_importante: 'no', pago: 'opciones' } },
  { id: 'adulto', label: 'Adulto sin banderas, con boda', answers: { para_quien: 'yo', edad: 28, sede: 'analco', consent_salud: true, adulto_motivo: 'alinear', adulto_preferencia: 'brackets', adulto_banderas: 'no', fecha_importante: 'si_6m', pago: 'mensualidades' } },
  { id: 'urgencia', label: 'Paciente con aparato roto', answers: { para_quien: 'paciente', sede: 'analco', consent_salud: true, paciente_necesita: 'roto' } },
  { id: 'general', label: 'Adulto con caries o limpieza', answers: { para_quien: 'yo', edad: 33, sede: 'analco', consent_salud: true, adulto_motivo: 'general', adulto_preferencia: 'recomiende', adulto_banderas: 'no', fecha_importante: 'no', pago: 'economico' } },
  { id: 'fuera', label: 'Vive en otra ciudad', answers: { para_quien: 'yo', edad: 25, sede: 'otra_ciudad', consent_salud: true, adulto_motivo: 'alinear', adulto_preferencia: 'alineadores', adulto_banderas: 'no', fecha_importante: 'no', pago: 'opciones' } },
  { id: 'sin_fecha', label: 'Clínica aliada sin fecha', answers: { para_quien: 'hijo', edad: 10, sede: 'dentista-durango', consent_salud: true, ninos_senales: ['salidos'], revisado_antes: 'si_recomendaron', decisor: 'yo_decido', pago: 'mensualidades' } },
];

/**
 * @param {{ ruleId?: string }} props con ruleId, además dice si ESA regla coincide.
 */
export function RuleTester({ ruleId }) {
  const config = useStore((s) => s.config);
  const leads = useStore((s) => s.leads);
  const appointments = useStore((s) => s.appointments);
  const [source, setSource] = useState(`case:${SAMPLE_CASES[0].id}`);
  const [answers, setAnswers] = useState(() => E.pruneAnswers(config, SAMPLE_CASES[0].answers));

  const pick = (value) => {
    setSource(value);
    const [kind, id] = value.split(':');
    const raw = kind === 'lead' ? leads.find((l) => l.id === id)?.answers : SAMPLE_CASES.find((c) => c.id === id)?.answers;
    setAnswers(E.pruneAnswers(config, E.clone(raw || {})));
  };
  const setAnswer = (key, value) =>
    setAnswers((prev) => {
      const next = { ...prev, [key]: value };
      if (value === undefined) delete next[key];
      return E.pruneAnswers(config, next);
    });

  const result = useMemo(
    () => E.evaluateLead(config, answers, { now: new Date(), appointments, completed: true }),
    [config, answers, appointments],
  );
  const rule = ruleId ? (config.routing.rules || []).find((r) => r.id === ruleId) : null;
  const single = rule ? E.testRule(config, rule, answers) : null;

  return html`<div class="stack">
    <div class="field">
      <label class="field__label" for="tester-source">Caso de ejemplo</label>
      <select id="tester-source" class="select" value=${source} onChange=${(e) => pick(e.target.value)}>
        <optgroup label="Casos tipo">
          ${SAMPLE_CASES.map((c) => html`<option key=${c.id} value=${`case:${c.id}`}>${c.label}</option>`)}
        </optgroup>
        <optgroup label="Pacientes de la lista">
          ${leads.map((l) => html`<option key=${l.id} value=${`lead:${l.id}`}>${leadName(l)} · ${l.route?.ruleId || ''}</option>`)}
        </optgroup>
      </select>
      <p class="field__hint">Cambie respuestas abajo: el resultado se recalcula al momento con la configuración actual.</p>
    </div>

    <details class="adm-details">
      <summary>Respuestas del ejemplo (${Object.keys(answers).length})</summary>
      <${AnswersEditor} config=${config} answers=${answers} onAnswer=${setAnswer} />
    </details>

    ${single &&
    html`<div class=${`callout callout--${single.ok ? 'success' : 'warning'}`}>
      <p><strong>${rule.id} ${single.ok ? 'coincide' : 'no coincide'}</strong> con este ejemplo: ${single.text}</p>
    </div>`}

    <div class="adm-tester-result">
      <div class="cluster cluster--sm">
        <span class="fw-800">Resultado:</span>
        <${Badge} tone="neutral">${E.SEGMENTS[result.segment]?.short || 'Sin segmento'}</${Badge}>
        <${Badge} tone=${E.TIERS[result.score.tier]?.tone || 'neutral'}>Puntaje ${result.score.total} · ${E.TIERS[result.score.tier]?.label}</${Badge}>
      </div>
      <${RouteSummary} route=${result.route} config=${config} />
    </div>
  </div>`;
}

/** Controles compactos para cada pregunta visible (mismo flujo que landing y bot). */
export function AnswersEditor({ config, answers, onAnswer }) {
  const questions = E.visibleQuestions(config, answers, 'any').filter((q) => q.type !== 'contact');
  return html`<div class="adm-answers">
    ${questions.map(
      (q) => html`<div key=${q.key} class="adm-answers__row">
        <span class="text-sm fw-700">${q.short || q.text}${q.sensitive ? html` <${Badge} size="sm" tone="info">sensible</${Badge}>` : ''}</span>
        <${AnswerControl} question=${q} value=${answers[q.key]} onChange=${(v) => onAnswer(q.key, v)} />
      </div>`,
    )}
  </div>`;
}

function AnswerControl({ question, value, onChange }) {
  const label = question.short || question.text;
  if (question.type === 'multi') {
    const chosen = new Set(E.asArray(value).map(String));
    const toggle = (option) => {
      if (option.exclusive) return onChange(chosen.has(String(option.id)) ? [] : [option.id]);
      const exclusive = new Set(question.options.filter((o) => o.exclusive).map((o) => String(o.id)));
      const next = E.asArray(value).filter((v) => !exclusive.has(String(v)));
      onChange(chosen.has(String(option.id)) ? next.filter((v) => String(v) !== String(option.id)) : [...next, option.id]);
    };
    return html`<div class="adm-chip-wrap" role="group" aria-label=${label}>
      ${question.options.map((o) => html`<${Chip} key=${o.id} selected=${chosen.has(String(o.id))} onClick=${() => toggle(o)}>${o.label}</${Chip}>`)}
    </div>`;
  }
  if (question.type === 'consent') {
    return html`<${Select}
      aria-label=${label}
      value=${value === true ? 'true' : value === false ? 'false' : ''}
      onChange=${(v) => onChange(v === '' ? undefined : v === 'true')}
      options=${[{ value: '', label: 'Sin responder' }, { value: 'true', label: 'Sí, autoriza' }, { value: 'false', label: 'No autoriza' }]}
    />`;
  }
  if (question.type === 'number') {
    return html`<${Input} type="number" aria-label=${label} value=${value ?? ''} onChange=${(v) => onChange(v === '' ? undefined : v)} />`;
  }
  if (question.type === 'text') {
    return html`<${Input} aria-label=${label} value=${value ?? ''} onChange=${onChange} />`;
  }
  return html`<${Select}
    aria-label=${label}
    value=${value ?? ''}
    onChange=${(v) => onChange(v === '' ? undefined : v)}
    options=${[{ value: '', label: 'Sin responder' }, ...(question.options || []).map((o) => ({ value: o.id, label: o.label }))]}
  />`;
}
