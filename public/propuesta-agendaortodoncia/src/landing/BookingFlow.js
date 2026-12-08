// Flujo de agendado (#/agendar) en v2 (REDISENO.md §9, «Regla y bata»): una pregunta por pantalla, con el
// logotipo en el paso 1 y «← Atrás» desde el 2, «Paso N de M» y la regla de progreso. Consentimiento de salud antes
// de lo sensible; resultado por ruta (horario o una salida honesta); datos de contacto al final, que APARTAN la cita
// al enviarse (no hay pantalla extra), y la confirmación en marino. Guarda el avance parcial (borrador, sin datos de
// salud) en el navegador.
//
// Entrada: ?para=hijo|adolescente|yo|paciente|familiar · ?sede=<id|slug> · ?src=<fuente>
//          ?pagina=<slug de clínica> o ?ref=<slug de clínica> (CTA de la página de sede)
// Señales marcadas en la landing: NUNCA por la URL. Viven en sessionStorage (drIbarra.senales) y se precargan solo
//   tras el «Sí, autorizo» del consentimiento de salud (takeSignals las lee y las borra; con «Prefiero no» se descartan).
// Confirmación: ?listo=<leadId>
// Historial: cada pantalla es una entrada del navegador (?paso=<clave de la pregunta> | caso-N | resultado | revision).
//   Las preguntas sensibles van como caso-N: la URL no dice de qué trata. Atrás del navegador o de Android regresa a
//   la pantalla anterior sin perder respuestas; el botón Atrás del flujo usa el mismo historial. Al recargar se retoma
//   el paso de la URL con el borrador guardado (si ese paso todavía aplica). El router no cambia: solo se agrega ?paso=.
// WhatsApp: ninguna pantalla antes de la confirmación lo abre sola ni lo pone como acción principal; en las salidas
//   que no agendan va como enlace secundario. En la confirmación, «Confirmar por WhatsApp» con la cita ya guardada.
// Movimiento: StepTransition (solo entrada, fundido corto con 8 px en el sentido del avance; nada con movimiento
//   reducido), filas que se invierten en 200 ms y la regla que avanza en 300 ms.
import { html, useEffect, useMemo, useRef, useState } from '../vendor.js';
import { ensureStylesheet } from '../ui/index.js';
import { StepTransition } from '../ui/motion-flow.js';
import { navigate, href, parseHash } from '../router.js';
import { createLead, createAppointment, updateLead, getState, selectLead, onDemoReset } from '../store.js';
import {
  evaluateLead, visibleQuestions, isVisited, pruneAnswers, questionByKey, getSede, isSlotAvailable, slotsFor, digitsOnly,
  normalizeText, RESERVED_KEYS,
} from '../engine/index.js';
import { useLiveData, useFocusOnChange } from './hooks.js';
import {
  findSede, resolveSource, sourceParams, whatsappHref, loadDraft, saveDraft, clearDraft, nonSensitiveAnswers, takeSignals, track,
} from './lib.js';
import { QuestionStep } from './flow-questions.js';
import { ResultStep, resultModel } from './flow-result.js';
import { ReviewStep, reviewHeading, Confirmation } from './flow-finish.js';
import { deriveView, stepKey, stateForStep, stepProgress } from './flow-nav.js';
import { questionCopyV2 } from './flow-copy.js';
import { Marca, ReglaProgreso, LegalLine, Flecha, Enlace } from './flow-ui.js';

// Hoja propia del flujo (flow.css, v2): todo va bajo la clase raíz .bf, con tokens propios. No depende de
// landing.css ni del tema de la app (claro u oscuro): la landing, las páginas de sede, la app y el bot no cambian.
ensureStylesheet('bf-flow-styles', new URL('./flow.css', import.meta.url).href);
// Al reiniciar los datos (aquí o en otra pestaña) se borra el avance guardado, también la copia en memoria.
onDemoReset(clearDraft);

