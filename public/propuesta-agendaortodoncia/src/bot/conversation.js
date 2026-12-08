// Motor conversacional del bot de WhatsApp. Usa EXACTAMENTE el mismo motor que la landing:
//   flow (preguntas, fases, consentimiento antes de lo sensible) · evaluateLead (scoring + rutas + modificadores)
//   availability (horarios reales con cupos) · templates (plantillas de config.messaging).
// Puro: sin DOM ni vendor (se prueba en Node). Toda la lectura de config y datos pasa por env.getState()
// y toda escritura por env.actions (las acciones del store).
//
// env = { getState, now: Date, actions: { createLead, updateLead, addLeadNote, createAppointment,
//         confirmAppointment, approveAppointment } }
// respond(conv, input, env) nunca muta `conv`: trabaja sobre una copia (draft) y la devuelve.
// Las frases editables (config.messaging.botTexts) se leen con txt()/botCopy(): config primero, COPY de respaldo.
import {
  nextQuestion, questionByKey, questionText, questionHelp, pruneAnswers, selectedOptions, evaluateLead, initialLeadStatus,
  buildLead, suggestThree, slotsFor, isSlotAvailable, getSede, getType, defaultTypeId,
  templatesByTrigger, renderTemplate, templateVars, observationRecontact, botMenuAction,
  fmtDateLong, fmtDateShort, fmtTime, capitalize, pluralize, asArray, hasValue, byId, toDate, uid,
  RESERVED_KEYS,
} from '../engine/index.js';
import {
  draft, say, hear, note, ask, reprompt, promptOptions, button, list, pagedList, optionRow, fitsButtons,
  templateButtons, MORE_ID, PREV_ID, MAX_BUTTONS, MAX_BUTTON_CHARS, MAX_FOOTER_CHARS, MAX_LIST_ROWS,
} from './chat.js';
import {
  COPY, joinBlocks, welcomeText, afterHoursText, isAfterHours, missedCallText, handoffText, privacyText, privacyParts, privacyLink, pricesText,
  sedeRowHint, activeSedes, publishedSedeOptions, sedesText, locationText, partnerIntroText, expectationsText, slotReply, slotsBody,
  reviewText, referClinicsText, disclaimer, botCopy, hoursText, shareText, faqAnswerText,
} from './copy.js';
import { clean, detectIntent, isCommand, isYes, isNo, isDone, matchOption, matchFaq, buttonIntent } from './intents.js';
import { resolveScenario, DEFAULT_SCENARIO } from './scenarios.js';
import { beginSim, continueSim, stopSim, findAppointment, CONFIRMED } from './reminders.js';
import { beginFollowUp, stopFollowUp, followUpRunning } from './followup.js';

export const CONV_VERSION = 1;

/** Tipos de mensaje activo que forman parte de un flujo (tras una duda, se vuelve a preguntar). */
const FLOW_TYPES = new Set(['question', 'multi_more', 'slots', 'change_sede', 'contact', 'review', 'orient', 'observe']);
/** Estados del lead que el bot puede recalcular mientras no hay cita (los demás los decide el consultorio). */
const BOT_OWNED_STATUSES = new Set(['nuevo', 'nutrir', 'observacion', 'urgente', 'referido']);
const ACTIVE_APPOINTMENT = new Set(['pendiente', 'por_aprobar', 'confirmada']);
const MENU_LIMIT = 5; // síntesis §4.3: menú de máximo 5 opciones
const MORE_SLOTS_PAGE = 7;
// privacy: el aviso se acepta con un botón ("Acepto el aviso"); nada se da por aceptado por solo responder.
const CONTACT_STEPS = ['name', 'patient', 'relation', 'privacy', 'marketing'];
const PRIVACY_KEY = 'aviso_simplificado';

// Ids de filas especiales en la lista de horarios
const SLOT_PREFIX = 'slot:';
const SLOTS_MORE = '__slots_more';
const CHANGE_SEDE = '__sede';
const WAITLIST = '__waitlist';
const HUMAN_ROW = '__human';

const BUTTON_LABELS = {
  agendar: COPY.btnBook,
  precios: COPY.btnPrices,
  sedes: COPY.btnSedes,
  humano: COPY.btnHuman,
  menu: COPY.btnMenu,
  location: COPY.btnLocation,
};

const cfgOf = (env) => env.getState().config;

// ---------------------------------------------------------------------------
// Estado

function simulatedPhone() {
  return `618 555 ${Math.floor(Math.random() * 9000) + 1000}`;
}

function newConversation(scenario, env, sedeParam) {
  return {
    version: CONV_VERSION,
    id: uid('chat'),
    scenarioId: scenario.id,
    sedeParam: sedeParam || null,
    partnerSedeId: scenario.sede?.id || null,
    channel: scenario.channel || 'whatsapp',
    source: scenario.source || '',
    note: scenario.note || '',
    phone: simulatedPhone(),
    profileName: scenario.profileName || '',
    startedAt: toDate(env.now).toISOString(),
    firstResponseSec: 3,
    welcomed: true,
    answers: { ...(scenario.preset || {}) },
    ctx: { completed: false, priceOnly: false, slotChosen: false },
    contact: { name: '', patientName: null, relation: '', marketing: null, privacy: false },
    optOutAt: null,
    entryPoint: scenario.referral ? 'ctwa' : null,
    messages: [],
    awaiting: null,
    activePromptId: null,
    lastPrompt: null,
    offer: null,
    slot: null,
    leadId: null,
    ownsLead: true,
    appointmentId: null,
    booked: false,
    expectationsSent: false,
    said: [],
    handoff: false,
    intent: null,
    sim: null,
    clock: null,
    syncKey: null,
    followUp: null,
  };
}

const contactName = (c) => c.contact.name || c.profileName || '';
const isSelf = (c) => c.answers[RESERVED_KEYS.who] === 'yo';

function patientName(c) {
  if (c.contact.patientName) return c.contact.patientName;
  return isSelf(c) ? contactName(c) : '';
}

/** Evaluación actual con el mismo contexto que usará el store al crear el lead. */
export function evaluateConversation(conv, env) {
  const { config, appointments } = env.getState();
  return evaluateLead(config, conv.answers, { ...conv.ctx, now: env.now, appointments });
}

/** Datos para createLead (los mismos campos que arma la landing). */
export function leadInput(conv) {
  const name = contactName(conv);
  return {
    answers: { ...conv.answers },
    channel: conv.channel,
    source: conv.source || undefined,
    ctx: { completed: Boolean(conv.ctx.completed), priceOnly: Boolean(conv.ctx.priceOnly), slotChosen: Boolean(conv.ctx.slotChosen) },
    contact: { name, whatsapp: conv.phone, relation: conv.contact.relation || (isSelf(conv) ? 'Paciente' : '') },
    patient: { name: patientName(conv) },
    consents: {
      privacy: Boolean(conv.contact.privacy),
      marketing: Boolean(conv.contact.marketing) && !conv.optOutAt,
      method: 'boton_whatsapp',
      optOutAt: conv.optOutAt || null,
    },
    flags: { expectationsSent: Boolean(conv.expectationsSent) },
    notes: [conv.note, conv.entryPoint === 'ctwa' ? 'Entrada: anuncio Click-to-WhatsApp (ventana gratuita 7 días, por confirmar con el BSP).' : '']
      .filter(Boolean)
      .join(' · '),
    firstResponseSec: conv.firstResponseSec,
  };
}

/** Lead "borrador" (sin guardar) para el panel en vivo antes de que exista en el store. */
export function previewLead(conv, { config, appointments, leads }, now = new Date()) {
  return buildLead(config, leadInput(conv), { now, appointments, leads });
}

export function activeAppointment(conv, env) {
  const appt = findAppointment(env, conv.appointmentId);
  return appt && ACTIVE_APPOINTMENT.has(appt.status) ? appt : null;
}

/** Sedes para "ubicación": la de la cita, la elegida o todas las activas. */
export function locationSedeIds(conv, env) {
  const config = cfgOf(env);
  const appt = activeAppointment(conv, env);
  if (appt) return [appt.sedeId];
  const sede = getSede(config, conv.answers[RESERVED_KEYS.sede]);
  return sede ? [sede.id] : activeSedes(config).map((s) => s.id);
}

const syncKey = (c) => JSON.stringify([c.answers, c.ctx, c.contact, c.expectationsSent]);

/**
 * «Ver aviso»: lleva al aviso integral. Si el aviso simplificado ya se mostró en esta conversación no se repite;
 * si no, va el simplificado y después el enlace al integral.
 */
