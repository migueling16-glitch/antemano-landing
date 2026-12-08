// Resultado del perfilado en v2 (REDISENO.md §9): personalizado por ruta (motor), con salidas honestas y nunca una
// pantalla de rechazo.
// - Si la ruta agenda (book, review, observe, control): «¿Qué día le conviene?» con el contexto en mono, días en 6
//   columnas sin caja, horas con filete inferior y la barra fija «Su horario / Continuar». Los rangos de tratamiento
//   quedan detrás de «Ver rangos de tratamiento».
// - Si no agenda (urgencia, referir, orientar, lista de espera, sin horarios): una pantalla clara con filas de acción.
//   WhatsApp aparece como opción secundaria (enlace), nunca como acción principal ni automática.
// Se mueven los marcos, nunca los datos: fechas, horarios y precios no se animan.
import { html, useMemo, useState } from '../vendor.js';
import { fmtTime, fmtMoney, fmtPhone } from '../ui/index.js';
import {
  getSede, getType, defaultTypeId, slotsFor, motiveKeys, fmtDateShort, capitalize, normalizeText, RESERVED_KEYS,
} from '../engine/index.js';
import { servicesFor, dayHeading, slotSpotsText, isVisitDate, ownSede, sedeAvailability, telHref, referralPartners, track, URGENT_SAFETY_TEXT } from './lib.js';
import { RESULT_TITLES, SCHEDULE_TITLE, waitlistTitle, hhmm } from './flow-copy.js';
import { Pantalla, ActionRows, RadioGrid, AccionBar, Boton, Enlace, Aviso } from './flow-ui.js';
import { UrgentLine, slotText } from './flow-questions.js';

const BOOKING_ACTIONS = new Set(['book', 'review', 'observe', 'control']);
const DAYS_PER_PAGE = 6;
const SLOT_DAYS = 42;

/**
 * Quita la primera oración del mensaje de la ruta si repite el título («Por lo que nos cuenta, conviene atenderlo
 * pronto.» bajo «Conviene atenderlo pronto.»).
 */
export function withoutEcho(message, title) {
  const text = String(message || '').trim();
  const words = normalizeText(String(title || '').replace(/[.¿?¡!]/g, '')).toLowerCase().split(/\s+/).filter(Boolean);
  const tail = words.slice(-3).join(' ');
  const match = /^(.+?[.!?])\s+(.*)$/s.exec(text);
  if (!match || !tail) return text;
  return normalizeText(match[1]).toLowerCase().includes(tail) ? match[2] : text;
}

/** Próximo horario de una sede, en corto («Mié 9 dic»), o ''. */
function nextShort(config, appointments, sede, now) {
  if (!sede) return '';
  const info = sedeAvailability(config, appointments, sede, now, { limit: 1 });
  return info?.next ? capitalize(fmtDateShort(info.next.date)) : '';
}

/**
 * Qué pantalla de resultado toca y su título. kind: 'schedule' | 'waitlist' | 'noSlots' | 'noSede' | 'urgent' |
 * 'refer' | 'orient' | 'contact'.
 */
export function resultModel({ config, appointments, now, answers, evaluation, priority }) {
  const { route } = evaluation;
  const action = route.action;
  if (action.type === 'urgent') return { kind: 'urgent', title: RESULT_TITLES.urgent, text: withoutEcho(route.message, RESULT_TITLES.urgent) };
  if (action.type === 'refer') return { kind: 'refer', title: RESULT_TITLES.refer, text: withoutEcho(route.message, RESULT_TITLES.refer) };
  if (action.type === 'orient') return { kind: 'orient', title: RESULT_TITLES.orient, text: withoutEcho(route.message, RESULT_TITLES.orient) };
  if (!BOOKING_ACTIONS.has(action.type)) return { kind: 'contact', title: 'Le ayudamos por mensaje.', text: route.message || '' };

  const sede = getSede(config, answers[RESERVED_KEYS.sede]);
  const type = getType(config, action.appointmentTypeId) || getType(config, defaultTypeId(config)) || null;
  if (!sede || !type) return { kind: 'noSede', title: RESULT_TITLES.noSede, text: 'Le mostramos las fechas reales de cada lugar.' };
  const m1 = route.modifiers.find((m) => m.id === 'M1');
  if (m1) return { kind: 'waitlist', title: waitlistTitle(sede), text: m1.message || '', sede, type, modifier: m1 };
  const slots = slotsFor(config, appointments, { sedeId: sede.id, typeId: type.id, priority, now, days: SLOT_DAYS });
  if (!slots.length) {
    return { kind: 'noSlots', title: 'Sin horarios por ahora.', text: `No hay espacios en ${sede.name} en las próximas semanas.`, sede, type };
  }
  return {
    kind: 'schedule',
    title: SCHEDULE_TITLE,
    text: '',
    // Revisión previa y observación: el mensaje de la ruta dice qué va a pasar (honesto, no es relleno).
    message: action.type === 'review' || action.type === 'observe' ? route.message || '' : '',
    sede,
    type,
    slots,
    observe: action.type === 'observe',
    control: action.type === 'control',
  };
}

