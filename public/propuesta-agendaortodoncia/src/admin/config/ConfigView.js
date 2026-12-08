// Configuración: inicio (checklist antes de publicar + editores) y enrutado a cada editor.
// Rutas: #/app/config, #/app/config/<editor>, #/app/config/<editor>/<id> (sedes, preguntas, reglas, mensajes).
import { html } from '../../vendor.js';
import { useStore, undoConfig, canUndoConfig } from '../../store.js';
import * as E from '../../engine/index.js';
import { EmptyState, Button, Icon, cx, toast } from '../../ui/index.js';
import { appHref } from '../lib.js';
import { PageHeader, PreviewLinks, FoldCard } from '../parts.js';
import { WhyNote } from './fields.js';
import { DoctorEditor } from './DoctorEditor.js';
import { LandingEditor } from './LandingEditor.js';
import { ServicesEditor, TypesEditor } from './CatalogEditors.js';
import { SedesEditor } from './SedesEditor.js';
import { QuestionsEditor } from './QuestionsEditor.js';
import { ScoringEditor } from './ScoringEditor.js';
import { RulesEditor } from './RulesEditor.js';
import { MessagesEditor } from './MessagesEditor.js';
import { SettingsEditor } from './SettingsEditor.js';

export const EDITORS = [
  { id: 'doctor', label: 'Doctor y legal', icon: 'user', text: 'Credenciales, contacto, aviso de privacidad y palabras prohibidas', Comp: DoctorEditor, count: () => '' },
  { id: 'landing', label: 'Landing', icon: 'monitor', text: 'Textos, propuestas, FAQs, señales y orden de secciones', Comp: LandingEditor, count: (c) => `${(c.landing.sectionsOrder || []).filter((id) => c.landing.sectionsEnabled?.[id] !== false).length} secciones` },
  { id: 'servicios', label: 'Servicios y precios', icon: 'dollar', text: 'Rangos de inversión y mensualidades (ejemplos editables)', Comp: ServicesEditor, count: (c) => E.pluralize(c.services.length, 'servicio') },
  { id: 'tipos', label: 'Tipos de cita', icon: 'calendar', text: 'Duración, precio, qué incluye y aprobación del doctor', Comp: TypesEditor, count: (c) => E.pluralize(c.appointmentTypes.length, 'tipo') },
  { id: 'sedes', label: 'Sedes y horarios', icon: 'map-pin', text: 'Horario semanal, días de visita con cupo y fechas bloqueadas', Comp: SedesEditor, count: (c) => E.pluralize(c.sedes.length, 'sede') },
  { id: 'preguntas', label: 'Preguntas', icon: 'list', text: 'Las mismas en landing y bot: orden, condiciones, opciones y puntos', Comp: QuestionsEditor, count: (c) => E.pluralize(c.questions.length, 'pregunta') },
  { id: 'scoring', label: 'Puntaje de prioridad', icon: 'target', text: 'Puntos por criterio, intención y desde cuántos puntos es prioridad alta', Comp: ScoringEditor, count: (c) => `Alta desde ${c.scoring.thresholds?.priority} pts` },
  { id: 'reglas', label: 'Reglas de ruta', icon: 'route', text: 'Orden, condición y acción; modificadores y «Probar reglas»', Comp: RulesEditor, count: (c) => E.pluralize(c.routing.rules.length, 'regla') },
  { id: 'mensajes', label: 'Mensajes', icon: 'message', text: 'Plantillas, menú y textos del bot, horario de atención por WhatsApp', Comp: MessagesEditor, count: (c) => E.pluralize(c.messaging.templates.length, 'plantilla') },
  { id: 'ajustes', label: 'Ajustes', icon: 'settings', text: 'Anticipos, lista de espera, reseñas, exportar e importar', Comp: SettingsEditor, count: (c) => (c.settings.depositsEnabled ? 'Anticipos activos' : 'Anticipos apagados') },
];
const EDITOR_BY_ID = Object.fromEntries(EDITORS.map((e) => [e.id, e]));

/** Lo que el doctor cambia seguido; el resto va en "Avanzado" (cambia cómo se califica y se enruta). */
const FREQUENT = ['servicios', 'sedes', 'mensajes', 'doctor'];
const FREQUENT_LABELS = { servicios: 'Precios', sedes: 'Fechas y horarios', mensajes: 'Mensajes', doctor: 'Doctor y legal' };