function sayPrivacyNotice(c, env) {
  const config = cfgOf(env);
  const more = COPY.privacyMore(privacyLink(config, env));
  if (c.said.includes(PRIVACY_KEY)) return say(c, env, more);
  sayPrivacy(c, env);
  // El simplificado ya trae el enlace al integral; solo se agrega si la config no lo incluye.
  return privacyText(config, env).includes(privacyLink(config, env)) ? null : say(c, env, more);
}

/** Aviso de privacidad simplificado una sola vez por conversación, en dos globos cortos (con el enlace al integral). */
function sayPrivacy(c, env) {
  if (c.said.includes(PRIVACY_KEY)) return;
  const parts = privacyParts(cfgOf(env), env);
  if (!parts.length) return;
  c.said = [...c.said, PRIVACY_KEY];
  for (const part of parts) say(c, env, part);
}

/**
 * Después de responder una duda a media conversación: «¿Seguimos con su valoración?» y la pregunta pendiente en
 * corto, con los mismos botones o lista (sin repetir textos largos como el del consentimiento de salud).
 */
function resumeFlow(c, env) {
  const prompt = c.lastPrompt;
  if (!prompt) return null;
  const { awaiting, text, ...content } = prompt;
  const config = cfgOf(env);
  const q = awaiting?.type === 'question' ? questionByKey(config, awaiting.key) : null;
  const short = q ? questionText(q, c.answers, config) : String(text || '').length <= 160 ? text : '';
  return ask(c, env, joinBlocks(txt(c, env, 'resumeFlow'), short), content, awaiting);
}

function sayOnce(c, env, key, text) {
  if (!text || c.said.includes(key)) return;
  c.said = [...c.said, key];
  say(c, env, text);
}

function remember(c, text, label) {
  c.intent = { text, label, at: c.clock };
}

/**
 * Variables para las frases editables ({{tutor}}, {{paciente}}, {{sede}}, {{fecha}}, {{hora}}, {{doctor}}...).
 * Devuelve una función: botCopy solo la llama si la frase usa variables.
 */
function copyVars(c, env) {
  return () => {
    const { config, leads, appointments } = env.getState();
    const stored = c.leadId ? byId(leads, c.leadId) : null;
    const lead = stored || {
      contact: { name: contactName(c) },
      patient: { name: patientName(c) },
      sedeId: getSede(config, c.answers[RESERVED_KEYS.sede])?.id || null,
    };
    return templateVars(config, { lead, appointment: activeAppointment(c, env), now: toDate(c.clock || env.now), appointments });
  };
}

/** Frase del bot: la de config.messaging.botTexts[key] si el doctor la escribió; si no, la de COPY. */
const txt = (c, env, key) => botCopy(cfgOf(env), key, copyVars(c, env));

// ---------------------------------------------------------------------------
// Inicio

/**
 * Nueva conversación para un escenario de entrada.
 * @param {string} scenarioId anuncio | instagram | aliada | llamada | recordatorios
 * @param {{ sedeId?: string }} opts sede aliada para el escenario "aliada" (?sede=)
 */
export function startConversation(scenarioId, env, { sedeId } = {}) {
  if (scenarioId === 'recordatorios') return startRemindersDemo(env);
  return startChat(scenarioId, env, { sedeId });
}

function startChat(scenarioId, env, { sedeId, keepScenarioId } = {}) {
  const config = cfgOf(env);
  const scenario = resolveScenario(scenarioId, config, { sedeId });
  const c = newConversation(scenario, env, sedeId);
  if (keepScenarioId) c.scenarioId = keepScenarioId;
  note(c, env, COPY.businessNotice, { icon: 'lock' });

  if (scenario.id === 'llamada') {
    // Respuesta automática a la llamada perdida: corta y con una sola pregunta. El aviso va al primer toque.
    c.welcomed = false;
    note(c, env, COPY.missedCall(fmtTime(env.now)), { icon: 'phone' });
    if (isAfterHours(config, env)) note(c, env, COPY.afterHoursDemo, { tone: 'sim', icon: 'clock' });
    const q = questionByKey(config, RESERVED_KEYS.who);
    if (q) askQuestion(c, env, q, { text: missedCallText(config, env), footer: COPY.privacyFooter });
    else say(c, env, missedCallText(config, env));
    return c;
  }

  if (scenario.firstMessage) hear(c, env, scenario.firstMessage, scenario.referral ? { referral: scenario.referral } : {});
  if (scenario.referral) note(c, env, COPY.ctwaWindow, { tone: 'sim', icon: 'zap' });
  say(c, env, joinBlocks(welcomeText(config, env), disclaimer(config)));
  say(c, env, afterHoursText(config, env));
  if (isAfterHours(config, env)) note(c, env, COPY.afterHoursDemo, { tone: 'sim', icon: 'clock' });
  if (scenario.sede) say(c, env, partnerIntroText(config, env, scenario.sede));
  showMenu(c, env);
  return c;
}

/** Cita activa de la demo para simular recordatorios: primero WhatsApp, luego pendientes, luego la más próxima. */
function pendingDemoAppointment(state, now) {
  const leads = new Map(state.leads.map((l) => [l.id, l]));
  const rank = (a) => [
    leads.get(a.leadId)?.channel === 'whatsapp' ? 0 : 1,
    a.status === 'pendiente' ? 0 : 1,
    toDate(a.start).getTime(),
  ];
  const candidates = state.appointments.filter(
    (a) => ['pendiente', 'por_aprobar'].includes(a.status) && leads.has(a.leadId) && toDate(a.start) > toDate(now),
  );
  candidates.sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2];
  });
  return candidates[0] || null;
}

function startRemindersDemo(env) {
  const state = env.getState();
  const appt = pendingDemoAppointment(state, env.now);
  if (!appt) {
    const c = startChat(DEFAULT_SCENARIO, env, { keepScenarioId: 'recordatorios' });
    note(c, env, COPY.noPendingAppointments, { tone: 'sim' });
    return c;
  }
  const lead = byId(state.leads, appt.leadId);
  const c = newConversation(resolveScenario('recordatorios', state.config), env, null);
  Object.assign(c, {
    channel: lead.channel,
    source: lead.source,
    phone: lead.contact?.whatsapp || c.phone,
    profileName: lead.contact?.name || '',
    answers: { ...lead.answers },
    ctx: { completed: true, priceOnly: false, ...(lead.ctx || {}), slotChosen: true },
    contact: {
      name: lead.contact?.name || '',
      patientName: lead.patient?.name || '',
      relation: lead.contact?.relation || '',
      marketing: Boolean(lead.consents?.marketing),
      privacy: Boolean(lead.consents?.privacy),
    },
    optOutAt: lead.consents?.optOutAt || null,
    leadId: lead.id,
    ownsLead: false,
    appointmentId: appt.id,
    booked: true,
    expectationsSent: Boolean(lead.flags?.expectationsSent),
    firstResponseSec: lead.firstResponseSec ?? null,
  });
  const at = appt.createdAt || lead.createdAt;
  note(c, env, COPY.businessNotice, { icon: 'lock', at });
  showBookingTemplate(c, env, appt, { at });
  note(c, env, COPY.remindersDemoIntro(lead.contact?.name || 'paciente'), { tone: 'sim' });
  return beginSim(c, env, appt);
}

// ---------------------------------------------------------------------------
// Entrada del paciente

/**
 * Procesa lo que hace el paciente.
 * @param {{ kind: 'choice', messageId: string, option: { id, label, reply? } } | { kind: 'text', text: string }} input
 * @returns {object} conversación nueva (o la misma si no hubo cambio)
 */
export function respond(conv, input, env) {
  if (!conv || !input) return conv;
  if (input.kind === 'choice') {
    if (!input.option || input.messageId !== conv.activePromptId) return conv;
    const c = draft(conv);
    hear(c, env, input.option.reply || input.option.label);
    // Cualquier respuesta detiene el seguimiento por abandono (no se le vuelve a escribir).
    if (followUpRunning(c)) stopFollowUp(c, env, 'respondido');
    handleChoice(c, env, String(input.option.id), input.option);
    return finish(c, env);
  }
  const text = String(input.text || '').trim();
  if (!text) return conv;
  const c = draft(conv);
  hear(c, env, text);
  if (followUpRunning(c)) stopFollowUp(c, env, detectIntent(clean(text)) === 'optout' ? 'baja' : 'respondido');
  handleText(c, env, text);
  return finish(c, env);
}

/** Si el lead ya existe, el store refleja las respuestas nuevas (la app del doctor ve lo mismo que el chat). */
function finish(c, env) {
  if (c.leadId && c.ownsLead && syncKey(c) !== c.syncKey) upsertLead(c, env);
  return c;
}

