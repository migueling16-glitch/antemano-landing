// Secciones de la landing (#/) v2 «Regla y bata» (REDISENO.md §8): héroe · 7 años · doctor · valoración · lugares ·
// preguntas · cierre (el pie lo pone Landing.js). Las ordena y activa config.landing (v2Order). Cada sección recibe
// ctx (ver Landing.js): { config, appointments, now, nextDates, places, copy, bookHref(params), sedeHref(sede), waHref,
// onSeen(key), cta(posicion, canal, extra) }.
// Datos (nombre, cédula, precio, sedes, direcciones, días y próximas fechas) de la config y del motor; textos de v2-lib.
// Movimiento: el titular sube una vez (CSS); titulares, textos, fotos, reglas y filetes se revelan al entrar en vista
// (data-rv, ver useRevelado). Precio, fechas, días, horarios y cédula nunca se animan.
import { html } from '../vendor.js';
import { useTrack } from '../ui/motion.js';
import { Boton, Externo, Foto, Regla, Sello } from './v2-parts.js';
import {
  splitTitle, nameLines, priceText, placesTitle, whatsappDisplay, doctorAlt, FOTOS, COPY,
} from './v2-lib.js';

/** Escalón del revelado como estilo en línea (--rv-i), 0 a 3. */
const step = (i) => `--rv-i:${Math.min(3, Math.max(0, i))}`;

// ---------------------------------------------------------------------------
// 1 · Héroe (marino + doctor-hero-marino.jpg). Domina el titular junto al rostro; la ficha en mono, quieta.

function HeroSection({ ctx }) {
  const { config, copy, places } = ctx;
  const ref = useTrack('hero', ctx.onSeen);
  const title = splitTitle(copy.heroTitle);
  const price = priceText(config);
  const rows = [
    ...(price ? [{ key: 'precio', label: 'Valoración', value: price }] : []),
    ...places.map((p) => ({ key: p.sede.id, label: p.sede.name, value: p.dato })),
  ];
  return html`<section class="lp2-heroe lp2-marino" id="hero" aria-labelledby="lp2-h1" ref=${ref}>
    <div class="lp2-heroe__foto">
      <img src=${FOTOS.heroe.src} width=${FOTOS.heroe.width} height=${FOTOS.heroe.height} fetchpriority="high" alt=${doctorAlt(config)} />
    </div>
    <div class="lp2-wrap lp2-heroe__capa">
      <div class="lp2-heroe__texto">
        <h1 class="lp2-display lp2-heroe__titulo" id="lp2-h1">
          <span>${title.lead}</span>${title.em && html` <em>${title.em}</em>`}${title.tail && html` <span>${title.tail}</span>`}
        </h1>
        <div class="lp2-heroe__pie">
          ${copy.heroSubtitle && html`<p class="lp2-cuerpo lp2-heroe__apoyo">${copy.heroSubtitle}</p>`}
          <${Boton} id="hero-cta" href=${ctx.bookHref()} onClick=${() => ctx.cta('hero', 'agendar')}>${copy.ctaPrimary}</${Boton}>
        </div>
      </div>
      ${rows.length > 0 &&
      html`<div class="lp2-heroe__base">
        <dl class="lp2-ficha" style=${`--n:${rows.length}`}>
          ${rows.map((r) => html`<div key=${r.key}><dt class="lp2-etiqueta">${r.label}</dt><dd class="lp2-dato">${r.value}</dd></div>`)}
        </dl>
      </div>`}
    </div>
    <div class="lp2-heroe__regla"><${Regla} base /></div>
  </section>`;
}

// ---------------------------------------------------------------------------
// 2 · A tiempo (blanco frío + arcos). Domina el «7»; la fuente es la AAO (enlace de config.landing.aao).

