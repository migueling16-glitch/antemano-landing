// App del doctor (#/app): navegación inferior en móvil y lateral en escritorio.
// Secciones: Hoy · Pacientes (bandeja y ficha) · Agenda · Métricas · Configuración.
// Contrato: export default function AdminApp({ section, params, query, route }).
import { html, useEffect, useRef } from '../vendor.js';
import { useStore } from '../store.js';
import * as E from '../engine/index.js';
import { BrandArch, Button, EmptyState, Icon, ThemeToggle, cx } from '../ui/index.js';
import { appHref, ensureStylesheet } from './lib.js';
import TodayView from './TodayView.js';
import LeadsView from './LeadsView.js';
import LeadDetail from './LeadDetail.js';
import AgendaView from './AgendaView.js';
import MetricsView from './MetricsView.js';
import ConfigView from './config/ConfigView.js';

// Vistas previas de mensajes (burbujas y botones de WhatsApp): el mismo teléfono del simulador, antes que admin.css.
ensureStylesheet('wa-phone-css', new URL('../ui/whatsapp.css', import.meta.url).href);
ensureStylesheet('admin-css', new URL('./admin.css', import.meta.url).href);

const SECTION_ALIASES = { hoy: '', pacientes: 'leads', configuracion: 'config' };

const NAV = [
  { id: '', label: 'Hoy', icon: 'home' },
  { id: 'leads', label: 'Pacientes', icon: 'users' },
  { id: 'agenda', label: 'Agenda', icon: 'calendar' },
  { id: 'metricas', label: 'Métricas', icon: 'chart' },
  { id: 'config', label: 'Configurar', icon: 'settings' },
];

/** «Dr. Jesús Ibarra» → «Dr. Ibarra» (cabecera del celular: el nombre completo se cortaba). */
function shortDoctorName(displayName = '') {
  const words = String(displayName).trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return words.join(' ');
  const title = /^(dr|dra)\.?$/i.test(words[0]) ? words[0] : '';
  return [title, words[words.length - 1]].filter(Boolean).join(' ');
}