function handleChoice(c, env, id, option = {}) {
  if (id === HUMAN_ROW) return startHandoff(c, env);
  switch (c.awaiting?.type) {
    case 'question':
      return answerQuestion(c, env, id);
    case 'multi_more':
      return multiMoreChoice(c, env, id);
    case 'slots':
      return slotsChoice(c, env, id);
    case 'change_sede':
      return changeSedeChoice(c, env, id);
    case 'contact':
      return contactChoice(c, env, id);
    case 'review':
      return reviewChoice(c, env, id);
    case 'orient':
      return orientChoice(c, env, id, option);
    case 'observe':
      return observeChoice(c, env, id, option);
    case 'booked':
    case 'reminder':
      return templateChoice(c, env, id, option);
    case 'followup':
      return followUpChoice(c, env, id, option);
    case 'menu':
      return menuChoice(c, env, id, option);
    case 'handoff':
      return id === 'menu' ? showMenu(c, env) : c;
    default:
      return runAction(c, env, id, option);
  }
}

/** Texto libre: opción del mensaje activo → respuesta escrita → intención global → FAQ → no entendido. */
function handleText(c, env, raw) {
  const config = cfgOf(env);
  const t = clean(raw);
  const intent = detectIntent(t);
  const awaiting = c.awaiting || {};

  if (c.handoff) {
    if (intent === 'menu') return showMenu(c, env);
    note(c, env, txt(c, env, 'humanWillReply'), { tone: 'sim' });
    if (c.leadId) env.actions.addLeadNote(c.leadId, COPY.notePatientMessage(raw));
    return c;
  }

  if (!isCommand(t, intent)) {
    const option = pickFromPrompt(c, t);
    if (option) {
      remember(c, raw, `Opción del mensaje: ${option.label}`);
      return handleChoice(c, env, String(option.id), option);
    }
    if (takesTextAnswer(c, env, t, intent)) {
      remember(c, raw, 'Respuesta escrita a la pregunta');
      return handleTextAnswer(c, env, raw, t);
    }
  }

  switch (intent) {
    case 'optout':
      remember(c, raw, 'BAJA');
      return optOut(c, env);
    case 'datos':
      remember(c, raw, 'Mis datos (ARCO)');
      return showDataRights(c, env);
    case 'human':
      remember(c, raw, 'Hablar con una persona');
      return startHandoff(c, env);
    case 'menu':
      remember(c, raw, 'Menú');
      return showMenu(c, env);
    case 'location':
      remember(c, raw, 'Ubicación');
      return showLocation(c, env);
    case 'prices':
      remember(c, raw, 'Precios y pagos');
      return showPrices(c, env);
    default:
      break;
  }
  const faq = matchFaq(t, config.landing?.faqs);
  if (faq) {
    remember(c, raw, `Pregunta frecuente: ${faq.q}`);
    say(c, env, faqAnswerText(config, faq.a));
    return afterInfo(c, env, 'faq');
  }
  if (intent === 'book') {
    remember(c, raw, 'Agendar');
    if (FLOW_TYPES.has(awaiting.type)) {
      say(c, env, COPY.bookingInProgress);
      return reprompt(c, env);
    }
    return startBooking(c, env);
  }
  if (intent === 'greeting') {
    remember(c, raw, 'Saludo');
    say(c, env, txt(c, env, 'greeting'));
    return afterInfo(c, env, 'greeting');
  }
  if (intent === 'thanks') {
    remember(c, raw, 'Agradecimiento');
    say(c, env, txt(c, env, 'thanks'));
    return c;
  }
  remember(c, raw, 'No reconocido');
  say(c, env, txt(c, env, 'notUnderstood'));
  return afterInfo(c, env, 'fallback');
}

/**
 * ¿El texto es la respuesta a la pregunta abierta? Una edad debe traer números y un nombre no es "precio"
 * ni "ubicación": en esos casos manda la intención y luego se vuelve a preguntar.
 */
function takesTextAnswer(c, env, t, intent) {
  const awaiting = c.awaiting || {};
  if (!awaiting.expectsText) return false;
  if (!intent) return true;
  if (awaiting.type === 'contact') return false;
  const q = questionByKey(cfgOf(env), awaiting.key);
  return q?.type === 'number' ? /\d/.test(t) : true;
}

/** ¿El texto corresponde a una opción del mensaje activo? ("sí", "no", "es todo", el texto o el número). */
function pickFromPrompt(c, t) {
  const awaiting = c.awaiting;
  if (!awaiting || !c.lastPrompt) return null;
  const options = promptOptions(c.lastPrompt);
  const byKey = (id) => options.find((o) => o.id === id) || { id, label: id };
  if (awaiting.yes && isYes(t)) return byKey(awaiting.yes);
  if (awaiting.no && isNo(t)) return byKey(awaiting.no);
  if (awaiting.done && isDone(t)) return byKey(awaiting.done);
  return matchOption(t, options, { strict: Boolean(awaiting.expectsText) });
}

// ---------------------------------------------------------------------------
// Menú e información

/** Acciones de la sección "Privacidad" del menú (siempre visibles, aparte de las 5 principales). */
const PRIVACY_ACTIONS = new Set(['datos', 'baja']);

/**
 * Menú principal (config.messaging.botMenu). Cada opción ejecuta su `action` (botMenuAction: la explícita, la de su
 * id o, si no se reconoce, 'humano'). Las acciones quedan guardadas en el mensaje: si el doctor cambia el menú
 * mientras tanto, el menú que el paciente tiene a la vista sigue haciendo lo que decía.
 */
function showMenu(c, env, text) {
  c.handoff = false;
  const configured = (cfgOf(env).messaging?.botMenu || []).filter((m) => m && String(m.label || '').trim());
  const withBook = configured.some((m) => botMenuAction(m) === 'agendar')
    ? configured
    : [{ id: 'agendar', label: COPY.btnBook, action: 'agendar' }, ...configured];
  const seen = new Set();
  const items = withBook.map((m, i) => {
    const base = String(m.id ?? `opcion_${i}`);
    const id = seen.has(base) ? `${base}_${i}` : base;
    seen.add(id);
    return { id, label: String(m.label).trim(), description: m.hint || '', action: botMenuAction(m) };
  });
  const actions = Object.fromEntries(items.map((m) => [m.id, m.action]));
  const toRow = ({ id, label, description }) => ({ id, label, description });
  // Máximo 5 opciones principales; "Mis datos (ARCO)" y BAJA van aparte en su propia sección para que siempre se vean.
  const rows = items.filter((m) => !PRIVACY_ACTIONS.has(m.action)).slice(0, MENU_LIMIT).map(toRow);
  const privacy = items.filter((m) => PRIVACY_ACTIONS.has(m.action)).map(toRow);
  const sections = [{ title: privacy.length ? COPY.menuTitle : null, rows }, ...(privacy.length ? [{ title: COPY.menuPrivacy, rows: privacy }] : [])];
  const yes = items.find((m) => m.action === 'agendar')?.id || 'agendar';
  return ask(c, env, text || txt(c, env, 'menuBody'), { list: list(COPY.menuButton, sections, COPY.menuTitle) }, { type: 'menu', yes, actions });
}

/** Opción del menú: ejecuta su acción configurada (una opción personalizada sin acción pasa con una persona). */
function menuChoice(c, env, id, option) {
  const shown = c.awaiting?.actions || {};
  const configured = (cfgOf(env).messaging?.botMenu || []).find((m) => m && String(m.id) === id);
  const action = shown[id] || botMenuAction(configured || { id });
  // Opción personalizada sin acción propia: pasa con una persona y la ficha dice qué eligió.
  if (action === 'humano' && configured && configured.action !== 'humano' && configured.id !== 'humano') {
    return startHandoff(c, env, { note: COPY.noteMenuOption(option?.label || configured.label) });
  }
  return runAction(c, env, action, option);
}

/** Acciones del menú y de los botones "¿Qué le gustaría hacer ahora?". */
function runAction(c, env, id, option) {
  switch (id) {
    case 'agendar':
    case 'book':
      return startBooking(c, env);
    case 'precios':
    case 'prices':
      return showPrices(c, env);
    case 'sedes':
      return showSedes(c, env);
    case 'paciente':
      return startPatient(c, env);
    case 'humano':
    case 'human':
      return startHandoff(c, env);
    case 'menu':
      return showMenu(c, env);
    case 'location':
      return showLocation(c, env);
    case 'datos':
      return showDataRights(c, env);
    case 'baja':
      return optOut(c, env);
    default: {
      // Opción editada por el doctor (plantilla o menú antiguo): se interpreta por su texto. Si no se reconoce,
      // pasa con una persona: el bot nunca dice "no entendí" a un botón que él mismo ofreció.
      const intent = option?.label ? buttonIntent(option.label) : null;
      if (intent && intent !== id) return runAction(c, env, intent, null);
      return startHandoff(c, env, option?.label ? { note: COPY.noteMenuOption(option.label) } : {});
    }
  }
}