function ATiempoSection({ ctx }) {
  const { copy } = ctx;
  const t = copy.aTiempo;
  const ref = useTrack('a_tiempo', ctx.onSeen);
  return html`<section class="lp2-siete" id="a_tiempo" aria-labelledby="lp2-t-siete" ref=${ref}>
    <div class="lp2-wrap lp2-grid">
      <h2 class="lp2-siete__h" id="lp2-t-siete">
        <span class="lp2-cifra" data-rv="texto">${t.figure}</span> <span class="lp2-h2" data-rv="texto" style=${step(1)}>${t.title}</span>
      </h2>
      <div class="lp2-siete__txt" data-rv="texto" style=${step(2)}>
        ${t.text && html`<p class="lp2-cuerpo lp2-gris">${t.text}</p>`}
        ${copy.aaoUrl && html`<p class="lp2-etiqueta lp2-gris"><${Externo} href=${copy.aaoUrl} class="">${t.source || COPY.aTiempo.source}</${Externo}></p>`}
      </div>
      <${Foto} class="lp2-siete__foto" ...${FOTOS.arcos} />
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// 3 · El doctor (blanco + retrato a color). El nombre es la única serif; aquí vive el sello legal (art. 19).

function DoctorSection({ ctx }) {
  const { config, copy } = ctx;
  const d = config.doctor || {};
  const ref = useTrack('doctor', ctx.onSeen);
  const lines = nameLines(d.fullName || d.displayName);
  // Con una foto real capturada por el doctor (doctor.photoUrl) se usa esa, sin el recorte de la foto de estudio.
  const own = Boolean(d.photoUrl);
  return html`<section class="lp2-seccion lp2-doctor" id="doctor" aria-labelledby="lp2-t-doc" ref=${ref}>
    <div class="lp2-wrap lp2-grid">
      <${Foto}
        class=${`lp2-doctor__foto${own ? ' lp2-doctor__foto--propia' : ''}`}
        src=${own ? d.photoUrl : FOTOS.retrato.src}
        width=${FOTOS.retrato.width}
        height=${FOTOS.retrato.height}
        alt=${doctorAlt(config, true)}
      />
      <div class="lp2-doctor__texto">
        <h2 class="lp2-h2 lp2-doctor__nombre" id="lp2-t-doc" data-rv="texto">
          ${lines.map((line, i) => html`${i > 0 && html`<br />`}${line}`)}
        </h2>
        ${copy.trustLine && html`<p class="lp2-cuerpo lp2-doctor__frase" data-rv="texto" style=${step(1)}>${copy.trustLine}</p>`}
        <${Sello} config=${config} class="lp2-doctor__sello" />
      </div>
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// 4 · La valoración (marino + espejo y explorador). Domina el precio; los pasos van sobre la regla.

function ValoracionSection({ ctx }) {
  const { config, copy } = ctx;
  const ref = useTrack('valoracion', ctx.onSeen);
  const price = priceText(config);
  const steps = copy.steps;
  const n = steps.length;
  // Tableta y escritorio: n − 1 columnas; el paso k arranca en su marca y el último termina en la del 100 %.
  const column = (i) => (n < 2 ? 1 : Math.min(i, n - 2) + 1);
  return html`<section class="lp2-valoracion lp2-marino" id="valoracion" aria-labelledby="lp2-t-val" ref=${ref}>
    <div class="lp2-wrap lp2-grid lp2-val">
      <h2 class="lp2-h2 lp2-val__h" id="lp2-t-val" data-rv="texto">${COPY.valoracionTitle}</h2>
      ${price && html`<p class="lp2-val__precio">${price}</p>`}
      <${Foto} class="lp2-val__foto" ...${FOTOS.espejo} />
      ${n > 0 &&
      html`<ol class="lp2-val__pasos" style=${`--n:${n};--cols:${Math.max(1, n - 1)}`} data-rv="regla">
        ${steps.map(
          (title, i) => html`<li
            key=${title}
            class=${i === n - 1 && n > 1 ? 'lp2-val__ultimo' : undefined}
            style=${`grid-column:${column(i)}`}
          >
            <span class="lp2-etiqueta" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
            <h3 class="lp2-titulo" data-rv="texto" style=${step(i + 1)}>${title}</h3>
          </li>`,
        )}
      </ol>`}
      <div class="lp2-val__accion">
        <${Boton} id="valoracion-cta" href=${ctx.bookHref()} onClick=${() => ctx.cta('valoracion', 'agendar')}>${copy.ctaPrimary}</${Boton}>
        <p class="lp2-cuerpo lp2-gris">${COPY.valoracionNote}</p>
      </div>
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// 5 · Lugares (blanco, sin foto). Nombre y dato en la misma línea base; los filetes se trazan al entrar.

function SedesSection({ ctx }) {
  const { places } = ctx;
  const ref = useTrack('sedes', ctx.onSeen);
  if (!places.length) return null;
  return html`<section class="lp2-seccion lp2-lugares" id="sedes" aria-labelledby="lp2-t-lug" ref=${ref}>
    <div class="lp2-wrap">
      <h2 class="lp2-h2" id="lp2-t-lug" data-rv="texto">${placesTitle(places.length)}</h2>
      <ul class="lp2-lugares__lista">
        ${places.map(({ sede, dato, short }, i) => {
          const page = ctx.sedeHref(sede);
          const aliada = sede.kind === 'aliada';
          let link = null;
          if (aliada && page) link = html`<a class="lp2-enlace" href=${page} onClick=${() => ctx.cta('sedes', 'sede', { sede: sede.id })}>Ver fechas</a>`;
          else if (sede.mapsUrl) link = html`<${Externo} href=${sede.mapsUrl} onClick=${() => ctx.cta('sedes', 'mapa', { sede: sede.id })}>Cómo llegar</${Externo}>`;
          else if (page) link = html`<a class="lp2-enlace" href=${page}>Ver horario</a>`;
          return html`<li key=${sede.id} class="lp2-lugar lp2-grid" data-rv="filete" style=${step(i)}>
            <h3 class="lp2-titulo lp2-lugar__nombre">${sede.name}</h3>
            <p class="lp2-cuerpo lp2-lugar__dir">${short}${short && link && html`<br />`}${link}</p>
            <p class="lp2-dato lp2-lugar__dato">${dato}</p>
          </li>`;
        })}
      </ul>
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// 6 · Preguntas (blanco frío, sin foto): 3 cortas y abiertas, nada detrás de un clic.

function FaqSection({ ctx }) {
  const faqs = ctx.copy.faqs;
  const ref = useTrack('faq', ctx.onSeen);
  if (!faqs.length) return null;
  return html`<section class="lp2-seccion lp2-preguntas" id="faq" aria-labelledby="lp2-t-faq" ref=${ref}>
    <div class="lp2-wrap lp2-grid">
      <h2 class="lp2-h2" id="lp2-t-faq" data-rv="texto">${COPY.faqTitle}</h2>
      <dl class="lp2-faq">
        ${faqs.map(
          (f, i) => html`<div key=${f.id || f.q} data-rv="filete" style=${step(i)}>
            <dt class="lp2-titulo">${f.q}</dt>
            <dd class="lp2-cuerpo">${f.a}</dd>
          </div>`,
        )}
      </dl>
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// 7 · Cierre (marino). Domina la frase; el último botón y WhatsApp como enlace con el número.

function CierreSection({ ctx }) {
  const { config, copy } = ctx;
  const ref = useTrack('cierre', ctx.onSeen);
  const phone = whatsappDisplay(config);
  return html`<section class="lp2-seccion lp2-marino lp2-cierre" id="cierre" aria-labelledby="lp2-t-cierre" ref=${ref}>
    <div class="lp2-wrap">
      <h2 class="lp2-display" id="lp2-t-cierre" data-rv="texto">${copy.valorar.title}</h2>
      <div class="lp2-grid lp2-cierre__pie">
        ${copy.valorar.text && html`<p class="lp2-cuerpo" data-rv="texto" style=${step(1)}>${copy.valorar.text}</p>`}
        <div class="lp2-cierre__accion">
          <${Boton} id="cierre-cta" href=${ctx.bookHref()} onClick=${() => ctx.cta('cierre', 'agendar')}>${copy.ctaPrimary}</${Boton}>
          ${phone &&
          html`<${Externo} href=${ctx.waHref} class="lp2-enlace lp2-cuerpo" onClick=${() => ctx.cta('cierre', 'whatsapp')}>
            WhatsApp <span class="lp2-nowrap">${phone}</span>
          </${Externo}>`}
        </div>
      </div>
    </div>
  </section>`;
}

/** Mapa id → componente (ids de REDISENO.md §8). El pie legal lo dibuja siempre Landing.js. */
export const LANDING_SECTIONS = {
  hero: HeroSection,
  a_tiempo: ATiempoSection,
  doctor: DoctorSection,
  valoracion: ValoracionSection,
  sedes: SedesSection,
  faq: FaqSection,
  cierre: CierreSection,
};
