// Ficha del lead: respuestas legibles, score con desglose, ruta con traza, perfil X/8, cita,
// cambio de estado (motivo de pérdida obligatorio), WhatsApp con mensaje sugerido, notas y línea de tiempo.
import { html, useEffect, useState } from '../vendor.js';
import {
  useStore, selectLead, selectAppointment, setLeadStatus, updateLead, addLeadNote, markContacted, confirmAppointment,
} from '../store.js';
import * as E from '../engine/index.js';
import {
  Badge, Button, Card, CardHeader, EmptyState, ScoreRing, SegmentBadge, ChannelBadge,
  SelectField, TextField, TextareaField, toast,
} from '../ui/index.js';
import { appHref, leadName, leadContactLine, sedeName, typeName, ageText, useDraft, isActiveAppointment } from './lib.js';
import { ApptStatus, TierChip, PriorityFlag } from './chips.js';
import {
  PageHeader, KeyValues, ScoreBreakdown, RouteSummary, ProfileChecklist, ProfilePill, WhatsAppComposer, DemoDataNote, FoldCard, unifiedStatus,
} from './parts.js';
import { AppointmentSheet, BookSheet } from './AppointmentSheet.js';

const MINOR = new Set(['nino', 'menor6', 'adolescente']);
const CONSENT_METHODS = { boton_whatsapp: 'Botón en WhatsApp', casilla_web: 'Casilla en la página', registro_consultorio: 'Registro en el consultorio' };
const NEXT_STEP = { asistio: 'plan_presentado', plan_presentado: 'inicio', confirmado: 'asistio' };

