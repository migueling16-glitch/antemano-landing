// Piezas de UI compartidas por las secciones de la app del doctor.
import { html, useMemo, useState } from '../vendor.js';
import { useStore, markContacted, addLeadNote, selectAppointment, selectLead } from '../store.js';
import * as E from '../engine/index.js';
import {
  Badge, Button, Icon, ScoreRing, LeadStatusBadge, SegmentBadge, SelectField, WaBubble, cx, toast,
} from '../ui/index.js';
import { ApptStatus, TierChip, ProfileRule, PriorityFlag } from './chips.js';
import {
  appHref, leadName, leadContactLine, sedeName, typeName, suggestedMessageId, messageOptions, composeMessage,
} from './lib.js';

// ---------------------------------------------------------------------------
// Encabezados

/** Título de página con regreso opcional y acciones a la derecha. */
export function PageHeader({ title, subtitle, eyebrow, back, backLabel = 'Volver', actions }) {
  return html`<header class="adm-head">
    ${back && html`<a class="adm-back" href=${back}><${Icon} name="chevron-left" size=${18} />${backLabel}</a>`}
    <div class="adm-head__row">
      <div class="adm-head__text">
        ${eyebrow && html`<p class="eyebrow">${eyebrow}</p>`}
        <h1 class="h1">${title}</h1>
        ${subtitle && html`<p class="text-muted">${subtitle}</p>`}
      </div>
      ${actions && html`<div class="adm-head__actions">${actions}</div>`}
    </div>
  </header>`;
}

/** Franja «Datos de demostración»: las cifras y los pacientes de esta pantalla son simulados. */
export function DemoDataNote({ text = 'Pacientes, citas y cifras son simulados para la demostración; no son datos reales del consultorio.' }) {
  return html`<p class="adm-demo-note" role="note">
    <${Icon} name="info" size=${16} />
    <span><strong>Datos de demostración.</strong> ${text}</span>
  </p>`;
}

/**
 * Tarjeta plegable con una línea de resumen (p. ej., «Perfil 7/8», «R6 · Agendar», «91 de 100»).
 * Cerrada por defecto en el celular y abierta en pantallas anchas (≥ 900 px), salvo que se indique `open`.
 */
export function FoldCard({ id, class: className, icon, title, summary, action, open, style, children }) {
  const [initial] = useState(() => (open != null ? open : typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches));
  return html`<details id=${id} class=${cx('card adm-fold', className)} open=${initial} style=${style}>
    <summary class="adm-fold__summary">
      ${icon && html`<span class="card__icon"><${Icon} name=${icon} size=${20} /></span>`}
      <span class="adm-fold__heading">
        <span class="card__title">${title}</span>
        ${summary && html`<span class="adm-fold__line">${summary}</span>`}
      </span>
      <span class="adm-fold__chevron" aria-hidden="true"></span>
    </summary>
    <div class="adm-fold__body">
      ${action && html`<div class="adm-fold__action">${action}</div>`}
      ${children}
    </div>
  </details>`;
}

/**
 * Un solo estado visible para la ficha: si hay cita activa manda el estado de la cita (pendiente de confirmar,
 * por aprobar, confirmada); si no, el del paciente.
 * @returns {{ label, tone }}
 */
export function unifiedStatus(lead, appt) {
  const live = appt && !['cancelada', 'asistio', 'no_show'].includes(appt.status);
  if (live) {
    if (appt.status === 'pendiente') return { label: 'Agendado · falta que confirme', tone: 'warning' };
    if (appt.status === 'por_aprobar') return { label: 'Por aprobar (doctor)', tone: 'warning' };
    if (appt.status === 'confirmada') return { label: 'Cita confirmada', tone: 'success' };
  }
  const s = E.LEAD_STATUSES[lead?.status];
  return { label: s?.label || lead?.status || 'Sin estado', tone: s?.tone || 'neutral' };
}

/** Subtítulo de bloque con contador y acción. */
export function BlockTitle({ title, count, action, icon, id }) {
  return html`<div class="adm-block-title">
    <h2 class="h4" id=${id}>
      ${icon && html`<${Icon} name=${icon} size=${18} />`}
      <span>${title}</span>
      ${count != null && html`<span class="adm-count">${count}</span>`}
    </h2>
    ${action}
  </div>`;
}

