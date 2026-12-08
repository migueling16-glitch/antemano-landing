// Biblioteca de movimiento, núcleo (DISENO.md §3). Lo carga toda ruta: modo, revelado, medición y líneas del hilo.
// Las piezas que solo usa el flujo (StepTransition, ProgressRule, ConfirmMark, Underline, animateOnce) viven en
// ./motion-flow.js y llegan con la ruta #/agendar (import dinámico de main.js), no con la landing.
// Regla madre: se mueven los marcos, nunca los datos. Modos (html[data-motion]): 'full' | 'lite' | 'reduced'.
// Un solo IntersectionObserver por página (también la sombra de la barra: useScrolledPast). Cero eventos de scroll.
import { html, useEffect, useLayoutEffect, useRef, useState } from '../vendor.js';
import { cx } from './cx.js';
import { Toggle } from './Field.js';

/** Duraciones en ms (espejo de los tokens --m-* de styles.css). */
export const M = Object.freeze({
  instant: 80, fast: 120, base: 200, advance: 200, stepIn: 280, enter: 360, draw: 400, progress: 400, peak: 560, stagger: 60,
});

const PREF_KEY = 'drIbarra.motion';
const hasDom = () => typeof document !== 'undefined' && typeof window !== 'undefined';
const mq = (query) => (typeof matchMedia === 'function' ? matchMedia(query) : null);

// ---------------------------------------------------------------------------
// Modo

/** Preferencia guardada: 'reduced' (interruptor encendido) o 'auto'. */
export function getMotionPref() {
  try {
    return localStorage.getItem(PREF_KEY) === 'reduced' ? 'reduced' : 'auto';
  } catch {
    return 'auto';
  }
}

function computeMode() {
  const n = typeof navigator !== 'undefined' ? navigator : {};
  const c = n.connection || {};
  const lite = Boolean(c.saveData || /2g|3g/.test(c.effectiveType || '') || (n.deviceMemory && n.deviceMemory <= 2));
  if (getMotionPref() === 'reduced' || mq('(prefers-reduced-motion: reduce)')?.matches) return 'reduced';
  return lite ? 'lite' : 'full';
}

/** Aplica el modo al <html> (misma lógica que el script del <head>). */
export function applyMotion() {
  if (!hasDom()) return 'reduced';
  const d = document.documentElement;
  const mode = computeMode();
  d.setAttribute('data-motion', mode);
  d.classList.toggle('js-motion', mode !== 'reduced' && 'IntersectionObserver' in window);
  return mode;
}

/** Modo actual: 'full' | 'lite' | 'reduced' (lee html[data-motion]). */
export function motionMode() {
  if (!hasDom()) return 'reduced';
  const m = document.documentElement.getAttribute('data-motion');
  return m === 'full' || m === 'lite' || m === 'reduced' ? m : applyMotion();
}

const modeListeners = new Set();
let modeObserver = null;
let lastMode = null;

function onModeChange() {
  const mode = motionMode();
  if (mode === lastMode) return;
  lastMode = mode;
  modeListeners.forEach((fn) => fn(mode));
}

/** Avisa fn(mode) cada vez que cambia el modo (sistema, interruptor o red). Devuelve la función para dejar de oír. */
export function onMotionModeChange(fn) {
  modeListeners.add(fn);
  if (!modeObserver && hasDom() && typeof MutationObserver === 'function') {
    lastMode = motionMode();
    modeObserver = new MutationObserver(onModeChange);
    modeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  }
  return () => modeListeners.delete(fn);
}

/** Hook: modo actual; re-renderiza si cambia. */
export function useMotionMode() {
  const [mode, setMode] = useState(motionMode);
  useEffect(() => onMotionModeChange(setMode), []);
  return mode;
}

/** Guarda la preferencia ('auto' | 'reduced'), vuelve a aplicar el modo y lo devuelve. */
export function setMotionPref(pref) {
  try {
    if (pref === 'reduced') localStorage.setItem(PREF_KEY, 'reduced');
    else localStorage.removeItem(PREF_KEY);
  } catch {
    /* sin almacenamiento: solo aplica en esta visita */
  }
  const mode = applyMotion();
  onModeChange();
  return mode;
}

/**
 * Interruptor "Reducir animaciones" (pie de la landing, sede y flujo). onChange('reduced' | 'auto') después de
 * guardar: ahí se registra motion_pref. Si el sistema ya pide menos movimiento, se ve encendido y bloqueado.
 */
export function MotionToggle({ onChange, label = 'Reducir animaciones', class: className, id }) {
  const mode = useMotionMode();
  const [pref, setPref] = useState(getMotionPref);
  const systemReduced = pref !== 'reduced' && mode === 'reduced' && Boolean(mq('(prefers-reduced-motion: reduce)')?.matches);
  const toggle = (on) => {
    const next = on ? 'reduced' : 'auto';
    setMotionPref(next);
    setPref(next);
    onChange?.(next);
  };
  return html`<${Toggle}
    id=${id}
    class=${cx('motion-toggle', className)}
    checked=${mode === 'reduced'}
    disabled=${systemReduced}
    label=${label}
    hint=${systemReduced ? 'Su dispositivo ya lo pide.' : undefined}
    onChange=${toggle}
  />`;
}