function showPrices(c, env) {
  const config = cfgOf(env);
  const { segment } = evaluateConversation(c, env);
  say(c, env, pricesText(config, segment));
  if (!c.ctx.completed) c.ctx.priceOnly = true;
  return afterInfo(c, env, 'precios');
}

function showSedes(c, env) {
  say(c, env, sedesText(cfgOf(env), env));
  return afterInfo(c, env, 'sedes');
}

function showLocation(c, env) {
  say(c, env, locationText(cfgOf(env), locationSedeIds(c, env)));
  return afterInfo(c, env, 'location');
}

/** Después de una respuesta informativa: se retoma la pregunta pendiente o se ofrecen siguientes pasos. */
function afterInfo(c, env, topic) {
  const type = c.awaiting?.type;
  if (FLOW_TYPES.has(type)) return resumeFlow(c, env);
  if (type === 'booked' || type === 'reminder') return c;
  if (topic === 'greeting' || topic === 'fallback') return showMenu(c, env);
  const first = activeAppointment(c, env) ? 'menu' : 'agendar';
  const second = { sedes: 'location', location: 'precios' }[topic] || 'sedes';
  const ids = [first, second, 'humano'];
  return ask(
    c,
    env,
    txt(c, env, 'whatNext'),
    { buttons: ids.map((id) => button(id, BUTTON_LABELS[id])) },
    { type: 'info', yes: first === 'agendar' ? 'agendar' : undefined },
  );
}

function endPrompt(c, env, ids) {
  const buttons = ids.slice(0, MAX_BUTTONS).map((id) => button(id, BUTTON_LABELS[id]));
  return ask(c, env, txt(c, env, 'anythingElse'), { buttons }, { type: 'end', yes: ids.includes('agendar') ? 'agendar' : undefined });
}

// ---------------------------------------------------------------------------
// Perfilado (mismas preguntas que la landing, en botones y listas)

function startBooking(c, env) {
  if (activeAppointment(c, env)) return askAlreadyBooked(c, env);
  if (c.slot) return askNextClosing(c, env);
  if (c.ctx.completed) return showResult(c, env);
  return askNextProfile(c, env);
}

function askAlreadyBooked(c, env) {
  const buttons = [button('reschedule', COPY.btnReschedule), button('location', COPY.btnLocation), button('menu', COPY.btnMenu)];
  return ask(c, env, txt(c, env, 'alreadyBooked'), { buttons }, { type: 'booked' });
}

/** "Ya soy paciente": fija la respuesta de ¿para quién? y sigue con la ruta de control. */
function startPatient(c, env) {
  if (activeAppointment(c, env)) return askAlreadyBooked(c, env);
  const config = cfgOf(env);
  const q = questionByKey(config, RESERVED_KEYS.who);
  const option = q?.options?.find((o) => o.segment === 'paciente');
  if (option && c.answers[q.key] !== option.id) {
    c.answers = pruneAnswers(config, { ...c.answers, [q.key]: option.id });
    c.ctx = { ...c.ctx, completed: false, slotChosen: false };
    c.slot = null;
    c.offer = null;
  }
  return startBooking(c, env);
}

function advance(c, env) {
  if (c.slot) return askNextClosing(c, env);
  return askNextProfile(c, env);
}

function askNextProfile(c, env) {
  const config = cfgOf(env);
  const q = nextQuestion(config, c.answers, 'bot', 'perfil');
  // Aviso simplificado antes de pedir datos: al primer toque (llamada perdida) o antes del consentimiento de salud.
  if (!c.welcomed || q?.type === 'consent') {
    c.welcomed = true;
    sayPrivacy(c, env);
  }
  if (q) return askQuestion(c, env, q);
  c.ctx.completed = true;
  return showResult(c, env);
}

/** Texto + pie (WhatsApp: pie de máximo 60 caracteres; si la ayuda es más larga va en el cuerpo). */
function bodyAndFooter(text, help, footer) {
  if (footer) return { text: joinBlocks(text, help), footer };
  if (help && help.length <= MAX_FOOTER_CHARS) return { text, footer: help };
  return { text: joinBlocks(text, help), footer: undefined };
}

function remainingOptions(q, value) {
  const chosen = new Set(asArray(value).map(String));
  return (q.options || []).filter((o) => !chosen.has(String(o.id)) && !(chosen.size && o.exclusive));
}

/** Edades sugeridas en lista según "¿para quién?" (también se puede escribir el número). */
function ageRows(config, answers, q) {
  const who = questionByKey(config, RESERVED_KEYS.who)?.options?.find((o) => o.id === answers[RESERVED_KEYS.who]);
  const ranges = { nino: [2, 11], adolescente: [12, 17] };
  const range = ranges[who?.segment];
  if (!range) return [];
  const from = Math.max(range[0], Number(q.min) || 1);
  const to = Math.min(range[1], Number(q.max) || 99, from + MAX_LIST_ROWS - 1);
  const rows = [];
  for (let n = from; n <= to; n++) rows.push({ id: `edad_${n}`, label: pluralize(n, 'año'), description: '' });
  return rows;
}

function sedeRow(config, env, option) {
  const sede = getSede(config, option.sedeId || option.id);
  const row = optionRow(option);
  return sede ? { ...row, description: sedeRowHint(config, env, sede) } : row;
}

/**
 * Envía una pregunta del flujo. single con ≤3 opciones cortas → botones; si no, lista (paginada si >10).
 * consent → 3 botones; number → lista de edades + texto; text → texto + "Omitir"; multi → lista en ciclo.
 */
function askQuestion(c, env, q, { page = 0, text, footer } = {}) {
  const config = cfgOf(env);
  const awaiting = { type: 'question', key: q.key, page };
  // Mismo texto que la landing según el contexto (p. ej., "¿Qué edad tiene?" si la valoración es para usted).
  const intro = text || questionText(q, c.answers, config);
  const help = text ? '' : questionHelp(q, c.answers, config);

  switch (q.type) {
    case 'consent': {
      const consentText = config.legal?.healthConsentText ? `_${config.legal.healthConsentText}_` : '';
      const buttons = [button('si', COPY.btnConsentYes), button('no', COPY.btnConsentNo), button('aviso', COPY.btnConsentNotice)];
      return ask(c, env, text || joinBlocks(intro, consentText, help), { buttons, footer }, { ...awaiting, yes: 'si', no: 'no' });
    }
    case 'number': {
      const rows = ageRows(config, c.answers, q);
      const content = bodyAndFooter(intro, help, footer || COPY.ageFooter);
      const listMsg = rows.length ? list(COPY.ageButton, [{ title: null, rows }]) : undefined;
      return ask(c, env, content.text, { footer: content.footer, list: listMsg }, { ...awaiting, expectsText: true });
    }
    case 'text': {
      const content = bodyAndFooter(intro, help, footer || COPY.textFooter);
      const buttons = q.required ? undefined : [button('omitir', COPY.btnSkip)];
      return ask(c, env, content.text, { footer: content.footer, buttons }, { ...awaiting, expectsText: true });
    }
    case 'multi': {
      const options = remainingOptions(q, c.answers[q.key]);
      if (!options.length) return advance(c, env);
      const content = bodyAndFooter(intro, help, footer);
      // Si la lista no cabe en una página, la opción exclusiva («Nada en especial») va primero para no esconderla.
      const ordered = options.length > MAX_LIST_ROWS ? [...options].sort((a, b) => Number(Boolean(b.exclusive)) - Number(Boolean(a.exclusive))) : options;
      const listMsg = pagedList(COPY.pickButton, ordered.map(optionRow), page, q.short);
      return ask(c, env, content.text, { footer: content.footer, list: listMsg }, awaiting);
    }
    default: {
      const skip = q.required ? [] : [{ id: 'omitir', label: COPY.skipOptional }];
      const base = q.type === 'sede' ? publishedSedeOptions(config, q.options) : q.options || [];
      const options = [...base, ...skip];
      const content = bodyAndFooter(intro, help, footer);
      if (q.type !== 'sede' && fitsButtons(options)) {
        return ask(c, env, content.text, { footer: content.footer, buttons: options.map((o) => button(o.id, o.label)) }, awaiting);
      }
      const rows = options.map((o) => (q.type === 'sede' ? sedeRow(config, env, o) : optionRow(o)));
      const listMsg = pagedList(q.type === 'sede' ? COPY.sedesButton : COPY.pickButton, rows, page, q.short);
      return ask(c, env, content.text, { footer: content.footer, list: listMsg }, awaiting);
    }
  }
}

