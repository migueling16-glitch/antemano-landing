// Servicios y precios (rangos públicos) y Tipos de cita (duración, precio, aprobación, anticipo).
import { html } from '../../vendor.js';
import { useStore, getState } from '../../store.js';
import * as E from '../../engine/index.js';
import { Chip, toast } from '../../ui/index.js';
import { getIn, saveAt, uniqueId } from '../lib.js';
import { Group, CToggle, CReadOnly, ObjectList, removeWithUndo } from './fields.js';

const COLOR_OPTIONS = [
  { value: 'brand', label: 'Azul (marca)' },
  { value: 'accent', label: 'Coral (acento)' },
  { value: 'warning', label: 'Ámbar' },
  { value: 'success', label: 'Verde' },
  { value: 'info', label: 'Celeste' },
  { value: 'neutral', label: 'Gris' },
];

function PricesCallout() {
  const examples = useStore((s) => s.config.settings?.pricesAreExamples !== false);
  return html`<div class=${`callout callout--${examples ? 'warning' : 'success'}`}>
    <p class="callout__title">${examples ? 'Precios de ejemplo' : 'Precios confirmados'}</p>
    <p class="text-sm">
      ${examples
        ? 'La landing y el bot los marcan como «de ejemplo» hasta que el doctor los confirme. Edítelos aquí y apague el aviso cuando sean reales.'
        : 'Se publican sin la marca «de ejemplo». Mantenga rangos y mensualidades al día.'}
    </p>
    <${CToggle} path="settings.pricesAreExamples" label="Mostrar como precios de ejemplo" />
  </div>`;
}

/** A quién se le ofrece cada servicio, dicho como lo diría el consultorio. */
const AUDIENCE = { nino: 'Niños de 6 a 11 años', adolescente: 'Adolescentes de 12 a 17', adulto: 'Adultos', menor6: 'Menores de 6 años' };

