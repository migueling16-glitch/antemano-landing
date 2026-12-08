// Catálogos fijos del dominio (ids estables + etiquetas en español + tono visual de badge).
// Tonos válidos para <Badge tone>: neutral | brand | accent | success | warning | danger | info.

const index = (list) => Object.fromEntries(list.map((item) => [item.id, item]));

export const SEGMENT_LIST = [
  { id: 'nino', label: 'Niño/a (6 a 11)', short: 'Niño/a' },
  { id: 'adolescente', label: 'Adolescente (12 a 17)', short: 'Adolescente' },
  { id: 'adulto', label: 'Adulto (18+)', short: 'Adulto' },
  { id: 'menor6', label: 'Menor de 6 años', short: 'Menor de 6 años' },
  { id: 'paciente', label: 'Paciente actual', short: 'Paciente' },
];
export const SEGMENTS = index(SEGMENT_LIST);

export const LEAD_STATUS_LIST = [
  { id: 'nuevo', label: 'Nuevo', tone: 'info' },
  { id: 'agendado', label: 'Agendado', tone: 'brand' },
  { id: 'por_aprobar', label: 'Por aprobar', tone: 'warning' },
  { id: 'confirmado', label: 'Confirmado', tone: 'success' },
  { id: 'asistio', label: 'Asistió', tone: 'success' },
  { id: 'plan_presentado', label: 'Plan presentado', tone: 'brand' },
  { id: 'inicio', label: 'Inició tratamiento', tone: 'accent' },
  { id: 'perdido', label: 'Perdido', tone: 'neutral' },
  { id: 'nutrir', label: 'Nutrir', tone: 'neutral' },
  { id: 'observacion', label: 'Observación', tone: 'info' },
  { id: 'urgente', label: 'Urgente', tone: 'danger' },
  { id: 'referido', label: 'Referido', tone: 'neutral' },
];
export const LEAD_STATUSES = index(LEAD_STATUS_LIST);

export const APPOINTMENT_STATUS_LIST = [
  { id: 'pendiente', label: 'Pendiente de confirmar', short: 'Pendiente', tone: 'warning' },
  { id: 'por_aprobar', label: 'Por aprobar (doctor)', short: 'Por aprobar', tone: 'warning' },
  { id: 'confirmada', label: 'Confirmada', short: 'Confirmada', tone: 'success' },
  { id: 'asistio', label: 'Asistió', short: 'Asistió', tone: 'brand' },
  { id: 'no_show', label: 'No asistió', short: 'No asistió', tone: 'danger' },
  { id: 'cancelada', label: 'Cancelada', short: 'Cancelada', tone: 'neutral' },
];
export const APPOINTMENT_STATUSES = index(APPOINTMENT_STATUS_LIST);

export const CHANNEL_LIST = [
  { id: 'web', label: 'Landing' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'aliada', label: 'Clínica aliada' },
  { id: 'telefono', label: 'Teléfono' },
];
export const CHANNELS = index(CHANNEL_LIST);

// Etiquetas en lenguaje del consultorio (los ids internos no cambian).
export const TIER_LIST = [
  { id: 'prioridad', label: 'Prioridad alta', tone: 'accent' },
  { id: 'estandar', label: 'Prioridad media', tone: 'brand' },
  { id: 'nutrir', label: 'Prioridad baja', tone: 'neutral' },
];
export const TIERS = index(TIER_LIST);

export const LOSS_REASON_LIST = [
  { id: 'precio', label: 'Precio' },
  { id: 'financiamiento', label: 'Financiamiento' },
  { id: 'momento', label: 'No es el momento' },
  { id: 'competidor', label: 'Eligió a otro doctor' },
  { id: 'distancia', label: 'Distancia o sede' },
  { id: 'inalcanzable', label: 'No se pudo contactar' },
  { id: 'no_show', label: 'No asistió y no reprogramó' },
  { id: 'otro', label: 'Otro' },
];
export const LOSS_REASONS = index(LOSS_REASON_LIST);

export const ROUTE_ACTION_LIST = [
  { id: 'book', label: 'Agendar valoración', tone: 'brand' },
  { id: 'review', label: 'Revisión previa del doctor', tone: 'warning' },
  { id: 'urgent', label: 'Urgencia', tone: 'danger' },
  { id: 'control', label: 'Cita de control', tone: 'info' },
  { id: 'refer', label: 'Referir', tone: 'neutral' },
  { id: 'orient', label: 'Orientar', tone: 'info' },
  { id: 'observe', label: 'Observación', tone: 'info' },
];
export const ROUTE_ACTIONS = index(ROUTE_ACTION_LIST);

