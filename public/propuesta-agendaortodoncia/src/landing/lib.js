// Utilidades del módulo LANDING (sin componentes): estilos propios, fuente del tráfico, enlaces de WhatsApp,
// disponibilidad real por sede, texto para compartir con la familia, señales (sessionStorage), eventos (logEvent),
// calendario (.ics) y borrador del flujo (guardado parcial).
// Todo lo que muestra sale de la config y del motor; aquí no se hardcodean precios, fechas ni textos del doctor.
// Contrato DISENO.md §9.2 (lo consume flujo-y-sede sin editarlo): familyShareText, familyShareHref, SIGNALS_KEY,
// saveSignals, takeSignals, nextDatesBySede y durationConfirmed.
import {
  nextVisit, upcomingVisits, questionByKey, renderTemplate, isPending, waLink, digitsOnly, normalizeText,
  fmtDateLong, fmtDateShort, fmtTime, fmtDayDistance, capitalize, toDate, privacyLinkText, weeklyHoursLines, fmtMoney,
} from '../engine/index.js';
import { logEvent } from '../store.js';
import { ensureStylesheet } from '../ui/dom.js';
import { motionMode } from '../ui/motion.js';

// ---------------------------------------------------------------------------
// Estilos del módulo: un <link> una sola vez. index.html ya lo trae con este id (lo necesita el hero estático).

const STYLE_ID = 'lp-module-styles';

export function ensureLandingStyles() {
  ensureStylesheet(STYLE_ID, new URL('./landing.css', import.meta.url).href);
}

// ---------------------------------------------------------------------------
// Eventos (DISENO.md §4.5). Sin nombre, teléfono, texto libre ni respuestas clínicas: solo claves y posiciones.
// Se registran fuera del camino del toque (requestIdleCallback) para no sumar al INP: logEvent guarda el estado.

/**
 * Registra un evento con logEvent de store.js. Nunca lanza: la analítica no puede romper la página.
 * @param {string} type 'section_view' | 'cta_click' | 'share_click' | 'faq_open' | 'verify_click' | 'video_play' | 'motion_pref' | 'page_view_landing'
 * @param {object} [data]
 */
export function track(type, data = {}) {
  if (!type || typeof window === 'undefined') return;
  const run = () => {
    try {
      logEvent(type, data);
    } catch {
      /* sin almacenamiento o store no disponible: se omite el evento */
    }
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 0);
}

// ---------------------------------------------------------------------------
// Fuente del tráfico (?src= / ?origen=) y página de clínica (?pagina=<slug>).

const SOURCE_PRESETS = {
  ig: { label: 'Instagram', fuente: 'redes' },
  instagram: { label: 'Instagram', fuente: 'redes' },
  fb: { label: 'Facebook', fuente: 'redes' },
  facebook: { label: 'Facebook', fuente: 'redes' },
  google: { label: 'Google', fuente: 'google' },
  maps: { label: 'Google Maps', fuente: 'google' },
  gbp: { label: 'Perfil de Google', fuente: 'google' },
  anuncio: { label: 'Anuncio', fuente: 'anuncio' },
  ads: { label: 'Anuncio', fuente: 'anuncio' },
  dentista: { label: 'Referido por dentista', fuente: 'dentista' },
  referido: { label: 'Referido por paciente', fuente: 'familiar' },
  qr: { label: 'Código QR', fuente: null },
};

// Fuentes que se registran tal cual en la analítica (§4.5: solo claves). Cualquier otro ?src= queda como 'otro':
// un enlace compartido con texto libre no mete datos personales ni basura en los eventos.
const TRACKED_SOURCES = new Set([...Object.keys(SOURCE_PRESETS), 'compartir', 'clinica', 'whatsapp', 'web']);

/** Clave de la fuente para los eventos: la de la lista cerrada, 'otro' o null si no vino ninguna. */
export function sourceKey(query = {}) {
  const raw = String(query.src || query.origen || '').trim().toLowerCase();
  if (!raw) return null;
  return TRACKED_SOURCES.has(raw) ? raw : 'otro';
}

