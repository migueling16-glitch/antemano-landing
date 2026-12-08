// Doctor, credenciales (RLGSMP Art. 19), contacto, marca, aviso de privacidad (LFPDPPP) y palabras prohibidas.
import { html, useState } from '../../vendor.js';
import { useStore } from '../../store.js';
import * as E from '../../engine/index.js';
import { Badge, Button, TextareaField, TextField, Toggle, Icon, toast } from '../../ui/index.js';
import { saveAt, editList } from '../lib.js';
import { Group, WhyNote, CText, CNumber, CToggle, StringList } from './fields.js';

const phoneValidate = (t) => (E.digitsOnly(t).length === 10 ? '' : 'Escriba 10 dígitos (sin lada 52)');
const urlValidate = (t) => (!t || /^https?:\/\/\S+$/.test(t) ? '' : 'Debe empezar con https://');
// El aviso integral puede ser una página propia del sitio (#/aviso) o una URL pública.
const privacyUrlValidate = (t) => (!t || /^#\//.test(t) || /^https?:\/\/\S+$/.test(t) ? '' : 'Use #/aviso o una dirección https://');

export function DoctorEditor() {
  const config = useStore((s) => s.config);
  const verified = E.specialtyVerified(config);
  return html`<div class="stack-lg">
    <${Group} icon="user" title="Identidad" subtitle="Lo que ven los pacientes en la landing y el bot">
      <div class="adm-fields adm-fields--2">
        <${CText} path="doctor.displayName" label="Nombre para mostrar" compliance />
        <${CText} path="doctor.fullName" label="Nombre completo (pie legal)" />
      </div>
      <${CText} path="doctor.specialtyLine" label="Línea de especialidad" compliance />
      <${CText} path="doctor.bioShort" label="Bio corta" multiline rows=${3} compliance />
      <${CText} path="doctor.bioLong" label="Bio larga" multiline rows=${5} compliance />
      <div class="adm-fields adm-fields--2">
        <${CText} path="doctor.photoUrl" label="Foto (URL)" type="url" validate=${urlValidate} hint="Vacío: se muestra el monograma JI. Retrato 4:5, 720 px de ancho, hasta 60 KB (AVIF o WebP). Solo con la carta de consentimiento firmada." />
        <${CText} path="doctor.videoUrl" label="Video corto (URL)" type="url" validate=${urlValidate} hint="30 a 60 s: cómo es la primera cita." />
      </div>
    </${Group}>

    <${Group}
      icon="graduation"
      title="Credenciales"
      subtitle="La institución y la cédula aparecen en todo lo que se publica"
      why=${html`<p>Reglamento de la Ley General de Salud en Materia de Publicidad (RLGSMP), Art. 19: la publicidad de servicios de salud, en cualquier medio, lleva la institución que expidió el título y el número de cédula.</p>`}
    >
      ${!verified &&
      html`<div class="callout callout--warning">
        <p>
          <strong>Especialidad sin verificar.</strong> Mientras no capture la cédula de especialidad y la marque como verificada,
          los textos públicos no pueden decir «especialista», «ortodoncista» ni «posgrado», y solo se muestran el título y la
          cédula profesional. No invente números: capture los reales.
        </p>
      </div>`}
      <div class="adm-fields adm-fields--2">
        <${CText} path="doctor.titleInstitution" label="Institución educativa que expidió el título" placeholder="Pendiente de capturar" />
        <${CText} path="doctor.cedulaProfesional" label="Cédula profesional" placeholder="Pendiente de capturar" />
        <${CText} path="doctor.specialtyInstitution" label="Institución que expidió el diploma de especialidad" placeholder="Pendiente de capturar" />
        <${CText} path="doctor.cedulaEspecialidad" label="Cédula de especialidad" placeholder="Pendiente de capturar" />
      </div>
      <${CToggle}
        path="doctor.especialidadVerificada"
        label="Especialidad verificada en el Registro Nacional de Profesionistas"
        hint="Actívelo solo después de consultar la cédula de especialidad en cedulaprofesional.sep.gob.mx."
        disabled=${E.isPending(config.doctor.cedulaEspecialidad)}
      />
      <${StringList} path="doctor.memberships" label="Membresías y certificaciones" addLabel="Agregar membresía" compliance hint="La AMO no expide cédulas: indique si es membresía o certificación." />
      <div class="adm-preview-line">
        <p class="text-xs text-muted fw-700">Así se ve en el pie de página, el bot y las plantillas:</p>
        <p class="text-sm">${E.credentialsLine(config)}</p>
      </div>
      <${CText}
        path="doctor.internalNotes"
        label="Notas internas (no se publican)"
        multiline
        rows=${3}
        hint="Por ejemplo, lo que falta confirmar con el doctor. No aparece en la landing ni en el bot."
      />
    </${Group}>

    <${Group} icon="phone" title="Contacto">
      <div class="adm-fields adm-fields--2">
        <${CText} path="doctor.whatsapp" label="WhatsApp del consultorio" type="tel" validate=${phoneValidate} hint="Tomado de la página pública de Facebook del doctor; confírmelo con él." />
        <${CText} path="doctor.phone" label="Teléfono" type="tel" validate=${phoneValidate} hint="El mismo número público de Facebook; confírmelo con el doctor." />
        <${CText} path="doctor.email" label="Correo" type="email" />
      </div>
      <${CText} path="doctor.responseTimePromise" label="Promesa de tiempo de respuesta" compliance hint="Variable {{respuesta}} de las plantillas." />
    </${Group}>

    <${Group} icon="star" title="Marca">
      <div class="adm-fields adm-fields--2">
        <${CText} path="brand.name" label="Nombre de la marca" compliance />
        <${CText} path="brand.tagline" label="Frase" compliance />
      </div>
    </${Group}>

    <${Group}
      icon="shield"
      title="Aviso de privacidad y consentimientos"
      subtitle="Los datos de salud solo se usan con un permiso expreso, aparte del de publicidad"
      why=${html`<p>Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP, 2025): los datos de salud son sensibles y piden consentimiento expreso y separado del de publicidad.</p>`}
    >
      <div class="adm-fields adm-fields--2">
        <${CText} path="legal.version" label="Versión del aviso" hint="Se guarda con cada consentimiento." />
        <${CText} path="legal.privacyFullUrl" label="Aviso integral" validate=${privacyUrlValidate} hint="#/aviso es la página del aviso integral de este sitio." />
      </div>
      <${CToggle} path="legal.privacyReviewed" label="Aviso revisado por un abogado" hint="Requisito antes de publicar." />
      <${CText} path="legal.privacyShort" label="Aviso simplificado (formulario y primer mensaje de WhatsApp)" multiline rows=${5} />
      <${CText} path="legal.healthConsentText" label="Consentimiento de datos de salud" multiline rows=${4} hint="Casilla no premarcada, separada de la de marketing." />
      <${CText} path="legal.marketingConsentText" label="Consentimiento de marketing (opcional)" multiline rows=${2} />
      <${CNumber} path="legal.retentionMonths" label="Conservar prospectos no convertidos" unit="meses" min=${1} max=${60} />
    </${Group}>

    <${Group} icon="file-text" title="Publicidad de salud" subtitle="Orienta, no diagnostica">
      <${CText} path="legal.disclaimer" label="Aviso de orientación (quiz, bot y resultados)" multiline rows=${2} />
      <${CText} path="legal.publicityNote" label="Nota sobre el aviso de publicidad" multiline rows=${2} />
      <${CToggle} path="legal.publicityNoticeFiled" label="Aviso de publicidad presentado (o confirmado que no aplica)" hint="Por confirmar con COFEPRIS Durango o un abogado." />
      <${PublicityVersion} config=${config} />
    </${Group}>

    <${BannedTermsGroup} config=${config} />
  </div>`;
}