export const TRIGGER_LIST = [
  { id: 'on_book', label: 'Al agendar' },
  { id: 'before_72h', label: '72 h antes (o 48 h)' },
  { id: 'before_24h', label: '24 h antes (solo si no confirmó)' },
  { id: 'before_3h', label: '3 h antes' },
  { id: 'no_show', label: 'Si no asistió' },
  { id: 'after_visit', label: 'Después de la cita' },
  { id: 'review', label: 'Invitación a reseña (aparte, opcional)' },
  { id: 'plan_7d', label: '7 días después de presentar el plan' },
  { id: 'abandon_1h', label: 'Abandono: 1 h' },
  { id: 'abandon_d2', label: 'Abandono: día 2' },
  { id: 'abandon_d7', label: 'Abandono: día 7' },
  { id: 'date_change', label: 'Cambio de fecha (aviso que envía el consultorio)' },
];
export const TRIGGERS = index(TRIGGER_LIST);

// Estados de un recordatorio (appointment.reminders[].status y planes de seguimiento). Ver reminderStatusLabel().
export const REMINDER_STATUS_LIST = [
  { id: 'programado', label: 'Programado', tone: 'neutral' },
  { id: 'enviado', label: 'Enviado (simulado)', tone: 'info' },
  { id: 'respondido', label: 'Respondió', tone: 'success' },
  { id: 'omitido', label: 'Omitido', tone: 'neutral' },
  { id: 'omitido_confirmo', label: 'Omitido: ya confirmó', tone: 'neutral' },
  { id: 'omitido_movida', label: 'Omitido: la cita se movió', tone: 'warning' },
  { id: 'omitido_baja', label: 'Omitido: pidió BAJA', tone: 'neutral' },
  { id: 'omitido_sin_consentimiento', label: 'Omitido: sin permiso de marketing', tone: 'neutral' },
  { id: 'omitido_agendo', label: 'Omitido: ya agendó', tone: 'neutral' },
  { id: 'omitido_limite', label: 'Omitido: tope de 3 contactos en 14 días', tone: 'neutral' },
  { id: 'cancelado', label: 'Cancelado', tone: 'neutral' },
];
export const REMINDER_STATUSES = index(REMINDER_STATUS_LIST);

// Acciones que puede ejecutar una opción del menú del bot (messaging.botMenu[].action).
// Los ids coinciden con los de runAction en src/bot/conversation.js.
export const BOT_MENU_ACTION_LIST = [
  { id: 'agendar', label: 'Agendar valoración' },
  { id: 'precios', label: 'Precios y pagos' },
  { id: 'sedes', label: 'Sedes y próximas fechas' },
  { id: 'location', label: 'Ubicación y cómo llegar' },
  { id: 'paciente', label: 'Ya soy paciente (control o duda)' },
  { id: 'humano', label: 'Pasar con una persona' },
  { id: 'datos', label: 'Mis datos (ARCO) y BAJA' },
  { id: 'baja', label: 'Dejar de recibir mensajes opcionales (BAJA)' },
];
export const BOT_MENU_ACTIONS = index(BOT_MENU_ACTION_LIST);
/** Acción de una opción personalizada sin acción reconocida: pasar con una persona (nunca "no entendí"). */
export const DEFAULT_BOT_MENU_ACTION = 'humano';

/** Acción efectiva de una opción del menú: su `action` si es válida; si no, su id si es una acción; si no, 'humano'. */
export function botMenuAction(item) {
  if (item && BOT_MENU_ACTIONS[item.action]) return item.action;
  if (item && BOT_MENU_ACTIONS[item.id]) return item.id;
  return DEFAULT_BOT_MENU_ACTION;
}