/** Sede activa por id o slug. */
export function findSede(config, idOrSlug) {
  if (!idOrSlug) return null;
  const key = String(idOrSlug).toLowerCase();
  return (config.sedes || []).find((s) => s.active && (s.id === key || s.slug === key)) || null;
}

/** Sede propia activa (alternativa cuando una aliada no tiene fecha). */
export function ownSede(config) {
  return (config.sedes || []).find((s) => s.kind === 'propia' && s.active) || null;
}

/**
 * Fuente del tráfico.
 * @returns {{ label: string, leadSource: string|null, fuente: string|null, pageSede: object|null }}
 *   label: texto para WhatsApp ("Vengo de: …"); leadSource: lo que se guarda en lead.source (null = usar la respuesta "¿Cómo nos conoció?").
 */
export function resolveSource(config, query = {}) {
  const raw = String(query.src || query.origen || '').trim();
  const preset = SOURCE_PRESETS[raw.toLowerCase()] || null;
  const pageSede = findSede(config, query.pagina);
  const parts = [];
  if (pageSede) parts.push(`${pageSede.name} (página de la clínica)`);
  if (preset) parts.push(preset.label);
  else if (raw) parts.push(raw);
  const fuente = preset?.fuente || (pageSede?.kind === 'aliada' ? 'clinica' : null);
  return {
    label: parts.join(' · ') || 'la página web',
    leadSource: parts.length ? parts.join(' · ') : null,
    fuente: fuente && questionByKey(config, 'fuente')?.options?.some((o) => o.id === fuente) ? fuente : null,
    pageSede,
  };
}

/** Parámetros que se propagan de la landing al flujo para no perder la fuente. */
export function sourceParams(query = {}) {
  return { src: query.src || query.origen || null, pagina: query.pagina || null };
}

const SEARCH_KEYS = ['src', 'origen', 'pagina', 'ref'];

/**
 * Query de la ruta completada con la que viene ANTES del hash (`/?src=compartir#/`, así lo arma familyShareText y
 * así suelen llegar los anuncios). El router solo lee la del hash; la del hash gana si están las dos.
 */
export function withSearchParams(query = {}) {
  if (typeof location === 'undefined' || !location.search) return query;
  const extra = {};
  const params = new URLSearchParams(location.search);
  for (const key of SEARCH_KEYS) {
    const value = params.get(key);
    if (value && query[key] == null) extra[key] = value;
  }
  return Object.keys(extra).length ? { ...query, ...extra } : query;
}

// ---------------------------------------------------------------------------
// WhatsApp con mensaje precargado (incluye la fuente).

export function whatsappText(config, { sede, sourceLabel, extra } = {}) {
  const base = config.landing?.whatsappPrefill || `Hola, quiero agendar una valoración con el ${config.doctor?.displayName}.`;
  const where = sede ? ` Me interesa ${sede.name}.` : '';
  const more = extra ? ` ${extra}` : '';
  const from = sourceLabel ? ` (Vengo de: ${sourceLabel})` : '';
  return `${base}${where}${more}${from}`;
}

export function whatsappHref(config, opts = {}) {
  return waLink(config.doctor?.whatsapp, whatsappText(config, opts));
}

export function telHref(phone) {
  const d = digitsOnly(phone);
  return d ? `tel:+52${d.slice(-10)}` : null;
}

// ---------------------------------------------------------------------------
// Sedes públicas y próximas fechas (contrato §9.2)

/** Sedes que se publican: activas y confirmadas (las que tienen toConfirm no salen en la landing). */
export function publicSedes(config) {
  return (config.sedes || []).filter((s) => s.active && !s.toConfirm);
}

/** Nombre corto para renglones y textos: "Consultorio Analco" → "Analco"; "CDent Súchil" se queda. */
export function sedeShortName(sede) {
  const name = String(sede?.name || '').trim();
  return name.replace(/^consultorio\s+/i, '') || name;
}

