// Mensajes: plantillas de WhatsApp (variables + vista previa con un lead real), bot (bienvenida, menú con la acción
// de cada opción y textos editables) y horario de atención por WhatsApp junto al horario de consulta de cada sede.
// Sin datos clínicos en plantillas (política de WhatsApp y LFPDPPP).
import { html, useMemo, useRef, useState } from '../../vendor.js';
import { useStore, getState, updateConfig } from '../../store.js';
import { navigate } from '../../router.js';
import { buildConfig } from '../../seed.js';
import * as E from '../../engine/index.js';
import { Badge, Button, Chip, ConfirmDialog, EmptyState, Icon, Select, SelectField, Toggle, WaBubble, toast } from '../../ui/index.js';
import { appHref, getIn, leadName, saveAt, settleDrafts, uniqueId, useDraft } from '../lib.js';
import { Group, CText, CToggle, CSelect, StringList, ObjectList, WeeklyHours, complianceError } from './fields.js';

const CATEGORY_OPTIONS = [
  { value: 'utility', label: 'Utilidad (citas y recordatorios)' },
  { value: 'marketing', label: 'Marketing (seguimiento; por confirmar con el BSP)' },
];
// Encuadre del recordatorio (prueba A/B): neutro por defecto; costo o norma social solo como variante medida.
const FRAMING_OPTIONS = [
  { value: 'neutro', label: 'Neutro (por defecto)' },
  { value: 'costo', label: 'Costo (variante A/B)' },
  { value: 'norma_social', label: 'Norma social (variante A/B)' },
];
// Opciones del menú que el bot necesita para funcionar: no se pueden borrar.
const CORE_MENU_IDS = new Set(['agendar', 'humano']);
// Opciones cuya acción no se cambia (agendar, pasar con una persona y derechos ARCO).
const LOCKED_ACTION_IDS = new Set(['agendar', 'humano', 'datos']);
const KNOWN_VARS = new Set(E.TEMPLATE_VARIABLES.map((v) => v.key));
const MAX_BUTTON_CHARS = 20;
const MAX_MENU_CHARS = 24;
const MAX_ROW_DESCRIPTION = 72; // descripción de fila en una lista de WhatsApp

const unknownVars = (text) => [...String(text || '').matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !KNOWN_VARS.has(k));

export function MessagesEditor({ params = [] }) {
  const id = params[0];
  return id ? html`<${TemplateDetail} key=${id} templateId=${id} />` : html`<${MessagesHome} />`;
}

// ---------------------------------------------------------------------------
// Inicio: plantillas + bot + textos del bot + horario

