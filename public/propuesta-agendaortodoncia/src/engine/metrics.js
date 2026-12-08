// Métricas del embudo y del día (síntesis §4.4). Funciones puras sobre leads/citas.
import { FUNNEL_STAGES, STATUS_RANK, appointmentRank, LOSS_REASONS } from './constants.js';
import { toDate, toISODate } from './dates.js';
import { groupBy, median } from './util.js';
import { profileChecks } from './profile.js';

const byIdMap = (list) => new Map((list || []).map((x) => [x.id, x]));

/** Etapa máxima alcanzada por un lead (0 = lead … 5 = inició). */
export function stageRank(lead, appointmentsById) {
  const appt = lead.appointmentId ? appointmentsById.get(lead.appointmentId) : null;
  return Math.max(Number(lead.maxStage) || 0, STATUS_RANK[lead.status] ?? 0, appointmentRank(appt));
}

/**
 * Embudo: [{ id, label, count, fromPrev (0-1|null), fromTop (0-1|null) }].
 */
export function funnel(leads = [], appointments = []) {
  const map = byIdMap(appointments);
  const ranks = leads.map((l) => stageRank(l, map));
  const top = leads.length;
  let prev = null;
  return FUNNEL_STAGES.map((stage) => {
    const count = ranks.filter((r) => r >= stage.rank).length;
    const row = {
      id: stage.id,
      label: stage.label,
      count,
      fromPrev: prev == null ? null : prev ? count / prev : 0,
      fromTop: top ? count / top : null,
    };
    prev = count;
    return row;
  });
}

/**
 * Desglose por dimensión: by = 'channel' | 'sedeId' | 'segment' | 'tier'.
 * @returns {Array<{ key, total, booked, attended, started, bookedRate }>}
 */
export function breakdown(leads = [], appointments = [], by = 'channel') {
  const map = byIdMap(appointments);
  const groups = groupBy(leads, (l) => (by === 'tier' ? l.score?.tier : l[by]));
  return Object.entries(groups)
    .map(([key, list]) => {
      const ranks = list.map((l) => stageRank(l, map));
      const booked = ranks.filter((r) => r >= 1).length;
      return {
        key,
        total: list.length,
        booked,
        attended: ranks.filter((r) => r >= 3).length,
        started: ranks.filter((r) => r >= 5).length,
        bookedRate: list.length ? booked / list.length : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
}

/** Motivos de pérdida: [{ id, label, count }] ordenado. */
export function lossReasons(leads = []) {
  const lost = leads.filter((l) => l.status === 'perdido');
  const groups = groupBy(lost, (l) => l.lossReason || 'otro');
  return Object.entries(groups)
    .map(([id, list]) => ({ id, label: LOSS_REASONS[id]?.label || id, count: list.length }))
    .sort((a, b) => b.count - a.count);
}

/** Tiempo de primera respuesta (automática, simulada en segundos) y contacto humano. */
export function responseTimes(leads = []) {
  const auto = leads.map((l) => l.firstResponseSec).filter(Number.isFinite);
  const human = leads
    .filter((l) => l.contactedAt)
    .map((l) => (toDate(l.contactedAt) - toDate(l.createdAt)) / 1000)
    .filter((s) => Number.isFinite(s) && s >= 0);
  return {
    autoMedianSec: median(auto),
    humanMedianSec: median(human),
    humanWithin15min: human.length ? human.filter((s) => s <= 15 * 60).length / human.length : null,
    sample: { auto: auto.length, human: human.length },
  };
}

/** Tasa de inasistencia sobre citas pasadas que se resolvieron (asistió o no asistió). */
export function noShowRate(appointments = []) {
  const resolved = appointments.filter((a) => a.status === 'asistio' || a.status === 'no_show');
  if (!resolved.length) return null;
  return resolved.filter((a) => a.status === 'no_show').length / resolved.length;
}

/** Perfil 8/8 en citas próximas activas. */
export function profileStats(leads = [], appointments = [], config, now = new Date()) {
  const leadMap = byIdMap(leads);
  const upcoming = appointments.filter((a) => toDate(a.start) >= toDate(now) && !['cancelada', 'no_show'].includes(a.status));
  const checks = upcoming.map((a) => profileChecks(leadMap.get(a.leadId), a, config));
  return {
    total: upcoming.length,
    complete: checks.filter((c) => c.complete).length,
    avgDone: checks.length ? checks.reduce((acc, c) => acc + c.done, 0) / checks.length : null,
  };
}

/**
 * Resumen para la pantalla "Hoy" de la app del doctor.
 * @returns {{ appointmentsToday, pendingApproval, newUnanswered, urgent, upcoming }}
 */
export function todayOverview(state, now = new Date()) {
  const today = toISODate(now);
  const appts = state.appointments || [];
  const leads = state.leads || [];
  const sortByStart = (a, b) => String(a.start).localeCompare(String(b.start));
  return {
    appointmentsToday: appts.filter((a) => toISODate(a.start) === today && a.status !== 'cancelada').sort(sortByStart),
    pendingApproval: appts.filter((a) => a.status === 'por_aprobar' && toDate(a.end) >= toDate(now)).sort(sortByStart),
    newUnanswered: leads
      .filter((l) => l.status === 'nuevo' && !l.contactedAt)
      .sort((a, b) => (b.score?.total || 0) - (a.score?.total || 0)),
    urgent: leads.filter((l) => l.status === 'urgente'),
    upcoming: appts
      .filter((a) => toDate(a.start) > toDate(now) && !['cancelada', 'no_show', 'asistio'].includes(a.status))
      .sort(sortByStart),
  };
}
