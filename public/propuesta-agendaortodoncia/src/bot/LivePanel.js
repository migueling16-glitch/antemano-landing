// Panel en vivo junto al teléfono: lo que el paciente no ve. Respuestas capturadas, score con desglose,
// regla de ruta con su traza, perfil X/8, lo que ya quedó en el store (con enlace a la app del doctor) y el
// seguimiento que recibiría si deja de responder.
import { html, useMemo } from '../vendor.js';
import { href } from '../router.js';
import {
  Card, CardHeader, Badge, BrandArch, ScoreRing, RouteBadge, SegmentBadge, ChannelBadge, LeadStatusBadge,
  Icon, cx, fmtDateLong, fmtDateTime, fmtTime, fmtDuration, capitalize, toISODate,
} from '../ui/index.js';
import {
  answerSummary, profileChecks, credentialsLine, isOpenNow, businessHoursText, businessHoursLabel, getSede, getType, byId,
  refreshReminders, reminderStatusLabel, reminderStatusTone, followUpPlan, TRIGGERS,
} from '../engine/index.js';
import { ApptStatus, TierChip, PriorityFlag, ProfileRule } from '../admin/chips.js';
import { COPY } from './copy.js';
import { previewLead } from './conversation.js';
import { followUpWhen, followUpLimits } from './followup.js';

function traceClass(line) {
  if (line.startsWith('✓')) return 'trace__ok';
  if (line.startsWith('+')) return 'trace__mod';
  return 'trace__no';
}

/** Estado legible de un recordatorio o mensaje de seguimiento ("Programado", "Omitido: ya confirmó"...). */
const StatusBadge = ({ status }) =>
  html`<${Badge} tone=${reminderStatusTone(status)} size="sm" class="bot-status">${reminderStatusLabel(status)}</${Badge}>`;

function ScoreCard({ lead }) {
  const { score, route } = lead;
  // Los modificadores (M1–M4) van una sola vez, en su propia lista: la traza solo lleva las reglas.
  const ruleTrace = (route?.trace || []).filter((line) => !line.startsWith('+'));
  return html`<${Card}>
    <${CardHeader} icon="target" title="Prioridad y ruta" subtitle="Puntaje de prioridad (score) y regla que se aplica. Oculto al paciente; se recalcula con cada respuesta." />
    <div class="bot-score">
      <${ScoreRing} score=${score} size=${60} />
      <div class="stack-sm">
        <div class="cluster cluster--sm">
          <${TierChip} tier=${score.tier} />
          <${RouteBadge} action=${route?.action?.type} />
          <${SegmentBadge} segment=${lead.segment} size="sm" />
        </div>
        <p class="text-sm"><strong>${route?.ruleId}</strong> · ${route?.ruleName}</p>
      </div>
    </div>
    <ul class="bot-dims">
      ${score.breakdown.map(
        (b) => html`<li key=${b.dim} class="bot-dim">
          <div class="bot-dim__head"><span>${b.label}</span><span class="tabular">${b.points}/${b.max}</span></div>
          <div class="bot-dim__bar" aria-hidden="true"><span style=${`width:${b.max ? Math.round((b.points / b.max) * 100) : 0}%`}></span></div>
          <p class="bot-dim__reason">${b.reason}</p>
        </li>`,
      )}
    </ul>
    <p class="eyebrow bot-panel__label">Traza de la regla (gana la primera que coincide)</p>
    <ol class="trace">
      ${ruleTrace.map((line, i) => html`<li key=${i} class=${traceClass(line)}>${line}</li>`)}
    </ol>
    ${route?.modifiers?.length > 0 &&
    html`<div class="bot-panel__mods">
      <p class="eyebrow bot-panel__label">Ajustes después de la regla</p>
      <ul class="bot-mods">
        ${route.modifiers.map(
          (m) => html`<li key=${m.id} class="bot-mod"><${Badge} tone="accent" size="sm">${m.id}</${Badge}><span>${m.label}</span></li>`,
        )}
      </ul>
    </div>`}
  </${Card}>`;
}

