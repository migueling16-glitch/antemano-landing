// Montaje de la app y tabla de rutas (hash). Cada módulo se carga bajo demanda: si uno falla,
// solo esa ruta muestra el error y el resto de la demo sigue funcionando.
import { html, render, useEffect, useLayoutEffect, useRef, useState, Component } from './vendor.js';
import { useRoute } from './router.js';
import { ToastHost, EmptyState, Button, applyTheme, toast, hasStaticHero, releaseStaticHero, stylesReady } from './ui/index.js';
import { resetDemo } from './store.js';

/**
 * Rutas. match(segments) decide; props(segments, query) arma las props del módulo.
 * Contrato de módulos: cada archivo exporta `default` (el componente) y recibe { route, ...props }.
 */
const ROUTES = [
  {
    name: 'landing', area: 'landing', title: 'Agende su valoración',
    match: (s) => s.length === 0,
    load: () => import('./landing/Landing.js'),
    props: () => ({}),
  },
  {
    name: 'agendar', area: 'landing', title: 'Agendar valoración',
    match: (s) => s[0] === 'agendar',
    load: () => import('./landing/BookingFlow.js'),
    props: (s, query) => ({ query }),
  },
  {
    name: 'sede', area: 'landing', title: 'Valoración en su clínica',
    match: (s) => s[0] === 'sede' && Boolean(s[1]),
    load: () => import('./landing/SedePage.js'),
    props: (s, query) => ({ slug: s[1], query }),
  },
  {
    name: 'aviso', area: 'landing', title: 'Aviso de privacidad',
    match: (s) => s[0] === 'aviso',
    load: () => import('./landing/AvisoPage.js'),
    props: (s, query) => ({ query }),
  },
  {
    name: 'app', area: 'admin', title: 'App del doctor',
    match: (s) => s[0] === 'app',
    load: () => import('./admin/AdminApp.js'),
    props: (s, query) => ({ section: s[1] || '', params: s.slice(2), query }),
  },
  {
    name: 'bot', area: 'bot', title: 'Simulador de WhatsApp',
    match: (s) => s[0] === 'bot',
    load: () => import('./bot/BotSimulator.js'),
    props: (s, query) => ({ query }),
  },
  {
    name: 'demo', area: 'demo', title: 'Demo del sistema',
    match: (s) => s[0] === 'demo',
    load: () => import('./demo/Demo.js'),
    props: () => ({}),
  },
];

const moduleCache = new Map();

function useLazyModule(route) {
  const [state, setState] = useState(() => ({ mod: route && moduleCache.get(route.name), error: null }));
  useEffect(() => {
    if (!route) return undefined;
    if (moduleCache.has(route.name)) {
      setState({ mod: moduleCache.get(route.name), error: null });
      return undefined;
    }
    let alive = true;
    setState({ mod: null, error: null });
    route
      .load()
      // Las hojas de la ruta (flow.css, sede.css, admin.css, bot.css…) se piden al evaluar el módulo: la vista
      // espera a que lleguen (con tope) para no pintarse sin estilos y saltar después (FOUC y CLS).
      .then((mod) => stylesReady().then(() => mod))
      .then((mod) => {
        moduleCache.set(route.name, mod);
        if (alive) setState({ mod, error: null });
      })
      .catch((error) => {
        console.error(`No se pudo cargar el módulo "${route.name}"`, error);
        if (alive) setState({ mod: null, error });
      });
    return () => {
      alive = false;
    };
  }, [route?.name]);
  return state;
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  componentDidCatch(error) {
    console.error('Error en la vista', error);
    this.setState({ error });
  }

  render() {
    if (this.state.error) return html`<${ErrorScreen} error=${this.state.error} />`;
    return this.props.children;
  }
}

function ErrorScreen({ error }) {
  const onReset = () => {
    resetDemo();
    toast('Datos de demostración reiniciados', { tone: 'success' });
    location.reload();
  };
  return html`<main class="page page--center">
    <div class="container container--narrow">
      <${EmptyState}
        icon="alert"
        title="Algo salió mal en esta pantalla"
        text=${`Puede volver a la portada o reiniciar los datos de demostración. Detalle: ${error?.message || error}`}
        action=${html`<div class="cluster cluster--center">
          <${Button} variant="secondary" href="#/demo" icon="arrow-left">Volver a la demo</${Button}>
          <${Button} variant="ghost" icon="refresh" onClick=${onReset}>Reiniciar datos</${Button}>
        </div>`}
      />
    </div>
  </main>`;
}