function afterAnswer(c, env) {
  c.answers = pruneAnswers(cfgOf(env), c.answers);
  return advance(c, env);
}

function answerQuestion(c, env, id) {
  const config = cfgOf(env);
  const awaiting = c.awaiting;
  const q = questionByKey(config, awaiting.key);
  if (!q) return advance(c, env);
  if (id === MORE_ID || id === PREV_ID) {
    const page = (awaiting.page || 0) + (id === MORE_ID ? 1 : -1);
    return askQuestion(c, env, q, { page, text: c.lastPrompt?.text, footer: c.lastPrompt?.footer });
  }

  switch (q.type) {
    case 'consent':
      if (id === 'aviso') {
        sayPrivacyNotice(c, env);
        return reprompt(c, env);
      }
      c.answers[q.key] = id === 'si';
      return afterAnswer(c, env);
    case 'number': {
      const n = Number(String(id).replace(/^edad_/, ''));
      if (!Number.isFinite(n)) return reprompt(c, env);
      c.answers[q.key] = n;
      return afterAnswer(c, env);
    }
    case 'text':
      c.answers[q.key] = '';
      return afterAnswer(c, env);
    case 'multi': {
      const option = (q.options || []).find((o) => String(o.id) === id);
      if (!option) return reprompt(c, env);
      if (option.exclusive) {
        c.answers[q.key] = [option.id];
        return afterAnswer(c, env);
      }
      const exclusive = new Set((q.options || []).filter((o) => o.exclusive).map((o) => String(o.id)));
      const next = [...asArray(c.answers[q.key]).filter((x) => !exclusive.has(String(x)) && String(x) !== id), option.id];
      c.answers[q.key] = next;
      if (!remainingOptions(q, next).length) return afterAnswer(c, env);
      const labels = selectedOptions(q, next).map((o) => o.label).join(', ');
      const buttons = [button('mas', COPY.btnAddMore), button('listo', COPY.btnThatsAll)];
      return ask(c, env, COPY.multiMore(labels), { buttons }, { type: 'multi_more', key: q.key, yes: 'mas', no: 'listo', done: 'listo' });
    }
    default: {
      if (id === 'omitir' && !q.required) {
        c.answers[q.key] = '';
        return afterAnswer(c, env);
      }
      const pool = q.type === 'sede' ? publishedSedeOptions(config, q.options) : q.options || [];
      const option = pool.find((o) => String(o.id) === id);
      if (!option) return reprompt(c, env);
      c.answers[q.key] = option.id;
      return afterAnswer(c, env);
    }
  }
}

function multiMoreChoice(c, env, id) {
  const q = questionByKey(cfgOf(env), c.awaiting.key);
  if (id === 'mas' && q) return askQuestion(c, env, q, { text: COPY.multiAgain });
  return afterAnswer(c, env);
}

/** Respuesta escrita (edad, texto libre o datos de contacto). */
function handleTextAnswer(c, env, raw, t) {
  const awaiting = c.awaiting;
  if (awaiting.type === 'contact') return contactText(c, env, raw);
  const q = questionByKey(cfgOf(env), awaiting.key);
  if (!q) return reprompt(c, env);
  if (q.type === 'number') {
    const n = Number((t.match(/\d{1,3}/) || [])[0]);
    const min = Number(q.min ?? 0);
    const max = Number(q.max ?? 120);
    if (!Number.isFinite(n) || n < min || n > max) {
      say(c, env, COPY.ageInvalid);
      return c;
    }
    c.answers[q.key] = n;
    return afterAnswer(c, env);
  }
  c.answers[q.key] = raw.trim().slice(0, 300);
  return afterAnswer(c, env);
}

// ---------------------------------------------------------------------------
// Resultado: la ruta decide qué ofrecer (síntesis §5.4)

function showResult(c, env) {
  const config = cfgOf(env);
  const { route } = evaluateConversation(c, env);
  switch (route.action.type) {
    case 'urgent':
      say(c, env, route.message);
      upsertLead(c, env, { note: COPY.noteUrgent });
      note(c, env, COPY.urgentAlert, { tone: 'sim', icon: 'bell' });
      return endPrompt(c, env, ['humano', 'menu']);
    case 'refer':
      say(c, env, route.message);
      say(c, env, referClinicsText(config));
      upsertLead(c, env);
      return endPrompt(c, env, ['humano', 'menu']);
    case 'orient':
      say(c, env, route.message);
      upsertLead(c, env);
      return askOrient(c, env);
    case 'observe': {
      say(c, env, route.message);
      upsertLead(c, env);
      const buttons = [button('observe_book', COPY.btnObserveBook), button('observe_later', COPY.btnObserveLater), button('menu', COPY.btnMenu)];
      return ask(c, env, COPY.observeAsk, { buttons }, { type: 'observe' });
    }
    case 'control':
      say(c, env, route.message);
      return offerSlots(c, env);
    default:
      say(c, env, route.message);
      return proceedToSlots(c, env);
  }
}

/** Expectativas (qué incluye, costo, rango y mensualidad, "orienta, no diagnostica") + avisos de modificadores. */
function proceedToSlots(c, env) {
  const config = cfgOf(env);
  const { route, segment } = evaluateConversation(c, env);
  const typeId = route.action.appointmentTypeId || defaultTypeId(config);
  if (!c.expectationsSent) {
    say(c, env, expectationsText(config, typeId, segment));
    c.expectationsSent = true;
  }
  for (const m of route.modifiers || []) {
    if (m.id !== 'M1') sayOnce(c, env, m.id, m.message);
  }
  return offerSlots(c, env);
}

function defaultSedeId(config) {
  const active = activeSedes(config);
  return (active.find((s) => s.kind === 'propia') || active[0])?.id || null;
}

/** Horarios según la ruta: tipo de cita, prioridad y, con M1, sede alternativa + lista de espera. */
function offerSlots(c, env) {
  const config = cfgOf(env);
  const { route, score } = evaluateConversation(c, env);
  const typeId = route.action.appointmentTypeId || defaultTypeId(config);
  const priority = Boolean(route.action.priority) || score.tier === 'prioridad';
  const m1 = (route.modifiers || []).find((m) => m.id === 'M1');
  let sedeId = getSede(config, c.answers[RESERVED_KEYS.sede])?.id || defaultSedeId(config);
  let waitlistSedeId = null;
  if (m1) {
    sayOnce(c, env, `M1:${m1.sedeId}`, m1.message);
    waitlistSedeId = m1.sedeId;
    sedeId = m1.alternativeSedeId || sedeId;
  }
  return proposeSlots(c, env, { sedeId, typeId, priority, waitlistSedeId, reschedule: false });
}

function slotRow(slot, sede) {
  // Mismo número público que la landing; si solo queda la reserva para prioridad, no se anuncia un número.
  const n = slot.remainingStandard;
  const left = n == null ? '' : n > 0 ? ` · quedan ${pluralize(n, 'lugar', 'lugares')}` : ' · espacio reservado';
  return {
    id: `${SLOT_PREFIX}${slot.start}`,
    label: `${capitalize(fmtDateShort(slot.start))} · ${fmtTime(slot.start)}`,
    description: `${sede.name}${left}`,
    reply: slotReply(slot.start),
  };
}

function extraSlotRows(config, offer, { more = true } = {}) {
  const rows = [];
  if (more) rows.push({ id: SLOTS_MORE, label: COPY.rowMoreSlots, description: COPY.rowMoreSlotsHint });
  if (activeSedes(config).length > 1) rows.push({ id: CHANGE_SEDE, label: COPY.rowChangeSede, description: COPY.rowChangeSedeHint });
  const waitlist = getSede(config, offer.waitlistSedeId);
  if (waitlist && config.settings?.waitlistEnabled !== false) {
    rows.push({ id: WAITLIST, label: COPY.rowWaitlist, description: COPY.rowWaitlistHint(waitlist.name) });
  }
  rows.push({ id: HUMAN_ROW, label: COPY.rowHuman, description: '' });
  return rows;
}