function MessagesHome() {
  const config = useStore((s) => s.config);
  const templates = config.messaging?.templates || [];
  const open = E.isOpenNow(config, new Date());
  const add = () => {
    const ids = getState().config.messaging.templates.map((t) => t.id);
    const id = uniqueId('tpl_nueva', ids);
    updateConfig((c) => {
      c.messaging.templates.push({ id, name: 'Plantilla nueva', category: 'utility', trigger: '', enabled: false, body: 'Hola {{tutor}}, ', buttons: [] });
    });
    navigate(`/app/config/mensajes/${id}`);
  };
  // .callout es flex en renglón (ícono + cuerpo): el cuerpo va en un solo bloque para no partirse en columnas a 375 px.
  return html`<div class="stack-lg">
    <div class=${`callout callout--${config.messaging?.templatesApproved ? 'success' : 'warning'}`}>
      <${Icon} name=${config.messaging?.templatesApproved ? 'check-circle' : 'alert'} size=${18} />
      <div class="stack-sm grow">
        <p class="text-sm">
          Las plantillas de WhatsApp Business se aprueban en Meta antes de usarlas fuera de la ventana de 24 h. Solo fecha, hora, sede
          y nombre: nunca datos clínicos.
        </p>
        <p class="text-sm">
          Categorías y costos por confirmar con el BSP (proveedor de WhatsApp): las de marketing solo se envían a quien aceptó
          recibirlas y respetan «BAJA». Si un anuncio Click-to-WhatsApp abrió la conversación, la ventana gratuita es de 7 días (antes 72 h). Con coexistencia, Meta no permite enviar marketing por la API. Un número nuevo empieza con un límite de 250 contactos al día en
          mensajes que inicia el consultorio (sube a 2,000 con buena calidad). WhatsApp Flows pide negocio verificado: la versión 1 usa botones y listas.
        </p>
        <${CToggle} path="messaging.templatesApproved" label="Plantillas aprobadas y revisadas" />
      </div>
    </div>

    <${Group} icon="message" title=${`Plantillas (${templates.length})`} subtitle="Recordatorios 72 h / 24 h / 3 h, después de la cita y seguimiento de abandono">
      <ul class="list">
        ${templates.map(
          (t, i) => html`<li key=${t.id} class=${`list-item adm-lead-row${t.enabled === false ? ' is-muted' : ''}`}>
            <a class="adm-lead-row__main" href=${appHref('config', 'mensajes', t.id)}>
              <span class="list-item__body">
                <span class="list-item__title">${t.name}</span>
                <span class="list-item__meta truncate">${t.body}</span>
                <span class="adm-row-badges">
                  <${Badge} size="sm" tone="neutral">${E.TRIGGERS[t.trigger]?.label || 'Manual'}</${Badge}>
                  <${Badge} size="sm" tone=${t.category === 'marketing' ? 'accent' : 'info'}>${t.category === 'marketing' ? 'Marketing · por confirmar con el BSP' : 'Utilidad'}</${Badge}>
                  ${unknownVars(t.body).length > 0 && html`<${Badge} size="sm" tone="danger">Variable desconocida</${Badge}>`}
                </span>
              </span>
            </a>
            <div class="adm-lead-row__side">
              <${Toggle} checked=${t.enabled !== false} onChange=${(on) => saveAt(['messaging', 'templates', i, 'enabled'], on)} label="Activa" />
            </div>
          </li>`,
        )}
      </ul>
      <div><${Button} variant="secondary" size="sm" icon="plus" onClick=${add}>Agregar plantilla</${Button}></div>
    </${Group}>

    <${Group} icon="bot" title="Bot de WhatsApp" subtitle="Bienvenida, menú y textos de paso a una persona">
      <${CText} path="messaging.botWelcome" label="Bienvenida" multiline rows=${5} compliance hint="Variables: {{doctor}}, {{respuesta}}… El aviso de privacidad simplificado se envía aparte, antes de pedir datos." />
      <${ObjectList}
        label="Menú principal"
        hint=${`Máximo 5 opciones de ${MAX_MENU_CHARS} caracteres, más «Mis datos (ARCO)» en su propia sección. «Agendar» y «Hablar con una persona» no se pueden quitar. Una opción nueva pasa con una persona, salvo que elija otra acción.`}
        path="messaging.botMenu"
        columns=${2}
        max=${6}
        canRemove=${(m) => !CORE_MENU_IDS.has(m.id)}
        fields=${[
          {
            key: 'label',
            render: (path) => html`<${CText} path=${path} label="Texto" compliance validate=${(t) => (t.length > MAX_MENU_CHARS ? `Máximo ${MAX_MENU_CHARS} caracteres` : '')} />`,
          },
          { key: 'action', render: (path) => html`<${MenuActionField} path=${path} />` },
          {
            key: 'hint',
            wide: true,
            render: (path) => html`<${CText} path=${path} label="Descripción en la lista" compliance validate=${(t) => (t.length > MAX_ROW_DESCRIPTION ? `Máximo ${MAX_ROW_DESCRIPTION} caracteres` : '')} />`,
          },
        ]}
        itemTitle=${(m) => m.label || 'Opción nueva'}
        newItem=${() => ({
          id: uniqueId('opcion', (getState().config.messaging.botMenu || []).map((m) => m.id)),
          label: '',
          hint: '',
          action: E.DEFAULT_BOT_MENU_ACTION,
        })}
        addLabel="Agregar opción"
      />
      <${CText} path="messaging.afterHoursText" label="Fuera de horario" multiline rows=${3} compliance hint="Variable {{horario}}: el horario de atención por WhatsApp (abajo)." />
      <${CText} path="messaging.humanHandoffText" label="Al pasar con una persona" multiline rows=${2} compliance />
      <${CText} path="messaging.whatToBring" label="Qué llevar a la cita" multiline rows=${2} hint="Variable {{que_llevar}}; también aparece en la landing." />
    </${Group}>

    <${BotTextsGroup} />

    <${BusinessHoursGroup} config=${config} open=${open} />
  </div>`;
}

