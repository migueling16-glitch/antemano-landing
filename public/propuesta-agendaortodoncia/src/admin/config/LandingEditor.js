// Landing: textos, propuestas de valor, primera cita, señales, FAQs, testimonios/casos y orden de secciones.
// Todo texto público pasa por la lista de palabras prohibidas (compliance).
import { html } from '../../vendor.js';
import { useStore } from '../../store.js';
import { Badge, IconButton, Toggle } from '../../ui/index.js';
import { saveAt } from '../lib.js';
import { Group, CText, CDate, CToggle, StringList, ObjectList } from './fields.js';

/** Secciones de la landing (ids de config.landing.sectionsOrder). 'legal' es obligatoria (Art. 19). */
export const LANDING_SECTION_LABELS = {
  hero: 'Portada (título y botones)',
  para_quien: '¿Para quién es?',
  doctor: 'El doctor y sus credenciales',
  primera_cita: 'Cómo es la primera cita',
  valorar: 'Valorar no es tratar',
  precios: 'Precios y mensualidades',
  sedes: 'Sedes y próximas fechas',
  senales: 'Señales para revisar a un niño',
  casos: 'Reseñas y casos',
  faq: 'Preguntas frecuentes',
  cierre: 'Para llevar a casa (cierre)',
  legal: 'Pie legal (credenciales y aviso)',
};
const LOCKED = new Set(['legal']);

const titleText = (compliance = true) => [
  { key: 'title', label: 'Título', compliance },
  { key: 'text', label: 'Texto', type: 'textarea', rows: 3, compliance },
];

export function LandingEditor() {
  return html`<div class="stack-lg">
    <${Group} icon="home" title="Portada" subtitle="Lo primero que se ve. Una sola acción principal.">
      <${CText} path="landing.heroEyebrow" label="Línea superior" compliance />
      <${CText} path="landing.heroTitle" label="Título" multiline rows=${2} compliance />
      <${CText} path="landing.heroSubtitle" label="Subtítulo" multiline rows=${3} compliance />
      <${CText} path="landing.trustLine" label="Frase de confianza" compliance />
      <div class="adm-fields adm-fields--2">
        <${CText} path="landing.ctaPrimary" label="Botón principal" compliance />
        <${CText} path="landing.ctaWhatsapp" label="Botón de WhatsApp" compliance />
      </div>
      <${CText} path="landing.heroMicro" label="Nota bajo los botones" hint="Una línea que explica qué pasa al tocar «Agendar». Vacío: no se muestra." compliance />
      <${CText}
        path="landing.whatsappPrefill"
        label="Mensaje que se escribe al abrir WhatsApp"
        compliance
        hint="Es un texto para compartir: no debe incluir nombres, edades ni datos de salud de pacientes."
      />
    </${Group}>

    <${SectionsGroup} />

    <${Group} icon="star" title="Propuestas de valor" subtitle="Tres o cuatro razones concretas, sin superlativos">
      <${ObjectList}
        path="landing.valueProps"
        fields=${titleText()}
        itemTitle=${(v) => v.title || 'Propuesta nueva'}
        newItem=${() => ({ title: '', text: '' })}
        addLabel="Agregar propuesta"
        max=${6}
      />
    </${Group}>

    <${Group} icon="list" title="Cómo es la primera cita" subtitle="Pasos en orden; reducen la incertidumbre">
      <${ObjectList}
        path="landing.firstVisit"
        fields=${titleText()}
        itemTitle=${(v, i) => `${i + 1}. ${v.title || 'Paso nuevo'}`}
        newItem=${() => ({ title: '', text: '' })}
        addLabel="Agregar paso"
        max=${6}
      />
      <${CToggle}
        path="landing.firstVisitConfirmed"
        label="Pasos aprobados por el doctor"
        hint="Apagado: la sección lleva el aviso «por confirmar» junto al título."
      />
    </${Group}>

    <${Group} icon="clipboard" title="Señales para revisar a un niño" subtitle="Checklist de autoevaluación (orienta, no diagnostica)">
      <${CText} path="landing.signsTitle" label="Título" compliance />
      <${StringList} path="landing.signsChecklist" label="Señales" addLabel="Agregar señal" compliance max=${10} />
      <${CText} path="landing.signsNote" label="Nota al pie" multiline rows=${2} compliance />
      <div class="divider"></div>
      <${CText}
        path="landing.aao.text"
        label="Recomendación de la AAO"
        multiline
        rows=${2}
        compliance
        hint="Sale una sola vez, cuando no se marca ninguna señal. Verifíquela en la fuente antes de publicar."
      />
      <div class="adm-fields adm-fields--2">
        <${CText} path="landing.aao.url" label="Enlace a la fuente" type="url" />
        <${CDate} path="landing.aao.checkedAt" label="Fecha en que se verificó" />
      </div>
    </${Group}>

    <${Group} icon="info" title="Valorar no es tratar y guía">
      <${CText} path="landing.valorarNoEsTratar.title" label="Título del bloque" hint="Niños y adolescentes. Si lo deja vacío, el bloque no se muestra." compliance />
      <${CText} path="landing.valorarNoEsTratar.text" label="Texto" multiline rows=${3} compliance />
      <${CText}
        path="landing.valorarAdulto.title"
        label="Título para adultos"
        hint="Sale en el resultado de los adultos. Vacío: «Valorar no le compromete a nada»."
        compliance
      />
      <${CText} path="landing.valorarAdulto.text" label="Texto para adultos" multiline rows=${3} compliance />
      <div class="divider"></div>
      <${CText} path="landing.guide.title" label="Título de la guía para padres" compliance />
      <${CText} path="landing.guide.text" label="Resumen de la guía" multiline rows=${3} compliance />
    </${Group}>

    <${Group} icon="dollar" title="Nota de precios" subtitle="Los precios se editan en Servicios y precios y en Tipos de cita">
      <${CText} path="landing.priceNote" label="Nota bajo los precios" multiline rows=${2} compliance />
    </${Group}>

    <${Group} icon="message" title="Preguntas frecuentes" subtitle="Respuestas honestas: lo que el paciente pregunta antes de agendar">
      <${ObjectList}
        path="landing.faqs"
        fields=${[
          { key: 'q', label: 'Pregunta', compliance: true },
          {
            key: 'a',
            label: 'Respuesta',
            type: 'textarea',
            rows: 3,
            compliance: true,
            hint: 'Escriba {precio} donde va el precio de la valoración: se actualiza solo y lleva su estado («de ejemplo»).',
          },
        ]}
        itemTitle=${(f) => f.q || 'Pregunta nueva'}
        newItem=${() => ({ q: '', a: '' })}
        addLabel="Agregar pregunta"
      />
    </${Group}>

    <${Group} icon="users" title="Reseñas y casos" subtitle="Solo se publican con consentimiento firmado. Fotos reales, sin retoque.">
      <${ObjectList}
        label="Reseñas"
        hint="Reales (p. ej., de Google), con autorización de cada paciente."
        path="landing.testimonials"
        fields=${[
          { key: 'name', label: 'Nombre o iniciales' },
          { key: 'source', label: 'Fuente' },
          { key: 'text', label: 'Texto', type: 'textarea', rows: 3, compliance: true, wide: true },
          { key: 'consent', label: 'Consentimiento firmado', type: 'toggle', hint: 'Sin esto no aparece en la landing.', wide: true },
        ]}
        columns=${2}
        itemTitle=${(t) => html`${t.name || 'Reseña nueva'} ${consentBadge(t.consent)}`}
        newItem=${() => ({ name: '', text: '', source: 'Google', consent: false })}
        addLabel="Agregar reseña"
      />
      <${ObjectList}
        label="Casos (antes y después)"
        hint="Mismo ángulo y luz. Resultados individuales; requiere diagnóstico."
        path="landing.cases"
        fields=${[
          { key: 'title', label: 'Título', compliance: true },
          { key: 'text', label: 'Descripción', type: 'textarea', rows: 3, compliance: true },
          { key: 'consent', label: 'Consentimiento firmado', type: 'toggle', hint: 'Sin esto no aparece en la landing.' },
        ]}
        itemTitle=${(c) => html`${c.title || 'Caso nuevo'} ${consentBadge(c.consent)}`}
        newItem=${() => ({ title: '', text: '', consent: false })}
        addLabel="Agregar caso"
      />
    </${Group}>

    <${Group} icon="file-text" title="Pie legal">
      <${CText} path="landing.legalFooter" label="Texto del pie" multiline rows=${3} compliance hint="Las credenciales y el aviso de privacidad se agregan solos." />
    </${Group}>
  </div>`;
}

