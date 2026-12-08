// Página por sede (#/sede/<slug>) v2 «Regla y bata» (REDISENO.md §10): para quien llega de la clínica aliada (o del
// enlace de una sede), ver la fecha y agendar. 80 palabras como máximo; no repite la landing.
// 1. Héroe marino: etiqueta (clínica · ciudad), H1 a --t-h2, la fecha a --t-display (domina), horario y cupo reales
//    en mono, «Agendar en {lugar}» y «Otra fecha». La regla a sangre en la base, como en la landing.
// 2. Cómo llegar (blanco): dirección, indicación de llegada y «Abrir en Maps». Sin foto de fachada ni de lugar
//    (regla de Miguel); la placa de detalle es equipo de ortodoncia.
// 3. Una línea en mono: valoración y precio con el doctor, y «Conocer al doctor» (landing, sección del doctor).
// 4. Pie con la línea legal (nombre, institución y cédula; «pendiente» mientras falten).
// Sin fecha dentro de la ventana (routing.waitlistWeeks): «Sin fecha por ahora» y lista de espera (crea un lead con
// flags.waitlist). Sedes por confirmar: solo en la vista previa del doctor (?vista=previa); en público, una página
// neutra con las sedes publicadas. Datos de la config y del motor; nada inventado.
import { html, useEffect, useMemo, useRef, useState } from '../vendor.js';
import { ensureStylesheet } from '../ui/dom.js';
import { href } from '../router.js';
import { createLead } from '../store.js';
import { questionByKey, questionText, weeklyHoursLines, fmtPhone } from '../engine/index.js';
import { useLiveData } from './hooks.js';
import {
  ensureLandingStyles, findSede, ownSede, resolveSource, sedeAvailability, whatsappHref, spotsText, nextText, isVisitDate,
  validateContact, phoneDigits, sedeShortName, shortDay, hoursRange, withSearchParams, track, publicSedes, dayLabel,
  privacyHref, scrollToId,
} from './lib.js';
import { Barra, Boton, Externo, Foto, Regla, Pie, useRevelado } from './v2-parts.js';
import {
  cityShort, homeCity, addressLong, arrivalLine, daysLabel, priceText, legalSeal, FOTOS,
} from './v2-lib.js';

ensureLandingStyles();
ensureStylesheet('sp-sede-styles', new URL('./sede.css', import.meta.url).href);

export default function SedePage({ slug, query = {} }) {
  const { config, appointments, now } = useLiveData();
  const sede = findSede(config, slug);
  if (!sede) return html`<${SedeNotFound} config=${config} />`;
  // Una sede por confirmar no se publica: fuera de la vista previa del doctor se ve una página neutra, sin su nombre,
  // con las sedes publicadas. Nunca un rechazo.
  if (sede.toConfirm && query.vista !== 'previa') {
    return html`<${SedeNotFound} config=${config} title="Aquí todavía no hay fechas." text="Puede agendar en los lugares donde ya atiende el doctor:" />`;
  }
  return html`<${SedeView} config=${config} appointments=${appointments} now=${now} sede=${sede} query=${withSearchParams(query)} />`;
}