/** Qué hace una opción del menú del bot (messaging.botMenu[i].action). */
function MenuActionField({ path }) {
  const item = useStore((s) => getIn(s.config, path.slice(0, -1)));
  if (!item) return null;
  const value = E.botMenuAction(item);
  if (LOCKED_ACTION_IDS.has(item.id)) {
    return html`<div class="field">
      <p class="field__label">Qué hace</p>
      <p class="text-sm adm-static-value">${E.BOT_MENU_ACTIONS[value]?.label || value} <span class="text-subtle">(fija)</span></p>
    </div>`;
  }
  return html`<${SelectField}
    label="Qué hace"
    value=${value}
    onChange=${(v) => saveAt(path, v)}
    options=${E.BOT_MENU_ACTION_LIST.map((a) => ({ value: a.id, label: a.label }))}
    hint=${item.action ? '' : 'Sin acción guardada: pasa con una persona.'}
  />`;
}

// ---------------------------------------------------------------------------
// Textos del bot (config.messaging.botTexts): frases sueltas que el doctor puede cambiar.

function BotTextsGroup() {
  const factory = useMemo(() => buildConfig().messaging?.botTexts || {}, []);
  const groups = Object.entries(E.groupBy(E.BOT_TEXT_LIST, (t) => t.group));
  return html`<${Group} icon="edit" title="Textos del bot" subtitle="Frases sueltas de la conversación. Si deja una vacía, el bot usa su texto de respaldo.">
    ${groups.map(
      ([group, items]) => html`<details key=${group} class="adm-details">
        <summary>${group} (${items.length})</summary>
        <div class="stack">
          ${items.map((t) => html`<${BotTextField} key=${t.key} item=${t} original=${factory[t.key] || ''} />`)}
        </div>
      </details>`,
    )}
  </${Group}>`;
}

function BotTextField({ item, original }) {
  const path = ['messaging', 'botTexts', item.key];
  const value = useStore((s) => getIn(s.config, path));
  const vars = (item.vars || []).map((v) => `{{${v}}}`).join(', ');
  const restore = () => {
    saveAt(path, original);
    toast(`«${item.label}»: texto original restaurado`, { tone: 'success' });
  };
  return html`<div class="stack-sm">
    <${CText}
      path=${path}
      label=${item.label}
      multiline
      rows=${2}
      compliance
      placeholder=${original}
      hint=${vars ? `Variables: ${vars}.` : ''}
    />
    ${original && value != null && value !== original &&
    html`<div><${Button} variant="link" size="sm" icon="refresh" onClick=${restore}>Restaurar el texto original</${Button}></div>`}
  </div>`;
}

// ---------------------------------------------------------------------------
// Horario de atención por WhatsApp (cuándo contesta una persona) junto al horario de consulta (cuándo atiende el doctor).

/** Junta rangos del mismo día que se enciman (p. ej., 09:00–14:00 y 13:00–19:30 → 09:00–19:30). */
function mergeWeeklyHours(hours) {
  const byDow = new Map();
  const keep = [];
  for (const h of hours) {
    const dow = Number(h?.dow);
    const s = E.timeToMinutes(h?.start);
    const e = E.timeToMinutes(h?.end);
    if (!Number.isInteger(dow) || !(e > s)) {
      keep.push(h);
      continue;
    }
    byDow.set(dow, [...(byDow.get(dow) || []), [s, e]]);
  }
  const out = [];
  for (const [dow, ranges] of [...byDow.entries()].sort((a, b) => a[0] - b[0])) {
    const merged = [];
    for (const [s, e] of ranges.sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else merged.push([s, e]);
    }
    merged.forEach(([s, e]) => out.push({ dow, start: E.minutesToTime(s), end: E.minutesToTime(e) }));
  }
  return [...out, ...keep];
}

