// Métricas (síntesis §4.4): embudo, desgloses por canal/sede/segmento/tier, motivos de pérdida,
// tiempos de respuesta, inasistencia y perfil completo contra incompleto. Datos propios; ningún benchmark ajeno es meta.
import { html, useState } from '../vendor.js';
import { useStore } from '../store.js';
import * as E from '../engine/index.js';
import { Card, CardHeader, EmptyState, Segmented, Stat, Tabs, tabPanelProps } from '../ui/index.js';
import { sedeName } from './lib.js';
import { PageHeader, Bar, DemoDataNote } from './parts.js';

const PERIODS = [
  { id: 'todo', label: 'Todo', days: null },
  { id: '30', label: '30 días', days: 30 },
  { id: '7', label: '7 días', days: 7 },
];

const DIMENSIONS = [
  { id: 'channel', label: 'Canal' },
  { id: 'sedeId', label: 'Sede' },
  { id: 'segment', label: 'Segmento' },
  { id: 'tier', label: 'Prioridad' },
];

export default function MetricsView() {
  const config = useStore((s) => s.config);
  const allLeads = useStore((s) => s.leads);
  const allAppointments = useStore((s) => s.appointments);
  const [period, setPeriod] = useState('todo');
  const [dimension, setDimension] = useState('channel');
  const now = new Date();

  const days = PERIODS.find((p) => p.id === period)?.days;
  const since = days ? E.addDays(now, -days) : null;
  const leads = since ? allLeads.filter((l) => E.toDate(l.createdAt) >= since) : allLeads;
  const leadIds = new Set(leads.map((l) => l.id));
  const appointments = allAppointments.filter((a) => leadIds.has(a.leadId));

  const stages = E.funnel(leads, appointments);
  const response = E.responseTimes(leads);
  const noShow = E.noShowRate(appointments);
  const upcomingProfile = E.profileStats(leads, appointments, config, now);
  const losses = E.lossReasons(leads);
  const booked = stages.find((s) => s.id === 'agendados');

  return html`<div class="stack-lg">
    <${PageHeader}
      title="Métricas"
      subtitle="Con datos propios desde el día 1. Ajuste las prioridades cuando tenga 50 a 100 solicitudes."
      actions=${html`<${Segmented} size="sm" label="Periodo" value=${period} onChange=${setPeriod} options=${PERIODS.map((p) => ({ id: p.id, label: p.label }))} />`}
    />

    <${DemoDataNote} text="Las cifras de esta pantalla salen de los pacientes simulados de la demostración. Con el sistema en uso se calculan con sus pacientes reales." />

    ${leads.length === 0
      ? html`<${EmptyState} icon="chart" title="Sin solicitudes en este periodo" text="Elija un periodo más largo." />`
      : html`
          <div class="grid grid--stats">
            <${Stat} icon="users" tone="brand" value=${leads.length} label="Solicitudes" note=${`${booked?.count || 0} agendaron (${E.pct(booked?.fromTop)})`} />
            <${Stat} icon="zap" value=${E.fmtDuration(response.autoMedianSec)} label="Respuesta automática (simulada)" note="Mediana; meta: segundos" />
            <${Stat}
              icon="message"
              value=${E.fmtDuration(response.humanMedianSec)}
              label="Primer contacto humano"
              note=${response.humanWithin15min != null ? `${E.pct(response.humanWithin15min)} en menos de 15 min` : 'Sin datos'}
            />
            <${Stat} icon="x-circle" value=${E.pct(noShow)} label="Inasistencia" note="Sobre citas ya resueltas" />
          </div>

          <${Card}>
            <${CardHeader} icon="filter" title="De la solicitud al tratamiento" subtitle="Solicitudes → agendaron → confirmaron → asistieron → plan presentado → iniciaron" />
            <${FunnelChart} stages=${stages} />
          </${Card}>

          <${Card}>
            <${CardHeader} icon="grid" title="¿De dónde vienen y cuáles avanzan?" subtitle="Por canal, sede, segmento o prioridad" />
            <div class="stack">
              <${Tabs} tabs=${DIMENSIONS} value=${dimension} onChange=${setDimension} variant="pills" label="Agrupar por" idBase="adm-dim" />
              <div ...${tabPanelProps('adm-dim', dimension)}>
                <${BreakdownTable} rows=${E.breakdown(leads, appointments, dimension)} dimension=${dimension} config=${config} />
              </div>
            </div>
          </${Card}>

          <div class="grid grid--2">
            <${Card}>
              <${CardHeader} icon="alert" title="Motivos de pérdida" subtitle="Obligatorios al marcar Perdido" />
              ${losses.length
                ? html`<${BarList} rows=${losses.map((l) => ({ id: l.id, label: l.label, value: l.count }))} />`
                : html`<p class="text-sm text-muted">Ningún paciente perdido en este periodo.</p>`}
            </${Card}>
            <${Card}>
              <${CardHeader} icon="clipboard" title="Perfil completo contra incompleto" subtitle="¿Las citas 8/8 asisten y avanzan más?" />
              <${ProfileComparison} leads=${leads} appointments=${appointments} config=${config} upcoming=${upcomingProfile} />
            </${Card}>
          </div>
        `}
  </div>`;
}

