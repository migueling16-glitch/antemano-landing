// Pasos de pregunta del flujo #/agendar en v2 (REDISENO.md §9): una pregunta por pantalla, filas a todo lo ancho.
// Cada tipo de pregunta del config tiene su control: single/sede (tocar = avanzar a los M.advance ms; las flechas
// marcan sin avanzar), multi (cuadros y barra fija «Continuar»), number (edad: rejilla de numerales y «Otra edad»),
// consent (salud: «Sí, autorizo» / «Prefiero no» y el aviso completo a un toque), text (opcional) y contact
// (3 campos como máximo, casillas y «Apartar cita»). Las pantallas de motivo llevan el renglón de urgencia (tel:).
import { html, useState, useEffect, useRef, useMemo } from '../vendor.js';
import { M, fmtPhone } from '../ui/index.js';
import {
  segmentFromAnswers, questionByKey, asArray, getSede, evaluateLead, typeIdForSegment, motiveKeys, fmtDateShort, capitalize,
  RESERVED_KEYS,
} from '../engine/index.js';
import { sedeAvailability, validateContact, phoneDigits, whatsappHref, telHref, privacyHref } from './lib.js';
import { optionsV2, PATIENT_OPTION, weekdaysText, hhmm } from './flow-copy.js';
import { Pantalla, OptionRows, RadioGrid, AccionBar, Boton, Enlace, Casilla, Campo } from './flow-ui.js';

/** Espera entre el toque y el avance automático (no es animación): M.advance (200 ms). La fila ya se invirtió. */
const ADVANCE_MS = M.advance;
const TITLE_ID = 'bf-step-title';

/** Botonera fija del paso (compatibilidad: otros módulos del flujo la importan). */
export const StepActions = ({ children }) => html`<${AccionBar}>${children}</${AccionBar}>`;

/** Avanza tras un instante para que se vea la fila elegida (invertida en 200 ms). */
function useAutoAdvance(onAnswer) {
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (value) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onAnswer(value), ADVANCE_MS);
  };
}

/** «Prefiero no responder» como enlace, bajo las opciones. */
const SkipLink = ({ onSkip }) => html`<p class="bf-otra"><${Enlace} onClick=${onSkip}>Prefiero no responder</${Enlace}></p>`;

/** Texto (solo para lectores de pantalla) que explica el avance automático y las flechas (WCAG 3.2.2). */
const ADVANCE_NOTE_ID = 'bf-advance-note';
const AdvanceNote = () =>
  html`<p class="sr-only" id=${ADVANCE_NOTE_ID}>Al elegir una opción pasa a la siguiente pantalla. Con las flechas puede recorrerlas sin avanzar.</p>`;

/** Hora y fecha del horario elegido, como en la barra: «Mié 9 dic, 10:30». */
export const slotText = (slot) => (slot ? `${capitalize(fmtDateShort(slot.start))}, ${hhmm(slot.start)}` : '');

/**
 * @param {{ head, question, value, answers, config, appointments, now, segment, intent, preview, slot, busy, onAnswer }} props
 *   head: título y ayuda (los pone BookingFlow).
 */
export function QuestionStep(props) {
  switch (props.question.type) {
    case 'single':
      return html`<${SingleQuestion} ...${props} />`;
    case 'sede':
      return html`<${SedeQuestion} ...${props} />`;
    case 'multi':
      return html`<${MultiQuestion} ...${props} />`;
    case 'number':
      return html`<${NumberQuestion} ...${props} />`;
    case 'consent':
      return html`<${ConsentQuestion} ...${props} />`;
    case 'contact':
      return html`<${ContactQuestion} ...${props} />`;
    default:
      return html`<${TextQuestion} ...${props} />`;
  }
}

/** ¿Es pantalla de motivo? Lleva el renglón de urgencia antes de las opciones. */
const isMotive = (config, q) => motiveKeys(config).includes(q.key);

