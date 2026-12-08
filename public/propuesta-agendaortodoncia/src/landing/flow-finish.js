// Cierre del flujo en v2 (REDISENO.md §9, maqueta pantalla 3):
// - Revisión (solo de respaldo: el flujo aparta al enviar los datos de contacto; se ve si el horario se ocupó en ese
//   instante o al retomar un borrador ya completo).
// - Confirmación (#/agendar?listo=<leadId>), fondo marino: «Folio» en la barra y la regla completa en blanco; el
//   titular según el estado real de la cita; la fecha a tamaño display con la hora en itálica; lugar y dirección;
//   «Falta un paso: confírmela por WhatsApp.» con el botón «Confirmar por WhatsApp» (la cita YA está guardada);
//   calendario, cómo llegar, cambiar o cancelar, y en mono el tipo, el precio y el paciente. En escritorio, el
//   doctor a sangre a la derecha (44vw); en celular y tableta, sin foto.
// Entrada (una vez por cita): la regla se traza en 300 ms y el bloque de acción sube 8 px en 200 ms. La fecha, la
// hora, el folio y el precio no se animan. Nada con movimiento reducido (animateOnce no anima en 'reduced').
import { html, useEffect, useRef, useState } from '../vendor.js';
import { fmtTime, fmtPhone, fmtMoney } from '../ui/index.js';
import { animateOnce } from '../ui/motion-flow.js';
import { href } from '../router.js';
import { useStore, selectLead, selectAppointment } from '../store.js';
import { getSede, getType, firstName, waLink, businessHoursText, fmtDateLong, fmtDateShort, capitalize } from '../engine/index.js';
import { sedeAddress, buildIcs, googleCalendarUrl, downloadFile, telHref, ownSede, track, URGENT_SAFETY_TEXT } from './lib.js';
import { hhmm } from './flow-copy.js';
import { Pantalla, AccionBar, Boton, Enlace, Aviso, Marca, ReglaCompleta, LegalLine } from './flow-ui.js';
import { slotText } from './flow-questions.js';
import { useMedia } from './hooks.js';

const lowerFirst = (text) => (text ? text.charAt(0).toLowerCase() + text.slice(1) : '');
/** "Valoración de ortopedia (niños)" → "valoración de ortopedia". */
const plainTypeName = (type) => lowerFirst(String(type?.name || 'Valoración').replace(/\s*\([^)]*\)\s*/g, ' ').trim());

// ---------------------------------------------------------------------------
// Revisión (respaldo)

/** { title, text } de la revisión. */
export function reviewHeading(intent, evaluation) {
  const review = evaluation?.route?.action?.type === 'review';
  if (intent === 'book') return { title: review ? 'Revise y envíe su solicitud.' : 'Revise y aparte su cita.', text: '' };
  if (intent === 'waitlist') return { title: 'Revise sus datos.', text: 'Le avisamos cuando haya fecha.' };
  return { title: 'Revise sus datos.', text: 'Le escribimos en horario de atención.' };
}

const COMMIT_LABELS = { book: 'Apartar cita', review: 'Enviar solicitud', waitlist: 'Anotarme en la lista', contact: 'Enviar mis datos' };

/**
 * @param {{ head, config, now, answers, evaluation, intent, slot, note, busy, onCommit, onEdit, taken?, onRetake? }} props
 *   onEdit(key): 'horario' vuelve al horario; cualquier otra clave abre esa pregunta.
 *   taken: { next: slot|null } si el horario se ocupó al apartar; onRetake(slot) toma el siguiente más próximo.
 */
