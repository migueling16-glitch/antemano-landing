// Piezas compartidas por la landing, la página de clínica y el flujo de agendado.
// Todo se lee de config (textos, precios, credenciales) y del motor (fechas y cupos reales).
// Contrato DISENO.md §9.2 (flujo-y-sede las consume sin editarlas): DoctorSign, TakeHomeCard, ValorarBox, ActionBar,
// SedeCard, ValuationCard, DoctorCard, ExampleBadge, FaqList, LegalFooter (con MotionToggle), LandingTopbar y los
// consentimientos. Regla madre: se mueven los marcos, nunca los datos (precio, fecha, cédula y texto legal, quietos).
import { html, useId, useRef } from '../vendor.js';
import {
  Button, Card, Icon, Checkbox, ThemeToggle, Toggle, cx, BrandArch, DataChip, Ficha, FichaRow, Ph, MotionToggle,
  useStickyCta, useTheme, fmtMoney, fmtPhone,
} from '../ui/index.js';
import { href } from '../router.js';
import {
  isPending, businessHoursText, businessHoursLabel, scheduleTexts, CONSULT_HOURS_LABEL, credentialRows, specialtyVerified, publishBlockers,
  fmtDateLong,
} from '../engine/index.js';
import {
  credentialValue, privacySummary, privacyHref, pricesAreExamples, sedeAddress, spotsText, nextText, isVisitDate, sedeHoursLines,
  track, doctorCredential, CEDULA_VERIFY_URL, durationConfirmed, includesConfirmed, valuationPrice, VALUATION_SUMMARY,
  familyShareHref, nextDatesBySede, sedeShortName, shortDay, hoursRange, telHref, FAQ_PRICE_TOKEN, faqAnswerText,
} from './lib.js';
import { useScrolledPast } from './hooks.js';

/** Manejador de clic que registra un evento (§4.5) sin detener la navegación. */
const tracked = (type, data, then) => (event) => {
  track(type, data);
  then?.(event);
};

// ---------------------------------------------------------------------------
// Marca, barra superior y acciones persistentes

/** Línea bajo el nombre: la especialidad solo con cédula verificada; si no, la ciudad (escalón 0). */
export function doctorSubline(config) {
  const d = config.doctor || {};
  return specialtyVerified(config) && d.specialtyLine ? d.specialtyLine : 'Durango, Dgo.';
}

/** Monograma en arco (32 px) + nombre + línea inferior. Mismo marcado que el hero estático de index.html. */
export function BrandMark({ config }) {
  const d = config.doctor;
  return html`<a class="brand-mark" href="#/" aria-label=${`${d.displayName}, inicio`}>
    <${BrandArch} size=${32} />
    <span class="brand-mark__text"><strong>${d.displayName}</strong><small>${doctorSubline(config)}</small></span>
  </a>`;
}

/**
 * Aviso de borrador mientras falten requisitos para publicar (credenciales, aviso revisado, etc.): una píldora
 * compacta "Borrador · no publicado" que despliega «Ver qué falta» con la lista y el enlace al checklist de la app.
 * Solo en la vista previa del doctor (?vista=previa, desde la app): el paciente ve la página oficial, sin barra de
 * borrador (REDISENO.md §2, kill list). El bloqueo de publicación vive en la app (Configurar).
 * La landing y las páginas de sede v2 ya no lo dibujan; lo conserva el aviso de privacidad (AvisoPage.js).
 */
export function PublishBanner({ config }) {
  const preview = typeof location !== 'undefined' && /[?&]vista=previa(&|$)/.test(location.hash || '');
  const missing = preview ? publishBlockers(config) : [];
  if (!missing.length) return null;
  return html`<div class="lp-draft">
    <div class="container">
      <details class="lp-draft__details">
        <summary class="lp-draft__summary">
          <span class="lp-draft__pill">
            <span class="lp-draft__dot" aria-hidden="true"></span>
            <span>Borrador · no publicado</span>
          </span>
          <span class="lp-draft__more">Ver qué falta<span class="sr-only"> para publicar</span> (${missing.length})</span>
        </summary>
        <div class="lp-draft__panel">
          <p class="fw-700">Antes de publicar esta página falta:</p>
          <ul>
            ${missing.map((m) => html`<li key=${m.id}>${m.label}</li>`)}
          </ul>
          <a href="#/app/config">Revisar la lista en la app del doctor</a>
        </div>
      </details>
    </div>
  </div>`;
}

/**
 * Barra superior sólida de 56 px (DISENO.md §5.2): monograma, nombre y "Durango, Dgo.". Desde 640 px suma
 * "Escribir por WhatsApp" (nivel 2) y el CTA (nivel 1), ambos pequeños, y el selector de tema. Sin enlace a la demo
 * (página pública). La usan el flujo (#/agendar) y el aviso (#/aviso); la landing y la sede v2 tienen su Barra.
 * Un solo botón sólido por pantalla visible (§2.3): el CTA de la barra se oculta (sin dejar hueco ni tabulación)
 * mientras se ve #startId (el CTA del hero) o algún #endId (los CTA sólidos de las secciones), con la misma lógica
 * que la barra fija móvil (useStickyCta). Sin #startId en la página (aviso), queda visible.
 * Al bajar más de 8 px suma la sombra (cambio de clase con un centinela; sin eventos de scroll).
 */