function SingleQuestion({ head, question, value, onAnswer, options, answers, config, after }) {
  const [picked, setPicked] = useState(value ?? null);
  // Con las flechas se marca sin avanzar; entonces aparece «Continuar» (Enter o Espacio sobre la fila también avanzan).
  const [viaKeys, setViaKeys] = useState(false);
  const advance = useAutoAdvance(onAnswer);
  const choose = (id, how) => {
    setPicked(id);
    if (how?.source === 'arrow') setViaKeys(true);
    else advance(id);
  };
  const isWho = question.key === RESERVED_KEYS.who;
  const all = options || optionsV2(question);
  // «Ya soy paciente» va como enlace bajo las filas (§9).
  const rows = isWho ? all.filter((o) => o.id !== PATIENT_OPTION) : all;
  const patient = isWho ? all.find((o) => o.id === PATIENT_OPTION) : null;
  const answered = value != null && value !== '';
  const showBar = picked != null && picked !== '' && (viaKeys || answered);
  return html`<${Pantalla}
    head=${head}
    bar=${showBar &&
    html`<${AccionBar}><${Boton} class="bf-boton--fin" onClick=${() => onAnswer(picked)}>Continuar</${Boton}></${AccionBar}>`}
  >
    ${isMotive(config, question) && html`<${UrgentLine} config=${config} />`}
    <${AdvanceNote} />
    <${OptionRows} options=${rows} value=${picked} onPick=${choose} labelledBy=${TITLE_ID} describedBy=${ADVANCE_NOTE_ID} />
    ${patient && html`<p class="bf-otra"><${Enlace} onClick=${() => choose(patient.id)}>${patient.label}</${Enlace}></p>`}
    ${!question.required && html`<${SkipLink} onSkip=${() => onAnswer('')} />`}
    ${after}
  </${Pantalla}>`;
}

/**
 * Tipo de cita y prioridad estimados con lo que se ha contestado hasta ahora (para la fecha de cada sede).
 * Antes del consentimiento de salud casi nunca hay prioridad: la estimación es la conservadora.
 */
function estimateBooking(config, answers, now, appointments) {
  const evaluation = evaluateLead(config, answers, { completed: true, slotChosen: true, now, appointments });
  return {
    typeId: evaluation.route.action.appointmentTypeId || typeIdForSegment(config, evaluation.segment) || undefined,
    priority: Boolean(evaluation.route.action.priority || evaluation.score.tier === 'prioridad'),
  };
}

/**
 * Sedes: el nombre y, en mono, «Lun a sáb» (consultorio propio) o la próxima visita real de la clínica aliada (con
 * el tipo de cita y la prioridad estimados del paciente). Las clínicas por confirmar no se publican (solo en
 * ?vista=previa).
 */
function SedeQuestion(props) {
  const { question, config, appointments, now, answers, preview } = props;
  const estimate = useMemo(() => estimateBooking(config, answers, now, appointments), [config, answers, now, appointments]);
  const options = useMemo(
    () =>
      optionsV2(question).flatMap((option) => {
        const sede = option.sedeId ? (config.sedes || []).find((s) => s.id === option.sedeId) : null;
        if (!sede) return [{ ...option, hint: '' }];
        if (sede.toConfirm && !preview) return [];
        let hint = '';
        if (sede.toConfirm) hint = 'Sin fecha publicada';
        else if (sede.kind !== 'aliada') hint = weekdaysText(sede) || sede.city || '';
        else {
          const info = sedeAvailability(config, appointments, sede, now, { limit: 1, typeId: estimate.typeId, priority: estimate.priority });
          hint = info.next && info.withinWindow ? `Próxima visita ${fmtDateShort(info.next.date)}` : 'Lista de espera';
        }
        return [{ ...option, label: sede.name, hint }];
      }),
    [question, config, appointments, now, estimate, preview],
  );
  return html`<${SingleQuestion} ...${props} options=${options} />`;
}

function MultiQuestion({ head, question, value, onAnswer, config }) {
  const [picked, setPicked] = useState(asArray(value));
  const ready = !question.required || picked.length > 0;
  const options = optionsV2(question);
  const exclusive = new Set(options.filter((o) => o.exclusive).map((o) => String(o.id)));
  const toggle = (id) =>
    setPicked((list) => {
      const key = String(id);
      if (list.some((x) => String(x) === key)) return list.filter((x) => String(x) !== key);
      // «Nada, solo revisión» es exclusiva: marca sola; cualquier otra la desmarca.
      if (exclusive.has(key)) return [id];
      return [...list.filter((x) => !exclusive.has(String(x))), id];
    });
  const n = picked.length;
  return html`<${Pantalla}
    head=${head}
    bar=${html`<${AccionBar} label=${n ? `${n} ${n === 1 ? 'marcada' : 'marcadas'}` : question.required ? 'Marque al menos una' : ''} live>
      <${Boton} disabled=${!ready} onClick=${() => onAnswer(picked)}>Continuar</${Boton}>
    </${AccionBar}>`}
  >
    ${isMotive(config, question) && html`<${UrgentLine} config=${config} />`}
    <${OptionRows} multi options=${options} value=${picked} onPick=${toggle} labelledBy=${TITLE_ID} />
  </${Pantalla}>`;
}

