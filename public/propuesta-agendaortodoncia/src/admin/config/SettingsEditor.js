// Ajustes: anticipos (apagados por defecto, con la evidencia), lista de espera, reseñas, precios de ejemplo,
// exportar / importar JSON y reiniciar la demo.
import { html, useRef, useState } from '../../vendor.js';
import { useStore, exportJSON, importJSON, resetDemo, getPersistenceName } from '../../store.js';
import * as E from '../../engine/index.js';
import { Badge, Button, ConfirmDialog, Icon, toast } from '../../ui/index.js';
import { appHref, downloadText, saveAt } from '../lib.js';
import { KeyValues } from '../parts.js';
import { Group, CText, CNumber, CToggle } from './fields.js';

const PERSISTENCE_LABELS = {
  localStorage: 'En este navegador (localStorage). Se sincroniza entre pestañas abiertas.',
  memory: 'Solo en memoria: se pierde al recargar (el navegador bloqueó el almacenamiento).',
  supabase: 'En la base de datos (Supabase).',
};

export function SettingsEditor() {
  return html`<div class="stack-lg">
    <${DepositsGroup} />

    <${Group} icon="list" title="Lista de espera" subtitle="Para clínicas aliadas sin fecha próxima (modificador M1)">
      <${CToggle} path="settings.waitlistEnabled" label="Ofrecer lista de espera" hint="Si está apagada, se ofrece directamente el consultorio propio." />
      <${CNumber} path="routing.waitlistWeeks" label="Sin fecha dentro de" unit="semanas" min=${1} max=${26} />
    </${Group}>

    <${Group} icon="star" title="Reseñas" subtitle="Invitación aparte, opcional y a todos por igual (Google no permite pedirla solo a quien quedó contento)">
      <${CText}
        path="settings.reviewUrl"
        label="Enlace para dejar reseña en Google"
        type="url"
        placeholder="https://g.page/r/…"
        validate=${(t) => (!t || /^https?:\/\/\S+$/.test(t) ? '' : 'Debe empezar con https://')}
        hint="Variable {{resena}}. Sin este enlace, la plantilla «Invitación a reseña» no se puede enviar."
      />
    </${Group}>

    <${WhatsAppAppGroup} />

    <${Group} icon="dollar" title="Precios">
      <${CToggle} path="settings.pricesAreExamples" label="Mostrar precios como «de ejemplo»" hint="Apáguelo cuando el doctor confirme los precios." />
      <div><${Button} variant="ghost" size="sm" iconRight="chevron-right" href=${appHref('config', 'servicios')}>Editar servicios y precios</${Button}></div>
    </${Group}>

    <${DataGroup} />
  </div>`;
}

/**
 * Coexistencia: el mismo número en la app WhatsApp Business y en el sistema. Meta desconecta el número tras
 * unos 14 días sin abrir la app en el celular; la pantalla «Hoy» avisa a los 12.
 */
function WhatsAppAppGroup() {
  const config = useStore((s) => s.config);
  const last = config.settings?.waAppLastOpenedAt;
  const markToday = () => {
    saveAt('settings.waAppLastOpenedAt', new Date().toISOString().slice(0, 10));
    toast('Registrado: la app de WhatsApp se abrió hoy', { tone: 'success' });
  };
  return html`<${Group} icon="whatsapp" title="WhatsApp Business en el celular" subtitle="Coexistencia: el mismo número en la app y en el sistema">
    <p class="text-sm">
      Última vez que se abrió la app: <strong>${last ? E.fmtDateLong(last) : 'sin registrar'}</strong>. Ábrala al menos cada 12 días: a los
      ~14 días sin uso, Meta desconecta el número del sistema. Disponibilidad de coexistencia en México por confirmar con el BSP.
    </p>
    <div><${Button} variant="secondary" size="sm" icon="check" onClick=${markToday}>La abrí hoy</${Button}></div>
  </${Group}>`;
}

