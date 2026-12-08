// Agenda multi-sede: vista por día o semana, filtro por sede, horario o día de visita con cupo usado/total,
// y hoja de acciones por cita (mover, cancelar, asistió / no asistió). Estado de la vista en la URL.
import { html, useState } from '../vendor.js';
import { useStore } from '../store.js';
import { navigate } from '../router.js';
import * as E from '../engine/index.js';
import { Badge, Button, Card, Chip, EmptyState, Icon, IconButton, Segmented, Toggle, cx } from '../ui/index.js';
import { appHref, sedeName, startOfWeek } from './lib.js';
import { PageHeader, AppointmentRow, Bar, BlockTitle } from './parts.js';
import { AppointmentSheet } from './AppointmentSheet.js';

export default function AgendaView({ query = {} }) {
  const config = useStore((s) => s.config);
  const appointments = useStore((s) => s.appointments);
  const leads = useStore((s) => s.leads);
  const [openId, setOpenId] = useState(null);
  const [showCancelled, setShowCancelled] = useState(false);
  const now = new Date();

  const vista = query.vista === 'semana' ? 'semana' : 'dia';
  const sede = query.sede || '';
  const today = E.toISODate(now);
  const sedes = config.sedes.filter((s) => (sede ? s.id === sede : s.active || appointments.some((a) => a.sedeId === s.id)));
  // Sin fecha en la URL y sin citas hoy: abre en el siguiente día con citas (y lo dice), en vez de una pantalla vacía.
  const explicit = /^\d{4}-\d{2}-\d{2}$/.test(query.fecha || '');
  const jumped = !explicit && vista === 'dia' ? nextBusyDay(appointments, sedes, today) : null;
  const date = explicit ? query.fecha : jumped || today;
  const setQuery = (patch) => navigate('/app/agenda', { query: { ...query, ...patch }, replace: true });
  const shift = (days) => setQuery({ fecha: E.toISODate(E.addDays(date, days)) });
  const step = vista === 'semana' ? 7 : 1;

  const leadById = new Map(leads.map((l) => [l.id, l]));
  const visible = appointments.filter((a) => (!sede || a.sedeId === sede) && (showCancelled || a.status !== 'cancelada'));
  const label = vista === 'semana' ? weekLabel(date) : `${E.capitalize(E.fmtDateLong(date))} · ${E.fmtDayDistance(date, now)}`;

  return html`<div class="stack-lg">
    <${PageHeader} title="Agenda" subtitle="Consultorio y días de visita en clínicas aliadas. Usted es una sola persona: las citas y los traslados se respetan entre sedes." />

    <div class="stack">
      <div class="chip-scroll" role="group" aria-label="Sede">
        <${Chip} selected=${!sede} onClick=${() => setQuery({ sede: '' })}>Todas</${Chip}>
        ${config.sedes.map((s) => html`<${Chip} key=${s.id} selected=${sede === s.id} onClick=${() => setQuery({ sede: s.id })}>${s.name}</${Chip}>`)}
      </div>
      <div class="cluster cluster--between">
        <div class="cluster cluster--sm adm-datenav">
          <${IconButton} icon="chevron-left" label=${vista === 'semana' ? 'Semana anterior' : 'Día anterior'} variant="secondary" size="sm" onClick=${() => shift(-step)} />
          <${Button} size="sm" variant="secondary" onClick=${() => setQuery({ fecha: today })}>Hoy</${Button}>
          <${IconButton} icon="chevron-right" label=${vista === 'semana' ? 'Semana siguiente' : 'Día siguiente'} variant="secondary" size="sm" onClick=${() => shift(step)} />
        </div>
        <${Segmented}
          size="sm"
          label="Vista"
          value=${vista}
          onChange=${(v) => setQuery({ vista: v === 'dia' ? '' : v })}
          options=${[{ id: 'dia', label: 'Día' }, { id: 'semana', label: 'Semana' }]}
        />
      </div>
      <div class="cluster cluster--between">
        <h2 class="h4">${label}</h2>
        <${Toggle} checked=${showCancelled} onChange=${setShowCancelled} label="Mostrar canceladas" />
      </div>
    </div>

    ${jumped &&
    html`<div class="callout" role="status">
      <${Icon} name="calendar" size=${18} />
      <div class="stack-sm">
        <p>Hoy no hay citas${sede ? ' en esta sede' : ''}. Siguiente día con citas: <strong>${E.fmtDateLong(jumped)}</strong>.</p>
        <div><${Button} size="sm" variant="link" onClick=${() => setQuery({ fecha: today })}>Ver hoy</${Button}></div>
      </div>
    </div>`}

    ${vista === 'dia'
      ? html`<${DayView} date=${date} sedes=${sedes} config=${config} appointments=${appointments} visible=${visible} leadById=${leadById} onOpen=${setOpenId} />`
      : html`<${WeekView} date=${date} sedes=${sedes} config=${config} appointments=${appointments} visible=${visible} leadById=${leadById} now=${now} onOpen=${setOpenId} onDay=${(d) => setQuery({ fecha: d, vista: '' })} />`}

    <${UpcomingVisits} config=${config} appointments=${appointments} now=${now} sede=${sede} />

    <${AppointmentSheet} id=${openId} onClose=${() => setOpenId(null)} />
  </div>`;
}

