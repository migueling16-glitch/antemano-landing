// Textos del bot. Lo que es dato (precios, sedes, fechas, plantillas, avisos legales) sale de la config
// y del store; aquí solo vive el "pegamento" conversacional.
// Las frases que el doctor puede cambiar viven en config.messaging.botTexts (claves en BOT_TEXT_LIST del motor):
// botCopy() lee primero la config y, si falta o está vacía, usa el texto de COPY (que queda como respaldo).
// Puro: sin DOM ni vendor.
import {
  renderTemplate, templateVars, nextVisit, getSede, getType, isOpenNow, botText, businessHoursText, businessHoursLabel,
  sedeHoursText, CONSULT_HOURS_LABEL, privacyLinkText, credentialsLine,
  fmtMoney, fmtMoneyRange, fmtDateLong, fmtDateShort, fmtTime, fmtDayDistance, fmtPhone, capitalize, pluralize,
} from '../engine/index.js';

/** Une bloques de líneas: quita líneas vacías dentro de cada bloque y separa bloques con una línea en blanco. */
export function joinBlocks(...blocks) {
  return blocks
    .map((block) => (Array.isArray(block) ? block : [block]).filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');
}

// ---------------------------------------------------------------------------
// Textos fijos (y respaldo de los editables: ver botCopy)

export const COPY = {
  businessAccount: 'Cuenta de empresa',
  // Identidad del bot (DISENO.md §6.2): logotipo del consultorio y "Asistente virtual"; nunca la foto del doctor.
  assistantName: 'Consultorio Dr. Jesús Ibarra',
  assistantLine: 'Asistente virtual del consultorio',
  assistantTyping: 'Asistente virtual escribiendo…',
  // El consultorio no tiene la verificación de Meta: solo "cuenta de empresa".
  businessNotice: 'Le atiende el asistente virtual del consultorio, no una persona. Los mensajes se gestionan con WhatsApp Business Platform.',
  missedCall: (time) => `Llamada de voz perdida · ${time}`,
  missedCallOpen: 'Hola, vimos su llamada. En un momento le marcamos; si prefiere, por aquí le ayudamos: ¿la valoración es para usted o para su hijo/a?',
  missedCallClosed: 'Hola, vimos su llamada. Estamos fuera de horario, pero por aquí le ayudamos: ¿la valoración es para usted o para su hijo/a?',

  menuBody: '¿En qué le podemos ayudar?',
  menuButton: 'Ver opciones',
  menuTitle: 'Menú',
  menuPrivacy: 'Privacidad',
  whatNext: '¿Qué le gustaría hacer ahora?',
  anythingElse: '¿Le ayudo con algo más?',

  // Botones (máximo 20 caracteres, como en WhatsApp)
  btnBook: 'Agendar valoración',
  btnSedes: 'Sedes y fechas',
  btnHuman: 'Hablar con alguien',
  btnMenu: 'Volver al menú',
  btnLocation: 'Ver ubicación',
  btnConsentYes: 'Sí, autorizo',
  btnConsentNo: 'Prefiero no',
  btnConsentNotice: 'Ver aviso',
  btnSkip: 'Omitir',
  btnAddMore: 'Agregar otra',
  btnThatsAll: 'Es todo',
  btnUseProfile: 'Sí, ese nombre',
  btnTypeOther: 'Escribir otro',
  btnYesMarketing: 'Sí, acepto',
  btnNoMarketing: 'No, gracias',
  btnConfirm: 'Sí, confirmo',
  btnChangeSlot: 'Cambiar horario',
  btnCancel: 'Cancelar',
  btnObserveBook: 'Agendar revisión',
  btnObserveLater: 'Recordármelo luego',
  btnPrices: 'Precios y pagos',
  btnReschedule: 'Reprogramar',
  btnShare: 'Compartir',
  shareOffer: '¿Se lo mando para compartir con su familia?',
  shareIntro: 'Aquí lo tiene, listo para reenviar. No lleva datos del paciente.',
  btnSelf: 'Soy yo',
  relations: ['Mamá', 'Papá', 'Otro familiar'],

  // Listas
  pickButton: 'Elegir opción',
  ageButton: 'Elegir edad',
  slotsButton: 'Elegir horario',
  sedesButton: 'Ver sedes',
  optionsButton: 'Ver opciones',
  moreOptions: 'Más opciones…',
  moreOptionsHint: 'Ver el resto de la lista',
  previousOptions: 'Opciones anteriores',
  suggested: 'Sugeridos',
  otherOptions: 'Otras opciones',
  rowMoreSlots: 'Ver más horarios',
  rowMoreSlotsHint: 'Otros días y horas con lugar',
  rowChangeSede: 'Cambiar de sede',
  rowChangeSedeHint: 'Ver otras sedes y sus fechas',
  rowWaitlist: 'Lista de espera',
  rowWaitlistHint: (sede) => `Avisarme cuando haya fecha en ${sede}`,
  rowHuman: 'Hablar con una persona',
  rowCall: 'Pedir llamada breve',
  rowCallHint: 'Orientación de 10 a 15 minutos',
  rowBookAt: (sede) => `Agendar en ${sede}`,

  // Preguntas
  ageFooter: 'O escriba la edad en números.',
  ageInvalid: 'Escriba la edad con números, por ejemplo: 8.',
  textFooter: 'Escríbalo con sus palabras o toque «Omitir».',
  multiMore: (labels) => `Anotado: ${labels}.\n¿Notó algo más?`,
  multiAgain: 'Elija otra opción de la lista.',

  // Resultado y horarios
  slotsPriority: (sede) => `Por lo que nos cuenta, le damos los primeros espacios en *${sede}*:`,
  slotsStandard: (sede) => `Estos son los horarios más próximos con lugar en *${sede}*:`,
  slotsReschedule: (sede) => `Claro. Estos son los horarios disponibles en *${sede}*:`,
  slotsFooter: 'Si ninguno le queda, en la lista hay más opciones.',
  moreSlots: (sede) => `Más horarios con lugar en *${sede}*:`,
  noSlots: (sede) => `Por ahora no hay horarios disponibles en ${sede} en las próximas semanas.`,
  noMoreSlots: 'No hay más horarios en las próximas semanas. Puede cambiar de sede o anotarse en la lista de espera.',
  slotTaken: 'Ese horario se acaba de ocupar. Le muestro los que siguen libres.',
  changeSedeAsk: '¿En qué sede le queda mejor?',
  slotChosenAck: 'Perfecto, ese horario está disponible. Lo apartamos cuando confirme al final.',

  // Contacto (en WhatsApp el número ya se conoce)
  nameFromProfile: (name) => `¿La registramos como *${name}*, su nombre de WhatsApp?`,
  typeName: 'Escriba su nombre y apellido, por favor.',
  nameInvalid: 'Escriba un nombre de al menos 2 letras, por favor.',
  patientNameAsk: '¿Cómo se llama el paciente?',
  relationAsk: '¿Qué es usted del paciente?',

  // Confirmación
  reviewIntro: 'Revise su cita, por favor:',
  reviewPolicy: 'Si no puede venir, avísenos y reprogramamos para liberar el lugar.',
  reviewApproval: 'Queda apartado al confirmar; el doctor lo revisa y le avisamos por aquí en horario de atención.',
  reviewQuestion: '¿Confirma que asistirá o que nos avisará con anticipación?',
  pendingApproval: 'Su horario queda apartado *por aprobar*: el doctor lo revisa y le confirmamos por aquí en horario de atención.',
  bookedNote: 'Paciente y cita registrados en los datos de la demo. Ya aparecen en la app del doctor.',
  cancelled: 'Entendido, no apartamos la cita. Guardamos sus respuestas por si quiere retomarla después.',
  rescheduled: 'Listo, movimos su cita. La anterior quedó cancelada.',
  alreadyBooked: 'Su cita ya está apartada. Si necesita otro horario, toque «Reprogramar».',
  bookingInProgress: 'Vamos en eso. Primero esta pregunta:',

  // Salidas honestas
  urgentAlert: 'Alerta enviada al celular del doctor (simulada).',
  observeAsk: '¿Qué prefiere?',
  observeLater: (date) => `Listo. Le escribiremos alrededor del ${date} para ver cómo va. Si nota algo antes, escríbanos.`,
  callRequested: 'Listo. Una persona del consultorio le marca en horario de atención para orientarle (10 a 15 minutos).',
  waitlistJoined: (sede) => `Listo, quedó en la lista de espera de ${sede}. Le avisamos por aquí en cuanto se publique la próxima fecha.`,
  referClinics: 'Clínicas dentales de la región:',

  // Persona. label: "Horario de atención por WhatsApp" (config.messaging.businessHoursLabel), no el de consulta.
  hoursLine: (label, hours, open) =>
    `${label}: ${hours || 'por confirmar'}.${open ? '' : ' En este momento estamos fuera de horario.'}`,
  consultHoursLine: (hours) => `${CONSULT_HOURS_LABEL}: ${hours}`,
  privacyFooter: 'Al agendar le pedimos aceptar el aviso de privacidad.',
  bookedFallback: (v) => `Su cita quedó apartada: ${v.tipo_cita}, ${v.fecha} a las ${v.hora} en ${v.sede}.`,
  botPaused: 'El bot se pausa en esta conversación. El consultorio responde desde su WhatsApp, en el mismo chat.',
  humanWillReply: 'Mensaje recibido. Le responde una persona del consultorio.',
  handoffResume: 'Si mientras tanto quiere seguir con las opciones automáticas, toque «Volver al menú».',

  // Aviso de privacidad, derechos ARCO y BAJA
  privacyAsk: 'Para apartar su cita necesitamos que acepte el aviso de privacidad (el resumen está arriba).',
  privacyMore: (url) => `Aviso de privacidad integral: ${url}`,
  resumeFlow: '¿Seguimos con su valoración?',
  btnAcceptPrivacy: 'Acepto el aviso',
  btnReadPrivacy: 'Ver aviso',
  privacyAccepted: 'Gracias. Quedó registrado que aceptó el aviso de privacidad.',
  dataRights:
    'Puede pedir ver, corregir o borrar sus datos (derechos ARCO), o retirar su consentimiento. Una persona del consultorio le atiende por aquí; le pediremos una identificación para confirmar que es usted.',
  btnOptOut: 'Dejar de recibir',
  optedOut:
    'Listo, ya no le enviaremos avisos de nuevas fechas ni otros mensajes opcionales. Los mensajes de su cita (confirmación y recordatorios) siguen llegando mientras tenga una cita apartada.',
  noteDataRequest: 'Solicitud de derechos ARCO por WhatsApp («MIS DATOS»): atender y responder en plazo de ley.',
  noteOptOut: 'Pidió BAJA por WhatsApp: sin mensajes opcionales.',
  // Aviso del simulador (no lo ve el paciente): en la demo, «fuera de horario» sale de la hora de este dispositivo.
  afterHoursDemo: 'Demo: «fuera de horario» se calcula con la hora de este dispositivo. En horario de atención, este aviso no sale.',
  ctwaWindow:
    'Entrada por anuncio Click-to-WhatsApp: se guarda el ID del anuncio. La ventana gratuita de mensajes es de 7 días desde oct-2026 (antes 72 h); por confirmar con el BSP.',
  skipOptional: 'Prefiero no responder',

  // Texto libre
  greeting: 'Hola, con gusto le ayudo.',
  thanks: 'Con gusto. Aquí estamos para lo que necesite.',
  notUnderstood: 'Perdón, no le entendí. Puede usar los botones o escribir *persona* para hablar con el consultorio.',

  // Recordatorios
  simStart: 'Simulación: avanzamos el reloj para ver los recordatorios automáticos de esta cita.',
  simStep: (when, name) => `Recordatorio automático · ${when} · plantilla «${name}»`,
  simSkipped: (when) => `${when}: no se envía porque ya confirmó.`,
  simApproval: 'Simulación: el doctor aprueba la cita desde su app.',
  simNoAnswer: 'Sin respuesta del paciente. El sistema sigue con el siguiente recordatorio.',
  simStopped: 'Simulación detenida: el paciente pidió reprogramar.',
  simEndConfirmed: 'Fin de la simulación: la cita quedó confirmada en la agenda del doctor.',
  simEndUnconfirmed:
    'Fin de la simulación: sin confirmación, el consultorio llama al paciente antes de reprogramar o liberar el lugar (política avisada al agendar).',
  approved: (v) => `Buenas noticias${v.tutor ? `, ${v.tutor}` : ''}: el doctor revisó sus respuestas y aprobó su cita del ${v.fecha} a las ${v.hora} en ${v.sede}.`,
  confirmedThanks: (v) => `¡Gracias${v.tutor ? `, ${v.tutor}` : ''}! Su cita del ${v.fecha} a las ${v.hora} quedó confirmada. Le esperamos en ${v.sede}.`,
  alreadyConfirmed: 'Su cita ya está confirmada. ¡Le esperamos!',
  waitApproval: 'Su cita aún está por aprobar. En cuanto el doctor la revise, le pedimos su confirmación.',
  onWay: '¡Perfecto! Le esperamos. Si se le complica llegar, escríbanos por aquí.',
  declined: 'Entendido. Gracias por avisarnos. Si más adelante quiere retomarlo, escríbanos «agendar».',
  remindersDemoIntro: (name) => `Conversación de ejemplo con un paciente de la demo (${name}). Su cita está pendiente de confirmar.`,
  noPendingAppointments: 'No hay citas pendientes de confirmar en la demo. Agende una en este chat y luego toque «Simular recordatorios».',

  // Seguimiento por abandono (empezó y no agendó): 1 h, día 2 y día 7; máximo 3 mensajes en 14 días.
  followUpStart: (max, days) =>
    `Simulación: el paciente dejó de responder sin agendar. Avanzamos el reloj para ver el seguimiento automático (1 h, día 2 y día 7; máximo ${pluralize(max, 'mensaje', 'mensajes')} en ${days} días).`,
  followUpNoPrivacy:
    'No se le escribe: no aceptó el aviso de privacidad. Si vuelve a escribir, el bot retoma donde se quedó.',
  followUpNone: (reasons) => `No se envía ningún mensaje de seguimiento. ${reasons}.`,
  followUpStep: (when, name, marketing) =>
    `Seguimiento automático · ${when} · plantilla «${name}»${marketing ? ' (marketing: con su permiso)' : ''}`,
  followUpSkipped: (when, name, reason) => `${when} · «${name}»: no se envía. ${reason}.`,
  followUpNoAnswer: 'Sin respuesta del paciente.',
  followUpStopped: 'El paciente respondió: se detiene el seguimiento automático y no se le envían más mensajes de seguimiento.',
  followUpStoppedOptOut: 'Pidió BAJA: se detiene el seguimiento y no se le vuelve a escribir para invitarle a agendar.',
  followUpEnd: (sent, max, days) =>
    sent
      ? `Fin de la simulación: ${pluralize(sent, 'mensaje', 'mensajes')} de seguimiento (tope: ${max} en ${days} días). Ya no se le escribe salvo que responda.`
      : 'Fin de la simulación: no se envió ningún mensaje de seguimiento.',
  followUpWhen: { abandon_1h: '1 h después', abandon_d2: 'Día 2', abandon_d7: 'Día 7' },
  followUpReasons: {
    omitido_baja: 'Pidió BAJA',
    omitido_agendo: 'Ya tiene una cita',
    omitido_sin_consentimiento: 'Es un mensaje de marketing y no dio permiso para recibir avisos',
    omitido_limite: 'Ya se llegó al tope de mensajes de seguimiento',
  },
  noteFollowUpStart: 'Dejó la conversación de WhatsApp sin agendar: seguimiento por abandono (simulado).',
  noteFollowUpSent: (when, name) => `Seguimiento por abandono enviado (simulado) · ${when} · «${name}».`,

  // Notas para la ficha del lead
  noteHandoff: 'Pidió hablar con una persona desde WhatsApp.',
  noteMenuOption: (label) => `Eligió «${String(label || 'una opción').slice(0, 60)}» en WhatsApp: le atiende una persona del consultorio.`,
  noteUrgent: 'Urgencia detectada por el bot: alerta al doctor.',
  noteCall: 'Pidió llamada de orientación de 10 a 15 minutos.',
  noteDeclined: 'No confirmó el horario en el bot.',
  noteObserve: 'Pidió que le recordemos más adelante (observación).',
  noteWaitlist: (sede) => `Lista de espera de ${sede}.`,
  notePatientMessage: (text) => `Mensaje por WhatsApp: «${String(text).slice(0, 200)}»`,
};

// ---------------------------------------------------------------------------
// Textos construidos con la config

/** Variables de plantilla con el estado actual. */
export function varsFor(config, env, extra = {}) {
  const { appointments } = env.getState();
  return templateVars(config, { now: env.now, appointments, ...extra });
}

/**
 * Frase del bot: primero config.messaging.botTexts[key] (con {{variables}}); si falta o está vacía, COPY[key].
 * Sirve para cualquier clave de COPY que sea texto o función de un objeto de variables (como confirmedThanks).
 * @param {object|Function} vars variables de plantilla, o una función que las devuelve (solo se calcula si hace falta).
 */
export function botCopy(config, key, vars = {}) {
  const custom = config?.messaging?.botTexts?.[key];
  const fallback = COPY[key];
  const needsVars = (typeof custom === 'string' && custom.includes('{{')) || typeof fallback === 'function';
  const resolved = needsVars ? (typeof vars === 'function' ? vars() : vars) : {};
  return botText(config, key, fallback ?? '', resolved || {});
}

/** "Horario de atención por WhatsApp: Lun–Vie 09:00–19:30 · Sáb 09:00–18:00." (+ aviso si está fuera de horario). */
export function hoursText(config, env) {
  return COPY.hoursLine(businessHoursLabel(config), businessHoursText(config), isOpenNow(config, env.now));
}

export function disclaimer(config) {
  return config.legal?.disclaimer || '';
}

export function welcomeText(config, env) {
  return renderTemplate(config.messaging?.botWelcome || '', varsFor(config, env));
}

export function afterHoursText(config, env) {
  if (isOpenNow(config, env.now)) return '';
  return renderTemplate(config.messaging?.afterHoursText || '', varsFor(config, env));
}

/** ¿Fuera del horario de atención por WhatsApp según la hora de este dispositivo (env.now)? */
export const isAfterHours = (config, env) => !isOpenNow(config, env.now);

export function missedCallText(config, env) {
  return botCopy(config, isOpenNow(config, env.now) ? 'missedCallOpen' : 'missedCallClosed', () => varsFor(config, env));
}

export function handoffText(config, env) {
  return renderTemplate(config.messaging?.humanHandoffText || '', varsFor(config, env));
}

/**
 * Enlace del aviso integral para el chat: la URL pública de la config; en el simulador (env.siteUrl) la dirección
 * completa de #/aviso para que se pueda tocar; si no, cómo encontrarlo en la página.
 */
export function privacyLink(config, env = {}) {
  const url = config.legal?.privacyFullUrl || '#/aviso';
  if (/^https?:\/\//i.test(url)) return url;
  if (env.siteUrl && url.startsWith('#')) return `${String(env.siteUrl).split('#')[0]}${url}`;
  return privacyLinkText(config);
}

export function privacyText(config, env) {
  return renderTemplate(config.legal?.privacyShort || '', { ...varsFor(config, env), aviso: privacyLink(config, env) });
}

/**
 * El aviso simplificado en globos cortos: por párrafos (línea en blanco) y, si es un solo párrafo largo, en dos
 * mitades por oración. Nunca más de 2 globos.
 */
export function privacyParts(config, env) {
  const text = privacyText(config, env).trim();
  if (!text) return [];
  const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length >= 2) return [paragraphs[0], paragraphs.slice(1).join(' ')];
  if (text.length < 280) return [text];
  const sentences = text.match(/[^.!?]+[.!?]+(\s+|$)/g) || [text];
  let first = '';
  for (const s of sentences) {
    if (first && first.length + s.length > text.length / 2) break;
    first += s;
  }
  const rest = text.slice(first.length).trim();
  return rest ? [first.trim(), rest] : [text];
}

const pricesAreExamples = (config) => config.settings?.pricesAreExamples !== false;

/**
 * Respuesta frecuente de config.landing.faqs: "{precio}" es el precio de la valoración con su estado (el mismo marcador
 * que dibuja la landing), para que la respuesta siga al precio configurado.
 */
export function faqAnswerText(config, text) {
  const t = String(text || '');
  if (!t.includes('{precio}')) return t;
  const prices = (config.appointmentTypes || [])
    .filter((x) => x.id !== 'control' && !x.requiresDoctorApproval)
    .map((x) => Number(x.price))
    .filter((x) => x > 0);
  const value = prices.length ? `${fmtMoney(Math.min(...prices))}${pricesAreExamples(config) ? ' (precio de ejemplo)' : ''}` : 'el que le indicamos al agendar';
  return t.split('{precio}').join(value);
}

/** Servicios visibles para un segmento (menor de 6 cuenta como niño). Sin segmento: todos. */
export function servicesFor(config, segment) {
  const seg = segment === 'menor6' ? 'nino' : segment;
  if (seg === 'paciente') return [];
  return (config.services || []).filter((s) => s.visible !== false && (!seg || (s.segments || []).includes(seg)));
}

function serviceLine(service) {
  const monthly = service.monthlyFrom ? `, desde ${fmtMoney(service.monthlyFrom)} al mes` : '';
  return `• ${service.name}: ${fmtMoneyRange(service.priceFrom, service.priceTo)}${monthly}`;
}

/** "Precios y pagos": valoraciones + rangos de tratamiento con mensualidad (marcados como ejemplo). */
export function pricesText(config, segment) {
  const examples = pricesAreExamples(config);
  const types = (config.appointmentTypes || []).filter((t) => Number(t.price) > 0);
  const services = servicesFor(config, segment);
  return joinBlocks(
    `*Precios de referencia*${examples ? ' (ejemplo: el doctor los confirma)' : ''}`,
    types.length ? ['*Valoración*', ...types.map((t) => `• ${t.name}: ${fmtMoney(t.price)}`)] : [],
    services.length ? ['*Tratamiento* (total y mensualidad)', ...services.map(serviceLine)] : [],
    config.landing?.priceNote || '',
  );
}

/** Línea "Próxima visita / Próximo horario libre" de una sede (escasez real, calculada del calendario). */
export function nextDateLine(config, env, sede) {
  const { appointments } = env.getState();
  const next = nextVisit(config, sede.id, env.now, appointments);
  if (!next) return 'Sin fecha publicada por ahora: le anotamos en la lista de espera.';
  if (next.kind === 'visit') {
    const left = next.remainingStandard != null ? ` · quedan ${pluralize(next.remainingStandard, 'lugar', 'lugares')}` : '';
    return `Próxima visita: ${fmtDateLong(next.date)} (${fmtDayDistance(next.date, env.now)})${left}`;
  }
  return `Próximo horario libre: ${fmtDateLong(next.firstSlot)}, ${fmtTime(next.firstSlot)}`;
}

/** Descripción corta (WhatsApp admite 72 caracteres) de una sede para filas de lista. */
export function sedeRowHint(config, env, sede) {
  const { appointments } = env.getState();
  const next = nextVisit(config, sede.id, env.now, appointments);
  const parts = [sede.city];
  if (!next) parts.push('sin fecha publicada');
  else {
    parts.push(`próxima: ${fmtDateShort(next.date)}`);
    if (next.kind === 'visit' && next.remainingStandard != null) parts.push(`quedan ${next.remainingStandard}`);
  }
  if (sede.toConfirm) parts.push('por confirmar');
  return parts.filter(Boolean).join(' · ');
}

/** Sedes que el bot ofrece: activas y confirmadas. Las clínicas por confirmar no se publican (DISENO.md §4.2-5), igual que en la web. */
export function activeSedes(config) {
  return (config.sedes || []).filter((s) => s.active && !s.toConfirm);
}

/** Quita de una pregunta tipo sede las opciones que apuntan a una clínica por confirmar. */
export function publishedSedeOptions(config, options) {
  return (options || []).filter((o) => {
    const sede = o.sedeId ? (config.sedes || []).find((s) => s.id === o.sedeId) : null;
    return !sede || !sede.toConfirm;
  });
}

/**
 * Sedes con su próxima fecha y, si tienen horario semanal, su horario de consulta (el mismo que la landing).
 * Al final, el horario de atención por WhatsApp con su propio rótulo, para que no se confundan.
 */
export function sedesText(config, env) {
  const blocks = activeSedes(config).map((sede) => {
    const kind = sede.kind === 'aliada' ? 'clínica aliada' : 'consultorio propio';
    const pending = sede.toConfirm ? ', por confirmar' : '';
    const consult = sedeHoursText(sede);
    return [`*${sede.name}* (${kind}${pending})`, sede.city, consult ? COPY.consultHoursLine(consult) : '', nextDateLine(config, env, sede)];
  });
  const whatsapp = businessHoursText(config);
  return joinBlocks('*Dónde atiende el doctor*', ...blocks, whatsapp ? `_${businessHoursLabel(config)}: ${whatsapp}_` : '');
}

/** Dirección, mapa e indicaciones de una o varias sedes. */
export function locationText(config, sedeIds) {
  const sedes = sedeIds?.length ? sedeIds.map((id) => getSede(config, id)).filter(Boolean) : activeSedes(config);
  const blocks = sedes.map((s) => [
    `*${s.name}*`,
    [s.address, s.city].filter(Boolean).join(', '),
    s.mapsUrl ? `Mapa: ${s.mapsUrl}` : 'Mapa: por confirmar',
    s.arrivalNotes,
  ]);
  return joinBlocks(...blocks);
}

/** Bienvenida de la clínica aliada: próxima fecha real en esa sede. */
export function partnerIntroText(config, env, sede) {
  if (!sede) return '';
  const { appointments } = env.getState();
  const next = nextVisit(config, sede.id, env.now, appointments);
  if (!next) return `Veo que nos escribe desde *${sede.name}*. Por ahora no hay fecha publicada ahí; le podemos anotar en la lista de espera.`;
  const left = next.remainingStandard != null ? ` y quedan ${pluralize(next.remainingStandard, 'lugar', 'lugares')}` : '';
  return `Veo que nos escribe desde *${sede.name}*. La próxima visita del doctor ahí es el ${fmtDateLong(next.date)}${left}.`;
}

function priceLabel(config, type) {
  if (!(Number(type.price) > 0)) return 'sin costo adicional';
  return `${fmtMoney(type.price)}${pricesAreExamples(config) ? ' (precio de ejemplo)' : ''}`;
}

/** Expectativas (§5.1 punto 6): qué incluye y cuánto cuesta, diagnóstico presencial, rango y mensualidad. */
export function expectationsText(config, typeId, segment) {
  const type = getType(config, typeId);
  if (!type) return disclaimer(config);
  const services = servicesFor(config, segment);
  // Los rangos de tratamiento también llevan «de ejemplo» (no solo el costo de la valoración, unas líneas antes).
  const reference = `Si después hiciera falta tratamiento, como referencia${pricesAreExamples(config) ? ' (precios de ejemplo)' : ''}:`;
  // Igual que la landing: la duración solo si el doctor la confirmó, y «Incluye» lleva «por confirmar» hasta que lo apruebe.
  const head = type.durationConfirmed ? `*${type.name}* · ${type.durationMin} min` : `*${type.name}*`;
  const includesHead = type.includesConfirmed === true ? 'Incluye:' : 'Incluye (por confirmar con el doctor):';
  return joinBlocks(
    [head, includesHead, ...(type.includes || []).map((i) => `• ${i}`), `Costo: ${priceLabel(config, type)}`],
    services.length ? [reference, ...services.map(serviceLine)] : [],
    disclaimer(config),
  );
}

export const slotReply = (start) => `${capitalize(fmtDateLong(start))}, ${fmtTime(start)}`;

export function slotsBody(slots, sede, { priority, reschedule }) {
  const intro = reschedule ? COPY.slotsReschedule(sede.name) : priority ? COPY.slotsPriority(sede.name) : COPY.slotsStandard(sede.name);
  return [intro, ...slots.map((s, i) => `${i + 1}. ${fmtDateLong(s.start)}, ${fmtTime(s.start)}`)].join('\n');
}

/**
 * Resumen final antes de confirmar.
 * @param {{ vars?: object|Function }} data vars: variables para las frases editables (reviewPolicy, reviewQuestion).
 */
export function reviewText(config, { answers, contact, slot, needsApproval, patientName, vars = {} }) {
  const type = getType(config, slot.typeId);
  const sede = getSede(config, slot.sedeId);
  const age = answers.edad != null && answers.edad !== '' ? ` (${pluralize(Number(answers.edad), 'año')})` : '';
  const who = contact.relation && contact.relation !== 'Paciente' ? ` (${contact.relation})` : '';
  return joinBlocks(
    COPY.reviewIntro,
    [
      `*Paciente:* ${patientName || 'por confirmar'}${age}`,
      `*Cita:* ${type?.name || 'Valoración'}${type?.durationConfirmed ? ` (${type.durationMin} min)` : ''}`,
      `*Sede:* ${sede?.name || ''}${sede?.address ? ` — ${sede.address}` : ''}`,
      `*Fecha:* ${slotReply(slot.start)}`,
      type ? `*Costo:* ${priceLabel(config, type)}` : '',
      `*A nombre de:* ${contact.name}${who}`,
    ],
    [needsApproval ? COPY.reviewApproval : '', botCopy(config, 'reviewPolicy', vars), botCopy(config, 'reviewQuestion', vars)],
  );
}

/**
 * Ficha de la cita para reenviar a la familia ("Fecha: …", "Sede: …"). Sin nombre del paciente ni datos de salud
 * (DISENO.md §1.4 regla 7); con las credenciales del doctor, porque el Art. 19 aplica en cualquier medio.
 */
export function shareText(config, vars) {
  return joinBlocks(
    `*Cita con ${config.doctor?.fullName || config.doctor?.displayName || 'el doctor'}*`,
    [
      `*Fecha:* ${[vars.fecha, vars.hora && `a las ${vars.hora}`].filter(Boolean).join(' ')}`,
      `*Sede:* ${vars.sede || ''}`,
      vars.direccion ? `*Dirección:* ${vars.direccion}` : '',
      vars.mapa ? `Mapa: ${vars.mapa}` : '',
    ],
    credentialsLine(config),
  );
}

/** Clínicas aliadas con teléfono (salida "referir" de odontología general). */
export function referClinicsText(config) {
  const clinics = activeSedes(config).filter((s) => s.kind === 'aliada' && s.phone && !s.toConfirm);
  if (!clinics.length) return '';
  // Mismo nombre que en el resto del chat (el de la sede), no la razón social.
  return [COPY.referClinics, ...clinics.map((s) => `• ${s.name} · ${s.city} · Tel. ${fmtPhone(s.phone)}`)].join('\n');
}