function DepositsGroup() {
  const config = useStore((s) => s.config);
  const enabled = Boolean(config.settings?.depositsEnabled);
  const withDeposit = config.appointmentTypes.filter((t) => t.depositEnabled);
  return html`<${Group} icon="dollar" title="Anticipos" subtitle="Apagados por defecto">
    <div class="callout callout--brand">
      <p class="callout__title">Por qué empiezan apagados</p>
      <ul class="adm-bullets text-sm">
        <li>
          Una revisión de 2023 (61 estudios) encontró que los recordatorios funcionan. Que nombrar el costo de faltar, la norma social o la
          culpa mejore el efecto sale de un solo estudio (Israel, 2020) con resultados ambiguos.
        </li>
        <li>En un estudio, una multa de unos €34 no pareció reducir la inasistencia. Ninguno evaluó depósitos: falta evidencia, no hay evidencia en contra.</li>
        <li>Una multa puede volverse «un precio» y aumentar la conducta que se quería evitar.</li>
        <li>
          Por eso el sistema usa confirmación explícita, recordatorios a 72, 24 y 3 horas con encuadre neutro (costo o norma social solo como
          prueba A/B medida), reprogramación en un toque y lista de espera.
        </li>
        <li>Cada cobro en línea tiene comisión: Stripe México 3.6% + MXN 3; Mercado Pago 3.49% + $4 (tarifas por confirmar en sus páginas oficiales).</li>
      </ul>
      <p class="text-sm">
        Si lo activa, hágalo como piloto medido (p. ej., Súchil o reincidentes, modificador M4), acreditable al tratamiento, con recibo a nombre del
        doctor y política de reembolso visible. Valide con su contador.
      </p>
    </div>
    <${CToggle}
      path="settings.depositsEnabled"
      label="Activar anticipos (piloto)"
      hint="Solo se piden en los tipos de cita que lo tengan activo, y a reincidentes si M4 está activo."
      onChanged=${(on) => on && toast('Anticipos activos: mida faltas y reservas antes y después.', { tone: 'warning', duration: 6000 })}
    />
    ${enabled &&
    html`<div class="stack-sm">
      <p class="text-sm fw-700">Tipos de cita con anticipo</p>
      ${withDeposit.length
        ? html`<div class="cluster cluster--sm">${withDeposit.map((t) => html`<${Badge} key=${t.id} tone="warning">${t.name}: ${E.fmtMoney(t.depositAmount)}</${Badge}>`)}</div>`
        : html`<p class="text-sm text-muted">Ninguno. Actívelo por tipo en «Tipos de cita».</p>`}
      <div><${Button} variant="ghost" size="sm" iconRight="chevron-right" href=${appHref('config', 'tipos')}>Tipos de cita</${Button}></div>
    </div>`}
  </${Group}>`;
}