export function LandingTopbar({ config, waHref, bookHref, ctaLabel, onCta, startId = 'hero-cta', endId = 'cierre-cta' }) {
  const [sentinel, scrolled] = useScrolledPast(8);
  const ctaShown = useStickyCta({ startId, endId });
  return html`<div class="lp-top-sentinel" ref=${sentinel} aria-hidden="true"></div>
    <header class=${cx('topbar lp-topbar', scrolled && 'is-scrolled')}>
      <div class="container topbar__inner">
        <${BrandMark} config=${config} />
        <div class="cluster cluster--sm lp-topbar__actions">
          ${waHref &&
          html`<${Button}
            variant="secondary"
            size="sm"
            icon="whatsapp"
            href=${waHref}
            class="lp-topbar__cta"
            onClick=${tracked('cta_click', { posicion: 'topbar', canal: 'whatsapp' })}
          ><span class="lp-topbar__long">Escribir por </span>WhatsApp</${Button}>`}
          ${(bookHref || onCta) &&
          html`<${Button}
            size="sm"
            href=${bookHref || undefined}
            class=${cx('lp-topbar__cta lp-topbar__book', !ctaShown && 'is-yielding')}
            aria-hidden=${ctaShown ? undefined : 'true'}
            tabindex=${ctaShown ? undefined : '-1'}
            onClick=${tracked('cta_click', { posicion: 'topbar', canal: 'agendar' }, bookHref ? null : onCta)}
          >${ctaLabel || config.landing.ctaPrimary}</${Button}>`}
          <${ThemeToggle} />
        </div>
      </div>
    </header>`;
}

/**
 * CTA fijo móvil (DISENO.md §5.12), solo bajo 640 px: WhatsApp cuadrado de 44 px (nivel 2, solo ícono) y el CTA
 * primario con dos líneas (etiqueta y nextLabel, "Próxima: Analco, sáb 12 dic"; si no hay fecha, solo la etiqueta).
 * Aparece al dejar atrás #startId y se oculta mientras se ve #endId (useStickyCta + .m-bar.is-shown). Sin #startId
 * en la página, se muestra salvo cuando #endId está a la vista. En escritorio queda el botón flotante de WhatsApp.
 * Con onCta (sin bookHref) el botón principal ejecuta una acción en lugar de navegar (p. ej., lista de espera).
 */
/** endId: id (o lista de ids) de los botones sólidos a los que la barra cede el lugar mientras se ven. */
export function ActionBar({ config, waHref, bookHref, ctaLabel, onCta, nextLabel = '', startId = 'hero-cta', endId = 'cierre-cta' }) {
  const shown = useStickyCta({ startId, endId });
  const label = ctaLabel || config.landing.ctaPrimary;
  return html`
    <div class=${cx('sticky-cta sticky-cta--mobile-only lp-sticky m-bar', shown && 'is-shown')} aria-hidden=${shown ? undefined : 'true'}>
      ${waHref &&
      html`<${Button}
        variant="secondary"
        icon="whatsapp"
        href=${waHref}
        class="btn--icon lp-sticky__wa"
        aria-label="Escribir por WhatsApp"
        title="Escribir por WhatsApp"
        onClick=${tracked('cta_click', { posicion: 'barra', canal: 'whatsapp' })}
      />`}
      <${Button}
        href=${bookHref || undefined}
        class="lp-sticky__cta"
        onClick=${tracked('cta_click', { posicion: 'barra', canal: 'agendar' }, bookHref ? null : onCta)}
      >
        <span class="lp-sticky__label">${label}</span>
        ${nextLabel && html`<span class="lp-sticky__next">${nextLabel}</span>`}
      </${Button}>
    </div>
    ${waHref &&
    html`<a
      class="fab-whatsapp lp-fab"
      href=${waHref}
      target="_blank"
      rel="noopener noreferrer"
      onClick=${tracked('cta_click', { posicion: 'barra', canal: 'whatsapp' })}
    >
      <${Icon} name="whatsapp" size=${22} /><span>${config.landing.ctaWhatsapp}</span>
    </a>`}
  `;
}

// ---------------------------------------------------------------------------
// Credenciales y doctor (RLGSMP Art. 19: institución y cédula en cualquier medio). Nada de esto se anima.

/** Valor de credencial; si está pendiente se muestra marcado (nunca se inventa un número). */
export function Credential({ value }) {
  const text = credentialValue(value);
  return isPending(value) ? html`<span class="lp-pending">${text}</span>` : html`<span>${text}</span>`;
}

/** Enlace "Verificar" (nivel 3) a la consulta pública de cédulas de la SEP, en pestaña nueva, con verify_click. */
export function VerifyLink({ class: className, label = 'Verificar' }) {
  return html`<a
    class=${cx('lp-verify', className)}
    href=${CEDULA_VERIFY_URL}
    target="_blank"
    rel="noopener"
    onClick=${tracked('verify_click', {})}
  >${label}<span class="sr-only"> la cédula en el registro de la SEP (se abre en otra pestaña)</span></a>`;
}