function BusinessHoursGroup({ config, open }) {
  const now = new Date();
  const label = E.businessHoursLabel(config);
  const uncovered = E.uncoveredConsultHours(config, { now });
  const schedule = E.scheduleTexts(config, { now });
  const cover = () => {
    updateConfig((c) => {
      const extra = E.uncoveredConsultHours(c, { now: new Date() }).map((u) => ({ dow: u.dow, start: u.start, end: u.end }));
      c.messaging.businessHours = mergeWeeklyHours([...(c.messaging.businessHours || []), ...extra]);
    });
    toast('Horario de atención ampliado: ya cubre el horario de consulta', { tone: 'success' });
  };
  return html`<${Group} icon="clock" title=${label} subtitle=${`Ahora: ${open ? 'en horario' : 'fuera de horario'} · ${E.businessHoursText(config) || 'sin horario'}`}>
    <p class="text-sm">
      <strong>${label}:</strong> cuándo contesta una persona del consultorio. <strong>${E.CONSULT_HOURS_LABEL}:</strong> cuándo atiende el
      doctor; se edita en cada sede.
    </p>
    <${CText} path="messaging.businessHoursLabel" label="Nombre del horario" placeholder=${E.BUSINESS_HOURS_LABEL} hint="Así lo lee el paciente en el bot." />
    <${WeeklyHours} path="messaging.businessHours" label="Días y horas de atención" hint="Fuera de este horario el bot responde con el texto «Fuera de horario»." />

    ${uncovered.length > 0 &&
    html`<div class="callout callout--warning" role="status">
      <${Icon} name="alert" size=${18} />
      <div class="stack-sm">
        <p class="callout__title">El bot diría «fuera de horario» mientras el doctor consulta</p>
        <ul class="adm-bullets text-sm">
          ${uncovered.slice(0, 6).map((u, i) => html`<li key=${i}>${u.text}</li>`)}
          ${uncovered.length > 6 && html`<li>y ${uncovered.length - 6} más</li>`}
        </ul>
        <div><${Button} size="sm" variant="secondary" icon="clock" onClick=${cover}>Ampliar para cubrir la consulta</${Button}></div>
      </div>
    </div>`}

    <div class="stack-sm">
      <p class="field__label">${E.CONSULT_HOURS_LABEL} por sede</p>
      <ul class="adm-hours-list">
        ${schedule.sedes.map(
          (s) => html`<li key=${s.sedeId}>
            <a class="adm-hours-list__name" href=${appHref('config', 'sedes', s.sedeId)}>${s.name}</a>
            <span class="text-sm text-muted">${[s.text, s.visitText && `Días de visita: ${s.visitText}`].filter(Boolean).join(' · ') || 'Sin horario ni días de visita publicados'}</span>
          </li>`,
        )}
      </ul>
    </div>
  </${Group}>`;
}

// ---------------------------------------------------------------------------
// Detalle de plantilla

function TemplateDetail({ templateId }) {
  const config = useStore((s) => s.config);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const templates = config.messaging?.templates || [];
  const index = templates.findIndex((t) => t.id === templateId);
  if (index < 0) {
    return html`<${EmptyState} icon="message" title="No encontramos esa plantilla" action=${html`<${Button} href=${appHref('config', 'mensajes')} variant="secondary">Ver mensajes</${Button}>`} />`;
  }
  const t = templates[index];
  const base = ['messaging', 'templates', index];
  const longButtons = (t.buttons || []).filter((b) => String(b).length > MAX_BUTTON_CHARS);
  const remove = () => {
    settleDrafts({ cancel: base }); // el borrador pendiente de esta plantilla se descarta, no se guarda
    updateConfig((c) => {
      c.messaging.templates = c.messaging.templates.filter((x) => x.id !== templateId);
    });
    navigate('/app/config/mensajes');
  };
  return html`<div class="stack-lg">
    <${Group} icon="message" title=${t.name || 'Plantilla'}>
      <div class="adm-fields adm-fields--2">
        <${CText} path=${[...base, 'name']} label="Nombre interno" />
        <${CSelect}
          path=${[...base, 'trigger']}
          label="Cuándo se envía"
          options=${[{ value: '', label: 'Manual (desde la ficha)' }, ...E.TRIGGER_LIST.map((x) => ({ value: x.id, label: x.label }))]}
        />
        <${CSelect} path=${[...base, 'category']} label="Categoría en WhatsApp" options=${CATEGORY_OPTIONS} />
        <${CToggle} path=${[...base, 'enabled']} label="Activa" hint="Apagada no entra en la cadena de recordatorios." />
        ${['before_72h', 'before_24h'].includes(t.trigger) &&
        html`<${CSelect}
          path=${[...base, 'framing']}
          label="Encuadre del recordatorio"
          options=${FRAMING_OPTIONS}
          hint="Neutro por defecto. Costo o norma social solo como prueba A/B medida (evidencia de otros países)."
        />`}
      </div>
      ${t.category === 'marketing' &&
      html`<p class="text-sm text-muted">
        Marketing: solo a quien aceptó recibir mensajes y no pidió «BAJA». Categoría y costo por confirmar con el BSP.
      </p>`}
    </${Group}>

    <${Group} icon="edit" title="Texto" subtitle="Toque una variable para insertarla donde está el cursor">
      <${BodyEditor} path=${[...base, 'body']} />
      <${StringList} path=${[...base, 'buttons']} label="Botones de respuesta rápida" addLabel="Agregar botón" max=${3} compliance hint=${`Máximo 3, de ${MAX_BUTTON_CHARS} caracteres.`} />
      ${longButtons.length > 0 && html`<p class="field__error">WhatsApp corta a ${MAX_BUTTON_CHARS} caracteres: ${longButtons.map((b) => `«${b}»`).join(', ')}.</p>`}
    </${Group}>

    <${Group} icon="eye" title="Vista previa" subtitle="Con los datos de un paciente de la lista">
      <${TemplatePreview} template=${t} />
    </${Group}>

    <${Group} icon="trash" title="Eliminar plantilla">
      <div><${Button} variant="danger" size="sm" icon="trash" onClick=${() => setConfirmDelete(true)}>Eliminar plantilla</${Button}></div>
    </${Group}>
    <${ConfirmDialog} open=${confirmDelete} onClose=${() => setConfirmDelete(false)} onConfirm=${remove} title="¿Eliminar la plantilla?" confirmLabel="Eliminar" danger>
      <p>Las citas ya programadas dejan de mostrar este recordatorio.</p>
    </${ConfirmDialog}>
  </div>`;
}