// ---------------------------------------------------------------------------
// Observador compartido (uno por página)

const handlers = new Map(); // Element → Set<fn(entry)>
let io = null;

function getObserver() {
  if (io || !hasDom() || typeof IntersectionObserver !== 'function') return io;
  // 0 y 0.15 son los umbrales del contrato; 0.05 y 0.1 permiten medir "15 % del viewport" en bloques muy altos.
  io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const set = handlers.get(entry.target);
        if (set) [...set].forEach((fn) => fn(entry));
      }
    },
    { threshold: [0, 0.05, 0.1, 0.15], rootMargin: '0px 0px -8% 0px' },
  );
  return io;
}

/**
 * Observa el elemento con el observador compartido (margen inferior de -8 %; el borde superior es exacto).
 * Devuelve la función para dejar de observarlo. Sin IntersectionObserver no hace nada.
 */
export function observe(el, fn) {
  const o = getObserver();
  if (!o || !el) return () => {};
  let set = handlers.get(el);
  if (!set) {
    set = new Set();
    handlers.set(el, set);
  } else {
    o.unobserve(el); // al volver a observarlo, el navegador entrega el estado actual también al nuevo
  }
  set.add(fn);
  o.observe(el);
  return () => {
    const current = handlers.get(el);
    if (!current) return;
    current.delete(fn);
    if (!current.size) {
      handlers.delete(el);
      o.unobserve(el);
    }
  };
}

const rootHeight = (entry) => entry.rootBounds?.height || window.innerHeight || 0;
/** ≥ 15 % del bloque visible, o ≥ 15 % del viewport para bloques más altos que la pantalla. */
const isSeen = (entry) =>
  entry.isIntersecting && (entry.intersectionRatio >= 0.15 || entry.intersectionRect.height >= 0.15 * rootHeight(entry));

// ---------------------------------------------------------------------------
// Revelado

// Medidas en lote, en una microtarea después del commit (antes del pintado): la landing ya retiró el hero estático
// y no se fuerza un layout por bloque.
let pending = [];
function queueMeasure(item) {
  pending.push(item);
  if (pending.length === 1) queueMicrotask(flushMeasure);
}
function flushMeasure() {
  const batch = pending;
  pending = [];
  const limit = (window.innerHeight || 0) * 0.92;
  const tops = batch.map((item) => (item.el.isConnected ? item.el.getBoundingClientRect().top : Infinity));
  batch.forEach((item, i) => {
    if (item.cancelled || !item.el.isConnected) return;
    if (tops[i] < limit) item.onInstant();
    else item.stop = observe(item.el, item.onEntry);
  });
}

/**
 * Revela el bloque una sola vez al entrar en vista (cabeceras y tarjetas; nunca precios ni datos legales).
 * Ya en el primer pantallazo al montar: aparece sin transición (is-in is-instant).
 * i: índice entre hermanos para el escalonado (máximo 3). variant: 'rise' (opacidad + 12 px) | 'fade'.
 */
export function Reveal({ as = 'div', i = 0, variant = 'rise', class: className, children, ...rest }) {
  const ref = useRef(null);
  const [state, setState] = useState(null); // null | 'in' | 'instant'
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const item = {
      el,
      cancelled: false,
      stop: null,
      onInstant: () => {
        el.classList.add('is-in', 'is-instant');
        setState('instant');
      },
      onEntry: (entry) => {
        if (!entry.isIntersecting) return;
        el.classList.add('is-in');
        setState('in');
        item.stop?.();
      },
    };
    queueMeasure(item);
    return () => {
      item.cancelled = true;
      item.stop?.();
    };
  }, []);
  const Tag = as;
  const idx = Math.min(3, Math.max(0, Number(i) || 0));
  return html`<${Tag}
    ref=${ref}
    class=${cx('m-reveal', variant === 'fade' && 'm-reveal--fade', state && 'is-in', state === 'instant' && 'is-instant', className)}
    style=${idx ? `--i:${idx}` : undefined}
    ...${rest}
  >${children}</${Tag}>`;
}

// ---------------------------------------------------------------------------
// Medición y visibilidad

/**
 * section_view: devuelve un ref (función con .current). Llama onSeen(key) UNA vez con ≥ 15 % visible, en cualquier
 * modo de movimiento. Sin key u onSeen no observa nada.
 */
