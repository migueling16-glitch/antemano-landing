// Cumplimiento de publicidad de salud (RLGSMP Arts. 9, 11 y 19) y de anuncios en Meta — apoyo, no asesoría jurídica.
import { normalizeText } from './util.js';

// Cada término: reason (en palabras simples), law (referencia legal, se muestra aparte en «¿Por qué?») y
// suggestion (qué escribir en su lugar). Se comparan sin acentos ni mayúsculas, así que se escriben completos y con acentos.
export const DEFAULT_BANNED_TERMS = [
  { term: 'garantizado', reason: 'Promete un resultado.', law: 'RLGSMP Art. 9', suggestion: 'explique qué incluye la valoración, sin prometer resultados.' },
  { term: 'garantizamos', reason: 'Promete un resultado.', law: 'RLGSMP Art. 9', suggestion: 'explique qué incluye la valoración, sin prometer resultados.' },
  { term: 'garantizada', reason: 'Promete un resultado.', law: 'RLGSMP Art. 9', suggestion: 'explique qué incluye la valoración, sin prometer resultados.' },
  { term: '100%', reason: 'Es una afirmación absoluta que no se puede demostrar.', law: 'RLGSMP Arts. 9 y 11', suggestion: 'quite el porcentaje o diga de dónde sale el dato.' },
  { term: 'sin dolor', reason: 'Es una promesa que no se puede asegurar.', law: 'RLGSMP Art. 11', suggestion: '«Puede haber molestias los primeros días; el doctor le explica cómo manejarlas».' },
  { term: 'sonrisa perfecta', reason: 'Promete un resultado.', law: 'RLGSMP Art. 9', suggestion: '«Revise su sonrisa con calma».' },
  { term: 'resultados inmediatos', reason: 'Promete un resultado.', law: 'RLGSMP Art. 9', suggestion: '«Cada caso lleva su tiempo; en la valoración le damos un rango».' },
  { term: 'el mejor', reason: 'Se compara con otros profesionales.', law: 'RLGSMP Art. 11', suggestion: 'describa lo que usted ofrece, sin compararse.' },
  { term: 'los mejores', reason: 'Se compara con otros profesionales.', law: 'RLGSMP Art. 11', suggestion: 'describa lo que usted ofrece, sin compararse.' },
  { term: 'el único', reason: 'Se compara con otros profesionales.', law: 'RLGSMP Art. 11', suggestion: 'describa lo que usted ofrece, sin compararse.' },
  { term: 'diagnóstico por WhatsApp', reason: 'El diagnóstico siempre es en persona.', law: 'Buena práctica clínica', suggestion: '«Por WhatsApp le orientamos y agendamos».' },
  { term: 'más probada', reason: 'Es una comparación que no se puede sustentar.', law: 'RLGSMP Art. 11', suggestion: 'explique cómo funciona, sin compararla.' },
  { term: 'con éxito', reason: 'Sugiere un resultado.', law: 'RLGSMP Art. 9', suggestion: 'hable del proceso, no del resultado.' },
  { term: 'gratis', reason: 'Solo se puede decir si de verdad no tiene costo y está documentado.', law: 'Ley Federal de Protección al Consumidor', suggestion: 'diga el costo o «sin costo adicional» si así es.' },
  { term: 'gratuito', reason: 'Solo se puede decir si de verdad no tiene costo y está documentado.', law: 'Ley Federal de Protección al Consumidor', suggestion: 'diga el costo o «sin costo adicional» si así es.' },
  { term: 'gratuita', reason: 'Solo se puede decir si de verdad no tiene costo y está documentado.', law: 'Ley Federal de Protección al Consumidor', suggestion: 'diga el costo o «sin costo adicional» si así es.' },
  { term: 'de confianza', reason: 'Es un calificativo que no se puede demostrar.', law: 'RLGSMP Art. 11', suggestion: 'diga hechos: sedes, horario y qué incluye la valoración.' },
  { term: 'sin sorpresas', reason: 'Es una promesa que no se puede asegurar.', law: 'RLGSMP Art. 11', suggestion: '«Le damos por escrito el costo y la mensualidad».' },
  { term: 'en minutos', reason: 'El tiempo de respuesta no está medido.', law: 'Ley Federal de Protección al Consumidor', suggestion: '«Le respondemos en horario de atención».' },
  { term: 'antes que a nadie', reason: 'Promete un trato preferente que no se puede asegurar.', law: 'Ley Federal de Protección al Consumidor', suggestion: '«Le ofrecemos los primeros espacios disponibles».' },
  { term: 'mayoría de las familias', reason: 'Habla de una mayoría sin un dato que la respalde.', law: 'RLGSMP Art. 11', suggestion: 'quite la comparación o cite el dato y su fuente.' },
];