/** Chips de segmentos (a quién se le muestra el servicio). */
function SegmentsField({ path }) {
  const value = useStore((s) => getIn(s.config, path)) || [];
  const toggle = (id) => saveAt(path, value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return html`<div class="field">
    <p class="field__label">Se ofrece a</p>
    <p class="field__hint">Aparece como opción al terminar el cuestionario para estos pacientes.</p>
    <div class="adm-chip-wrap" role="group" aria-label="Se ofrece a">
      ${E.SEGMENT_LIST.filter((s) => s.id !== 'paciente').map(
        (s) => html`<${Chip} key=${s.id} selected=${value.includes(s.id)} onClick=${() => toggle(s.id)}>${AUDIENCE[s.id] || s.label}</${Chip}>`,
      )}
    </div>
    ${value.length === 0 && html`<p class="field__hint">Sin elegir: no aparece en los resultados del cuestionario.</p>`}
  </div>`;
}

/** Renglón del servicio plegado: «$8,000 – $18,000 · desde $800/mes · de ejemplo». */
function serviceLine(s, examples) {
  const parts = [E.fmtMoneyRange(s.priceFrom, s.priceTo) || 'Sin precio', s.monthlyFrom ? `desde ${E.fmtMoney(s.monthlyFrom)}/mes` : ''];
  if (examples && (s.priceFrom || s.priceTo || s.monthlyFrom)) parts.push('de ejemplo');
  if (!s.visible) parts.push('oculto');
  return parts.filter(Boolean).join(' · ');
}

export function ServicesEditor() {
  const examples = useStore((s) => s.config.settings?.pricesAreExamples !== false);
  return html`<div class="stack-lg">
    <${PricesCallout} />
    <${Group} icon="dollar" title="Servicios" subtitle="Toque un servicio para cambiar sus precios. El precio exacto se da en la valoración.">
      <${ObjectList}
        path="services"
        columns=${2}
        fields=${[
          { key: 'priceFrom', label: 'Desde', type: 'number', unit: 'MXN', min: 0, allowEmpty: true },
          { key: 'priceTo', label: 'Hasta', type: 'number', unit: 'MXN', min: 0, allowEmpty: true },
          { key: 'monthlyFrom', label: 'Mensualidad desde', type: 'number', unit: 'MXN', min: 0, allowEmpty: true, hint: 'Vacío: no se muestra mensualidad.' },
          { key: 'durationText', label: 'Duración aproximada', compliance: true },
          { key: 'visible', label: 'Visible en landing y bot', type: 'toggle', wide: true, hint: 'Apáguelo si el doctor aún no confirma que lo ofrece.' },
          { key: 'name', label: 'Nombre', compliance: true, wide: true, more: true },
          { key: 'description', label: 'Descripción', type: 'textarea', rows: 2, compliance: true, wide: true, more: true },
          { key: 'segments', wide: true, more: true, render: (path) => html`<${SegmentsField} path=${path} />` },
        ]}
        moreLabel="Más: nombre, descripción y a quién se ofrece"
        itemSummary=${(s) => serviceLine(s, examples)}
        itemTitle=${(s) => s.name || 'Servicio nuevo'}
        newItem=${() => {
          const taken = getState().config.services.map((s) => s.id);
          return { id: uniqueId('servicio', taken), name: '', segments: [], visible: false, description: '', priceFrom: null, priceTo: null, monthlyFrom: null, durationText: '' };
        }}
        addLabel="Agregar servicio"
      />
    </${Group}>
  </div>`;
}

/** Dónde se usa un tipo de cita (reglas de ruta y citas activas): impide borrarlo. */
function typeUsage(state, typeId) {
  const rules = (state.config.routing?.rules || []).filter((r) => r.action?.appointmentTypeId === typeId).map((r) => r.id);
  const appointments = state.appointments.filter((a) => a.typeId === typeId && !['cancelada', 'no_show', 'asistio'].includes(a.status)).length;
  return { rules, appointments };
}

export function TypesEditor() {
  const deposits = useStore((s) => Boolean(s.config.settings?.depositsEnabled));
  const removeType = (index) => {
    const state = getState();
    const type = state.config.appointmentTypes[index];
    const usage = typeUsage(state, type.id);
    if (usage.rules.length || usage.appointments) {
      const parts = [usage.rules.length ? `reglas ${usage.rules.join(', ')}` : '', usage.appointments ? E.pluralize(usage.appointments, 'cita activa', 'citas activas') : ''];
      return toast(`No se puede eliminar: lo usan ${parts.filter(Boolean).join(' y ')}. Cámbielas primero.`, { tone: 'warning', duration: 6000 });
    }
    if (state.config.appointmentTypes.length <= 1) return toast('Debe quedar al menos un tipo de cita.', { tone: 'warning' });
    removeWithUndo('appointmentTypes', index, 'Tipo de cita eliminado');
  };
  return html`<div class="stack-lg">
    <${PricesCallout} />
    <${Group} icon="calendar" title="Tipos de cita" subtitle="Lo que se agenda: duración, precio, qué incluye y si el doctor aprueba antes">
      <${ObjectList}
        path="appointmentTypes"
        columns=${2}
        onRemove=${removeType}
        fields=${[
          { key: 'name', label: 'Nombre', compliance: true, wide: true },
          { key: 'durationMin', label: 'Duración', type: 'number', unit: 'min', min: 10, max: 240 },
          { key: 'durationConfirmed', label: 'Duración confirmada por el doctor', type: 'toggle', hint: 'Apagado: la duración sirve para la agenda, pero no se publica en la landing ni en el bot.' },
          { key: 'price', label: 'Precio', type: 'number', unit: 'MXN', min: 0, hint: '0 = sin costo.' },
          { key: 'color', label: 'Color en la agenda', type: 'select', options: COLOR_OPTIONS },
          { key: 'id', render: (path) => html`<${CReadOnly} path=${path} label="Id interno" hint="Lo usan las reglas de ruta y las citas." />` },
          { key: 'includes', label: 'Qué incluye', type: 'strings', compliance: true, addLabel: 'Agregar punto', wide: true },
          { key: 'notIncludes', label: 'Qué no incluye', type: 'strings', compliance: true, addLabel: 'Agregar punto', wide: true },
          {
            key: 'includesConfirmed',
            label: '«Incluye» y «No incluye» aprobados por el doctor',
            type: 'toggle',
            wide: true,
            hint: 'Apagado: en la landing y en el resultado llevan el aviso «por confirmar».',
          },
          { key: 'requiresDoctorApproval', label: 'El doctor aprueba antes de confirmar', type: 'toggle', wide: true, hint: 'La cita queda «Por aprobar» y aparece en Hoy.' },
          {
            key: 'depositEnabled',
            wide: true,
            render: (path) => html`<${CToggle}
              path=${path}
              label="Pedir anticipo"
              hint=${deposits ? 'Solo aplica si los anticipos están activos en Ajustes.' : 'Anticipos apagados en Ajustes: no se cobra aunque esté activo aquí.'}
            />`,
          },
          { key: 'depositAmount', label: 'Monto del anticipo', type: 'number', unit: 'MXN', min: 0 },
        ]}
        itemTitle=${(t) => html`<span class=${`adm-type-dot adm-type-dot--${t.color || 'brand'}`} aria-hidden="true"></span> ${t.name || 'Tipo nuevo'}`}
        newItem=${() => {
          const taken = getState().config.appointmentTypes.map((t) => t.id);
          return {
            id: uniqueId('cita', taken), name: '', durationMin: 30, durationConfirmed: false, price: 0, color: 'brand', includes: [],
            notIncludes: [], includesConfirmed: false,
            requiresDoctorApproval: false, depositEnabled: false, depositAmount: 0,
          };
        }}
        addLabel="Agregar tipo de cita"
      />
    </${Group}>
  </div>`;
}
