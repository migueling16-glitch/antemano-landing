// Tema claro/oscuro. Preferencia: 'system' | 'light' | 'dark' (se guarda en localStorage con try/catch).
// html[data-theme] SIEMPRE lleva el tema resuelto ('light' | 'dark'): el oscuro existe una sola vez en styles.css
// (DISENO.md §2). index.html lo aplica antes de pintar; aquí se vuelve a aplicar y se sigue al sistema con 'system'.
import { html, useEffect, useState } from '../vendor.js';
import { Icon } from './Icon.js';

const KEY = 'drIbarra.theme';
const listeners = new Set();

export function getThemePref() {
  try {
    return localStorage.getItem(KEY) || 'system';
  } catch {
    return 'system';
  }
}

function systemIsDark() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Tema efectivo: 'light' | 'dark'. */
export function resolvedTheme(pref = getThemePref()) {
  if (pref === 'light' || pref === 'dark') return pref;
  return systemIsDark() ? 'dark' : 'light';
}

let systemListening = false;

/** Pone el tema resuelto en <html data-theme> y, con 'system', lo mantiene al día cuando cambia el del sistema. */
export function applyTheme(pref = getThemePref()) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', resolvedTheme(pref));
  // La barra del navegador sigue al tema elegido (no solo al del sistema): toma el --c-bg ya resuelto.
  const bg = getComputedStyle(root).getPropertyValue('--c-bg').trim();
  if (bg) document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', bg));
  if (!systemListening && typeof matchMedia === 'function') {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    // Se relee la preferencia guardada: si el usuario eligió claro u oscuro, el cambio del sistema no lo pisa.
    mq.addEventListener?.('change', () => applyTheme(getThemePref()));
    systemListening = true;
  }
}

export function setThemePref(pref) {
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* sin almacenamiento: solo aplica en esta sesión */
  }
  applyTheme(pref);
  listeners.forEach((fn) => fn(pref));
}

/** Hook: [pref, setPref, resolved] */
export function useTheme() {
  const [pref, setPref] = useState(getThemePref);
  const [, setTick] = useState(0);
  useEffect(() => {
    listeners.add(setPref);
    const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    const onSystem = () => setTick((n) => n + 1);
    mq?.addEventListener?.('change', onSystem);
    return () => {
      listeners.delete(setPref);
      mq?.removeEventListener?.('change', onSystem);
    };
  }, []);
  return [pref, setThemePref, resolvedTheme(pref)];
}

/** Botón que alterna claro/oscuro (respeta "sistema" hasta el primer clic). */
export function ThemeToggle({ class: className = '' }) {
  const [, setPref, resolved] = useTheme();
  const next = resolved === 'dark' ? 'light' : 'dark';
  const label = resolved === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
  return html`<button type="button" class=${`btn btn--ghost btn--icon ${className}`.trim()} aria-label=${label} title=${label} onClick=${() => setPref(next)}>
    <${Icon} name=${resolved === 'dark' ? 'sun' : 'moon'} size=${18} />
  </button>`;
}