// ---------------------------------------------------------------------------
// Edad: numerales en cuadros de 1 px (3–11 para hijos, 12–17 para adolescentes) y «Otra edad».

const AGE_PICKS = { nino: [3, 4, 5, 6, 7, 8, 9, 10, 11], adolescente: [12, 13, 14, 15, 16, 17] };

function NumberQuestion({ head, question, value, onAnswer, answers, config }) {
  const whoSegment = segmentFromAnswers({ para_quien: answers.para_quien }, config);
  const picks = AGE_PICKS[whoSegment] || [];
  const min = Number(question.min ?? 0);
  const max = Number(question.max ?? 120);
  const initial = value ?? '';
  const [n, setN] = useState(initial === '' ? '' : String(initial));
  // Sin numerales (adulto, familiar) o con una edad fuera de la rejilla: el campo se ve desde el principio.
  const [typing, setTyping] = useState(!picks.length || (initial !== '' && !picks.includes(Number(initial))));
  const [error, setError] = useState('');
  const [viaKeys, setViaKeys] = useState(false);
  const advance = useAutoAdvance(onAnswer);
  const inputRef = useRef(null);
  useEffect(() => {
    if (typing && picks.length) inputRef.current?.focus();
  }, [typing]);
  const num = n === '' || n == null ? NaN : Number(n);
  const valid = Number.isInteger(num) && num >= min && num <= max;
  const pick = (age, how) => {
    setN(String(age));
    setError('');
    if (how?.source === 'arrow') setViaKeys(true);
    else advance(age);
  };
  const submit = (e) => {
    e?.preventDefault?.();
    if (!valid) {
      setError(`Escriba una edad de ${min} a ${max} años.`);
      inputRef.current?.focus();
      return;
    }
    onAnswer(num);
  };
  const pickedAge = valid && picks.includes(num) ? num : null;
  const showBar = typing || (pickedAge != null && (viaKeys || value != null));
  return html`<${Pantalla}
    head=${head}
    bar=${showBar &&
    html`<${AccionBar}>
      <${Boton} onClick=${submit}>Continuar</${Boton}>
    </${AccionBar}>`}
  >
    ${picks.length > 0 &&
    html`<${AdvanceNote} />
      <${RadioGrid}
        class=${`bf-edades bf-edades--${picks.length}`}
        itemClass="bf-edad"
        labelledBy=${TITLE_ID}
        items=${picks.map((age) => ({ id: age, label: html`<span class="bf-titulo">${age}</span>`, aria: `${age} años` }))}
        value=${pickedAge}
        onPick=${pick}
      />`}
    ${picks.length > 0 &&
    !typing &&
    html`<p class="bf-otra"><${Enlace} onClick=${() => setTyping(true)}>Otra edad</${Enlace}></p>`}
    ${typing &&
    html`<form class="bf-form-edad" onSubmit=${submit} novalidate>
      <${Campo}
        id="bf-edad"
        label="Edad en años"
        type="number"
        inputmode="numeric"
        min=${min}
        max=${max}
        value=${n}
        error=${error}
        inputRef=${inputRef}
        onInput=${(v) => {
          setN(v);
          setError('');
        }}
      />
    </form>`}
  </${Pantalla}>`;
}

function TextQuestion({ head, question, value, onAnswer }) {
  const [text, setText] = useState(value ?? '');
  const ready = !question.required || text.trim() !== '';
  return html`<${Pantalla}
    head=${head}
    bar=${html`<${AccionBar}><${Boton} disabled=${!ready} onClick=${() => onAnswer(text.trim())}>Continuar</${Boton}></${AccionBar}>`}
  >
    <div class="bf-campo bf-campo--area">
      <label class="bf-etiqueta bf-campo__rotulo" for="bf-texto">${question.required ? 'Su respuesta' : 'Su respuesta (opcional)'}</label>
      <textarea id="bf-texto" class="bf-campo__input" rows="3" maxlength="400" value=${text} onInput=${(e) => setText(e.currentTarget.value)}></textarea>
    </div>
    ${!question.required && html`<${SkipLink} onSkip=${() => onAnswer('')} />`}
  </${Pantalla}>`;
}

/**
 * Renglón de urgencia (no pide datos de salud): «Si hay dolor fuerte o fue un golpe, llame ahora» con tel: al
 * consultorio (o WhatsApp si no hay teléfono). Va en las pantallas de motivo y en el resultado sin consentimiento.
 */
