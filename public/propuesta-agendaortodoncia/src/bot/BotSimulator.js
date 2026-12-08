// Simulador del bot de WhatsApp (#/bot). Contrato: export default function BotSimulator({ query, route }).
// ?escenario=anuncio|instagram|aliada|llamada|recordatorios  ·  ?sede=<id de clínica aliada> (escenario aliada)
// El teléfono y el panel leen el mismo store que la landing y la app del doctor: lo que se agenda aquí
// aparece allá al instante.
import { html, useEffect, useRef, useState } from '../vendor.js';
import {
  getState, useStore, createLead, updateLead, addLeadNote, createAppointment, confirmAppointment, approveAppointment,
  markReminderSent, onDemoReset,
} from '../store.js';
import { navigate } from '../router.js';
import { BrandArch, Button, Chip, Icon, ThemeToggle, ensureStylesheet, toast } from '../ui/index.js';
import { byId } from '../engine/index.js';
import { startConversation, respond, startFollowUpSim, canSimulateFollowUp, activeAppointment } from './conversation.js';
import { startReminderSim, advanceReminderSim, canSimulateReminders } from './reminders.js';
import { advanceFollowUpSim, followUpRunning } from './followup.js';
import { SCENARIOS, DEFAULT_SCENARIO, resolveScenarioId } from './scenarios.js';
import { loadConversation, saveConversation, clearConversation } from './persist.js';
import { Phone } from './Phone.js';
import { COPY } from './copy.js';
import { LivePanel } from './LivePanel.js';

const STYLE_ID = 'bot-module-css';
const TRY_TEXTS = ['precio', 'ubicación', 'persona', '¿duele?', 'sí', 'mis datos', 'BAJA'];
const SIM_NOTICE = 'Simulación: en producción corre sobre WhatsApp Business Platform (Cloud API) con el mismo motor.';

const actions = { createLead, updateLead, addLeadNote, createAppointment, confirmAppointment, approveAppointment, markReminderSent };
// siteUrl: para que el enlace al aviso integral (#/aviso) se pueda tocar dentro del chat simulado.
const makeEnv = () => ({ getState, now: new Date(), actions, siteUrl: typeof location === 'undefined' ? '' : location.href });

// Al reiniciar la demo (aquí o en otra pestaña) la conversación guardada ya no corresponde a los datos.
onDemoReset(clearConversation);

// El teléfono (ui/whatsapp.css) va antes que bot.css, que ajusta el marco del simulador.
ensureStylesheet('wa-phone-css', new URL('../ui/whatsapp.css', import.meta.url).href);
ensureStylesheet(STYLE_ID, new URL('./bot.css', import.meta.url).href);

/** ¿La conversación corresponde a la entrada pedida en la URL? (la sede solo importa en "clínica aliada"). */
const matchesEntry = (conv, scenarioId, sedeId) =>
  Boolean(conv) && conv.scenarioId === scenarioId && (scenarioId !== 'aliada' || (conv.sedeParam || null) === sedeId);

function initialConversation(scenarioId, sedeId) {
  const saved = loadConversation();
  if (matchesEntry(saved, scenarioId, sedeId)) return { conv: saved, instant: true };
  return { conv: startConversation(scenarioId, makeEnv(), { sedeId }), instant: false };
}