/**
 * Próximas fechas reales por sede (motor), la más próxima primero. Solo sedes públicas (activas y sin toConfirm).
 * Cada fecha es un día con cupo: los días llenos se omiten (no se muestran tachados).
 * @param {object} config
 * @param {object[]} appointments
 * @param {Date} [now]
 * @param {number} [n] fechas por sede (2 por defecto)
 * @returns {Array<{ sede: object, next: object|null, dates: Array<{ date: string, start: string, end: string,
 *   kind: 'visit'|'weekly', firstSlot?: Date|string, remainingStandard: number|null }> }>}
 *   next: el de nextVisit (primer horario reservable); dates[0] es ese mismo día (con firstSlot).
 */
export function nextDatesBySede(config, appointments = [], now = new Date(), n = 2) {
  const limit = Math.max(1, Number(n) || 1);
  return publicSedes(config)
    .map((sede) => {
      const next = nextVisit(config, sede.id, now, appointments);
      if (!next) return { sede, next: null, dates: [] };
      const first = {
        date: next.date, start: next.start, end: next.end, kind: next.kind, firstSlot: next.firstSlot, remainingStandard: next.remainingStandard ?? null,
      };
      const later = upcomingVisits(config, sede.id, now, appointments, { limit: limit + 8, days: 120 })
        .filter((v) => v.date > next.date && (v.remainingStandard == null || v.remainingStandard > 0))
        .map((v) => ({ date: v.date, start: v.start, end: v.end, kind: v.kind, remainingStandard: v.remainingStandard ?? null }));
      return { sede, next, dates: [first, ...later].slice(0, limit) };
    })
    .sort((a, b) => {
      if (!a.next || !b.next) return a.next ? -1 : b.next ? 1 : 0;
      return String(a.next.date).localeCompare(String(b.next.date)) || toDate(a.next.firstSlot) - toDate(b.next.firstSlot);
    });
}

/** "hoy" / "mañana" / "sáb 19 dic" (en minúsculas, para renglones como "Analco, sáb 12 dic"). */
export function shortDay(value, now = new Date()) {
  const distance = fmtDayDistance(value, now);
  return distance === 'hoy' || distance === 'mañana' ? distance : fmtDateShort(value);
}

/** "10:00 a 18:00" (horario de un día de visita). */
export function hoursRange(start, end) {
  return start && end ? `${start} a ${end}` : '';
}

/**
 * Renglón de próximas fechas del hero y de la barra fija: "Analco, hoy · CDent Súchil, sáb 19 dic".
 * @param {ReturnType<typeof nextDatesBySede>} items
 */
export function nextDatesLine(items = [], now = new Date(), { max = 2 } = {}) {
  return items
    .filter((it) => it.next)
    .slice(0, max)
    .map((it) => `${sedeShortName(it.sede)}, ${shortDay(it.next.date, now)}`)
    .join(' · ');
}

// ---------------------------------------------------------------------------
// Tipos de cita (contrato §9.2)

/** ¿La duración de este tipo de cita está confirmada por el doctor? Sin confirmar, no se publica (§8 legal). */
export function durationConfirmed(type) {
  return Boolean(type && type.durationConfirmed === true && Number(type.durationMin) > 0);
}

/** ¿"Incluye" y "No incluye" ya los aprobó el doctor? Mientras tanto llevan el chip "por confirmar". */
export function includesConfirmed(type) {
  return Boolean(type && type.includesConfirmed === true);
}

/** Precio de valoración más bajo publicado (null si no hay ninguno con precio). */
export function valuationPrice(config) {
  const prices = publicValuationTypes(config).map((t) => Number(t.price)).filter((x) => x > 0);
  return prices.length ? Math.min(...prices) : null;
}

/**
 * Marcador de las respuestas frecuentes: "{precio}" se sustituye por el precio de la valoración con su estado, así la
 * respuesta sigue al precio configurado (FaqList lo dibuja con su chip; el bot y los textos planos, con "(precio de
 * ejemplo)"). Sin precio publicado queda "el que le indicamos al agendar".
 */
export const FAQ_PRICE_TOKEN = '{precio}';