/**
 * @param {{ head, model, config, appointments, now, answers, evaluation, slot, notice, waHref, actions }} props
 *   actions: { selectSlot(slot|null), book(slot), contact(note?), waitlist(), switchSede(id, note), edit(key) }
 */
export function ResultStep(props) {
  const { model } = props;
  switch (model.kind) {
    case 'schedule':
      return html`<${ScheduleStep} ...${props} />`;
    case 'waitlist':
      return html`<${WaitlistStep} ...${props} />`;
    case 'urgent':
      return html`<${UrgentStep} ...${props} />`;
    case 'refer':
      return html`<${ReferStep} ...${props} />`;
    case 'orient':
      return html`<${OrientStep} ...${props} />`;
    case 'noSlots':
      return html`<${NoSlotsStep} ...${props} />`;
    case 'noSede':
      return html`<${Pantalla} head=${props.head}>
        <${ActionRows} labelledBy="bf-step-title" actions=${[{ id: 'sede', label: 'Elegir lugar', onClick: () => props.actions.edit('sede') }]} />
      </${Pantalla}>`;
    default:
      return html`<${Pantalla} head=${props.head}>
        <${ActionRows} labelledBy="bf-step-title" actions=${[{ id: 'datos', label: 'Dejar mis datos', onClick: () => props.actions.contact() }]} />
        <${WhatsAppAlt} href=${props.waHref}>Prefiero escribir por WhatsApp</${WhatsAppAlt}>
      </${Pantalla}>`;
  }
}

/** WhatsApp como opción secundaria: un enlace de texto que abre en otra pestaña. */
const WhatsAppAlt = ({ href: link, children }) =>
  link ? html`<p class="bf-otra"><${Enlace} href=${link} newTab onClick=${() => track('cta_click', { posicion: 'flujo_whatsapp' })}>${children}</${Enlace}></p>` : null;

/** Aviso «orienta, no diagnostica» (config). */
const Disclaimer = ({ config }) => (config.legal?.disclaimer ? html`<p class="bf-cuerpo bf-gris bf-nota">${config.legal.disclaimer}</p>` : null);

/** Sin consentimiento de salud no se supo el motivo: el renglón de urgencia sigue a la vista. */
const NoConsentLine = ({ config, answers }) =>
  answers[RESERVED_KEYS.healthConsent] === false ? html`<${UrgentLine} config=${config} />` : null;

// ---------------------------------------------------------------------------
// Horario: días y horas

function groupByDate(slots) {
  const map = new Map();
  for (const s of slots) map.set(s.date, [...(map.get(s.date) || []), s]);
  return [...map.entries()].map(([date, list]) => ({ date, slots: list, start: list[0].start }));
}

const weekdayFmt = new Intl.DateTimeFormat('es-MX', { weekday: 'short' });
const monthFmt = new Intl.DateTimeFormat('es-MX', { month: 'long' });
const weekdayShort = (value) => capitalize(weekdayFmt.format(new Date(value)).replace('.', ''));
const monthName = (value) => monthFmt.format(new Date(value));