export default function LeadDetail({ leadId }) {
  const lead = useStore((s) => selectLead(s, leadId));
  const appt = useStore((s) => (lead?.appointmentId ? selectAppointment(s, lead.appointmentId) : null));
  const config = useStore((s) => s.config);
  const [apptSheet, setApptSheet] = useState(null);
  const [booking, setBooking] = useState(false);

  if (!lead) {
    return html`<${EmptyState}
      icon="search"
      title="No encontramos este paciente"
      text="Pudo haberse reiniciado la demo. Vuelva a la bandeja."
      action=${html`<${Button} href=${appHref('leads')} icon="arrow-left">Ir a Pacientes</${Button}>`}
    />`;
  }
  const now = new Date();
  const checks = E.profileChecks(lead, appt, config);
  const order = (n) => `order:${n}`;

  return html`<div class="stack-lg">
    <${PageHeader} back=${appHref('leads')} backLabel="Pacientes" title=${leadName(lead)} subtitle=${[leadContactLine(lead), ageText(lead), E.SEGMENTS[lead.segment]?.label].filter(Boolean).join(' · ')} />

    <${DemoDataNote} text="Los pacientes de ejemplo y los tiempos de respuesta son simulados; en esta demostración no se envía ningún mensaje." />

    <${LeadHero} lead=${lead} appt=${appt} config=${config} now=${now} checks=${checks} />

    <div class="adm-detail">
      <div class="adm-detail__col">
        <${Card} style=${order(1)}>
          <${CardHeader} icon="calendar" title="Cita" />
          <${AppointmentBlock} lead=${lead} appt=${appt} config=${config} now=${now} onManage=${() => setApptSheet(appt.id)} onBook=${() => setBooking(true)} />
        </${Card}>
        <${FoldCard}
          style=${order(4)}
          icon="clipboard"
          title="Cita bien perfilada"
          summary=${`${checks.done} de ${checks.total} condiciones${checks.complete ? ' · completo' : ''}`}
        >
          <${ProfileBlock} lead=${lead} appt=${appt} checks=${checks} onBook=${() => setBooking(true)} />
        </${FoldCard}>
        <${FoldCard}
          style=${order(5)}
          icon="route"
          title="Ruta"
          summary=${routeLine(lead.route)}
          action=${html`<${Button} size="sm" variant="ghost" icon="refresh" onClick=${() => rescore(lead)}>Recalcular</${Button}>`}
        >
          <${RouteSummary} route=${lead.route} config=${config} traceOpen=${false} />
        </${FoldCard}>
        <${FoldCard}
          style=${order(6)}
          icon="target"
          title="Prioridad"
          summary=${lead.score ? `${lead.score.total} de 100 · ${E.TIERS[lead.score.tier]?.label || ''}` : 'Sin calcular'}
        >
          <${ScoreBreakdown} score=${lead.score} />
        </${FoldCard}>
        <${Card} style=${order(7)}>
          <${CardHeader} icon="list" title="Respuestas" subtitle=${config.legal.disclaimer} />
          <${AnswersBlock} lead=${lead} config=${config} />
        </${Card}>
      </div>

      <div class="adm-detail__col">
        <${Card} style=${order(3)}>
          <${CardHeader} icon="filter" title="Estado del paciente" subtitle="Para el recorrido de pacientes: agendado, asistió, plan, inicio o perdido" />
          <${StatusEditor} lead=${lead} />
        </${Card}>
        <${Card} style=${order(2)}>
          <${CardHeader} icon="whatsapp" title="WhatsApp" subtitle="Mensaje sugerido para este paciente" />
          <${WhatsAppComposer} key=${`${lead.id}-${appt?.status || 'sin-cita'}-${lead.status}`} lead=${lead} appointment=${appt} />
        </${Card}>
        ${['asistio', 'plan_presentado'].includes(lead.status) &&
        html`<${Card} style=${order(3)}>
          <${CardHeader} icon="file-text" title="Resumen del plan" subtitle="Para que la familia lo revise con calma en casa" />
          <${PlanSummary} lead=${lead} config=${config} now=${now} />
        </${Card}>`}
        <${Card} style=${order(8)}>
          <${CardHeader} icon="edit" title="Notas" subtitle="Solo para el consultorio" />
          <${NotesBlock} lead=${lead} />
        </${Card}>
        <${Card} style=${order(9)}>
          <${CardHeader} icon="clock" title="Línea de tiempo" />
          <${TimelineBlock} lead=${lead} now=${now} />
        </${Card}>
        <${Card} style=${order(10)}>
          <${CardHeader} icon="shield-check" title="Contacto y consentimientos" />
          <${ContactBlock} lead=${lead} config=${config} />
        </${Card}>
      </div>
    </div>

    <${AppointmentSheet} id=${apptSheet} onClose=${() => setApptSheet(null)} />
    <${BookSheet} leadId=${booking ? lead.id : null} onClose=${() => setBooking(false)} />
  </div>`;
}

/** «R6 · Agendar valoración» (regla ganadora y acción, sin la traza). */
function routeLine(route) {
  if (!route) return 'Sin ruta calculada';
  const action = E.ROUTE_ACTIONS[route.action?.type]?.label || route.action?.type || '';
  return [route.ruleId, action].filter(Boolean).join(' · ');
}

function rescore(lead) {
  updateLead(lead.id, {}, { rescore: true, note: 'Prioridad y ruta recalculadas con la configuración actual' });
  toast('Prioridad y ruta recalculadas', { tone: 'success' });
}

const PLAN_FOLLOW_UP_DAYS = 7;

/** Fecha en que se presentó o envió el plan (línea de tiempo), para el seguimiento a 7 días. */
function planPresentedAt(lead) {
  const label = E.LEAD_STATUSES.plan_presentado?.label;
  const marks = [label && `Estado: ${label}`, 'Plan escrito enviado', 'Se envió el resumen del plan'].filter(Boolean);
  const entry = [...(lead.timeline || [])].reverse().find((t) => marks.some((m) => String(t.text).startsWith(m)));
  return entry?.at || null;
}

/**
 * "Enviar resumen del plan": total, mensualidad y siguiente paso en un mensaje por WhatsApp (sin diagnóstico),
 * y el seguimiento sugerido a 7 días si todavía no decide.
 */