/** Respuesta frecuente en texto plano, con el precio y su estado. */
export function faqAnswerText(config, text) {
  const t = String(text || '');
  if (!t.includes(FAQ_PRICE_TOKEN)) return t;
  const price = valuationPrice(config);
  const value = price ? `${fmtMoney(price)}${pricesAreExamples(config) ? ' (precio de ejemplo)' : ''}` : 'el que le indicamos al agendar';
  return t.split(FAQ_PRICE_TOKEN).join(value);
}

// ---------------------------------------------------------------------------
// Disponibilidad real (motor) para mostrar en tarjetas de sede.

/**
 * typeId y priority: los del paciente (o su estimación), para que la fecha coincida con los horarios que verá después.
 * @returns {{ next: object|null, visits: object[], withinWindow: boolean, waitlist: boolean, weeks: number }}
 *   waitlist: clínica aliada sin fecha reservable dentro de routing.waitlistWeeks (modificador M1).
 */
export function sedeAvailability(config, appointments, sede, now, { typeId, priority = false, limit = 3 } = {}) {
  const weeks = Number(config.routing?.waitlistWeeks) || 4;
  const next = nextVisit(config, sede.id, now, appointments, { typeId, priority });
  const visits = upcomingVisits(config, sede.id, now, appointments, { limit, days: 90 });
  const withinWindow = Boolean(next && next.daysAway <= weeks * 7);
  const waitlist = sede.kind === 'aliada' && !withinWindow && config.settings?.waitlistEnabled !== false;
  return { next, visits, withinWindow, waitlist, weeks };
}

/** Lugares de un horario como los ve el paciente: el mismo número público que la landing. Si solo queda la
 * reserva para casos prioritarios (y este paciente lo es), no se anuncia un número. */
export function slotSpotsText(slot) {
  if (!slot || slot.remainingStandard == null) return '';
  return slot.remainingStandard > 0 ? spotsText(slot.remainingStandard) : 'Espacio reservado';
}

/** "Quedan 3 lugares" (escasez real, solo si el día tiene cupo). */
export function spotsText(remaining) {
  if (remaining == null) return '';
  if (remaining <= 0) return 'Sin lugares';
  return remaining === 1 ? 'Queda 1 lugar' : `Quedan ${remaining} lugares`;
}

/** ¿La fecha es un día de visita con cupo (clínica aliada)? */
export function isVisitDate(sede, date) {
  return (sede?.visitDays || []).some((v) => v.date === date);
}

/** "Hoy" / "Mañana" / "Sáb 12 dic". */
export function dayLabel(value, now = new Date()) {
  const distance = fmtDayDistance(value, now);
  if (distance === 'hoy' || distance === 'mañana') return capitalize(distance);
  return capitalize(fmtDateShort(value));
}

/** "sábado 12 de diciembre" con mayúscula inicial. */
export function longDate(value) {
  return capitalize(fmtDateLong(value));
}

/** Encabezado de un día de horarios: "Hoy, sábado 12 de diciembre" / "Martes 15 de diciembre". */
export function dayHeading(value, now = new Date()) {
  const distance = fmtDayDistance(value, now);
  if (distance === 'hoy' || distance === 'mañana') return `${capitalize(distance)}, ${fmtDateLong(value)}`;
  return longDate(value);
}

/** Texto de la próxima fecha: "Hoy, 4:30 p.m." o "Sábado 12 de diciembre". */
export function nextText(next, sede, now = new Date()) {
  if (!next) return '';
  if (next.kind === 'visit' || isVisitDate(sede, next.date)) return longDate(next.date);
  return `${dayLabel(next.firstSlot, now)}, ${fmtTime(next.firstSlot)}`;
}

/**
 * Horario de consulta semanal de una sede, agrupado por días: ['Lun–Vie 10:00–14:00 y 16:00–19:30', 'Sáb 09:00–13:00'].
 * Mismo formato que el bot (motor). No confundir con el horario de atención por WhatsApp (config.messaging.businessHours).
 */
export function sedeHoursLines(sede) {
  return weeklyHoursLines(sede?.weeklyHours || []);
}

/** Dirección utilizable (null si está "por confirmar"). */
export function sedeAddress(sede) {
  if (!sede?.address || isPending(sede.address) || /por confirmar/i.test(sede.address)) return null;
  return [sede.address, sede.city].filter(Boolean).join(', ');
}