function DataGroup() {
  const settings = useStore((s) => s.config.settings);
  const counts = useStore((s) => `${s.leads.length}|${s.appointments.length}`);
  const [leadCount, apptCount] = counts.split('|').map(Number);
  const fileRef = useRef(null);
  const [pending, setPending] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  // Resultado de la última importación: ajustes hechos (fixes) o motivos del rechazo (errors).
  const [importResult, setImportResult] = useState(null);
  const persistence = getPersistenceName();

  const onExport = () => {
    downloadText(`agenda-dr-ibarra-${E.toISODate(new Date())}.json`, exportJSON());
    toast('Archivo descargado', { tone: 'success' });
  };
  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPending({ name: file.name, text: String(reader.result || '') });
    reader.onerror = () => toast('No se pudo leer el archivo', { tone: 'danger' });
    reader.readAsText(file);
  };
  const doImport = () => {
    if (!pending) return;
    const result = importJSON(pending.text);
    setImportResult({ name: pending.name, ...result });
    if (result.ok) toast(result.fixes?.length ? `Datos importados con ${E.pluralize(result.fixes.length, 'ajuste')}` : 'Datos importados', { tone: 'success' });
    else toast(result.error || 'No se pudo importar', { tone: 'danger', duration: 6000 });
  };
  const doReset = () => {
    resetDemo();
    toast('Demo reiniciada con fechas de hoy', { tone: 'success' });
  };

  return html`<${Group} icon="download" title="Datos" subtitle="Respaldo y demo">
    <${KeyValues}
      items=${[
        ['Dónde se guarda', PERSISTENCE_LABELS[persistence] || persistence],
        ['Contenido', `${E.pluralize(leadCount, 'paciente')} y ${E.pluralize(apptCount, 'cita')}`],
        ['Zona horaria', settings?.timezone],
        ['Moneda', settings?.currency],
      ]}
    />
    <div class="cluster cluster--sm">
      <${Button} variant="secondary" size="sm" icon="download" onClick=${onExport}>Exportar JSON</${Button}>
      <${Button} variant="secondary" size="sm" icon="upload" onClick=${() => fileRef.current?.click()}>Importar JSON</${Button}>
      <input ref=${fileRef} type="file" accept="application/json,.json" class="sr-only" tabindex="-1" aria-hidden="true" onChange=${onFile} />
      <${Button} variant="danger" size="sm" icon="refresh" onClick=${() => setConfirmReset(true)}>Reiniciar demo</${Button}>
    </div>
    <p class="text-xs text-subtle">El JSON incluye configuración, pacientes, citas y eventos. Contiene datos personales: guárdelo en un lugar seguro.</p>
    ${importResult && html`<${ImportReport} result=${importResult} onDismiss=${() => setImportResult(null)} />`}

    <${ConfirmDialog}
      open=${Boolean(pending)}
      onClose=${() => setPending(null)}
      onConfirm=${doImport}
      title="¿Reemplazar todos los datos?"
      confirmLabel="Importar"
      danger
    >
      <p>Se reemplazan la configuración, los pacientes y las citas por los de «${pending?.name}». Exporte antes un respaldo si lo necesita.</p>
    </${ConfirmDialog}>
    <${ConfirmDialog}
      open=${confirmReset}
      onClose=${() => setConfirmReset(false)}
      onConfirm=${doReset}
      title="¿Reiniciar la demo?"
      confirmLabel="Reiniciar"
      danger
    >
      <p>Se borran los cambios de configuración, pacientes y citas, y se cargan los datos de ejemplo con fechas a partir de hoy.</p>
    </${ConfirmDialog}>
  </${Group}>`;
}

const REPORT_LIMIT = 8;

/** Qué pasó al importar: los ajustes que se hicieron o, si se rechazó, la lista completa de problemas. */
function ImportReport({ result, onDismiss }) {
  const [all, setAll] = useState(false);
  const items = result.ok ? result.fixes || [] : result.errors?.length ? result.errors : [];
  if (result.ok && !items.length) return null;
  const shown = all ? items : items.slice(0, REPORT_LIMIT);
  return html`<div class=${`callout callout--${result.ok ? 'warning' : 'danger'}`} role=${result.ok ? 'status' : 'alert'}>
    <${Icon} name=${result.ok ? 'info' : 'alert'} size=${18} />
    <div class="stack-sm grow adm-import-report">
      <p class="callout__title">
        ${result.ok
          ? `«${result.name}» se importó con ${E.pluralize(items.length, 'ajuste')}`
          : `«${result.name}» no se importó: sus datos siguen igual`}
      </p>
      ${!result.ok &&
      html`<p class="text-sm">
        ${items.length
          ? `${items.length === 1 ? 'Hay un dato que la app no puede leer. Corríjalo' : `Hay ${items.length} datos que la app no puede leer. Corríjalos`} en el archivo y vuelva a importarlo:`
          : result.error}
      </p>`}
      ${result.ok && html`<p class="text-sm">Se completó lo que faltaba sin inventar datos. Revise que todo esté bien:</p>`}
      ${shown.length > 0 && html`<ul class="adm-bullets text-sm">${shown.map((t, i) => html`<li key=${i}>${t}</li>`)}</ul>`}
      <div class="cluster cluster--sm">
        ${items.length > REPORT_LIMIT &&
        html`<${Button} variant="link" size="sm" onClick=${() => setAll(!all)}>${all ? 'Ver menos' : `Ver los ${items.length}`}</${Button}>`}
        <${Button} variant="ghost" size="sm" onClick=${onDismiss}>Cerrar aviso</${Button}>
      </div>
    </div>
  </div>`;
}