// Mientras la especialidad no esté verificada (cédula de especialidad), el texto público no puede
// presentar al doctor como especialista (RLGSMP Art. 19 / uso del título).
const PENDING_SPECIALTY_TERMS = [
  { re: /\bespecialista/, label: 'especialista' },
  { re: /\bespecializad[oa]s?\b/, label: 'especializado' },
  { re: /\bortodoncista/, label: 'ortodoncista' },
  { re: /\bortopedista/, label: 'ortopedista' },
  { re: /\bposgrado/, label: 'posgrado' },
  { re: /\bespecialidad/, label: 'especialidad' },
  { re: /\buabc\b/, label: 'UABC' },
  { re: /\bmaxilofacial/, label: 'maxilofacial' },
];
const PENDING_SPECIALTY = {
  reason: 'Presenta al doctor como especialista; solo se puede con la cédula de especialidad capturada y verificada.',
  law: 'RLGSMP Art. 19',
  suggestion: '«el doctor», «Dr. Jesús Ibarra» o «revisión de ortodoncia».',
};

// Sin excepciones: aunque la frase cite a la AAO ("revisión con un ortodoncista"), junto al nombre del doctor
// insinúa su título. Escriba "revisión de ortodoncia" hasta verificar la especialidad.

/**
 * Reglas para textos de anuncios en Meta (no aplican a la landing ni al bot): preguntas que aluden a un
 * atributo personal o de salud del lector. Escriba en tercera persona ("Revisión de mordida para niños").
 */
export const AD_RULES = [
  {
    re: /¿\s*(tienes|tiene|te da|le da|sufre|sufres|tu hij[oa] tiene|su hij[oa] tiene|te da pena|le da pena)\b/i,
    term: '¿Tiene…? / ¿Tu hijo tiene…?',
    reason: 'En anuncios, Meta no permite preguntar por la salud o la apariencia de quien lo lee.',
    law: 'Políticas de publicidad de Meta (atributos personales)',
    suggestion: 'hable en tercera persona, por ejemplo «Revisión de mordida para niños en Durango».',
  },
];

/** true si el campo está vacío o dice "pendiente". */
export function isPending(value) {
  return !value || /pendiente/i.test(String(value));
}

/** La especialidad solo cuenta como verificada con el interruptor encendido y la cédula capturada. */
export function specialtyVerified(config = {}) {
  const d = config.doctor || {};
  return Boolean(d.especialidadVerificada) && !isPending(d.cedulaEspecialidad);
}

/** Lista efectiva de términos: la de la config sin renglones vacíos; si no queda ninguno, la de fábrica. */
export function effectiveBannedTerms(config = {}) {
  const custom = (config.legal?.bannedTerms || []).filter((t) => normalizeText(t?.term).trim());
  return custom.length ? custom : DEFAULT_BANNED_TERMS;
}

/**
 * Busca términos que el editor debe bloquear o advertir.
 * Si la especialidad no está verificada, también marca "especialista", "ortodoncista", "posgrado", etc.
 * @param {object} opts { context?: 'anuncio' } — con 'anuncio' se agregan las reglas de Meta.
 * @returns {Array<{ term, reason }>}
 */
export function findBannedTerms(text, config = {}, { context } = {}) {
  const haystack = normalizeText(text);
  const found = effectiveBannedTerms(config).filter(({ term }) => haystack.includes(normalizeText(term).trim()));
  if (!specialtyVerified(config)) {
    for (const { re, label } of PENDING_SPECIALTY_TERMS) {
      if (re.test(haystack)) found.push({ term: label, ...PENDING_SPECIALTY });
    }
  }
  if (context === 'anuncio') {
    for (const rule of AD_RULES) if (rule.re.test(String(text || ''))) found.push({ term: rule.term, reason: rule.reason, law: rule.law, suggestion: rule.suggestion });
  }
  return found;
}

/**
 * Consejo en palabras simples para un hallazgo de findBannedTerms:
 * «No use «sonrisa perfecta»: promete un resultado. Mejor: «Revise su sonrisa con calma».»
 * (la referencia legal va aparte, en `law`).
 */
export function termAdvice(found) {
  const reason = String(found?.reason || '').trim().replace(/\.$/, '');
  const lower = reason ? reason.charAt(0).toLowerCase() + reason.slice(1) : '';
  const suggestion = String(found?.suggestion || '').trim();
  return `No use «${found?.term}»${lower ? `: ${lower}` : ''}.${suggestion ? ` Mejor: ${suggestion}` : ''}`;
}

/**
 * Renglones de credenciales (Art. 19) para pie de página, perfil de WhatsApp, bios y anuncios.
 * Los de especialidad solo aparecen con la especialidad verificada.
 * @returns {Array<[label, value]>}
 */
