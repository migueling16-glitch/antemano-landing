// Landing del paciente (#/) v2 «Regla y bata» (REDISENO.md §8). Página oficial: sin barra de borrador, sin «demo» ni
// notas «de ejemplo». Lo que falta para publicar (cédula, institución, precios confirmados…) lo marca la app del
// doctor (Configurar); aquí, el sello legal dice «pendiente» mientras falte un dato, nunca un valor inventado.
// Secciones dirigidas por config.landing (orden y activación, v2Order), fechas y cupos reales del motor, precio y
// sedes desde la config. Admite ?src= (ig, fb, google, anuncio, qr, compartir…) en el hash o antes de él para atribuir
// la fuente en WhatsApp y en el flujo, y ?ir=<id de sección> para llegar a una sección (p. ej., ?ir=doctor desde la
// página de sede). El hero estático de index.html se retira antes del primer pintado (releaseStaticHero).
// Eventos (§4.5): page_view_landing{src}, section_view{seccion, orden} y cta_click{posicion, canal…}.
import { html, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from '../vendor.js';
import { releaseStaticHero } from '../ui/dom.js';
import { href } from '../router.js';
import { useLiveData } from './hooks.js';
import {
  ensureLandingStyles, resolveSource, sourceParams, sourceKey, whatsappHref, withSearchParams, nextDatesBySede, track,
} from './lib.js';
import { LANDING_SECTIONS } from './sections.js';
import { Barra, Pie, useRevelado } from './v2-parts.js';
import { landingCopy, v2Order, placesFor, homeCity } from './v2-lib.js';

ensureLandingStyles();

export default function Landing({ route }) {
  const { config, appointments, now } = useLiveData();
  const routeQuery = route?.query || {};
  const query = useMemo(() => withSearchParams(routeQuery), [routeQuery]);
  const source = useMemo(() => resolveSource(config, query), [config, query.src, query.origen, query.pagina]);
  const params = sourceParams(query);
  const rootRef = useRef(null);

  // El shell estático (#static-shell) sale en el mismo commit que monta esta página: sin destello ni salto.
  useLayoutEffect(() => {
    releaseStaticHero();
  }, []);

  const order = v2Order(config);
  const orderKey = order.join(',');
  useEffect(() => {
    track('page_view_landing', { src: sourceKey(query) });
  }, []);

  // Título de la pestaña como el de la maqueta v2 («Dr. Jesús Ibarra · Ortodoncia en Durango»). main.js fija el de
  // la ruta en un efecto del padre (corre después): se vuelve a aplicar en la siguiente tarea.
  const tabTitle = `${config.doctor?.displayName || config.doctor?.fullName || ''} · Ortodoncia en ${homeCity(config)}`;
  useEffect(() => {
    document.title = tabTitle;
    const id = setTimeout(() => {
      document.title = tabTitle;
    }, 0);
    return () => clearTimeout(id);
  }, [tabTitle]);
  const onSeen = useCallback((key) => track('section_view', { seccion: key, orden: order.indexOf(key) + 1 }), [orderKey]);
  const cta = useCallback((posicion, canal, extra = {}) => track('cta_click', { posicion, canal, ...extra }), []);

  // ?ir=doctor (enlace «Conocer al doctor» de la página de sede): baja a esa sección al montar.
  useEffect(() => {
    const id = query.ir;
    if (!id || !order.includes(id)) return;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [query.ir]);

  const nextDates = useMemo(() => nextDatesBySede(config, appointments, now, 2), [config, appointments, now]);
  const places = useMemo(() => placesFor(config, nextDates, now), [config, nextDates, now]);
  const copy = useMemo(() => landingCopy(config), [config]);
  const bookHref = (extra = {}) => href('/agendar', { ...params, ...extra });

  const ctx = {
    config,
    appointments,
    now,
    nextDates,
    places,
    copy,
    bookHref,
    // Páginas de sede (#/sede/<slug>) conservan la fuente del tráfico.
    sedeHref: (sede) => href(`/sede/${sede.slug || sede.id}`, { src: params.src }),
    waHref: whatsappHref(config, { sourceLabel: source.label }),
    onSeen,
    cta,
  };

  useRevelado(rootRef, orderKey);

  return html`<div class="lp2" ref=${rootRef}>
    <${Barra} config=${config} ctaHref=${bookHref()} watchKey=${orderKey} />
    <main id="contenido">
      ${order.map((id) => {
        const SectionView = LANDING_SECTIONS[id];
        return SectionView ? html`<${SectionView} key=${id} ctx=${ctx} />` : null;
      })}
    </main>
    <${Pie} config=${config} />
  </div>`;
}