// Textos del bot que el doctor puede editar (config.messaging.botTexts[key]). Mismas claves que COPY en src/bot/copy.js.
// Admiten variables de plantilla ({{tutor}}, {{fecha}}, {{hora}}, {{sede}}, ...) donde `vars` lo indica.
export const BOT_TEXT_LIST = [
  { key: 'greeting', label: 'Respuesta a «hola»', group: 'Conversación' },
  { key: 'menuBody', label: 'Pregunta del menú', group: 'Conversación' },
  { key: 'anythingElse', label: 'Cierre: ¿algo más?', group: 'Conversación' },
  { key: 'thanks', label: 'Respuesta a «gracias» (despedida)', group: 'Conversación' },
  { key: 'notUnderstood', label: 'Cuando el bot no entiende', group: 'Conversación' },
  { key: 'missedCallOpen', label: 'Llamada perdida (en horario)', group: 'Conversación' },
  { key: 'missedCallClosed', label: 'Llamada perdida (fuera de horario)', group: 'Conversación' },
  { key: 'reviewPolicy', label: 'Aviso de reprogramación al confirmar', group: 'Agendar' },
  { key: 'reviewQuestion', label: 'Pregunta de compromiso', group: 'Agendar' },
  { key: 'pendingApproval', label: 'Cita apartada por aprobar', group: 'Agendar' },
  { key: 'cancelled', label: 'No apartó la cita', group: 'Agendar' },
  { key: 'rescheduled', label: 'Cita reprogramada', group: 'Agendar' },
  { key: 'confirmedThanks', label: 'Gracias por confirmar', group: 'Recordatorios', vars: ['tutor', 'fecha', 'hora', 'sede'] },
  { key: 'alreadyConfirmed', label: 'Ya estaba confirmada', group: 'Recordatorios' },
  { key: 'onWay', label: 'Respuesta a «voy en camino»', group: 'Recordatorios' },
  { key: 'declined', label: 'Ya no le interesa', group: 'Recordatorios' },
  { key: 'humanWillReply', label: 'Mensaje recibido (con una persona)', group: 'Persona' },
  { key: 'callRequested', label: 'Pidió llamada de orientación', group: 'Persona' },
];
export const BOT_TEXT_KEYS = BOT_TEXT_LIST.map((t) => t.key);

export const QUESTION_TYPE_LIST = [
  { id: 'single', label: 'Una opción' },
  { id: 'multi', label: 'Varias opciones' },
  { id: 'number', label: 'Número' },
  { id: 'text', label: 'Texto libre' },
  { id: 'sede', label: 'Sede' },
  { id: 'consent', label: 'Consentimiento' },
  { id: 'contact', label: 'Datos de contacto' },
];
export const QUESTION_TYPES = index(QUESTION_TYPE_LIST);

export const CONDITION_OP_LIST = [
  { id: 'eq', label: 'es igual a' },
  { id: 'neq', label: 'no es' },
  { id: 'in', label: 'es alguna de' },
  { id: 'nin', label: 'no es ninguna de' },
  { id: 'gte', label: 'es mayor o igual a' },
  { id: 'lte', label: 'es menor o igual a' },
  { id: 'answered', label: 'está respondida' },
  { id: 'tag', label: 'tiene la etiqueta' },
  { id: 'ntag', label: 'no tiene la etiqueta' },
];
export const CONDITION_OPS = index(CONDITION_OP_LIST);

// Etapas del embudo. rank: hasta dónde llegó el lead (para contar conversiones).
export const FUNNEL_STAGES = [
  { id: 'leads', label: 'Solicitudes', rank: 0 },
  { id: 'agendados', label: 'Agendaron', rank: 1 },
  { id: 'confirmados', label: 'Confirmaron', rank: 2 },
  { id: 'asistieron', label: 'Asistieron', rank: 3 },
  { id: 'plan', label: 'Plan presentado', rank: 4 },
  { id: 'inicio', label: 'Iniciaron', rank: 5 },
];

export const STATUS_RANK = {
  nuevo: 0, nutrir: 0, observacion: 0, urgente: 0, referido: 0, perdido: 0,
  agendado: 1, por_aprobar: 1, confirmado: 2, asistio: 3, plan_presentado: 4, inicio: 5,
};

// Una falta solo cuenta como "confirmó" si la cita llegó a confirmarse (confirmedAt); ver appointmentRank.
export const APPOINTMENT_RANK = {
  pendiente: 1, por_aprobar: 1, cancelada: 1, no_show: 1, confirmada: 2, asistio: 3,
};

/** Etapa del embudo que aporta una cita: la falta confirmada cuenta como "confirmó", la no confirmada como "agendó". */
export function appointmentRank(appointment) {
  if (!appointment) return 0;
  const base = APPOINTMENT_RANK[appointment.status] ?? 0;
  return appointment.confirmedAt && ['no_show', 'cancelada'].includes(appointment.status) ? Math.max(base, 2) : base;
}

// Claves de pregunta con significado estructural para el motor. No se deben borrar en el editor.
export const RESERVED_KEYS = {
  who: 'para_quien',
  age: 'edad',
  sede: 'sede',
  healthConsent: 'consent_salud',
  decisor: 'decisor',
  payment: 'pago',
  source: 'fuente',
  contact: 'contacto',
};

// Ids de dimensión de scoring con cálculo especial (intención, logística de sede, bono de confirmación).
export const SCORE_DIMENSIONS = {
  clinical: 'clinical',
  intent: 'intent',
  decisor: 'decisor',
  logistics: 'logistics',
  payment: 'payment',
  source: 'source',
};