export function credentialRows(config = {}) {
  const d = config.doctor || {};
  const value = (v) => (isPending(v) ? 'Pendiente de capturar' : v);
  const rows = [
    ['Institución educativa que expidió el título', value(d.titleInstitution)],
    ['Cédula profesional', value(d.cedulaProfesional)],
  ];
  if (specialtyVerified(config)) {
    rows.push(['Institución que expidió el diploma de especialidad', value(d.specialtyInstitution)]);
    rows.push(['Cédula de especialidad', d.cedulaEspecialidad]);
  }
  return rows;
}

/** Línea de credenciales para pie de página, bot y plantillas (Art. 19). */
export function credentialsLine(config) {
  const d = config.doctor || {};
  return [d.fullName, ...credentialRows(config).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(' · ');
}

/** Checklist mínimo antes de publicar, con su estado según la config. `fix`: sección de Configurar que lo resuelve. */
export function publishChecklist(config) {
  const d = config.doctor || {};
  const customTerms = (config.legal?.bannedTerms || []).filter((t) => normalizeText(t?.term).trim());
  return [
    { id: 'cedula_prof', label: 'Cédula profesional capturada', ok: !isPending(d.cedulaProfesional), fix: 'doctor' },
    { id: 'titulo', label: 'Institución que expidió el título capturada', ok: !isPending(d.titleInstitution), fix: 'doctor' },
    { id: 'cedula', label: 'Especialidad verificada (cédula de especialidad) o textos sin "especialista"', ok: specialtyVerified(config), fix: 'doctor' },
    { id: 'foto', label: 'Foto real del doctor', ok: Boolean(d.photoUrl), fix: 'doctor' },
    { id: 'precios', label: 'Precios confirmados por el doctor', ok: config.settings?.pricesAreExamples === false, fix: 'settings' },
    { id: 'resenas', label: 'Enlace para dejar reseña', ok: Boolean(config.settings?.reviewUrl), fix: 'settings' },
    { id: 'aviso', label: 'Aviso de privacidad revisado por un abogado', ok: Boolean(config.legal?.privacyReviewed), fix: 'doctor' },
    { id: 'publicidad', label: 'Aviso de publicidad ante COFEPRIS presentado para esta versión', ok: publicityNoticeCurrent(config), fix: 'doctor' },
    { id: 'fotos', label: 'Consentimiento firmado de cada foto de caso', ok: (config.landing?.cases || []).every((c) => c.consent), fix: 'landing' },
    { id: 'palabras', label: 'Lista propia de palabras prohibidas capturada', ok: customTerms.length > 0, fix: 'doctor' },
    { id: 'plantillas', label: 'Plantillas de WhatsApp aprobadas y sin datos clínicos', ok: Boolean(config.messaging?.templatesApproved), fix: 'messages' },
    { id: 'aliadas', label: 'Acuerdo de datos con cada clínica aliada activa', ok: (config.sedes || []).filter((s) => s.kind === 'aliada' && s.active).every((s) => s.dataAgreement), fix: 'sedes' },
  ];
}

/** Requisitos de publicación pendientes. */
export function publishBlockers(config) {
  return publishChecklist(config).filter((c) => !c.ok);
}

/**
 * Huella de los textos públicos que cubre el aviso de publicidad (Art. 76: editar el contenido puede requerir aviso nuevo).
 * Es un hash simple y estable del contenido; no es criptográfico.
 */
export function publicCopyFingerprint(config = {}) {
  const l = config.landing || {};
  const d = config.doctor || {};
  const parts = [
    l.heroEyebrow, l.heroTitle, l.heroSubtitle, l.trustLine,
    ...(l.valueProps || []).flatMap((v) => [v.title, v.text]),
    ...(l.faqs || []).flatMap((f) => [f.q, f.a]),
    l.signsNote, l.guide?.title, l.guide?.text,
    d.bioShort, d.bioLong, d.specialtyLine,
    ...(config.services || []).filter((s) => s.visible).flatMap((s) => [s.name, s.description, s.priceFrom, s.priceTo, s.monthlyFrom]),
    ...(config.appointmentTypes || []).map((t) => t.price),
  ];
  let h = 5381;
  for (const ch of parts.map((p) => String(p ?? '')).join('|')) h = ((h << 5) + h + ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/** ¿El aviso de publicidad presentado cubre los textos actuales? */
export function publicityNoticeCurrent(config = {}) {
  const legal = config.legal || {};
  if (!legal.publicityNoticeFiled) return false;
  return !legal.publicityNoticeVersion || legal.publicityNoticeVersion === publicCopyFingerprint(config);
}
