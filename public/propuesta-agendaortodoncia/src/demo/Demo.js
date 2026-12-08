// Portada de presentación (#/demo): el sistema en 30 segundos, accesos a las 3 piezas y reinicio de datos.
import { html, useState, useMemo } from '../vendor.js';
import { useStore, resetDemo, exportJSON } from '../store.js';
import { nextVisit, todayOverview, funnel, isPending, specialtyVerified } from '../engine/index.js';
import {
  Button, Card, Icon, Stat, ThemeToggle, ConfirmDialog, BrandArch, Ficha, FichaRow, ensureStylesheet, toast, fmtDateLong, fmtDateTime, pluralize,
} from '../ui/index.js';

// Portada con la identidad "Luz de ventana": demo.css carga después de styles.css y sobrescribe lo que aquí cambia.
ensureStylesheet('demo-module-css', new URL('./demo.css', import.meta.url).href);

const STEPS = [
  { icon: 'users', title: 'Llega el paciente', text: 'Desde la landing, WhatsApp o el QR de una clínica aliada.' },
  { icon: 'list', title: 'Responde 5 a 8 preguntas', text: 'Con botones, de lo fácil a lo sensible. Orienta, no diagnostica.' },
  { icon: 'route', title: 'El motor perfila', text: 'Prioridad alta, media o baja (puntaje de 0 a 100) y una ruta por reglas. Nunca rechaza: canaliza.' },
  { icon: 'calendar', title: 'Agenda en horario real', text: 'Tres horarios de la sede con cupo, confirmación y recordatorios.' },
  { icon: 'smartphone', title: 'El doctor lo ve todo', text: 'Pacientes por prioridad, agenda multi-sede y configuración desde el celular.' },
];

const PIECES = [
  {
    id: 'landing', icon: 'monitor', tone: 'brand', title: 'Landing del paciente',
    text: 'Lo que ve una mamá en su celular: quién es el doctor, precios de referencia, próxima fecha real por sede y cita en unos dos minutos.',
    href: '#/', cta: 'Abrir landing', primary: true,
    links: [{ href: '#/agendar', label: 'Flujo de agendado' }, { href: '#/sede/suchil', label: 'Página CDent Súchil' }, { href: '#/aviso', label: 'Aviso de privacidad' }],
  },
  {
    id: 'app', icon: 'inbox', tone: 'accent', title: 'App del doctor',
    text: 'Pacientes ordenados por prioridad, agenda por sede, el recorrido de la solicitud al tratamiento y la configuración de todo: textos, preguntas, reglas y fechas.',
    href: '#/app', cta: 'Abrir app del doctor',
    links: [{ href: '#/app/config', label: 'Configuración' }, { href: '#/app/metricas', label: 'Métricas' }],
  },
  {
    id: 'bot', icon: 'whatsapp', tone: 'wa', title: 'Bot de WhatsApp',
    text: 'El mismo motor en un chat con botones (no es inteligencia artificial). A un lado, la prioridad, la ruta y su traza en vivo.',
    href: '#/bot', cta: 'Probar el bot',
    links: [{ href: '#/bot?escenario=recordatorios', label: 'Ver recordatorios' }],
  },
];