function ProfileCard({ checks }) {
  return html`<${Card}>
    <${CardHeader}
      icon=${checks.complete ? 'check-circle' : 'clipboard'}
      title=${`Perfil ${checks.done}/${checks.total}`}
      subtitle="Cita bien perfilada: cumple las 8 condiciones."
    />
    <p class="bot-profile-head"><span class="prof-figure" aria-hidden="true">${checks.done}/${checks.total}</span><${ProfileRule} checks=${checks} /></p>
    <ul class="checklist">
      ${checks.items.map(
        (item) => html`<li key=${item.id} class=${cx('checklist__item', item.ok && 'is-ok')}>
          <span class="checklist__mark" aria-hidden="true"><${Icon} name=${item.ok ? 'check' : 'minus'} size=${14} strokeWidth=${3} /></span>
          <div class="grow">
            <p class="fw-700">${item.label}<span class="sr-only">${item.ok ? ': cumplido' : ': pendiente'}</span></p>
            <p class="text-xs text-muted">${item.hint}</p>
          </div>
        </li>`,
      )}
    </ul>
  </${Card}>`;
}

function AnswersCard({ config, conv }) {
  const rows = answerSummary(config, conv.answers);
  return html`<${Card}>
    <${CardHeader} icon="list" title="Respuestas capturadas" subtitle="Las mismas preguntas que la landing, con botones y listas." />
    ${rows.length
      ? html`<dl class="kv">${rows.map((r) => html`<dt key=${`k-${r.key}`}>${r.short}</dt><dd key=${`v-${r.key}`}>${r.label}</dd>`)}</dl>`
      : html`<p class="text-sm text-muted">Aún no hay respuestas. Toque «Agendar valoración» en el chat.</p>`}
  </${Card}>`;
}

function StoreCard({ config, conv, lead, appointment, now }) {
  if (!lead) {
    return html`<${Card}>
      <${CardHeader} icon="inbox" title="En la app del doctor" />
      <p class="text-sm text-muted">
        Todavía no hay registro. El paciente se registra al confirmar la cita, al pedir hablar con una persona o en una
        salida honesta (urgencia, referir, observación, lista de espera).
      </p>
    </${Card}>`;
  }
  const sede = appointment ? getSede(config, appointment.sedeId) : null;
  const type = appointment ? getType(config, appointment.typeId) : null;
  // Sin cita (lead de una salida honesta o de "persona") y sin simulación no hay nada simulado.
  const simSent = new Set(appointment && conv.sim?.appointmentId === appointment.id ? conv.sim.sent || [] : []);
  // Cadena completa con su estado (también los omitidos: ya confirmó, la cita se movió) + lo enviado en la simulación.
  const reminders = appointment
    ? refreshReminders(config, appointment, now, { includeSkipped: true }).map((r) =>
        simSent.has(r.trigger) && !['enviado', 'respondido'].includes(r.status) ? { ...r, status: 'enviado' } : r,
      )
    : [];
  return html`<${Card}>
    <${CardHeader} icon="inbox" title="En la app del doctor" subtitle="Registro real en los datos de la demo (store): la app lo ve igual." />
    <div class="stack-sm">
      <div class="bot-record">
        <div class="grow">
          <p class="fw-700">${lead.contact?.name || 'Sin nombre'}${lead.patient?.name && lead.patient.name !== lead.contact?.name ? ` · paciente: ${lead.patient.name}` : ''}</p>
          <div class="cluster cluster--sm"><${LeadStatusBadge} status=${lead.status} size="sm" /><${ChannelBadge} channel=${lead.channel} size="sm" /></div>
        </div>
        <a class="link" href=${href(`/app/leads/${lead.id}`)}>Ver ficha</a>
      </div>
      ${appointment &&
      html`<div class="bot-record">
        <div class="grow">
          <p class="fw-700">${capitalize(fmtDateLong(appointment.start))}, ${fmtTime(appointment.start)}</p>
          <p class="text-sm text-muted">${type?.name || 'Cita'} · ${sede?.name || ''}</p>
          <div class="cluster cluster--sm"><${ApptStatus} status=${appointment.status} size="sm" />${appointment.priority && html`<${PriorityFlag} size="sm" />`}</div>
        </div>
        <a class="link" href=${href('/app/agenda', { sede: appointment.sedeId, fecha: toISODate(appointment.start) })}>Ver agenda</a>
      </div>`}
      ${reminders.length > 0 &&
      html`<div>
        <p class="eyebrow bot-panel__label">Cadena de recordatorios</p>
        <ul class="bot-reminders">
          ${reminders.map(
            (r) => html`<li key=${r.templateId} class=${cx('bot-reminder', simSent.has(r.trigger) && 'is-sim')}>
              <${Icon} name=${simSent.has(r.trigger) ? 'check-double' : 'bell'} size=${14} />
              <span class="grow">${TRIGGERS[r.trigger]?.label || r.trigger}<span class="text-xs text-muted"> · ${fmtDateTime(r.at)}</span></span>
              <${StatusBadge} status=${r.status} />
            </li>`,
          )}
        </ul>
      </div>`}
    </div>
  </${Card}>`;
}

