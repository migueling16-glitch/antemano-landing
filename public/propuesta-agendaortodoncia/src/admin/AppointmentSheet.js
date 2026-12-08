// Hoja de acciones de una cita (confirmar, aprobar, mover, cancelar, asistió/no asistió, recordatorios)
// y hoja para agendar a un lead sin cita. Las dos usan el motor real de disponibilidad.
import { html, useEffect, useMemo, useState } from '../vendor.js';
import {
  useStore, selectAppointment, selectLead, approveAppointment, confirmAppointment, updateAppointment, createAppointment,
} from '../store.js';
import * as E from '../engine/index.js';
import { Sheet, Button, Badge, SelectField, TextField, EmptyState, cx, toast } from '../ui/index.js';
import { appHref, leadName, sedeName, typeName, isActiveAppointment } from './lib.js';
import { ApptStatus, PriorityFlag } from './chips.js';
import { KeyValues, ProfilePill, WhatsAppComposer, DateChangeNotice } from './parts.js';

// ---------------------------------------------------------------------------
// Selector de horario (sede + tipo + 3 sugeridos + más días)

const DAYS_STEP = 4;

export function SlotPicker({ sedeId, typeId, priority = false, excludeAppointmentId, onSede, onType, onPick, busy = false }) {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const [visibleDays, setVisibleDays] = useState(DAYS_STEP);
  const opts = { sedeId, typeId, priority, now: new Date(), excludeAppointmentId };
  const suggested = useMemo(() => E.suggestThree(config, appointments, opts), [config, appointments, sedeId, typeId, priority, excludeAppointmentId]);
  const byDay = useMemo(() => {
    const groups = E.groupBy(E.slotsFor(config, appointments, { ...opts, days: 60 }), (s) => s.date);
    return Object.entries(groups);
  }, [config, appointments, sedeId, typeId, priority, excludeAppointmentId]);

  // Las sedes por confirmar solo tienen lista de espera: no se agenda ahí hasta tener fechas y dirección.
  const sedeOptions = config.sedes.filter((s) => s.active && !s.toConfirm).map((s) => ({ value: s.id, label: s.name }));
  const typeOptions = config.appointmentTypes.map((t) => ({ value: t.id, label: `${t.name} · ${t.durationMin} min` }));
  const slotButton = (slot, withDay) => html`<button key=${slot.start} type="button" class="slot" disabled=${busy} onClick=${() => onPick(slot)}>
    ${withDay && html`<span class="slot__day">${E.fmtDateShort(slot.start)}</span>`}
    <span class="slot__time">${E.fmtTime(slot.start)}</span>
    ${slot.remaining != null && html`<span class="text-xs">quedan ${slot.remaining}</span>`}
  </button>`;

  return html`<div class="stack">
    <div class="adm-fields adm-fields--2">
      <${SelectField} label="Sede" value=${sedeId} onChange=${onSede} options=${sedeOptions} />
      <${SelectField} label="Tipo de cita" value=${typeId} onChange=${onType} options=${typeOptions} />
    </div>
    ${priority && html`<p class="text-xs text-muted"><${PriorityFlag} size="sm" /> puede usar los lugares reservados para prioridad.</p>`}
    ${suggested.length === 0
      ? html`<${EmptyState} compact icon="calendar" title="Sin horarios en esta sede" text="No hay días con cupo en las próximas semanas. Pruebe otra sede o publique un día de visita en Configuración → Sedes." />`
      : html`<div class="stack-sm">
          <p class="fw-700 text-sm">Sugeridos</p>
          <div class="slot-grid">${suggested.map((s) => slotButton(s, true))}</div>
        </div>
        <details class="adm-details">
          <summary>Ver más horarios</summary>
          <div class="stack">
            ${byDay.slice(0, visibleDays).map(
              ([date, slots]) => html`<div key=${date} class="stack-sm">
                <p class="fw-700 text-sm">${E.capitalize(E.fmtDateLong(date))}</p>
                <div class="slot-grid">${slots.map((s) => slotButton(s, false))}</div>
              </div>`,
            )}
            ${byDay.length > visibleDays &&
            html`<${Button} variant="ghost" size="sm" icon="plus" onClick=${() => setVisibleDays((n) => n + DAYS_STEP)}>Más días</${Button}>`}
          </div>
        </details>`}
  </div>`;
}