function PlanSummary({ lead, config, now }) {
  const [total, setTotal] = useState('');
  const [monthly, setMonthly] = useState('');
  const [next, setNext] = useState('Agendar la colocación');
  const vars = E.templateVars(config, { lead, now });
  const lines = [
    total && `• Inversión total: ${E.fmtMoney(total)}`,
    monthly && `• Mensualidad: ${E.fmtMoney(monthly)}`,
    next.trim() && `• Siguiente paso: ${next.trim()}`,
  ].filter(Boolean);
  const hello = vars.tutor ? `Hola ${vars.tutor}, ` : 'Hola, ';
  const text = `${hello}le compartimos el resumen del plan que le presentó el ${vars.doctor}${lead.patient?.name ? ` para ${lead.patient.name}` : ''}:\n${lines.join('\n')}\nSi tiene dudas, aquí estamos para resolverlas.`;
  const phone = lead.contact?.whatsapp;
  const presented = planPresentedAt(lead);
  const followUp = presented ? E.addDays(E.toDate(presented), PLAN_FOLLOW_UP_DAYS) : null;
  const onSend = () => addLeadNote(lead.id, 'Se envió el resumen del plan por WhatsApp');
  return html`<div class="stack">
    <div class="adm-fields adm-fields--2">
      <${TextField} label="Inversión total" type="number" inputmode="numeric" min="0" value=${total} onChange=${setTotal} placeholder="Ej.: 28000" />
      <${TextField} label="Mensualidad" type="number" inputmode="numeric" min="0" value=${monthly} onChange=${setMonthly} placeholder="Ej.: 1200" />
    </div>
    <${TextField} label="Siguiente paso" value=${next} onChange=${setNext} />
    <div class="wa-chat adm-wa-preview">
      <div class="wa-row wa-row--in"><div class="wa-bubble wa-bubble--in"><div class="wa-bubble__text">${text}</div></div></div>
    </div>
    <div class="cluster cluster--sm">
      ${phone && html`<${Button} size="sm" variant="whatsapp" icon="whatsapp" href=${E.waLink(phone, text)} onClick=${onSend} disabled=${!lines.length}>Enviar resumen del plan</${Button}>`}
    </div>
    ${lead.status === 'plan_presentado' &&
    html`<p class="text-sm">
      Seguimiento sugerido${followUp ? html`: <strong>${E.fmtDateLong(followUp)}</strong>` : ` a ${PLAN_FOLLOW_UP_DAYS} días`}, con la plantilla «Seguimiento del plan»
      (ya está elegida en WhatsApp).
    </p>`}
  </div>`;
}

function LeadHero({ lead, appt, config, now, checks }) {
  const phone = lead.contact?.whatsapp;
  const status = unifiedStatus(lead, appt);
  return html`<${Card} class="adm-hero">
    <div class="row row--top">
      <${ScoreRing} score=${lead.score} size=${64} />
      <div class="grow stack-sm">
        <div class="cluster cluster--sm">
          <${Badge} tone=${status.tone} dot>${status.label}</${Badge}>
          <${TierChip} tier=${lead.score?.tier} />
          <${SegmentBadge} segment=${lead.segment} />
          <${ChannelBadge} channel=${lead.channel} />
          ${lead.flags?.waitlist && html`<${Badge} tone="info" icon="clock">Lista de espera</${Badge}>`}
        </div>
        <p class="text-sm text-muted">
          ${lead.sedeId ? sedeName(config, lead.sedeId) : 'Sin sede'} · llegó ${E.fmtRelative(lead.createdAt, now)} · ${lead.source || 'sin fuente'}
        </p>
      </div>
    </div>
    <div class="cluster cluster--sm">
      ${phone && html`<${Button} size="sm" variant="secondary" icon="phone" href=${`tel:${E.digitsOnly(phone)}`}>Llamar</${Button}>`}
      ${!lead.contactedAt &&
      html`<${Button} size="sm" variant="secondary" icon="check" onClick=${() => { markContacted(lead.id); toast('Contacto registrado', { tone: 'success' }); }}>Marcar contactado</${Button}>`}
      ${lead.contactedAt && html`<${Badge} tone="success" icon="check">Contactado ${E.fmtRelative(lead.contactedAt, now)}</${Badge}>`}
      <${ProfilePill} checks=${checks} />
    </div>
  </${Card}>`;
}

