// Escenarios de entrada al chat (síntesis §4.3). Cada uno fija canal, fuente y respuestas precargadas.
// Puro: sin DOM ni vendor (se puede probar en Node).
import { getSede } from '../engine/index.js';

export const DEFAULT_SCENARIO = 'anuncio';

/**
 * Definición base. Los campos `source` y `firstMessage` pueden depender de la sede (clínica aliada).
 * preset: respuestas que el escenario ya conoce (el motor salta esas preguntas).
 */
export const SCENARIOS = [
  {
    id: 'anuncio',
    label: 'Anuncio Click-to-WhatsApp',
    icon: 'zap',
    description: 'Llega desde un anuncio de Meta que abre WhatsApp. Se guarda el ID del anuncio para medir el costo por cita.',
    channel: 'whatsapp',
    source: 'Anuncio Click-to-WhatsApp',
    note: 'ID de anuncio (ejemplo): ctwa-valoracion-dic',
    profileName: 'Laura Méndez',
    firstMessage: 'Hola, vi su anuncio. Quiero información para una valoración.',
    referral: { kind: 'Anuncio · Facebook', title: 'Valoración de ortodoncia y ortopedia en Durango' },
    preset: { fuente: 'anuncio' },
  },
  {
    id: 'instagram',
    label: 'Instagram (enlace en bio)',
    icon: 'camera',
    description: 'Toca el enlace de la bio, que abre WhatsApp con un mensaje precargado. Fuente: Instagram.',
    channel: 'whatsapp',
    source: 'Instagram (enlace en bio)',
    note: '',
    profileName: 'Mariana Ruiz',
    firstMessage: 'Hola, vengo de su Instagram. Quiero agendar una valoración.',
    preset: { fuente: 'redes' },
  },
  {
    id: 'aliada',
    label: 'Clínica aliada (QR)',
    icon: 'building',
    description: 'Escanea el QR en la recepción de la clínica aliada: la sede llega precargada y solo se ofrecen sus fechas de visita.',
    channel: 'whatsapp',
    source: (sede) => `${sede?.name || 'Clínica aliada'} (QR en recepción)`,
    note: '',
    profileName: 'Rosa Herrera',
    firstMessage: (sede) =>
      // Un solo nombre para la clínica en toda la conversación: el de la sede (p. ej., «CDent Súchil»), no la razón social.
      `Hola, me dieron este número en ${sede?.name || 'mi clínica'} para agendar una valoración con el doctor.`,
    preset: { fuente: 'clinica' },
    presetSede: 'suchil',
  },
  {
    id: 'llamada',
    label: 'Llamada perdida',
    icon: 'phone',
    description: 'Nadie alcanzó a contestar. En menos de 30 segundos sale un WhatsApp automático con una sola pregunta.',
    channel: 'whatsapp',
    source: 'Llamada perdida (respuesta automática)',
    note: '',
    profileName: 'Jorge Salinas',
    firstMessage: null,
    preset: {},
  },
  {
    id: 'recordatorios',
    label: 'Recordatorios (paciente de la demo)',
    icon: 'bell',
    description: 'Toma una cita pendiente de la demo y muestra la cadena de recordatorios. Responder «Confirmo» la confirma en la agenda.',
    channel: 'whatsapp',
    source: '',
    note: '',
    profileName: '',
    firstMessage: null,
    preset: {},
  },
];

const BY_ID = Object.fromEntries(SCENARIOS.map((s) => [s.id, s]));

/** Id válido de escenario o null (para leer ?escenario= del hash). */
export function resolveScenarioId(id) {
  return id && BY_ID[id] ? id : null;
}

/** Sede aliada para el escenario de clínica: la pedida en ?sede= si es aliada y activa; si no, la del escenario. */
function partnerSede(config, scenario, requestedSedeId) {
  const isPartner = (sede) => sede && sede.active && sede.kind === 'aliada';
  const requested = getSede(config, requestedSedeId);
  if (isPartner(requested)) return requested;
  const fallback = getSede(config, scenario.presetSede);
  if (isPartner(fallback)) return fallback;
  return (config.sedes || []).find(isPartner) || null;
}

/**
 * Escenario concreto para la config actual.
 * @returns {{ id, label, icon, description, channel, source, note, profileName, firstMessage, referral, preset, sede }}
 */
export function resolveScenario(id, config, { sedeId } = {}) {
  const base = BY_ID[id] || BY_ID[DEFAULT_SCENARIO];
  const sede = base.presetSede ? partnerSede(config, base, sedeId) : null;
  const pick = (value) => (typeof value === 'function' ? value(sede) : value);
  const preset = { ...base.preset };
  if (sede) preset.sede = sede.id;
  return {
    ...base,
    sede,
    source: pick(base.source),
    firstMessage: pick(base.firstMessage),
    preset,
  };
}
