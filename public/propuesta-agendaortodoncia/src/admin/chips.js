// Estados y prioridad de la app del doctor (DISENO.md §6.1). Siempre con ícono y texto (1.4.1), sin animación.
// Los usan la app (admin) y el panel en vivo del simulador (bot): por eso viven aparte y traen su propia hoja.
import { html } from '../vendor.js';
import { APPOINTMENT_STATUSES, TIERS } from '../engine/constants.js';
import { Icon, cx, ensureStylesheet } from '../ui/index.js';

ensureStylesheet('adm-chips-css', new URL('./chips.css', import.meta.url).href);

/**
 * Estado de cita:
 * confirmada = pino con palomita · pendiente o por aprobar = tokens "de ejemplo" (ámbar) con reloj ·
 * no asistió = peligro con X · asistió = texto con doble palomita · cancelada = neutro con raya.
 */
const APPT = {
  confirmada: { icon: 'check', mod: 'ok' },
  pendiente: { icon: 'clock', mod: 'wait' },
  por_aprobar: { icon: 'clock', mod: 'wait' },
  no_show: { icon: 'x-circle', mod: 'bad' },
  asistio: { icon: 'check-double', mod: 'done' },
  cancelada: { icon: 'minus', mod: 'off' },
};

export function ApptStatus({ status, short = true, size, class: className }) {
  const meta = APPOINTMENT_STATUSES[status];
  const look = APPT[status] || APPT.cancelada;
  const label = (short ? meta?.short : meta?.label) || status;
  return html`<span class=${cx('adm-chip', `adm-chip--${look.mod}`, size === 'sm' && 'adm-chip--sm', className)}>
    <${Icon} name=${look.icon} size=${14} strokeWidth=${2.25} />${label}
  </span>`;
}

/** Prioridad: pino (alta), ocre (media), neutro (baja). Sin semáforo: el rojo queda para error y urgencia. */
const TIER = {
  prioridad: { icon: 'star', mod: 'high' },
  estandar: { icon: 'target', mod: 'mid' },
  nutrir: { icon: 'heart', mod: 'low' },
};

export function TierChip({ tier, size, class: className }) {
  const look = TIER[tier] || TIER.nutrir;
  return html`<span class=${cx('adm-chip', `adm-chip--${look.mod}`, size === 'sm' && 'adm-chip--sm', className)}>
    <${Icon} name=${look.icon} size=${14} strokeWidth=${2.25} />${TIERS[tier]?.label || tier || 'Sin prioridad'}
  </span>`;
}

const MISSING = {
  paciente: 'faltan datos del paciente',
  decisor: 'falta el decisor',
  motivo: 'falta el motivo',
  tipo: 'falta el tipo de cita correcto',
  sede: 'falta sede y fecha compatibles',
  expectativas: 'faltan las expectativas',
  compromiso: 'falta que confirme',
  trazabilidad: 'faltan los consentimientos',
};

/** Texto de lo que falta ("falta el decisor"; con más de uno, "y 2 más"). Vacío si el perfil está completo. */
export function missingText(checks) {
  const pending = (checks?.items || []).filter((i) => !i.ok);
  if (!pending.length) return '';
  const first = MISSING[pending[0].id] || `falta: ${pending[0].label.toLowerCase()}`;
  return pending.length > 1 ? `${first} y ${pending.length - 1} más` : first;
}

/**
 * "Perfil x/8": regla de 8 marcas estáticas (cumplidas en pino, faltantes en borde de control) y, si no está
 * completa, la condición que falta en texto. Sustituye al anillo animado. `compact` omite el texto.
 */
export function ProfileRule({ checks, compact = false, class: className }) {
  if (!checks) return null;
  const missing = missingText(checks);
  const label = `Perfil ${checks.done} de ${checks.total}${missing ? `: ${missing}` : ': completo'}`;
  return html`<span class=${cx('prof-rule', checks.complete && 'is-complete', className)} title="Cita bien perfilada: 8 condiciones">
    <span class="prof-rule__marks" role="img" aria-label=${label}>
      ${checks.items.map((item) => html`<span key=${item.id} class=${cx('prof-rule__mark', item.ok && 'is-ok')}></span>`)}
    </span>
    <span class="prof-rule__text" aria-hidden="true">
      <strong>Perfil ${checks.done}/${checks.total}</strong>${!compact && missing ? html`<span> · ${missing}</span>` : ''}
    </span>
  </span>`;
}

/** Bandera de cita o regla "Prioridad": pino con estrella (no barro: el barro no es alarma ni énfasis de dato). */
export function PriorityFlag({ size, class: className }) {
  return html`<span class=${cx('adm-chip', 'adm-chip--high', size === 'sm' && 'adm-chip--sm', className)}>
    <${Icon} name="star" size=${14} strokeWidth=${2.25} />Prioridad
  </span>`;
}