export function ReviewStep({ head, config, answers, evaluation, intent, slot, note, busy, onCommit, onEdit, taken, onRetake }) {
  const contact = answers.contacto || {};
  const sede = getSede(config, slot?.sedeId || answers.sede);
  const review = evaluation.route.action.type === 'review';
  const book = intent === 'book';
  const label = book ? (review ? COMMIT_LABELS.review : COMMIT_LABELS.book) : COMMIT_LABELS[intent] || COMMIT_LABELS.contact;
  const patient = contact.patientName && contact.patientName !== contact.name ? contact.patientName : '';
  const rows = [
    book && { key: 'horario', label: 'Su horario', value: slot ? slotText(slot) : 'Elija otro horario', edit: 'horario' },
    sede && { key: 'sede', label: 'Lugar', value: sede.name, edit: 'sede' },
    { key: 'nombre', label: 'A nombre de', value: contact.name || '', edit: 'contacto' },
    patient && { key: 'paciente', label: 'Paciente', value: patient, edit: 'contacto' },
    { key: 'whatsapp', label: 'WhatsApp', value: fmtPhone(contact.whatsapp), edit: 'contacto' },
    note && { key: 'nota', label: 'Nota', value: note },
  ].filter(Boolean);
  return html`<${Pantalla}
    head=${head}
    bar=${html`<${AccionBar}>
      <${Boton} busy=${busy} disabled=${book && !slot} onClick=${onCommit}>${busy ? 'Enviando…' : label}</${Boton}>
    </${AccionBar}>`}
  >
    ${taken && html`<${TakenNotice} taken=${taken} onRetake=${onRetake} onEdit=${onEdit} />`}
    <dl class="bf-resumen">
      ${rows.map(
        (r) => html`<div key=${r.key} class="bf-resumen__fila">
          <dt class="bf-etiqueta bf-gris">${r.label}</dt>
          <dd class="bf-titulo">${r.value}</dd>
          ${r.edit && html`<dd class="bf-resumen__cambiar"><${Enlace} onClick=${() => onEdit(r.edit)}>Cambiar<span class="sr-only"> ${lowerFirst(r.label)}</span></${Enlace}></dd>`}
        </div>`,
      )}
    </dl>
  </${Pantalla}>`;
}

/** El horario se ocupó al apartar: lo dice y ofrece el siguiente más próximo sin perder lo demás. */
function TakenNotice({ taken, onRetake, onEdit }) {
  const next = taken.next;
  return html`<${Aviso} role="alert">
    <p class="bf-cuerpo">Ese horario se acaba de ocupar. Sus datos se quedan como están.</p>
    <p class="bf-cuerpo bf-aviso__acciones">
      ${next && html`<${Enlace} onClick=${() => onRetake?.(next)}>Apartar ${slotText(next)}</${Enlace}>`}
      <${Enlace} onClick=${() => onEdit('horario')}>Ver otros horarios</${Enlace}>
    </p>
  </${Aviso}>`;
}

// ---------------------------------------------------------------------------
// Confirmación (#/agendar?listo=<leadId>)

/** Folio corto: los últimos 6 caracteres del id ("cita_lx3k9a2b7" → "K9A2B7"). */
export function shortFolio(id) {
  return String(id || '').replace(/^[a-z]+_/i, '').slice(-6).toUpperCase();
}

/** Lee el lead (y su cita) del store y muestra la confirmación que corresponda. */
export function Confirmation({ leadId }) {
  const config = useStore((s) => s.config);
  const lead = useStore((s) => selectLead(s, leadId));
  const appointment = useStore((s) => {
    const l = selectLead(s, leadId);
    return l?.appointmentId ? selectAppointment(s, l.appointmentId) : null;
  });

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [leadId]);

  if (!lead) return html`<${MissingLead} config=${config} />`;
  if (appointment && appointment.status !== 'cancelada') {
    return html`<${BookedConfirmation} config=${config} lead=${lead} appointment=${appointment} />`;
  }
  return html`<${ContactConfirmation} config=${config} lead=${lead} />`;
}