/**
 * Firma del doctor (DISENO.md §5.3): monograma en arco, nombre en 700 y "Cédula profesional [número] · [institución]"
 * en ocre. Con número capturado, enlace "Verificar". Sin número: "Cédula profesional: por confirmar" con su chip
 * (solo en la demo; la compuerta de publicación lo impide en producción). Mismo marcado que el hero estático.
 * size: 40 (hero y fichas) u otro tamaño de BrandArch. as: 'p' (por defecto) o 'div'. verify=false quita el enlace.
 * mark=false quita el monograma (pie de un retrato, que ya lo lleva).
 */
export function DoctorSign({ config, size = 40, as = 'p', class: className, verify = true, mark = true }) {
  const d = config.doctor || {};
  const { cedula, institution } = doctorCredential(config);
  const Tag = as;
  const line = cedula
    ? html`<span class="credential">Cédula profesional ${cedula} · ${institution || html`institución <${DataChip} state="por-confirmar" />`}${verify &&
        html` <${VerifyLink} class="doc-sign__verify" />`}</span>`
    : html`<span class="credential">Cédula profesional: <${DataChip} state="por-confirmar" /></span>`;
  return html`<${Tag} class=${cx('doc-sign', className)}>${mark && html`<${BrandArch} size=${size} />`}<span class="doc-sign__text"><strong>${d.fullName || d.displayName}</strong>${line}</span></${Tag}>`;
}

/**
 * Credenciales (RLGSMP Art. 19): institución del título y cédula profesional siempre; institución del diploma
 * y cédula de especialidad solo con la especialidad verificada. Mismo bloque en landing, páginas de clínica,
 * perfil de WhatsApp, bios y pie de anuncios.
 */
export function CredentialsList({ config }) {
  const d = config.doctor || {};
  return html`<dl class="kv lp-creds">
    <dt>Nombre</dt>
    <dd>${d.fullName}</dd>
    ${credentialRows(config).map(
      ([label, value]) => html`<dt key=${`k-${label}`}>${label}</dt><dd key=${`v-${label}`}><${Credential} value=${value} /></dd>`,
    )}
  </dl>`;
}

/**
 * Ficha de credenciales (estática, sección del doctor): Nombre, Cédula profesional + "Verificar", Institución del
 * título; especialidad solo verificada (escalera de 08-legal §2). Lo pendiente lleva el chip "por confirmar".
 */
export function CredentialsFicha({ config, title }) {
  const d = config.doctor || {};
  const rows = credentialRows(config);
  return html`<${Ficha} title=${title} class="lp-creds-ficha">
    <${FichaRow} label="Nombre">${d.fullName}</${FichaRow}>
    ${rows.map(([label, value]) => {
      const pending = isPending(value);
      const cedula = /^cédula/i.test(label);
      return html`<${FichaRow}
        key=${label}
        label=${label}
        chip=${pending ? 'por-confirmar' : null}
        action=${!pending && cedula ? html`<${VerifyLink} />` : null}
      >${pending ? '' : html`<span class="num">${value}</span>`}</${FichaRow}>`;
    })}
  </${Ficha}>`;
}

/**
 * Retrato en arco 4:5 (foto `doctor-retrato` o marcador "papel de cal") con la firma pegada debajo: ningún retrato
 * sin nombre y cédula a menos de un renglón (§1.2). priority: solo el del primer pantallazo en escritorio.
 */
export function DoctorPortrait({ config, preview = false, priority = false, class: className }) {
  const d = config.doctor || {};
  return html`<${Ph}
    kind="portrait"
    alt=${`Retrato del ${d.fullName || d.displayName}`}
    src=${d.photoUrl || undefined}
    width=${720}
    height=${900}
    priority=${priority}
    shotId="doctor-retrato"
    preview=${preview}
    caption=${html`<${DoctorSign} config=${config} as="span" mark=${false} class="doc-sign--caption" />`}
    class=${cx('lp-portrait', className)}
  />`;
}

/** Tarjeta del doctor: firma (monograma, nombre y cédula), presentación corta y promesa de respuesta. */
export function DoctorCard({ config, compact = false }) {
  const d = config.doctor || {};
  return html`<${Card} class=${cx('lp-doctor', compact && 'lp-doctor--compact')}>
    <${DoctorSign} config=${config} as="div" />
    ${!compact && d.bioShort && html`<p class="lp-doctor__bio">${d.bioShort}</p>`}
    ${!compact && d.responseTimePromise && html`<p class="lp-doctor__promise"><${Icon} name="whatsapp" size=${18} /><span>${d.responseTimePromise}</span></p>`}
  </${Card}>`;
}

/**
 * Video corto del doctor (DISENO.md §5.9): póster, `preload="none"`, reproducción solo al tocar, controles nativos y
 * subtítulos si existen. Sin video no se muestra nada en público; el espacio vacío solo en la vista previa.
 */
