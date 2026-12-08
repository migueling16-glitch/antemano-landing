// Teléfono con WhatsApp: burbujas con hora y palomitas, botones de respuesta rápida, listas desplegables,
// "escribiendo…" y caja de texto. Solo pinta la conversación; la lógica vive en conversation.js.
import { html, useEffect, useRef, useState } from '../vendor.js';
import { WaBubble, WaListSheet, WaSystem, BrandArch, Icon, motionMode, fmtTime, fmtDateLong, isSameDay, addDays, capitalize } from '../ui/index.js';
import { COPY } from './copy.js';

const LIST_BUTTON = '__list';

// Con movimiento reducido (sistema o interruptor) los mensajes salen al instante, sin pausa de "escribiendo".
function prefersReducedMotion() {
  try {
    if (motionMode() === 'reduced') return true;
    return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

// El indicador "escribiendo" dura 1.2 s como máximo (DISENO.md §6.2).
export const TYPING_MAX_MS = 1200;

/** Pausa antes de mostrar cada mensaje (el consultorio "escribe"; lo del paciente sale al instante). */
function delayFor(message) {
  if (message.from === 'out') return 0;
  if (message.from === 'system') return 280;
  return Math.min(TYPING_MAX_MS, 450 + String(message.text || '').length * 6);
}

/**
 * Muestra los mensajes uno por uno. Con `instant` (conversación restaurada) se muestran todos de inmediato.
 * Una conversación nueva (otro `key`) empieza desde cero.
 */
function useReveal(messages, key, instant) {
  const [state, setState] = useState(() => ({ key, shown: instant ? messages.length : 0 }));
  const shown = state.key === key ? Math.min(state.shown, messages.length) : 0;
  useEffect(() => {
    if (shown >= messages.length) return undefined;
    const wait = prefersReducedMotion() ? 0 : delayFor(messages[shown]);
    // Con otro key (p. ej., "Reiniciar conversación") el conteo arranca en 0 sin un render extra:
    // así el efecto siempre agenda el siguiente mensaje y la conversación nueva no se queda en blanco.
    const timer = setTimeout(() => setState((s) => ({ key, shown: (s.key === key ? s.shown : 0) + 1 })), wait);
    return () => clearTimeout(timer);
  }, [key, shown, messages.length]);
  const next = messages[shown];
  return { shown, typing: Boolean(next && next.from === 'in'), caughtUp: shown >= messages.length };
}

function dayLabel(at, now) {
  if (isSameDay(at, now)) return 'Hoy';
  if (isSameDay(at, addDays(now, -1))) return 'Ayer';
  if (isSameDay(at, addDays(now, 1))) return 'Mañana';
  return capitalize(fmtDateLong(at));
}

const shortUrl = (url) => {
  const bare = url.replace(/^https?:\/\//, '');
  return bare.length > 42 ? `${bare.slice(0, 40)}…` : bare;
};

/** Formato de WhatsApp: *negritas*, _cursivas_ y enlaces. */
const TOKEN = /(\*[^*\n]+\*|_[^_\n]+_|https?:\/\/\S+)/g;
function richText(text) {
  const source = String(text || '');
  const out = [];
  let last = 0;
  for (const match of source.matchAll(TOKEN)) {
    let token = match[0];
    if (match.index > last) out.push(source.slice(last, match.index));
    // Un punto o una coma al final de una URL son de la oración, no del enlace.
    if (!token.startsWith('*') && !token.startsWith('_')) token = token.replace(/[.,;:!?)»”]+$/, '');
    if (token.startsWith('*')) out.push(html`<strong>${token.slice(1, -1)}</strong>`);
    else if (token.startsWith('_')) out.push(html`<em>${token.slice(1, -1)}</em>`);
    else out.push(html`<a href=${token} target="_blank" rel="noopener noreferrer">${shortUrl(token)}</a>`);
    last = match.index + token.length;
  }
  if (last < source.length) out.push(source.slice(last));
  return out;
}

function Bubble({ message, status, enabled, onButton }) {
  const buttons = message.list ? [{ id: LIST_BUTTON, label: message.list.button, icon: 'list' }] : message.buttons || [];
  return html`<${WaBubble}
    from=${message.from}
    time=${fmtTime(message.at)}
    status=${status}
    buttons=${buttons}
    disabledButtons=${!enabled}
    onButton=${onButton}
  >
    ${message.referral &&
    html`<span class="bot-referral">
      <span class="bot-referral__kind"><${Icon} name="zap" size=${12} />${message.referral.kind}</span>
      <span class="bot-referral__title">${message.referral.title}</span>
    </span>`}
    ${message.header && html`<strong class="bot-bubble__header">${message.header}</strong>`}
    ${richText(message.text)}
    ${message.footer && html`<span class="bot-bubble__footer">${message.footer}</span>`}
  </${WaBubble}>`;
}

function Composer({ disabled, onSend }) {
  const [text, setText] = useState('');
  const submit = (event) => {
    event.preventDefault();
    const value = text.trim();
    if (!value || disabled) return;
    onSend(value);
    setText('');
  };
  return html`<form class="bot-composer" onSubmit=${submit}>
    <label class="wa-input">
      <${Icon} name="smile" size=${20} />
      <input
        value=${text}
        onInput=${(e) => setText(e.currentTarget.value)}
        placeholder="Mensaje"
        aria-label="Escribir un mensaje como paciente"
        autocomplete="off"
        enterkeyhint="send"
        maxlength="500"
      />
      <${Icon} name="paperclip" size=${18} />
    </label>
    ${text.trim()
      ? html`<button type="submit" class="wa-send" aria-label="Enviar" disabled=${disabled}><${Icon} name="send" size=${20} /></button>`
      : html`<span class="wa-mic" aria-hidden="true"><${Icon} name="mic" size=${20} /></span>`}
  </form>`;
}

/** Indicador "escribiendo…": tres puntos que laten con opacidad (nunca más de 1.2 s) y nombre accesible "Asistente virtual". */
const Typing = () =>
  html`<div class="wa-row wa-row--in"><div class="wa-bubble wa-bubble--in wa-typing" role="status" aria-label=${COPY.assistantTyping}><span></span><span></span><span></span></div></div>`;

/**
 * Teléfono del simulador. Conserva la apariencia de WhatsApp (tokens --wa-*), pero la identidad es la del consultorio:
 * foto de perfil = BrandArch (logotipo, nunca la foto del doctor), nombre del consultorio y "Asistente virtual".
 */
function BotPhone({ subtitle, scrollKey, overlay, footer, children }) {
  const chatRef = useRef(null);
  useEffect(() => {
    const el = chatRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [scrollKey]);
  return html`<div class="phone">
    <div class="phone__screen">
      <header class="wa-header">
        <span class="wa-header__back" aria-hidden="true"><${Icon} name="arrow-left" size=${20} /></span>
        <${BrandArch} size=${32} class="bot-avatar" />
        <div class="wa-header__text">
          <span class="wa-header__title">${COPY.assistantName}</span>
          <span class="wa-header__subtitle">${subtitle}</span>
        </div>
        <span class="wa-header__icons" aria-hidden="true"><${Icon} name="video" size=${20} /><${Icon} name="phone" size=${18} /><${Icon} name="more-vertical" size=${20} /></span>
      </header>
      <div class="wa-chat" ref=${chatRef} role="log" aria-live="polite">${children}</div>
      ${overlay}
      <footer class="wa-footer">${footer}</footer>
    </div>
  </div>`;
}

/**
 * @param {{ conv, config, instant?: boolean, onChoice: (messageId, option) => void, onSend: (text) => void }} props
 * Solo el mensaje activo tiene botones habilitados, y solo cuando ya se mostró todo lo anterior.
 * Sin palomita de verificación junto al nombre: el consultorio no tiene la verificación de Meta (solo "cuenta de empresa").
 */
export function Phone({ conv, config, instant = false, onChoice, onSend }) {
  const messages = conv.messages;
  const { shown, typing, caughtUp } = useReveal(messages, conv.id, instant);
  const [sheetId, setSheetId] = useState(null);
  useEffect(() => setSheetId(null), [conv.id, conv.activePromptId]);

  const visible = messages.slice(0, shown);
  const now = new Date();
  let lastIn = -1;
  visible.forEach((m, i) => {
    if (m.from === 'in') lastIn = i;
  });

  const items = [];
  visible.forEach((m, i) => {
    if (i === 0 || !isSameDay(visible[i - 1].at, m.at)) {
      items.push(html`<${WaSystem} key=${`d-${m.id}`} tone="date">${dayLabel(m.at, now)}</${WaSystem}>`);
    }
    if (m.from === 'system') {
      items.push(html`<${WaSystem} key=${m.id} tone=${m.tone}>${m.icon && html`<${Icon} name=${m.icon} size=${12} />`}${m.text}</${WaSystem}>`);
      return;
    }
    const status = m.from === 'out' ? (i < lastIn ? 'read' : 'delivered') : undefined;
    const onButton = (b) => (b.id === LIST_BUTTON ? setSheetId(m.id) : onChoice(m.id, b));
    items.push(html`<${Bubble} key=${m.id} message=${m} status=${status} enabled=${caughtUp && m.id === conv.activePromptId} onButton=${onButton} />`);
  });

  const sheetMessage = sheetId ? messages.find((m) => m.id === sheetId && m.list) : null;
  const pick = (row) => {
    setSheetId(null);
    onChoice(sheetMessage.id, row);
  };
  const overlay = sheetMessage
    ? html`<${WaListSheet} open title=${sheetMessage.list.title} sections=${sheetMessage.list.sections} onPick=${pick} onClose=${() => setSheetId(null)} />`
    : null;

  return html`<${BotPhone}
    subtitle=${typing ? COPY.assistantTyping : COPY.assistantLine}
    scrollKey=${`${conv.id}:${shown}:${typing}`}
    overlay=${overlay}
    footer=${html`<${Composer} disabled=${!caughtUp} onSend=${onSend} />`}
  >
    ${items}
    ${typing && html`<${Typing} />`}
  </${BotPhone}>`;
}