/**
 * Versión de los textos cubierta por el aviso de publicidad (Art. 76): si el contenido cambió desde que se presentó,
 * puede requerir un aviso nuevo.
 */
function PublicityVersion({ config }) {
  const legal = config.legal || {};
  if (!legal.publicityNoticeFiled) return null;
  const current = E.publicityNoticeCurrent(config);
  const mark = () => {
    saveAt('legal.publicityNoticeVersion', E.publicCopyFingerprint(config));
    saveAt('legal.publicityNoticeDate', new Date().toISOString().slice(0, 10));
    toast('Textos actuales marcados como cubiertos por el aviso', { tone: 'success' });
  };
  return html`<div class=${current && legal.publicityNoticeVersion ? 'callout callout--success' : 'callout callout--warning'}>
    <${Icon} name=${current && legal.publicityNoticeVersion ? 'check-circle' : 'alert'} size=${18} />
    <div class="stack-sm">
      ${!legal.publicityNoticeVersion
        ? html`<p>Marque qué versión de los textos cubre el aviso presentado. Si después edita los textos públicos, puede requerir aviso nuevo.</p>`
        : current
          ? html`<p>Los textos públicos son los mismos que cubre el aviso${legal.publicityNoticeDate ? ` del ${E.fmtDateLong(legal.publicityNoticeDate)}` : ''}.</p>`
          : html`<p><strong>Los textos cambiaron desde el aviso presentado: puede requerir aviso nuevo.</strong> Confírmelo con COFEPRIS o un abogado antes de publicar.</p>`}
      <div><${Button} size="sm" variant="secondary" onClick=${mark}>Marcar los textos actuales como cubiertos</${Button}></div>
    </div>
  </div>`;
}