function Loading() {
  return html`<div class="boot" role="status" aria-live="polite"><span class="boot__mark" aria-hidden="true"></span><span>Cargando…</span></div>`;
}

function NotFound() {
  return html`<main class="page page--center">
    <div class="container container--narrow">
      <${EmptyState}
        icon="search"
        title="No encontramos esta página"
        text="Revise el enlace o vuelva al inicio."
        action=${html`<div class="cluster cluster--center">
          <${Button} href="#/" icon="home">Ir al inicio</${Button}>
          <${Button} variant="secondary" href="#/demo">Portada de la demo</${Button}>
        </div>`}
      />
    </div>
  </main>`;
}

// Al cambiar de ruta (no en la primera carga), el foco se queda en un enlace que ya no existe: va al título de la
// vista nueva para que el teclado y el lector de pantalla sepan dónde están (WCAG 2.4.3 y 4.1.3). Si la vista ya
// movió el foco (el flujo lo pone en su pregunta), se respeta.
let focusOnNextView = false;

function focusNewView() {
  const active = document.activeElement;
  const app = document.getElementById('app');
  if (active && active !== document.body && active.isConnected && app?.contains(active)) return;
  const target = app?.querySelector('main h1') || app?.querySelector('h1') || app?.querySelector('main');
  if (!target) return;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

function RouteView({ route, location }) {
  const { mod, error } = useLazyModule(route);
  useEffect(() => {
    if (!mod || !focusOnNextView) return;
    focusOnNextView = false;
    focusNewView();
  }, [mod, location.path]);
  const isLanding = route.name === 'landing';
  // Hero estático de index.html (DISENO.md §5.3): main.js no lo borra en la landing. La landing lo retira en su
  // useLayoutEffect al montar; este efecto (del padre, corre después) es la red de seguridad si no lo hizo.
  // En cualquier otra ruta, o si la landing falla, el shell se retira para que no quede encima de la vista.
  useLayoutEffect(() => {
    if (!isLanding || mod || error) releaseStaticHero();
  }, [isLanding, mod, error]);
  if (error) return html`<${ErrorScreen} error=${error} />`;
  if (!mod) return isLanding && hasStaticHero() ? null : html`<${Loading} />`;
  const View = mod.default;
  if (typeof View !== 'function') return html`<${ErrorScreen} error=${new Error(`El módulo "${route.name}" no exporta un componente por defecto.`)} />`;
  return html`<${View} route=${location} ...${route.props(location.segments, location.query)} />`;
}

function App() {
  const location = useRoute();
  const route = ROUTES.find((r) => r.match(location.segments)) || null;

  useLayoutEffect(() => {
    if (!route) releaseStaticHero(); // ruta desconocida: el hero estático no aplica
  }, [route?.name]);

  useEffect(() => {
    document.body.dataset.area = route?.area || 'none';
    document.title = `${route?.title || 'Página no encontrada'} · Dr. Jesús Ibarra`;
  }, [route?.name]);

  // Al cambiar de ruta, arriba y sin desplazamiento suave (DISENO.md §3.1). En la primera carga manda el navegador.
  const firstPath = useRef(true);
  useLayoutEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    focusOnNextView = true;
  }, [location.path]);

  return html`
    <${ErrorBoundary} key=${route?.name || 'none'}>
      ${route ? html`<${RouteView} route=${route} location=${location} />` : html`<${NotFound} />`}
    </${ErrorBoundary}>
    <${ToastHost} />
  `;
}

applyTheme();
const root = document.getElementById('app');
// El aviso estático "Cargando…" (#boot, fuera de #app) cede su lugar al de Preact; #static-shell se queda (ver RouteView).
document.getElementById('boot')?.remove();
root.textContent = '';
render(html`<${App} />`, root);