/** Mapa embebible (solo se carga si el paciente lo pide). */
export function mapEmbedUrl(sede) {
  const address = sedeAddress(sede);
  return address ? `https://maps.google.com/maps?q=${encodeURIComponent(address)}&z=16&output=embed` : null;
}

// ---------------------------------------------------------------------------
// Precios y servicios (siempre desde config; marcados como ejemplo si aplica).

const SERVICE_SEGMENT = { menor6: 'nino', nino: 'nino', adolescente: 'adolescente', adulto: 'adulto' };

/** Servicios visibles para un segmento (o todos si no hay segmento). */
export function servicesFor(config, segment) {
  const seg = SERVICE_SEGMENT[segment] || null;
  return (config.services || []).filter((s) => s.visible !== false && (!seg || (s.segments || []).includes(seg)));
}

/** Tipos de valoración públicos (sin control ni la variante que requiere aprobación). */
export function publicValuationTypes(config) {
  return (config.appointmentTypes || []).filter((t) => t.id !== 'control' && !t.requiresDoctorApproval);
}

export const pricesAreExamples = (config) => config.settings?.pricesAreExamples !== false;

// Adultos: "Valorar no es tratar" se dice así (el adulto decide por sí mismo; no se trata de esperar al crecimiento).
const VALORAR_ADULTO = {
  title: 'Valorar no le compromete a nada',
  text: 'En la valoración el doctor le explica lo que encontró y qué opciones aplican, con el costo total y la mensualidad por escrito. Usted decide con calma; no tiene que decidir ese día.',
};

/**
 * Mensaje "Valorar no es tratar" según el segmento: niños y adolescentes, el de config.landing.valorarNoEsTratar;
 * adultos, config.landing.valorarAdulto si existe o "Valorar no le compromete a nada". Null para pacientes actuales
 * o si el doctor quitó el mensaje (sin título).
 */
export function valorarCopy(config, segment) {
  const base = config.landing?.valorarNoEsTratar;
  if (!base?.title || segment === 'paciente') return null;
  if (segment === 'adulto') return config.landing?.valorarAdulto?.title ? config.landing.valorarAdulto : VALORAR_ADULTO;
  return base;
}

// ---------------------------------------------------------------------------
// Clínicas para referir (ruta "referir": caries, limpieza o extracción las atiende un dentista general)

const sameText = (a, b) => normalizeText(a || '').trim() === normalizeText(b || '').trim();

/**
 * Clínicas aliadas para referir, ordenadas por cercanía al paciente: primero la sede que eligió, luego las de su
 * misma ciudad y al final las demás de la región. Solo aliadas activas y confirmadas (con datos que se puedan dar).
 * @returns {{ near: object[], others: object[], city: string|null }}
 */
export function referralPartners(config, sedeId) {
  const sedes = config.sedes || [];
  const chosen = sedes.find((s) => s.id === sedeId) || null;
  const city = chosen?.city || null;
  const rank = (s) => (chosen && s.id === chosen.id ? 0 : city && sameText(s.city, city) ? 1 : 2);
  const name = (s) => String(s.partnerName || s.name || '');
  const partners = sedes
    .filter((s) => s.active && s.kind === 'aliada' && !s.toConfirm)
    .sort((a, b) => rank(a) - rank(b) || name(a).localeCompare(name(b), 'es'));
  return { near: partners.filter((s) => rank(s) < 2), others: partners.filter((s) => rank(s) === 2), city };
}

/**
 * Aviso de privacidad simplificado en corto para la página (cuatro renglones): quién es responsable, para qué se
 * usan los datos (y que lo opcional se puede negar), datos de salud y cómo ejercer derechos. El detalle vive en el
 * aviso integral (#/aviso), al que lleva siempre el enlace «Aviso de privacidad». El texto largo de
 * config.legal.privacyShort lo sigue usando el bot en su primer mensaje.
 * @returns {Array<{ label: string, text: string }>}
 */
