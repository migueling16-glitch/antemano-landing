// Piezas compartidas de la landing y las páginas de sede v2 «Regla y bata» (REDISENO.md §5): barra con el logotipo
// y «Agendar», botón con flecha, foto, regla, sello legal y pie. Estilos en landing.css (bloque .lp2).
// Movimiento (§7, ajustado por Miguel): el titular del héroe sube una vez y lo demás se revela al entrar en vista,
// rápido y una sola vez (useRevelado). Precio, fechas, horarios y cédula nunca se animan. Con movimiento reducido
// (sistema o interruptor de la app) todo queda quieto y visible.
import { html, useEffect, useRef, useState } from '../vendor.js';
import { observe, motionMode } from '../ui/motion.js';
import { isLandingHash } from '../ui/dom.js';
import { track, privacyHref } from './lib.js';
import { legalSeal, homeCity } from './v2-lib.js';

// ---------------------------------------------------------------------------
// Barra superior: logotipo (nombre · marca larga de la regla · descriptor) y «Agendar».

/**
 * «Agendar» es enlace mientras se ve algún botón de banda ([data-banda-cta]: héroe, valoración, cierre) y pasa a
 * bloque sólido cuando no se ve ninguno (§5). Observador propio con el margen superior igual al alto de la barra
 * (un botón tapado por la barra cuenta como no visible). Sin IntersectionObserver se queda como enlace.
 * @param {string} watchKey cambia cuando cambian los botones de la página (orden de secciones, lista de espera…)
 */
function useBarraSolida(barRef, watchKey) {
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof IntersectionObserver !== 'function') return undefined;
    let io = null;
    const watch = () => {
      io?.disconnect();
      const buttons = [...document.querySelectorAll('[data-banda-cta]')];
      if (!buttons.length) {
        setSolid(true);
        return;
      }
      const seen = new Set();
      io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target));
          setSolid(seen.size === 0);
        },
        { rootMargin: `-${Math.round(bar.offsetHeight)}px 0px 0px 0px` },
      );
      buttons.forEach((b) => io.observe(b));
    };
    watch();
    // El alto de la barra cambia en 768 y 1024 px: se vuelve a observar con el margen nuevo.
    const queries = ['(min-width: 768px)', '(min-width: 1024px)'].map((q) => matchMedia(q));
    queries.forEach((q) => q.addEventListener?.('change', watch));
    return () => {
      io?.disconnect();
      queries.forEach((q) => q.removeEventListener?.('change', watch));
    };
  }, [watchKey]);
  return solid;
}

/**
 * Barra blanca fija. ctaHref: destino de «Agendar»; onCta: acción en lugar de enlace (lista de espera de la sede).
 * homeHref: el logotipo lleva al inicio; en la landing, si ya está ahí, sube al principio.
 */
export function Barra({ config, ctaHref, onCta, ctaLabel = 'Agendar', watchKey = '', posicion = 'barra' }) {
  const barRef = useRef(null);
  const solid = useBarraSolida(barRef, watchKey);
  const d = config.doctor || {};
  const name = d.displayName || d.fullName || '';
  const city = homeCity(config);
  const desc = `Ortodoncia · ${city}`;
  const onHome = (e) => {
    if (isLandingHash()) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: motionMode() === 'reduced' ? 'auto' : 'smooth' });
    }
  };
  const onClick = (e) => {
    track('cta_click', { posicion, canal: 'agendar' });
    if (onCta) {
      e.preventDefault();
      onCta();
    }
  };
  return html`<header class="lp2-barra" ref=${barRef}>
    <div class="lp2-wrap lp2-barra__in">
      <a class="lp2-marca" href="#/" onClick=${onHome} aria-label=${`${name}, ortodoncia en ${city}, inicio`}>
        <span class="lp2-marca__nombre">${name}</span><span class="lp2-marca__regla" aria-hidden="true"></span><span class="lp2-marca__desc" aria-hidden="true">${desc}</span>
      </a>
      <a class=${`lp2-barra__cta${solid ? ' lp2-barra__cta--solido' : ''}`} id="barra-cta" href=${ctaHref || '#/agendar'} onClick=${onClick}>${ctaLabel}</a>
    </div>
  </header>`;
}

// ---------------------------------------------------------------------------
// Acción: un botón (la inversión de su banda) con su flecha larga, y enlaces.

/** Botón de banda. banda: cuenta para «Agendar» de la barra (data-banda-cta). */
export function Boton({ href, id, onClick, banda = true, children, type }) {
  if (!href) {
    return html`<button class="lp2-boton" id=${id} type=${type || 'button'} onClick=${onClick} data-banda-cta=${banda ? '' : undefined}>
      <span>${children}</span><span class="lp2-flecha" aria-hidden="true"></span>
    </button>`;
  }
  return html`<a class="lp2-boton" id=${id} href=${href} onClick=${onClick} data-banda-cta=${banda ? '' : undefined}>
    <span>${children}</span><span class="lp2-flecha" aria-hidden="true"></span>
  </a>`;
}

