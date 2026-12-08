// Sedes y horarios: datos de cada sede, horario semanal, días de visita con cupo, reglas de agenda y fechas bloqueadas.
import { html, useState } from '../../vendor.js';
import { useStore, getState, updateConfig, moveVisitAppointments, updateAppointment } from '../../store.js';
import { navigate } from '../../router.js';
import * as E from '../../engine/index.js';
import { Badge, Button, Card, Chip, ConfirmDialog, EmptyState, Icon, Sheet, TextField, Toggle, toast } from '../../ui/index.js';
import { appHref, getIn, uniqueId, pushItem, saveAt, leadName, settleDrafts, shiftListKeys } from '../lib.js';
import { Bar, DateChangeNotice } from '../parts.js';
import { SlotPicker } from '../AppointmentSheet.js';
import { Group, CText, CTime, CNumber, CDate, CToggle, CSelect, ObjectList, WeeklyHours } from './fields.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const longDate = (ds) => (DATE_RE.test(ds || '') ? E.fmtDateLong(ds) : 'Fecha sin capturar');
const KIND_OPTIONS = [
  { value: 'propia', label: 'Consultorio propio' },
  { value: 'aliada', label: 'Clínica aliada (días de visita)' },
];

export function SedesEditor({ params = [] }) {
  const sedeId = params[0];
  return sedeId ? html`<${SedeDetail} key=${sedeId} sedeId=${sedeId} />` : html`<${SedesList} />`;
}

// ---------------------------------------------------------------------------
// Lista

function SedesList() {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const now = new Date();
  const addSede = () => {
    const taken = getState().config.sedes.flatMap((s) => [s.id, s.slug]);
    const id = uniqueId('nueva-clinica', taken);
    pushItem('sedes', {
      id, slug: id, name: 'Nueva clínica aliada', kind: 'aliada', partnerName: '', address: 'Dirección por confirmar', city: 'Durango, Dgo.',
      mapsUrl: '', phone: '', active: false, toConfirm: true, dataAgreement: false, weeklyHours: [], visitDays: [],
      slotMinutes: 30, bufferMin: 10, minNoticeHours: 12, maxPerDay: 6, priorityReserve: 0, travelMinutes: 20,
      arrivalNotes: '', description: '',
    });
    navigate(`/app/config/sedes/${id}`);
  };
  return html`<div class="stack-lg">
    <div class="adm-card-list">
      ${config.sedes.map((sede) => {
        const next = sede.active ? E.nextVisit(config, sede.id, now, appointments) : null;
        return html`<${Card} key=${sede.id} href=${appHref('config', 'sedes', sede.id)} class="adm-sede-card">
          <div class="cluster cluster--between">
            <span class="fw-800">${sede.name}</span>
            <${Icon} name="chevron-right" size=${18} />
          </div>
          <div class="cluster cluster--sm">
            <${Badge} size="sm" tone=${sede.kind === 'propia' ? 'brand' : 'accent'}>${sede.kind === 'propia' ? 'Propia' : 'Aliada'}</${Badge}>
            ${!sede.active && html`<${Badge} size="sm" tone="neutral">Inactiva</${Badge}>`}
            ${sede.toConfirm && html`<${Badge} size="sm" tone="warning">Por confirmar</${Badge}>`}
            ${sede.kind === 'aliada' && !sede.dataAgreement && html`<${Badge} size="sm" tone="warning">Sin acuerdo de datos</${Badge}>`}
          </div>
          <p class="text-sm text-muted">
            ${!sede.active
              ? 'No aparece en la landing ni en el bot.'
              : next
                ? `Próxima fecha: ${next.date ? E.fmtDateLong(next.date) : ''}${next.capacity != null ? ` · ${next.booked}/${next.capacity} ocupados` : ''}`
                : 'Sin fechas próximas: se ofrece lista de espera.'}
          </p>
        </${Card}>`;
      })}
    </div>
    <div><${Button} variant="secondary" icon="plus" onClick=${addSede}>Agregar clínica aliada</${Button}></div>

    <${Group} id="bloqueos" icon="lock" title="Fechas bloqueadas" subtitle="Vacaciones, cursos o cierres. Ese día no se ofrecen horarios.">
      <${BlockedDates} />
    </${Group}>
  </div>`;
}