function MissingLead({ config }) {
  const titleRef = useFocusTitle();
  return html`<div class="bf">
    <header class="bf-barra">
      <div class="bf-col bf-barra__fila"><${Marca} config=${config} /></div>
    </header>
    <main class="bf-main" id="contenido">
      <div class="bf-col bf-pantalla">
        <h1 class="bf-h2" tabindex="-1" ref=${titleRef}>No encontramos esta cita.</h1>
        <p class="bf-cuerpo bf-gris bf-ayuda">Puede agendar de nuevo en un minuto.</p>
        <div class="bf-paso-final"><${Boton} href=${href('/agendar')}>Agendar valoración</${Boton}></div>
      </div>
    </main>
    <${LegalLine} config=${config} />
  </div>`;
}

function appointmentTexts(config, lead, appointment) {
  const sede = getSede(config, appointment.sedeId);
  const type = getType(config, appointment.typeId);
  const address = sedeAddress(sede);
  const patient = lead.patient?.name || lead.contact?.name || '';
  const date = fmtDateLong(appointment.start);
  const time = fmtTime(appointment.start);
  const title = `${type?.name || 'Valoración'} con el ${config.doctor?.displayName || 'doctor'}`;
  const location = [sede?.name, address].filter(Boolean).join(', ');
  const bring = config.messaging?.whatToBring || '';
  const what = type?.id === 'control' ? 'cita de control' : plainTypeName(type);
  const folio = shortFolio(appointment.id);
  // Sin datos de salud: solo cita, lugar y qué llevar.
  const calendarDescription = [bring && `Qué llevar: ${bring}`, sede?.mapsUrl ? `Mapa: ${sede.mapsUrl}` : '', `WhatsApp: ${fmtPhone(config.doctor?.whatsapp)}`]
    .filter(Boolean)
    .join('\n');
  return { sede, type, address, patient, date, time, title, location, what, folio, calendarDescription };
}

const PEAK_KEY = 'drIbarra.confirmacion.';

/** ¿Se toca la entrada? Una sola vez por cita en esta sesión (sessionStorage). */
function usePeakOnce(id) {
  const [play] = useState(() => {
    try {
      return !sessionStorage.getItem(PEAK_KEY + id);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      sessionStorage.setItem(PEAK_KEY + id, '1');
    } catch {
      /* sin almacenamiento: la entrada no se repite en esta vista */
    }
  }, [id]);
  return play;
}

/** Foco al título al llegar (anuncia el estado real). */
function useFocusTitle() {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus?.({ preventScroll: true });
  }, []);
  return ref;
}

/** Entrada de la confirmación: la regla se traza y el bloque de acción sube (los datos se quedan quietos). */
function useEntrance(play) {
  const regla = useRef(null);
  const accion = useRef(null);
  useEffect(() => {
    if (!play) return;
    animateOnce(regla.current, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 300, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
    animateOnce(accion.current, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 200, delay: 120 });
  }, []);
  return { regla, accion };
}

/** Foto del doctor de la confirmación (relativa al módulo: funciona bajo cualquier subruta). */
const DOCTOR_PHOTO = new URL('../../assets/fotos/doctor-hero-marino.jpg', import.meta.url).href;

/** Estructura marino de las confirmaciones: barra con el logotipo y su etiqueta, la regla completa y el pie. */
function MarinoPage({ config, tag, reglaRef, photo = false, children }) {
  const desktop = useMedia('(min-width: 1024px)');
  return html`<div class="bf bf--marino bf-confirma">
    <header class="bf-barra">
      <div class="bf-ancho bf-barra__fila">
        <${Marca} config=${config} />
        ${tag && html`<span class="bf-etiqueta bf-gris">${tag}</span>`}
      </div>
      <${ReglaCompleta} refEl=${reglaRef} />
    </header>
    <div class="bf-confirma__escena">
      ${photo &&
      desktop &&
      html`<img
        class="bf-confirma__foto"
        src=${DOCTOR_PHOTO}
        width="2400"
        height="1357"
        decoding="async"
        alt=${`El ${config.doctor?.fullName || 'Dr. Jesús Rodríguez Ibarra'}`}
      />`}
      <main class="bf-ancho bf-confirma__cuerpo" id="contenido">${children}</main>
    </div>
    <${LegalLine} config=${config} />
  </div>`;
}