/** A qué editor lleva cada punto del checklist (campo `fix` del motor). */
const FIX_TO_EDITOR = { doctor: 'doctor', settings: 'ajustes', landing: 'landing', messages: 'mensajes', sedes: 'sedes' };
const checkTarget = (check) => FIX_TO_EDITOR[check.fix] || null;

/** De dónde sale cada requisito; se muestra plegado en «¿Por qué?» para no llenar el resumen de siglas. */
const CHECK_WHY = {
  cedula_prof: 'RLGSMP Art. 19: la publicidad de salud lleva la cédula profesional.',
  titulo: 'RLGSMP Art. 19: también la institución que expidió el título.',
  cedula: 'RLGSMP Art. 19: «especialista» solo con cédula de especialidad.',
  precios: 'Ley Federal de Protección al Consumidor: los precios publicados deben ser reales.',
  aviso: 'LFPDPPP: aviso de privacidad para datos personales y de salud.',
  publicidad: 'RLGSMP: aviso de publicidad ante COFEPRIS para anunciar servicios de salud.',
  fotos: 'LFPDPPP: las fotos de pacientes son datos sensibles; se publican con permiso firmado.',
  palabras: 'RLGSMP Arts. 9 y 11: sin promesas de resultado ni comparaciones.',
  plantillas: 'Reglas de WhatsApp Business y LFPDPPP: plantillas aprobadas y sin datos clínicos.',
  aliadas: 'LFPDPPP: compartir datos con otra clínica requiere un acuerdo.',
};

/** Título del elemento abierto dentro de un editor (sede, pregunta, regla o plantilla). */
function itemTitle(editorId, itemId, config) {
  if (!itemId) return '';
  if (editorId === 'sedes') return config.sedes.find((s) => s.id === itemId)?.name || 'Sede';
  if (editorId === 'preguntas') {
    const q = config.questions.find((x) => x.id === itemId);
    return q ? q.short || q.text || q.key : 'Pregunta';
  }
  if (editorId === 'reglas') {
    if (itemId === 'probar') return 'Probar reglas';
    const r = config.routing.rules.find((x) => x.id === itemId);
    return r ? `${r.id} · ${r.name}` : 'Regla';
  }
  if (editorId === 'mensajes') return config.messaging.templates.find((t) => t.id === itemId)?.name || 'Plantilla';
  return itemId;
}

export default function ConfigView({ params = [] }) {
  const config = useStore((s) => s.config);
  const [editorId, ...rest] = params;
  if (!editorId) return html`<${ConfigHome} config=${config} />`;
  const editor = EDITOR_BY_ID[editorId];
  if (!editor) {
    return html`<${EmptyState}
      icon="settings"
      title="Esa sección de configuración no existe"
      action=${html`<${Button} variant="secondary" href=${appHref('config')}>Ver configuración</${Button}>`}
    />`;
  }
  const sub = itemTitle(editorId, rest[0], config);
  const Comp = editor.Comp;
  return html`<div class="stack-lg">
    <${PageHeader}
      title=${sub || editor.label}
      eyebrow=${sub ? editor.label : 'Configuración'}
      subtitle=${sub ? '' : editor.text}
      back=${sub ? appHref('config', editorId) : appHref('config')}
      backLabel=${sub ? editor.label : 'Configuración'}
      actions=${html`<${PreviewLinks} compact />`}
    />
    <${EditorNav} current=${editorId} />
    <div class="adm-autosave cluster cluster--sm text-xs text-muted">
      <${Icon} name="check-circle" size=${14} /><span>Se guarda solo y se ve al instante en la landing y el bot.</span>
      <${UndoButton} />
    </div>
    <${Comp} params=${rest} />
  </div>`;
}

function EditorNav({ current }) {
  return html`<nav class="chip-scroll adm-config-nav" aria-label="Secciones de configuración">
    ${EDITORS.map(
      (e) => html`<a key=${e.id} class=${cx('chip', e.id === current && 'chip--selected')} href=${appHref('config', e.id)} aria-current=${e.id === current ? 'page' : undefined}>
        <${Icon} name=${e.icon} size=${16} /><span>${e.label}</span>
      </a>`,
    )}
  </nav>`;
}

/** "Deshacer último cambio": regresa la configuración a como estaba (cambios hechos en esta pestaña). */
function UndoButton() {
  useStore((s) => s.config);
  if (!canUndoConfig()) return null;
  const undo = () => {
    if (undoConfig()) toast('Se deshizo el último cambio', { tone: 'success' });
  };
  return html`<${Button} variant="ghost" size="sm" icon="refresh" onClick=${undo}>Deshacer último cambio</${Button}>`;
}

