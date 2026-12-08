// Hooks del módulo LANDING.
import { useState, useEffect, useRef } from '../vendor.js';
import { useStore } from '../store.js';

/** Fecha actual que se refresca cada `intervalMs` (para que los horarios no queden en el pasado). */
export function useNow(intervalMs = 60000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Config + citas del store (referencias estables) + "ahora". */
export function useLiveData() {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const now = useNow();
  return { config, appointments, now };
}

/** Enfoca el elemento al cambiar `key` (accesibilidad al pasar de un paso a otro). */
export function useFocusOnChange(key) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus?.({ preventScroll: true });
  }, [key]);
  return ref;
}

const mediaQuery = (query) => (typeof matchMedia === 'function' ? matchMedia(query) : null);

/**
 * ¿Se cumple la media query? Se lee al montar (sin esperar un efecto) y se actualiza si cambia (girar el
 * celular, redimensionar). Así el retrato del hero solo se dibuja desde 900 px y no se descarga en celular.
 */
export function useMedia(query) {
  const [matches, setMatches] = useState(() => Boolean(mediaQuery(query)?.matches));
  useEffect(() => {
    const mq = mediaQuery(query);
    if (!mq) return undefined;
    const onChange = () => setMatches(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [query]);
  return matches;
}

// ¿La página ya bajó más de 8 px? (sombra de la barra superior, DISENO.md §5.2): vive en ui/motion.js y usa el
// observador compartido de la página (un solo IntersectionObserver, §3). Se reexporta para no cambiar a quien lo usa.
export { useScrolledPast } from '../ui/motion.js';