const FLOW_PATH = '/agendar';
// Parámetros que definen el flujo (si cambian, es otro flujo). ?paso= solo dice en qué pantalla va. ?vista=previa
// (vista previa del doctor) también viaja en cada paso: si no, las clínicas por confirmar desaparecían tras el primero.
const ENTRY_PARAMS = ['para', 'sede', 'src', 'origen', 'pagina', 'ref', 'vista'];

const entryParamsOf = (query = {}) => Object.fromEntries(ENTRY_PARAMS.filter((k) => query[k]).map((k) => [k, query[k]]));
/** Para la fuente: ?ref= de la página de sede cuenta como ?pagina= (la clínica de la que viene). */
const sourceQueryOf = (entryQuery) => ({ ...entryQuery, pagina: entryQuery.pagina || entryQuery.ref });

export default function BookingFlow({ query = {} }) {
  if (query.listo) return html`<${ConfirmationPage} leadId=${query.listo} />`;
  const key = ENTRY_PARAMS.map((k) => query[k] || '').join('|');
  return html`<${Flow} key=${key} query=${query} />`;
}

/** Señales de la landing (takeSignals) que existen como opción de la pregunta de señales (sin las exclusivas). */
function signalsPreset(config, list) {
  const q = questionByKey(config, 'ninos_senales');
  if (!q || !list?.length) return {};
  const valid = list.filter((id) => q.options.some((o) => o.id === id && !o.exclusive));
  return valid.length ? { ninos_senales: valid } : {};
}

// ---------------------------------------------------------------------------
// Entrada: respuestas precargadas desde la URL y borrador

const PARA_ALIASES = { hija: 'hijo', nino: 'hijo', nina: 'hijo', ninos: 'hijo', teen: 'adolescente', adulto: 'yo', mi: 'yo' };

function entryAnswers(config, query, source, preview = false) {
  const out = {};
  const raw = String(query.para || '').toLowerCase();
  const para = PARA_ALIASES[raw] || raw;
  if (para && questionByKey(config, 'para_quien')?.options?.some((o) => o.id === para)) out.para_quien = para;
  const sede = findSede(config, query.sede) || source.pageSede;
  // Una clínica por confirmar no se publica (§4.2-5): ?sede= no la preselecciona fuera de la vista previa.
  if (sede && (!sede.toConfirm || preview)) out.sede = sede.id;
  if (source.fuente) out.fuente = source.fuente;
  return out;
}

const EMPTY = { stage: 'perfil', cursor: null, mode: null, from: null, intent: null, slot: null, note: '', touched: false, restored: false, leadId: null };

/** Estado inicial: entrada de la URL y, si es compatible, el borrador guardado. */
function initialState(config, entry, { useDraft = true } = {}) {
  const fresh = { ...EMPTY, answers: pruneAnswers(config, entry) };
  const draft = useDraft ? loadDraft() : null;
  if (!draft?.touched || !draft.answers) return fresh;
  const compatible = ['para_quien', 'sede'].every((k) => !(k in entry) || draft.answers[k] === entry[k]);
  if (!compatible) return fresh;
  let { slot, stage, intent } = draft;
  const answers = pruneAnswers(config, { ...draft.answers, ...entry });
  let slotExpired = false;
  if (slot) {
    const evaluation = evaluateLead(config, answers, { completed: true, slotChosen: true, appointments: getState().appointments });
    const priority = Boolean(evaluation.route.action.priority || evaluation.score.tier === 'prioridad');
    const ok = isSlotAvailable(config, getState().appointments, { sedeId: slot.sedeId, typeId: slot.typeId, start: slot.start, priority });
    if (!ok) {
      slot = null;
      slotExpired = true;
      if (intent === 'book') {
        intent = null;
        stage = 'perfil';
      }
    }
  }
  return {
    ...fresh,
    answers,
    stage: stage === 'cierre' && intent ? 'cierre' : 'perfil',
    intent: intent || null,
    slot,
    note: draft.note || '',
    leadId: draft.leadId || null,
    touched: true,
    restored: true,
    slotExpired,
  };
}