export function privacySummary(config) {
  const d = config.doctor || {};
  const address = sedeAddress(ownSede(config));
  const who = d.fullName || d.displayName || 'El consultorio';
  return [
    { label: 'Responsable', text: `${who}${address ? `, ${address.replace(/\.$/, '')}` : ''}.` },
    {
      label: 'Para qué',
      text: 'Agendar, confirmar y recordarle su cita. Los avisos de nuevas fechas, solo si los acepta; puede negarse sin que afecte su cita.',
    },
    { label: 'Datos de salud', text: 'Solo con su autorización expresa y solo para preparar la valoración.' },
    { label: 'Sus derechos', text: 'Para ver, corregir o borrar sus datos, escriba «MIS DATOS» por WhatsApp; para no recibir avisos, «BAJA».' },
  ];
}

/** Texto del aviso de privacidad simplificado con su enlace. */
export function privacyText(config) {
  const url = config.legal?.privacyFullUrl || '#/aviso';
  const where = /^https?:/i.test(url) ? privacyLinkText(config) : 'la sección "Aviso de privacidad" de esta página';
  return renderTemplate(config.legal?.privacyShort || '', { aviso: where });
}

/** Enlace del aviso integral dentro del sitio. */
export const privacyHref = (config) => config.legal?.privacyFullUrl || '#/aviso';

/** Valor de credencial: el capturado o "Pendiente de capturar". */
export function credentialValue(value) {
  return value && String(value).trim() ? String(value) : 'Pendiente de capturar';
}

/** Consulta pública de cédulas de la SEP (enlace "Verificar"; se abre en otra pestaña con rel="noopener"). */
export const CEDULA_VERIFY_URL = 'https://cedulaprofesional.sep.gob.mx/';

/** Cédula profesional e institución del título, o null si siguen pendientes (nunca se inventan). */
export function doctorCredential(config) {
  const d = config.doctor || {};
  return {
    cedula: isPending(d.cedulaProfesional) ? null : String(d.cedulaProfesional).trim(),
    institution: isPending(d.titleInstitution) ? null : String(d.titleInstitution).trim(),
  };
}

// ---------------------------------------------------------------------------
// "Para llevar a casa": texto para compartir con la familia (contrato §9.2, DISENO.md §5.11).
// SOLO con la configuración: nombre del doctor, cédula e institución (Art. 19 en cualquier medio), precio de la
// valoración con su estado y la próxima fecha. NUNCA nombre, teléfono, respuestas, motivo ni señales del paciente.

/** Lo que incluye la valoración, en una línea (el detalle por tipo vive en appointmentTypes[].includes). */
export const VALUATION_SUMMARY = 'incluye revisión, explicación de opciones y resumen por escrito';