/** 3 horarios reales (suggestThree) + otras opciones, en una lista de WhatsApp. */
function proposeSlots(c, env, offer) {
  const { config, appointments } = env.getState();
  const sede = getSede(config, offer.sedeId);
  if (!sede) return askChangeSede(c, env, offer);
  // Al reprogramar, la cita actual no ocupa cupo, pero su mismo horario no se vuelve a ofrecer.
  const slots = suggestThree(config, appointments, {
    sedeId: sede.id, typeId: offer.typeId, priority: offer.priority, now: env.now, excludeAppointmentId: offer.excludeAppointmentId,
    count: offer.currentStart ? 4 : 3,
  })
    .filter((s) => s.start !== offer.currentStart)
    .slice(0, 3);
  const waitlistSedeId = offer.waitlistSedeId || (!slots.length && sede.kind === 'aliada' ? sede.id : null);
  c.offer = { ...offer, waitlistSedeId, suggested: slots.map((s) => s.start), morePage: null };
  if (!slots.length) {
    const rows = extraSlotRows(config, c.offer, { more: false });
    return ask(c, env, COPY.noSlots(sede.name), { list: list(COPY.optionsButton, [{ title: null, rows }]) }, { type: 'slots' });
  }
  const sections = [
    { title: COPY.suggested, rows: slots.map((s) => slotRow(s, sede)) },
    { title: COPY.otherOptions, rows: extraSlotRows(config, c.offer) },
  ];
  return ask(c, env, slotsBody(slots, sede, offer), { list: list(COPY.slotsButton, sections), footer: COPY.slotsFooter }, { type: 'slots' });
}

/** "Ver más horarios": páginas de 7, agrupadas por día (máximo 10 filas por lista). */
function showMoreSlots(c, env) {
  const { config, appointments } = env.getState();
  const offer = c.offer;
  const sede = getSede(config, offer?.sedeId);
  if (!offer || !sede) return startBooking(c, env);
  const page = (offer.morePage ?? -1) + 1;
  const suggested = new Set(offer.suggested || []);
  const all = slotsFor(config, appointments, {
    sedeId: sede.id, typeId: offer.typeId, priority: offer.priority, now: env.now, days: 42, excludeAppointmentId: offer.excludeAppointmentId,
  })
    .filter((s) => !suggested.has(s.start) && s.start !== offer.currentStart);
  const chunk = all.slice(page * MORE_SLOTS_PAGE, (page + 1) * MORE_SLOTS_PAGE);
  if (!chunk.length) {
    const rows = extraSlotRows(config, offer, { more: false });
    return ask(c, env, COPY.noMoreSlots, { list: list(COPY.optionsButton, [{ title: null, rows }]) }, { type: 'slots' });
  }
  c.offer = { ...offer, morePage: page };
  const sections = [];
  for (const slot of chunk) {
    const title = capitalize(fmtDateLong(slot.date));
    let section = sections.find((s) => s.title === title);
    if (!section) sections.push((section = { title, rows: [] }));
    section.rows.push(slotRow(slot, sede));
  }
  const hasMore = all.length > (page + 1) * MORE_SLOTS_PAGE;
  const extras = extraSlotRows(config, offer, { more: hasMore }).slice(0, MAX_LIST_ROWS - chunk.length);
  sections.push({ title: COPY.otherOptions, rows: extras });
  return ask(c, env, COPY.moreSlots(sede.name), { list: list(COPY.slotsButton, sections) }, { type: 'slots' });
}

function slotsChoice(c, env, id) {
  if (id.startsWith(SLOT_PREFIX)) return pickSlot(c, env, id.slice(SLOT_PREFIX.length));
  if (id === SLOTS_MORE) return showMoreSlots(c, env);
  if (id === CHANGE_SEDE) return askChangeSede(c, env, c.offer);
  if (id === WAITLIST) return joinWaitlist(c, env);
  return reprompt(c, env);
}

function pickSlot(c, env, start) {
  const { config, appointments } = env.getState();
  const offer = c.offer;
  if (!offer) return startBooking(c, env);
  const args = { sedeId: offer.sedeId, typeId: offer.typeId, start, priority: offer.priority, now: env.now, excludeAppointmentId: offer.excludeAppointmentId };
  if (!isSlotAvailable(config, appointments, args)) {
    say(c, env, COPY.slotTaken);
    return proposeSlots(c, env, offer);
  }
  c.slot = { start, sedeId: offer.sedeId, typeId: offer.typeId, priority: offer.priority };
  if (offer.reschedule) return rebook(c, env);
  c.ctx.slotChosen = true;
  // La sede de la cita es la sede del lead (perfil 8/8: "sede y fecha compatibles").
  if (c.answers[RESERVED_KEYS.sede] !== offer.sedeId) c.answers[RESERVED_KEYS.sede] = offer.sedeId;
  say(c, env, txt(c, env, 'slotChosenAck'));
  return advance(c, env);
}

function askChangeSede(c, env, offer) {
  const config = cfgOf(env);
  if (offer) c.offer = offer;
  const rows = activeSedes(config).map((s) => ({ id: s.id, label: s.name, description: sedeRowHint(config, env, s) }));
  return ask(c, env, COPY.changeSedeAsk, { list: pagedList(COPY.sedesButton, rows, 0) }, { type: 'change_sede' });
}

function changeSedeChoice(c, env, id) {
  const config = cfgOf(env);
  const sede = getSede(config, id);
  if (!sede) return reprompt(c, env);
  const { route, score } = evaluateConversation(c, env);
  const base = c.offer || {
    typeId: route.action.appointmentTypeId || defaultTypeId(config),
    priority: Boolean(route.action.priority) || score.tier === 'prioridad',
    reschedule: false,
  };
  return proposeSlots(c, env, { ...base, sedeId: sede.id, waitlistSedeId: null });
}

function joinWaitlist(c, env) {
  const config = cfgOf(env);
  const sede = getSede(config, c.offer?.waitlistSedeId);
  if (sede && c.ownsLead) c.answers[RESERVED_KEYS.sede] = sede.id;
  upsertLead(c, env, { note: COPY.noteWaitlist(sede?.name || 'la sede') });
  say(c, env, COPY.waitlistJoined(sede?.name || 'la sede'));
  return endPrompt(c, env, ['humano', 'menu']);
}

function askOrient(c, env) {
  const config = cfgOf(env);
  const home = getSede(config, defaultSedeId(config));
  const rows = [];
  if (home) rows.push({ id: 'book_home', label: COPY.rowBookAt(home.name), description: sedeRowHint(config, env, home) });
  rows.push({ id: 'call', label: COPY.rowCall, description: COPY.rowCallHint });
  rows.push({ id: 'humano', label: COPY.rowHuman, description: '' });
  rows.push({ id: 'menu', label: COPY.btnMenu, description: '' });
  return ask(c, env, txt(c, env, 'whatNext'), { list: list(COPY.optionsButton, [{ title: null, rows }]) }, { type: 'orient' });
}

function orientChoice(c, env, id, option) {
  if (id === 'book_home') {
    const home = defaultSedeId(cfgOf(env));
    if (home) c.answers[RESERVED_KEYS.sede] = home;
    return showResult(c, env);
  }
  if (id === 'call') {
    upsertLead(c, env, { note: COPY.noteCall });
    say(c, env, txt(c, env, 'callRequested'));
    return endPrompt(c, env, ['menu']);
  }
  return runAction(c, env, id, option);
}

function observeChoice(c, env, id, option) {
  if (id === 'observe_book') return proceedToSlots(c, env);
  if (id === 'observe_later') {
    const lead = upsertLead(c, env, { note: COPY.noteObserve });
    const date = observationRecontact(lead || { createdAt: toDate(env.now).toISOString() });
    say(c, env, COPY.observeLater(fmtDateLong(date)));
    return endPrompt(c, env, ['menu']);
  }
  return runAction(c, env, id, option);
}

// ---------------------------------------------------------------------------
// Cierre: cómo nos conoció + contacto (en WhatsApp el número ya se conoce) + resumen

function askNextClosing(c, env) {
  const q = nextQuestion(cfgOf(env), c.answers, 'bot', 'cierre');
  if (!q) return showReview(c, env);
  if (q.type === 'contact') return askContact(c, env, 'name');
  return askQuestion(c, env, q);
}