/**
 * Semáforo del probador: verde si el texto se puede publicar; rojo con qué cambiar, en palabras simples
 * («No use «sonrisa perfecta»: promete un resultado. Mejor: …»), y la referencia legal en «¿Por qué?».
 */
function TesterVerdict({ found }) {
  if (!found.length) {
    return html`<div class="callout callout--success adm-verdict" role="status">
      <${Icon} name="check-circle" size=${18} />
      <p><strong>Se puede guardar.</strong> No encontramos palabras prohibidas en este texto.</p>
    </div>`;
  }
  const laws = [...new Set(found.map((f) => f.law).filter(Boolean))];
  return html`<div class="callout callout--danger adm-verdict" role="status">
    <${Icon} name="x-circle" size=${18} />
    <div class="stack-sm">
      <p><strong>${found.length === 1 ? 'Cambie 1 cosa antes de guardar' : `Cambie ${found.length} cosas antes de guardar`}</strong></p>
      <ul class="adm-verdict__list">${found.map((f) => html`<li key=${f.term}>${E.termAdvice(f)}</li>`)}</ul>
      ${laws.length > 0 && html`<${WhyNote}><p>${laws.join(' · ')}</p></${WhyNote}>`}
    </div>
  </div>`;
}

/** Agrega un término a la lista propia; las filas vacías nunca se guardan. */
function AddTermForm() {
  const [term, setTerm] = useState('');
  const [reason, setReason] = useState('');
  const add = (e) => {
    e.preventDefault();
    const clean = term.trim();
    if (!clean) return;
    editList('legal.bannedTerms', (list) => {
      list.push({ term: clean, reason: reason.trim() || 'Agregado por el doctor' });
    });
    setTerm('');
    setReason('');
  };
  return html`<form class="adm-fields adm-fields--2" onSubmit=${add}>
    <${TextField} label="Término nuevo" value=${term} onChange=${setTerm} placeholder="Ej.: sin dolor" />
    <${TextField} label="Por qué (opcional)" value=${reason} onChange=${setReason} />
    <div><${Button} type="submit" size="sm" icon="plus" disabled=${!term.trim()}>Agregar término</${Button}></div>
  </form>`;
}

function BannedTermsGroup({ config }) {
  const [sample, setSample] = useState('');
  const [asAd, setAsAd] = useState(false);
  const terms = (config.legal.bannedTerms || []).filter((t) => String(t?.term || '').trim());
  const custom = terms.length > 0;
  // Como anuncio de Meta, además se marcan las preguntas sobre atributos personales («¿Tienes dientes chuecos?»).
  const found = sample ? E.findBannedTerms(sample, config, asAd ? { context: 'anuncio' } : {}) : [];
  const remove = (term) =>
    editList('legal.bannedTerms', (list) => {
      const i = list.findIndex((t) => t.term === term);
      if (i >= 0) list.splice(i, 1);
    });
  return html`<${Group}
    icon="alert"
    title="Palabras prohibidas"
    subtitle="Los textos públicos que las contengan no se guardan"
    why=${html`<p>RLGSMP, Arts. 9 y 11: la publicidad de salud no puede prometer resultados, exagerar ni compararse con otros profesionales. Al probar un texto abajo, cada palabra trae su motivo.</p>`}
  >
    ${custom
      ? html`<div class="stack-sm">
          <div class="cluster cluster--sm">
            ${terms.map(
              (t) => html`<span key=${t.term} class="adm-term">
                <${Badge} tone="neutral" title=${t.reason}>${t.term}</${Badge}>
                <${Button} variant="ghost" size="sm" icon="x" class="btn--icon" aria-label=${`Quitar «${t.term}»`} onClick=${() => remove(t.term)} />
              </span>`,
            )}
          </div>
          <${AddTermForm} />
        </div>`
      : html`<div class="stack-sm">
          <p class="text-sm text-muted">Se usa la lista por defecto:</p>
          <div class="cluster cluster--sm">${E.DEFAULT_BANNED_TERMS.map((t) => html`<${Badge} key=${t.term} tone="neutral" title=${t.reason}>${t.term}</${Badge}>`)}</div>
          <div><${Button} variant="secondary" size="sm" icon="edit" onClick=${() => saveAt('legal.bannedTerms', E.clone(E.DEFAULT_BANNED_TERMS))}>Personalizar la lista</${Button}></div>
        </div>`}
    <${TextareaField} label="Probar un texto" rows=${2} value=${sample} onChange=${setSample} placeholder="Ej.: Sonrisa perfecta garantizada" />
    <${Toggle} checked=${asAd} onChange=${setAsAd} label="Revisar como texto de anuncio (reglas de Meta)" hint="Los anuncios no pueden preguntar por atributos personales del lector." />
    ${sample.trim() && html`<${TesterVerdict} found=${found} />`}
  </${Group}>`;
}