/** Cuerpo con inserción de variables, aviso de variables desconocidas y bloqueo por términos prohibidos. */
function BodyEditor({ path }) {
  const config = useStore((s) => s.config);
  const value = getIn(config, path) ?? '';
  const areaRef = useRef(null);
  const d = useDraft(value, (text) => saveAt(path, text), { canCommit: (text) => !complianceError(text, config), path });
  const error = complianceError(d.draft, config);
  const unknown = unknownVars(d.draft);
  const insert = (key) => {
    const el = areaRef.current;
    const token = `{{${key}}}`;
    const text = d.draft ?? '';
    const start = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const next = text.slice(0, start) + token + text.slice(end);
    d.set(next, { immediate: true });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.selectionStart = el.selectionEnd = start + token.length;
    });
  };
  return html`<div class="stack-sm">
    <div class=${`field${error ? ' field--error' : ''}`}>
      <label class="field__label" for="tpl-body">Mensaje</label>
      <textarea
        id="tpl-body"
        ref=${areaRef}
        class="textarea"
        rows="7"
        value=${d.draft}
        onInput=${(e) => d.onChange(e.target.value)}
        onBlur=${d.onBlur}
        aria-invalid=${error ? 'true' : undefined}
      ></textarea>
      ${error && html`<p class="field__error" role="alert">${error}</p>`}
      ${unknown.length > 0 && html`<p class="field__error">Variables que no existen: ${unknown.map((k) => `{{${k}}}`).join(', ')}. Se verían tal cual.</p>`}
    </div>
    <div class="adm-chip-wrap" role="group" aria-label="Insertar variable">
      ${E.TEMPLATE_VARIABLES.map((v) => html`<${Chip} key=${v.key} title=${v.label} onClick=${() => insert(v.key)}>{{${v.key}}}</${Chip}>`)}
    </div>
  </div>`;
}

function TemplatePreview({ template }) {
  const config = useStore((s) => s.config);
  const leads = useStore((s) => s.leads);
  const appointments = useStore((s) => s.appointments);
  const withAppt = leads.filter((l) => l.appointmentId);
  const [leadId, setLeadId] = useState(() => (withAppt[0] || leads[0])?.id || '');
  const lead = leads.find((l) => l.id === leadId) || null;
  const appointment = lead?.appointmentId ? appointments.find((a) => a.id === lead.appointmentId) || null : null;
  const text = useMemo(() => {
    const vars = E.templateVars(config, { lead, appointment, now: new Date(), appointments });
    return E.renderTemplate(template.body, vars);
  }, [config, lead, appointment, appointments, template.body]);
  const buttons = (template.buttons || []).filter(Boolean).map((label, i) => ({ id: String(i), label: String(label).slice(0, MAX_BUTTON_CHARS) }));
  return html`<div class="stack-sm">
    <${Select}
      aria-label="Paciente de ejemplo"
      value=${leadId}
      onChange=${setLeadId}
      options=${leads.map((l) => ({ value: l.id, label: `${leadName(l)}${l.appointmentId ? ' · con cita' : ''}` }))}
    />
    <div class="wa-chat adm-wa-preview">
      <${WaBubble} from="in" time="10:30" buttons=${buttons} disabledButtons=${true}>${text || 'Sin texto.'}</${WaBubble}>
    </div>
    ${!appointment && html`<p class="text-xs text-muted">Este paciente no tiene cita: fecha, hora y tipo quedan vacíos.</p>`}
  </div>`;
}