/** Enlaces a las otras dos piezas (se abren en otra pestaña para ver la sincronización en vivo). */
// La landing se abre en vista previa (?vista=previa): muestra los espacios vacíos que en público se ocultan.
// compact: en celular solo queda el ícono, así que el nombre accesible va en aria-label.
export function PreviewLinks({ size = 'sm', compact = false, landingHref = '#/?vista=previa', botHref = '#/bot' }) {
  return html`<div class="cluster cluster--sm">
    <${Button} variant="secondary" size=${size} icon="monitor" href=${landingHref} external=${true} title="Se abre en otra pestaña" aria-label="Ver landing (se abre en otra pestaña)">
      ${compact ? html`<span class="hide-mobile">Ver landing</span>` : 'Ver landing'}
    </${Button}>
    <${Button} variant="secondary" size=${size} icon="whatsapp" href=${botHref} external=${true} title="Se abre en otra pestaña" aria-label="Probar bot (se abre en otra pestaña)">
      ${compact ? html`<span class="hide-mobile">Probar bot</span>` : 'Probar bot'}
    </${Button}>
  </div>`;
}

// ---------------------------------------------------------------------------
// Datos

/** Lista clave-valor. items: [[etiqueta, valor]] (se omiten valores vacíos). */
export function KeyValues({ items }) {
  const rows = items.filter(([, v]) => v != null && v !== '' && v !== false);
  return html`<dl class="kv">
    ${rows.map(([k, v]) => html`<dt key=${`k-${k}`}>${k}</dt><dd key=${`v-${k}`}>${v}</dd>`)}
  </dl>`;
}

/** Barra horizontal simple (score, embudo, motivos). */
export function Bar({ value, max, tone = 'brand', label }) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return html`<div class=${cx('adm-bar', `adm-bar--${tone}`)} title=${label} role="img" aria-label=${label}>
    <div class="adm-bar__fill" style=${`width:${(ratio * 100).toFixed(1)}%`}></div>
  </div>`;
}

/** Score con desglose por dimensión (cada una topada a su máximo). */
export function ScoreBreakdown({ score }) {
  const thresholds = useStore((s) => s.config.scoring?.thresholds) || {};
  if (!score) return null;
  return html`<div class="stack">
    <div class="row">
      <${ScoreRing} score=${score} size=${56} />
      <div class="grow">
        <p class="fw-800">${E.TIERS[score.tier]?.label || score.tier} · ${score.total} de 100</p>
        <p class="text-xs text-muted">Alta desde ${thresholds.priority ?? 70} · Media desde ${thresholds.standard ?? 40} · Baja debajo. Es interno: el paciente no lo ve.</p>
      </div>
    </div>
    <ul class="adm-dims">
      ${score.breakdown.map(
        (b) => html`<li key=${b.dim} class="adm-dim">
          <div class="adm-dim__head">
            <span class="fw-700">${b.label}</span>
            <span class="tabular text-sm fw-700">${b.points}/${b.max}</span>
          </div>
          <${Bar} value=${b.points} max=${b.max} tone=${b.points >= b.max ? 'accent' : 'brand'} label=${`${b.label}: ${b.points} de ${b.max}`} />
          <p class="text-xs text-muted">${b.reason}</p>
        </li>`,
      )}
    </ul>
  </div>`;
}

/** Traza de la ruta: ✓ coincide · ✗ no coincide · + modificador · – desactivada. */
export function RouteTrace({ trace = [] }) {
  const lineClass = (line) => {
    if (line.startsWith('✓')) return 'trace__ok';
    if (line.startsWith('+')) return 'trace__mod';
    return 'trace__no';
  };
  return html`<ol class="trace adm-trace">
    ${trace.map((line, i) => html`<li key=${i} class=${lineClass(line)}>${line}</li>`)}
  </ol>`;
}

/**
 * Regla ganadora, acción, mensaje, modificadores y traza.
 * traceOpen: la traza completa (todas las reglas revisadas) abierta o plegada tras «Ver cómo se decidió».
 */
