// Bandeja de pacientes/leads: ordenada por score, con filtros por sede, segmento, estado, canal y búsqueda.
// Los filtros viven en la URL (#/app/leads?sede=suchil&estado=nuevo) para volver de la ficha sin perderlos.
import { html } from '../vendor.js';
import { useStore, selectLeadsByScore } from '../store.js';
import { navigate } from '../router.js';
import * as E from '../engine/index.js';
import { Chip, EmptyState, Input, Segmented, SelectField, Button, Icon } from '../ui/index.js';
import { PageHeader, LeadRow } from './parts.js';

const ACTIVE = new Set(['nuevo', 'urgente', 'agendado', 'por_aprobar', 'confirmado']);
const QUICK = ['nuevo', 'urgente', 'por_aprobar', 'agendado', 'confirmado', 'asistio', 'plan_presentado', 'nutrir', 'observacion', 'perdido'];

function matchesStatus(lead, estado) {
  if (!estado) return true;
  if (estado === 'activos') return ACTIVE.has(lead.status);
  return lead.status === estado;
}

function matchesSearch(lead, q) {
  if (!q) return true;
  const needle = E.normalizeText(q.trim());
  const digits = E.digitsOnly(q);
  const hay = E.normalizeText([lead.patient?.name, lead.contact?.name, lead.source, lead.notes].filter(Boolean).join(' '));
  return hay.includes(needle) || (digits.length >= 3 && E.digitsOnly(lead.contact?.whatsapp).includes(digits));
}

export default function LeadsView({ query = {} }) {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const leads = useStore((s) => s.leads);
  const now = new Date();
  const { q = '', sede = '', seg = '', estado = '', canal = '', orden = 'score' } = query;

  const setFilter = (key, value) => navigate('/app/leads', { query: { ...query, [key]: value }, replace: true });
  const clearFilters = () => navigate('/app/leads', { replace: true });

  const sorted = orden === 'recientes' ? [...leads].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : selectLeadsByScore({ leads });
  const base = sorted.filter(
    (l) => (!sede || l.sedeId === sede) && (!seg || l.segment === seg) && (!canal || l.channel === canal) && matchesSearch(l, q),
  );
  const shown = base.filter((l) => matchesStatus(l, estado));
  const apptById = new Map(appointments.map((a) => [a.id, a]));
  const countOf = (status) => base.filter((l) => matchesStatus(l, status)).length;
  const hasFilters = Boolean(q || sede || seg || estado || canal);

  const sedeOptions = [{ value: '', label: 'Todas las sedes' }, ...config.sedes.map((s) => ({ value: s.id, label: s.name }))];
  const segOptions = [{ value: '', label: 'Todos' }, ...E.SEGMENT_LIST.map((s) => ({ value: s.id, label: s.short }))];
  const canalOptions = [{ value: '', label: 'Todos' }, ...E.CHANNEL_LIST.map((c) => ({ value: c.id, label: c.label }))];
  const estadoOptions = [{ value: '', label: 'Todos' }, { value: 'activos', label: 'Activos' }, ...E.LEAD_STATUS_LIST.map((s) => ({ value: s.id, label: s.label }))];

  return html`<div class="stack-lg">
    <${PageHeader}
      title="Pacientes"
      subtitle="Primero quienes más conviene atender. Nunca se rechaza a nadie: a cada quien se le ofrece su mejor siguiente paso."
    />

    <div class="stack">
      <label class="adm-search">
        <span class="sr-only">Buscar</span>
        <${Icon} name="search" size=${18} />
        <${Input} type="search" value=${q} onChange=${(v) => setFilter('q', v)} placeholder="Buscar por nombre, teléfono o fuente" />
      </label>

      <div class="chip-scroll" role="group" aria-label="Estado">
        <${Chip} selected=${!estado} count=${base.length} onClick=${() => setFilter('estado', '')}>Todos</${Chip}>
        <${Chip} selected=${estado === 'activos'} count=${countOf('activos')} onClick=${() => setFilter('estado', 'activos')}>Activos</${Chip}>
        ${QUICK.filter((s) => countOf(s) > 0 || estado === s).map(
          (s) => html`<${Chip} key=${s} selected=${estado === s} count=${countOf(s)} onClick=${() => setFilter('estado', s)}>${E.LEAD_STATUSES[s].label}</${Chip}>`,
        )}
      </div>

      <details class="adm-details adm-filters" open=${Boolean(sede || seg || canal)}>
        <summary>Más filtros${sede || seg || canal ? ' (activos)' : ''}</summary>
        <div class="adm-fields adm-fields--4">
          <${SelectField} label="Sede" value=${sede} onChange=${(v) => setFilter('sede', v)} options=${sedeOptions} />
          <${SelectField} label="Segmento" value=${seg} onChange=${(v) => setFilter('seg', v)} options=${segOptions} />
          <${SelectField} label="Estado" value=${estado} onChange=${(v) => setFilter('estado', v)} options=${estadoOptions} />
          <${SelectField} label="Canal" value=${canal} onChange=${(v) => setFilter('canal', v)} options=${canalOptions} />
        </div>
      </details>

      <div class="cluster cluster--between">
        <p class="text-sm text-muted">${shown.length === leads.length ? E.pluralize(leads.length, 'paciente') : `${shown.length} de ${leads.length} pacientes`}</p>
        <div class="cluster cluster--sm">
          ${hasFilters && html`<${Button} variant="ghost" size="sm" icon="x" onClick=${clearFilters}>Limpiar</${Button}>`}
          <${Segmented}
            size="sm"
            label="Orden"
            value=${orden}
            onChange=${(v) => setFilter('orden', v === 'score' ? '' : v)}
            options=${[{ id: 'score', label: 'Por prioridad' }, { id: 'recientes', label: 'Recientes' }]}
          />
        </div>
      </div>
    </div>

    ${shown.length === 0
      ? html`<${EmptyState}
          icon="search"
          title="Sin resultados"
          text="Ningún paciente coincide con estos filtros."
          action=${hasFilters && html`<${Button} variant="secondary" onClick=${clearFilters}>Quitar filtros</${Button}>`}
        />`
      : html`<div class="list">
          ${shown.map((lead) => html`<${LeadRow} key=${lead.id} lead=${lead} appt=${apptById.get(lead.appointmentId)} config=${config} now=${now} />`)}
        </div>`}
  </div>`;
}