/** «Diciembre» o «Diciembre y enero» (los días de la página). */
function monthsLabel(days) {
  const names = [...new Set(days.map((d) => monthName(d.start)))];
  return capitalize(names.length > 1 ? `${names[0]} y ${names[names.length - 1]}` : names[0] || '');
}

/** «Valoración · $400» (el tipo en corto y su precio; la cita de control no lleva precio). */
function contextLine(type, control) {
  if (control) return 'Cita de control';
  const price = Number(type.price) > 0 ? fmtMoney(type.price) : '';
  return price ? `Valoración · ${price}` : 'Valoración';
}

function ScheduleStep({ head, model, config, now, answers, evaluation, slot, notice, actions }) {
  const { sede, type, slots } = model;
  const days = useMemo(() => groupByDate(slots), [slots]);
  const chosen = slot && slot.sedeId === sede.id && slot.typeId === type.id ? slots.find((s) => s.start === slot.start) || null : null;
  const [dayId, setDayId] = useState(() => (chosen ? chosen.date : days[0]?.date));
  const day = days.find((d) => d.date === dayId) || days[0];
  const dayIndex = Math.max(0, days.indexOf(day));
  const [page, setPage] = useState(() => Math.floor(dayIndex / DAYS_PER_PAGE));
  const pages = Math.ceil(days.length / DAYS_PER_PAGE);
  const safePage = Math.min(page, pages - 1);
  const pageDays = days.slice(safePage * DAYS_PER_PAGE, safePage * DAYS_PER_PAGE + DAYS_PER_PAGE);
  const visit = isVisitDate(sede, day.date);
  const spots = visit ? slotSpotsText(day.slots[0]) : '';
  const m2 = evaluation.route.modifiers.find((m) => m.id === 'M2' && m.message);
  const m3 = evaluation.route.modifiers.find((m) => m.id === 'M3' && m.message);

  // Elegir otro día borra la hora (la de otro día ya no se ve).
  const selectDay = (id) => {
    setDayId(id);
    if (chosen && chosen.date !== id) actions.selectSlot(null);
  };
  const turnPage = (to) => {
    const target = Math.min(Math.max(0, to), pages - 1);
    setPage(target);
    const first = days[target * DAYS_PER_PAGE];
    if (first) selectDay(chosen && days.slice(target * DAYS_PER_PAGE, target * DAYS_PER_PAGE + DAYS_PER_PAGE).some((d) => d.date === chosen.date) ? chosen.date : first.date);
  };
  const selectHour = (start) => {
    const s = day.slots.find((x) => x.start === start);
    if (!s) return;
    actions.selectSlot(s);
    track('slot_selected', { posicion: `dia_${dayIndex + 1}` });
  };

  return html`<${Pantalla}
    head=${head}
    bar=${html`<${AccionBar} label="Su horario" value=${chosen ? slotText(chosen) : 'Elija una hora'} live>
      <${Boton} disabled=${!chosen} onClick=${() => chosen && actions.book(chosen)}>Continuar</${Boton}>
    </${AccionBar}>`}
  >
    <p class="bf-etiqueta bf-gris bf-contexto">
      <span>${contextLine(type, model.control)}</span>
      <span>${sede.name} · <${Enlace} onClick=${() => actions.edit('sede')}>Cambiar lugar</${Enlace}></span>
    </p>
    ${notice && html`<${Aviso} role="alert">${notice}</${Aviso}>`}
    ${model.message && html`<p class="bf-cuerpo bf-gris bf-mensaje">${model.message}</p>`}
    ${m2 && html`<p class="bf-cuerpo bf-gris bf-mensaje">${m2.message}</p>`}
    <${NoConsentLine} config=${config} answers=${answers} />

    <div class="bf-bloque">
      <div class="bf-bloque__cabeza">
        <span class="bf-etiqueta" id="bf-mes">${monthsLabel(pageDays)}</span>
        ${pages > 1 &&
        html`<span class="bf-paginas bf-etiqueta">
          ${safePage > 0 && html`<${Enlace} onClick=${() => turnPage(safePage - 1)}>Días anteriores</${Enlace}>`}
          ${safePage < pages - 1 && html`<${Enlace} onClick=${() => turnPage(safePage + 1)}>Más días</${Enlace}>`}
        </span>`}
      </div>
      <${RadioGrid}
        class="bf-dias"
        itemClass="bf-dia"
        labelledBy="bf-mes"
        value=${day.date}
        onPick=${selectDay}
        items=${pageDays.map((d) => ({
          id: d.date,
          aria: dayHeading(d.start, now),
          label: html`<span class="bf-etiqueta">${weekdayShort(d.start)}</span><span class="bf-titulo">${new Date(d.start).getDate()}</span>`,
        }))}
      />
    </div>

    <div class="bf-bloque">
      <p class="bf-bloque__cabeza">
        <span class="bf-etiqueta" id="bf-dia-sel">${dayHeading(day.start, now)}</span>
        ${spots && html`<span class="bf-etiqueta bf-gris">${spots}</span>`}
      </p>
      <${RadioGrid}
        key=${day.date}
        class="bf-horas"
        itemClass="bf-hora bf-dato"
        labelledBy="bf-dia-sel"
        value=${chosen && chosen.date === day.date ? chosen.start : null}
        onPick=${selectHour}
        items=${day.slots.map((s) => ({ id: s.start, label: hhmm(s.start), aria: fmtTime(s.start) }))}
      />
    </div>

    ${model.observe &&
    html`<p class="bf-otra"><${Enlace} onClick=${() => actions.contact('Prefiere que le recuerden la revisión más adelante.')}>Prefiero que me lo recuerden más adelante</${Enlace}></p>`}
    ${!model.control && html`<${TreatmentRanges} config=${config} segment=${evaluation.segment} open=${Boolean(m3)} note=${m3?.message} />`}
  </${Pantalla}>`;
}