function AppointmentBlock({ lead, appt, config, now, onManage, onBook }) {
  const action = lead.route?.action || {};
  if (appt) {
    const live = isActiveAppointment(appt);
    return html`<div class="stack">
      <div class="row row--top">
        <div class="grow">
          <p class="fw-800">${E.capitalize(E.fmtDateLong(appt.start))}, ${E.fmtTime(appt.start)}</p>
          <p class="text-sm text-muted">${typeName(config, appt.typeId)} · ${sedeName(config, appt.sedeId)} · ${E.fmtDayDistance(appt.start, now)}</p>
        </div>
        ${!live && html`<${ApptStatus} status=${appt.status} />`}
      </div>
      <div class="cluster cluster--sm">
        <${Button} size="sm" icon="settings" onClick=${onManage}>Gestionar cita</${Button}>
        ${!live && html`<${Button} size="sm" variant="secondary" icon="plus" onClick=${onBook}>Agendar nueva cita</${Button}>`}
      </div>
    </div>`;
  }
  const notice = {
    urgent: ['danger', 'Urgencia: no se agenda una valoración normal. Contacte hoy y, si aplica, derive con un dentista aliado.'],
    refer: ['info', 'Referido a odontología general. Se dejó invitación a una valoración futura.'],
    orient: ['info', 'Orientación por WhatsApp o llamada breve; puede agendar en Analco si le queda bien.'],
    observe: ['info', 'Revisión informativa: puede agendar o quedar en observación con recordatorio.'],
  }[action.type];
  return html`<div class="stack-sm">
    ${notice && html`<div class=${`callout callout--${notice[0]}`}><p>${notice[1]}</p></div>`}
    <p class="text-sm text-muted">Sin cita. ${lead.ctx?.priceOnly ? 'Solo preguntó precio.' : lead.ctx?.completed ? 'Respondió todo, pero no eligió horario.' : ''}</p>
    <div>
      <${Button} size="sm" variant=${['urgent', 'refer'].includes(action.type) ? 'secondary' : 'primary'} icon="calendar" onClick=${onBook}>
        ${['urgent', 'refer', 'orient'].includes(action.type) ? 'Agendar de todos modos' : 'Agendar cita'}
      </${Button}>
    </div>
  </div>`;
}

function ProfileBlock({ lead, appt, checks, onBook }) {
  const setFlag = (flag, note) => {
    updateLead(lead.id, (l) => ({ flags: { ...l.flags, [flag]: true } }), { note });
    toast('Perfil actualizado', { tone: 'success' });
  };
  const extra = (item) => {
    if (item.id === 'decisor' && !item.ok) {
      return html`<${Button} size="sm" variant="link" onClick=${() => setFlag('decisorConfirmed', 'Quien decide confirmó por WhatsApp')}>Marcar: quien decide confirmó</${Button}>`;
    }
    if (item.id === 'expectativas') {
      return html`<${Button} size="sm" variant="link" onClick=${() => setFlag('expectationsSent', 'Se enviaron costo, qué incluye y rango con mensualidad')}>Marcar: se le enviaron</${Button}>`;
    }
    if (item.id === 'compromiso' && appt?.status === 'pendiente') {
      return html`<${Button} size="sm" variant="link" onClick=${() => confirmAppointment(appt.id, { via: 'consultorio' })}>Marcar cita confirmada</${Button}>`;
    }
    if ((item.id === 'tipo' || item.id === 'sede') && !isActiveAppointment(appt)) {
      return html`<${Button} size="sm" variant="link" onClick=${onBook}>Agendar cita</${Button}>`;
    }
    return null;
  };
  const m2 = lead.route?.modifiers?.find((m) => m.id === 'M2');
  return html`<div class="stack">
    <p class="adm-prof-head"><span class="prof-figure" aria-hidden="true">${checks.done}/${checks.total}</span><${ProfilePill} checks=${checks} /></p>
    ${m2 && html`<div class="callout callout--warning"><p><strong>Pendiente de decisor.</strong> ${m2.message}</p></div>`}
    <${ProfileChecklist} checks=${checks} extra=${extra} />
  </div>`;
}