const consentBadge = (ok) =>
  html`<${Badge} size="sm" tone=${ok ? 'success' : 'warning'}>${ok ? 'Publicable' : 'Sin consentimiento'}</${Badge}>`;

/** Orden y visibilidad de secciones. El pie legal va siempre al final y no se puede ocultar. */
function SectionsGroup() {
  const landing = useStore((s) => s.config.landing);
  const enabled = landing.sectionsEnabled || {};
  const saved = (landing.sectionsOrder || []).filter((id) => !LOCKED.has(id));
  const order = [...saved, ...Object.keys(LANDING_SECTION_LABELS).filter((id) => !LOCKED.has(id) && !saved.includes(id))];
  const move = (from, to) => {
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    saveAt('landing.sectionsOrder', [...next, ...LOCKED]);
  };
  const row = (id, i, locked) => html`<li key=${id} class=${`adm-sections__row${!locked && enabled[id] === false ? ' is-off' : ''}`}>
    <span class="adm-sections__num tabular">${i + 1}</span>
    <${Toggle}
      class="grow"
      checked=${locked || enabled[id] !== false}
      disabled=${locked}
      label=${LANDING_SECTION_LABELS[id] || id}
      hint=${locked ? 'Siempre visible: credenciales y aviso de privacidad (RLGSMP Art. 19, LFPDPPP).' : ''}
      onChange=${(on) => saveAt(['landing', 'sectionsEnabled', id], on)}
    />
    ${!locked &&
    html`<div class="adm-item-controls">
      <${IconButton} icon="chevron-up" label="Subir" size="sm" disabled=${i === 0} onClick=${() => move(i, i - 1)} />
      <${IconButton} icon="chevron-down" label="Bajar" size="sm" disabled=${i >= order.length - 1} onClick=${() => move(i, i + 1)} />
    </div>`}
  </li>`;
  return html`<${Group} id="secciones" icon="grid" title="Secciones" subtitle="Orden y visibilidad en la landing. Revise el resultado con «Ver landing».">
    <ol class="adm-sections">
      ${order.map((id, i) => row(id, i, false))}
      ${[...LOCKED].map((id, j) => row(id, order.length + j, true))}
    </ol>
  </${Group}>`;
}