export function VideoSlot({ doctor, preview = false }) {
  const url = doctor.videoUrl;
  const played = useRef(false);
  const onPlay = () => {
    if (played.current) return;
    played.current = true;
    track('video_play', {});
  };
  if (url && /\.(mp4|webm|mov)(\?|$)/i.test(url)) {
    return html`<div class="lp-video">
      <video class="lp-video__media" src=${url} poster=${doctor.videoPoster || undefined} controls preload="none" playsinline onPlay=${onPlay}>
        ${doctor.videoCaptionsUrl && html`<track kind="captions" src=${doctor.videoCaptionsUrl} srclang="es" label="Español" default />`}
      </video>
    </div>`;
  }
  if (url) {
    return html`<${Button} variant="secondary" icon="play" href=${url} onClick=${onPlay}>Ver presentación del doctor</${Button}>`;
  }
  if (!preview) return null;
  return html`<div class="lp-video lp-video--empty" role="img" aria-label="Espacio para el video del doctor">
    <span class="lp-video__play" aria-hidden="true"><${Icon} name="play" size=${22} /></span>
    <span class="lp-video__text"><strong>Video de 30 a 45 segundos:</strong> el doctor explica cómo es la primera cita.</span>
    <span class="lp-video__tag">Vista previa: pendiente de grabar</span>
  </div>`;
}

// ---------------------------------------------------------------------------
// Precios (DISENO.md §5.7). Sin animación: la sección quieta.

/** Chip "de ejemplo" mientras los precios no estén confirmados (envoltorio de DataChip). */
export function ExampleBadge({ config }) {
  if (!pricesAreExamples(config)) return null;
  return html`<${DataChip} state="ejemplo" />`;
}

/** Lista con palomitas (qué incluye). */
export function IncludesList({ items = [] }) {
  return html`<ul class="checklist">
    ${items.map(
      (text) => html`<li key=${text} class="checklist__item is-ok">
        <span class="checklist__mark" aria-hidden="true"><${Icon} name="check" size=${14} strokeWidth=${3} /></span>
        <span>${text}</span>
      </li>`,
    )}
  </ul>`;
}

/** Renglones de una lista corta dentro de una fila de ficha. */
const InlineList = ({ items }) => html`<ul class="lp-list">${items.map((t) => html`<li key=${t}>${t}</li>`)}</ul>`;

/**
 * Tarjeta de valoración: rótulo con filete ocre, precio en .figure con su chip al lado, duración solo si está
 * confirmada (durationConfirmed) e "Incluye" / "No incluye" como renglones de ficha; mientras el doctor no los
 * apruebe (includesConfirmed), con el chip "por confirmar".
 */
export function ValuationCard({ config, type, title }) {
  if (!type) return null;
  const paid = Number(type.price) > 0;
  const pendingIncludes = !includesConfirmed(type);
  const includes = type.includes || [];
  const excludes = type.notIncludes || [];
  const labelWithChip = (text) => html`${text}${pendingIncludes && html` <${DataChip} state="por-confirmar" />`}`;
  return html`<div class="lp-valuation lp-price-card">
    <p class="lp-valuation__label">${title || type.name}</p>
    <span class="rule-gold" aria-hidden="true"></span>
    <p class="lp-valuation__price">
      ${paid ? html`<span class="figure">${fmtMoney(type.price)}</span>${pricesAreExamples(config) && html` <${DataChip} state="ejemplo" />`}` : html`<span class="lp-valuation__free">Sin costo adicional</span>`}
    </p>
    <${Ficha} class="lp-valuation__ficha">
      ${durationConfirmed(type) && html`<${FichaRow} label="Duración"><span class="num">${type.durationMin} minutos</span></${FichaRow}>`}
      ${includes.length > 0 && html`<${FichaRow} label=${labelWithChip('Incluye')} class="lp-row--stack"><${InlineList} items=${includes} /></${FichaRow}>`}
      ${excludes.length > 0 && html`<${FichaRow} label=${labelWithChip('No incluye')} class="lp-row--stack"><${InlineList} items=${excludes} /></${FichaRow}>`}
    </${Ficha}>
  </div>`;
}

/** "Total: de $8,000 a $18,000" (nunca "desde" sin techo). */
export function totalText(service) {
  const from = Number(service.priceFrom) || 0;
  const to = Number(service.priceTo) || 0;
  if (from > 0 && to > from) return `Total: de ${fmtMoney(from)} a ${fmtMoney(to)}`;
  if (from > 0 && (!to || to === from)) return `Total: ${fmtMoney(from)}`;
  return 'Total: se define en la valoración';
}

const lowerFirst = (text) => (text ? text.charAt(0).toLowerCase() + text.slice(1) : '');

/**
 * Fila de tratamiento: nombre (700); total y mensualidad en .num, mismo tamaño y peso, en el mismo renglón;
 * duración en texto. El chip "de ejemplo" va una vez por bloque (chip=true en la primera fila).
 */
export function ServiceCard({ service, config, chip = false }) {
  const monthly = Number(service.monthlyFrom) > 0 ? `Mensualidad desde ${fmtMoney(service.monthlyFrom)}` : '';
  return html`<div class="lp-service">
    <p class="lp-service__name">${service.name}</p>
    ${service.description && html`<p class="lp-service__desc">${service.description}</p>`}
    <p class="lp-service__money">
      <span class="num">${totalText(service)}</span>
      ${monthly && html`<span class="num">${monthly}</span>`}
      ${chip && config && pricesAreExamples(config) && html`<${DataChip} state="ejemplo" />`}
    </p>
    ${service.durationText && html`<p class="lp-service__duration">Duración: ${lowerFirst(service.durationText)}</p>`}
  </div>`;
}

// ---------------------------------------------------------------------------
// Sedes con próxima fecha y cupos reales