function AnswersBlock({ lead, config }) {
  const rows = E.answerSummary(config, lead.answers).filter((a) => a.key !== E.RESERVED_KEYS.contact);
  return html`<div class="stack">
    ${lead.consents?.health === false &&
    html`<div class="callout"><p>No autorizó el uso de datos de salud: no se hicieron preguntas sensibles. Puede agendar igual.</p></div>`}
    ${rows.length ? html`<${KeyValues} items=${rows.map((r) => [r.short, r.label])} />` : html`<p class="text-muted text-sm">Sin respuestas.</p>`}
  </div>`;
}

function StatusEditor({ lead }) {
  const [status, setStatus] = useState(lead.status);
  const [reason, setReason] = useState(lead.lossReason || '');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    setStatus(lead.status);
    setReason(lead.lossReason || '');
  }, [lead.status, lead.lossReason]);

  const apply = (next, lossReason = null) => {
    const result = setLeadStatus(lead.id, next, { lossReason, note: note.trim() });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError('');
    setNote('');
    toast(`Estado: ${E.LEAD_STATUSES[next].label}`, { tone: 'success' });
  };
  const onSave = () => {
    if (status === 'perdido' && !reason) {
      setError('Elija el motivo de pérdida. Es obligatorio: así se aprende por qué no se cierra.');
      return;
    }
    apply(status, status === 'perdido' ? reason : null);
  };
  const changed = status !== lead.status || (status === 'perdido' && reason !== (lead.lossReason || ''));
  const next = NEXT_STEP[lead.status];

  return html`<div class="stack">
    ${lead.status === 'perdido' && lead.lossReason &&
    html`<p class="text-sm"><span class="text-muted">Motivo de pérdida:</span> <strong>${E.LOSS_REASONS[lead.lossReason]?.label}</strong></p>`}
    ${next && html`<${Button} size="sm" variant="accent" iconRight="arrow-right" onClick=${() => apply(next)}>Siguiente paso: ${E.LEAD_STATUSES[next].label}</${Button}>`}
    ${lead.status === 'observacion' &&
    html`<p class="text-sm">Recontactar alrededor del <strong>${E.fmtDateLong(E.observationRecontact(lead))}</strong> (90 a 180 días).</p>`}
    <${SelectField}
      label="Cambiar estado"
      value=${status}
      onChange=${(v) => { setStatus(v); setError(''); }}
      options=${E.LEAD_STATUS_LIST.map((s) => ({ value: s.id, label: s.label }))}
    />
    ${status === 'perdido' &&
    html`<${SelectField}
      label="Motivo de pérdida"
      required
      value=${reason}
      placeholder="Elija un motivo"
      onChange=${(v) => { setReason(v); setError(''); }}
      options=${E.LOSS_REASON_LIST.map((r) => ({ value: r.id, label: r.label }))}
      error=${error && status === 'perdido' && !reason ? error : ''}
    />`}
    <${TextField} label="Nota del cambio" optional value=${note} onChange=${setNote} placeholder="Ej.: prefiere esperar a las vacaciones" />
    ${error && !(status === 'perdido' && !reason) && html`<p class="field__error" role="alert">${error}</p>`}
    <${Button} block disabled=${!changed} onClick=${onSave}>Guardar estado</${Button}>
  </div>`;
}