export function UrgentLine({ config }) {
  const tel = telHref(config.doctor?.phone || config.doctor?.whatsapp);
  const link = tel || whatsappHref(config, { extra: 'Es una urgencia.' });
  return html`<p class="bf-urgente" role="note">
    <a class="bf-enlace" href=${link} target=${tel ? undefined : '_blank'} rel=${tel ? undefined : 'noopener noreferrer'}>
      Si hay dolor fuerte o fue un golpe, ${tel ? 'llame ahora' : 'escríbanos ahora'}.
    </a>
  </p>`;
}

/**
 * Consentimiento expreso para datos de salud: «Sí, autorizo» y «Prefiero no», nada premarcado. «Leer el aviso
 * completo» despliega el texto legal sin cambiar de pantalla. Tras el sí, BookingFlow precarga las señales.
 */
function ConsentQuestion({ head, value, onAnswer, config }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(value === true ? 'si' : value === false ? 'no' : null);
  const [viaKeys, setViaKeys] = useState(false);
  const advance = useAutoAdvance((id) => onAnswer(id === 'si'));
  const choose = (id, how) => {
    setPicked(id);
    if (how?.source === 'arrow') setViaKeys(true);
    else advance(id);
  };
  const showBar = picked != null && (viaKeys || value != null);
  return html`<${Pantalla}
    head=${head}
    bar=${showBar &&
    html`<${AccionBar}><${Boton} onClick=${() => onAnswer(picked === 'si')}>Continuar</${Boton}></${AccionBar}>`}
  >
    <${AdvanceNote} />
    <${OptionRows}
      options=${[
        { id: 'si', label: 'Sí, autorizo' },
        { id: 'no', label: 'Prefiero no' },
      ]}
      value=${picked}
      onPick=${choose}
      labelledBy=${TITLE_ID}
      describedBy=${ADVANCE_NOTE_ID}
    />
    <p class="bf-otra">
      <${Enlace} aria-expanded=${open ? 'true' : 'false'} aria-controls="bf-aviso-salud" onClick=${() => setOpen((o) => !o)}>
        ${open ? 'Ocultar el aviso' : 'Leer el aviso completo'}
      </${Enlace}>
    </p>
    <div id="bf-aviso-salud" class="bf-legal" hidden=${!open}>
      <p class="bf-cuerpo">${config.legal?.healthConsentText}</p>
      <p class="bf-cuerpo"><${Enlace} href=${privacyHref(config)} newTab>Aviso de privacidad</${Enlace}></p>
    </div>
  </${Pantalla}>`;
}

// ---------------------------------------------------------------------------
// Datos de contacto (al final): «Su nombre», «WhatsApp (10 dígitos)» y, solo para menores o familiares,
// «Nombre del paciente». El parentesco ya se sabe por «¿Para quién?»: no se vuelve a preguntar.

const MINORS = new Set(['nino', 'menor6', 'adolescente']);

/** 'self' (es para mí) | 'minor' | 'paciente' | 'familiar'. */
function contactMode(config, answers, segment) {
  const who = questionByKey(config, 'para_quien')?.options?.find((o) => o.id === answers.para_quien);
  if (who?.segment === 'paciente' || segment === 'paciente') return 'paciente';
  if (who?.segment === 'adulto') return 'self';
  if (MINORS.has(segment) || MINORS.has(who?.segment)) return 'minor';
  return 'familiar';
}

/** Parentesco que guarda la ficha (el mismo formato de antes: 'Paciente' cuando agenda para sí). */
const RELATION = { self: 'Paciente', minor: 'Mamá, papá o tutor', familiar: 'Familiar' };

const SUBMIT_LABEL = { book: 'Apartar cita', waitlist: 'Anotarme en la lista', contact: 'Enviar mis datos' };
const BUSY_LABEL = { book: 'Apartando…', waitlist: 'Enviando…', contact: 'Enviando…' };
const FORM_ID = 'bf-contacto';