/** Siguiente día (después de hoy) con citas activas en las sedes visibles; null si hoy ya tiene citas o no hay ninguna. */
function nextBusyDay(appointments, sedes, today) {
  const ids = new Set(sedes.map((s) => s.id));
  const days = appointments.filter((a) => a.status !== 'cancelada' && ids.has(a.sedeId)).map((a) => E.toISODate(a.start));
  if (days.includes(today)) return null;
  return days.filter((d) => d > today).sort()[0] || null;
}

function weekLabel(date) {
  const start = startOfWeek(date);
  const end = E.addDays(start, 6);
  return `Semana del ${E.fmtDateShort(start)} al ${E.fmtDateShort(end)}`;
}

/** Texto del horario de una sede en un día: "10:00–14:00 · 16:00–19:30". */
function windowsText(windows) {
  return windows.map((w) => `${w.start}–${w.end}`).join(' · ');
}

function CapacityLine({ cap }) {
  if (!cap || cap.capacity == null) return null;
  return html`<div class="adm-capacity">
    <div class="cluster cluster--between text-sm">
      <span><strong>${cap.booked} de ${cap.capacity}</strong> lugares ocupados</span>
      <span class="text-muted">${cap.reserve ? `${cap.reserve} reservados para prioridad` : ''}</span>
    </div>
    <${Bar} value=${cap.booked} max=${cap.capacity} tone=${cap.remaining === 0 ? 'accent' : 'brand'} label=${`${cap.booked} de ${cap.capacity} lugares`} />
  </div>`;
}

function DayView({ date, sedes, config, appointments, visible, leadById, onOpen }) {
  const blocks = sedes
    .map((sede) => {
      const windows = E.windowsFor(sede, date);
      const list = visible.filter((a) => a.sedeId === sede.id && E.toISODate(a.start) === date).sort((a, b) => a.start.localeCompare(b.start));
      return { sede, windows, list, blocked: E.isBlocked(config, sede.id, date), cap: E.capacityFor(config, appointments, sede.id, date) };
    })
    .filter((b) => b.windows.length || b.list.length);

  if (!blocks.length) {
    return html`<${EmptyState} icon="calendar" title="Sin atención este día" text="Ninguna sede tiene horario ni día de visita en esta fecha." />`;
  }
  return html`<div class="stack">
    ${blocks.map(
      ({ sede, windows, list, blocked, cap }) => html`<${Card} key=${sede.id} class="stack-sm">
        <div class="row row--top">
          <div class="grow">
            <p class="fw-800">${sede.name}</p>
            <p class="text-sm text-muted">
              ${windows.some((w) => w.kind === 'visit') ? 'Día de visita' : 'Horario'}${windows.length ? ` ${windowsText(windows)}` : ': sin horario'}
            </p>
          </div>
          <${Badge} size="sm" tone=${sede.kind === 'propia' ? 'brand' : 'accent'}>${sede.kind === 'propia' ? 'Propia' : 'Aliada'}</${Badge}>
        </div>
        ${blocked && html`<div class="callout callout--warning"><p>Fecha bloqueada: ${(config.blockedDates || []).find((b) => b.date === date && (!b.sedeId || b.sedeId === sede.id))?.reason || 'sin motivo'}</p></div>`}
        <${CapacityLine} cap=${cap} />
        ${list.length
          ? html`<div class="list">${list.map((a) => html`<${AppointmentRow} key=${a.id} appt=${a} lead=${leadById.get(a.leadId)} config=${config} onOpen=${onOpen} />`)}</div>`
          : html`<p class="text-sm text-muted">Sin citas agendadas.</p>`}
      </${Card}>`,
    )}
  </div>`;
}

