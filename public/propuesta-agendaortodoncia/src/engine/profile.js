// "Cita bien perfilada" = 8 condiciones (síntesis §5.1). La app muestra "perfil X/8".
import { hasValue } from './util.js';
import { RESERVED_KEYS } from './constants.js';
import { collectTags } from './flow.js';

// Preguntas de motivo: las marcadas con role 'motivo' en la config, o estas claves por defecto.
export const MOTIVE_KEYS = ['ninos_senales', 'teen_motivo', 'adulto_motivo', 'paciente_necesita'];

export function motiveKeys(config) {
  const byRole = (config?.questions || []).filter((q) => q.role === 'motivo').map((q) => q.key);
  return byRole.length ? byRole : MOTIVE_KEYS;
}
const SELF_DECIDING_SEGMENTS = new Set(['adulto', 'paciente']);
const MINOR_SEGMENTS = new Set(['nino', 'menor6', 'adolescente']);

/**
 * @returns {{ done: number, total: 8, complete: boolean, items: Array<{ id, label, ok, hint }> }}
 */
export function profileChecks(lead, appointment, config) {
  const answers = lead?.answers || {};
  const segment = lead?.segment;
  const flags = lead?.flags || {};
  const consents = lead?.consents || {};
  const decisor = answers[RESERVED_KEYS.decisor];
  const routeTypeId = lead?.route?.action?.appointmentTypeId;
  const activeAppt = appointment && appointment.status !== 'cancelada' ? appointment : null;
  const decisorAbsent = collectTags(config, answers).includes('decisor_ausente');
  const sedeOk = activeAppt && activeAppt.sedeId === lead?.sedeId && Boolean((config.sedes || []).find((s) => s.id === activeAppt.sedeId && s.active));

  const items = [
    {
      id: 'paciente',
      label: 'Paciente identificado',
      ok: Boolean(hasValue(lead?.patient?.name) && (segment === 'paciente' || hasValue(lead?.patient?.age)) && segment),
      hint: 'Nombre, edad y segmento.',
    },
    {
      id: 'decisor',
      label: 'Decisor identificado y presente',
      // Decisor ausente (M2) no cuenta salvo que el doctor confirme que ya dio su sí.
      ok:
        Boolean(flags.decisorConfirmed) ||
        (!decisorAbsent && (SELF_DECIDING_SEGMENTS.has(segment) || (MINOR_SEGMENTS.has(segment) && decisor === 'yo_decido'))),
      hint: 'Si es menor: quién decide y que asistirá o dará su sí por WhatsApp.',
    },
    {
      id: 'motivo',
      label: 'Motivo elegido de la lista',
      ok: motiveKeys(config).some((k) => hasValue(answers[k])) && Boolean(lead?.route),
      hint: 'Motivo y banderas evaluadas (no es diagnóstico).',
    },
    {
      id: 'tipo',
      label: 'Tipo de cita correcto',
      ok: Boolean(activeAppt && (!routeTypeId || activeAppt.typeId === routeTypeId)),
      hint: 'Coincide con la ruta y su duración.',
    },
    {
      id: 'sede',
      label: 'Sede y fecha compatibles',
      ok: Boolean(sedeOk),
      hint: 'Sede elegida por el paciente, con día y cupo reales.',
    },
    {
      id: 'expectativas',
      label: 'Expectativas alineadas',
      ok: Boolean(flags.expectationsSent),
      hint: 'Recibió qué incluye y cuesta la valoración, que el diagnóstico es presencial y el rango con mensualidad.',
    },
    {
      id: 'compromiso',
      label: 'Compromiso activo',
      ok: Boolean(activeAppt && ['confirmada', 'asistio'].includes(activeAppt.status)),
      hint: 'Confirmó con el botón del recordatorio (48-72 h o a más tardar 24 h antes).',
    },
    {
      id: 'trazabilidad',
      label: 'Trazabilidad y consentimiento',
      ok: Boolean(hasValue(lead?.source) && consents.privacy && consents.health),
      hint: 'Fuente registrada, aviso de privacidad y consentimiento de salud (del tutor si es menor).',
    },
  ];
  const done = items.filter((i) => i.ok).length;
  return { done, total: 8, complete: done === 8, items };
}