/** Enlace externo (Maps, WhatsApp, AAO): pestaña nueva y aviso para lector de pantalla. */
export function Externo({ href, class: className = 'lp2-enlace', onClick, children }) {
  return html`<a class=${className} href=${href} target="_blank" rel="noopener" onClick=${onClick}>${children}<span class="lp2-sr"> (se abre en otra pestaña)</span></a>`;
}

// ---------------------------------------------------------------------------
// Foto: placa sin marco con proporción fija (cero saltos). prioridad: la del héroe (carga normal, fetchpriority).

export function Foto({ src, width, height, alt, class: className, prioridad = false, revelar = true }) {
  return html`<figure class=${`lp2-foto ${className || ''}`} data-rv=${revelar ? 'foto' : undefined}>
    <img
      src=${src}
      width=${width}
      height=${height}
      alt=${alt}
      loading=${prioridad ? undefined : 'lazy'}
      decoding=${prioridad ? undefined : 'async'}
      fetchpriority=${prioridad ? 'high' : undefined}
    />
  </figure>`;
}

/** La regla (la marca): 20 px, máscara SVG en currentColor. base: las marcas suben desde el borde. */
export function Regla({ base = false, revelar = false }) {
  return html`<div class=${`lp2-regla${base ? ' lp2-regla--base' : ''}`} data-rv=${revelar ? 'regla' : undefined} aria-hidden="true"></div>`;
}

// ---------------------------------------------------------------------------
// Sello legal y pie (RLGSMP art. 19): nombre, institución del título y cédula. «pendiente» mientras falten.

/** Sello de la sección del doctor: «Título: {institución}» · «Cédula profesional {número}». */
export function Sello({ config, class: className = '' }) {
  const s = legalSeal(config);
  return html`<p class=${`lp2-etiqueta ${className}`}>
    <span>Título: ${s.institution}</span>
    <span>Cédula profesional: ${s.cedula}</span>
    ${s.specialty && html`<span>Especialidad: ${s.specialty.institution}</span><span>Cédula de especialidad: ${s.specialty.cedula}</span>`}
  </p>`;
}

/** Línea legal del pie: «Dr. Jesús Rodríguez Ibarra · Título: … · Céd. prof. …». */
export function LineaLegal({ config }) {
  const s = legalSeal(config);
  return html`<p class="lp2-etiqueta">
    <span class="lp2-nowrap">${s.name}</span> · <span class="lp2-nowrap">Título: ${s.institution}</span> ·${' '}
    <span class="lp2-nowrap">Céd. prof. ${s.cedula}</span>
    ${s.specialty && html` · <span class="lp2-nowrap">Céd. esp. ${s.specialty.cedula}</span>`}
  </p>`;
}

export function Pie({ config }) {
  return html`<footer class="lp2-pie lp2-marino">
    <div class="lp2-wrap">
      <${LineaLegal} config=${config} />
      <p class="lp2-etiqueta"><a href=${privacyHref(config)}>Aviso de privacidad</a></p>
    </div>
  </footer>`;
}

// ---------------------------------------------------------------------------
// Revelado al entrar en vista (una vez). Mejora progresiva: sin JS, sin IntersectionObserver o con movimiento
// reducido, nada se oculta. Lo que ya está en el primer pantallazo al montar no se anima.
// Marcado: data-rv="texto" (sube y aparece) · "foto" (la placa se descubre de abajo arriba) · "regla" (la regla
// se traza de izquierda a derecha) · "filete" (el filete superior del renglón se traza). data-rv-i: escalón (0-3).
// Usa el observador compartido de ui/motion.js (uno por página).

export function useRevelado(rootRef, watchKey = '') {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || motionMode() === 'reduced' || typeof IntersectionObserver !== 'function') return undefined;
    const limit = (window.innerHeight || 0) * 0.92;
    const stops = [];
    const els = [...root.querySelectorAll('[data-rv]')].filter((el) => !el.hasAttribute('data-rv-estado'));
    const tops = els.map((el) => el.getBoundingClientRect().top);
    els.forEach((el, i) => {
      if (tops[i] < limit) return; // ya a la vista: quieto
      el.setAttribute('data-rv-estado', 'espera');
      const stop = observe(el, (entry) => {
        if (!entry.isIntersecting) return;
        el.setAttribute('data-rv-estado', 'visto');
        stop();
      });
      stops.push(stop);
    });
    return () => {
      stops.forEach((stop) => stop());
      // Lo que seguía esperando vuelve a medirse en la siguiente pasada (o queda visible si la página se va).
      root.querySelectorAll('[data-rv-estado="espera"]').forEach((el) => el.removeAttribute('data-rv-estado'));
    };
  }, [watchKey]);
}