export function RouteSummary({ route, config, showTrace = true, traceOpen = true }) {
  if (!route) return html`<p class="text-muted text-sm">Sin ruta calculada.</p>`;
  const action = route.action || {};
  return html`<div class="stack">
    <div class="cluster cluster--sm">
      <${Badge} tone="brand" icon="route">${route.ruleId} · ${route.ruleName}</${Badge}>
      <${Badge} tone=${E.ROUTE_ACTIONS[action.type]?.tone || 'neutral'}>${E.ROUTE_ACTIONS[action.type]?.label || action.type}</${Badge}>
      ${action.appointmentTypeId &&
      html`<${Badge} tone="neutral" icon="clock" title=${action.typeBySegment ? 'La regla no fija el tipo: se eligió por la edad del paciente' : undefined}>
        ${typeName(config, action.appointmentTypeId)}${action.typeBySegment ? ' · según edad' : ''}
      </${Badge}>`}
      ${action.priority && html`<${PriorityFlag} />`}
    </div>
    ${route.message && html`<p class="adm-quote">${route.message}</p>`}
    ${route.modifiers?.length > 0 &&
    html`<ul class="adm-mods">
      ${route.modifiers.map(
        (m) => html`<li key=${m.id}>
          <${Badge} tone="accent" size="sm">${m.id}</${Badge}>
          <span><strong>${m.label}</strong>${m.message ? html`<span class="text-muted"> — ${m.message}</span>` : ''}</span>
        </li>`,
      )}
    </ul>`}
    ${showTrace &&
    html`<details class="adm-details" open=${traceOpen}>
      <summary>${traceOpen ? 'Por qué se enrutó así (traza)' : 'Ver cómo se decidió (todas las reglas revisadas)'}</summary>
      <${RouteTrace} trace=${route.trace} />
    </details>`}
  </div>`;
}

/** "Perfil 6/8": regla de 8 marcas estáticas y lo que falta en texto (DISENO.md §6.1). */
export const ProfilePill = ProfileRule;

/** Checklist de las 8 condiciones. extra(item) puede devolver una acción para esa fila. */
export function ProfileChecklist({ checks, extra }) {
  return html`<ul class="checklist">
    ${checks.items.map(
      (item) => html`<li key=${item.id} class=${cx('checklist__item', item.ok && 'is-ok')}>
        <span class="checklist__mark" aria-hidden="true"><${Icon} name=${item.ok ? 'check' : 'minus'} size=${14} strokeWidth=${3} /></span>
        <div class="grow">
          <p class="fw-700">${item.label}<span class="sr-only">${item.ok ? ': cumplido' : ': pendiente'}</span></p>
          <p class="text-xs text-muted">${item.hint}</p>
          ${!item.ok && extra?.(item)}
        </div>
      </li>`,
    )}
  </ul>`;
}

// ---------------------------------------------------------------------------
// Filas de lista

/** Fila de lead (bandeja, Hoy). `side`: acciones a la derecha, fuera del enlace. */
export function LeadRow({ lead, appt, config, now, side }) {
  const contactLine = leadContactLine(lead);
  return html`<div class="list-item adm-lead-row">
    <a class="adm-lead-row__main" href=${appHref('leads', lead.id)}>
      <${ScoreRing} score=${lead.score} size=${44} />
      <div class="list-item__body">
        <p class="list-item__title truncate">${leadName(lead)}</p>
        <p class="list-item__meta truncate">
          ${[contactLine, lead.sedeId ? sedeName(config, lead.sedeId) : 'Sin sede', E.fmtRelative(lead.createdAt, now)].filter(Boolean).join(' · ')}
        </p>
        <div class="cluster cluster--sm adm-row-badges">
          <${LeadStatusBadge} status=${lead.status} size="sm" />
          ${lead.score?.tier && html`<${TierChip} tier=${lead.score.tier} size="sm" />`}
          <${SegmentBadge} segment=${lead.segment} size="sm" />
          ${appt && appt.status !== 'cancelada' && html`<${Badge} tone="neutral" size="sm" icon="calendar">${E.fmtDateShort(appt.start)} · ${E.fmtTime(appt.start)}</${Badge}>`}
        </div>
      </div>
      ${!side && html`<${Icon} name="chevron-right" size=${18} class="text-subtle" />`}
    </a>
    ${side && html`<div class="adm-lead-row__side">${side}</div>`}
  </div>`;
}