function SedeView({ config, appointments, now, sede, query }) {
  const rootRef = useRef(null);
  const aliada = sede.kind === 'aliada';
  const pageSlug = sede.slug || sede.id;
  const src = query.src || query.origen || null;
  const info = useMemo(() => sedeAvailability(config, appointments, sede, now, { limit: 6 }), [config, appointments, sede, now]);
  const source = useMemo(() => resolveSource(config, { src, pagina: pageSlug }), [config, src, pageSlug]);

  const d = config.doctor || {};
  const city = cityShort(sede);
  const own = ownSede(config);
  const ownCity = homeCity(config);
  const place = aliada ? city || sedeShortName(sede) : sedeShortName(sede);
  const bookHref = href('/agendar', { sede: sede.id, src, ref: pageSlug });
  const waitlist = Boolean(sede.toConfirm || info.waitlist || !info.next);
  const toWaitlist = () => scrollToId('lista-espera', { focus: true });
  const cta = (canal) => track('cta_click', { posicion: 'sede', canal, sede: sede.id });

  useEffect(() => {
    const text = `${sede.name} · ${d.displayName || ''}`.trim();
    document.title = text;
    // main.js fija el título de la ruta en un efecto del padre (corre después): se vuelve a aplicar.
    const id = setTimeout(() => {
      document.title = text;
    }, 0);
    return () => clearTimeout(id);
  }, [sede.id]);

  useRevelado(rootRef, `${sede.id}:${waitlist}`);

  return html`<div class="lp2 sp2" ref=${rootRef}>
    <${Barra}
      config=${config}
      ctaHref=${waitlist ? '#lista-espera' : bookHref}
      onCta=${waitlist ? toWaitlist : undefined}
      ctaLabel=${waitlist ? 'Avisarme' : 'Agendar'}
      watchKey=${`${sede.id}:${waitlist}`}
      posicion="sede_barra"
    />
    <main id="contenido">
      <${SedeHero}
        config=${config}
        sede=${sede}
        info=${info}
        now=${now}
        city=${city}
        ownCity=${aliada && own && own.id !== sede.id ? ownCity : ''}
        place=${place}
        bookHref=${bookHref}
        waitlist=${waitlist}
        onWaitlist=${toWaitlist}
        onBook=${() => cta('agendar')}
      />
      ${waitlist && html`<${WaitlistSection} config=${config} sede=${sede} source=${source} />`}
      <${LlegarSection} sede=${sede} onMap=${() => cta('mapa')} />
      <section class="sp2-linea" aria-label="La valoración">
        <div class="lp2-wrap">
          <p class="lp2-etiqueta">
            ${priceText(config) && html`<span class="lp2-nowrap">Valoración ${priceText(config)}</span> · `}
            <span>con el ${legalSeal(config).name.replace(/^el\s+/i, '')}</span> ·${' '}
            <a class="lp2-enlace" href=${href('/', { ir: 'doctor', src })}>Conocer al doctor</a>
          </p>
        </div>
      </section>
    </main>
    <${Pie} config=${config} />
  </div>`;
}

/**
 * Héroe de la sede. Aliada con fecha: la próxima visita con cupo («Sáb 12 dic») domina; debajo el horario de ese día
 * y los lugares que quedan (cupo real del motor). Sede propia: los días de consulta («Lun a sáb») y su horario.
 * Sin fecha: «Sin fecha por ahora» y el botón lleva a la lista de espera.
 */