function BookedConfirmation({ config, lead, appointment }) {
  const t = appointmentTexts(config, lead, appointment);
  const pending = appointment.status === 'por_aprobar';
  const confirmed = ['confirmada', 'asistio'].includes(appointment.status);
  const play = usePeakOnce(appointment.id);
  const { regla, accion } = useEntrance(play);
  const titleRef = useFocusTitle();
  const [calendarStatus, setCalendarStatus] = useState('');
  const modifiers = lead.route?.modifiers || [];
  const hasM2 = modifiers.some((m) => m.id === 'M2');
  const hasM4 = modifiers.some((m) => m.id === 'M4');
  const clinic = config.doctor?.whatsapp;
  const place = t.sede?.name || 'la sede';
  // Con la cita ya confirmada (o atendida) el mensaje habla de la cita, no de una solicitud.
  const confirmHref = confirmed
    ? waLink(clinic, `Hola, tengo una duda sobre mi ${t.what} del ${t.date} a las ${t.time} en ${place}. Folio ${t.folio}.`)
    : waLink(clinic, `Hola, confirmo mi ${pending ? 'solicitud de ' : ''}${t.what} del ${t.date} a las ${t.time} en ${place}. Folio ${t.folio}.`);
  const changeHref = waLink(clinic, `Hola, necesito cambiar o cancelar mi ${t.what} del ${t.date} a las ${t.time} en ${place}. Folio ${t.folio}.`);
  const mapsHref = t.address && t.sede?.mapsUrl ? t.sede.mapsUrl : null;
  const calendar = { start: appointment.start, end: appointment.end, title: t.title, location: t.location, description: t.calendarDescription };
  const paid = Number(t.type?.price) > 0;
  const typeShort = t.type?.id === 'control' ? 'Cita de control' : 'Valoración';

  const downloadIcs = () => {
    const ok = downloadFile('cita-dr-ibarra.ics', buildIcs({ uid: appointment.id, ...calendar }), 'text/calendar;charset=utf-8');
    if (ok) track('calendar_add', { tipo: 'ics' });
    setCalendarStatus(ok ? 'Archivo descargado.' : 'Su navegador no permitió la descarga.');
  };

  const title = pending ? 'Recibimos su solicitud.' : confirmed ? 'Su cita está confirmada.' : 'Su horario está apartado.';
  const placeText = [t.sede?.name, t.address].filter(Boolean).map((p) => String(p).replace(/\.+\s*$/, '')).join('. ');

  return html`<${MarinoPage} config=${config} tag=${`Folio ${t.folio}`} reglaRef=${regla} photo>
    <h1 class="bf-titulo bf-confirma__titulo" tabindex="-1" ref=${titleRef}>${title}</h1>
    <p class="bf-display bf-confirma__fecha">${capitalize(fmtDateShort(appointment.start))}, <em>${hhmm(appointment.start)}</em></p>
    ${placeText && html`<p class="bf-cuerpo bf-gris bf-confirma__lugar">${placeText}.</p>`}
    ${pending && html`<p class="bf-cuerpo bf-confirma__nota">El doctor la revisa y le escribimos por WhatsApp.</p>`}
    <div class="bf-confirma__paso" ref=${accion}>
      ${!pending && !confirmed && html`<p class="bf-cuerpo">Falta un paso: confírmela por WhatsApp.</p>`}
      <${Boton} href=${confirmHref} target="_blank" rel="noopener noreferrer" onClick=${() => track('wa_confirm_click', {})}>
        ${confirmed ? 'Escribir por WhatsApp' : 'Confirmar por WhatsApp'}
      </${Boton}>
    </div>
    <p class="bf-cuerpo bf-confirma__enlaces">
      <${Enlace} onClick=${downloadIcs}>Guardar en mi calendario</${Enlace}>
      ${mapsHref && html`<${Enlace} href=${mapsHref} newTab>Cómo llegar</${Enlace}>`}
      <${Enlace} href=${changeHref} newTab>Cambiar o cancelar</${Enlace}>
    </p>
    ${calendarStatus &&
    html`<p class="bf-etiqueta bf-confirma__estado" role="status">
      ${calendarStatus}${' '}
      <a href=${googleCalendarUrl(calendar)} target="_blank" rel="noopener noreferrer" onClick=${() => track('calendar_add', { tipo: 'google' })}>Usar Google Calendar</a>
    </p>`}
    <p class="bf-etiqueta bf-gris bf-confirma__ficha">
      <span>${typeShort}${paid ? ` ${fmtMoney(t.type.price)}` : ''}</span>
      ${t.patient && html`<span>Paciente: ${firstName(t.patient)}</span>`}
    </p>
    ${hasM2 && config.routing?.messages?.decisor && html`<p class="bf-cuerpo bf-gris bf-confirma__nota">${config.routing.messages.decisor}</p>`}
    ${hasM4 && config.routing?.messages?.reincidente && html`<p class="bf-cuerpo bf-gris bf-confirma__nota">${config.routing.messages.reincidente}</p>`}
  </${MarinoPage}>`;
}