function BlockedDates({ sedeId }) {
  const sedes = useStore((s) => s.config.sedes);
  const sedeOptions = [{ value: '', label: 'Todas las sedes' }, ...sedes.map((s) => ({ value: s.id, label: s.name }))];
  return html`<${ObjectList}
    path="blockedDates"
    columns=${3}
    fields=${[
      { key: 'date', label: 'Fecha', type: 'date' },
      { key: 'sedeId', label: 'Sede', type: 'select', options: sedeOptions, parse: (v) => v || null },
      { key: 'reason', label: 'Motivo (interno)' },
    ]}
    itemTitle=${(b) => `${longDate(b.date)} · ${b.sedeId ? sedes.find((s) => s.id === b.sedeId)?.name || b.sedeId : 'Todas las sedes'}`}
    newItem=${() => ({ date: E.toISODate(E.addDays(new Date(), 7)), sedeId: sedeId || null, reason: '' })}
    addLabel="Bloquear una fecha"
  />`;
}

// ---------------------------------------------------------------------------
// Detalle

function SedeDetail({ sedeId }) {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const leads = useStore((s) => s.leads);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const index = config.sedes.findIndex((s) => s.id === sedeId);
  if (index < 0) {
    return html`<${EmptyState} icon="map-pin" title="No encontramos esa sede" action=${html`<${Button} href=${appHref('config', 'sedes')} variant="secondary">Ver sedes</${Button}>`} />`;
  }
  const sede = config.sedes[index];
  const base = ['sedes', index];
  const p = (key) => [...base, key];
  const used = appointments.filter((a) => a.sedeId === sedeId).length;
  // Pacientes que eligieron esta sede (aunque no tengan cita): borrarla los dejaría sin sede.
  const usedLeads = leads.filter((l) => l.sedeId === sedeId || l.answers?.sede === sedeId).length;
  const slugTaken = (slug) => config.sedes.some((s, i) => i !== index && (s.slug === slug || s.id === slug));

  const remove = () => {
    updateConfig((c) => {
      c.sedes = c.sedes.filter((s) => s.id !== sedeId);
      c.blockedDates = (c.blockedDates || []).filter((b) => b.sedeId !== sedeId);
    });
    toast('Sede eliminada', { tone: 'neutral' });
    navigate('/app/config/sedes');
  };

  return html`<div class="stack-lg">
    <div class="cluster cluster--sm">
      <${Badge} tone=${sede.kind === 'propia' ? 'brand' : 'accent'}>${sede.kind === 'propia' ? 'Consultorio propio' : 'Clínica aliada'}</${Badge}>
      ${!sede.active && html`<${Badge} tone="neutral">Inactiva: no se ofrece</${Badge}>`}
      <${Button}
        variant="ghost"
        size="sm"
        icon="external"
        href=${`#/sede/${sede.slug || sede.id}${sede.toConfirm ? '?vista=previa' : ''}`}
        external=${true}
      >${sede.toConfirm ? 'Vista previa de la página (no publicada)' : 'Ver página de la sede'}</${Button}>
    </div>

    <${Group} icon="map-pin" title="Datos de la sede">
      <${CToggle} path=${p('active')} label="Activa" hint="Si la apaga, desaparece de la landing, el bot y los horarios." />
      <div class="adm-fields adm-fields--2">
        <${CText} path=${p('name')} label="Nombre" compliance />
        <${CSelect} path=${p('kind')} label="Tipo" options=${KIND_OPTIONS} />
        <${CText} path=${p('partnerName')} label="Clínica o responsable (aliadas)" />
        <${CText}
          path=${p('slug')}
          label="Enlace de la página"
          hint=${`#/sede/${sede.slug || ''} · para el QR en la recepción de la clínica`}
          validate=${(t) => (!/^[a-z0-9-]+$/.test(t) ? 'Solo minúsculas, números y guiones' : slugTaken(t) ? 'Ya lo usa otra sede' : '')}
        />
        <${CText} path=${p('address')} label="Dirección" />
        <${CText} path=${p('city')} label="Ciudad" />
        <${CText} path=${p('mapsUrl')} label="Enlace de mapa" type="url" />
        <${CText} path=${p('phone')} label="Teléfono de la sede" type="tel" />
      </div>
      <${CText} path=${p('description')} label="Descripción pública" multiline rows=${2} compliance />
      <${CText} path=${p('arrivalNotes')} label="Cómo llegar (va en el recordatorio)" multiline rows=${2} />
      <div class="adm-fields adm-fields--2">
        <${CToggle}
          path=${p('toConfirm')}
          label="Datos por confirmar"
          hint="Solo lista de espera: no se agenda ahí hasta confirmar fechas y dirección."
        />
        ${sede.kind === 'aliada' && html`<${CToggle} path=${p('dataAgreement')} label="Acuerdo de datos firmado" hint="Requisito antes de publicar (LFPDPPP)." />`}
      </div>
    </${Group}>

    <${Group} icon="clock" title="Horario semanal" subtitle=${sede.kind === 'aliada' ? 'Las clínicas aliadas suelen usar solo días de visita.' : 'Horario fijo del consultorio. Puede tener dos turnos por día.'}>
      <${WeeklyHours} path=${p('weeklyHours')} label="Horario por día" />
    </${Group}>

    <${Group} icon="calendar" title="Días de visita" subtitle="Fechas en que el doctor atiende aquí, con cupo y lugares reservados para casos prioritarios">
      <${VisitDays} base=${base} sede=${sede} config=${config} appointments=${appointments} />
    </${Group}>

    <${Group} icon="settings" title="Reglas de agenda">
      <div class="adm-fields adm-fields--3">
        <${CNumber} path=${p('slotMinutes')} label="Intervalo de horarios" unit="min" min=${10} max=${120} />
        <${CNumber} path=${p('bufferMin')} label="Margen entre citas" unit="min" min=${0} max=${60} />
        <${CNumber} path=${p('minNoticeHours')} label="Anticipación mínima" unit="h" min=${0} max=${168} />
        <${CNumber}
          path=${p('maxPerDay')}
          label="Máximo de citas por día"
          min=${1}
          max=${40}
          validate=${(n) => (n < (Number(sede.priorityReserve) || 0) ? `No puede ser menor que los lugares para prioridad (${Number(sede.priorityReserve) || 0}).` : '')}
        />
        <${CNumber}
          path=${p('priorityReserve')}
          label="Lugares para prioridad"
          min=${0}
          max=${20}
          hint="Incluidos en el máximo por día. Solo los ve un paciente con prioridad alta."
          validate=${(n) => (Number(sede.maxPerDay) > 0 && n > Number(sede.maxPerDay) ? `No puede ser mayor que el máximo por día (${Number(sede.maxPerDay)}).` : '')}
        />
        <${CNumber} path=${p('travelMinutes')} label="Traslado desde Analco" unit="min" min=${0} max=${480} />
      </div>
    </${Group}>

    <${Group} icon="lock" title="Fechas bloqueadas" subtitle="De esta sede y de todas">
      <${BlockedDates} sedeId=${sedeId} />
    </${Group}>

    <${Group} icon="trash" title="Eliminar sede">
      ${used || usedLeads
        ? html`<div class="stack-sm">
            <p class="text-sm text-muted">
              Tiene ${[used && E.pluralize(used, 'cita'), usedLeads && E.pluralize(usedLeads, 'paciente')].filter(Boolean).join(' y ')} asociados.
              Para dejar de ofrecerla, desactívela; así no se pierde el historial.
            </p>
            ${sede.active &&
            html`<div><${Button} variant="secondary" size="sm" icon="x" onClick=${() => saveAt(p('active'), false)}>Desactivar ${sede.name}</${Button}></div>`}
          </div>`
        : html`<div><${Button} variant="danger" size="sm" icon="trash" onClick=${() => setConfirmDelete(true)}>Eliminar ${sede.name}</${Button}></div>`}
    </${Group}>

    <${ConfirmDialog}
      open=${confirmDelete}
      onClose=${() => setConfirmDelete(false)}
      onConfirm=${remove}
      title="¿Eliminar la sede?"
      confirmLabel="Eliminar"
      danger
    >
      <p>Se quitan la sede y sus fechas bloqueadas. Las preguntas y reglas que la mencionen dejarán de coincidir.</p>
    </${ConfirmDialog}>
  </div>`;
}

const OPEN_STATUSES = new Set(['pendiente', 'por_aprobar', 'confirmada']);

/** Citas activas y futuras de la sede en fechas que ya no tienen horario (p. ej., se movió el día de visita). */
function strandedDates(sede, appointments, today) {
  const byDate = new Map();
  for (const a of appointments) {
    if (a.sedeId !== sede.id || !OPEN_STATUSES.has(a.status)) continue;
    const date = E.toISODate(a.start);
    if (date < today || E.windowsFor(sede, date).length) continue;
    byDate.set(date, (byDate.get(date) || 0) + 1);
  }
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count }));
}

function VisitDays({ base, sede, config, appointments }) {
  const path = [...base, 'visitDays'];
  const today = E.toISODate(new Date());
  const visits = sede.visitDays || [];
  // Hoja para mover un día de visita (mode 'day') o las citas que quedaron sin día (mode 'stranded').
  const [move, setMove] = useState(null);
  const usage = (v) => (DATE_RE.test(v.date || '') ? E.capacityFor(config, appointments, sede.id, v.date) : null);
  const nextSaturday = () => {
    const last = visits.map((v) => v.date).filter((d) => DATE_RE.test(d || '')).sort().pop();
    const from = last && last >= today ? E.addDays(last, 1) : new Date();
    return E.toISODate(E.upcomingWeekdays(from, 6, 1, { includeToday: true })[0]);
  };
  const past = visits.filter((v) => (v.date || '') < today).length;
  const stranded = strandedDates(sede, appointments, today);
  const removePast = () => {
    settleDrafts();
    const keep = visits.map((v) => (v.date || '') >= today);
    updateConfig((c) => {
      const list = getIn(c, path) || [];
      list.splice(0, list.length, ...list.filter((v) => (v.date || '') >= today));
    });
    shiftListKeys(path, (keys) => keys.filter((_, i) => keep[i]));
  };
  return html`<div class="stack">
    ${visits.length === 0 && html`<p class="text-sm text-muted">Sin días de visita. ${sede.kind === 'aliada' ? 'La landing ofrece lista de espera para esta clínica.' : ''}</p>`}
    ${stranded.map(({ date, count }) => html`<div class="callout callout--warning" key=${date}>
      <${Icon} name="alert" size=${18} />
      <div class="stack-sm">
        <p class="callout__title">${E.capitalize(longDate(date))}: ${E.pluralize(count, 'cita', 'citas')} sin día de visita</p>
        <p class="text-sm">Esa fecha ya no está en la lista. Páselas a otro día (se avisa a cada paciente por WhatsApp) o muévalas una por una desde la agenda.</p>
        <div class="cluster cluster--sm">
          <${Button} size="sm" icon="calendar" onClick=${() => setMove({ from: date, mode: 'stranded' })}>
            ${count === 1 ? 'Mover la cita afectada' : `Mover las ${count} citas afectadas`}
          </${Button}>
          <a class="btn btn--secondary btn--sm" href=${`${appHref('agenda')}?fecha=${date}&sede=${encodeURIComponent(sede.id)}`}>Ver en la agenda</a>
        </div>
      </div>
    </div>`)}
    <${ObjectList}
      path=${path}
      columns=${4}
      fields=${[
        { key: 'date', label: 'Fecha', wide: true, render: (fp) => html`<${VisitDateField} path=${fp} sedeId=${sede.id} />` },
        { key: 'start', label: 'Inicio', render: (fp) => html`<${CTime} path=${fp} label="Inicio" />` },
        { key: 'end', label: 'Fin', render: (fp) => html`<${CTime} path=${fp} label="Fin" />` },
        { key: 'capacity', label: 'Cupo', render: (fp) => html`<${VisitCapacityField} path=${fp} />` },
        { key: 'priorityReserve', label: 'Para prioridad', render: (fp) => html`<${VisitReserveField} path=${fp} sede=${sede} />` },
        {
          key: 'move',
          wide: true,
          render: (fp) => html`<${VisitMoveAction} path=${fp} sedeId=${sede.id} onMove=${(date) => setMove({ from: date, mode: 'day' })} />`,
        },
      ]}
      itemTitle=${(v) => {
        const cap = usage(v);
        const isPast = (v.date || '') < today;
        return html`<span class=${isPast ? 'text-subtle' : ''}>${longDate(v.date)}${isPast ? ' · ya pasó' : ''}</span>
          ${cap && cap.capacity != null &&
          html`<span class="adm-capacity-inline">
            <${Bar} value=${cap.booked} max=${cap.capacity} tone=${cap.remaining === 0 ? 'warning' : 'brand'} label=${`${cap.booked} de ${cap.capacity} ocupados`} />
            <span class="text-xs tabular">${cap.booked}/${cap.capacity}</span>
          </span>`}`;
      }}
      newItem=${() => ({ date: nextSaturday(), start: '10:00', end: '18:00', capacity: Number(sede.maxPerDay) || 8, priorityReserve: Math.min(Number(sede.priorityReserve) || 0, Number(sede.maxPerDay) || 8) })}
      addLabel="Agregar día de visita"
    />
    ${past > 0 &&
    html`<div>
      <${Button} variant="ghost" size="sm" icon="trash" onClick=${removePast}>
        Quitar ${E.pluralize(past, 'día pasado', 'días pasados')}
      </${Button}>
    </div>`}
    <${Sheet}
      open=${Boolean(move)}
      onClose=${() => setMove(null)}
      title=${move ? (move.mode === 'day' ? `Mover el día de visita del ${E.fmtDateShort(move.from)}` : `Citas del ${E.fmtDateShort(move.from)} sin día de visita`) : ''}
      description=${sede.name}
      size="md"
    >
      ${move && html`<${VisitMovePanel} key=${`${move.mode}-${move.from}`} sede=${sede} from=${move.from} mode=${move.mode} onClose=${() => setMove(null)} />`}
    </${Sheet}>
  </div>`;
}

/** Fecha de un día de visita. Si ya tiene citas, recuerda que cambiarla a mano las deja sin día. */
function VisitDateField({ path, sedeId }) {
  const date = useStore((s) => getIn(s.config, path));
  const count = useStore((s) => (DATE_RE.test(date || '') ? E.appointmentsOnDay(s.appointments, sedeId, date).length : 0));
  const hint = count ? `Tiene ${E.pluralize(count, 'cita')}: para cambiar la fecha sin dejarlas fuera, use «Mover día y citas».` : '';
  return html`<${CDate} path=${path} label="Fecha" hint=${hint} />`;
}

/** Cupo efectivo del día (si está vacío, el máximo por día de la sede). */
const effectiveCapacity = (visit, sede) => {
  const own = visit?.capacity;
  if (own != null && own !== '' && Number.isFinite(Number(own))) return Number(own);
  return Number(sede?.maxPerDay) > 0 ? Number(sede.maxPerDay) : null;
};

function VisitCapacityField({ path }) {
  const reserve = useStore((s) => Number(getIn(s.config, [...path.slice(0, -1), 'priorityReserve'])) || 0);
  return html`<${CNumber}
    path=${path}
    label="Cupo"
    min=${1}
    max=${40}
    validate=${(n) => (n < reserve ? `No puede ser menor que los lugares para prioridad (${reserve}).` : '')}
  />`;
}

function VisitReserveField({ path, sede }) {
  const visit = useStore((s) => getIn(s.config, path.slice(0, -1)));
  const cap = effectiveCapacity(visit, sede);
  return html`<${CNumber}
    path=${path}
    label="Para prioridad"
    min=${0}
    max=${20}
    hint="Incluidos en el cupo."
    validate=${(n) => (cap != null && n > cap ? `No puede ser mayor que el cupo (${cap}).` : '')}
  />`;
}

/** Botón «Mover día y citas» de un día de visita futuro. */
function VisitMoveAction({ path, sedeId, onMove }) {
  const date = useStore((s) => getIn(s.config, [...path.slice(0, -1), 'date']));
  const count = useStore((s) => (DATE_RE.test(date || '') ? E.appointmentsOnDay(s.appointments, sedeId, date).length : 0));
  if (!DATE_RE.test(date || '') || date < E.toISODate(new Date())) return null;
  return html`<div class="adm-visit-move">
    <p class="text-sm text-muted">${count ? `${E.pluralize(count, 'cita activa', 'citas activas')} este día.` : 'Sin citas este día.'}</p>
    <${Button} variant="secondary" size="sm" icon="calendar" onClick=${() => onMove(date)}>${count ? 'Mover día y citas' : 'Mover a otra fecha'}</${Button}>
  </div>`;
}

// ---------------------------------------------------------------------------
// Mover un día de visita con sus citas (o las citas que quedaron sin día). Primero se ve el plan; nada se envía:
// al final queda el aviso de cambio de fecha listo para abrir en WhatsApp, paciente por paciente.

/** Siguiente fecha libre a una semana (mismo día de la semana) que no sea ya día de visita. */
function suggestedTarget(sede, from, today) {
  const taken = new Set((sede.visitDays || []).map((v) => v.date));
  let d = E.toISODate(E.addDays(from, 7));
  while (d < today) d = E.toISODate(E.addDays(d, 7));
  for (let i = 0; i < 12 && taken.has(d); i += 1) d = E.toISODate(E.addDays(d, 7));
  return d;
}

/** Día de visita publicado más cercano a `from` (para citas que quedaron sin día). */
function nearestVisitDay(sede, from, today) {
  const target = E.toDate(from).getTime();
  return (sede.visitDays || [])
    .map((v) => v.date)
    .filter((d) => DATE_RE.test(d || '') && d >= today && d !== from)
    .sort((a, b) => Math.abs(E.toDate(a) - target) - Math.abs(E.toDate(b) - target) || a.localeCompare(b))[0] || '';
}

function VisitMovePanel({ sede, from, mode, onClose }) {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const leads = useStore((s) => s.leads);
  const now = new Date();
  const today = E.toISODate(now);
  const [to, setTo] = useState(() => (mode === 'day' ? suggestedTarget(sede, from, today) : nearestVisitDay(sede, from, today)));
  const [allowTimeChange, setAllowTimeChange] = useState(true);
  const [result, setResult] = useState(null);

  if (result) return html`<${VisitMoveResult} sede=${sede} result=${result} onClose=${onClose} />`;

  const leadById = new Map(leads.map((l) => [l.id, l]));
  const nameOf = (leadId) => (leadById.get(leadId) ? leadName(leadById.get(leadId)) : 'Cita sin paciente');
  const affected = E.appointmentsOnDay(appointments, sede.id, from);
  const targetIsVisitDay = (sede.visitDays || []).some((v) => v.date === to);
  // Con el día: si la fecha nueva ya es día de visita, las citas se juntan ahí y el día viejo se quita al final.
  const moveDay = mode === 'day' && !targetIsVisitDay;
  const upcoming = (sede.visitDays || []).map((v) => v.date).filter((d) => DATE_RE.test(d || '') && d >= today && d !== from).sort();

  let error = '';
  if (!DATE_RE.test(to || '')) error = 'Elija la fecha nueva.';
  else if (to === from) error = 'La fecha nueva es la misma.';
  else if (to < today) error = 'La fecha nueva ya pasó.';
  const planConfig = !error && moveDay ? E.withVisitDayMoved(config, sede.id, from, to).config : config;
  const plan = error ? null : E.planVisitMove(planConfig, appointments, { sedeId: sede.id, fromDate: from, toDate: to, now, allowTimeChange });
  const moves = plan?.moves || [];
  const conflicts = plan?.conflicts || [];
  const canApply = Boolean(plan) && (mode === 'day' || moves.length > 0);

  const apply = () => {
    if (!canApply) return;
    settleDrafts();
    const r = moveVisitAppointments(sede.id, from, to, { allowTimeChange, moveVisitDay: moveDay });
    if (!r.ok) {
      toast(r.error || 'No se pudo mover', { tone: 'danger' });
      return;
    }
    // Se juntó con un día ya publicado: el día viejo se quita si no quedó ninguna cita en él.
    let removedOldDay = false;
    if (mode === 'day' && targetIsVisitDay && !r.conflicts.length) {
      updateConfig((c) => {
        const target = c.sedes.find((x) => x.id === sede.id);
        if (target) target.visitDays = (target.visitDays || []).filter((v) => v.date !== from);
      });
      removedOldDay = true;
    }
    setResult({
      from, to, mode, mergedInto: mode === 'day' && targetIsVisitDay, removedOldDay,
      moved: r.moved.map((m) => ({ ...m, rescheduled: false })),
      conflicts: r.conflicts,
    });
    toast(r.moved.length ? `${E.pluralize(r.moved.length, 'cita movida', 'citas movidas')}. Falta avisar a cada paciente.` : 'Día de visita movido.', { tone: 'success' });
  };

  const applyLabel = mode === 'day'
    ? affected.length ? `Mover el día y ${moves.length === 1 ? 'su cita' : `sus ${moves.length} citas`}` : 'Mover el día'
    : moves.length === 1 ? 'Mover la cita afectada' : `Mover las ${moves.length} citas afectadas`;

  return html`<div class="stack">
    <p class="text-sm text-muted">
      ${mode === 'day'
        ? `Cambia la fecha del día de visita del ${E.fmtDateLong(from)} y pasa sus citas al día nuevo. Las confirmadas vuelven a «pendiente de confirmar». No se envía nada a nadie.`
        : `Estas citas quedaron en una fecha sin día de visita (p. ej., se cambió la fecha a mano). Elija a qué día pasarlas. No se envía nada a nadie.`}
    </p>
    <${TextField} type="date" label="Fecha nueva" value=${to} min=${today} onChange=${setTo} error=${plan ? '' : error} />
    ${upcoming.length > 0 &&
    html`<div class="stack-sm">
      <p class="text-xs text-muted">Días de visita publicados</p>
      <div class="adm-chip-wrap" role="group" aria-label="Días de visita publicados">
        ${upcoming.slice(0, 6).map((d) => html`<${Chip} key=${d} selected=${to === d} onClick=${() => setTo(d)}>${E.capitalize(E.fmtDateShort(d))}</${Chip}>`)}
      </div>
    </div>`}
    ${mode === 'day' && targetIsVisitDay && !error &&
    html`<p class="text-sm">El ${E.fmtDateLong(to)} ya es día de visita: las citas se juntan en ese día y el del ${E.fmtDateShort(from)} se quita de la lista.</p>`}
    <${Toggle}
      checked=${allowTimeChange}
      onChange=${setAllowTimeChange}
      label="Si la hora ya no está libre, usar la más cercana"
      hint="Apagado: esas citas quedan para reagendar a mano."
    />

    ${plan &&
    html`<div class="adm-move-plan stack-sm" aria-live="polite">
      <p class="fw-800">
        ${affected.length === 0
          ? 'Este día no tiene citas activas.'
          : `Se ${moves.length === 1 ? 'mueve' : 'mueven'} ${moves.length} de ${E.pluralize(affected.length, 'cita')} al ${E.fmtDateLong(to)}.`}
      </p>
      ${moves.length > 0 &&
      html`<ul class="adm-move-list">
        ${moves.map((m) => html`<li key=${m.appointmentId}>
          <span class="grow"><strong>${nameOf(m.leadId)}</strong></span>
          <span class="text-sm tabular">${E.fmtTime(m.previousStart)} → ${E.fmtTime(m.start)}</span>
          <${Badge} size="sm" tone=${m.keptTime ? 'success' : 'warning'}>${m.keptTime ? 'Misma hora' : 'Hora nueva'}</${Badge}>
        </li>`)}
      </ul>`}
      ${conflicts.length > 0 &&
      html`<div class="callout callout--warning">
        <${Icon} name="alert" size=${18} />
        <div class="stack-sm">
          <p class="callout__title">${conflicts.length === 1 ? 'Una cita no cabe' : `${conflicts.length} citas no caben`}: se quedan el ${E.fmtDateShort(from)} para reagendarlas a mano</p>
          <ul class="adm-bullets text-sm">
            ${conflicts.map((c) => html`<li key=${c.appointmentId}><strong>${nameOf(c.leadId)}</strong> (${E.fmtTime(c.start)}): ${c.reason}</li>`)}
          </ul>
        </div>
      </div>`}
    </div>`}

    <div class="cluster cluster--end">
      <${Button} variant="ghost" onClick=${onClose}>Cancelar</${Button}>
      <${Button} icon="calendar" disabled=${!canApply} onClick=${apply} class="btn--wrap">${applyLabel}</${Button}>
    </div>
  </div>`;
}

/** Resultado: aviso por paciente (abrir WhatsApp) y citas que hay que reagendar a mano. */
function VisitMoveResult({ sede, result, onClose }) {
  const leads = useStore((s) => s.leads);
  const appointments = useStore((s) => s.appointments);
  const [moved, setMoved] = useState(result.moved);
  const [conflicts, setConflicts] = useState(result.conflicts);
  const [opened, setOpened] = useState(() => new Set());
  const [rescheduling, setRescheduling] = useState(null);
  const [oldDayRemoved, setOldDayRemoved] = useState(result.removedOldDay);
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const nameOf = (leadId) => (leadById.get(leadId) ? leadName(leadById.get(leadId)) : 'Cita sin paciente');
  const markOpened = (id) => setOpened((prev) => new Set([...prev, id]));

  if (rescheduling) {
    const appt = appointments.find((a) => a.id === rescheduling);
    return html`<${ConflictReschedule}
      appt=${appt}
      name=${appt ? nameOf(appt.leadId) : ''}
      sedeId=${sede.id}
      onCancel=${() => setRescheduling(null)}
      onDone=${(next) => {
        setMoved((list) => [...list, { appointmentId: next.id, leadId: next.leadId, previousStart: next.previousStart, start: next.start, keptTime: false, rescheduled: true }]);
        setConflicts((list) => list.filter((c) => c.appointmentId !== next.id));
        setRescheduling(null);
      }}
    />`;
  }

  const removeOldDay = () => {
    settleDrafts();
    updateConfig((c) => {
      const target = c.sedes.find((x) => x.id === sede.id);
      if (target) target.visitDays = (target.visitDays || []).filter((v) => v.date !== result.from);
    });
    setOldDayRemoved(true);
    toast(`Se quitó el día del ${E.fmtDateShort(result.from)}`, { tone: 'success' });
  };
  const pending = moved.filter((m) => !opened.has(m.appointmentId)).length;

  return html`<div class="stack">
    <div class="callout callout--success" role="status">
      <${Icon} name="check-circle" size=${18} />
      <div>
        <p class="callout__title">
          ${moved.length ? `${E.pluralize(moved.length, 'cita movida', 'citas movidas')} al ${E.fmtDateLong(result.to)}` : `Día de visita movido al ${E.fmtDateLong(result.to)}`}
        </p>
        <p class="text-sm">${moved.length ? 'No se envió nada: avise a cada paciente con el mensaje listo de abajo.' : 'No había citas que avisar.'}</p>
      </div>
    </div>

    ${moved.length > 0 &&
    html`<section class="stack-sm" aria-label="Avisos por paciente">
      <p class="fw-800">Avisar por WhatsApp ${pending ? html`<span class="text-sm text-muted">· faltan ${pending}</span>` : html`<span class="text-sm text-success">· todos abiertos</span>`}</p>
      <ul class="adm-notice-list">
        ${moved.map((m) => html`<li key=${m.appointmentId} class="adm-notice">
          <div class="adm-notice__head">
            <div class="grow">
              <p class="fw-700">${nameOf(m.leadId)}</p>
              <p class="text-xs text-muted">${E.capitalize(E.fmtDateShort(m.previousStart))} ${E.fmtTime(m.previousStart)} → ${E.fmtDateShort(m.start)} ${E.fmtTime(m.start)}${m.rescheduled ? ' · reagendada' : m.keptTime ? ' · misma hora' : ' · hora nueva'}</p>
            </div>
            ${opened.has(m.appointmentId) && html`<${Badge} size="sm" tone="success" icon="check">Aviso abierto</${Badge}>`}
          </div>
          <details class="adm-details">
            <summary>Ver el aviso</summary>
            <${DateChangeNotice} appointmentId=${m.appointmentId} onOpened=${() => markOpened(m.appointmentId)} />
          </details>
        </li>`)}
      </ul>
    </section>`}

    ${conflicts.length > 0 &&
    html`<section class="stack-sm" aria-label="Citas por reagendar">
      <p class="fw-800">Reagendar a mano (${conflicts.length})</p>
      <ul class="adm-notice-list">
        ${conflicts.map((c) => html`<li key=${c.appointmentId} class="adm-notice">
          <div class="adm-notice__head">
            <div class="grow">
              <p class="fw-700">${nameOf(c.leadId)}</p>
              <p class="text-xs text-muted">${E.capitalize(E.fmtDateShort(c.start))} ${E.fmtTime(c.start)} · ${c.reason}</p>
            </div>
            <${Button} size="sm" variant="secondary" icon="calendar" onClick=${() => setRescheduling(c.appointmentId)}>Reagendar</${Button}>
          </div>
        </li>`)}
      </ul>
    </section>`}

    ${result.mergedInto && !oldDayRemoved &&
    html`<div class="callout callout--warning">
      <${Icon} name="alert" size=${18} />
      <div class="stack-sm">
        <p class="text-sm">El día del ${E.fmtDateShort(result.from)} sigue publicado porque ${conflicts.length ? 'quedan citas por reagendar' : 'quedaban citas por reagendar'}. Quítelo cuando ya no tenga citas para que no se ofrezcan horarios ese día.</p>
        ${conflicts.length === 0 && html`<div><${Button} size="sm" variant="secondary" icon="trash" onClick=${removeOldDay}>Quitar el día del ${E.fmtDateShort(result.from)}</${Button}></div>`}
      </div>
    </div>`}

    <div class="cluster cluster--end">
      <${Button} onClick=${onClose}>Listo</${Button}>
    </div>
  </div>`;
}

/** Reagendar una cita que no cupo en el día nuevo (mismos horarios reales que la hoja de la cita). */
function ConflictReschedule({ appt, name, sedeId, onCancel, onDone }) {
  const [sede, setSede] = useState(appt?.sedeId || sedeId);
  const [typeId, setTypeId] = useState(appt?.typeId);
  if (!appt) {
    return html`<div class="stack">
      <p class="text-sm text-muted">Esa cita ya no existe.</p>
      <${Button} variant="ghost" icon="arrow-left" onClick=${onCancel}>Volver</${Button}>
    </div>`;
  }
  const onPick = (slot) => {
    const r = updateAppointment(appt.id, { start: slot.start, sedeId: sede, typeId }, { note: 'reagendada al mover el día de visita' });
    if (!r.ok) {
      toast(r.error || 'No se pudo mover', { tone: 'danger' });
      return;
    }
    toast(`Cita movida al ${E.fmtDateTime(slot.start)}`, { tone: 'success' });
    onDone(r.appointment);
  };
  return html`<div class="stack">
    <p class="fw-700">Reagendar a ${name}</p>
    <p class="text-sm text-muted">Elija un horario real (actual: ${E.fmtDateTime(appt.start)}); después queda su aviso listo para WhatsApp.</p>
    <${SlotPicker}
      sedeId=${sede}
      typeId=${typeId}
      priority=${Boolean(appt.priority)}
      excludeAppointmentId=${appt.id}
      onSede=${setSede}
      onType=${setTypeId}
      onPick=${onPick}
    />
    <${Button} variant="ghost" icon="arrow-left" onClick=${onCancel}>Volver a la lista</${Button}>
  </div>`;
}