function EditorCard({ editor, config, label }) {
  const count = editor.count(config);
  return html`<a class="card card--interactive adm-editor-card" href=${appHref('config', editor.id)}>
    <span class="card__icon"><${Icon} name=${editor.icon} size=${20} /></span>
    <span class="adm-editor-card__body">
      <span class="fw-800">${label || editor.label}</span>
      <span class="text-sm text-muted">${editor.text}</span>
      ${count && html`<span class="text-xs text-subtle">${count}</span>`}
    </span>
    <${Icon} name="chevron-right" size=${18} />
  </a>`;
}

/**
 * Requisitos antes de publicar en un solo bloque plegado y sin alarma: «Faltan N datos para publicar», la lista
 * (pendientes primero, con su atajo) y las referencias legales en «¿Por qué?».
 */
function PublishSummary({ config }) {
  const checks = E.publishChecklist(config);
  const missing = checks.filter((c) => !c.ok);
  const done = checks.length - missing.length;
  const ordered = [...missing, ...checks.filter((c) => c.ok)];
  const title = missing.length
    ? missing.length === 1
      ? 'Falta 1 dato para publicar'
      : `Faltan ${missing.length} datos para publicar`
    : 'Listo para publicar';
  const summary = missing.length
    ? `${done} de ${checks.length} listos. Mientras falten, la landing dice «Borrador · no publicado»: sirve para la demo, pero todavía no la anuncie.`
    : `Los ${checks.length} requisitos mínimos están completos.`;
  return html`<${FoldCard}
    id="antes-de-publicar"
    class=${cx('adm-checklist-card', missing.length && 'adm-fold--warning')}
    icon=${missing.length ? 'alert' : 'shield-check'}
    title=${title}
    summary=${summary}
    open=${false}
  >
    <ul class="checklist">
      ${ordered.map(
        (c) => html`<li key=${c.id} class=${cx('checklist__item', c.ok && 'is-ok')}>
          <span class="checklist__mark" aria-hidden="true"><${Icon} name=${c.ok ? 'check' : 'minus'} size=${14} strokeWidth=${3} /></span>
          <div class="grow">
            <p class="fw-700">${c.label}<span class="sr-only">${c.ok ? ': cumplido' : ': pendiente'}</span></p>
            ${!c.ok && checkTarget(c) && html`<a class="text-sm" href=${appHref('config', checkTarget(c))}>Ir a ${EDITOR_BY_ID[checkTarget(c)].label}</a>`}
          </div>
        </li>`,
      )}
    </ul>
    <p class="text-xs text-muted">Es una lista mínima de apoyo, no asesoría jurídica.</p>
    <${WhyNote}>
      <ul class="adm-verdict__list">
        ${ordered.filter((c) => CHECK_WHY[c.id]).map((c) => html`<li key=${c.id}>${CHECK_WHY[c.id]}</li>`)}
      </ul>
    </${WhyNote}>
  </${FoldCard}>`;
}

function ConfigHome({ config }) {
  const advanced = EDITORS.filter((e) => !FREQUENT.includes(e.id));
  return html`<div class="stack-lg">
    <${PageHeader}
      title="Configuración"
      subtitle="Todo se guarda al instante. Abra la landing o el bot en otra pestaña y verá los cambios. En la vista previa de la landing, cada espacio de foto muestra su clave para saber qué falta."
      actions=${html`<div class="cluster cluster--sm"><${UndoButton} /><${PreviewLinks} /></div>`}
    />

    <${PublishSummary} config=${config} />

    <section class="stack" aria-labelledby="cfg-frequent">
      <h2 class="h3" id="cfg-frequent">Lo que cambia seguido</h2>
      <div class="adm-editor-grid">
        ${FREQUENT.map((id) => html`<${EditorCard} key=${id} editor=${EDITOR_BY_ID[id]} config=${config} label=${FREQUENT_LABELS[id]} />`)}
      </div>
    </section>

    <details class="adm-advanced">
      <summary class="fw-800">Avanzado: preguntas, puntaje, reglas, landing y ajustes</summary>
      <div class="callout callout--warning mt-2">
        <${Icon} name="alert" size=${18} />
        <p>Estos cambios modifican cómo se califica y se canaliza a cada paciente. Pruebe con «Probar reglas» antes de dejarlos.</p>
      </div>
      <div class="adm-editor-grid mt-2">
        ${advanced.map((e) => html`<${EditorCard} key=${e.id} editor=${e} config=${config} />`)}
      </div>
    </details>
  </div>`;
}