export function useTrack(key, onSeen) {
  const cb = useRef(onSeen);
  cb.current = onSeen;
  const fired = useRef(null);
  const stop = useRef(null);
  const ref = useRef(null);
  if (!ref.current) {
    const fn = (el) => {
      fn.current = el;
      stop.current?.();
      stop.current = null;
      if (!el) return;
      stop.current = observe(el, (entry) => {
        const k = fn.key;
        if (!k || !cb.current || fired.current === k || !isSeen(entry)) return;
        fired.current = k;
        cb.current(k);
      });
    };
    fn.current = null;
    ref.current = fn;
  }
  ref.current.key = key;
  useEffect(() => () => stop.current?.(), []);
  return ref.current;
}

/** ¿El elemento está a la vista? ref: { current } o el ref de useTrack. once: se queda en true al primer avistamiento. */
export function useInView(ref, { once = false } = {}) {
  const [inView, setInView] = useState(false);
  const watched = useRef({ el: null, stop: null, done: false });
  useEffect(() => {
    const w = watched.current;
    const el = ref?.current || null;
    if (w.done || el === w.el) return;
    w.stop?.();
    w.el = el;
    w.stop = el
      ? observe(el, (entry) => {
          setInView(entry.isIntersecting);
          if (once && entry.isIntersecting) {
            w.done = true;
            w.stop?.();
          }
        })
      : null;
  });
  useEffect(() => () => watched.current.stop?.(), []);
  return inView;
}

/**
 * Visible cuando #startId ya salió por arriba y ningún #endId está a la vista (barra fija móvil y CTA de la barra
 * superior: un solo botón sólido por pantalla visible, §2.3). endId acepta una lista. Sin #startId en la página,
 * se muestra salvo con un #endId a la vista.
 */
export function useStickyCta({ startId, endId } = {}) {
  const [startPassed, setStartPassed] = useState(false);
  const [endsVisible, setEndsVisible] = useState(0);
  const [hasStart, setHasStart] = useState(true);
  const w = useRef({ start: null, stopStart: null, ends: new Map(), seen: new Set() });
  useEffect(() => {
    const cur = w.current;
    const start = startId ? document.getElementById(startId) : null;
    if (start !== cur.start) {
      cur.stopStart?.();
      cur.start = start;
      setHasStart(Boolean(start));
      cur.stopStart = start
        ? observe(start, (entry) => {
            const top = entry.rootBounds ? entry.rootBounds.top : 0;
            setStartPassed(!entry.isIntersecting && entry.boundingClientRect.bottom <= top);
          })
        : null;
    }
    const ends = new Set((Array.isArray(endId) ? endId : [endId]).filter(Boolean).map((id) => document.getElementById(id)).filter(Boolean));
    let changed = false;
    for (const [el, stop] of cur.ends) {
      if (ends.has(el)) continue;
      stop();
      cur.ends.delete(el);
      changed = cur.seen.delete(el) || changed;
    }
    for (const el of ends) {
      if (cur.ends.has(el)) continue;
      cur.ends.set(el, observe(el, (entry) => {
        if (entry.isIntersecting) cur.seen.add(el);
        else cur.seen.delete(el);
        setEndsVisible(cur.seen.size);
      }));
    }
    if (changed) setEndsVisible(cur.seen.size);
  });
  useEffect(
    () => () => {
      w.current.stopStart?.();
      for (const stop of w.current.ends.values()) stop();
      w.current.ends.clear();
    },
    [],
  );
  return (hasStart ? startPassed : true) && endsVisible === 0;
}

/**
 * ¿La página ya bajó más de `offset` px? (sombra de la barra superior, §5.2). Con el observador compartido: el
 * centinela que recibe el ref va a `offset` px del inicio (CSS); al salir por arriba, true.
 * @returns {[{ current: Element|null }, boolean]}
 */
export function useScrolledPast(offset = 8) {
  const ref = useRef(null);
  const [scrolled, setScrolled] = useState(() => hasDom() && (window.scrollY || 0) > offset);
  useEffect(
    () => observe(ref.current, (entry) => setScrolled(!entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top || 0))),
    [],
  );
  return [ref, scrolled];
}

// ---------------------------------------------------------------------------
// Líneas

/** El hilo de lectura bajo la barra superior (solo CSS: animation-timeline; oculto en lite y reduced). */
export function ReadingThread() {
  return html`<div class="m-thread" aria-hidden="true"></div>`;
}

/** Línea del hilo: 'y' (primera cita) o 'x' (ruta a Súchil). Completa por defecto; se traza con el scroll como mejora. */
export function PathLine({ axis = 'y', class: className }) {
  return html`<span class=${cx('m-path', axis === 'x' && 'm-path--x', className)} aria-hidden="true"></span>`;
}

/** Cambia un número con un fundido .6→1 en 150 ms (no cuenta de 0 a N). El contenedor lleva aria-live="polite". */
export function NumberSwap({ value, children }) {
  return html`<span key=${String(value)} class="m-swap">${children ?? value}</span>`;
}