/**
 * Arranque: borrador + el paso de la URL (?paso=) si todavía aplica (al recargar se retoma esa pantalla).
 * stale: la URL trae un paso que ya no existe y no hay borrador (entrada de un agendado anterior, p. ej. al tocar
 * Atrás desde la confirmación): el historial se regresa al inicio del flujo.
 */
function bootState(config, entry, paso) {
  const base = initialState(config, entry);
  const at = paso ? stateForStep(config, base, paso) : null;
  return { state: at || base, stale: Boolean(paso) && !at && !base.restored };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// ---------------------------------------------------------------------------
// Historial del navegador (una entrada por pantalla). history.state = { bfDepth }: cuántas pantallas del flujo
// hay antes de esta entrada. Se conserva al recargar, así que Atrás sigue funcionando después de recargar.

function historyDepth() {
  try {
    const value = history.state?.bfDepth;
    return Number.isInteger(value) && value >= 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeHistory(kind, depth, url) {
  try {
    if (kind === 'push') history.pushState({ bfDepth: depth }, '', url);
    else history.replaceState({ bfDepth: depth }, '', url);
    return true;
  } catch {
    return false; // historial no disponible: el flujo sigue con su botón Atrás
  }
}

// ---------------------------------------------------------------------------
// Flujo

function Flow({ query }) {
  const { config, appointments, now } = useLiveData();
  // Los parámetros de entrada no cambian dentro de un flujo: BookingFlow lo monta de nuevo si cambian.
  const [entryQuery] = useState(() => entryParamsOf(query));
  const source = useMemo(() => resolveSource(config, sourceQueryOf(entryQuery)), [config, entryQuery]);
  // ?vista=previa (desde la app del doctor): también muestra las clínicas por confirmar.
  const preview = entryQuery.vista === 'previa';
  const entry = useMemo(() => entryAnswers(config, entryQuery, source, preview), [config, entryQuery, source, preview]);
  const [boot] = useState(() => bootState(config, entry, query.paso));
  const [state, setState] = useState(boot.state);
  // Señales de la landing: solo si ya hay consentimiento de salud (al retomar); si no, se toman tras el «sí».
  const [preset, setPreset] = useState(() =>
    boot.state.answers?.[RESERVED_KEYS.healthConsent] === true ? signalsPreset(config, takeSignals()) : {},
  );
  // Horario que se ocupó al apartar y aviso en línea de la pantalla de horario (sin toasts).
  const [taken, setTaken] = useState(null);
  const [notice, setNotice] = useState(() =>
    boot.state.slotExpired ? 'El horario que había elegido ya no está disponible. Elija otro, por favor.' : '',
  );
  const [busy, setBusy] = useState(false);
  const committing = useRef(false);

  const { answers } = state;
  const d = deriveView(config, state);
  const paso = stepKey(d);
  const evaluation = useMemo(
    () => evaluateLead(config, answers, { completed: true, slotChosen: true, now, appointments }),
    [config, answers, now, appointments],
  );
  const priority = Boolean(evaluation.route.action.priority || evaluation.score.tier === 'prioridad');
  const sede = getSede(config, answers.sede);

  // Referencias para los manejadores del historial (se registran una sola vez).
  const stateRef = useRef(state);
  stateRef.current = state;
  const configRef = useRef(config);
  configRef.current = config;
  const pasoRef = useRef(paso);
  pasoRef.current = paso;
  // Cómo se llegó a la pantalla siguiente: 'push' (avanzar: entrada nueva), 'replace' (corrige la actual) o
  // 'pop' (Atrás/Adelante del navegador: la URL ya está bien).
  const navKind = useRef('replace');
  const depth = useRef(0);
  // Sentido de la entrada de la pantalla siguiente (StepTransition): 'fwd' al avanzar, 'back' con Atrás.
  const dir = useRef('none');
  const stepUrl = (key) => href(FLOW_PATH, { ...entryQuery, paso: key });

  // Guardado parcial en este dispositivo: solo respuestas no sensibles (las de salud nunca se guardan).
  useEffect(() => {
    if (!state.touched) return;
    saveDraft({
      answers: nonSensitiveAnswers(config, state.answers),
      stage: state.stage,
      intent: state.intent,
      slot: state.slot,
      note: state.note,
      leadId: state.leadId,
      touched: true,
    });
  }, [state.answers, state.stage, state.intent, state.slot, state.note, state.leadId, state.touched]);

  // Cada pantalla empieza arriba y con el foco en su título.
  const titleRef = useFocusOnChange(paso);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [paso]);

  // Eventos: sin nombre, teléfono, texto libre ni respuestas; las pantallas sensibles van como caso-N.
  useEffect(() => {
    track('flow_start', { retomado: Boolean(boot.state.restored) });
  }, []);
  useEffect(() => {
    track('step_view', { paso });
    if (paso === 'resultado') track('result_view', {});
  }, [paso]);

  // ---- Historial del navegador

  useEffect(() => {
    const startDepth = historyDepth();
    if (boot.stale && startDepth > 0) {
      // Entrada de un agendado que ya terminó (o se borró): se vuelve a la primera pantalla del flujo.
      depth.current = 0;
      try {
        history.go(-startDepth);
      } catch {
        writeHistory('replace', 0, stepUrl(pasoRef.current));
      }
    } else {
      depth.current = startDepth;
      writeHistory('replace', startDepth, stepUrl(pasoRef.current));
    }

    const onPop = (event) => {
      const loc = parseHash();
      if (loc.segments[0] !== 'agendar' || loc.query.listo) return;
      // Otro flujo (otros parámetros de entrada): BookingFlow lo monta de nuevo.
      if (ENTRY_PARAMS.some((k) => (loc.query[k] || '') !== (entryQuery[k] || ''))) return;
      const value = event.state?.bfDepth;
      const nextDepth = Number.isInteger(value) && value >= 0 ? value : 0;
      dir.current = nextDepth < depth.current ? 'back' : 'fwd';
      depth.current = nextDepth;
      setTaken(null);
      setNotice('');
      const cfg = configRef.current;
      const current = stateRef.current;
      const target = stateForStep(cfg, current, loc.query.paso);
      const currentKey = stepKey(deriveView(cfg, current));
      if (target) {
        if (stepKey(deriveView(cfg, target)) !== currentKey) navKind.current = 'pop';
        setState({ ...target, restored: false });
      } else {
        // Esa pantalla ya no aplica (cambió una respuesta anterior): se queda en la vigente y se corrige la URL.
        writeHistory('replace', depth.current, stepUrl(currentKey));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Al cambiar de pantalla: entrada nueva si se avanzó; si no, se corrige la actual.
  const firstScreen = useRef(true);
  useEffect(() => {
    if (firstScreen.current) {
      firstScreen.current = false;
      return;
    }
    const kind = navKind.current;
    navKind.current = 'replace';
    if (kind === 'pop') return;
    if (kind === 'push') depth.current += 1;
    writeHistory(kind, depth.current, stepUrl(paso));
  }, [paso]);
  // Una acción que no cambió de pantalla (p. ej., otra sede con el mismo resultado) no marca la siguiente.
  useEffect(() => {
    navKind.current = 'replace';
  });

  // WhatsApp (opción secundaria de las salidas) con fuente y lo mínimo del perfil (nunca datos de salud).
  const waHref = useMemo(() => {
    const who = questionByKey(config, 'para_quien')?.options?.find((o) => o.id === answers.para_quien);
    const extra = [who ? `Es para: ${who.label}` : '', answers.edad ? `${answers.edad} años` : ''].filter(Boolean).join(', ');
    return whatsappHref(config, { sede, sourceLabel: source.label, extra: extra ? `${extra}.` : '' });
  }, [config, answers.para_quien, answers.edad, sede, source.label]);

  const exit = () => {
    const page = source.pageSede;
    if (page) navigate(`/sede/${page.slug || page.id}`, { query: { src: entryQuery.src || entryQuery.origen } });
    else navigate('/', { query: sourceParams(entryQuery) });
  };

  /** Vuelve a empezar: borra el avance y regresa el historial al inicio del flujo (Atrás ya no lleva a lo borrado). */
  const restartWith = (cfg) => {
    clearDraft();
    setTaken(null);
    setNotice('');
    setPreset({});
    dir.current = 'back';
    const fresh = initialState(cfg, entryAnswers(cfg, entryQuery, resolveSource(cfg, sourceQueryOf(entryQuery)), preview), { useDraft: false });
    const steps = depth.current;
    const changes = stepKey(deriveView(cfg, fresh)) !== stepKey(deriveView(cfg, stateRef.current));
    if (steps > 0) {
      depth.current = 0;
      navKind.current = changes ? 'pop' : 'replace';
      setState(fresh);
      try {
        history.go(-steps);
      } catch {
        /* sin historial */
      }
    } else {
      navKind.current = 'replace';
      setState(fresh);
    }
  };
  const restart = () => restartWith(config);
  // Si se reinician los datos (aquí o en otra pestaña), el flujo abierto vuelve al inicio con la configuración nueva.
  useEffect(() => onDemoReset(() => setTimeout(() => restartWith(getState().config), 0)), []);

  // ---- Acciones (las que avanzan agregan una entrada al historial)

  const forward = () => {
    navKind.current = 'push';
    dir.current = 'fwd';
    setTaken(null);
    setNotice('');
  };

  const answer = (value) => {
    if (committing.current) return;
    const q = d.current;
    const key = q?.key;
    const skipped = value === '' && q && !q.required;
    if (key === RESERVED_KEYS.healthConsent) {
      if (value === true) {
        // Tras el sí: se precargan las señales marcadas en la landing y se borran de sessionStorage.
        setPreset(signalsPreset(config, takeSignals()));
        track('consent_given', {});
      } else {
        // «Prefiero no»: se descartan las señales y se borra cualquier avance guardado antes de seguir.
        takeSignals();
        setPreset({});
        clearDraft();
      }
    }
    track(skipped ? 'step_skipped' : 'step_answered', { paso });
    // Datos de contacto, última pantalla del cierre: se aparta (o se envía) en el acto, sin pantalla extra.
    if (q?.type === 'contact' && d.stage === 'cierre' && state.intent) {
      const nextAnswers = pruneAnswers(config, { ...state.answers, [key]: value });
      const cierre = visibleQuestions(config, nextAnswers, 'web', 'cierre');
      if (cierre.every((x) => isVisited(x, nextAnswers))) return commit(nextAnswers);
    }
    forward();
    setState((s) => {
      const v = deriveView(config, s);
      const k = v.current?.key;
      if (!k) return s;
      const nextAnswers = pruneAnswers(config, { ...s.answers, [k]: value });
      const next = { ...s, answers: nextAnswers, stage: v.stage, cursor: null, mode: null, touched: true, restored: false };
      const changed = !same(s.answers[k], value);
      if (v.stage === 'perfil' && changed) {
        next.slot = null;
        next.intent = null;
      }
      // «Cambiar» desde la revisión sin cambiar nada: se regresa a la revisión.
      if (s.mode === 'edit' && s.from === 'review' && s.intent && !changed) next.stage = 'cierre';
      // Al volver atrás, se avanza en orden por las ya contestadas (desde «Cambiar» se vuelve directo).
      if (s.cursor && s.mode === 'back') {
        const list = visibleQuestions(config, nextAnswers, 'web', v.stage);
        const following = list[list.findIndex((x) => x.key === k) + 1];
        if (following && isVisited(following, nextAnswers)) {
          next.cursor = following.key;
          next.mode = 'back';
        }
      }
      return next;
    });
  };

  /** Atrás dentro del flujo, sin historial (p. ej., se abrió el enlace de un paso en una pestaña nueva). */
  const back = () => {
    navKind.current = 'replace';
    dir.current = 'back';
    setTaken(null);
    setNotice('');
    if (d.view === 'question') {
      if (d.index > 0) return setState((s) => ({ ...s, cursor: d.list[d.index - 1].key, mode: 'back' }));
      if (d.stage === 'cierre') return setState((s) => ({ ...s, stage: 'perfil', cursor: null, mode: null }));
      return exit();
    }
    const last = d.list[d.list.length - 1];
    if (!last) return d.view === 'review' ? setState((s) => ({ ...s, stage: 'perfil', cursor: null })) : exit();
    return setState((s) => ({ ...s, cursor: last.key, mode: 'back' }));
  };
  // Botón Atrás del flujo: si hay pantallas del flujo en el historial, usa el del navegador (quedan en sincronía).
  const goBack = () => {
    track('flow_back', { paso });
    if (depth.current > 0) {
      try {
        history.back();
        return;
      } catch {
        /* sin historial: Atrás interno */
      }
    }
    back();
  };

  const edit = (key) => {
    forward();
    if (key === 'horario') return setState((s) => ({ ...s, stage: 'perfil', cursor: null, mode: null }));
    const inCierre = visibleQuestions(config, answers, 'web', 'cierre').some((q) => q.key === key);
    const from = d.view;
    return setState((s) => ({ ...s, stage: inCierre && s.intent ? 'cierre' : 'perfil', cursor: key, mode: 'edit', from }));
  };

  const slotStillFree = (slot) =>
    Boolean(slot) &&
    isSlotAvailable(config, getState().appointments, { sedeId: slot.sedeId, typeId: slot.typeId, start: slot.start, priority, now: new Date() });

  /** El siguiente horario libre más próximo de la misma sede y tipo (para ofrecerlo si el elegido se ocupó). */
  const nextFreeSlot = (slot) => {
    if (!slot) return null;
    const list = slotsFor(config, getState().appointments, { sedeId: slot.sedeId, typeId: slot.typeId, priority, now: new Date(), days: 42 });
    return list.find((s) => s.start !== slot.start) || null;
  };
  /** Se ocupó el horario al apartar: se queda en la revisión, lo dice y ofrece el siguiente (sin perder lo demás). */
  const slotTaken = (slot, patch = {}) => {
    setTaken({ next: nextFreeSlot(slot) });
    setState((s) => ({ ...s, ...patch, slot: null }));
  };
  const retake = (slot) => {
    if (!slotStillFree(slot)) return slotTaken(slot);
    setTaken(null);
    return setState((s) => ({ ...s, slot, touched: true }));
  };

  const actions = {
    selectSlot: (slot) => {
      setNotice('');
      setState((s) => ({ ...s, slot, touched: true }));
    },
    book: (slot) => {
      if (!slotStillFree(slot)) {
        setNotice('Ese horario se acaba de ocupar. Elija otro, por favor.');
        return setState((s) => ({ ...s, slot: null }));
      }
      forward();
      return setState((s) => ({ ...s, slot, intent: 'book', stage: 'cierre', cursor: null, mode: null, touched: true }));
    },
    contact: (note) => {
      forward();
      setState((s) => ({
        ...s,
        intent: 'contact',
        stage: 'cierre',
        slot: null,
        note: typeof note === 'string' ? note : s.note,
        cursor: null,
        mode: null,
        touched: true,
      }));
    },
    waitlist: () => {
      forward();
      setState((s) => ({
        ...s,
        intent: 'waitlist',
        stage: 'cierre',
        slot: null,
        note: sede ? `Lista de espera de ${sede.name}.` : s.note,
        cursor: null,
        mode: null,
        touched: true,
      }));
    },
    switchSede: (id, note) => {
      forward();
      setState((s) => ({
        ...s,
        answers: pruneAnswers(config, { ...s.answers, sede: id }),
        stage: 'perfil',
        intent: null,
        slot: null,
        note: note || s.note,
        cursor: null,
        mode: null,
        touched: true,
      }));
    },
    edit,
  };

  // ---- Compromiso: crea el lead (y la cita) en el store

  const finish = (leadId) => {
    clearDraft();
    navigate('/agendar', { query: { listo: leadId }, replace: true });
  };
  const release = () => {
    committing.current = false;
    setBusy(false);
  };

  /**
   * Aparta la cita (o guarda los datos). override: las respuestas con el contacto recién capturado (se aparta al
   * enviar el formulario, sin pantalla de revisión). Si el horario se ocupó, se pasa a la revisión con el aviso.
   */
  const commit = (override) => {
    if (committing.current) return;
    committing.current = true;
    setBusy(true);
    const answers = override || state.answers;
    const { intent, slot, note } = state;
    const isBook = intent === 'book';
    // Con override, la revisión de respaldo es una pantalla nueva (entrada nueva del historial).
    const keep = override ? { answers, stage: 'cierre', cursor: null, mode: null, touched: true, restored: false } : {};
    const fail = (patch) => {
      if (override) forward();
      slotTaken(slot, { ...keep, ...patch });
      release();
    };

    if (isBook && !slotStillFree(slot)) return fail({});

    // Si un intento anterior ya creó el lead (y falló la cita), se reutiliza con las respuestas actuales: nunca se
    // duplica. Se busca por id (guardado en el borrador) o por el mismo WhatsApp entre los leads web sin cita.
    const phone = digitsOnly(answers[RESERVED_KEYS.contact]?.whatsapp).slice(-10);
    const patientName = normalizeText(answers[RESERVED_KEYS.contact]?.patientName || '').trim();
    const byPhone = phone
      ? getState().leads.find(
          (l) =>
            l.channel === 'web' &&
            !l.appointmentId &&
            ['nuevo', 'nutrir', 'observacion'].includes(l.status) &&
            digitsOnly(l.contact?.whatsapp).slice(-10) === phone &&
            normalizeText(l.patient?.name || '').trim() === patientName,
        )
      : null;
    const previous = (state.leadId ? selectLead(getState(), state.leadId) : null) || byPhone;
    const existing = previous
      ? updateLead(
          previous.id,
          { answers, ctx: { ...(previous.ctx || {}), completed: true, slotChosen: isBook }, notes: note || previous.notes || '' },
          { rescore: true, note: 'Retomó el agendado en la página' },
        )
      : null;
    const lead =
      existing ||
      createLead({
        answers,
        channel: 'web',
        source: source.leadSource || undefined,
        ctx: { completed: true, slotChosen: isBook },
        notes: note || '',
        flags: intent === 'waitlist' ? { waitlist: true } : undefined,
        // Respuesta automática inmediata (confirmación o aviso de lista de espera); el contacto lo atiende una persona.
        firstResponseSec: intent === 'contact' ? null : 2,
      });

    if (!isBook) return finish(lead.id);

    const result = createAppointment({ leadId: lead.id, sedeId: slot.sedeId, typeId: slot.typeId, start: slot.start, priority });
    if (!result.ok) return fail({ leadId: lead.id });
    // Días entre agendar y la cita (solo el número).
    const days = Math.max(0, Math.round((new Date(slot.start).getTime() - Date.now()) / 86400000));
    track('lead_days', { dias: days });
    return finish(lead.id);
  };

  // ---- Pantalla

  // «Paso N de M» y la regla. Al avanzar, la regla nunca retrocede (aunque aparezcan preguntas nuevas).
  const progress = stepProgress(config, state, d);
  const rawFraction = progress.current / progress.total;
  const ratchet = useRef(0);
  const fraction = navKind.current === 'push' ? Math.max(rawFraction, ratchet.current) : rawFraction;
  ratchet.current = fraction;
  const firstStep = d.view === 'question' && d.stage === 'perfil' && d.index === 0;

  const resultView = d.view === 'result';
  const model = useMemo(
    () => (resultView ? resultModel({ config, appointments, now, answers, evaluation, priority }) : null),
    [resultView, config, appointments, now, answers, evaluation, priority],
  );

  let heading;
  let body;
  if (d.view === 'question') {
    const q = d.current;
    heading = questionCopyV2(q, answers, config, state.intent || 'book');
  } else if (resultView) {
    heading = { title: model.title, text: model.text };
  } else {
    heading = reviewHeading(state.intent, evaluation);
  }
  const head = html`<h1 class="bf-h2" id="bf-step-title" tabindex="-1" ref=${titleRef}>${heading.title}</h1>
    ${heading.text && html`<p class="bf-cuerpo bf-gris bf-ayuda">${heading.text}</p>`}`;

  if (d.view === 'question') {
    const q = d.current;
    body = html`<${QuestionStep}
      key=${q.key}
      head=${head}
      question=${q}
      value=${answers[q.key] ?? (answers[RESERVED_KEYS.healthConsent] === true ? preset[q.key] : undefined)}
      answers=${answers}
      config=${config}
      appointments=${appointments}
      now=${now}
      segment=${evaluation.segment}
      intent=${state.intent}
      preview=${preview}
      slot=${state.slot}
      busy=${busy}
      onAnswer=${answer}
    />`;
  } else if (resultView) {
    body = html`<${ResultStep}
      head=${head}
      model=${model}
      config=${config}
      appointments=${appointments}
      now=${now}
      answers=${answers}
      evaluation=${evaluation}
      slot=${state.slot}
      notice=${notice}
      waHref=${waHref}
      actions=${actions}
    />`;
  } else {
    body = html`<${ReviewStep}
      head=${head}
      config=${config}
      now=${now}
      answers=${answers}
      evaluation=${evaluation}
      intent=${state.intent}
      slot=${state.slot}
      note=${state.note}
      busy=${busy}
      onCommit=${() => commit()}
      onEdit=${edit}
      taken=${taken}
      onRetake=${retake}
    />`;
  }

  // document.title por paso: la pregunta (si no es sensible), «Su caso», el resultado o «Revisión».
  const site = config.doctor?.displayName || 'Dr. Jesús Ibarra';
  const stepTitle = d.view === 'question' ? (d.current?.sensitive ? 'Su caso' : heading.title) : resultView ? heading.title : 'Revisión';
  const pageTitle = `${stepTitle} · Agendar valoración · ${site}`;
  useEffect(() => {
    document.title = pageTitle;
    // main.js fija el título de la ruta en un efecto del padre (corre después): se vuelve a aplicar.
    const id = setTimeout(() => {
      document.title = pageTitle;
    }, 0);
    return () => clearTimeout(id);
  }, [pageTitle]);

  return html`<div class="bf" data-paso=${paso}>
    <header class="bf-barra">
      <div class="bf-ancho bf-barra__fila">
        ${firstStep
          ? html`<${Marca} config=${config} />`
          : html`<button type="button" class="bf-atras" onClick=${goBack}><${Flecha} />Atrás</button>`}
        <span class="bf-etiqueta bf-gris" aria-hidden="true">Paso ${progress.current} de ${progress.total}</span>
      </div>
      <${ReglaProgreso} current=${progress.current} total=${progress.total} fraction=${fraction} />
    </header>

    <main class="bf-main" id="contenido">
      ${state.restored &&
      html`<p class="bf-col bf-etiqueta bf-gris bf-retomado" role="status">
        Retomamos donde se quedó · <${Enlace} onClick=${restart}>Empezar de nuevo</${Enlace}>
      </p>`}
      <${StepTransition} stepKey=${paso} dir=${dir.current} class="bf-stage">${body}</${StepTransition}>
    </main>

    <${LegalLine} config=${config} />
  </div>`;
}

// ---------------------------------------------------------------------------
// Confirmación

function ConfirmationPage({ leadId }) {
  const { config } = useLiveData();
  useEffect(() => {
    const text = `Confirmación · Agendar valoración · ${config.doctor?.displayName || 'Dr. Jesús Ibarra'}`;
    document.title = text;
    const id = setTimeout(() => {
      document.title = text;
    }, 0);
    return () => clearTimeout(id);
  }, [leadId]);
  return html`<${Confirmation} leadId=${leadId} />`;
}