function NotesBlock({ lead }) {
  const notes = useDraft(lead.notes || '', (text) => updateLead(lead.id, { notes: text }));
  const [entry, setEntry] = useState('');
  const onAdd = () => {
    if (!entry.trim()) return;
    addLeadNote(lead.id, entry.trim());
    setEntry('');
    toast('Agregado a la línea de tiempo', { tone: 'success' });
  };
  return html`<div class="stack">
    <${TextareaField} label="Notas internas" rows=${3} value=${notes.draft} onChange=${notes.onChange} onBlur=${notes.onBlur} hint="Se guardan solas." />
    <form class="adm-inline-form" onSubmit=${(e) => { e.preventDefault(); onAdd(); }}>
      <${TextField} label="Agregar a la línea de tiempo" value=${entry} onChange=${setEntry} placeholder="Ej.: llamé y no contestó" />
      <${Button} type="submit" variant="secondary" icon="plus" disabled=${!entry.trim()}>Agregar</${Button}>
    </form>
  </div>`;
}

function TimelineBlock({ lead, now }) {
  const items = [...(lead.timeline || [])].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (!items.length) return html`<p class="text-sm text-muted">Sin movimientos.</p>`;
  return html`<ol class="timeline">
    ${items.map(
      (t, i) => html`<li key=${`${t.at}-${i}`} class="timeline__item">
        <span class="timeline__time" title=${E.fmtDateTime(t.at)}>${E.capitalize(E.fmtDateShort(t.at))} · ${E.fmtTime(t.at)} · ${E.fmtRelative(t.at, now)}</span>
        ${t.text}
      </li>`,
    )}
  </ol>`;
}

function ContactBlock({ lead, config }) {
  const c = lead.contact || {};
  const consents = lead.consents || {};
  const yesNo = (v) => (v ? 'Sí' : 'No');
  const humanSec = lead.contactedAt ? (E.toDate(lead.contactedAt) - E.toDate(lead.createdAt)) / 1000 : null;
  const minor = MINOR.has(lead.segment);
  return html`<div class="stack">
    <${KeyValues}
      items=${[
        ['Quien agenda', [c.name, c.relation].filter(Boolean).join(' · ') || '—'],
        ['WhatsApp', c.whatsapp ? E.fmtPhone(c.whatsapp) : '—'],
        ['Canal', E.CHANNELS[lead.channel]?.label || lead.channel],
        ['Fuente', lead.source || '—'],
        ['Llegó', E.fmtDateTime(lead.createdAt)],
        ['Respuesta automática', lead.firstResponseSec != null ? `${E.fmtDuration(lead.firstResponseSec)} (simulada)` : 'Simulada'],
        ['Primer contacto humano', humanSec != null ? E.fmtDuration(humanSec) : 'Pendiente'],
      ]}
    />
    <hr class="divider adm-divider" />
    <${KeyValues}
      items=${[
        ['Aviso de privacidad', yesNo(consents.privacy)],
        [`Datos de salud${minor ? ' (tutor)' : ''}`, yesNo(consents.health)],
        ['Marketing', consents.optOutAt ? `No (pidió BAJA el ${E.fmtDateShort(consents.optOutAt)})` : yesNo(consents.marketing)],
        ['Compartir con la clínica', yesNo(consents.transfers)],
        ['Cómo se obtuvo', CONSENT_METHODS[consents.method] || consents.method || '—'],
        ['Versión del aviso', consents.noticeVersion || consents.version || config.legal.version],
        ['Registro', consents.at ? `${E.fmtDateTime(consents.at)} · ${E.CHANNELS[consents.channel]?.label || consents.channel}` : '—'],
      ]}
    />
    ${consents.pendingLegal &&
    html`<p class="text-xs text-muted">Pendiente de criterio legal: cómo acreditar el consentimiento (${consents.pendingLegal}).</p>`}
    <p class="text-xs text-subtle">Prospecto, no expediente clínico: el expediente se abre en el consultorio, en la primera visita (fuera de la fase 1).</p>
  </div>`;
}