/** Fila de cita (Hoy, Agenda). onOpen abre la hoja de acciones. */
export function AppointmentRow({ appt, lead, config, onOpen, showDate = false, showSede = false }) {
  const checks = lead ? E.profileChecks(lead, appt, config) : null;
  const meta = [typeName(config, appt.typeId), showSede ? sedeName(config, appt.sedeId) : null, showDate ? E.fmtDateShort(appt.start) : null]
    .filter(Boolean)
    .join(' · ');
  return html`<button type="button" class=${cx('list-item', 'adm-appt-row', appt.status === 'cancelada' && 'is-muted')} onClick=${() => onOpen?.(appt.id)}>
    <span class="adm-appt-row__time tabular">${E.fmtTime(appt.start)}</span>
    <div class="list-item__body">
      <p class="list-item__title truncate">
        ${appt.priority && html`<${Icon} name="star" size=${14} class="text-primary" title="Prioridad" /> `}${lead ? leadName(lead) : 'Cita sin paciente registrado'}
      </p>
      <p class="list-item__meta truncate">${meta}</p>
      <div class="cluster cluster--sm adm-row-badges">
        <${ApptStatus} status=${appt.status} size="sm" />
        <${ProfilePill} checks=${checks} />
      </div>
    </div>
    <${Icon} name="chevron-right" size=${18} class="text-subtle" />
  </button>`;
}

// ---------------------------------------------------------------------------
// WhatsApp con mensaje sugerido

/**
 * Por qué no se puede enviar la plantilla elegida: falta el enlace de reseñas, o es de marketing
 * y el paciente no lo aceptó o pidió BAJA.
 */
function composerBlock(config, lead, template, vars) {
  if (!template) return null;
  if (E.missingTemplateVars(template.body, vars).includes('resena')) {
    return { text: 'Falta el enlace de reseñas en Ajustes.', href: appHref('config', 'ajustes') };
  }
  if (E.isMarketingTemplate(template) && (lead?.consents?.optOutAt || !lead?.consents?.marketing)) {
    return { text: lead?.consents?.optOutAt ? 'Pidió BAJA: no se le envían mensajes de marketing.' : 'No aceptó recibir mensajes de marketing.' };
  }
  return null;
}

/** Elige plantilla, muestra el texto y abre WhatsApp. Al abrirlo marca el primer contacto (SLA). */
export function WhatsAppComposer({ lead, appointment = null, compact = false, initialTemplateId, extraText = '' }) {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const [templateId, setTemplateId] = useState(() => initialTemplateId || suggestedMessageId(config, lead, appointment));
  const template = (config.messaging?.templates || []).find((t) => t.id === templateId) || null;
  const block = useMemo(
    () => composerBlock(config, lead, template, E.templateVars(config, { lead, appointment, now: new Date(), appointments })),
    [config, lead, template, appointment, appointments],
  );
  const text = useMemo(
    () => [composeMessage(config, { lead, appointment, templateId, now: new Date(), appointments }), extraText].filter(Boolean).join('\n\n'),
    [config, lead, appointment, templateId, appointments, extraText],
  );
  const phone = lead?.contact?.whatsapp;
  const onOpen = () => {
    if (lead && !lead.contactedAt) {
      markContacted(lead.id);
      toast('Primer contacto registrado para el tiempo de respuesta', { tone: 'success' });
    }
  };
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Mensaje copiado', { tone: 'success' });
    } catch {
      toast('No se pudo copiar; seleccione el texto a mano', { tone: 'warning' });
    }
  };
  return html`<div class="stack-sm">
    <${SelectField} label="Mensaje sugerido" value=${templateId} onChange=${setTemplateId} options=${messageOptions(config, lead)} />
    <div class="wa-chat adm-wa-preview">
      <div class="wa-row wa-row--in"><div class="wa-bubble wa-bubble--in"><div class="wa-bubble__text">${text || 'Sin texto.'}</div></div></div>
    </div>
    ${template && E.isMarketingTemplate(template) && html`<p class="text-xs text-muted">Plantilla de marketing: categoría y costo por confirmar con el BSP.</p>`}
    ${block &&
    html`<div class="callout callout--warning" role="alert">
      <${Icon} name="alert" size=${18} />
      <p>${block.text} ${block.href && html`<a href=${block.href}>Ir a Ajustes</a>`}</p>
    </div>`}
    <div class="cluster cluster--sm">
      ${phone && !block
        ? html`<${Button} variant="whatsapp" icon="whatsapp" size=${compact ? 'sm' : 'md'} href=${E.waLink(phone, text)} onClick=${onOpen}>
            Abrir WhatsApp (${E.fmtPhone(phone)})
          </${Button}>`
        : !phone && html`<${Badge} tone="warning" icon="alert">Sin número de WhatsApp</${Badge}>`}
      <${Button} variant="ghost" size="sm" icon="copy" onClick=${onCopy}>Copiar</${Button}>
    </div>
    <p class="text-xs text-subtle">Sin datos clínicos en el mensaje. Se abre WhatsApp con el texto listo; usted decide si lo envía.</p>
  </div>`;
}