function LiveNow() {
  const state = useStore((s) => s);
  const now = useMemo(() => new Date(), [state.meta.updatedAt]);
  const data = useMemo(() => {
    const overview = todayOverview(state, now);
    const stages = funnel(state.leads, state.appointments);
    const suchil = state.config.sedes.find((s) => s.id === 'suchil' && s.active);
    return {
      leads: state.leads.length,
      priority: state.leads.filter((l) => l.score?.tier === 'prioridad' && ['nuevo', 'agendado', 'por_aprobar', 'confirmado'].includes(l.status)).length,
      upcoming: overview.upcoming.length,
      pendingApproval: overview.pendingApproval.length,
      booked: stages.find((s) => s.id === 'agendados')?.count || 0,
      suchil,
      suchilNext: suchil ? nextVisit(state.config, suchil.id, now, state.appointments) : null,
    };
  }, [state, now]);

  return html`<section class="demo-section" aria-labelledby="demo-live">
    <div class="demo-section__head">
      <h2 class="h3" id="demo-live">En vivo, con los datos de demostración</h2>
      <p class="text-muted text-sm">Calculado por el mismo motor que usan la landing, el bot y la app.</p>
    </div>
    <div class="grid grid--stats">
      <${Stat} icon="users" value=${data.leads} label="Pacientes en la bandeja" note=${`${data.booked} agendaron`} />
      <${Stat} icon="star" tone="accent" value=${data.priority} label="Prioridad alta activos" note="Puntaje de 70 o más" />
      <${Stat} icon="calendar" value=${data.upcoming} label="Citas próximas" note=${data.pendingApproval ? `${data.pendingApproval} por aprobar` : 'Todas revisadas'} />
      <${Stat}
        icon="map-pin"
        tone="brand"
        value=${data.suchilNext ? (data.suchilNext.remainingStandard ?? '—') : '—'}
        label=${data.suchilNext ? `Lugares en Súchil, ${fmtDateLong(data.suchilNext.date)}` : 'Súchil sin fecha publicada'}
        note="Cupo real, calculado del calendario de la demo"
      />
    </div>
  </section>`;
}

function PieceCard({ piece }) {
  return html`<${Card} class=${`demo-piece demo-piece--${piece.tone}`}>
    <div class="demo-piece__icon"><${Icon} name=${piece.icon} size=${26} /></div>
    <h3 class="h3">${piece.title}</h3>
    <p class="text-muted">${piece.text}</p>
    <div class="demo-piece__actions">
      <${Button} href=${piece.href} variant=${piece.primary ? 'primary' : 'secondary'} iconRight="arrow-right" block>${piece.cta}</${Button}>
      <div class="cluster cluster--sm">
        ${piece.links.map((l) => html`<a key=${l.href} class="link-subtle" href=${l.href}>${l.label}</a>`)}
      </div>
    </div>
  </${Card}>`;
}