// ---------------------------------------------------------------------------
// Hoja de una cita

/**
 * @param {{ id: string|null, onClose: fn, initialMode?: 'main'|'move'|'cancel' }} props
 */
export function AppointmentSheet({ id, onClose, initialMode = 'main' }) {
  const appt = useStore((s) => (id ? selectAppointment(s, id) : null));
  const lead = useStore((s) => (appt?.leadId ? selectLead(s, appt.leadId) : null));
  const config = useStore((s) => s.config);
  const [mode, setMode] = useState(initialMode);
  useEffect(() => setMode(initialMode), [id, initialMode]);

  const open = Boolean(id && appt);
  const title = appt ? (lead ? leadName(lead) : 'Cita') : '';
  const description = appt ? `${typeName(config, appt.typeId)} · ${sedeName(config, appt.sedeId)}` : '';
  return html`<${Sheet} open=${open} onClose=${onClose} title=${title} description=${description} size="md">
    ${open && mode === 'main' && html`<${AppointmentMain} appt=${appt} lead=${lead} config=${config} onMode=${setMode} onClose=${onClose} />`}
    ${open && mode === 'move' && html`<${MovePanel} appt=${appt} onDone=${() => setMode('main')} />`}
    ${open && mode === 'cancel' && html`<${CancelPanel} appt=${appt} lead=${lead} onDone=${() => setMode('main')} />`}
  </${Sheet}>`;
}

function run(result, okMessage) {
  if (result?.ok) toast(okMessage, { tone: 'success' });
  else toast(result?.error || 'No se pudo guardar', { tone: 'danger' });
  return Boolean(result?.ok);
}

