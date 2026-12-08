// Router por hash. Rutas: #/ · #/agendar · #/sede/<slug> · #/app · #/app/<seccion>/... · #/bot · #/demo
// Admite query en el hash: #/agendar?para=hijo&sede=suchil
import { useEffect, useState } from './vendor.js';

/** Analiza un hash: { path: '/app/leads/123', segments: ['app','leads','123'], query: { ... } } */
export function parseHash(hash = typeof location !== 'undefined' ? location.hash : '') {
  const raw = String(hash || '').replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = `/${pathPart.replace(/^\/+|\/+$/g, '')}`;
  const segments = path.split('/').filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(new URLSearchParams(queryPart));
  return { path, segments, query };
}

/** '#/app/leads?x=1' a partir de ('/app/leads', { x: 1 }). */
export function href(path, query) {
  const clean = `/${String(path || '').replace(/^#?\/*/, '')}`;
  const qs = query ? new URLSearchParams(Object.entries(query).filter(([, v]) => v != null && v !== '')).toString() : '';
  return `#${clean}${qs ? `?${qs}` : ''}`;
}

/** Navega cambiando el hash. replace: no agrega entrada al historial. */
export function navigate(path, { query, replace = false } = {}) {
  const target = href(path, query);
  if (replace) {
    history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else if (location.hash !== target) {
    location.hash = target;
  }
}

/** Hook: ruta actual; re-renderiza en cada cambio de hash. */
export function useRoute() {
  const [route, setRoute] = useState(() => parseHash());
  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
