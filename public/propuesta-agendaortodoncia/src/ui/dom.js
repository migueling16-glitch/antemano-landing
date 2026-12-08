// Utilidades de DOM sin Preact (DISENO.md §5.3 y §9.2): hojas de estilo por módulo (y su espera) y hero estático.
// Todas son idempotentes y no fallan fuera del navegador.

const hasDocument = () => typeof document !== 'undefined';

// Hojas inyectadas que aún no terminan de llegar. Un <link> insertado por script no bloquea el pintado: main.js
// espera a stylesReady() antes de mostrar la ruta nueva, así #/agendar, #/sede, #/bot y #/app no se ven sin estilos.
const loading = new Set();

/**
 * Agrega <link rel="stylesheet" id href> al <head> una sola vez (si ya existe ese id, no hace nada).
 * Pase la URL absoluta del módulo que la pide: new URL('./flow.css', import.meta.url).href
 * Mientras llega, stylesReady() la espera (también si falla: entonces la ruta se muestra igual).
 * @param {string} id
 * @param {string} href
 * @returns {HTMLLinkElement|null} el <link> existente o el nuevo
 */
export function ensureStylesheet(id, href) {
  if (!hasDocument() || !id || !href) return null;
  const existing = document.getElementById(id);
  if (existing) return existing;
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = href;
  const ready = new Promise((resolve) => {
    const done = () => {
      loading.delete(ready);
      resolve();
    };
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', done, { once: true });
  });
  loading.add(ready);
  document.head.appendChild(link);
  return link;
}

/**
 * Promesa que resuelve cuando llegaron (o fallaron) las hojas pedidas con ensureStylesheet, con un tope de
 * `timeout` ms para que una red lenta nunca deje la ruta en blanco.
 * @param {number} [timeout]
 * @returns {Promise<void>}
 */
export function stylesReady(timeout = 3000) {
  if (!loading.size) return Promise.resolve();
  return Promise.race([Promise.all([...loading]).then(() => undefined), new Promise((resolve) => setTimeout(resolve, timeout))]);
}

/**
 * ¿El hash es el de la landing? '', '#', '#/', '#/?src=ig' → true; '#/agendar', '#/sede/suchil' → false.
 * Misma regla que el script del <head> de index.html.
 * @param {string} [hash]
 */
export function isLandingHash(hash = typeof location !== 'undefined' ? location.hash : '') {
  const h = String(hash || '');
  return h === '' || h === '#' || /^#\/?(\?|$)/.test(h);
}

/** ¿Sigue en el DOM el hero estático (#static-shell) de index.html? */
export function hasStaticHero() {
  return hasDocument() && Boolean(document.getElementById('static-shell'));
}

/**
 * Retira el hero estático de index.html y el aviso "Cargando…" estático (#boot).
 * La landing lo llama en un useLayoutEffect al montar: el shell sale antes del siguiente pintado, sin destello.
 * @returns {boolean} true si había algo que retirar
 */
export function releaseStaticHero() {
  if (!hasDocument()) return false;
  const shell = document.getElementById('static-shell');
  const boot = document.getElementById('boot');
  shell?.remove();
  boot?.remove();
  document.documentElement.classList.remove('no-static-hero');
  return Boolean(shell || boot);
}