/**
 * Seguimiento por abandono (1 h, día 2, día 7): el plan del motor para este lead, o el de la simulación en curso.
 * Respeta el aviso de privacidad, el permiso de marketing, BAJA, la cita activa y el tope de 3 mensajes en 14 días.
 */
function FollowUpCard({ config, conv, lead, appointments }) {
  const fu = conv.followUp;
  const privacy = fu ? fu.privacy : Boolean(lead?.consents?.privacy);
  const steps = fu ? fu.steps : privacy ? followUpPlan(lead, config, { appointments, includeSkipped: true }) : [];
  const statusOf = (step) => fu?.results?.[step.trigger] || step.status || 'programado';
  const { maxContacts, windowDays } = followUpLimits(config);
  return html`<${Card}>
    <${CardHeader}
      icon="clock"
      title="Seguimiento si deja de responder"
      subtitle=${`1 h, día 2 y día 7 · máximo ${maxContacts === 1 ? '1 mensaje' : `${maxContacts} mensajes`} en ${windowDays} días. Se detiene si responde o agenda.`}
    />
    ${!privacy
      ? html`<p class="text-sm text-muted">
          Sin aviso de privacidad aceptado no se le escribe primero: el bot solo contesta si vuelve a escribir.
        </p>`
      : steps.length === 0
        ? html`<p class="text-sm text-muted">No hay plantillas de seguimiento activas en Mensajes.</p>`
        : html`<ul class="bot-steps">
            ${steps.map((step) => {
              const template = byId(config.messaging?.templates, step.templateId);
              return html`<li key=${step.trigger} class="bot-step">
                <div class="grow">
                  <p class="fw-700">${followUpWhen(step.trigger)}</p>
                  <p class="text-xs text-muted">«${template?.name || step.templateId}»${step.category === 'marketing' ? ' · marketing' : ''}</p>
                </div>
                <${StatusBadge} status=${statusOf(step)} />
              </li>`;
            })}
          </ul>`}
    <p class="text-xs text-muted bot-panel__foot">
      Las plantillas de marketing solo se envían con su permiso para avisos; «BAJA» las detiene. Pruébelo con «Simular abandono».
    </p>
  </${Card}>`;
}

function EntryCard({ config, conv, now }) {
  const open = isOpenNow(config, now);
  return html`<${Card}>
    <${CardHeader} icon="whatsapp" title="Entrada" />
    <dl class="kv">
      <dt>Canal</dt><dd><${ChannelBadge} channel=${conv.channel} size="sm" /></dd>
      <dt>Fuente</dt><dd>${conv.source || '—'}</dd>
      ${conv.note && html`<dt>Seguimiento</dt><dd>${conv.note}</dd>`}
      <dt>WhatsApp</dt><dd class="tabular">${conv.phone} <span class="text-xs text-muted">(simulado)</span></dd>
      <dt>Primera respuesta</dt><dd>${conv.firstResponseSec != null ? `${fmtDuration(conv.firstResponseSec)} (automática)` : '—'}</dd>
      <dt>${businessHoursLabel(config)}</dt>
      <dd>
        <${Badge} tone=${open ? 'success' : 'neutral'} size="sm" dot>${open ? 'En horario' : 'Fuera de horario'}</${Badge}>
        <span class="text-xs text-muted"> ${businessHoursText(config) || 'Sin capturar'}</span>
        <span class="bot-hours-note text-xs text-muted">Cuándo responde una persona. No es el horario de consulta: ese lo marca cada sede.</span>
        <span class="bot-hours-note text-xs text-muted">
          En la demo, «en horario» o «fuera de horario» depende de la hora de este dispositivo. Si presenta de noche, el bot
          muestra el aviso de fuera de horario.
        </span>
      </dd>
    </dl>
  </${Card}>`;
}