/** Menú «Más» del celular: ver landing, probar bot y portada de la demo (en lugar de 3 iconos sueltos). */
function MoreMenu() {
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => {
      const el = ref.current;
      if (el?.open && !el.contains(e.target)) el.open = false;
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  const closeMenu = () => {
    if (ref.current) ref.current.open = false;
  };
  return html`<details class="adm-more only-mobile" ref=${ref}>
    <summary class="btn btn--ghost btn--icon" aria-label="Más opciones" title="Más opciones"><${Icon} name="more-vertical" size=${18} /></summary>
    <nav class="adm-more__menu" aria-label="Más opciones">
      <a href="#/" target="_blank" rel="noopener" onClick=${closeMenu}><${Icon} name="monitor" size=${18} /><span>Ver landing</span></a>
      <a href="#/bot" target="_blank" rel="noopener" onClick=${closeMenu}><${Icon} name="whatsapp" size=${18} /><span>Probar bot</span></a>
      <a href="#/demo" onClick=${closeMenu}><${Icon} name="grid" size=${18} /><span>Portada de la demo</span></a>
    </nav>
  </details>`;
}

/** Contadores de la navegación: Hoy = urgencias + citas por aprobar; Pacientes = nuevos sin respuesta. */
function useNavCounts() {
  const leads = useStore((s) => s.leads);
  const appointments = useStore((s) => s.appointments);
  const o = E.todayOverview({ leads, appointments }, new Date());
  return { '': o.urgent.length + o.pendingApproval.length, leads: o.newUnanswered.length };
}

export default function AdminApp({ section = '', params = [], query = {} }) {
  const current = SECTION_ALIASES[section] ?? section;
  const counts = useNavCounts();
  const doctor = useStore((s) => s.config.doctor);

  return html`<div class="app-shell adm-shell" data-density="compact">
    <aside class="side-nav" aria-label="App del doctor">
      <a class="brand-mark adm-side-brand" href=${appHref()}>
        <${BrandArch} size=${32} />
        <span class="brand-mark__text"><strong>${doctor.displayName}</strong><small>App del consultorio</small></span>
      </a>
      <nav class="adm-side-links" aria-label="Secciones">
        ${NAV.map(
          (item) => html`<a
            key=${item.id || 'hoy'}
            class=${cx('side-nav__item', current === item.id && 'is-active')}
            href=${appHref(item.id)}
            aria-current=${current === item.id ? 'page' : undefined}
          >
            <${Icon} name=${item.icon} size=${20} />
            <span class="grow">${item.id === 'config' ? 'Configuración' : item.label}</span>
            ${counts[item.id] > 0 && html`<span class="adm-nav-count" aria-label=${`${counts[item.id]} pendientes`}>${counts[item.id]}</span>`}
          </a>`,
        )}
      </nav>
      <div class="adm-side-foot">
        <p class="adm-side-label">Ver como paciente</p>
        <a class="side-nav__item" href="#/" target="_blank" rel="noopener"><${Icon} name="monitor" size=${18} /><span>Ver landing</span></a>
        <a class="side-nav__item" href="#/bot" target="_blank" rel="noopener"><${Icon} name="whatsapp" size=${18} /><span>Probar bot</span></a>
        <a class="side-nav__item" href="#/demo"><${Icon} name="grid" size=${18} /><span>Portada de la demo</span></a>
        <div class="cluster cluster--sm adm-side-theme">
          <${ThemeToggle} />
          <span class="text-xs text-subtle">Tema claro / oscuro</span>
        </div>
      </div>
    </aside>

    <div class="adm-column">
      <header class="topbar adm-topbar">
        <div class="container topbar__inner">
          <a class="brand-mark hide-desktop adm-top-brand" href=${appHref()}>
            <${BrandArch} size=${32} />
            <span class="brand-mark__text">
              <strong><span class="only-mobile">${shortDoctorName(doctor.displayName)}</span><span class="hide-mobile">${doctor.displayName}</span></strong>
              <small>App del consultorio</small>
            </span>
          </a>
          <div class="cluster cluster--sm adm-topbar__actions">
            <${Button} variant="ghost" size="sm" icon="monitor" href="#/" external=${true} title="Ver landing (otra pestaña)" class="hide-mobile">Landing</${Button}>
            <${Button} variant="ghost" size="sm" icon="whatsapp" href="#/bot" external=${true} title="Probar bot (otra pestaña)" class="hide-mobile">Bot</${Button}>
            <a class="btn btn--ghost btn--sm btn--icon hide-desktop hide-mobile" href="#/demo" aria-label="Portada de la demo" title="Portada de la demo"><${Icon} name="grid" size=${16} /></a>
            <${MoreMenu} />
            <${ThemeToggle} class="hide-desktop" />
          </div>
        </div>
      </header>

      <main class="app-main" id="contenido">
        <div class="container adm-container">
          <${SectionView} section=${current} params=${params} query=${query} />
        </div>
      </main>
    </div>

    <nav class="bottom-nav" aria-label="Secciones">
      ${NAV.map(
        (item) => html`<a
          key=${item.id || 'hoy'}
          class=${cx('bottom-nav__item', current === item.id && 'is-active')}
          href=${appHref(item.id)}
          aria-current=${current === item.id ? 'page' : undefined}
        >
          <${Icon} name=${item.icon} size=${22} />
          <span>${item.label}</span>
          ${counts[item.id] > 0 && html`<span class="bottom-nav__badge" aria-label=${`${counts[item.id]} pendientes`}>${counts[item.id] > 99 ? '99+' : counts[item.id]}</span>`}
        </a>`,
      )}
    </nav>
  </div>`;
}

function SectionView({ section, params, query }) {
  switch (section) {
    case '':
      return html`<${TodayView} />`;
    case 'leads':
      return params[0] ? html`<${LeadDetail} key=${params[0]} leadId=${params[0]} />` : html`<${LeadsView} query=${query} />`;
    case 'agenda':
      return html`<${AgendaView} query=${query} />`;
    case 'metricas':
      return html`<${MetricsView} />`;
    case 'config':
      return html`<${ConfigView} params=${params} />`;
    default:
      return html`<${EmptyState}
        icon="info"
        title="Esa sección no existe"
        text="Use la navegación para ir a Hoy, Pacientes, Agenda, Métricas o Configuración."
        action=${html`<${Button} href=${appHref()} variant="secondary">Ir a Hoy</${Button}>`}
      />`;
  }
}