/** "2 h" / "1 h 45 min" / "40 min". */
export function travelText(minutes) {
  const m = Math.round(Number(minutes) || 0);
  if (m <= 0) return '';
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return [h ? `${h} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ');
}

const SHOT_IDS = { analco: 'consultorio-fachada', suchil: 'cdent-fachada' };
/** Lugar para el pie del marcador: el barrio o la colonia del domicilio ("Barrio de Analco"); si no, la ciudad. */
const placeLabel = (sede) => /(?:Barrio|Colonia|Col\.|Fracc\.|Fraccionamiento)\s[^,]+/i.exec(sede.address || '')?.[0] || sede.city || sedeShortName(sede);
const capitalizeFirst = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : '');

/** Fechas a partir del resultado de sedeAvailability (compatibilidad con quien aún pase `info`). */
function datesFromInfo(sede, info, n = 2) {
  if (!info?.next) return [];
  const first = { date: info.next.date, start: info.next.start, end: info.next.end, kind: info.next.kind, firstSlot: info.next.firstSlot, remainingStandard: info.next.remainingStandard ?? null };
  const later = (info.visits || []).filter((v) => v.date > info.next.date && (v.remainingStandard == null || v.remainingStandard > 0));
  return [first, ...later].slice(0, n);
}

/**
 * Tarjeta de sede (DISENO.md §5.6): foto o marcador 3:2, nombre y tipo, dirección corta, ficha con las 2 próximas
 * fechas reales (días llenos omitidos), "Quedan N lugares ese día" solo si es día de visita y el motor lo calcula,
 * tiempo de traslado con chip "por confirmar" hasta verificarlo, "Agendar en [sede]" (nivel 2) y "Ver fechas y cómo
 * llegar" (nivel 3). Sin fecha: "Aún no hay fecha publicada. Le avisamos cuando haya." con "Avisarme".
 * @param {{ sede, dates?: object[], info?: object, now?: Date, bookHref?: string, pageHref?: string|null,
 *   waitlistHref?: string, preview?: boolean, onBook?: Function }} props
 *   dates: las de nextDatesBySede(...).dates; si no llegan, se derivan de `info` (sedeAvailability).
 */
export function SedeCard({ sede, dates, info, now = new Date(), bookHref, pageHref = null, waitlistHref, preview = false, onBook }) {
  const aliada = sede.kind === 'aliada';
  const list = dates || datesFromInfo(sede, info);
  const address = sedeAddress(sede);
  const short = sedeShortName(sede);
  const hours = aliada ? [] : sedeHoursLines(sede);
  const travel = aliada ? travelText(sede.travelMinutes) : '';
  const mapsHref = address && sede.mapsUrl ? sede.mapsUrl : null;
  const typeLine = `${aliada ? 'Clínica aliada' : 'Consultorio propio'}${sede.city ? ` · ${sede.city}` : ''}`;
  const dateValue = (d, i) => {
    if (aliada || d.kind === 'visit') return [capitalizeFirst(shortDay(d.date, now)), i === 0 ? hoursRange(d.start, d.end) : ''].filter(Boolean).join(' · ');
    return i === 0 && d.firstSlot ? nextText({ ...d, kind: 'weekly' }, sede, now) : capitalizeFirst(shortDay(d.date, now));
  };
  return html`<article class=${cx('lp-sede', !list.length && 'lp-sede--empty')} aria-labelledby=${`sede-${sede.id}-name`}>
    <${Ph}
      kind="place"
      alt=${`Fachada de ${sede.name}`}
      caption=${`${aliada ? 'Clínica aliada' : 'Consultorio'} · ${aliada ? sede.city || short : placeLabel(sede)}`}
      shotId=${sede.shotId || SHOT_IDS[sede.id] || `${sede.slug || sede.id}-fachada`}
      src=${sede.photoUrl || undefined}
      preview=${preview}
      class="lp-sede__photo"
    />
    <div class="lp-sede__body">
      <h3 class="lp-sede__name" id=${`sede-${sede.id}-name`}>${sede.name}</h3>
      <p class="lp-sede__type">${typeLine}</p>
      <p class="lp-sede__address"><${Icon} name="map-pin" size=${16} /><span>${address || 'Dirección por confirmar'}</span></p>
      ${list.length
        ? html`<${Ficha} class="lp-sede__ficha">
            ${list.map((d, i) => {
              const spots = isVisitDate(sede, d.date) && d.remainingStandard > 0 ? `${spotsText(d.remainingStandard)} ese día` : '';
              const label = i === 0 ? (aliada ? 'Próxima visita' : 'Próximo horario') : 'Después';
              return html`<${FichaRow} key=${d.date} label=${label} icon=${i === 0 ? 'calendar' : null}>
                <span class="num">${dateValue(d, i)}</span>
                ${spots && html`<span class="lp-sede__spots">${spots}</span>`}
              </${FichaRow}>`;
            })}
            ${hours.length > 0 && html`<${FichaRow} label=${CONSULT_HOURS_LABEL} icon="clock" class="lp-row--stack"><span class="lp-sede__hours">${hours.join(' · ')}</span></${FichaRow}>`}
            ${travel &&
            html`<${FichaRow} label="Cómo llegar" icon="car" chip=${sede.travelVerified ? null : 'por-confirmar'}>
              <span class="lp-sede__travel">aprox. ${travel} desde Durango</span>
            </${FichaRow}>`}
          </${Ficha}>`
        : html`<p class="lp-sede__none">Aún no hay fecha publicada. Le avisamos cuando haya.</p>`}
      <div class="lp-sede__actions">
        ${list.length
          ? html`<${Button}
              variant="secondary"
              href=${bookHref}
              iconRight="arrow-right"
              onClick=${tracked('cta_click', { posicion: 'sede', canal: 'agendar', sede: sede.id }, onBook)}
            >Agendar en ${short}</${Button}>`
          : html`<${Button} variant="secondary" icon="bell" href=${waitlistHref || pageHref || bookHref}>Avisarme</${Button}>`}
        ${pageHref
          ? html`<${Button} variant="link" href=${pageHref}>Ver fechas y cómo llegar</${Button}>`
          : mapsHref && html`<${Button} variant="link" href=${mapsHref}>Ver cómo llegar</${Button}>`}
      </div>
    </div>
  </article>`;
}

// ---------------------------------------------------------------------------
// "Valorar no es tratar" (EL PICO de la landing, DISENO.md §4.2-3b)

/** Primera oración de un texto ("A veces la mejor respuesta es esperar, y se lo decimos con claridad."). */
export function firstSentence(text) {
  const t = String(text || '').trim();
  const m = t.match(/^.+?[.!?](?=\s|$)/);
  return m ? m[0] : t;
}

/**
 * variant 'band' (landing): frase en Fraunces a todo lo ancho, sin tarjeta ni ícono, y la línea para adultos.
 * variant 'box' (página de clínica): recuadro con título y texto. Null si el doctor quitó el mensaje (sin título).
 */
export function ValorarBox({ config, variant = 'box', headingId = 'valorar-title' }) {
  const v = config.landing?.valorarNoEsTratar;
  if (!v?.title) return null;
  const adult = config.landing?.valorarAdulto?.title;
  const title = String(v.title).trim().replace(/[.]$/, '');
  if (variant === 'band') {
    return html`<div class="lp-valorar lp-valorar--band">
      <h2 class="lp-valorar__quote" id=${headingId}>${title}. ${firstSentence(v.text)}</h2>
      ${adult && html`<p class="lp-valorar__adult">${String(adult).trim().replace(/[.]?$/, '.')}</p>`}
    </div>`;
  }
  return html`<div class="lp-valorar lp-valorar--box">
    <p class="lp-valorar__title">${title}</p>
    ${v.text && html`<p class="lp-valorar__text">${v.text}</p>`}
    ${adult && html`<p class="lp-valorar__adult">${String(adult).trim().replace(/[.]?$/, '.')}</p>`}
  </div>`;
}

// ---------------------------------------------------------------------------
// "Para llevar a casa" (EL FINAL de la landing, DISENO.md §5.11). Sin animación: contiene precio y cédula.

/**
 * Ficha con 4 renglones (quién le atiende, valoración, cómo es, dónde y cuándo) y tres acciones: "Agendar mi
 * valoración" (nivel 1, id="cierre-cta"), "Compartir con mi familia por WhatsApp" (nivel 2, texto solo con la
 * configuración: sin nombre, teléfono, respuestas, motivo ni señales) y "¿Prefiere hablar? Llame al …" (nivel 3).
 * En la landing muestra todas las sedes públicas; con `sede`, solo esa.
 * @param {{ config, appointments?: object[], now?: Date, sede?: object|null, src?: string, bookHref?: string,
 *   posicion?: 'cierre'|'sede', ctaId?: string, ctaLabel?: string }} props
 */
export function TakeHomeCard({
  config, appointments = [], now = new Date(), sede = null, src = 'compartir', bookHref, posicion, ctaId = 'cierre-cta', ctaLabel,
}) {
  const d = config.doctor || {};
  const pos = posicion || (sede ? 'sede' : 'cierre');
  const { cedula, institution } = doctorCredential(config);
  const price = valuationPrice(config);
  const items = nextDatesBySede(config, appointments, now, 1).filter((it) => !sede || it.sede.id === sede.id);
  const dates = items.filter((it) => it.next).map((it) => ({ sede: it.sede, date: it.next.date }));
  const share = familyShareHref(config, sede ? { sede, date: dates[0]?.date || null, src } : { dates, src });
  const phone = d.phone || d.whatsapp;
  const tel = telHref(phone);
  const book = bookHref || href('/agendar', sede ? { sede: sede.id } : null);
  return html`<div class="lp-takehome">
    <${Ficha} class="lp-takehome__ficha">
      <${FichaRow} label="Quién le atiende" icon="badge-check" class="lp-row--stack">
        <span class="lp-takehome__name">${d.fullName || d.displayName}</span>
        <span class="credential">
          ${cedula ? `Cédula profesional ${cedula}` : html`Cédula profesional: <${DataChip} state="por-confirmar" />`}
          ${cedula && (institution ? ` · ${institution}` : html` · institución <${DataChip} state="por-confirmar" />`)}
        </span>
      </${FichaRow}>
      ${price &&
      html`<${FichaRow} label="Valoración" icon="note-check" class="lp-row--stack">
        <span><span class="num">${fmtMoney(price)}</span>${pricesAreExamples(config) && html` <${DataChip} state="ejemplo" />`}</span>
        <span class="lp-takehome__muted">${VALUATION_SUMMARY.charAt(0).toUpperCase() + VALUATION_SUMMARY.slice(1)}.</span>
      </${FichaRow}>`}
      <${FichaRow} label="Cómo es" icon="explain" class="lp-row--stack">
        <span class="lp-takehome__plain">Platicamos, lo revisa, le explica y se lleva un resumen por escrito. No tiene que decidir ese día.</span>
      </${FichaRow}>
      <${FichaRow} label="Dónde y cuándo" icon="calendar" class="lp-row--stack">
        <ul class="lp-takehome__places">
          ${items.map(
            (it) => html`<li key=${it.sede.id}>
              <span class="num">${sedeShortName(it.sede)}${it.next ? `, ${fmtDateLong(it.next.date)}` : ''}</span>
              ${!it.next && html`<span class="lp-takehome__muted">Aún no hay fecha publicada.</span>`}
              ${sedeAddress(it.sede) && html`<span class="lp-takehome__muted">${it.sede.address}</span>`}
            </li>`,
          )}
        </ul>
      </${FichaRow}>
    </${Ficha}>
    <div class="lp-takehome__actions">
      <${Button}
        id=${ctaId}
        size="lg"
        block
        href=${book}
        iconRight="arrow-right"
        onClick=${tracked('cta_click', { posicion: pos, canal: 'agendar', ...(sede ? { sede: sede.id } : {}) })}
      >${ctaLabel || config.landing.ctaPrimary}</${Button}>
      <${Button}
        variant="secondary"
        size="lg"
        block
        icon="share"
        href=${share}
        onClick=${tracked('share_click', { posicion: pos })}
      >Compartir con mi familia por WhatsApp</${Button}>
      ${tel && html`<a class="lp-takehome__call" href=${tel}><${Icon} name="phone" size=${18} /><span>¿Prefiere hablar? Llame al ${fmtPhone(phone)}</span></a>`}
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Consentimientos (no premarcados; el de marketing va aparte)

/** Resumen del aviso en cuatro renglones (responsable, para qué, salud, derechos). */
export function PrivacySummary({ config }) {
  return html`<ul class="lp-privacy-list">
    ${privacySummary(config).map((item) => html`<li key=${item.label}><strong>${item.label}:</strong> ${item.text}</li>`)}
  </ul>`;
}

/**
 * Enlace al aviso de privacidad integral (#/aviso). En el flujo abre en otra pestaña para no perder lo capturado.
 * Es el «Ver aviso» de la página: lleva al aviso completo, no repite el texto corto.
 */
export function PrivacyLink({ config, newTab = true, label = 'Leer el aviso de privacidad completo' }) {
  return html`<a
    class="lp-privacy-link"
    href=${privacyHref(config)}
    target=${newTab ? '_blank' : undefined}
    rel=${newTab ? 'noopener' : undefined}
  >
    <${Icon} name="file-text" size=${16} /><span>${label}</span>${newTab && html`<span class="sr-only"> (se abre en otra pestaña)</span>`}
  </a>`;
}

export function PrivacyConsent({ config, checked, onChange, error }) {
  const errorId = `privacy-error-${useId()}`;
  return html`<div class="lp-consent">
    <${Checkbox}
      checked=${checked}
      onChange=${onChange}
      invalid=${Boolean(error)}
      describedBy=${error ? errorId : undefined}
      required
      label="Acepto el aviso de privacidad"
      hint="Usamos sus datos para contactarle, agendar y recordarle su cita. Lo opcional se lo preguntamos aparte."
    />
    <div class="lp-privacy">
      <details class="lp-details lp-privacy__details">
        <summary>Qué dice el aviso, en corto</summary>
        <${PrivacySummary} config=${config} />
      </details>
      <${PrivacyLink} config=${config} />
    </div>
    ${error && html`<p class="field__error" id=${errorId} role="alert">${error}</p>`}
  </div>`;
}

/** Transferencias (Art. 35 LFPDPPP): una casilla por transferencia, sin premarcar y opcional. */
export function TransferConsent({ config, sede, checked, onChange }) {
  const transfer = (config.legal?.transfers || []).find((t) => t.id === 'clinica');
  if (!transfer || sede?.kind !== 'aliada') return null;
  return html`<${Checkbox}
    checked=${checked}
    onChange=${onChange}
    label=${`Autorizo compartir mi nombre, teléfono y horario con ${sede.name} para recibirme`}
    hint="Opcional. Si no lo autoriza, el consultorio avisa a la clínica solo el horario apartado."
  />`;
}

export function MarketingConsent({ config, checked, onChange }) {
  if (!config.legal?.marketingConsentText) return null;
  return html`<${Checkbox} checked=${checked} onChange=${onChange} label=${config.legal.marketingConsentText} />`;
}

// ---------------------------------------------------------------------------
// Preguntas frecuentes y pie legal

/**
 * Respuesta frecuente: "{precio}" se dibuja como el precio de la valoración con su chip "de ejemplo" pegado (§5.10:
 * las respuestas con cifras llevan su estado). Sin config o sin precio, el texto plano de lib.js.
 */
function FaqAnswer({ config, text }) {
  const t = String(text || '');
  const price = config ? valuationPrice(config) : null;
  if (!t.includes(FAQ_PRICE_TOKEN) || !price) return faqAnswerText(config || {}, t);
  const chip = pricesAreExamples(config) ? html` <${DataChip} state="ejemplo" />` : null;
  const parts = t.split(FAQ_PRICE_TOKEN);
  return parts.map((part, i) => (i === 0 ? part : html`<span class="num">${fmtMoney(price)}</span>${chip}${part}`));
}

/**
 * <details> nativos (la altura no se anima; el chevron gira en 150 ms). Registra faq_open{id} la primera vez que
 * se abre cada pregunta (solo la clave, sin texto). id: faq.id o su posición ("faq-3").
 * config: para dibujar el marcador {precio} con el precio configurado y su estado.
 */
export function FaqList({ faqs = [], config = null }) {
  const opened = useRef(new Set());
  const onToggle = (id) => (event) => {
    if (!event.currentTarget?.open || opened.current.has(id)) return;
    opened.current.add(id);
    track('faq_open', { id });
  };
  return html`<div class="lp-faq">
    ${faqs.map((f, i) => {
      const id = f.id || `faq-${i + 1}`;
      return html`<details key=${id} class="lp-faq__item" onToggle=${onToggle(id)}>
        <summary><span>${f.q}</span><${Icon} name="chevron-down" size=${18} /></summary>
        <p><${FaqAnswer} config=${config} text=${f.a} /></p>
      </details>`;
    })}
  </div>`;
}

/** Interruptores del pie: tema oscuro y "Reducir animaciones" (motion_pref{mode} al cambiar). */
export function DisplayPrefs() {
  const [, setTheme, resolved] = useTheme();
  return html`<div class="lp-footer__prefs">
    <${Toggle} class="lp-pref" checked=${resolved === 'dark'} label="Tema oscuro" onChange=${(on) => setTheme(on ? 'dark' : 'light')} />
    <${MotionToggle} class="lp-pref" onChange=${(mode) => track('motion_pref', { mode })} />
  </div>`;
}

/**
 * Pie legal (DISENO.md §5.17), estático: credenciales siempre visibles (Art. 19); sedes, contacto, aviso
 * simplificado y notas si la sección 'legal' está activa. La nota de publicidad (COFEPRIS) solo cuando el aviso ya
 * está presentado (legal.publicityNoticeFiled). Al final, los interruptores de tema y de "Reducir animaciones".
 */
export function LegalFooter({ config, full = true }) {
  const d = config.doctor;
  const legal = config.legal || {};
  const sedes = (config.sedes || []).filter((s) => s.active && !s.toConfirm);
  // Dos horarios distintos: el de consulta de cada sede y el de atención por WhatsApp (cuando responde una persona).
  const schedule = full ? scheduleTexts(config, { visitLimit: 2 }) : null;
  const consultText = (sede) => {
    const row = schedule?.sedes.find((x) => x.sedeId === sede.id);
    return row ? row.text || (row.visitText ? `Días de visita: ${row.visitText}` : '') : '';
  };
  return html`<footer class="lp-footer">
    <div class="container">
      <div class="lp-footer__grid">
        <div class="stack-sm">
          <${BrandMark} config=${config} />
          <${CredentialsList} config=${config} />
        </div>
        ${full &&
        html`<div>
          <p class="lp-footer__title">Sedes</p>
          <ul class="lp-footer__list">
            ${sedes.map(
              (s) => html`<li key=${s.id}>
                <strong>${s.name}</strong>
                <span>${sedeAddress(s) || 'Dirección por confirmar'}</span>
                ${consultText(s) && html`<span>${CONSULT_HOURS_LABEL}: ${consultText(s)}</span>`}
              </li>`,
            )}
          </ul>
        </div>`}
        ${full &&
        html`<div>
          <p class="lp-footer__title">Contacto</p>
          <ul class="lp-footer__list">
            <li><strong>WhatsApp</strong><span>${fmtPhone(d.whatsapp)}</span></li>
            <li><strong>${businessHoursLabel(config)}</strong><span>${businessHoursText(config)}</span></li>
          </ul>
        </div>`}
      </div>
      ${full &&
      html`<div class="lp-footer__legal">
        ${config.landing.legalFooter && html`<p>${config.landing.legalFooter}</p>`}
        ${legal.disclaimer && html`<p>${legal.disclaimer}</p>`}
        <details class="lp-details">
          <summary>Aviso de privacidad simplificado</summary>
          <${PrivacySummary} config=${config} />
          <${PrivacyLink} config=${config} newTab=${false} label="Leer el aviso de privacidad completo" />
        </details>
        ${legal.publicityNoticeFiled && legal.publicityNote && html`<p>${legal.publicityNote}</p>`}
      </div>`}
      <p class="lp-footer__links">
        <a href=${privacyHref(config)}>Aviso de privacidad</a>
        <span aria-hidden="true">·</span>
        <a href="#/aviso?seccion=arco">Mis datos (derechos ARCO)</a>
      </p>
      <${DisplayPrefs} />
      <p class="lp-footer__meta">
        © ${new Date().getFullYear()} ${d.fullName} · Aviso de privacidad ${legal.version || ''}
      </p>
    </div>
  </footer>`;
}