/**
 * «Ver rangos de tratamiento»: total y mensualidad juntos (nunca la mensualidad sola), por tratamiento del segmento.
 * Abierto de entrada si la ruta es «nutrir» (M3), con su mensaje.
 */
function TreatmentRanges({ config, segment, open, note }) {
  const services = servicesFor(config, segment);
  if (!services.length) return null;
  return html`<details class="bf-rangos" open=${open}>
    <summary class="bf-enlace">Ver rangos de tratamiento</summary>
    <div class="bf-rangos__cuerpo">
      ${note && html`<p class="bf-cuerpo bf-gris">${note}</p>`}
      <ul class="bf-lista">
        ${services.map(
          (s) => html`<li key=${s.id}>
            <span class="bf-cuerpo">${s.name}</span>
            <span class="bf-dato">${fmtMoney(s.priceFrom)} a ${fmtMoney(s.priceTo)}</span>
            ${Number(s.monthlyFrom) > 0 && html`<span class="bf-etiqueta bf-gris">Mensualidad desde ${fmtMoney(s.monthlyFrom)}</span>`}
          </li>`,
        )}
      </ul>
      <p class="bf-cuerpo bf-gris">El plan exacto y su costo se los damos por escrito en la valoración.</p>
      <${Disclaimer} config=${config} />
    </div>
  </details>`;
}

// ---------------------------------------------------------------------------
// Salidas honestas

/** M1: la clínica aliada no tiene visita en N semanas → lista de espera + alternativa propia. */
function WaitlistStep({ head, model, config, appointments, now, actions }) {
  const { sede, modifier } = model;
  const alternative = getSede(config, modifier.alternativeSedeId) || ownSede(config);
  const altNext = nextShort(config, appointments, alternative, now);
  return html`<${Pantalla} head=${head}>
    <${ActionRows}
      labelledBy="bf-step-title"
      actions=${[
        { id: 'lista', label: 'Anotarme en la lista de espera', hint: 'Le avisamos cuando haya fecha', onClick: () => actions.waitlist() },
        alternative &&
          alternative.id !== sede.id && {
            id: 'alterna',
            label: `Agendar en ${alternative.name}`,
            hint: altNext ? `Desde ${altNext}` : '',
            onClick: () => actions.switchSede(alternative.id, `Pidió ${sede.name} (sin fecha publicada); eligió ${alternative.name}.`),
          },
      ]}
    />
  </${Pantalla}>`;
}