function WeekView({ date, sedes, config, appointments, visible, leadById, now, onOpen, onDay }) {
  const start = startOfWeek(date);
  const days = Array.from({ length: 7 }, (_, i) => E.toISODate(E.addDays(start, i)));
  const sedeIds = new Set(sedes.map((s) => s.id));
  return html`<div class="adm-week">
    ${days.map((d) => {
      const list = visible.filter((a) => sedeIds.has(a.sedeId) && E.toISODate(a.start) === d).sort((a, b) => a.start.localeCompare(b.start));
      const visits = sedes
        .filter((s) => E.windowsFor(s, d).some((w) => w.kind === 'visit'))
        .map((s) => ({ sede: s, cap: E.capacityFor(config, appointments, s.id, d) }));
      const open = sedes.some((s) => E.windowsFor(s, d).length && !E.isBlocked(config, s.id, d));
      return html`<section key=${d} class=${cx('adm-week__day', E.isSameDay(d, now) && 'is-today', !open && 'is-closed')}>
        <button type="button" class="adm-week__head" onClick=${() => onDay(d)} aria-label=${`Ver ${E.fmtDateLong(d)}`}>
          <span class="fw-800">${E.capitalize(E.fmtDateShort(d))}</span>
          <span class="text-xs text-muted">${list.length ? E.pluralize(list.length, 'cita') : open ? 'Libre' : 'Sin atención'}</span>
        </button>
        ${visits.map(
          ({ sede, cap }) => html`<p key=${sede.id} class="adm-week__visit">
            <${Badge} size="sm" tone="accent" icon="map-pin">${sede.name}</${Badge}>
            ${cap.capacity != null && html`<span class="text-xs tabular">${cap.booked}/${cap.capacity}</span>`}
          </p>`,
        )}
        ${list.length > 0 &&
        html`<div class="list adm-week__list">
          ${list.map((a) => html`<${AppointmentRow} key=${a.id} appt=${a} lead=${leadById.get(a.leadId)} config=${config} onOpen=${onOpen} showSede=${sedes.length > 1} />`)}
        </div>`}
      </section>`;
    })}
  </div>`;
}

function UpcomingVisits({ config, appointments, now, sede }) {
  const aliadas = config.sedes.filter((s) => s.active && s.kind === 'aliada' && (!sede || s.id === sede));
  if (!aliadas.length) return null;
  return html`<section class="stack-sm" aria-labelledby="agenda-visitas">
    <${BlockTitle}
      id="agenda-visitas"
      icon="map-pin"
      title="Próximos días de visita"
      action=${html`<a class="link-subtle" href=${appHref('config', 'sedes')}>Publicar o editar fechas</a>`}
    />
    <div class="grid grid--auto">
      ${aliadas.map((s) => {
        const visits = E.upcomingVisits(config, s.id, now, appointments, { limit: 3 });
        return html`<${Card} key=${s.id} flat class="stack-sm">
          <div class="row">
            <p class="fw-800 grow">${sedeName(config, s.id)}</p>
            ${s.toConfirm && html`<${Badge} size="sm" tone="warning">Por confirmar</${Badge}>`}
          </div>
          ${visits.length
            ? visits.map(
                (v) => html`<button key=${v.date} type="button" class="adm-visit" onClick=${() => navigate('/app/agenda', { query: { sede: s.id, fecha: v.date } })}>
                  <span class="cluster cluster--between">
                    <span class="fw-700 text-sm">${E.capitalize(E.fmtDateShort(v.date))} · ${v.start}–${v.end}</span>
                    <span class="text-xs tabular">${v.capacity != null ? `${v.booked}/${v.capacity}` : E.pluralize(v.booked, 'cita')}</span>
                  </span>
                  ${v.capacity != null && html`<${Bar} value=${v.booked} max=${v.capacity} tone=${v.remaining === 0 ? 'accent' : 'brand'} label=${`${v.booked} de ${v.capacity}`} />`}
                </button>`,
              )
            : html`<p class="text-sm text-muted">Sin fechas publicadas: los interesados quedan en lista de espera.</p>`}
        </${Card}>`;
      })}
    </div>
  </section>`;
}