function ContactQuestion({ head, question, value, onAnswer, answers, config, segment, intent, slot, busy }) {
  const mode = contactMode(config, answers, segment);
  const sede = getSede(config, slot?.sedeId || answers[RESERVED_KEYS.sede]);
  const fields = question.fields || ['name', 'whatsapp', 'patientName', 'privacy', 'marketing'];
  const [form, setForm] = useState(() => {
    const saved = { name: '', whatsapp: '', patientName: '', privacy: false, marketing: false, transfers: false, ...(value || {}) };
    // Si agendaba para sí mismo, el nombre del paciente es el suyo: el campo queda vacío.
    if (saved.relation === 'Paciente' || saved.patientName === saved.name) saved.patientName = '';
    return saved;
  });
  const [errors, setErrors] = useState({});
  // Al enviar con errores, el foco va al primer campo marcado (aria-invalid), sin sacudidas.
  const formRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (attempt) formRef.current?.querySelector('[aria-invalid="true"]')?.focus();
  }, [attempt]);
  const set = (key) => (v) => {
    setForm((f) => ({ ...f, [key]: v }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const askPatient = fields.includes('patientName') && mode !== 'self';
  const patientOptional = mode === 'paciente';
  const transfer = sede?.kind === 'aliada' && (config.legal?.transfers || []).some((t) => t.id === 'clinica');
  const how = intent || 'book';

  const submit = (e) => {
    e.preventDefault();
    if (busy) return;
    const found = validateContact(form, { requirePrivacy: fields.includes('privacy') });
    if (found.privacy) found.privacy = 'Para seguir, acepte el aviso de privacidad.';
    if (askPatient && !patientOptional && !String(form.patientName || '').trim()) found.patientName = 'Escriba el nombre del paciente.';
    const clean = Object.fromEntries(Object.entries(found).filter(([, v]) => v));
    setErrors(clean);
    if (Object.keys(clean).length) {
      setAttempt((n) => n + 1);
      return;
    }
    const name = form.name.trim();
    const patientName = askPatient ? String(form.patientName || '').trim() : '';
    const self = mode === 'self' || (patientOptional && !patientName);
    onAnswer({
      name,
      whatsapp: fmtPhone(phoneDigits(form.whatsapp)),
      relation: self ? 'Paciente' : RELATION[mode] || 'Familiar',
      patientName: self ? name : patientName,
      privacy: Boolean(form.privacy),
      marketing: Boolean(form.marketing),
      transfers: Boolean(form.transfers && transfer),
    });
  };

  return html`<${Pantalla}
    head=${head}
    bar=${html`<${AccionBar} label=${how === 'book' && slot ? 'Su horario' : ''} value=${how === 'book' && slot ? slotText(slot) : ''}>
      <${Boton} type="submit" form=${FORM_ID} busy=${busy}>${busy ? BUSY_LABEL[how] : SUBMIT_LABEL[how] || SUBMIT_LABEL.book}</${Boton}>
    </${AccionBar}>`}
  >
    <form class="bf-form" id=${FORM_ID} ref=${formRef} onSubmit=${submit} novalidate>
      <${Campo} id="bf-nombre" label="Su nombre" value=${form.name} onInput=${set('name')} error=${errors.name} autocomplete="name" required />
      ${fields.includes('whatsapp') &&
      html`<${Campo}
        id="bf-whatsapp"
        label="WhatsApp (10 dígitos)"
        type="tel"
        inputmode="tel"
        value=${form.whatsapp}
        onInput=${set('whatsapp')}
        error=${errors.whatsapp}
        autocomplete="tel-national"
        required
      />`}
      ${askPatient &&
      html`<${Campo}
        id="bf-paciente"
        label=${patientOptional ? 'Nombre del paciente (si no es usted)' : 'Nombre del paciente'}
        value=${form.patientName}
        onInput=${set('patientName')}
        error=${errors.patientName}
        required=${!patientOptional}
      />`}
      <div class="bf-casillas">
        ${fields.includes('privacy') &&
        html`<${Casilla} checked=${form.privacy} onChange=${set('privacy')} invalid=${Boolean(errors.privacy)} describedBy=${errors.privacy ? 'bf-privacidad-error' : undefined} required>
            Acepto el <a href=${privacyHref(config)} target="_blank" rel="noopener">aviso de privacidad<span class="sr-only"> (se abre en otra pestaña)</span></a>.
          </${Casilla}>
          ${errors.privacy && html`<p class="bf-error" id="bf-privacidad-error">${errors.privacy}</p>`}`}
        ${fields.includes('marketing') &&
        config.legal?.marketingConsentText &&
        html`<${Casilla} checked=${form.marketing} onChange=${set('marketing')}>Avisarme de nuevas fechas.</${Casilla}>`}
        ${transfer &&
        html`<${Casilla} checked=${form.transfers} onChange=${set('transfers')}>
          ${how === 'book' ? `Compartir mi nombre, teléfono y horario con ${sede.name} para recibirme.` : `Compartir mi nombre y teléfono con ${sede.name} para avisarme.`}
        </${Casilla}>`}
      </div>
    </form>
  </${Pantalla}>`;
}
