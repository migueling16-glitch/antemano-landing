// Conserva la conversación al ir a la app del doctor (#/app) y volver: memoria del módulo + sessionStorage.
// Todo acceso al almacenamiento va en try/catch (modo privado, cuota llena, etc.).
import { CONV_VERSION } from './conversation.js';

const KEY = 'drIbarra.bot.v1';
let memory = null;

const isValid = (conv) => Boolean(conv && conv.version === CONV_VERSION && Array.isArray(conv.messages) && conv.id);

export function loadConversation() {
  if (isValid(memory)) return memory;
  try {
    const raw = globalThis.sessionStorage?.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (isValid(parsed)) {
      memory = parsed;
      return parsed;
    }
  } catch {
    // sin almacenamiento: se empieza una conversación nueva
  }
  return null;
}

export function saveConversation(conv) {
  memory = conv;
  try {
    globalThis.sessionStorage?.setItem(KEY, JSON.stringify(conv));
  } catch {
    // la memoria del módulo basta mientras la pestaña siga abierta
  }
}

export function clearConversation() {
  memory = null;
  try {
    globalThis.sessionStorage?.removeItem(KEY);
  } catch {
    // nada que limpiar
  }
}
