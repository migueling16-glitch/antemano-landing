// Aviso de privacidad integral (#/aviso). Capa 2 del esquema de dos capas: el simplificado va en el formulario
// y en el primer mensaje de WhatsApp; este lo completa con lo que pide la LFPDPPP (identidad y domicilio, datos
// con los sensibles identificados, finalidades necesarias y no necesarias, transferencias con opción de aceptar o no,
// derechos ARCO, revocación, cambios al aviso y autoridad). ?seccion=arco abre directo en derechos ARCO.
// El texto sigue sin revisión legal (legal.privacyReviewed); el aviso de borrador solo se ve con ?vista=previa.
import { html, useEffect } from '../vendor.js';
import { Button, Icon } from '../ui/index.js';
import { waLink, fmtDateLong } from '../engine/index.js';
import { useLiveData } from './hooks.js';
import { ensureLandingStyles, ownSede, sedeAddress, whatsappHref, credentialValue, DRAFT_HOURS } from './lib.js';
import { LandingTopbar, LegalFooter, PublishBanner } from './parts.js';

ensureLandingStyles();

/** El aviso de «borrador sin revisión legal» solo se ve en la vista previa del doctor (?vista=previa), igual que
 *  PublishBanner: el paciente ve la página oficial. El pendiente legal sigue en la app (Configurar). */
const isPreview = () => typeof location !== 'undefined' && /[?&]vista=previa(&|$)/.test(location.hash || '');
/** «v0.2-borrador» → «0.2»: la etiqueta de borrador no se muestra al paciente. */
const publicVersion = (v) => String(v || '1').replace(/[-\s]*borrador/i, '').replace(/^v/i, '') || '1';

export default function AvisoPage({ query = {} }) {
  const { config } = useLiveData();
  const legal = config.legal || {};
  const d = config.doctor || {};

  useEffect(() => {
    const id = query.seccion;
    if (!id) return undefined;
    const timer = setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 50);
    return () => clearTimeout(timer);
  }, [query.seccion]);

  return html`<div class="lp lp--aviso">
    <${PublishBanner} config=${config} />
    <${LandingTopbar} config=${config} waHref=${whatsappHref(config)} bookHref="#/agendar" />
    <main class="container container--narrow lp-aviso">
      <header>
        <p class="eyebrow">Aviso de privacidad integral</p>
        <h1 class="h1">Cómo cuidamos sus datos</h1>
        <p class="text-sm text-muted">
          Versión ${publicVersion(legal.version)}${legal.privacyUpdatedAt ? ` · actualizado el ${fmtDateLong(legal.privacyUpdatedAt)}` : ''}
        </p>
        ${!legal.privacyReviewed &&
        isPreview() &&
        html`<div class="callout callout--warning mt-2" role="note">
          <${Icon} name="alert" size=${18} />
          <div>
            <p class="callout__title">Borrador, sin revisión legal</p>
            <p>Este texto es una propuesta para el prototipo. Un abogado lo revisa antes de publicarlo.</p>
            ${legal.consentEvidenceNote && html`<p class="text-sm">${legal.consentEvidenceNote}</p>`}
          </div>
        </div>`}
      </header>
      <${Responsable} config=${config} doctor=${d} />
      <${DatosSection} />
      <${FinalidadesSection} />
      <${TransferenciasSection} legal=${legal} />
      <${ArcoSection} doctor=${d} />
      <${ConservacionSection} legal=${legal} />
      <section>
        <h2 class="h3">Cambios a este aviso</h2>
        <p>
          Si cambiamos este aviso, publicamos la versión nueva en esta misma sección con su fecha. Si el cambio afecta
          finalidades que requieren su consentimiento, se lo pedimos de nuevo.
        </p>
      </section>
      <section>
        <h2 class="h3">Autoridad</h2>
        <p>
          Si considera que su derecho a la protección de datos personales fue vulnerado, puede acudir a la Secretaría
          Anticorrupción y Buen Gobierno (SABG), autoridad en la materia desde 2025.
        </p>
      </section>
    </main>
    <${LegalFooter} config=${config} full=${false} />
  </div>`;
}

function Responsable({ config, doctor }) {
  const sede = ownSede(config);
  const address = sedeAddress(sede);
  return html`<section>
    <h2 class="h3">Quién es responsable de sus datos</h2>
    <p>
      ${doctor.fullName || doctor.displayName}, con domicilio para oír y recibir notificaciones en
      ${' '}${(address || 'Pendiente de capturar').replace(/\.$/, '')}.
    </p>
    <p class="text-sm text-muted">Correo para temas de privacidad: ${credentialValue(doctor.email)}</p>
  </section>`;
}