function SedeHero({ config, sede, info, now, city, ownCity, place, bookHref, waitlist, onWaitlist, onBook }) {
  const aliada = sede.kind === 'aliada';
  const next = info.next;
  const visitDay = Boolean(next && isVisitDate(sede, next.date));
  const weekly = !aliada || !visitDay ? daysLabel(sede.weeklyHours) : '';
  const label = aliada ? `${sede.partnerName || sede.name} · ${city}` : `${sede.name}${city ? ` · ${city}` : ''}`;
  const title = ownCity && city && city !== ownCity
    ? `Ortodoncia en ${city}, sin viajar a ${ownCity}.`
    : `Ortodoncia en ${place}, con el ${(config.doctor?.displayName || '').replace(/^el\s+/i, '')}.`;

  let display;
  let facts = [];
  if (waitlist) {
    display = 'Sin fecha por ahora';
    if (next) facts = [`Próxima publicada: ${shortDay(next.date, now)}`];
  } else if (visitDay) {
    display = dayLabel(next.date, now);
    facts = [hoursRange(next.start, next.end), next.remainingStandard > 0 ? spotsText(next.remainingStandard) : ''];
  } else {
    display = weekly || dayLabel(next.date, now);
    facts = [...weeklyHoursLines(sede.weeklyHours || []), `Próximo horario: ${nextText(next, sede, now)}`];
  }
  facts = facts.filter(Boolean);
  // Otra fecha de visita con cupo (aliada), como enlace al flujo con la sede ya elegida.
  const other = !waitlist && aliada
    ? (info.visits || []).find((v) => isVisitDate(sede, v.date) && v.date !== next?.date && (v.remainingStandard == null || v.remainingStandard > 0))
    : null;

  return html`<section class="sp2-heroe lp2-marino" id="hero" aria-labelledby="sp2-h1">
    <div class="lp2-wrap sp2-heroe__capa">
      <p class="lp2-etiqueta lp2-gris sp2-heroe__etiqueta">${label}</p>
      <h1 class="lp2-h2 sp2-heroe__titulo" id="sp2-h1">${title}</h1>
      <div class="sp2-heroe__dato">
        <p class="lp2-display sp2-heroe__fecha">${display}</p>
        ${facts.length > 0 && html`<p class="lp2-dato sp2-heroe__hechos">${facts.map((f, i) => html`${i > 0 && html`<span class="sp2-sep" aria-hidden="true"> · </span>`}<span class="lp2-nowrap sp2-hecho">${f}</span>`)}</p>`}
      </div>
      <div class="sp2-heroe__accion">
        ${waitlist
          ? html`<${Boton} id="hero-cta" onClick=${onWaitlist}>Avisarme cuando haya fecha</${Boton}>`
          : html`<${Boton} id="hero-cta" href=${bookHref} onClick=${onBook}>Agendar en ${place}</${Boton}>`}
        ${other && html`<a class="lp2-etiqueta lp2-enlace sp2-heroe__otra" href=${bookHref} onClick=${onBook}>Otra fecha: ${shortDay(other.date, now)}</a>`}
      </div>
    </div>
    <div class="lp2-heroe__regla"><${Regla} base /></div>
  </section>`;
}

/** Cómo llegar: dirección completa, la indicación de llegada y Maps. Placa de detalle de equipo (sin lugares). */
function LlegarSection({ sede, onMap }) {
  const address = addressLong(sede);
  const arrival = arrivalLine(sede);
  return html`<section class="lp2-seccion sp2-llegar" aria-labelledby="sp2-t-llegar">
    <div class="lp2-wrap lp2-grid">
      <div class="sp2-llegar__texto">
        <h2 class="lp2-h2" id="sp2-t-llegar" data-rv="texto">Cómo llegar</h2>
        <p class="lp2-cuerpo sp2-llegar__dir" data-rv="texto" style="--rv-i:1">${address || 'Le damos la dirección por WhatsApp.'}</p>
        ${arrival && address && html`<p class="lp2-cuerpo lp2-gris" data-rv="texto" style="--rv-i:2">${arrival}</p>`}
        ${address && sede.mapsUrl && html`<p class="lp2-cuerpo sp2-llegar__mapa"><${Externo} href=${sede.mapsUrl} onClick=${onMap}>Abrir en Maps</${Externo}></p>`}
      </div>
      <${Foto} class="sp2-llegar__foto" ...${FOTOS.pinza} />
    </div>
  </section>`;
}

// ---------------------------------------------------------------------------
// Lista de espera: datos mínimos y aviso de privacidad; crea un lead con flags.waitlist (canal web).

function WaitlistSection({ config, sede, source }) {
  return html`<section class="lp2-seccion sp2-espera" id="lista-espera" aria-labelledby="sp2-t-espera" tabindex="-1">
    <div class="lp2-wrap lp2-grid">
      <div class="sp2-espera__intro">
        <h2 class="lp2-h2" id="sp2-t-espera">Le avisamos cuando haya fecha.</h2>
        <p class="lp2-cuerpo lp2-gris">Le escribimos por WhatsApp en cuanto el doctor publique una fecha en ${sede.name}.</p>
      </div>
      <${WaitlistForm} config=${config} sede=${sede} source=${source} />
    </div>
  </section>`;
}