function FunnelChart({ stages }) {
  const top = stages[0]?.count || 0;
  return html`<ol class="adm-funnel">
    ${stages.map(
      (s, i) => html`<li key=${s.id} class="adm-funnel__row">
        <div class="adm-funnel__label">
          <span class="fw-700">${s.label}</span>
          <span class="tabular fw-800">${s.count}</span>
        </div>
        <${Bar} value=${s.count} max=${top} label=${`${s.label}: ${s.count} (${E.pct(s.fromTop)} del total)`} />
        <span class="text-xs text-muted tabular">${i === 0 ? '100%' : `${E.pct(s.fromPrev)} del paso anterior · ${E.pct(s.fromTop)} del total`}</span>
      </li>`,
    )}
  </ol>`;
}

function groupLabel(dimension, key, config) {
  if (key === 'sin_dato' || key === 'null' || key === 'undefined') return 'Sin dato';
  if (dimension === 'channel') return E.CHANNELS[key]?.label || key;
  if (dimension === 'sedeId') return sedeName(config, key);
  if (dimension === 'segment') return E.SEGMENTS[key]?.short || key;
  if (dimension === 'tier') return E.TIERS[key]?.label || key;
  return key;
}

function BreakdownTable({ rows, dimension, config }) {
  return html`<div class="table-wrap">
    <table class="table">
      <thead>
        <tr>
          <th scope="col">${DIMENSIONS.find((d) => d.id === dimension)?.label}</th>
          <th scope="col" class="text-right">Solicitudes</th>
          <th scope="col" class="text-right">Agendaron</th>
          <th scope="col" class="text-right">Asistieron</th>
          <th scope="col" class="text-right">Iniciaron</th>
          <th scope="col">% agendó</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(
          (r) => html`<tr key=${r.key}>
            <th scope="row" class="fw-700">${groupLabel(dimension, r.key, config)}</th>
            <td class="text-right tabular">${r.total}</td>
            <td class="text-right tabular">${r.booked}</td>
            <td class="text-right tabular">${r.attended}</td>
            <td class="text-right tabular">${r.started}</td>
            <td>
              <div class="adm-cell-bar">
                <${Bar} value=${r.bookedRate} max=${1} label=${`${E.pct(r.bookedRate)} agendó`} />
                <span class="tabular text-xs">${E.pct(r.bookedRate)}</span>
              </div>
            </td>
          </tr>`,
        )}
      </tbody>
    </table>
  </div>`;
}

function BarList({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return html`<ul class="adm-barlist">
    ${rows.map(
      (r) => html`<li key=${r.id}>
        <div class="cluster cluster--between text-sm"><span class="fw-700">${r.label}</span><span class="tabular fw-800">${r.value}</span></div>
        <${Bar} value=${r.value} max=${max} label=${`${r.label}: ${r.value}`} />
      </li>`,
    )}
  </ul>`;
}

/**
 * Compara citas ya resueltas según su perfil ANTES de la fecha (el compromiso se toma de confirmedAt,
 * no del resultado), para no contar la asistencia dos veces.
 */
function ProfileComparison({ leads, appointments, config, upcoming }) {
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const apptById = new Map(appointments.map((a) => [a.id, a]));
  const resolved = appointments.filter((a) => (a.status === 'asistio' || a.status === 'no_show') && leadById.has(a.leadId));
  const groups = { complete: [], partial: [] };
  for (const a of resolved) {
    const lead = leadById.get(a.leadId);
    const before = { ...a, status: a.confirmedAt ? 'confirmada' : 'pendiente' };
    groups[E.profileChecks(lead, before, config).complete ? 'complete' : 'partial'].push({ a, lead });
  }
  const row = (id, label, list) => {
    const attended = list.filter(({ a }) => a.status === 'asistio');
    const plan = attended.filter(({ lead }) => E.stageRank(lead, apptById) >= 4);
    return html`<tr key=${id}>
      <th scope="row" class="fw-700">${label}</th>
      <td class="text-right tabular">${list.length}</td>
      <td class="text-right tabular">${list.length ? E.pct(attended.length / list.length) : '—'}</td>
      <td class="text-right tabular">${attended.length ? E.pct(plan.length / attended.length) : '—'}</td>
    </tr>`;
  };
  return html`<div class="stack">
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th scope="col">Perfil</th>
            <th scope="col" class="text-right">Citas</th>
            <th scope="col" class="text-right">Asistió</th>
            <th scope="col" class="text-right">Plan</th>
          </tr>
        </thead>
        <tbody>
          ${row('complete', '8/8', groups.complete)}
          ${row('partial', 'Menos de 8', groups.partial)}
        </tbody>
      </table>
    </div>
    <p class="text-sm">
      Próximas citas: <strong>${upcoming.complete} de ${upcoming.total}</strong> con perfil 8/8${upcoming.avgDone != null ? ` · promedio ${upcoming.avgDone.toFixed(1)}/8` : ''}.
    </p>
    <p class="text-xs text-subtle">Con pocos datos no hay conclusión. Si 8/8 no asiste ni avanza más que el resto, se redefine el perfil.</p>
  </div>`;
}