function AppointmentMain({ appt, lead, config, onMode, onClose }) {
  const now = new Date();
  const start = E.toDate(appt.start);
  const checks = lead ? E.profileChecks(lead, appt, config) : null;
  // Con includeSkipped también se ven los que no se enviarán y por qué ("Omitido: ya confirmó", "la cita se movió").
  const reminders = E.refreshReminders(config, appt, now, { includeSkipped: true });
  const templateName = (tid) => config.messaging.templates.find((t) => t.id === tid)?.name || tid;
  const active = isActiveAppointment(appt);
  // "¿Cómo le fue?" solo cuando la cita ya empezó (no desde la mañana para una cita de la tarde).
  const started = start <= now;
  const canResolve = active && appt.status !== 'por_aprobar' && started;
  const resolvesLater = active && appt.status !== 'por_aprobar' && !started && E.isSameDay(start, now);
  const type = E.getType(config, appt.typeId);

  return html`<div class="stack">
    <div class="cluster cluster--sm">
      <${ApptStatus} status=${appt.status} short=${false} />
      ${appt.priority && html`<${PriorityFlag} />`}
      <${ProfilePill} checks=${checks} />
    </div>
    <${KeyValues}
      items=${[
        ['Fecha', `${E.capitalize(E.fmtDateLong(start))} (${E.fmtDayDistance(start, now)})`],
        ['Hora', `${E.fmtTime(start)} – ${E.fmtTime(appt.end)}`],
        ['Sede', sedeName(config, appt.sedeId)],
        ['Tipo', type ? `${type.name} · ${type.durationMin} min${type.durationConfirmed ? '' : ' (duración por confirmar)'}` : appt.typeId],
        ['Confirmó', appt.confirmedAt ? E.fmtDateTime(appt.confirmedAt) : 'Aún no'],
      ]}
    />

    ${appt.status === 'por_aprobar' &&
    html`<div class="callout callout--warning">
      <div class="stack-sm">
        <p class="callout__title">El doctor revisa antes de confirmar (menos de 24 h)</p>
        <p>${lead?.route ? `${lead.route.ruleId} · ${lead.route.ruleName}.` : ''} Apruebe para que quede pendiente de confirmar por el paciente, o mueva la cita.</p>
        <div class="cluster cluster--sm">
          <${Button} size="sm" icon="check" onClick=${() => run(approveAppointment(appt.id), 'Cita aprobada. Quedó pendiente de confirmar.')}>Aprobar</${Button}>
          <${Button} size="sm" variant="secondary" icon="calendar" onClick=${() => onMode('move')}>Reagendar</${Button}>
          <${Button} size="sm" variant="danger" icon="x" onClick=${() => onMode('cancel')}>Cancelar y avisar</${Button}>
        </div>
      </div>
    </div>`}

    ${active &&
    html`<div class="cluster cluster--sm">
      ${appt.status === 'pendiente' &&
      html`<${Button} size="sm" icon="check-double" onClick=${() => run(confirmAppointment(appt.id, { via: 'consultorio' }), 'Cita confirmada')}>Marcar confirmada</${Button}>`}
      ${appt.status !== 'por_aprobar' && html`<${Button} size="sm" variant="secondary" icon="calendar" onClick=${() => onMode('move')}>Mover</${Button}>`}
      ${appt.status !== 'por_aprobar' && html`<${Button} size="sm" variant="danger" icon="x" onClick=${() => onMode('cancel')}>Cancelar</${Button}>`}
    </div>`}

    ${resolvesLater &&
    html`<p class="text-xs text-muted">«Asistió / No asistió» aparece a las ${E.fmtTime(start)}, cuando empieza la cita.</p>`}

    ${canResolve &&
    html`<div class="adm-resolve">
      <p class="fw-700 text-sm">¿Cómo le fue a la cita?</p>
      <div class="cluster cluster--sm">
        <${Button} size="sm" variant="accent" icon="check-circle" onClick=${() => run(updateAppointment(appt.id, { status: 'asistio' }), 'Registrado: asistió')}>Asistió</${Button}>
        <${Button} size="sm" variant="secondary" icon="x-circle" onClick=${() => run(updateAppointment(appt.id, { status: 'no_show' }), 'Registrado: no asistió. Envíele el mensaje para reprogramar.')}>No asistió</${Button}>
      </div>
    </div>`}

    ${reminders.length > 0 &&
    html`<details class="adm-details">
      <summary>Cadena de recordatorios (${reminders.length})</summary>
      <ul class="adm-reminders">
        ${reminders.map(
          (r) => html`<li key=${r.templateId} class=${E.isSkippedReminderStatus(r.status) ? 'is-skipped' : ''}>
            <div class="grow">
              <p class="fw-700 text-sm">${templateName(r.templateId)}</p>
              <p class="text-xs text-muted">${E.TRIGGERS[r.trigger]?.label || r.trigger} · ${E.fmtDateTime(r.at)}</p>
            </div>
            <${Badge} size="sm" tone=${E.reminderStatusTone(r.status)}>${E.reminderStatusLabel(r.status)}</${Badge}>
          </li>`,
        )}
      </ul>
      <p class="text-xs text-subtle">En el prototipo nada se envía: «Enviado (simulado)» es lo que ya habría salido.</p>
    </details>`}

    ${lead &&
    html`<details class="adm-details">
      <summary>Escribir por WhatsApp</summary>
      <${WhatsAppComposer} lead=${lead} appointment=${appt} compact />
    </details>`}

    ${lead && html`<a class="link" href=${appHref('leads', lead.id)} onClick=${onClose}>Ver ficha completa del paciente</a>`}
  </div>`;
}

function MovePanel({ appt, onDone }) {
  const [sedeId, setSedeId] = useState(appt.sedeId);
  const [typeId, setTypeId] = useState(appt.typeId);
  const [moved, setMoved] = useState(false);
  const onPick = (slot) => {
    const ok = run(updateAppointment(appt.id, { start: slot.start, sedeId, typeId }, { note: 'movida desde la app' }), `Cita movida al ${E.fmtDateTime(slot.start)}`);
    if (ok) setMoved(true);
  };
  // Después de mover, el siguiente paso es avisar al paciente (texto listo; nada se envía solo).
  if (moved) {
    return html`<div class="stack">
      <p class="fw-700">Avise al paciente del cambio</p>
      <${DateChangeNotice} appointmentId=${appt.id} />
      <${Button} variant="ghost" icon="arrow-left" onClick=${onDone}>Listo</${Button}>
    </div>`;
  }
  return html`<div class="stack">
    <p class="text-sm text-muted">Elija el nuevo horario (actual: ${E.fmtDateTime(appt.start)}); se recalculan fin y recordatorios.</p>
    <${SlotPicker}
      sedeId=${sedeId}
      typeId=${typeId}
      priority=${appt.priority}
      excludeAppointmentId=${appt.id}
      onSede=${setSedeId}
      onType=${setTypeId}
      onPick=${onPick}
    />
    <${Button} variant="ghost" icon="arrow-left" onClick=${onDone}>Volver</${Button}>
  </div>`;
}