export default function BotSimulator({ query = {} }) {
  const scenarioId = resolveScenarioId(query.escenario) || DEFAULT_SCENARIO;
  const sedeId = query.sede || null;
  const state = useStore((s) => s);
  const { config } = state;

  const [boot] = useState(() => initialConversation(scenarioId, sedeId));
  const [conv, setConv] = useState(boot.conv);
  const convRef = useRef(conv);

  const commit = (next) => {
    if (!next || next === convRef.current) return;
    convRef.current = next;
    saveConversation(next);
    setConv(next);
  };
  /** Aplica fn(conv, env) a la conversación más reciente (los clics rápidos no pisan cambios). */
  const update = (fn) => {
    try {
      commit(fn(convRef.current, makeEnv()));
    } catch (error) {
      console.error('Error en el simulador del bot', error);
      toast('No se pudo procesar ese paso. Puede reiniciar la conversación.', { tone: 'danger' });
    }
  };
  const restart = (id = scenarioId, sede = sedeId) => {
    clearConversation();
    commit(startConversation(id, makeEnv(), { sedeId: sede }));
  };

  useEffect(() => saveConversation(convRef.current), []);
  // Al reiniciar la demo (aquí o en otra pestaña) la conversación abierta empieza de cero: su lead y su cita ya
  // no existen. Se difiere un tick para leer los datos nuevos.
  useEffect(() => onDemoReset(() => setTimeout(() => restart(convRef.current.scenarioId, sedeId), 0)), [sedeId]);
  useEffect(() => {
    if (!matchesEntry(convRef.current, scenarioId, sedeId)) restart(scenarioId, sedeId);
  }, [scenarioId, sedeId]);

  const send = (text) => update((c, env) => respond(c, { kind: 'text', text }, env));
  const choose = (messageId, option) => update((c, env) => respond(c, { kind: 'choice', messageId, option }, env));

  const pickScenario = (id) => {
    if (id === conv.scenarioId) return restart(id, sedeId);
    return navigate('/bot', { query: { escenario: id, sede: id === 'aliada' ? sedeId : null }, replace: true });
  };
  const pickPartner = (id) => navigate('/bot', { query: { escenario: 'aliada', sede: id }, replace: true });

  const appointment = conv.appointmentId ? byId(state.appointments, conv.appointmentId) : null;
  const simRunning = Boolean(conv.sim && !conv.sim.done);
  const followRunning = followUpRunning(conv);
  const canSimulate = !simRunning && !followRunning && canSimulateReminders(appointment, new Date());
  const env = makeEnv();
  const canAbandon = canSimulateFollowUp(conv, env);
  const abandonBlocked = activeAppointment(conv, env)
    ? 'Ya agendó: quien tiene cita no recibe seguimiento por abandono'
    : conv.handoff
      ? 'Lo atiende una persona del consultorio: no hay mensajes automáticos'
      : 'Disponible cuando no corre otra simulación';
  const scenario = SCENARIOS.find((s) => s.id === conv.scenarioId) || SCENARIOS[0];
  const partners = (config.sedes || []).filter((s) => s.kind === 'aliada' && s.active);
  const showPanel = () => document.getElementById('bot-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return html`<div class="bot-page">
    <header class="topbar">
      <div class="container container--wide topbar__inner">
        <a class="brand-mark" href="#/demo" aria-label="Volver a la portada de la demo">
          <${BrandArch} size=${32} />
          <span class="brand-mark__text"><strong>Simulador de WhatsApp</strong><small>${COPY.assistantName}</small></span>
        </a>
        <div class="cluster cluster--sm">
          <${Button} variant="ghost" size="sm" href="#/demo" icon="grid" class="hide-mobile">Demo</${Button}>
          <${Button} variant="secondary" size="sm" href="#/app" icon="calendar">App del doctor</${Button}>
          <${ThemeToggle} />
        </div>
      </div>
    </header>

    <main class="container container--wide bot-main stack">
      <div class="callout callout--brand" role="note">
        <${Icon} name="info" size=${18} />
        <p>${SIM_NOTICE} Las plantillas salen de la configuración del doctor y lo que se agenda queda en su app.</p>
      </div>

      <section class="stack-sm" aria-labelledby="bot-scenarios-title">
        <p id="bot-scenarios-title" class="eyebrow">Escenario de entrada</p>
        <div class="chip-scroll" role="group" aria-label="Escenario de entrada">
          ${SCENARIOS.map(
            (s) => html`<${Chip} key=${s.id} icon=${s.icon} selected=${s.id === conv.scenarioId} onClick=${() => pickScenario(s.id)}>${s.label}</${Chip}>`,
          )}
        </div>
        <p class="text-sm text-muted">${scenario.description}</p>
        ${conv.scenarioId === 'aliada' &&
        partners.length > 1 &&
        html`<div class="cluster cluster--sm" role="group" aria-label="Clínica aliada">
          <span class="text-sm fw-700">Clínica:</span>
          ${partners.map(
            (s) => html`<${Chip} key=${s.id} selected=${conv.partnerSedeId === s.id} onClick=${() => pickPartner(s.id)}>${s.name}</${Chip}>`,
          )}
        </div>`}
      </section>

      <div class="split bot-split">
        <div class="bot-phone-col stack">
          <${Phone} conv=${conv} config=${config} instant=${boot.instant && conv.id === boot.conv.id} onChoice=${choose} onSend=${send} />

          <div class="bot-toolbar" role="group" aria-label="Controles de la simulación">
            <${Button} variant="secondary" size="sm" icon="refresh" onClick=${() => restart(conv.scenarioId, sedeId)}>Reiniciar conversación</${Button}>
            ${simRunning || followRunning
              ? html`<${Button}
                  variant="accent"
                  size="sm"
                  icon="arrow-right"
                  onClick=${() => update(simRunning ? advanceReminderSim : advanceFollowUpSim)}
                >Avanzar sin responder</${Button}>`
              : html`<${Button}
                    variant="accent"
                    size="sm"
                    icon="bell"
                    disabled=${!canSimulate}
                    title=${canSimulate ? 'Ver la cadena de recordatorios de esta cita' : 'Disponible cuando hay una cita activa a futuro'}
                    onClick=${() => update(startReminderSim)}
                  >Simular recordatorios</${Button}>
                  <${Button}
                    variant="secondary"
                    size="sm"
                    icon="clock"
                    disabled=${!canAbandon}
                    title=${canAbandon ? 'Ver el seguimiento si el paciente deja de responder sin agendar' : abandonBlocked}
                    onClick=${() => update(startFollowUpSim)}
                  >Simular abandono</${Button}>`}
            <${Button} variant="ghost" size="sm" icon="chart" class="only-mobile" onClick=${showPanel}>Ver prioridad y ruta</${Button}>
          </div>
          <p class="text-xs text-muted" aria-live="polite">
            ${simRunning
              ? 'Responda «Confirmo» en el chat para confirmar la cita en la agenda, o avance como si el paciente no contestara.'
              : followRunning
                ? 'Si el paciente responde (por ejemplo «Sí, agendar» o «BAJA»), el seguimiento se detiene. También puede avanzar como si no contestara.'
                : canSimulate
                  ? 'La cita ya está en la agenda: simule los recordatorios de 72/48 h, 24 h (solo si no confirmó) y 3 h.'
                  : 'Agende una cita para simular los recordatorios. «Simular abandono» muestra los mensajes de 1 h, día 2 y día 7 si deja de responder: requieren el aviso de privacidad aceptado y, por ser marketing, su permiso para avisos.'}
          </p>

          <div class="bot-try">
            <span class="text-sm fw-700">Pruebe escribir:</span>
            <div class="cluster cluster--sm">
              ${TRY_TEXTS.map((t) => html`<${Chip} key=${t} icon="message" onClick=${() => send(t)}>${t}</${Chip}>`)}
            </div>
          </div>
        </div>

        <aside id="bot-panel" class="bot-panel" aria-label="Panel en vivo: prioridad, ruta y registro">
          <${LivePanel} conv=${conv} state=${state} now=${new Date()} />
        </aside>
      </div>
    </main>
  </div>`;
}