function NoSlotsStep({ head, model, waHref, actions }) {
  const { sede } = model;
  return html`<${Pantalla} head=${head}>
    <${ActionRows}
      labelledBy="bf-step-title"
      actions=${[
        { id: 'sede', label: 'Elegir otro lugar', onClick: () => actions.edit('sede') },
        { id: 'datos', label: 'Dejar mis datos', hint: 'Le buscamos un espacio', onClick: () => actions.contact(`Pidió que le busquen espacio en ${sede.name}.`) },
      ]}
    />
    <${WhatsAppAlt} href=${waHref}>Prefiero escribir por WhatsApp</${WhatsAppAlt}>
  </${Pantalla}>`;
}

function UrgentStep({ head, model, config, waHref, actions }) {
  const phone = config.doctor?.phone;
  const tel = telHref(phone);
  // La guía de urgencias se dice una vez: si el mensaje de la ruta (editable) ya la trae, no se repite.
  const saysSafety = /urgencias/i.test(String(model.text || ''));
  return html`<${Pantalla} head=${head}>
    <${ActionRows}
      labelledBy="bf-step-title"
      actions=${[
        { id: 'avisar', label: 'Avisar al doctor', hint: 'Le respondemos en horario de atención', onClick: () => actions.contact('Urgencia: pidió que el doctor le contacte.') },
        tel && { id: 'llamar', label: 'Llamar al consultorio', hint: fmtPhone(phone), href: tel },
      ]}
    />
    <${WhatsAppAlt} href=${waHref}>O escríbanos por WhatsApp</${WhatsAppAlt}>
    ${!saysSafety && html`<p class="bf-cuerpo bf-gris bf-nota">${URGENT_SAFETY_TEXT}</p>`}
  </${Pantalla}>`;
}

function ReferStep({ head, config, answers, waHref, actions }) {
  // Primero la clínica que eligió y las de su ciudad; luego las demás de la región.
  const { near, others } = referralPartners(config, answers[RESERVED_KEYS.sede]);
  const partners = [...near, ...others];
  const motiveKey = motiveKeys(config).find((k) => k in answers);
  return html`<${Pantalla} head=${head}>
    ${partners.length > 0 &&
    html`<ul class="bf-lista bf-lista--clinicas" aria-label="Clínicas dentales de la región">
      ${partners.map(
        (s) => html`<li key=${s.id}>
          <span class="bf-titulo">${s.partnerName || s.name}</span>
          <span class="bf-etiqueta bf-gris">
            ${s.city}${s.phone ? html` · <a href=${telHref(s.phone)}>${fmtPhone(s.phone)}</a>` : ''}
          </span>
        </li>`,
      )}
    </ul>`}
    <${ActionRows}
      labelledBy="bf-step-title"
      actions=${[{ id: 'datos', label: 'Dejar mis datos', hint: 'Le compartimos opciones', onClick: () => actions.contact('Referido a odontología general.') }]}
    />
    <${WhatsAppAlt} href=${waHref}>Pedir la recomendación por WhatsApp</${WhatsAppAlt}>
    ${motiveKey && html`<p class="bf-otra"><${Enlace} onClick=${() => actions.edit(motiveKey)}>Cambiar mi respuesta</${Enlace}></p>`}
    <${Disclaimer} config=${config} />
  </${Pantalla}>`;
}

function OrientStep({ head, config, appointments, now, waHref, actions }) {
  const own = ownSede(config);
  const ownNext = nextShort(config, appointments, own, now);
  return html`<${Pantalla} head=${head}>
    <${ActionRows}
      labelledBy="bf-step-title"
      actions=${[
        { id: 'llamada', label: 'Prefiero una llamada', hint: '10 a 15 minutos', onClick: () => actions.contact('Pidió una llamada de orientación de 10 a 15 minutos.') },
        own && {
          id: 'propia',
          label: `Puedo ir a ${own.name}`,
          hint: ownNext ? `Desde ${ownNext}` : '',
          onClick: () => actions.switchSede(own.id, `Vive fuera de la zona; eligió venir a ${own.name}.`),
        },
      ]}
    />
    <${WhatsAppAlt} href=${waHref}>Prefiero orientación por WhatsApp</${WhatsAppAlt}>
  </${Pantalla}>`;
}