/** Confirmación cuando no hay cita: lista de espera, urgencia, referido, observación o contacto. */
function ContactConfirmation({ config, lead }) {
  const titleRef = useFocusTitle();
  const play = usePeakOnce(lead.id);
  const { regla, accion } = useEntrance(play);
  const name = firstName(lead.contact?.name);
  const sede = getSede(config, lead.sedeId);
  const own = ownSede(config);
  const hours = businessHoursText(config);
  const wa = waLink(config.doctor?.whatsapp, `Hola, soy ${lead.contact?.name || ''}. Acabo de dejar mis datos en la página.`);
  const tel = telHref(config.doctor?.phone);
  const home = href('/');
  const answerLine = hours ? `Le escribimos por WhatsApp en horario de atención (${hours}).` : 'Le escribimos por WhatsApp en horario de atención.';

  let view;
  if (lead.flags?.waitlist) {
    view = {
      title: 'Quedó en la lista de espera.',
      text: `Le avisamos por WhatsApp cuando haya fecha${sede ? ` en ${sede.name}` : ''}.`,
      action: own && own.id !== sede?.id ? { label: `Agendar en ${own.name}`, href: href('/agendar', { sede: own.id }) } : null,
    };
  } else if (lead.status === 'urgente') {
    view = {
      title: 'Ya avisamos al doctor.',
      text: `${answerLine} ${URGENT_SAFETY_TEXT}`,
      action: tel ? { label: 'Llamar al consultorio', href: tel } : null,
    };
  } else if (lead.status === 'referido') {
    view = { title: 'Recibimos sus datos.', text: 'Le compartimos por WhatsApp opciones de clínicas dentales de la región.' };
  } else if (lead.status === 'observacion') {
    view = { title: 'Le recordaremos más adelante.', text: 'Le escribimos por WhatsApp cuando sea buen momento para la revisión.' };
  } else {
    view = { title: 'Recibimos sus datos.', text: answerLine };
  }
  const main = view.action || { label: 'Volver al inicio', href: home };

  return html`<${MarinoPage} config=${config} reglaRef=${regla}>
    <h1 class="bf-confirma__titulo" tabindex="-1" ref=${titleRef}>
      ${name && html`<span class="bf-titulo">Gracias, ${name}.</span>`}
      <span class="bf-h2">${view.title}</span>
    </h1>
    <p class="bf-cuerpo bf-gris bf-confirma__lugar">${view.text}</p>
    <div class="bf-confirma__paso" ref=${accion}>
      <${Boton} href=${main.href}>${main.label}</${Boton}>
    </div>
    <p class="bf-cuerpo bf-confirma__enlaces">
      <${Enlace} href=${wa} newTab>Escribir por WhatsApp</${Enlace}>
      ${view.action && html`<${Enlace} href=${home}>Volver al inicio</${Enlace}>`}
    </p>
  </${MarinoPage}>`;
}