function IntentCard({ conv }) {
  return html`<${Card}>
    <${CardHeader} icon="message" title="Último texto libre" subtitle="Clasificador simple por palabras clave; responde solo con textos aprobados." />
    ${conv.intent
      ? html`<p class="text-sm">«${conv.intent.text}» <${Icon} name="arrow-right" size=${14} /> <strong>${conv.intent.label}</strong></p>`
      : html`<p class="text-sm text-muted">Escriba en el chat, por ejemplo: precio, ubicación, persona o sí.</p>`}
  </${Card}>`;
}

function BusinessProfileCard({ config }) {
  const home = (config.sedes || []).find((s) => s.kind === 'propia' && s.active);
  return html`<${Card}>
    <${CardHeader} icon="building" title="Perfil de WhatsApp Business" subtitle="Lo que ve el paciente al tocar el nombre del chat." />
    <div class="bot-profile__photo">
      <${BrandArch} size=${192} label="Logotipo del consultorio, monograma JI" />
      <p class="text-xs text-muted">Foto de perfil: el logotipo del consultorio (archivo de 192 px). Nunca la foto del doctor.</p>
    </div>
    <dl class="kv">
      <dt>Nombre</dt><dd>${config.brand?.name}</dd>
      <dt>Descripción</dt><dd>${COPY.assistantLine}</dd>
      <dt>Categoría</dt><dd>${config.doctor?.specialtyLine || 'Consultorio dental'}</dd>
      <dt>Credenciales</dt><dd>${credentialsLine(config)}</dd>
      ${home && html`<dt>Dirección</dt><dd>${[home.address, home.city].filter(Boolean).join(', ')}</dd>`}
      <dt>Plantillas</dt>
      <dd>${config.messaging?.templatesApproved
        ? html`<${Badge} tone="success" size="sm">Aprobadas por Meta</${Badge}>`
        : html`<${Badge} tone="warning" size="sm">Pendientes de aprobación</${Badge}>`}</dd>
    </dl>
  </${Card}>`;
}

/**
 * @param {{ conv, state: { config, leads, appointments }, now: Date }} props
 */
export function LivePanel({ conv, state, now }) {
  const { config, leads, appointments } = state;
  const storeLead = conv.leadId ? byId(leads, conv.leadId) : null;
  const appointment = conv.appointmentId ? byId(appointments, conv.appointmentId) : null;
  // Antes de existir en el store, el panel muestra el lead "borrador" que se crearía con las respuestas actuales.
  const draft = useMemo(() => (storeLead ? null : previewLead(conv, state, now)), [conv, state, storeLead]);
  const lead = storeLead || draft;
  const checks = profileChecks(lead, appointment, config);

  return html`<div class="stack">
    <div class="bot-panel__intro">
      <p class="eyebrow">Panel en vivo</p>
      <p class="text-sm text-muted">
        ${storeLead
          ? 'El paciente ya quedó registrado en los datos de la demo (store): cada respuesta nueva también se ve en la app del doctor.'
          : 'Vista previa: así quedaría el registro del paciente con lo que va respondiendo (aún no se guarda).'}
      </p>
    </div>
    <${ScoreCard} lead=${lead} />
    <${ProfileCard} checks=${checks} />
    <${AnswersCard} config=${config} conv=${conv} />
    <${StoreCard} config=${config} conv=${conv} lead=${storeLead} appointment=${appointment} now=${now} />
    <${FollowUpCard} config=${config} conv=${conv} lead=${lead} appointments=${appointments} />
    <${IntentCard} conv=${conv} />
    <${EntryCard} config=${config} conv=${conv} now=${now} />
    <${BusinessProfileCard} config=${config} />
  </div>`;
}