function askContact(c, env, step) {
  const config = cfgOf(env);
  const q = questionByKey(config, RESERVED_KEYS.contact);
  const awaiting = { type: 'contact', step };
  switch (step) {
    case 'name': {
      if (c.profileName) {
        const label = c.profileName.length <= MAX_BUTTON_CHARS ? c.profileName : COPY.btnUseProfile;
        const buttons = [button('usar', label), button('otro', COPY.btnTypeOther)];
        const help = q ? questionHelp(q, c.answers, config) : '';
        return ask(c, env, joinBlocks(COPY.nameFromProfile(c.profileName), help), { buttons }, { ...awaiting, expectsText: true, yes: 'usar', no: 'otro' });
      }
      return ask(c, env, joinBlocks(q ? questionText(q, c.answers, config) : '', COPY.typeName), {}, { ...awaiting, expectsText: true });
    }
    case 'name_typed':
      return ask(c, env, COPY.typeName, {}, { type: 'contact', step: 'name', expectsText: true });
    case 'patient': {
      const buttons = c.answers[RESERVED_KEYS.who] === 'paciente' ? [button('yo', COPY.btnSelf), button('omitir', COPY.btnSkip)] : [button('omitir', COPY.btnSkip)];
      return ask(c, env, COPY.patientNameAsk, { buttons }, { ...awaiting, expectsText: true });
    }
    case 'relation': {
      const buttons = COPY.relations.slice(0, MAX_BUTTONS).map((r, i) => button(`rel_${i}`, r));
      return ask(c, env, COPY.relationAsk, { buttons }, { ...awaiting, expectsText: true });
    }
    case 'privacy': {
      sayPrivacy(c, env);
      const buttons = [button('acepto', COPY.btnAcceptPrivacy), button('aviso', COPY.btnReadPrivacy), button(HUMAN_ROW, COPY.btnHuman)];
      return ask(c, env, COPY.privacyAsk, { buttons }, { ...awaiting, yes: 'acepto' });
    }
    case 'marketing': {
      const buttons = [button('si', COPY.btnYesMarketing), button('no', COPY.btnNoMarketing)];
      return ask(c, env, config.legal.marketingConsentText, { buttons }, { ...awaiting, yes: 'si', no: 'no' });
    }
    default:
      return commitContact(c, env);
  }
}

function needsContactStep(c, env, step) {
  switch (step) {
    case 'patient':
      return !isSelf(c);
    case 'relation':
      return !isSelf(c) && !c.contact.relation;
    case 'privacy':
      return !c.contact.privacy;
    case 'marketing':
      return Boolean(cfgOf(env).legal?.marketingConsentText) && !c.optOutAt;
    default:
      return false;
  }
}

function nextContactStep(c, env, done) {
  for (const step of CONTACT_STEPS.slice(CONTACT_STEPS.indexOf(done) + 1)) {
    if (needsContactStep(c, env, step)) return askContact(c, env, step);
  }
  return commitContact(c, env);
}

function contactChoice(c, env, id) {
  switch (c.awaiting.step) {
    case 'name':
      if (id === 'usar') {
        c.contact.name = c.profileName;
        return nextContactStep(c, env, 'name');
      }
      return askContact(c, env, 'name_typed');
    case 'patient':
      if (id === 'yo') {
        c.contact.patientName = contactName(c);
        c.contact.relation = 'Paciente';
      } else c.contact.patientName = '';
      return nextContactStep(c, env, 'patient');
    case 'relation':
      c.contact.relation = COPY.relations[Number(String(id).replace('rel_', ''))] || '';
      return nextContactStep(c, env, 'relation');
    case 'privacy':
      if (id === 'aviso') {
        sayPrivacyNotice(c, env);
        return reprompt(c, env);
      }
      if (id !== 'acepto') return reprompt(c, env);
      c.contact.privacy = true;
      say(c, env, COPY.privacyAccepted);
      return nextContactStep(c, env, 'privacy');
    case 'marketing':
      c.contact.marketing = id === 'si';
      return nextContactStep(c, env, 'marketing');
    default:
      return reprompt(c, env);
  }
}

const titleCase = (text) => text.split(' ').map(capitalize).join(' ');

function contactText(c, env, raw) {
  const value = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
  switch (c.awaiting.step) {
    case 'name':
    case 'patient':
      if (!/\p{L}{2,}/u.test(value)) {
        say(c, env, COPY.nameInvalid);
        return c;
      }
      if (c.awaiting.step === 'name') c.contact.name = titleCase(value);
      else c.contact.patientName = titleCase(value);
      return nextContactStep(c, env, c.awaiting.step);
    case 'relation':
      c.contact.relation = capitalize(value);
      return nextContactStep(c, env, 'relation');
    default:
      return reprompt(c, env);
  }
}

function commitContact(c, env) {
  if (!c.contact.relation && isSelf(c)) c.contact.relation = 'Paciente';
  c.answers[RESERVED_KEYS.contact] = {
    name: contactName(c),
    whatsapp: c.phone,
    relation: c.contact.relation || '',
    patientName: patientName(c),
    privacy: Boolean(c.contact.privacy),
    marketing: Boolean(c.contact.marketing) && !c.optOutAt,
  };
  return advance(c, env);
}

function showReview(c, env) {
  const config = cfgOf(env);
  if (!c.slot) return startBooking(c, env);
  const { route } = evaluateConversation(c, env);
  const needsApproval = Boolean(getType(config, c.slot.typeId)?.requiresDoctorApproval) || route.action.type === 'review';
  const text = reviewText(config, {
    answers: c.answers,
    contact: { name: contactName(c), relation: c.contact.relation },
    slot: c.slot,
    needsApproval,
    patientName: patientName(c),
    vars: copyVars(c, env),
  });
  const buttons = [button('confirmar', COPY.btnConfirm), button('cambiar', COPY.btnChangeSlot), button('cancelar', COPY.btnCancel)];
  return ask(c, env, text, { buttons }, { type: 'review', yes: 'confirmar', no: 'cancelar' });
}

function reviewChoice(c, env, id) {
  if (id === 'confirmar') return book(c, env);
  if (id === 'cambiar') {
    c.slot = null;
    return c.offer ? proposeSlots(c, env, { ...c.offer, reschedule: false }) : offerSlots(c, env);
  }
  if (id === 'cancelar') {
    c.slot = null;
    c.ctx.slotChosen = false;
    upsertLead(c, env, { note: COPY.noteDeclined });
    say(c, env, txt(c, env, 'cancelled'));
    return endPrompt(c, env, ['agendar', 'humano', 'menu']);
  }
  return reprompt(c, env);
}

// ---------------------------------------------------------------------------
// Store: lead y cita

function leadPatch(c, env, current) {
  const { config, appointments } = env.getState();
  const input = leadInput(c);
  const age = input.answers[RESERVED_KEYS.age];
  const patch = {
    answers: input.answers,
    ctx: { ...current.ctx, ...input.ctx },
    contact: { ...current.contact, ...input.contact },
    patient: {
      name: input.patient.name || current.patient?.name || '',
      age: hasValue(age) ? Number(age) : current.patient?.age ?? null,
    },
    sedeId: getSede(config, input.answers[RESERVED_KEYS.sede])?.id || current.sedeId,
    consents: {
      ...current.consents,
      privacy: Boolean(current.consents?.privacy || input.consents.privacy),
      health: input.answers[RESERVED_KEYS.healthConsent] === true,
      marketing: input.consents.marketing,
      optOutAt: input.consents.optOutAt || current.consents?.optOutAt || null,
    },
    flags: { ...current.flags, expectationsSent: Boolean(current.flags?.expectationsSent || input.flags.expectationsSent) },
  };
  if (!current.appointmentId && BOT_OWNED_STATUSES.has(current.status)) {
    const evaluation = evaluateLead(config, input.answers, { ...patch.ctx, now: env.now, appointments });
    patch.status = initialLeadStatus(evaluation.route);
  }
  return patch;
}

/** Crea o actualiza el lead de esta conversación. Con un lead de la demo (recordatorios) solo agrega notas. */
function upsertLead(c, env, { note: text } = {}) {
  const { actions } = env;
  if (c.leadId && !c.ownsLead) {
    if (text) actions.addLeadNote(c.leadId, text);
    return byId(env.getState().leads, c.leadId);
  }
  const existing = c.leadId ? byId(env.getState().leads, c.leadId) : null;
  let lead;
  if (existing) {
    lead = actions.updateLead(existing.id, (current) => leadPatch(c, env, current), { note: text }) || existing;
  } else {
    lead = actions.createLead(leadInput(c));
    c.leadId = lead.id;
    c.ownsLead = true;
    if (text) lead = actions.addLeadNote(lead.id, text) || lead;
  }
  c.syncKey = syncKey(c);
  return lead;
}

function book(c, env) {
  if (!c.slot) return startBooking(c, env);
  const lead = upsertLead(c, env);
  const { start, sedeId, typeId, priority } = c.slot;
  const result = env.actions.createAppointment({ leadId: lead.id, sedeId, typeId, start, priority }, { expectationsSent: c.expectationsSent });
  if (!result?.ok) {
    say(c, env, result?.error || COPY.slotTaken);
    c.slot = null;
    return proposeSlots(c, env, { ...c.offer, reschedule: false });
  }
  c.appointmentId = result.appointment.id;
  c.booked = true;
  c.slot = null;
  showBookingTemplate(c, env, result.appointment);
  if (result.appointment.status === 'por_aprobar') say(c, env, txt(c, env, 'pendingApproval'));
  note(c, env, COPY.bookedNote, { tone: 'sim', icon: 'check-circle' });
  return c;
}