function CancelPanel({ appt, lead, onDone }) {
  const [reason, setReason] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const onConfirm = () => {
    const ok = run(updateAppointment(appt.id, { status: 'cancelada' }, { note: reason.trim() }), 'Cita cancelada. El lugar quedó libre.');
    if (ok) setCancelled(true);
  };
  // Después de cancelar, el siguiente paso es avisar al paciente (con el mensaje listo para revisar).
  if (cancelled) {
    return html`<div class="stack">
      <p class="fw-700">Avise al paciente</p>
      ${lead ? html`<${WhatsAppComposer} lead=${lead} compact />` : html`<p class="text-sm text-muted">Esta cita no tiene paciente asociado.</p>`}
      <${Button} variant="ghost" icon="arrow-left" onClick=${onDone}>Listo</${Button}>
    </div>`;
  }
  return html`<div class="stack">
    <div class="callout callout--danger">
      <p>Se libera el lugar para otra familia y el paciente vuelve a la bandeja como <strong>Nuevo</strong> para reagendar o registrar el motivo.</p>
    </div>
    <${TextField} label="Motivo" optional value=${reason} onChange=${setReason} placeholder="Ej.: el paciente pidió cambiar de fecha" />
    <div class="cluster cluster--end">
      <${Button} variant="ghost" onClick=${onDone}>No cancelar</${Button}>
      <${Button} variant="danger" icon="x" onClick=${onConfirm}>Sí, cancelar cita</${Button}>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Agendar a un lead sin cita activa

export function BookSheet({ leadId, onClose }) {
  const lead = useStore((s) => (leadId ? selectLead(s, leadId) : null));
  const config = useStore((s) => s.config);
  const defaultSede = () => (lead?.sedeId && E.getSede(config, lead.sedeId)?.active ? lead.sedeId : config.sedes.find((s) => s.active)?.id);
  // Sin tipo en la ruta (regla automática): el que corresponde a la edad (ortopedia o ortodoncia).
  const defaultType = () => lead?.route?.action?.appointmentTypeId || E.typeIdForSegment(config, lead?.segment);
  const [sedeId, setSedeId] = useState(defaultSede);
  const [typeId, setTypeId] = useState(defaultType);
  useEffect(() => {
    setSedeId(defaultSede());
    setTypeId(defaultType());
  }, [leadId]);
  const priority = Boolean(lead?.route?.action?.priority || lead?.score?.tier === 'prioridad');

  const onPick = (slot) => {
    const result = createAppointment({ leadId: lead.id, sedeId, typeId, start: slot.start, priority });
    if (run(result, `Cita agendada: ${E.fmtDateTime(slot.start)}`)) onClose();
  };
  const isReview = lead?.route?.action?.type === 'review';
  return html`<${Sheet} open=${Boolean(lead)} onClose=${onClose} title=${lead ? `Agendar a ${leadName(lead)}` : ''} description=${lead ? `Ruta ${lead.route?.ruleId}: ${lead.route?.ruleName}` : ''}>
    ${lead &&
    html`<div class="stack">
      ${isReview && html`<p class=${cx('callout', 'callout--warning')}>Esta ruta pide revisión del doctor: la cita queda "por aprobar".</p>`}
      <${SlotPicker} sedeId=${sedeId} typeId=${typeId} priority=${priority} onSede=${setSedeId} onType=${setTypeId} onPick=${onPick} />
    </div>`}
  </${Sheet}>`;
}