function Campo({ label, error, id, children }) {
  return html`<div class=${`sp2-campo${error ? ' sp2-campo--error' : ''}`}>
    <label class="lp2-etiqueta" for=${id}>${label}</label>
    ${children}
    ${error && html`<p class="lp2-cuerpo sp2-error" id=${`${id}-error`} role="alert">${error}</p>`}
  </div>`;
}

function Casilla({ checked, onChange, error, id, children }) {
  return html`<div class="sp2-casilla-wrap">
    <label class="sp2-casilla" for=${id}>
      <input
        type="checkbox"
        id=${id}
        checked=${checked}
        onChange=${(e) => onChange(e.currentTarget.checked)}
        aria-invalid=${error ? 'true' : undefined}
        aria-describedby=${error ? `${id}-error` : undefined}
      />
      <span class="lp2-cuerpo">${children}</span>
    </label>
    ${error && html`<p class="lp2-cuerpo sp2-error" id=${`${id}-error`} role="alert">${error}</p>`}
  </div>`;
}

function WaitlistForm({ config, sede, source }) {
  const who = questionByKey(config, 'para_quien');
  const transfer = (config.legal?.transfers || []).find((t) => t.id === 'clinica');
  const [form, setForm] = useState({ name: '', whatsapp: '', para: '', privacy: false, marketing: false, transfers: false });
  const [errors, setErrors] = useState({});
  const [done, setDone] = useState(null);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const input = (key) => (e) => set(key)(e.currentTarget.value);

  const submit = (e) => {
    e.preventDefault();
    const found = validateContact(form);
    if (who && !form.para) found.para = 'Elija para quién es.';
    setErrors(found);
    const first = ['name', 'whatsapp', 'para', 'privacy'].find((k) => found[k]);
    if (first) {
      document.getElementById(`sp2-${first}`)?.focus();
      return;
    }
    const option = who?.options?.find((o) => o.id === form.para);
    const whatsapp = fmtPhone(phoneDigits(form.whatsapp));
    createLead({
      answers: {
        ...(form.para ? { para_quien: form.para } : {}),
        sede: sede.id,
        contacto: {
          name: form.name.trim(),
          whatsapp,
          relation: option?.segment === 'adulto' ? 'Paciente' : '',
          patientName: option?.segment === 'adulto' ? form.name.trim() : '',
          privacy: form.privacy,
          marketing: form.marketing,
          transfers: Boolean(form.transfers && sede.kind === 'aliada'),
        },
      },
      channel: 'web',
      source: source.leadSource || `${sede.name} (lista de espera)`,
      ctx: { completed: false },
      flags: { waitlist: true },
      notes: `Lista de espera de ${sede.name}: avisar por WhatsApp cuando se publique una fecha.`,
      firstResponseSec: 2,
    });
    track('cta_click', { posicion: 'sede', canal: 'lista_espera', sede: sede.id });
    setDone({ whatsapp });
  };

  if (done) {
    return html`<div class="sp2-form sp2-listo" role="status">
      <p class="lp2-titulo">Listo, quedó en la lista.</p>
      <p class="lp2-cuerpo lp2-gris">Le escribimos al <span class="lp2-dato">${done.whatsapp}</span> en cuanto haya fecha en ${sede.name}.</p>
    </div>`;
  }

  return html`<form class="sp2-form" onSubmit=${submit} novalidate>
    <${Campo} label="Su nombre" id="sp2-name" error=${errors.name}>
      <input class="sp2-input" id="sp2-name" value=${form.name} onInput=${input('name')} autocomplete="name" required
        aria-invalid=${errors.name ? 'true' : undefined} aria-describedby=${errors.name ? 'sp2-name-error' : undefined} />
    </${Campo}>
    <${Campo} label="WhatsApp (10 dígitos)" id="sp2-whatsapp" error=${errors.whatsapp}>
      <input class="sp2-input" id="sp2-whatsapp" type="tel" inputmode="tel" value=${form.whatsapp} onInput=${input('whatsapp')}
        autocomplete="tel-national" required aria-invalid=${errors.whatsapp ? 'true' : undefined}
        aria-describedby=${errors.whatsapp ? 'sp2-whatsapp-error' : undefined} />
    </${Campo}>
    ${who &&
    html`<${Campo} label=${questionText(who, {}, config)} id="sp2-para" error=${errors.para}>
      <select class="sp2-input" id="sp2-para" value=${form.para} onChange=${input('para')} required
        aria-invalid=${errors.para ? 'true' : undefined} aria-describedby=${errors.para ? 'sp2-para-error' : undefined}>
        <option value="" disabled>Elija una opción</option>
        ${who.options.map((o) => html`<option key=${o.id} value=${o.id}>${o.label}</option>`)}
      </select>
    </${Campo}>`}
    <${Casilla} id="sp2-privacy" checked=${form.privacy} onChange=${set('privacy')} error=${errors.privacy}>
      Acepto el <a class="lp2-enlace" href=${privacyHref(config)} target="_blank" rel="noopener">aviso de privacidad<span class="lp2-sr"> (se abre en otra pestaña)</span></a>.
    </${Casilla}>
    ${config.legal?.marketingConsentText &&
    html`<${Casilla} id="sp2-marketing" checked=${form.marketing} onChange=${set('marketing')}>${config.legal.marketingConsentText}</${Casilla}>`}
    ${transfer && sede.kind === 'aliada' &&
    html`<${Casilla} id="sp2-transfers" checked=${form.transfers} onChange=${set('transfers')}>
      Opcional: autorizo compartir mi nombre, teléfono y horario con ${sede.name} para recibirme.
    </${Casilla}>`}
    <div class="sp2-form__enviar"><${Boton} type="submit">Avisarme cuando haya fecha</${Boton}></div>
  </form>`;
}