/** Plantilla "al agendar" de config.messaging, con sus botones. */
function showBookingTemplate(c, env, appointment, { at } = {}) {
  const { config, leads, appointments } = env.getState();
  const lead = byId(leads, appointment.leadId);
  const template = templatesByTrigger(config, 'on_book')[0];
  const vars = templateVars(config, { lead, appointment, now: toDate(at || env.now), appointments });
  const body = template ? renderTemplate(template.body, vars) : COPY.bookedFallback(vars);
  const buttons = template ? templateButtons(template) : [button('location', COPY.btnLocation), button('reschedule', COPY.btnReschedule)];
  // Recompensa de texto: la ficha de la cita para reenviar a la familia (WhatsApp admite hasta 3 botones).
  const canShare = buttons.length < MAX_BUTTONS && !buttons.some((b) => b.id === 'share');
  const text = canShare ? joinBlocks(body, COPY.shareOffer) : body;
  if (canShare) buttons.push(button('share', COPY.btnShare));
  return ask(c, env, text, { buttons, at }, { type: 'booked' });
}

function startReschedule(c, env) {
  const appt = activeAppointment(c, env);
  if (!appt) return startBooking(c, env);
  return proposeSlots(c, env, {
    sedeId: appt.sedeId, typeId: appt.typeId, priority: Boolean(appt.priority), reschedule: true,
    excludeAppointmentId: appt.id, currentStart: appt.start,
  });
}

/** Reprogramar = nueva cita; el store cancela la anterior del mismo lead. */
function rebook(c, env) {
  const config = cfgOf(env);
  const { start, sedeId, typeId, priority } = c.slot;
  const result = env.actions.createAppointment(
    { leadId: c.leadId, sedeId, typeId, start, priority, excludeAppointmentId: c.offer?.excludeAppointmentId },
    { expectationsSent: true },
  );
  c.slot = null;
  if (!result?.ok) {
    say(c, env, result?.error || COPY.slotTaken);
    return proposeSlots(c, env, c.offer);
  }
  c.appointmentId = result.appointment.id;
  c.booked = true;
  if (c.answers[RESERVED_KEYS.sede] !== sedeId && getSede(config, sedeId)) {
    c.answers[RESERVED_KEYS.sede] = sedeId;
    env.actions.updateLead(c.leadId, (lead) => ({ answers: { ...lead.answers, [RESERVED_KEYS.sede]: sedeId }, sedeId }));
    c.syncKey = syncKey(c);
  }
  say(c, env, txt(c, env, 'rescheduled'));
  showBookingTemplate(c, env, result.appointment);
  if (result.appointment.status === 'por_aprobar') say(c, env, txt(c, env, 'pendingApproval'));
  return c;
}

/** Botones de plantillas (confirmación, recordatorios) y del aviso "ya tiene cita". */
function templateChoice(c, env, id, option) {
  const config = cfgOf(env);
  const intent = buttonIntent(option?.label || '') || id;
  switch (intent) {
    case 'confirm':
      return confirmFromChat(c, env);
    case 'reschedule':
      stopSim(c, env, COPY.simStopped);
      return startReschedule(c, env);
    case 'location': {
      say(c, env, locationText(config, locationSedeIds(c, env)));
      return c;
    }
    case 'share': {
      const appt = activeAppointment(c, env);
      if (!appt) return startBooking(c, env);
      const { config: cfg, leads, appointments } = env.getState();
      const vars = templateVars(cfg, { lead: byId(leads, appt.leadId), appointment: appt, now: toDate(c.clock || env.now), appointments });
      say(c, env, COPY.shareIntro);
      say(c, env, shareText(cfg, vars));
      return c;
    }
    case 'onway':
      say(c, env, txt(c, env, 'onWay'));
      return continueSim(c, env);
    case 'decline':
      stopSim(c, env, COPY.simStopped);
      say(c, env, txt(c, env, 'declined'));
      upsertLead(c, env, { note: COPY.noteDeclined });
      return c;
    default:
      return runAction(c, env, intent, option);
  }
}

/** "Confirmo": la cita pasa a confirmada en el store (y el lead a confirmado). */
function confirmFromChat(c, env) {
  const appt = activeAppointment(c, env);
  if (!appt) return startBooking(c, env);
  if (appt.status === 'por_aprobar') {
    say(c, env, txt(c, env, 'waitApproval'));
    return c;
  }
  if (CONFIRMED.has(appt.status)) {
    say(c, env, txt(c, env, 'alreadyConfirmed'));
    return continueSim(c, env);
  }
  env.actions.confirmAppointment(appt.id, { via: 'WhatsApp' });
  const { config, leads, appointments } = env.getState();
  const updated = byId(appointments, appt.id) || appt;
  const vars = templateVars(config, { lead: byId(leads, updated.leadId), appointment: updated, now: toDate(c.clock || env.now), appointments });
  say(c, env, botCopy(config, 'confirmedThanks', vars));
  return continueSim(c, env);
}

// ---------------------------------------------------------------------------
// Seguimiento por abandono (empezó y no agendó): 1 h, día 2 y día 7; máximo 3 mensajes en 14 días.
// La secuencia la corre followup.js con el plan del motor (followUpPlan); aquí se decide con qué lead.

/** Botones de un mensaje de seguimiento ("Sí, agendar", "Tengo una duda", "Ver fechas", "Precios"...). */
function followUpChoice(c, env, id, option) {
  const intent = buttonIntent(option?.label || '') || id;
  return runAction(c, env, intent, option);
}

/**
 * ¿Se puede simular el abandono? Hay conversación, no hay cita activa (quien agendó no recibe seguimiento),
 * no corre otra simulación y no está hablando con una persona del consultorio.
 */
export function canSimulateFollowUp(conv, env) {
  if (!conv || conv.handoff) return false;
  if (followUpRunning(conv) || (conv.sim && !conv.sim.done)) return false;
  return !activeAppointment(conv, env);
}

/**
 * Botón "Simular abandono": el paciente deja de responder y el reloj avanza 1 h, 2 días y 7 días.
 * Con el aviso de privacidad aceptado, el lead se guarda (aparece en la app del doctor) y cada envío queda en su ficha.
 */
export function startFollowUpSim(conv, env) {
  if (!canSimulateFollowUp(conv, env)) return conv;
  const c = draft(conv);
  const state = env.getState();
  let lead = c.leadId ? byId(state.leads, c.leadId) : null;
  const privacy = Boolean(lead?.consents?.privacy || c.contact.privacy);
  if (privacy) lead = upsertLead(c, env, { note: COPY.noteFollowUpStart }) || lead;
  else if (lead) env.actions.addLeadNote(lead.id, COPY.noteFollowUpStart);
  const latest = env.getState();
  const planLead = (c.leadId && byId(latest.leads, c.leadId)) || previewLead(c, latest, toDate(env.now));
  return beginFollowUp(c, env, {
    lead: planLead,
    leadId: c.leadId,
    sedeId: planLead.sedeId || defaultSedeId(latest.config),
  });
}

// ---------------------------------------------------------------------------
// Privacidad: MIS DATOS (ARCO) y BAJA

/** "Mis datos": explica los derechos ARCO, deja nota en la ficha y ofrece BAJA o una persona. */
function showDataRights(c, env) {
  say(c, env, COPY.dataRights);
  if (c.leadId) env.actions.addLeadNote(c.leadId, COPY.noteDataRequest);
  const buttons = [button('baja', COPY.btnOptOut), button('humano', COPY.btnHuman), button('menu', COPY.btnMenu)];
  return ask(c, env, txt(c, env, 'anythingElse'), { buttons }, { type: 'end' });
}

/** "BAJA": sin mensajes opcionales (marketing). Los de la cita siguen mientras haya una cita apartada. */
function optOut(c, env) {
  const at = toDate(env.now).toISOString();
  c.optOutAt = at;
  c.contact.marketing = false;
  if (c.leadId) {
    env.actions.updateLead(
      c.leadId,
      (lead) => ({ consents: { ...lead.consents, marketing: false, optOutAt: at } }),
      { note: COPY.noteOptOut },
    );
  }
  say(c, env, COPY.optedOut);
  return endPrompt(c, env, ['menu', 'humano']);
}

// ---------------------------------------------------------------------------
// Persona del consultorio

function startHandoff(c, env, { note: reason = COPY.noteHandoff } = {}) {
  const config = cfgOf(env);
  say(c, env, handoffText(config, env));
  say(c, env, hoursText(config, env));
  upsertLead(c, env, { note: reason });
  note(c, env, COPY.botPaused, { tone: 'sim' });
  c.handoff = true;
  return ask(c, env, COPY.handoffResume, { buttons: [button('menu', COPY.btnMenu)] }, { type: 'handoff' });
}