function DatosSection() {
  return html`<section>
    <h2 class="h3">Qué datos usamos</h2>
    <ul>
      <li>De contacto: nombre de quien escribe, WhatsApp y su relación con el paciente.</li>
      <li>Del paciente: nombre y edad.</li>
      <li>De la cita: clínica, fecha y hora, y cómo nos conoció (si lo quiere decir).</li>
      <li>
        <strong>Datos sensibles (salud):</strong> lo que nos cuente sobre la boca del paciente, por ejemplo qué ha notado en los
        dientes o la mordida, o si tiene dolor. Solo los usamos si usted lo autoriza de forma expresa en la pregunta de
        consentimiento, y solo para preparar la valoración.
      </li>
    </ul>
    <p class="text-sm text-muted">
      Si el paciente es menor de edad, los datos los proporciona su madre, padre o tutor. No pedimos datos financieros.
    </p>
  </section>`;
}

function FinalidadesSection() {
  return html`<section>
    <h2 class="h3">Para qué los usamos</h2>
    <p class="fw-700">Finalidades necesarias (sin ellas no podemos darle la cita):</p>
    <ul>
      <li>Agendar, confirmar o cambiar su valoración y enviarle recordatorios por WhatsApp.</li>
      <li>Preparar la valoración con lo que nos cuente (solo con su consentimiento para datos de salud).</li>
      <li>Darle la atención y el seguimiento que usted pida.</li>
    </ul>
    <p class="fw-700">Finalidades no necesarias (solo si usted las acepta):</p>
    <ul>
      <li>Avisarle de nuevas fechas y enviarle información útil por WhatsApp.</li>
      <li>Invitarle a dejar una reseña después de su cita.</li>
    </ul>
    <div class="lp-aviso__choices">
      <p>
        Puede negarse a las finalidades no necesarias sin que afecte su cita: deje sin marcar la casilla correspondiente o
        escriba <strong>BAJA</strong> por WhatsApp en cualquier momento.
      </p>
    </div>
  </section>`;
}

function TransferenciasSection({ legal }) {
  const transfers = legal.transfers || [];
  return html`<section>
    <h2 class="h3">Con quién compartimos sus datos</h2>
    ${transfers.length > 0 &&
    html`<ul>
      ${transfers.map((t) => html`<li key=${t.id}>${t.label}</li>`)}
    </ul>`}
    <p>
      Le pedimos su autorización con una casilla aparte, sin premarcar. Si no la marca, no compartimos esos datos y su cita
      sigue igual: el consultorio solo le avisa a la clínica el horario apartado.
    </p>
    <p class="text-sm text-muted">
      También usamos proveedores que tratan datos por cuenta del consultorio (encargados), como el servicio de WhatsApp
      Business y el alojamiento de esta página y del sistema de citas. No son transferencias; la lista final se confirma
      con los contratos. Fuera de esto, solo compartimos datos en los casos que permite la ley (por ejemplo, a una
      autoridad que lo requiera).
    </p>
  </section>`;
}

function ArcoSection({ doctor }) {
  const arcoHref = waLink(doctor.whatsapp, 'MIS DATOS');
  return html`<section id="arco">
    <h2 class="h3">Sus derechos (ARCO) y cómo revocar su consentimiento</h2>
    <p>
      Puede pedir <strong>acceso</strong> a sus datos, <strong>rectificarlos</strong> si están mal,${' '}
      <strong>cancelarlos</strong> u <strong>oponerse</strong> a su uso. También puede revocar el consentimiento que nos dio.
    </p>
    <ul>
      <li>Por WhatsApp: escriba <strong>MIS DATOS</strong> al ${doctor.whatsapp ? 'número del consultorio' : 'consultorio'}.</li>
      <li>En persona, en el consultorio.</li>
      <li>Incluya su nombre, el medio para responderle y qué pide. Le pediremos una identificación para confirmar que es usted.</li>
    </ul>
    <p class="text-sm text-muted">Le respondemos en los plazos que marca la ley.</p>
    <div class="cluster mt-2">
      <${Button} variant="whatsapp" icon="whatsapp" href=${arcoHref}>Escribir "MIS DATOS"</${Button}>
    </div>
    <p class="text-sm text-muted mt-2">
      Para dejar de recibir avisos de nuevas fechas o reseñas, escriba <strong>BAJA</strong>. Los mensajes de su cita
      (confirmación y recordatorios) siguen llegando mientras tenga una cita apartada.
    </p>
  </section>`;
}

function ConservacionSection({ legal }) {
  const months = Number(legal.retentionMonths) || 12;
  return html`<section>
    <h2 class="h3">Cuánto tiempo los guardamos</h2>
    <p>
      Si no llega a ser paciente, borramos o anonimizamos sus datos a los ${months} meses. El expediente clínico, cuando lo
      hay, se conserva en el consultorio el tiempo que marca la norma (NOM-004-SSA3-2012).
    </p>
    <p class="text-sm text-muted">
      Mientras llena el formulario, esta página guarda sus respuestas no sensibles en su propio navegador hasta
      ${' '}${DRAFT_HOURS} horas para que no pierda su avance. Puede borrarlas con "Borrar mis respuestas".
    </p>
  </section>`;
}