// ---------------------------------------------------------------------------
// Aviso de cambio de fecha (cita movida o día de visita movido)

/** «a las 10:00 a.m.. ¿Le queda bien?» → «a las 10:00 a.m. ¿Le queda bien?» (la hora ya trae su punto). */
function tidyMessage(message) {
  if (!message?.text) return message;
  const text = message.text.replace(/([ap]\.\s?m\.)\./g, '$1');
  if (text === message.text) return message;
  const href = message.href ? message.href.replace(/([?&]text=)[^&]*/, (_, key) => key + encodeURIComponent(text)) : message.href;
  return { ...message, text, href };
}

/**
 * Texto del aviso de cambio de fecha (plantilla «Cambio de fecha») con la fecha anterior y la nueva, y botón para
 * abrir WhatsApp con el texto listo. Nada se envía solo: el consultorio decide si lo manda.
 * onOpened(): se llama al abrir WhatsApp (p. ej., para marcar «aviso abierto» en una lista).
 */
export function DateChangeNotice({ appointmentId, compact = true, preview = true, onOpened }) {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const appointment = useStore((s) => selectAppointment(s, appointmentId));
  const lead = useStore((s) => (appointment?.leadId ? selectLead(s, appointment.leadId) : null));
  const message = useMemo(
    () => (appointment ? tidyMessage(E.dateChangeMessage(config, { lead, appointment, appointments, now: new Date() })) : null),
    [config, lead, appointment, appointments],
  );
  if (!appointment || !message) return null;
  const onOpen = () => {
    if (lead) addLeadNote(lead.id, 'Se abrió WhatsApp con el aviso de cambio de fecha.');
    onOpened?.();
  };
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.text);
      toast('Aviso copiado', { tone: 'success' });
    } catch {
      toast('No se pudo copiar; seleccione el texto a mano', { tone: 'warning' });
    }
  };
  const buttons = (message.buttons || []).filter(Boolean).map((label, i) => ({ id: String(i), label: String(label) }));
  return html`<div class="stack-sm">
    ${preview &&
    html`<div class="wa-chat adm-wa-preview">
      <${WaBubble} from="in" buttons=${buttons} disabledButtons=${true}>${message.text}</${WaBubble}>
    </div>`}
    ${!message.templateId &&
    html`<p class="text-xs text-muted">La plantilla «Cambio de fecha» está apagada o no existe: se usa un texto de respaldo. <a href=${appHref('config', 'mensajes')}>Ver mensajes</a></p>`}
    <div class="cluster cluster--sm">
      ${message.href
        ? html`<${Button} variant="whatsapp" icon="whatsapp" size=${compact ? 'sm' : 'md'} href=${message.href} onClick=${onOpen} class="btn--wrap">
            Abrir WhatsApp${lead?.contact?.whatsapp ? ` (${E.fmtPhone(lead.contact.whatsapp)})` : ''}
          </${Button}>`
        : html`<${Badge} tone="warning" icon="alert">Sin número de WhatsApp</${Badge}>`}
      <${Button} variant="ghost" size="sm" icon="copy" onClick=${onCopy}>Copiar</${Button}>
    </div>
    <p class="text-xs text-subtle">Se abre WhatsApp con el texto listo; usted decide si lo envía. Desde aquí va solo el texto: los botones de respuesta salen cuando lo envía el sistema con la plantilla aprobada.</p>
  </div>`;
}