/** Dirección base de la página (sin query ni hash) para el enlace compartido. */
function pageBaseUrl() {
  if (typeof location === 'undefined') return '';
  return String(location.href || '').split(/[?#]/)[0];
}

/**
 * URL para compartir: `[url]/?src=compartir#/` (la fuente va antes del hash; la landing la lee con withSearchParams).
 * Con una clínica aliada, su página: `…?src=compartir#/sede/<slug>`.
 */
export function shareUrl({ sede = null, src = 'compartir', url } = {}) {
  const base = url || pageBaseUrl();
  const path = sede?.kind === 'aliada' ? `#/sede/${sede.slug || sede.id}` : '#/';
  return `${base}${src ? `?src=${encodeURIComponent(src)}` : ''}${path}`;
}

/**
 * Salida de urgencia (flujo y confirmación): qué hacer si es grave, sin prometer una atención inmediata que el
 * consultorio no sostiene fuera de horario. Un solo texto para las dos pantallas.
 */
export const URGENT_SAFETY_TEXT = 'Si hay sangrado que no se detiene, fiebre o hinchazón, acuda de inmediato a urgencias o con su dentista.';
export const URGENT_NOTICE_TEXT = 'Le avisamos al doctor y le respondemos en horario de atención.';

/**
 * Texto para compartir con la familia por WhatsApp.
 * @param {object} config
 * @param {{ sede?: object|null, date?: string|null, dates?: Array<{ sede: object, date: string }>|null, src?: string, url?: string }} [opts]
 *   sede + date: "Próxima fecha en CDent Súchil: sábado 19 de diciembre." (página de sede o confirmación).
 *   dates: una fecha por sede (landing): "Próximas fechas: Analco, martes 8 de diciembre; CDent Súchil, sábado 12 de diciembre."
 *   Sin fecha publicada no se menciona ninguna.
 * @returns {string}
 */
export function familyShareText(config, { sede = null, date = null, dates = null, src = 'compartir', url } = {}) {
  const d = config.doctor || {};
  const { cedula, institution } = doctorCredential(config);
  // Sin cédula capturada (solo en la demo: la compuerta de publicación lo impide) se omite la cláusula; un reenvío
  // no lleva "por confirmar" sin contexto.
  const who = [`${d.fullName || d.displayName}`, cedula && `cédula profesional ${cedula}`, cedula && institution].filter(Boolean).join(', ');
  const parts = [`Encontré esta opción para la valoración de ortodoncia: ${who}.`];
  const price = valuationPrice(config);
  if (price) parts.push(`Valoración: ${fmtMoney(price)}${pricesAreExamples(config) ? ' (precio de ejemplo)' : ''}; ${VALUATION_SUMMARY}.`);
  if (sede && date) {
    parts.push(`Próxima fecha en ${sedeShortName(sede)}: ${fmtDateLong(date)}.`);
  } else {
    const list = (dates || []).filter((x) => x?.sede && x?.date);
    if (list.length === 1) parts.push(`Próxima fecha en ${sedeShortName(list[0].sede)}: ${fmtDateLong(list[0].date)}.`);
    else if (list.length > 1) parts.push(`Próximas fechas: ${list.map((x) => `${sedeShortName(x.sede)}, ${fmtDateLong(x.date)}`).join('; ')}.`);
  }
  parts.push(`Información y citas: ${shareUrl({ sede, src, url })}`);
  return parts.join(' ');
}

/** Enlace de WhatsApp sin destinatario (la persona elige a quién): https://wa.me/?text=… Funciona sin JS. */
export function familyShareHref(config, opts = {}) {
  return `https://wa.me/?text=${encodeURIComponent(familyShareText(config, opts))}`;
}

// ---------------------------------------------------------------------------
// Señales marcadas en la landing (contrato §9.2). Van a sessionStorage, NUNCA a la URL ni a la analítica.
// El flujo las precarga solo después del consentimiento de salud (takeSignals las lee y las borra).

export const SIGNALS_KEY = 'drIbarra.senales';

/** Guarda la lista de claves de señales (JSON). Lista vacía: borra. Devuelve false si no hay almacenamiento. */
export function saveSignals(list = []) {
  const keys = [...new Set((Array.isArray(list) ? list : []).map((x) => String(x || '').trim()).filter(Boolean))];
  try {
    if (keys.length) sessionStorage.setItem(SIGNALS_KEY, JSON.stringify(keys));
    else sessionStorage.removeItem(SIGNALS_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Lee las señales guardadas SIN borrarlas (p. ej., para saber si ofrecer la precarga). */
export function peekSignals() {
  try {
    const list = JSON.parse(sessionStorage.getItem(SIGNALS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x) : [];
  } catch {
    return [];
  }
}

/** Lee y borra las señales guardadas (una sola vez). [] si no hay. */
export function takeSignals() {
  const list = peekSignals();
  try {
    sessionStorage.removeItem(SIGNALS_KEY);
  } catch {
    /* sin almacenamiento */
  }
  return list;
}

// ---------------------------------------------------------------------------
// Calendario: .ics y Google Calendar (sin datos personales ni de salud).

const icsDate = (value) => toDate(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsEscape = (text) => String(text || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

function foldLine(line) {
  const out = [];
  let rest = line;
  while (rest.length > 73) {
    out.push(rest.slice(0, 73));
    rest = ` ${rest.slice(73)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

/** Archivo iCalendar de una cita, con alarma 2 h antes. */
export function buildIcs({ uid, start, end, title, location, description }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Dr Jesus Ibarra//Agendado//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}@agendado-dr-ibarra`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEscape(title)}`,
    `LOCATION:${icsEscape(location)}`,
    `DESCRIPTION:${icsEscape(description)}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT2H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape(title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

export function googleCalendarUrl({ start, end, title, location, description }) {
  const params = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${icsDate(start)}/${icsDate(end)}`, details: description, location });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** Descarga un archivo generado en el navegador. Devuelve false si el navegador no lo permite. */
export function downloadFile(filename, content, type = 'text/plain') {
  try {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Borrador del flujo (guardado parcial). localStorage con try/catch; si falla, queda en memoria.

// Dura pocas horas y vive solo en este navegador. Nunca guarda respuestas de salud (preguntas sensibles ni
// texto libre): se vuelven a pedir al retomar. Se borra al confirmar, con «Borrar mis respuestas», con
// «Prefiero no compartirlo» y al reiniciar la demo.
const DRAFT_KEY = 'drIbarra.agendar.borrador.v2';
export const DRAFT_HOURS = 2;
const DRAFT_MAX_AGE_MS = DRAFT_HOURS * 60 * 60 * 1000;
let memoryDraft = null;

/** Respuestas que sí se pueden guardar en el dispositivo: sin preguntas sensibles ni texto libre. */
export function nonSensitiveAnswers(config, answers = {}) {
  const blocked = new Set((config.questions || []).filter((q) => q.sensitive || q.type === 'text').map((q) => q.key));
  return Object.fromEntries(Object.entries(answers).filter(([key]) => !blocked.has(key)));
}

export function loadDraft() {
  let draft = memoryDraft;
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) draft = JSON.parse(raw);
  } catch {
    /* sin almacenamiento: se usa la copia en memoria */
  }
  if (!draft?.savedAt || Date.now() - new Date(draft.savedAt).getTime() > DRAFT_MAX_AGE_MS) {
    clearDraft();
    return null;
  }
  return draft;
}

export function saveDraft(draft) {
  memoryDraft = { ...draft, savedAt: new Date().toISOString() };
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(memoryDraft));
  } catch {
    /* sin almacenamiento: queda en memoria */
  }
}

export function clearDraft() {
  memoryDraft = null;
  try {
    localStorage.removeItem(DRAFT_KEY);
    localStorage.removeItem('drIbarra.agendar.borrador.v1'); // versión anterior (podía guardar respuestas de salud)
  } catch {
    /* nada que borrar */
  }
}

// ---------------------------------------------------------------------------
// Datos de contacto (validación amable)

/** WhatsApp mexicano válido: 10 dígitos (acepta lada 52 o 521 al inicio). */
export function phoneDigits(value) {
  let d = digitsOnly(value);
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return d;
}

/** Errores por campo ({} si todo bien). */
export function validateContact({ name, whatsapp, privacy }, { requirePrivacy = true } = {}) {
  const errors = {};
  if (!String(name || '').trim() || String(name).trim().length < 2) errors.name = 'Escriba su nombre, por favor.';
  if (phoneDigits(whatsapp).length !== 10) errors.whatsapp = 'Revise el número: son 10 dígitos, por ejemplo 618 123 4567.';
  if (requirePrivacy && !privacy) errors.privacy = 'Para apartar el lugar necesitamos que acepte el aviso de privacidad.';
  return errors;
}

// ---------------------------------------------------------------------------
// Varios

/**
 * Desplaza la página a un elemento por id (las anclas "#id" chocan con el router por hash).
 * Suave solo en modo de movimiento completo; con lite o reducido, salto directo. focus: lleva el foco al destino.
 */
export function scrollToId(id, { focus = false } = {}) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: motionMode() === 'full' ? 'smooth' : 'auto', block: 'start' });
  if (focus) {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  }
}

/** Comparte un texto con la hoja nativa del celular o, si no existe, por WhatsApp. */
export async function shareText(text, title = 'Resumen de la cita') {
  try {
    if (typeof navigator !== 'undefined' && navigator.share) {
      await navigator.share({ title, text });
      return true;
    }
  } catch {
    return false;
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return true;
}