function ResetCard() {
  const meta = useStore((s) => s.meta);
  const [open, setOpen] = useState(false);
  const onReset = () => {
    resetDemo();
    toast('Datos de demostración reiniciados con fechas de hoy', { tone: 'success' });
  };
  const onExport = () => {
    const blob = new Blob([exportJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agendado-dr-ibarra-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return html`<${Card} flat class="demo-reset">
    <div class="demo-reset__text">
      <h2 class="h4">Datos de demostración</h2>
      <p class="text-sm text-muted">
        Se guardan solo en este navegador. Abra la app del doctor y la landing en pestañas distintas: los cambios se sincronizan solos.
      </p>
      <p class="text-xs text-subtle">
        Generados: ${fmtDateTime(meta.seededAt)}${meta.dirty ? ' · con cambios hechos en la demo' : ''}
      </p>
    </div>
    <div class="cluster">
      <${Button} variant="secondary" icon="download" size="sm" onClick=${onExport}>Exportar JSON</${Button}>
      <${Button} variant="danger" icon="refresh" size="sm" onClick=${() => setOpen(true)}>Reiniciar datos de demo</${Button}>
    </div>
    <${ConfirmDialog}
      open=${open}
      onClose=${() => setOpen(false)}
      onConfirm=${onReset}
      title="¿Reiniciar los datos de demostración?"
      confirmLabel="Sí, reiniciar"
      danger
    >
      <p>Se borran los pacientes, citas y cambios de configuración hechos en esta demo y se generan datos nuevos con fechas a partir de hoy.</p>
    </${ConfirmDialog}>
  </${Card}>`;
}

export default function Demo() {
  const doctor = useStore((s) => s.config.doctor);
  const config = useStore((s) => s.config);
  const cedulaPending = isPending(doctor.cedulaProfesional) || isPending(doctor.cedulaEspecialidad);
  const verified = specialtyVerified(config);
  const examples = config.settings?.pricesAreExamples !== false;
  return html`<div class="demo">
    <header class="demo-top">
      <div class="container demo-top__inner">
        <span class="brand-mark">
          <${BrandArch} size=${32} />
          <span class="brand-mark__text"><strong>${doctor.displayName}</strong><small>Prototipo de agendado perfilado</small></span>
        </span>
        <${ThemeToggle} />
      </div>
    </header>

    <main class="container demo-main">
      <section class="demo-hero">
        <p class="eyebrow">${doctor.specialtyLine} · Durango</p>
        <h1 class="display">Un solo motor para atraer, perfilar y agendar.</h1>
        <p class="lead">
          La landing, el bot de WhatsApp y la app del doctor leen la misma configuración.
          Lo que el doctor cambia en su celular se ve al instante en las otras dos piezas.
        </p>
        <p class="doc-sign demo-sign">
          <${BrandArch} size=${40} />
          <span class="doc-sign__text">
            <strong>${doctor.fullName || doctor.displayName}</strong>
            <span class="credential">Cédula profesional: ${isPending(doctor.cedulaProfesional) ? 'Pendiente de capturar' : doctor.cedulaProfesional}</span>
          </span>
        </p>
        <${Ficha} title="Qué es de ejemplo en esta demostración" class="demo-ficha">
          <${FichaRow} label="Pacientes y citas">Simulados</${FichaRow}>
          <${FichaRow} label="Precios" chip=${examples ? 'ejemplo' : null}>${examples ? 'Editables, sin confirmar' : 'Confirmados por el doctor'}</${FichaRow}>
          <${FichaRow} label="Cédulas" chip=${cedulaPending ? 'por-confirmar' : null}>${cedulaPending ? 'Pendiente de capturar' : 'Capturadas'}</${FichaRow}>
          <${FichaRow} label="Especialidad" chip=${verified ? null : 'por-confirmar'}>${verified ? 'Verificada' : 'Sin verificar: no se anuncia'}</${FichaRow}>
          <${FichaRow} label="Fechas de las sedes">De la agenda de la demo</${FichaRow}>
        </${Ficha}>
        <p class="demo-hero__note"><${Icon} name="shield-check" size=${16} /> Orienta, no diagnostica.</p>
      </section>

      <section class="demo-section" aria-labelledby="demo-30s">
        <div class="demo-section__head">
          <h2 class="h3" id="demo-30s">El sistema en 30 segundos</h2>
        </div>
        <ol class="demo-steps">
          ${STEPS.map(
            (step, i) => html`<li key=${step.title} class="demo-step" style=${`--i:${i}`}>
              <span class="demo-step__num" aria-hidden="true">${i + 1}</span>
              <span class="demo-step__icon"><${Icon} name=${step.icon} size=${20} /></span>
              <div>
                <p class="demo-step__title">${step.title}</p>
                <p class="demo-step__text">${step.text}</p>
              </div>
            </li>`,
          )}
        </ol>
      </section>

      <section class="demo-section" aria-labelledby="demo-pieces">
        <div class="demo-section__head">
          <h2 class="h3" id="demo-pieces">Las tres piezas</h2>
          <p class="text-muted text-sm">${pluralize(3, 'pieza')} conectadas al mismo motor y a los mismos datos.</p>
        </div>
        <div class="grid grid--pieces">${PIECES.map((p) => html`<${PieceCard} key=${p.id} piece=${p} />`)}</div>
      </section>

      <${LiveNow} />
      <${ResetCard} />
    </main>

    <footer class="demo-footer">
      <div class="container">
        <p class="text-xs text-muted">
          Prototipo para validar con el doctor. Sin backend: los datos viven en este navegador. Los precios son ejemplos editables y las cédulas
          se capturan en la configuración. La información legal es de apoyo, no asesoría jurídica.
        </p>
      </div>
    </footer>
  </div>`;
}