/**
 * Enlace roto, sede dada de baja o por confirmar: nunca un callejón. Las sedes publicadas y la página principal.
 */
function SedeNotFound({ config, title = 'No encontramos este lugar.', text = 'Puede que el enlace haya cambiado. Estos son los lugares donde atiende el doctor:' }) {
  const rootRef = useRef(null);
  const sedes = publicSedes(config);
  // Sin sede no hay nombre de lugar: el título de la pestaña es el de la landing (no se queda el de la sede anterior).
  const tabTitle = `${config.doctor?.displayName || config.doctor?.fullName || ''} · Ortodoncia en ${homeCity(config)}`;
  useEffect(() => {
    document.title = tabTitle;
    const id = setTimeout(() => {
      document.title = tabTitle;
    }, 0);
    return () => clearTimeout(id);
  }, [tabTitle]);
  return html`<div class="lp2 sp2" ref=${rootRef}>
    <${Barra} config=${config} ctaHref=${href('/agendar')} watchKey="sin-sede" />
    <main id="contenido" class="lp2-seccion sp2-nada">
      <div class="lp2-wrap">
        <h1 class="lp2-h2">${title}</h1>
        <p class="lp2-cuerpo lp2-gris sp2-nada__texto">${text}</p>
        <ul class="sp2-nada__lista">
          ${sedes.map((s) => html`<li key=${s.id}><a class="lp2-titulo lp2-enlace" href=${href(`/sede/${s.slug || s.id}`)}>${s.name}</a></li>`)}
        </ul>
        <p class="lp2-cuerpo"><a class="lp2-enlace" href="#/">Ir a la página principal</a></p>
      </div>
    </main>
    <${Pie} config=${config} />
  </div>`;
}
