// "Hoy": lo primero que ve el doctor al abrir la app. Urgencias, citas por aprobar, leads sin respuesta,
// citas de hoy y próximas por sede, y días de visita con su cupo.
import { html, useState } from '../vendor.js';
import { useStore, approveAppointment, markContacted } from '../store.js';
import * as E from '../engine/index.js';
import { Badge, Button, Card, EmptyState, Icon, Stat, toast } from '../ui/index.js';
import { appHref, leadName, sedeName, typeName, slaTone, minutesSince, composeMessage, suggestedMessageId } from './lib.js';
import { ApptStatus } from './chips.js';
import { PageHeader, BlockTitle, LeadRow, AppointmentRow } from './parts.js';
import { AppointmentSheet } from './AppointmentSheet.js';

const UPCOMING_PER_SEDE = 4;
// Citas creadas hace menos de esto se destacan arriba como «Nueva» (p. ej., la que se acaba de agendar en la demo).
const NEW_APPT_MINUTES = 60;
const NEW_LIMIT = 6;
// Coexistencia (WhatsApp Business app + API): Meta desconecta tras ~14 días sin abrir la app; avisamos a los 12.
const WA_APP_REMINDER_DAYS = 12;

function greeting(now) {
  const h = now.getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export default function TodayView() {
  const leads = useStore((s) => s.leads);
  const appointments = useStore((s) => s.appointments);
  const config = useStore((s) => s.config);
  const now = new Date();
  const [sheet, setSheet] = useState({ id: null, mode: 'main' });
  const openSheet = (id, mode = 'main') => setSheet({ id, mode });

  const overview = E.todayOverview({ leads, appointments }, now);
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const apptById = new Map(appointments.map((a) => [a.id, a]));
  const todayActive = overview.appointmentsToday.filter((a) => a.status !== 'cancelada');
  const upcoming = overview.upcoming.filter((a) => !E.isSameDay(a.start, now));
  const recent = appointments
    .filter((a) => !['cancelada', 'por_aprobar'].includes(a.status) && a.createdAt && minutesSince(a.createdAt, now) < NEW_APPT_MINUTES && E.toDate(a.start) >= E.startOfDay(now))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return html`<div class="stack-lg">
    <${PageHeader}
      eyebrow=${E.capitalize(E.fmtDateLong(now))}
      title=${`${greeting(now)}, ${config.doctor.displayName}`}
      subtitle=${summaryLine(overview)}
    />

    <div class="grid grid--stats">
      <${Stat} icon="calendar" tone="brand" value=${todayActive.length} label="Citas hoy" note=${todayActive.length ? `Primera: ${E.fmtTime(todayActive[0].start)}` : 'Sin citas'} />
      <${Stat} icon="clipboard" value=${overview.pendingApproval.length} label="Por aprobar" note="Revisión del doctor (24 h)" />
      <${Stat} icon="inbox" value=${overview.newUnanswered.length} label="Nuevos sin respuesta" note="Meta: responder en horario de consulta" />
      <${Stat} icon="alert" value=${overview.urgent.length} label="Urgencias" note=${overview.urgent.length ? 'Atender primero' : 'Ninguna'} />
    </div>

    <${SetupAlerts} config=${config} now=${now} />

    ${overview.urgent.length > 0 && html`<${UrgentBlock} leads=${overview.urgent} config=${config} now=${now} />`}

    ${recent.length > 0 && html`<${RecentBlock} appts=${recent} leadById=${leadById} config=${config} now=${now} />`}

    ${overview.pendingApproval.length > 0 &&
    html`<section class="stack-sm" aria-labelledby="hoy-aprobar">
      <${BlockTitle} id="hoy-aprobar" icon="clipboard" title="Por aprobar" count=${overview.pendingApproval.length} />
      <div class="stack-sm">
        ${overview.pendingApproval.map(
          (a) => html`<${ApprovalCard}
            key=${a.id}
            appt=${a}
            lead=${leadById.get(a.leadId)}
            config=${config}
            appointments=${appointments}
            now=${now}
            onReschedule=${() => openSheet(a.id, 'move')}
            onOpen=${() => openSheet(a.id)}
          />`,
        )}
      </div>
    </section>`}

    <section class="stack-sm" aria-labelledby="hoy-nuevos">
      <${BlockTitle}
        id="hoy-nuevos"
        icon="inbox"
        title="Pacientes nuevos sin respuesta"
        count=${overview.newUnanswered.length}
        action=${html`<a class="link-subtle" href=${appHref('leads') + '?estado=nuevo'}>Ver todos</a>`}
      />
      ${overview.newUnanswered.length === 0
        ? html`<${EmptyState} compact icon="check-circle" title="Todo contestado" text="Cuando llegue un paciente nuevo por la landing o WhatsApp aparecerá aquí, primero quienes más conviene atender." />`
        : html`<div class="list">
            ${overview.newUnanswered.slice(0, NEW_LIMIT).map(
              (lead) => html`<${LeadRow}
                key=${lead.id}
                lead=${lead}
                appt=${apptById.get(lead.appointmentId)}
                config=${config}
                now=${now}
                side=${html`<${NewLeadActions} lead=${lead} config=${config} now=${now} appointments=${appointments} />`}
              />`,
            )}
          </div>`}
    </section>

    <section class="stack-sm" aria-labelledby="hoy-citas">
      <${BlockTitle}
        id="hoy-citas"
        icon="calendar"
        title="Citas de hoy"
        count=${todayActive.length}
        action=${html`<a class="link-subtle" href=${appHref('agenda')}>Abrir agenda</a>`}
      />
      ${todayActive.length === 0
        ? html`<${EmptyState} compact icon="calendar" title="Hoy no hay citas" text="Las próximas citas aparecen abajo, por sede." />`
        : html`<${BySede} appts=${todayActive} config=${config} leadById=${leadById} onOpen=${openSheet} />`}
    </section>

    <section class="stack-sm" aria-labelledby="hoy-proximas">
      <${BlockTitle} id="hoy-proximas" icon="clock" title="Próximas citas por sede" count=${upcoming.length} />
      ${upcoming.length === 0
        ? html`<${EmptyState} compact icon="calendar" title="Sin citas próximas" />`
        : html`<${BySede} appts=${upcoming} config=${config} leadById=${leadById} onOpen=${openSheet} limit=${UPCOMING_PER_SEDE} showDate />`}
    </section>

    <${VisitDaysBlock} config=${config} appointments=${appointments} now=${now} />

    <${AppointmentSheet} id=${sheet.id} initialMode=${sheet.mode} onClose=${() => setSheet({ id: null, mode: 'main' })} />
  </div>`;
}

function summaryLine(o) {
  const parts = [];
  if (o.urgent.length) parts.push(E.pluralize(o.urgent.length, 'urgencia'));
  if (o.pendingApproval.length) parts.push(`${o.pendingApproval.length} por aprobar`);
  if (o.newUnanswered.length) parts.push(E.pluralize(o.newUnanswered.length, 'paciente nuevo', 'pacientes nuevos'));
  return parts.length ? `Pendientes: ${parts.join(', ')}.` : 'Todo al día. Buen trabajo.';
}

/** Avisos de operación: abrir la app de WhatsApp (coexistencia) y sedes activas sin dirección. */
function SetupAlerts({ config, now }) {
  const lastOpened = config.settings?.waAppLastOpenedAt;
  const days = lastOpened ? Math.floor((now - E.toDate(lastOpened)) / 86400000) : null;
  const waDue = days != null && days >= WA_APP_REMINDER_DAYS;
  const noAddress = (config.sedes || []).filter((s) => s.active && !s.toConfirm && (!s.address || /por confirmar/i.test(s.address)));
  if (!waDue && !noAddress.length) return null;
  return html`<div class="stack-sm">
    ${waDue &&
    html`<div class="callout callout--warning" role="alert">
      <${Icon} name="whatsapp" size=${18} />
      <div>
        <p class="callout__title">Abra WhatsApp Business en su celular</p>
        <p class="text-sm">
          Hace ${days} días que no se abre. Si pasan unos 14 días, Meta desconecta el número del sistema y el bot deja de responder.${' '}
          <a href=${appHref('config', 'ajustes')}>Ya la abrí</a>
        </p>
      </div>
    </div>`}
    ${noAddress.map(
      (s) => html`<div key=${s.id} class="callout callout--warning" role="alert">
        <${Icon} name="map-pin" size=${18} />
        <p class="text-sm"><strong>${s.name}: sede sin dirección.</strong> Los pacientes no sabrán a dónde llegar. <a href=${appHref('config', 'sedes', s.id)}>Capturar dirección</a></p>
      </div>`,
    )}
  </div>`;
}

/** Citas recién creadas (última hora): arriba de todo, con enlace directo a la ficha. */
function RecentBlock({ appts, leadById, config, now }) {
  return html`<section class="stack-sm" aria-labelledby="hoy-recientes">
    <${BlockTitle} id="hoy-recientes" icon="sparkles" title="Recién agendadas" count=${appts.length} />
    <div class="list">
      ${appts.map((a) => {
        const lead = leadById.get(a.leadId);
        const mins = Math.max(0, Math.round(minutesSince(a.createdAt, now)));
        return html`<a key=${a.id} class="list-item adm-recent-row" href=${lead ? appHref('leads', lead.id) : appHref('agenda')}>
          <div class="list-item__body">
            <div class="cluster cluster--sm">
              <${Badge} tone="brand" size="sm" icon="sparkles">Nueva · ${mins < 1 ? 'hace un momento' : `hace ${mins} min`}</${Badge}>
              <${ApptStatus} status=${a.status} size="sm" />
            </div>
            <p class="list-item__title truncate">${lead ? leadName(lead) : 'Cita'}</p>
            <p class="list-item__meta">
              ${E.capitalize(E.fmtDateLong(a.start))}, ${E.fmtTime(a.start)} · ${sedeName(config, a.sedeId)} · ${typeName(config, a.typeId)}
            </p>
          </div>
          <${Icon} name="chevron-right" size=${18} class="text-subtle" />
        </a>`;
      })}
    </div>
  </section>`;
}

function UrgentBlock({ leads, config, now }) {
  return html`<section class="stack-sm" aria-labelledby="hoy-urgentes">
    <${BlockTitle} id="hoy-urgentes" icon="alert" title="Urgencias" count=${leads.length} />
    ${leads.map((lead) => {
      const motive = E.answerSummary(config, lead.answers).find((a) => ['paciente_necesita', 'adulto_motivo', 'teen_motivo', 'ninos_senales'].includes(a.key));
      const text = composeMessage(config, { lead, templateId: 'ruta', now });
      return html`<${Card} key=${lead.id} tone="danger" class="stack-sm">
        <div class="row row--top">
          <div class="grow">
            <p class="fw-800">${leadName(lead)}</p>
            <p class="text-sm">${motive ? motive.label : lead.route?.ruleName} · llegó ${E.fmtRelative(lead.createdAt, now)}</p>
            ${lead.contactedAt
              ? html`<p class="text-xs text-success fw-700">Contactado ${E.fmtRelative(lead.contactedAt, now)}</p>`
              : html`<p class="text-xs text-danger fw-700">Sin contacto todavía</p>`}
          </div>
        </div>
        <div class="cluster cluster--sm">
          ${lead.contact?.whatsapp &&
          html`<${Button} size="sm" variant="whatsapp" icon="whatsapp" href=${E.waLink(lead.contact.whatsapp, text)} onClick=${() => !lead.contactedAt && markContacted(lead.id)}>WhatsApp</${Button}>`}
          ${lead.contact?.whatsapp && html`<${Button} size="sm" variant="secondary" icon="phone" href=${`tel:${E.digitsOnly(lead.contact.whatsapp)}`}>Llamar</${Button}>`}
          <${Button} size="sm" variant="ghost" iconRight="chevron-right" href=${appHref('leads', lead.id)}>Ficha</${Button}>
        </div>
      </${Card}>`;
    })}
  </section>`;
}

/**
 * Dos horarios alternativos reales CERCA del que eligió el paciente (la cita actual no ocupa cupo): de preferencia
 * otra hora ese mismo día y otro día de esa semana; nunca antes del día elegido salvo que no haya nada después.
 */
export function alternativeSlots(config, appointments, appt, now) {
  const base = { sedeId: appt.sedeId, typeId: appt.typeId, priority: Boolean(appt.priority), now, excludeAppointmentId: appt.id };
  const chosenDate = E.toISODate(E.toDate(appt.start));
  const near = E.slotsFor(config, appointments, { ...base, fromDate: E.startOfDay(appt.start), days: 7 }).filter((s) => s.start !== appt.start);
  const sameDay = near.filter((s) => s.date === chosenDate);
  // Mismo día: la hora más cercana a la elegida.
  const closest = [...sameDay].sort((a, b) => Math.abs(E.toDate(a.start) - E.toDate(appt.start)) - Math.abs(E.toDate(b.start) - E.toDate(appt.start)))[0];
  const otherDay = near.find((s) => s.date !== chosenDate);
  const picked = [closest, otherDay].filter(Boolean);
  for (const s of near) {
    if (picked.length >= 2) break;
    if (!picked.includes(s)) picked.push(s);
  }
  if (picked.length < 2) {
    for (const s of E.suggestThree(config, appointments, { ...base, count: 4 })) {
      if (picked.length >= 2) break;
      if (s.start !== appt.start && !picked.some((p) => p.start === s.start)) picked.push(s);
    }
  }
  return picked.sort((a, b) => a.start.localeCompare(b.start));
}

/** Mensaje "no puedo ese horario" con dos horarios alternativos reales cercanos al elegido. */
function alternativeMessage(config, appointments, appt, lead, now) {
  const slots = alternativeSlots(config, appointments, appt, now);
  const vars = E.templateVars(config, { lead, appointment: appt, now, appointments });
  const hello = vars.tutor ? `Hola ${vars.tutor}, ` : 'Hola, ';
  const options = slots.map((s, i) => `${i + 1}) ${E.capitalize(E.fmtDateLong(s.start))}, ${E.fmtTime(s.start)}`).join('\n');
  return slots.length
    ? `${hello}le escribe el consultorio del ${vars.doctor}. El doctor no puede en el horario que eligió. ¿Le acomoda alguno de estos en ${vars.sede}?\n${options}\nResponda con el número, o díganos qué día le queda mejor.`
    : `${hello}le escribe el consultorio del ${vars.doctor}. El doctor no puede en el horario que eligió. En cuanto haya otra fecha le avisamos.`;
}

/** Etiquetas (op 'tag') que pide la condición de una regla. */
function conditionTags(cond, out = new Set()) {
  if (!cond || typeof cond !== 'object') return out;
  if (cond.op === 'tag' && cond.value) out.add(cond.value);
  for (const c of [...(cond.all || []), ...(cond.any || [])]) conditionTags(c, out);
  return out;
}

/** Respuestas que hicieron que la regla pidiera revisión (las opciones con las etiquetas de la regla). */
function reviewTriggers(config, lead) {
  const rule = (config.routing?.rules || []).find((r) => r.id === lead?.route?.ruleId);
  const tags = conditionTags(rule?.when);
  if (!tags.size) return [];
  const out = [];
  for (const q of E.visibleQuestions(config, lead.answers || {}, 'any')) {
    const hits = E.selectedOptions(q, lead.answers[q.key]).filter((o) => (o.tags || []).some((t) => tags.has(t)));
    if (hits.length) out.push({ key: q.key, short: q.short || q.text, label: hits.map((o) => o.label).join(', ') });
  }
  return out;
}

function ApprovalCard({ appt, lead, config, appointments, now, onReschedule, onOpen }) {
  const [alt, setAlt] = useState(false);
  const waited = minutesSince(appt.createdAt, now) / 60;
  const summary = lead ? E.answerSummary(config, lead.answers) : [];
  const motives = E.motiveKeys(config);
  const motive = summary.find((a) => motives.includes(a.key));
  const flags = summary.filter((a) => ['adulto_banderas'].includes(a.key));
  const triggers = lead ? reviewTriggers(config, lead) : [];
  const onApprove = () => {
    const result = approveAppointment(appt.id);
    toast(result.ok ? 'Aprobada. Queda pendiente de confirmar por el paciente.' : result.error, { tone: result.ok ? 'success' : 'danger' });
  };
  const altText = alt ? alternativeMessage(config, appointments, appt, lead, now) : '';
  return html`<${Card} tone="warning" class="stack-sm">
    <div class="row row--top">
      <div class="grow">
        <p class="fw-800">${lead ? leadName(lead) : 'Cita'}</p>
        <p class="text-sm">${typeName(config, appt.typeId)} · ${sedeName(config, appt.sedeId)}</p>
        <p class="text-sm fw-700">${E.capitalize(E.fmtDateLong(appt.start))}, ${E.fmtTime(appt.start)}</p>
      </div>
      <${Badge} tone=${waited > 24 ? 'danger' : 'warning'} size="sm" icon="clock">${waited < 1 ? 'hace minutos' : `hace ${Math.round(waited)} h`}</${Badge}>
    </div>
    ${motive && html`<p class="text-sm"><span class="text-muted">Motivo:</span> <strong>${motive.label}</strong></p>`}
    ${flags.length > 0 && html`<ul class="adm-flags">${flags.map((f) => html`<li key=${f.key}><span class="text-muted">${f.short}:</span> ${f.label}</li>`)}</ul>`}
    <p class="text-sm adm-why">
      <${Icon} name="info" size=${16} />
      <span>
        <strong>Por qué pide su revisión:</strong>${' '}
        ${triggers.length
          ? `marcó ${triggers.map((t) => (t.label.length <= 12 ? `«${t.label}» en «${t.short}»` : `«${t.label}»`)).join(' y ')}. `
          : ''}Con eso la regla ${lead?.route?.ruleId || ''} (${lead?.route?.ruleName || 'revisión previa'}) le pide ver el caso antes de confirmar el horario, por si conviene preparar algo o recibirlo con más tiempo.
      </span>
    </p>
    <div class="cluster cluster--sm">
      <${Button} size="sm" icon="check" onClick=${onApprove}>Aprobar</${Button}>
      <${Button} size="sm" variant="secondary" icon="calendar" onClick=${() => setAlt(!alt)} aria-expanded=${alt}>No puedo ese horario</${Button}>
      <${Button} size="sm" variant="ghost" onClick=${onOpen}>Detalle</${Button}>
    </div>
    ${alt &&
    html`<div class="stack-sm">
      <div class="wa-chat adm-wa-preview">
        <div class="wa-row wa-row--in"><div class="wa-bubble wa-bubble--in"><div class="wa-bubble__text">${altText}</div></div></div>
      </div>
      <div class="cluster cluster--sm">
        ${lead?.contact?.whatsapp &&
        html`<${Button} size="sm" variant="whatsapp" icon="whatsapp" href=${E.waLink(lead.contact.whatsapp, altText)}>Enviar otra opción</${Button}>`}
        <${Button} size="sm" variant="secondary" onClick=${onReschedule}>Mover yo la cita</${Button}>
      </div>
    </div>`}
  </${Card}>`;
}

function NewLeadActions({ lead, config, now, appointments }) {
  const templateId = suggestedMessageId(config, lead, null);
  const text = composeMessage(config, { lead, templateId, now, appointments });
  const onContacted = () => {
    markContacted(lead.id);
    toast(`${leadName(lead)}: contacto registrado`, { tone: 'success' });
  };
  return html`<div class="stack-sm adm-sla">
    <${Badge} tone=${slaTone(lead, now)} size="sm" icon="clock" title="Tiempo sin respuesta">${E.fmtRelative(lead.createdAt, now).replace('hace ', '')}</${Badge}>
    <div class="cluster cluster--sm">
      ${lead.contact?.whatsapp &&
      html`<${Button} icon="whatsapp" size="sm" variant="whatsapp" href=${E.waLink(lead.contact.whatsapp, text)} onClick=${onContacted}>Escribir</${Button}>`}
      <${Button} icon="check" size="sm" variant="secondary" onClick=${onContacted}>Ya lo contacté</${Button}>
    </div>
  </div>`;
}

function BySede({ appts, config, leadById, onOpen, limit, showDate = false }) {
  const groups = E.groupBy(appts, (a) => a.sedeId);
  return html`<div class="adm-sede-groups">
    ${Object.entries(groups).map(([sedeId, list]) => {
      const shown = limit ? list.slice(0, limit) : list;
      return html`<div key=${sedeId} class="stack-sm">
        <p class="adm-group-label"><span>${sedeName(config, sedeId)}</span><span class="text-subtle">${E.pluralize(list.length, 'cita')}</span></p>
        <div class="list">
          ${shown.map((a) => html`<${AppointmentRow} key=${a.id} appt=${a} lead=${leadById.get(a.leadId)} config=${config} onOpen=${onOpen} showDate=${showDate} />`)}
        </div>
        ${limit && list.length > limit && html`<a class="link-subtle" href=${`${appHref('agenda')}?sede=${encodeURIComponent(sedeId)}&vista=semana`}>Ver ${list.length - limit} más en la agenda</a>`}
      </div>`;
    })}
  </div>`;
}

function VisitDaysBlock({ config, appointments, now }) {
  const visits = config.sedes
    .filter((s) => s.active && s.kind === 'aliada')
    .map((sede) => ({ sede, next: E.upcomingVisits(config, sede.id, now, appointments, { limit: 1 })[0] || null }));
  if (!visits.length) return null;
  return html`<section class="stack-sm" aria-labelledby="hoy-visitas">
    <${BlockTitle}
      id="hoy-visitas"
      icon="map-pin"
      title="Días de visita en clínicas aliadas"
      action=${html`<a class="link-subtle" href=${appHref('config', 'sedes')}>Editar fechas</a>`}
    />
    <div class="grid grid--auto">
      ${visits.map(({ sede, next }) => html`<${Card} key=${sede.id} flat class="stack-sm">
        <div class="row">
          <p class="fw-800 grow">${sede.name}</p>
          ${sede.toConfirm && html`<${Badge} size="sm" tone="warning">Por confirmar</${Badge}>`}
        </div>
        ${next
          ? html`<p class="text-sm">${E.capitalize(E.fmtDateLong(next.date))} · ${next.start}–${next.end}</p>
              ${next.capacity != null
                ? html`<p class="text-sm"><strong>${next.booked} de ${next.capacity}</strong> lugares ocupados · quedan ${next.remaining}${next.reserve ? ` (${next.reserve} reservados para prioridad)` : ''}</p>`
                : html`<p class="text-sm">${E.pluralize(next.booked, 'cita')}</p>`}`
          : html`<p class="text-sm text-muted">Sin fecha publicada. Los interesados quedan en lista de espera.</p>`}
      </${Card}>`)}
    </div>
  </section>`;
}
