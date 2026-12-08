// Configuración inicial y datos de demostración.
// Contenido derivado de investigacion/10-sintesis-investigacion.md (§3, §4.3, §5, §6).
// - Precios: EJEMPLOS editables (el doctor debe confirmarlos).
// - Cédulas: "Pendiente de capturar" (no se inventan números).
// - Días de visita y citas demo: RELATIVOS a la fecha de carga, para que la demo nunca muestre fechas pasadas.
// - Score y ruta de los leads demo los calcula el propio motor.
// Puro: sin DOM ni vendor (lo importan los tests en Node).
import {
  toISODate, addDays, addMinutes, atTime, upcomingWeekdays, previousWeekday, startOfDay, daysBetween,
  slotsFor, defaultTypeId, buildLead, buildAppointment, rescoreLead, nextMaxStage,
  APPOINTMENT_TO_LEAD_STATUS, initialLeadStatus, uid, clone, botMenuAction, RESERVED_PHASE,
} from './engine/index.js';

export const SEED_VERSION = 11;
const PENDING = 'Pendiente de capturar';
// Separa párrafos en textos largos (el bot manda cada párrafo del aviso de privacidad en su propio globo).
const PARAGRAPH = String.fromCharCode(10, 10);

// ---------------------------------------------------------------------------
// Helpers de contenido

const opt = (id, label, extra = {}) => ({ id, label, icon: '', hint: '', tags: [], points: {}, ...extra });
const mapsUrl = (address) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
const isSegment = (...segments) => ({ q: 'segment', op: 'in', value: segments });

// Urgencia (R1) y odontología general sin motivo ortodóntico (R3) salen del perfilado en cuanto se detectan:
// no se le pregunta a alguien con dolor por su forma de pago. Las preguntas de perfil siguientes llevan esta condición.
const STILL_PROFILING = {
  all: [
    { q: '*', op: 'ntag', value: 'urgencia' },
    { any: [{ q: '*', op: 'ntag', value: 'general' }, { q: '*', op: 'tag', value: 'orto' }] },
  ],
};
const whileProfiling = (condition) => (condition ? { all: [condition, STILL_PROFILING] } : STILL_PROFILING);

// ---------------------------------------------------------------------------
// Preguntas (síntesis §5.2). Mismas en landing (pasos) y bot (botones/listas).

function buildQuestions() {
  return [
    {
      id: 'q_para_quien', key: 'para_quien', order: 10, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Para quién', text: '¿Para quién es la valoración?', help: 'Así le mostramos la información que le sirve.',
      required: true, sensitive: false, showIf: null,
      options: [
        opt('hijo', 'Mi hijo o hija (hasta 11 años)', { icon: 'child', segment: 'nino', tags: ['tutor'] }),
        opt('adolescente', 'Mi hijo o hija adolescente (12 a 17)', { icon: 'teen', segment: 'adolescente', tags: ['tutor'] }),
        opt('yo', 'Para mí', { icon: 'adult', segment: 'adulto', points: { decisor: 10 } }),
        opt('paciente', 'Ya soy paciente del doctor', { icon: 'patient', segment: 'paciente', tags: ['paciente'] }),
        opt('familiar', 'Otro familiar', { icon: 'family', segment: null }),
      ],
    },
    {
      id: 'q_edad', key: 'edad', order: 20, phase: 'perfil', type: 'number', channel: 'both', unit: 'años', min: 1, max: 99,
      short: 'Edad', text: '¿Qué edad tiene el paciente?', help: 'Años cumplidos. La edad cambia lo que conviene revisar.',
      // Texto según para quién es la valoración (gana la primera que coincide; si ninguna, `text`).
      textVariants: [
        { when: { q: 'para_quien', op: 'eq', value: 'yo' }, text: '¿Qué edad tiene?' },
        { when: { q: 'para_quien', op: 'eq', value: 'familiar' }, text: '¿Qué edad tiene su familiar?' },
        { when: { q: 'para_quien', op: 'in', value: ['hijo', 'adolescente'] }, text: '¿Qué edad tiene su hijo o hija?' },
      ],
      required: true, sensitive: false, showIf: { q: 'para_quien', op: 'neq', value: 'paciente' }, options: [],
    },
    {
      id: 'q_sede', key: 'sede', order: 30, phase: 'perfil', type: 'sede', channel: 'both',
      short: 'Sede', text: '¿Dónde le queda mejor?', help: 'Le mostramos la próxima fecha real de cada lugar.',
      required: true, sensitive: false, showIf: null,
      options: [opt('otra_ciudad', 'Otra ciudad o estado', { icon: 'route', tags: ['fuera_zona'], points: { logistics: 4 } })],
    },
    {
      id: 'q_consent_salud', key: 'consent_salud', order: 40, phase: 'perfil', type: 'consent', channel: 'both',
      short: 'Consentimiento de salud',
      text: 'Antes de seguir: ¿nos autoriza a usar lo que nos cuente sobre la salud dental del paciente?',
      help: 'Es un dato sensible. Solo lo usamos para preparar la valoración. Si prefiere no compartirlo, puede agendar igual.',
      textVariants: [
        { when: { q: 'para_quien', op: 'eq', value: 'yo' }, text: 'Antes de seguir: ¿nos autoriza a usar lo que nos cuente sobre su salud dental?' },
      ],
      required: true, sensitive: false, showIf: null, options: [],
    },
    // Niño 6-11 y menores de 6 (contesta la madre o el padre)
    {
      id: 'q_n1', key: 'ninos_senales', role: 'motivo', order: 50, phase: 'perfil', type: 'multi', channel: 'both',
      short: 'Qué ha notado', text: '¿Qué ha notado en la boca de su hijo/a?', help: 'Puede marcar varias. Esto orienta, no diagnostica.',
      required: true, sensitive: true, showIf: isSegment('nino', 'menor6'),
      options: [
        opt('encimados', 'Dientes encimados o sin espacio', { tags: ['orto'], points: { clinical: 15 } }),
        opt('mordida_cruzada', 'Mordida cruzada', { hint: 'Al morder, algunos dientes de abajo quedan por fuera de los de arriba.', tags: ['orto', 'alta_evidencia'], points: { clinical: 25 } }),
        opt('mordida_abierta', 'Mordida abierta', { hint: 'Al morder, los dientes de adelante no se tocan.', tags: ['orto'], points: { clinical: 15 } }),
        opt('salidos', 'Dientes de adelante muy salidos', { tags: ['orto'], points: { clinical: 15 } }),
        opt('menton', 'Mentón o mandíbula hacia adelante', { tags: ['orto', 'alta_evidencia'], points: { clinical: 25 } }),
        opt('respira_boca', 'Respira por la boca o ronca', { tags: ['orto', 'alta_evidencia'], points: { clinical: 25 } }),
        opt('dedo', 'Se chupa el dedo o usa chupón', { tags: ['orto', 'habito'], points: { clinical: 15 } }),
        opt('perdio_dientes', 'Perdió dientes de leche muy pronto o muy tarde', { tags: ['orto', 'alta_evidencia'], points: { clinical: 25 } }),
        opt('mandibula', 'Le duele o le truena la mandíbula', { tags: ['orto', 'alta_evidencia', 'atm'], points: { clinical: 25 } }),
        opt('golpe', 'Se golpeó los dientes hace poco y le duele', { tags: ['urgencia'] }),
        opt('caries', 'Caries o necesita limpieza', { tags: ['general'] }),
        opt('nada', 'Nada en especial, solo una revisión', { tags: ['solo_revision'], points: { clinical: 5 }, exclusive: true }),
      ],
    },
    {
      id: 'q_dedo', key: 'dedo_edad', order: 51, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Hábito de dedo o chupón', text: 'Sobre el dedo o el chupón: ¿hasta cuándo lo ha hecho?', help: '',
      required: true, sensitive: true, showIf: whileProfiling({ q: 'ninos_senales', op: 'in', value: ['dedo'] }),
      options: [
        opt('antes_4', 'Lo dejó antes de los 4 años'),
        opt('despues_4', 'Lo dejó después de los 4 años', { points: { clinical: 5 } }),
        opt('todavia', 'Todavía lo hace', { tags: ['habito_activo'], points: { clinical: 5 } }),
      ],
    },
    {
      id: 'q_ronca', key: 'ronca_pediatra', order: 52, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Revisión por respiración', text: '¿Lo ha revisado un pediatra u otorrino por la respiración o los ronquidos?',
      help: 'Opcional. A veces conviene revisarlo en equipo con el pediatra.',
      purpose: 'Saber si conviene coordinarse con el pediatra.',
      required: false, sensitive: true, showIf: whileProfiling({ q: 'ninos_senales', op: 'in', value: ['respira_boca'] }),
      options: [opt('si', 'Sí, ya lo revisaron'), opt('no', 'Todavía no', { tags: ['derivar_otorrino'] })],
    },
    {
      id: 'q_n2', key: 'revisado_antes', order: 53, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Revisión previa', text: '¿Ya lo revisó un dentista u ortodoncista?', help: 'Opcional.',
      purpose: 'Saber si ya hay una recomendación previa.',
      required: false, sensitive: true, showIf: whileProfiling(isSegment('nino', 'menor6')),
      options: [
        opt('si_recomendaron', 'Sí, y me recomendaron ortodoncia', { tags: ['recomendado'], points: { clinical: 5 } }),
        opt('si_nada', 'Sí, sin nada especial'),
        opt('no', 'No, sería la primera vez'),
      ],
    },
    // Adolescente 12-17 (contesta el padre o la madre, con la voz del joven)
    {
      id: 'q_t1', key: 'teen_motivo', role: 'motivo', order: 60, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Motivo (adolescente)', text: '¿Cuál es el motivo principal?', help: 'Elija el que más se acerque.',
      required: true, sensitive: true, showIf: isSegment('adolescente'),
      options: [
        opt('estetica', 'Cómo se ven sus dientes', { tags: ['orto'], points: { clinical: 15 } }),
        opt('mordida', 'La mordida o cómo mastica', { tags: ['orto'], points: { clinical: 15 } }),
        opt('dolor', 'Le duele o le truena la mandíbula', { tags: ['orto', 'atm'], points: { clinical: 25 } }),
        opt('recomendado', 'Se lo recomendó su dentista', { tags: ['orto', 'recomendado'], points: { clinical: 15 } }),
        opt('segunda', 'Ya usó brackets o busca segunda opinión', { tags: ['orto', 'recaida'], points: { clinical: 15 } }),
        opt('urgente', 'Se golpeó o un aparato le lastima', { tags: ['urgencia'] }),
        opt('general', 'Caries, limpieza o una muela', { tags: ['general'] }),
      ],
    },
    {
      id: 'q_t2', key: 'teen_quiere', order: 61, phase: 'perfil', type: 'single', channel: 'both',
      short: '¿Quiere tratamiento?', text: '¿El adolescente quiere el tratamiento?', help: 'Su opinión cuenta: el tratamiento funciona mejor cuando colabora.',
      required: true, sensitive: false, showIf: whileProfiling(isSegment('adolescente')),
      options: [opt('si', 'Sí, lo quiere'), opt('no_se', 'No lo sé'), opt('no_mucho', 'No mucho', { tags: ['baja_cooperacion'] })],
    },
    {
      id: 'q_t3', key: 'teen_molesta', order: 62, phase: 'perfil', type: 'text', channel: 'both',
      short: 'Qué le molesta', text: '¿Qué le molesta de su sonrisa?',
      help: 'Opcional. Lo puede escribir el propio joven. Solo lo lee el doctor para preparar la valoración; no se usa para publicidad.',
      required: false, sensitive: true, showIf: whileProfiling(isSegment('adolescente')), options: [],
    },
    // Adulto 18+
    {
      id: 'q_a1', key: 'adulto_motivo', role: 'motivo', order: 70, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Motivo (adulto)', text: '¿Cuál es el motivo principal?', help: 'Elija el que más se acerque.',
      required: true, sensitive: true, showIf: isSegment('adulto'),
      options: [
        opt('alinear', 'Alinear mis dientes o verme mejor', { tags: ['orto'], points: { clinical: 5 } }),
        opt('mordida', 'La mordida o cómo mastico', { tags: ['orto'], points: { clinical: 15 } }),
        opt('atm', 'Dolor o chasquido de la mandíbula', { tags: ['orto', 'atm', 'bandera_adulto'], points: { clinical: 25 } }),
        opt('protesis', 'Tendré prótesis, implantes o cirugía', { tags: ['orto', 'bandera_adulto'], points: { clinical: 15 } }),
        opt('recaida', 'Mis dientes se movieron después de un tratamiento', { tags: ['orto', 'recaida'], points: { clinical: 15 } }),
        opt('urgente', 'Me golpeé o tengo dolor fuerte ahora', { tags: ['urgencia'] }),
        opt('general', 'Caries, limpieza o una muela', { tags: ['general'] }),
      ],
    },
    {
      id: 'q_a2', key: 'adulto_preferencia', order: 71, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Preferencia', text: '¿Tiene alguna preferencia?', help: 'Solo es una preferencia: el doctor le dirá qué opciones aplican a su caso.',
      required: true, sensitive: false, showIf: whileProfiling(isSegment('adulto')),
      options: [opt('brackets', 'Brackets'), opt('alineadores', 'Alineadores transparentes'), opt('recomiende', 'Lo que el doctor recomiende')],
    },
    {
      id: 'q_a3', key: 'adulto_banderas', order: 72, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Problemas de encías o tratamientos pendientes', text: '¿Tiene problemas de encías, dientes perdidos o tratamientos dentales pendientes?', help: '',
      required: true, sensitive: true, showIf: whileProfiling(isSegment('adulto')),
      options: [opt('si', 'Sí', { tags: ['bandera_adulto'] }), opt('no', 'No'), opt('no_se', 'No sé')],
    },
    {
      id: 'q_a4', key: 'fecha_importante', order: 73, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Fecha importante', text: '¿Tiene una fecha importante cerca, como una boda o un evento?',
      help: 'Opcional. Solo para ofrecerle fechas que le acomoden; no cambia el precio.',
      purpose: 'Ofrecer fechas acordes a su plazo.',
      required: false, sensitive: false, showIf: whileProfiling(isSegment('adulto')),
      options: [opt('si_6m', 'Sí, en menos de 6 meses', { tags: ['deadline'] }), opt('si_mas', 'Sí, en más de 6 meses', { tags: ['deadline'] }), opt('no', 'No')],
    },
    // Paciente actual
    {
      id: 'q_paciente', key: 'paciente_necesita', role: 'motivo', order: 80, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Qué necesita', text: '¿En qué le ayudamos?', help: '',
      required: true, sensitive: true, showIf: isSegment('paciente'),
      options: [
        opt('control', 'Mi cita de control o ajuste', { tags: ['control'] }),
        opt('roto', 'Se me rompió o me lastima el aparato', { tags: ['urgencia'] }),
        opt('retenedores', 'Retenedores o fin de tratamiento', { tags: ['control'] }),
        opt('duda', 'Otra duda'),
      ],
    },
    // Decisor (N3 / T4) — menores y "otro familiar"
    {
      id: 'q_decisor', key: 'decisor', order: 85, phase: 'perfil', type: 'single', channel: 'both',
      short: 'Decisor', text: '¿Quién llevará al paciente y puede decidir sobre el tratamiento?',
      help: 'Si decide otra persona, la invitamos a la cita o a dar su visto bueno por WhatsApp.',
      required: true, sensitive: false,
      showIf: whileProfiling({ any: [isSegment('nino', 'menor6', 'adolescente'), { q: 'para_quien', op: 'eq', value: 'familiar' }] }),
      options: [
        opt('yo_decido', 'Yo lo llevo y yo decido', { points: { decisor: 10 } }),
        opt('decide_otro', 'Yo lo llevo, pero decide otra persona', { tags: ['decisor_invitado'], points: { decisor: 6 } }),
        opt('otra_persona', 'Lo llevará otra persona', { tags: ['decisor_ausente'], points: { decisor: 3 } }),
      ],
    },
    {
      // Después de elegir horario (fase cierre): el horario y el precio se ven antes de hablar de pago.
      id: 'q_pago', key: 'pago', order: 95, phase: 'cierre', type: 'single', channel: 'both',
      short: 'Forma de pago', text: '¿Qué forma de pago le acomoda más?',
      help: 'Opcional. Solo para preparar opciones de pago; no le pedimos montos.',
      purpose: 'Preparar opciones de pago para la valoración.',
      required: false, sensitive: false, showIf: whileProfiling({ q: 'segment', op: 'neq', value: 'paciente' }),
      options: [
        opt('mensualidades', 'Mensualidades', { points: { payment: 10 } }),
        opt('contado', 'Contado o un enganche mayor', { points: { payment: 10 } }),
        opt('opciones', 'Quiero conocer opciones', { points: { payment: 6 } }),
        opt('convenio', 'Tengo convenio o seguro', { points: { payment: 8 } }),
        opt('economico', 'Quiero comparar precios', { tags: ['precio_sensible'], points: { payment: 2 } }),
      ],
    },
    // Cierre (después de elegir horario): forma de pago (arriba), cómo nos conoció y contacto.
    {
      id: 'q_fuente', key: 'fuente', order: 100, phase: 'cierre', type: 'single', channel: 'both',
      short: 'Cómo nos conoció', text: '¿Cómo nos conoció?',
      help: 'Opcional. Solo para saber qué medios funcionan; no se usa para enviarle publicidad.',
      purpose: 'Medir qué medios funcionan.',
      // En una urgencia se piden solo los datos de contacto.
      required: false, sensitive: false, showIf: { q: '*', op: 'ntag', value: 'urgencia' },
      options: [
        opt('dentista', 'Me lo recomendó mi dentista', { tags: ['referido'], points: { source: 10 } }),
        opt('clinica', 'En mi clínica dental (clínica aliada)', { tags: ['referido_clinica'], points: { source: 9 } }),
        opt('familiar', 'Un familiar, amigo o paciente', { tags: ['referido'], points: { source: 10 } }),
        opt('redes', 'Instagram o Facebook', { points: { source: 6 } }),
        opt('google', 'Google o Maps', { points: { source: 6 } }),
        opt('anuncio', 'Un anuncio', { points: { source: 4 } }),
        opt('otro', 'Otro', { points: { source: 4 } }),
      ],
    },
    {
      id: 'q_contacto', key: 'contacto', order: 110, phase: 'cierre', type: 'contact', channel: 'both',
      short: 'Contacto', text: 'Por último, ¿a nombre de quién apartamos la cita?',
      help: 'Por WhatsApp le llegarán la confirmación y los recordatorios.',
      // Cuando la ruta no agenda (urgencia, referir, llamada) o el paciente pide lista de espera.
      textNoBooking: '¿A quién le escribimos?',
      helpNoBooking: 'Le contactamos por WhatsApp en horario de atención.',
      textWaitlist: '¿A quién le avisamos cuando haya fecha?',
      helpWaitlist: 'Le escribimos por WhatsApp en cuanto se publique.',
      required: true, sensitive: false, showIf: null, options: [],
      fields: ['name', 'whatsapp', 'relation', 'patientName', 'privacy', 'marketing'],
    },
  ];
}

// Títulos cortos de opción para las filas de lista de WhatsApp (máximo 24 caracteres).
// El texto completo se muestra como descripción de la fila. En la landing se usa siempre el texto completo.
const SHORT_LABELS = {
  para_quien: { hijo: 'Mi hijo/a (hasta 11)', adolescente: 'Adolescente (12 a 17)', paciente: 'Ya soy paciente' },
  ninos_senales: {
    encimados: 'Dientes encimados', salidos: 'Dientes muy salidos', menton: 'Mentón hacia adelante',
    respira_boca: 'Respira por la boca', dedo: 'Dedo o chupón', perdio_dientes: 'Mudó dientes a destiempo',
    mandibula: 'Dolor o truena mandíbula', golpe: 'Se golpeó y le duele', caries: 'Caries o limpieza', nada: 'Nada, solo revisión',
  },
  dedo_edad: { antes_4: 'Lo dejó antes de los 4', despues_4: 'Lo dejó después de los 4' },
  revisado_antes: { si_recomendaron: 'Sí, con recomendación' },
  teen_motivo: {
    mordida: 'La mordida o al masticar', dolor: 'Dolor o truena mandíbula', recomendado: 'Lo recomendó su dentista',
    segunda: 'Segunda opinión', urgente: 'Golpe o aparato lastima', general: 'Caries, limpieza o muela',
  },
  adulto_motivo: {
    alinear: 'Alinear o verme mejor', mordida: 'La mordida o al masticar', atm: 'Dolor o truena mandíbula',
    protesis: 'Prótesis o cirugía', recaida: 'Se movieron mis dientes', urgente: 'Golpe o dolor fuerte', general: 'Caries, limpieza o muela',
  },
  adulto_preferencia: { alineadores: 'Alineadores', recomiende: 'Lo que recomiende' },
  paciente_necesita: { control: 'Cita de control o ajuste', roto: 'Aparato roto o lastima', retenedores: 'Retenedores' },
  decisor: { decide_otro: 'Yo lo llevo, decide otro' },
  pago: { contado: 'Contado o enganche mayor', economico: 'Comparar precios' },
  fuente: { dentista: 'Mi dentista', clinica: 'Mi clínica dental', familiar: 'Familiar o amigo' },
};

function withShortLabels(questions) {
  return questions.map((q) => {
    const shorts = SHORT_LABELS[q.key];
    if (!shorts) return q;
    return { ...q, options: q.options.map((o) => (shorts[o.id] ? { ...o, short: shorts[o.id] } : o)) };
  });
}

// ---------------------------------------------------------------------------
// Sedes con días de visita relativos a hoy

function buildSedes(now) {
  const saturdays = upcomingWeekdays(now, 6, 4);
  const analcoAddress = 'Juana E. García esq. C. Fray Diego de la Cadena 226B, Barrio de Analco, 34234 Durango, Dgo.';
  const suchilAddress = 'C. 16 de Septiembre No. 2, Zona Centro, Súchil, Dgo.';
  const weekday = (dow, start, end) => ({ dow, start, end });
  return [
    {
      id: 'analco', slug: 'analco', name: 'Consultorio Analco', kind: 'propia', partnerName: '',
      address: 'Juana E. García esq. C. Fray Diego de la Cadena 226B, Barrio de Analco', city: 'Durango, Dgo.',
      mapsUrl: mapsUrl(analcoAddress), phone: '6181641412', active: true, toConfirm: false, dataAgreement: true,
      weeklyHours: [
        ...[1, 2, 3, 4, 5].flatMap((d) => [weekday(d, '10:00', '14:00'), weekday(d, '16:00', '19:30')]),
        weekday(6, '09:00', '13:00'),
      ],
      visitDays: [],
      slotMinutes: 30, bufferMin: 10, minNoticeHours: 3, maxPerDay: 8, priorityReserve: 0, travelMinutes: 0,
      arrivalNotes: 'Estamos en la esquina de Juana E. García y Fray Diego de la Cadena, en el Barrio de Analco. Llegue 10 minutos antes.',
      description: 'Consultorio propio del doctor, en el centro de Durango.',
    },
    {
      id: 'suchil', slug: 'suchil', name: 'CDent Súchil', kind: 'aliada', partnerName: 'CDent Odontología Integral',
      address: 'C. 16 de Septiembre No. 2, Zona Centro', city: 'Súchil, Dgo.',
      mapsUrl: mapsUrl(suchilAddress), phone: '6182700114', active: true, toConfirm: false, dataAgreement: false,
      weeklyHours: [],
      visitDays: [saturdays[0], saturdays[2]].map((d) => ({ date: toISODate(d), start: '10:00', end: '18:00', capacity: 8, priorityReserve: 2 })),
      slotMinutes: 30, bufferMin: 10, minNoticeHours: 12, maxPerDay: 8, priorityReserve: 2, travelMinutes: 120,
      arrivalNotes: 'CDent está en el centro de Súchil, sobre C. 16 de Septiembre. El doctor atiende por orden de cita; llegue 10 minutos antes.',
      description: 'Sábados programados. Valoración de ortodoncia y ortopedia sin viajar a la capital.',
    },
    {
      id: 'cuellar', slug: 'cuellar', name: 'Clínica Dental Cuellar', kind: 'aliada', partnerName: 'Clínica Dental Cuellar',
      address: 'Dirección por confirmar', city: 'Durango, Dgo.', mapsUrl: '', phone: '', active: true, toConfirm: true, dataAgreement: false,
      weeklyHours: [],
      // Sin fechas hasta confirmar dirección y acuerdo de datos: solo lista de espera.
      visitDays: [],
      slotMinutes: 30, bufferMin: 10, minNoticeHours: 12, maxPerDay: 4, priorityReserve: 1, travelMinutes: 20,
      arrivalNotes: '',
      description: 'Por confirmar: aún sin dirección ni fechas. Puede anotarse en la lista de espera.',
    },
    {
      id: 'dentista-durango', slug: 'dentista-durango', name: 'Dentista Durango', kind: 'aliada',
      partnerName: 'Dentista Durango',
      address: 'Dirección por confirmar', city: 'Durango, Dgo.', mapsUrl: '', phone: '', active: true, toConfirm: true, dataAgreement: false,
      weeklyHours: [], visitDays: [],
      slotMinutes: 30, bufferMin: 10, minNoticeHours: 12, maxPerDay: 6, priorityReserve: 0, travelMinutes: 20,
      arrivalNotes: '',
      description: 'Por confirmar: aún sin dirección ni fechas. Puede anotarse en la lista de espera.',
    },
  ];
}

// ---------------------------------------------------------------------------
// Configuración completa

export function buildConfig(now = new Date()) {
  const firstWednesdayNextWeek = upcomingWeekdays(addDays(now, 7), 3, 1)[0];
  return {
    doctor: {
      displayName: 'Dr. Jesús Ibarra',
      fullName: 'Dr. Jesús Rodríguez Ibarra',
      // Solo se muestra en público con la especialidad verificada.
      specialtyLine: 'Ortodoncia y Ortopedia Maxilar',
      // Interruptor: hasta verificar la cédula de especialidad no se usa "especialista", "ortodoncista" ni "posgrado".
      especialidadVerificada: false,
      titleInstitution: PENDING,
      cedulaProfesional: PENDING,
      specialtyInstitution: PENDING,
      cedulaEspecialidad: PENDING,
      memberships: [],
      // Notas internas (no se publican): datos por verificar antes de usarlos.
      internalNotes: 'Por verificar con documentos: posgrado en Ortodoncia (UABC) y si la AMO es membresía o certificación.',
      bioShort: 'El Dr. Jesús Ibarra atiende en Durango a niños, adolescentes y adultos, con trato cercano y explicaciones claras.',
      bioLong:
        'El Dr. Jesús Rodríguez Ibarra atiende en su consultorio del Barrio de Analco y da consulta en clínicas de la región para que las familias no tengan que viajar. ' +
        'Su forma de trabajar: revisar con calma, explicar sin tecnicismos y decir con claridad cuando lo mejor es esperar.',
      photoUrl: '',
      videoUrl: '',
      whatsapp: '6181641412',
      phone: '6181641412',
      email: '',
      responseTimePromise: 'Le respondemos en nuestro horario de atención por WhatsApp.',
    },
    brand: {
      name: 'Dr. Jesús Ibarra · Ortodoncia',
      tagline: 'Cuidamos el crecimiento de sus hijos y la sonrisa de su familia.',
    },
    landing: {
      // Hero (DISENO.md §5.3): estos textos de fábrica son los mismos del hero estático de index.html. Si el doctor
      // los edita, la página los sustituye al montar (cambio de texto, no de estructura).
      heroEyebrow: 'Ortodoncia y ortopedia maxilar en Durango',
      heroTitle: 'Una valoración clara, con el costo por escrito.',
      heroSubtitle: 'Para niñas, niños, adolescentes y adultos. El doctor le explica lo que encuentra, qué opciones hay y cuánto cuestan. Usted decide con calma.',
      heroMicro: 'Pocas preguntas, una por pantalla. Usted elige sede y horario.',
      trustLine: 'Le atiende el doctor en persona.',
      ctaPrimary: 'Agendar mi valoración',
      ctaWhatsapp: 'Escribir por WhatsApp',
      whatsappPrefill: 'Hola, quiero agendar una valoración con el Dr. Jesús Ibarra.',
      valueProps: [
        { title: 'Precios de referencia desde el inicio', text: 'Sabe cuánto cuesta la valoración y el rango del tratamiento, con mensualidades, antes de venir.' },
        { title: 'Cerca de usted', text: 'Consultorio en Analco y días de consulta en CDent Súchil, con la próxima fecha a la vista.' },
        { title: 'Atención por WhatsApp', text: 'Respondemos en nuestro horario de atención y le recordamos su cita.' },
        { title: 'Valoración con resumen escrito', text: 'Se lleva por escrito lo que se encontró, las opciones, el rango y la mensualidad para platicarlo en casa.' },
      ],
      firstVisit: [
        { title: 'Platicamos', text: 'Nos cuenta qué le preocupa. Si es adolescente, también lo escuchamos a él o a ella.' },
        { title: 'Revisión', text: 'El doctor revisa dientes, mordida y cómo crecen los huesos de la boca (maxilares).' },
        { title: 'Explicación', text: 'Le explica lo que encontró, sin tecnicismos. Si hacen falta radiografías, le dice para qué y cuánto cuestan.' },
        { title: 'Resumen por escrito', text: 'Opciones, rango y mensualidad. No tiene que decidir ese día.' },
      ],
      // Los pasos de la primera cita los aprueba el doctor; mientras tanto llevan el chip "por confirmar".
      firstVisitConfirmed: false,
      signsTitle: '¿Cuándo conviene revisar a un niño?',
      signsChecklist: [
        'Al morder, algunos dientes de abajo quedan por fuera de los de arriba (mordida cruzada).',
        'Respira por la boca o ronca al dormir.',
        'Se chupa el dedo o usa chupón después de los 4 años.',
        'Perdió dientes de leche muy pronto (por golpe o caries) o muy tarde.',
        'Los dientes salen encimados o sin espacio.',
        'El mentón o la mandíbula se ven hacia adelante.',
        'Le duele o le truena la mandíbula al abrir la boca.',
        'Al morder, los dientes de adelante no se tocan.',
      ],
      // Opción de la pregunta de señales que corresponde a cada renglón (para ?senales= en el flujo).
      signsSignals: ['mordida_cruzada', 'respira_boca', 'dedo', 'perdio_dientes', 'encimados', 'menton', 'mandibula', 'mordida_abierta'],
      signsNote: 'Esta lista orienta, no diagnostica. Si nota alguna, el doctor valora si conviene actuar ahora o esperar.',
      // La recomendación de la AAO aparece UNA sola vez (resultado de la lista de señales), con enlace y fecha.
      // Verificar el enlace y la cita antes de publicar.
      aao: {
        text: 'La Asociación Americana de Ortodoncia (AAO) recomienda una primera revisión de ortodoncia a más tardar a los 7 años.',
        url: 'https://aaoinfo.org/child-orthodontics/',
        checkedAt: '2026-12-06',
      },
      valorarNoEsTratar: {
        title: 'Valorar no es tratar',
        text: 'A veces la mejor respuesta es esperar, y se lo decimos con claridad. Si es así, le recordamos cuándo volver.',
      },
      // Lo mismo para adultos (en el resultado del flujo): el adulto decide por sí mismo.
      valorarAdulto: {
        title: 'Valorar no le compromete a nada',
        text: 'En la valoración el doctor le explica lo que encontró y qué opciones aplican, con el costo total y la mensualidad por escrito. Usted decide con calma; no tiene que decidir ese día.',
      },
      guide: {
        title: '¿A qué edad llevar a mi hijo a revisión de ortodoncia?',
        text: 'Revisar no es tratar: muchas veces solo se observa y se le dice cuándo volver.',
        points: [
          'Hacia los 7 años ya salieron los primeros molares y los incisivos permanentes: se puede ver cómo muerden.',
          'Si nota algo de la lista de señales, puede pedir la revisión antes de esa edad.',
          'Si lo mejor es esperar, el doctor le dice cuándo volver y le recordamos la fecha.',
          'Lleve las radiografías recientes que tenga; si hacen falta nuevas, se le explica para qué y cuánto cuestan.',
        ],
      },
      priceNote: 'El total de su caso se lo damos por escrito después de la valoración.',
      // Las 10 de 06-copy §5. Las que dan cifras llevan su estado: {precio} se sustituye por el precio de la valoración
      // con su estado ("de ejemplo"), así la respuesta sigue al precio configurado. Sin duraciones no confirmadas.
      // Las preguntas evitan "valoración" y "agendar": el bot busca la pregunta frecuente antes que la intención de agendar.
      faqs: [
        { id: 'precio', q: '¿Cuánto cuesta?', a: 'La valoración cuesta {precio}. Si hace falta tratamiento, el doctor le da por escrito el total y la mensualidad.' },
        { id: 'vender', q: '¿Me van a querer vender un tratamiento sí o sí?', a: 'Nuestro objetivo es que usted decida con información. Valorar no es tratar: a veces la mejor respuesta es esperar. Si es así, se lo decimos y le recordamos cuándo volver.' },
        { id: 'pronto', q: '¿No es muy pronto para mi hijo?', a: 'Se puede revisar hacia los 7 años, cuando ya se ve cómo muerden, o antes si usted nota algo. Revisar es distinto de tratar: muchas veces solo se observa.' },
        { id: 'tarde', q: '¿Ya es muy tarde para mí?', a: 'Muchos adultos reciben ortodoncia. En la valoración se revisa si es adecuada para su caso.' },
        { id: 'pagos', q: '¿Puedo pagar en mensualidades?', a: 'En la valoración el doctor le da por escrito el total y las formas de pago disponibles, para que decida con calma.' },
        { id: 'dolor', q: '¿Duele la ortodoncia?', a: 'Los primeros días después de colocar o ajustar el aparato puede haber molestia o presión. Suele pasar en pocos días. El doctor le explica cómo manejarla.' },
        { id: 'duracion', q: '¿Cuánto dura un tratamiento?', a: 'Depende de cada caso. En la valoración le damos un rango para el suyo.' },
        { id: 'whatsapp', q: '¿Me pueden decir por WhatsApp qué tiene mi hijo?', a: 'Por WhatsApp le orientamos y agendamos. El diagnóstico es en persona: hay que revisar la boca y, a veces, tomar radiografías.' },
        { id: 'distancia', q: '¿Atienden en mi municipio? ¿Y si no puedo ir?', a: 'El doctor atiende en Analco (Durango) y da consulta en CDent Súchil en fechas programadas. Si no puede venir, avísenos por WhatsApp y reprogramamos para dar su lugar a otra familia.' },
        { id: 'datos', q: '¿Qué hacen con mis datos?', a: 'Los usamos para agendar y recordarle su cita. Los avisos de nuevas fechas y la invitación a dejar su reseña, solo si usted acepta. Puede pedir verlos, corregirlos o borrarlos (derechos ARCO) desde el aviso de privacidad, o escribir BAJA por WhatsApp para dejar de recibir los avisos.' },
      ],
      testimonials: [
        { name: 'Reseña pendiente', text: 'Aquí aparecerán reseñas reales de Google, con autorización de cada paciente.', source: 'Google', consent: false },
      ],
      cases: [
        { title: 'Caso de ortopedia (pendiente)', text: 'Espacio para un caso real con consentimiento firmado. Resultados individuales; requiere diagnóstico.', consent: false },
        { title: 'Caso de ortodoncia (pendiente)', text: 'Espacio para un caso real con consentimiento firmado. Mismo ángulo y luz, sin retoque.', consent: false },
      ],
      // Recorrido de DISENO.md §4.1: cautela → reconocimiento → confianza → alivio → control → logística → capaz → decisión.
      sectionsOrder: ['hero', 'para_quien', 'doctor', 'primera_cita', 'valorar', 'precios', 'sedes', 'senales', 'casos', 'faq', 'cierre', 'legal'],
      sectionsEnabled: {
        hero: true, para_quien: true, doctor: true, primera_cita: true, valorar: true, precios: true, sedes: true, senales: true,
        // Casos y video solo con material real con consentimiento firmado.
        casos: false, faq: true, cierre: true, legal: true,
      },
      legalFooter:
        'La información de este sitio orienta y no sustituye una valoración presencial. Los precios mostrados son de referencia y se confirman en consulta.',
    },
    services: [
      {
        id: 'ortopedia', name: 'Ortopedia maxilar para niños', segments: ['nino'], visible: true,
        description: 'Guía el crecimiento de los maxilares (los huesos de la boca) mientras el niño crece, con aparatos como expansores o funcionales.',
        priceFrom: 8000, priceTo: 18000, monthlyFrom: 800, durationText: 'Se define en la valoración',
      },
      {
        id: 'brackets', name: 'Ortodoncia con brackets metálicos', segments: ['adolescente', 'adulto'], visible: true,
        description: 'Alinea los dientes y corrige la mordida. El doctor le explica si es la opción adecuada para su caso.',
        priceFrom: 18000, priceTo: 32000, monthlyFrom: 1000, durationText: 'Se define en la valoración',
      },
      {
        id: 'esteticos', name: 'Brackets estéticos (por confirmar)', segments: ['adolescente', 'adulto'], visible: false,
        description: 'Brackets del color del diente, menos visibles. Disponibilidad por confirmar con el doctor.',
        priceFrom: 25000, priceTo: 40000, monthlyFrom: 1300, durationText: 'Se define en la valoración',
      },
      {
        id: 'alineadores', name: 'Alineadores transparentes (por confirmar)', segments: ['adulto'], visible: false,
        description: 'Solo se muestran si el doctor confirma que los ofrece. No se prometen en el resultado.',
        priceFrom: 35000, priceTo: 60000, monthlyFrom: 2000, durationText: 'Se define en la valoración',
      },
      {
        id: 'retenedores', name: 'Retenedores', segments: ['adolescente', 'adulto'], visible: true,
        description: 'Mantienen los dientes en su lugar al terminar el tratamiento.',
        priceFrom: 2500, priceTo: 5000, monthlyFrom: null, durationText: 'Uso indicado por el doctor',
      },
    ],
    appointmentTypes: [
      {
        id: 'val_ortopedia', name: 'Valoración de ortopedia (niños)', durationMin: 40, price: 400, color: 'accent',
        includes: [
          'Revisión del crecimiento de los maxilares y de la mordida',
          'Fotografías de referencia',
          'Explicación clara de lo que se encontró',
          'Resumen por escrito con opciones, rango y mensualidad',
        ],
        notIncludes: [
          'Radiografías, si hacen falta (se le dice para qué y cuánto cuestan)',
          'El tratamiento: si hace falta, el total y la mensualidad se los damos por escrito',
        ],
        // Duración e "Incluye / No incluye" los confirma el doctor; mientras tanto no se publica la duración y
        // "Incluye / No incluye" llevan el chip "por confirmar".
        durationConfirmed: false, includesConfirmed: false,
        requiresDoctorApproval: false, depositEnabled: false, depositAmount: 0,
      },
      {
        id: 'val_ortodoncia', name: 'Valoración de ortodoncia', durationMin: 40, price: 400, color: 'brand',
        includes: [
          'Revisión de dientes, mordida y encías',
          'Fotografías de referencia',
          'Opciones de tratamiento que aplican a su caso',
          'Resumen por escrito con rango y mensualidad',
        ],
        notIncludes: [
          'Radiografías, si hacen falta (se le dice para qué y cuánto cuestan)',
          'El tratamiento: si hace falta, el total y la mensualidad se los damos por escrito',
        ],
        // Duración e "Incluye / No incluye" los confirma el doctor; mientras tanto no se publica la duración y
        // "Incluye / No incluye" llevan el chip "por confirmar".
        durationConfirmed: false, includesConfirmed: false,
        requiresDoctorApproval: false, depositEnabled: false, depositAmount: 0,
      },
      {
        id: 'val_revision', name: 'Valoración con revisión previa del doctor', durationMin: 60, price: 400, color: 'warning',
        includes: [
          'El doctor revisa sus respuestas antes de confirmar',
          'Valoración extendida de dientes, encías y mandíbula',
          'Coordinación con su dentista si hace falta',
          'Resumen por escrito con opciones',
        ],
        durationConfirmed: false, includesConfirmed: false,
        requiresDoctorApproval: true, depositEnabled: false, depositAmount: 0,
      },
      {
        id: 'control', name: 'Cita de control (pacientes)', durationMin: 20, price: 0, color: 'info',
        includes: ['Ajuste o revisión de su tratamiento en curso'],
        durationConfirmed: false, includesConfirmed: false,
        requiresDoctorApproval: false, depositEnabled: false, depositAmount: 0,
      },
    ],
    sedes: buildSedes(now),
    blockedDates: [{ date: toISODate(firstWednesdayNextWeek), sedeId: 'analco', reason: 'Curso de actualización (ejemplo)' }],
    questions: withShortLabels(buildQuestions()),
    tagLabels: {
      urgencia: 'urgencia',
      alta_evidencia: 'señal de alta evidencia',
      orto: 'motivo ortodóntico',
      general: 'odontología general',
      solo_revision: 'solo revisión',
      fuera_zona: 'fuera de zona',
      bandera_adulto: 'bandera en adulto',
      atm: 'mandíbula (ATM)',
      decisor_ausente: 'decisor no asistirá',
      decisor_invitado: 'decisor invitado',
      deadline: 'fecha límite',
      baja_cooperacion: 'baja cooperación',
      derivar_otorrino: 'posible derivación a otorrino',
      recaida: 'recaída',
      recomendado: 'recomendado por dentista',
      referido: 'referido',
      referido_clinica: 'referido por clínica',
      precio_sensible: 'consulta precio',
      habito: 'hábito',
      habito_activo: 'hábito activo',
      control: 'control',
      paciente: 'paciente actual',
      tutor: 'contesta tutor',
      sede: 'sede',
      sede_propia: 'sede propia',
      sede_aliada: 'clínica aliada',
    },
    scoring: {
      dimensions: [
        { id: 'clinical', label: 'Ajuste y urgencia clínica', max: 25 },
        { id: 'intent', label: 'Intención', max: 20 },
        { id: 'decisor', label: 'Decisor y compromiso', max: 15 },
        { id: 'logistics', label: 'Logística (sede y disponibilidad)', max: 20 },
        { id: 'payment', label: 'Forma de pago', max: 10 },
        { id: 'source', label: 'Fuente', max: 10 },
      ],
      intent: { slotChosen: 20, completedNoSlot: 14, priceOnly: 8, curiosity: 4, deadlineBonus: 3 },
      decisorConfirmBonus: 5,
      logistics: { withDate: 20, withoutDate: 12 },
      thresholds: { priority: 70, standard: 40 },
    },
    routing: {
      rules: [
        {
          id: 'R1', name: 'Urgencia', enabled: true,
          when: { q: '*', op: 'tag', value: 'urgencia' },
          action: { type: 'urgent', appointmentTypeId: null, priority: true, messageKey: 'urgente' },
        },
        {
          id: 'R2', name: 'Ya es paciente', enabled: true,
          when: { q: 'segment', op: 'eq', value: 'paciente' },
          action: { type: 'control', appointmentTypeId: 'control', priority: false, messageKey: 'control' },
        },
        {
          id: 'R3', name: 'Odontología general sin motivo ortodóntico', enabled: true,
          when: { all: [{ q: '*', op: 'tag', value: 'general' }, { q: '*', op: 'ntag', value: 'orto' }] },
          action: { type: 'refer', appointmentTypeId: null, priority: false, messageKey: 'referir' },
        },
        {
          id: 'R4', name: 'Fuera de zona', enabled: true,
          when: { q: 'sede', op: 'tag', value: 'fuera_zona' },
          action: { type: 'orient', appointmentTypeId: null, priority: false, messageKey: 'fuera_zona' },
        },
        {
          id: 'R5', name: 'Menor de 6 sin señales de alta evidencia', enabled: true,
          when: { all: [{ q: 'segment', op: 'eq', value: 'menor6' }, { q: '*', op: 'ntag', value: 'alta_evidencia' }] },
          action: { type: 'observe', appointmentTypeId: 'val_ortopedia', priority: false, messageKey: 'menor6' },
        },
        {
          id: 'R6', name: 'Niño con señal de alta evidencia', enabled: true,
          when: { all: [{ q: 'segment', op: 'in', value: ['nino', 'menor6'] }, { q: '*', op: 'tag', value: 'alta_evidencia' }] },
          action: { type: 'book', appointmentTypeId: 'val_ortopedia', priority: true, messageKey: 'nino_prioridad' },
        },
        {
          id: 'R7', name: 'Niño sin señales o solo revisión', enabled: true,
          when: { q: 'segment', op: 'eq', value: 'nino' },
          action: { type: 'book', appointmentTypeId: 'val_ortopedia', priority: false, messageKey: 'nino_estandar' },
        },
        {
          id: 'R8', name: 'Adolescente', enabled: true,
          when: { q: 'segment', op: 'eq', value: 'adolescente' },
          action: { type: 'book', appointmentTypeId: 'val_ortodoncia', priority: false, messageKey: 'adolescente' },
        },
        {
          id: 'R9', name: 'Adulto con bandera (encías, dientes perdidos, ATM, prótesis o cirugía)', enabled: true,
          when: { all: [{ q: 'segment', op: 'eq', value: 'adulto' }, { q: '*', op: 'tag', value: 'bandera_adulto' }] },
          action: { type: 'review', appointmentTypeId: 'val_revision', priority: false, messageKey: 'adulto_revision' },
        },
        {
          id: 'R10', name: 'Adulto sin banderas', enabled: true,
          when: { q: 'segment', op: 'eq', value: 'adulto' },
          action: { type: 'book', appointmentTypeId: 'val_ortodoncia', priority: false, messageKey: 'adulto' },
        },
        {
          id: 'R11', name: 'Por defecto', enabled: true,
          when: null,
          // Sin tipo fijo: el motor elige por segmento (niño/menor de 6 → ortopedia; adolescente/adulto → ortodoncia).
          action: { type: 'book', appointmentTypeId: null, priority: false, messageKey: 'default' },
        },
      ],
      modifiers: [
        { id: 'M1', name: 'Sede aliada sin visita próxima → lista de espera', enabled: true, messageKey: 'waitlist' },
        { id: 'M2', name: 'El decisor no asistirá → pendiente de decisor', enabled: true, messageKey: 'decisor' },
        { id: 'M3', name: 'Puntaje bajo → Nutrir (sin bloquear la reserva)', enabled: true, messageKey: 'nutrir' },
        { id: 'M4', name: 'Reincidente (2 faltas) → confirmar por llamada', enabled: true, messageKey: 'reincidente' },
      ],
      waitlistWeeks: 4,
      messages: {
        urgente:
          'Por lo que nos cuenta, conviene atenderlo pronto. En lugar de una valoración normal, avisamos al doctor para que le oriente por WhatsApp lo antes posible. Si hay sangrado que no se detiene, fiebre o hinchazón, acuda de inmediato a urgencias o con su dentista.',
        control: 'Le agendamos su cita de control en su sede. No necesita contestar más preguntas.',
        referir:
          'Lo que nos cuenta (caries, limpieza o una extracción) lo atiende un dentista general. Si quiere, le compartimos opciones de clínicas dentales de la región. Cuando quiera revisar la mordida o la alineación, aquí estaremos.',
        fuera_zona:
          'Por ahora el doctor no tiene visitas en su ciudad. Podemos orientarle por WhatsApp o en una llamada breve de 10 a 15 minutos y, si le queda bien, recibirle en el consultorio de Analco, en Durango capital.',
        menor6:
          'A esta edad muchas veces basta con revisar y esperar. La Asociación Americana de Ortodoncia (AAO) recomienda una primera revisión de ortodoncia a más tardar a los 7 años, o antes si nota algo. Puede agendar una revisión informativa o pedirnos que le recordemos más adelante.',
        nino_prioridad:
          'Según lo que marcó, conviene que el doctor lo revise pronto, mientras su hijo/a está creciendo. Le ofrecemos los primeros espacios disponibles.',
        nino_estandar:
          'Con lo que nos cuenta, el doctor puede valorar si hace falta actuar ahora o esperar. Revisar no es tratar.',
        adolescente:
          'Le proponemos una valoración de ortodoncia. Lo ideal es que su hijo o hija también le cuente al doctor qué le gustaría mejorar.',
        adulto_revision:
          'Por lo que nos cuenta, el doctor prefiere revisar su caso antes de confirmar. Elija un horario: queda apartado al tocar el botón; el doctor lo revisa y le avisamos por WhatsApp en horario de atención.',
        adulto: 'Le proponemos una valoración de ortodoncia. Ahí verá las opciones que aplican a su caso, con su costo y mensualidades.',
        default: 'Le proponemos una valoración en la sede más cercana con lugar disponible.',
        waitlist:
          'Por ahora no hay fecha publicada en {{sede}} en las próximas semanas. Le anotamos en la lista de espera y le avisamos en cuanto se publique; mientras, puede agendar en el consultorio de Analco.',
        decisor: 'Podemos agendar igual. Le pediremos a quien decide que asista a la cita o que nos dé su visto bueno por WhatsApp.',
        nutrir:
          'Sin prisa: le dejamos el costo de la valoración y el rango del tratamiento con mensualidades para que lo platique en casa. Cuando quiera, agende con un toque; no hay compromiso.',
        reincidente: 'Para esta cita le confirmaremos por llamada.',
      },
      // Variantes de un mensaje según las respuestas (como textVariants de las preguntas): gana la primera que coincide.
      // Si quien escribe es quien decide, no se le pide que «asista quien decide»; si decide otra persona, sí. Si la
      // llevará otra persona (M2), ese aviso ya lo dice el mensaje «decisor».
      messageVariants: {
        nino_prioridad: [
          {
            when: { q: 'decisor', op: 'eq', value: 'decide_otro' },
            text: 'Según lo que marcó, conviene que el doctor lo revise pronto, mientras su hijo/a está creciendo. Le ofrecemos los primeros espacios disponibles. Es importante que asista también quien decide sobre el tratamiento.',
          },
        ],
        adolescente: [
          {
            when: { q: 'decisor', op: 'eq', value: 'decide_otro' },
            text: 'Le proponemos una valoración de ortodoncia. Lo ideal es que venga también quien decide sobre el tratamiento y que su hijo o hija le cuente al doctor qué le gustaría mejorar.',
          },
        ],
      },
    },
    messaging: {
      templates: [
        {
          id: 'tpl_confirmacion', name: 'Confirmación al agendar', category: 'utility', trigger: 'on_book', enabled: true,
          body:
            'Hola {{tutor}}, su cita quedó apartada.\n\n{{tipo_cita}} para {{paciente}}\n{{fecha}} a las {{hora}}\n{{sede}}, {{direccion}}\nMapa: {{mapa}}\n\nQué llevar: {{que_llevar}}\nCosto: {{precio_valoracion}}\n\nSi no puede venir, avísenos y reprogramamos para liberar el lugar.',
          buttons: ['Ver ubicación', 'Reprogramar'],
        },
        {
          id: 'tpl_72h', name: 'Recordatorio 72 h (confirmar)', category: 'utility', trigger: 'before_72h', enabled: true,
          // Prueba A/B de encuadre: 'neutro' es el grupo de control; 'costo' y 'norma_social' sin culpa fuerte.
          framing: 'neutro',
          body:
            'Hola {{tutor}}. El {{fecha}} a las {{hora}} el doctor tiene apartado este espacio para {{paciente}} en {{sede}}. ¿Nos confirma con un toque? Si no puede venir, avísenos y reprogramamos para liberar el lugar.',
          buttons: ['Confirmo', 'Reprogramar'],
        },
        {
          id: 'tpl_24h', name: 'Recordatorio 24 h (solo si no confirmó)', category: 'utility', trigger: 'before_24h', enabled: true,
          framing: 'neutro',
          body:
            'Hola {{tutor}}, aún no recibimos su confirmación para mañana a las {{hora}} en {{sede}}. ¿Nos confirma? Si no puede venir, avísenos y reprogramamos; así el lugar queda libre para otra familia que lo necesite.',
          buttons: ['Confirmo', 'Reprogramar'],
        },
        {
          id: 'tpl_3h', name: 'Recordatorio el mismo día', category: 'utility', trigger: 'before_3h', enabled: true,
          body: 'Le esperamos hoy a las {{hora}} en {{sede}}. Cómo llegar: {{mapa}}\n{{indicaciones}}',
          buttons: ['Voy en camino', 'Reprogramar'],
        },
        {
          id: 'tpl_no_show', name: 'No asistió', category: 'utility', trigger: 'no_show', enabled: true,
          body: 'Hola {{tutor}}, hoy no pudimos ver a {{paciente}}. ¿Todo bien? Si quiere, le buscamos otro horario con un toque.',
          buttons: ['Reprogramar', 'Ya no me interesa'],
        },
        {
          id: 'tpl_despues', name: 'Después de la cita', category: 'utility', trigger: 'after_visit', enabled: true,
          body:
            'Gracias por venir, {{tutor}}. En las próximas 24 horas le enviamos por escrito el resumen y las opciones para {{paciente}}.',
          buttons: ['Tengo una duda'],
        },
        {
          // Separada del mensaje de servicio y neutra (sin pedir solo reseñas buenas). Sin enlace no se puede enviar.
          id: 'tpl_resena', name: 'Invitación a reseña (aparte)', category: 'marketing', trigger: 'review', enabled: true,
          body: 'Si desea compartir su experiencia, puede dejar una reseña aquí: {{resena}}',
          buttons: [],
        },
        {
          id: 'tpl_plan_7d', name: 'Seguimiento del plan (7 días)', category: 'utility', trigger: 'plan_7d', enabled: true,
          body: 'Hola {{tutor}}, ¿pudo revisar con calma el plan para {{paciente}}? Si tiene dudas sobre el tratamiento o las mensualidades, aquí estamos para resolverlas.',
          buttons: ['Tengo una duda', 'Quiero empezar'],
        },
        {
          id: 'tpl_abandono_1h', name: 'Seguimiento: 1 hora', category: 'marketing', trigger: 'abandon_1h', enabled: true,
          body: 'Hola {{tutor}}, vimos que empezó a agendar la valoración. La próxima fecha en {{sede}} es {{proxima_fecha}}. ¿Le apartamos un lugar?\n\nResponda BAJA para no recibir más.',
          buttons: ['Sí, agendar', 'Tengo una duda'],
        },
        {
          id: 'tpl_abandono_d2', name: 'Seguimiento: día 2', category: 'marketing', trigger: 'abandon_d2', enabled: true,
          // Sirve igual para adultos que para papás: la guía de edades es solo para niños.
          body: 'Hola {{tutor}}, en nuestra página respondemos las dudas más comunes: qué se revisa en la valoración, cuánto dura un tratamiento y las formas de pago. Si tiene dudas sobre costos o fechas, aquí estamos.\n\nResponda BAJA para no recibir más.',
          buttons: ['Ver fechas', 'Precios'],
        },
        {
          id: 'tpl_abandono_d7', name: 'Seguimiento: día 7', category: 'marketing', trigger: 'abandon_d7', enabled: true,
          body: 'Hola {{tutor}}, este es nuestro último mensaje sobre la valoración. Cuando quiera agendar, escríbanos "agendar" y le mostramos las fechas.\n\nResponda BAJA para no recibir más.',
          buttons: ['Agendar'],
        },
        {
          // Lo abre el consultorio en WhatsApp al mover una cita o un día de visita (nada se envía solo).
          // Es de servicio (utility): avisa de un cambio en una cita ya agendada.
          id: 'tpl_cambio_fecha', name: 'Cambio de fecha', category: 'utility', trigger: 'date_change', enabled: true,
          body:
            'Hola {{tutor}}. Por un cambio en la agenda del doctor, la cita de {{paciente}} en {{sede}}{{#fecha_anterior}} del {{fecha_anterior}} a las {{hora_anterior}}{{/fecha_anterior}} pasa al {{fecha}} a las {{hora}}. ¿Le queda bien? Si no, responda «Reprogramar» y le buscamos otro horario. Disculpe la molestia.',
          buttons: ['Confirmo', 'Reprogramar'],
        },
      ],
      templatesApproved: false,
      // Seguimiento por abandono: tope de la síntesis (el motor nunca permite más de 3 contactos en 14 días).
      followUp: { maxContacts: 3, windowDays: 14 },
      // El bot no se presenta como "asistente de IA": es el sistema de citas del consultorio.
      botWelcome: 'Hola, le escribe el consultorio del {{doctor}} en Durango. Aquí puede agendar su valoración en unos 2 minutos.',
      // action: qué hace la opción (ver BOT_MENU_ACTION_LIST). Una opción nueva sin acción pasa con una persona.
      botMenu: [
        { id: 'agendar', label: 'Agendar valoración', hint: 'Unos 2 minutos, con horarios reales', action: 'agendar' },
        { id: 'precios', label: 'Precios y pagos', hint: 'Valoración, rangos y mensualidades', action: 'precios' },
        { id: 'sedes', label: 'Sedes y próximas fechas', hint: 'Dónde atiende el doctor y cuándo', action: 'sedes' },
        { id: 'paciente', label: 'Ya soy paciente', hint: 'Control, ajuste o una duda', action: 'paciente' },
        { id: 'humano', label: 'Hablar con una persona', hint: 'Le responde alguien del consultorio', action: 'humano' },
        { id: 'datos', label: 'Mis datos (ARCO)', hint: 'Ver, corregir o borrar sus datos; BAJA', action: 'datos' },
      ],
      // Sin prometer una hora de respuesta: en horario de atención contesta el equipo del consultorio.
      afterHoursText:
        'Gracias por escribir. Ahora estamos fuera del horario de atención por WhatsApp ({{horario}}). En horario de atención le responde el equipo del consultorio; mientras, puede agendar aquí mismo.',
      // {{respuesta}} = doctor.responseTimePromise («Le respondemos en nuestro horario de atención por WhatsApp.»).
      humanHandoffText: 'Listo, le paso con el consultorio. {{respuesta}}',
      // Horario de atención por WhatsApp: cuándo responde una persona. NO es el horario de consulta de cada sede
      // (sedes[].weeklyHours y visitDays). Por defecto cubre todo el horario de consulta, incluidos los sábados de
      // visita en CDent Súchil (10:00–18:00), para que el bot nunca diga "fuera de horario" mientras el doctor consulta.
      businessHoursLabel: 'Horario de atención por WhatsApp',
      businessHours: [
        ...[1, 2, 3, 4, 5].map((dow) => ({ dow, start: '09:00', end: '19:30' })),
        { dow: 6, start: '09:00', end: '18:00' },
      ],
      // Frases del bot que el doctor puede cambiar (mismas claves que COPY en src/bot/copy.js; ver BOT_TEXT_LIST).
      // confirmedThanks admite {{tutor}}, {{fecha}}, {{hora}} y {{sede}}.
      botTexts: {
        greeting: 'Hola, con gusto le ayudo.',
        menuBody: '¿En qué le podemos ayudar?',
        anythingElse: '¿Le ayudo con algo más?',
        thanks: 'Con gusto. Aquí estamos para lo que necesite.',
        notUnderstood: 'Perdón, no le entendí. Puede usar los botones o escribir *persona* para hablar con el consultorio.',
        missedCallOpen: 'Hola, vimos su llamada. En un momento le marcamos; si prefiere, por aquí le ayudamos: ¿la valoración es para usted o para su hijo/a?',
        missedCallClosed: 'Hola, vimos su llamada. Estamos fuera de horario, pero por aquí le ayudamos: ¿la valoración es para usted o para su hijo/a?',
        reviewPolicy: 'Si no puede venir, avísenos y reprogramamos para liberar el lugar.',
        reviewQuestion: '¿Confirma que asistirá o que nos avisará con anticipación?',
        pendingApproval: 'Su horario queda apartado *por aprobar*: el doctor lo revisa y le confirmamos por aquí en horario de atención.',
        cancelled: 'Entendido, no apartamos la cita. Guardamos sus respuestas por si quiere retomarla después.',
        rescheduled: 'Listo, movimos su cita. La anterior quedó cancelada.',
        confirmedThanks: '¡Gracias{{#tutor}}, {{tutor}}{{/tutor}}! Su cita del {{fecha}} a las {{hora}} quedó confirmada. Le esperamos en {{sede}}.',
        alreadyConfirmed: 'Su cita ya está confirmada. ¡Le esperamos!',
        onWay: '¡Perfecto! Le esperamos. Si se le complica llegar, escríbanos por aquí.',
        declined: 'Entendido. Gracias por avisarnos. Si más adelante quiere retomarlo, escríbanos «agendar».',
        humanWillReply: 'Mensaje recibido. Le responde una persona del consultorio.',
        callRequested: 'Listo. Una persona del consultorio le marca en horario de atención para orientarle (10 a 15 minutos).',
      },
      whatToBring: 'Identificación de la mamá, papá o tutor si el paciente es menor y, si las tiene, radiografías recientes.',
    },
    legal: {
      version: 'v0.2-borrador',
      privacyShort:
        'Aviso de privacidad simplificado. El Dr. Jesús Rodríguez Ibarra (responsable), con consultorio en Juana E. García esq. C. Fray Diego de la Cadena 226B, Barrio de Analco, Durango, Dgo., usa sus datos de contacto para agendar su cita y enviarle recordatorios (finalidades necesarias). ' +
        'Solo si usted lo autoriza, también para avisarle de nuevas fechas (finalidad no necesaria: puede negarse sin que afecte su cita).' +
        PARAGRAPH +
        'Lo que nos cuente sobre la salud dental del paciente es un dato sensible: solo lo usamos con su consentimiento expreso para preparar la valoración. ' +
        'No compartimos sus datos sin su consentimiento, salvo los casos que permite la ley. ' +
        'Puede ejercer sus derechos ARCO o revocar su consentimiento escribiendo "MIS DATOS" o "BAJA" por WhatsApp. Aviso integral: {{aviso}}.',
      // Ruta del aviso integral dentro del sitio; en producción, la URL pública.
      privacyFullUrl: '#/aviso',
      // Fecha de la última actualización del aviso integral (se muestra en la página).
      privacyUpdatedAt: '2026-12-01',
      // Transferencias (Art. 35 LFPDPPP): cada una con su propia casilla, sin premarcar.
      transfers: [
        { id: 'clinica', label: 'A la clínica donde el doctor da consulta, si su cita es ahí (nombre, teléfono y horario de la cita), para recibirle.', requiresConsent: true },
      ],
      // Pendiente de criterio legal: cómo probar el consentimiento (OTP al final del flujo y firma en la primera visita).
      consentEvidenceNote: 'Pendiente de criterio legal: verificación por código (OTP) del WhatsApp y firma en la primera visita.',
      privacyReviewed: false,
      healthConsentText:
        'Autorizo de forma expresa que el Dr. Jesús Rodríguez Ibarra trate los datos de salud que comparta aquí (por ejemplo, lo que he notado en la boca del paciente) solo para preparar la valoración. Si el paciente es menor de edad, declaro ser su madre, padre o tutor.',
      marketingConsentText: 'Quiero recibir por WhatsApp avisos de nuevas fechas, información útil y una invitación a dejar mi reseña (opcional; puedo cancelarlo cuando quiera).',
      // Único aviso de "orienta, no diagnostica": lo usan el resultado del flujo, el bot, la ficha y el pie legal.
      disclaimer: 'Esto orienta, no diagnostica: el diagnóstico y el plan de tratamiento los confirma el doctor en su valoración presencial.',
      publicityNote: 'Publicidad de servicios de salud: aviso ante COFEPRIS por confirmar.',
      publicityNoticeFiled: false,
      // Huella de los textos que cubre el aviso de publicidad presentado (Art. 76: editar puede requerir aviso nuevo).
      publicityNoticeVersion: '',
      publicityNoticeDate: '',
      bannedTerms: [],
      retentionMonths: 12,
    },
    settings: {
      // Anticipo: piloto medido, apagado por defecto (no hay evidencia suficiente para cobrarlo a todos).
      depositsEnabled: false,
      waitlistEnabled: true,
      reviewUrl: '',
      timezone: 'America/Monterrey',
      pricesAreExamples: true,
      currency: 'MXN',
      // Coexistencia WhatsApp Business App + API: abrir la app al menos cada 12 días para no perder la vinculación.
      waAppLastOpenedAt: toISODate(addDays(now, -10)),
    },
  };
}

// ---------------------------------------------------------------------------
// Migración de una config ya editada por el doctor (otra SEED_VERSION). El store primero agrega las claves nuevas
// (fillDefaults); aquí se actualizan listas sin pisar lo que el doctor cambió.

const FACTORY_R11_TYPES = ['val_ortodoncia', 'val_ortopedia'];
const NEW_TEMPLATE_TRIGGERS = ['date_change']; // agregados en SEED_VERSION 7

// Textos de fábrica anteriores de plantillas que cambiaron. Si la plantilla guardada es EXACTAMENTE uno de ellos
// (el doctor no la tocó), se reemplaza por el texto de fábrica actual; si la editó, se respeta.
// tpl_abandono_d2: el texto viejo ofrecía a cualquiera (también a adultos) la guía "¿A qué edad llevar a mi hijo…?".
// Etiquetas de preguntas que cambiaron en SEED_VERSION 8 (se actualizan solo si siguen como venían de fábrica).
const LEGACY_QUESTION_LABELS = [
  { key: 'adulto_banderas', field: 'short', from: 'Encías o pendientes' },
  { key: 'pago', option: 'economico', field: 'label', from: 'Busco la opción más accesible' },
  { key: 'pago', option: 'economico', field: 'short', from: 'La más accesible' },
];

const LEGACY_AAO_PHRASE ='recomienda una primera revisión con un ortodoncista a más tardar a los 7 años';
const CURRENT_AAO_PHRASE = 'recomienda una primera revisión de ortodoncia a más tardar a los 7 años';

// Textos de fábrica anteriores (SEED_VERSION 8) que cambiaron en la 9. Si el valor guardado es EXACTAMENTE uno de
// estos (el doctor no lo tocó), se cambia por el de fábrica actual; si lo editó, se respeta.
// - trustLine: sin comparar con otros («no un coordinador»).
// - afterHoursText / humanHandoffText: sin prometer «a primera hora».
// - nino_prioridad / adolescente: «quien decide» pasó a una variante (routing.messageVariants) según la respuesta de decisor.
export const LEGACY_TEXTS = [
  { path: ['landing', 'trustLine'], from: ['Le atiende el doctor en persona, no un coordinador.'] },
  {
    path: ['messaging', 'afterHoursText'],
    from: ['Gracias por escribir. Ahora estamos fuera del horario de atención por WhatsApp ({{horario}}). Una persona le responde a primera hora; mientras, puede agendar aquí mismo.'],
  },
  { path: ['messaging', 'humanHandoffText'], from: ['Listo, le paso con el consultorio. {{respuesta}} Si es fuera de horario, le respondemos a primera hora.'] },
  {
    path: ['routing', 'messages', 'nino_prioridad'],
    from: ['Según lo que marcó, conviene que el doctor lo revise pronto, mientras su hijo/a está creciendo. Le ofrecemos los primeros espacios disponibles. Es importante que asista quien decide sobre el tratamiento.'],
  },
  {
    path: ['routing', 'messages', 'adolescente'],
    from: ['Le proponemos una valoración de ortodoncia. Lo ideal es que venga con quien decide y que el joven también diga qué le gustaría mejorar.'],
  },
  // SEED_VERSION 10 (DISENO.md "Luz de ventana"): hero y CTA del contrato, la AAO una sola vez, sin duraciones.
  { path: ['landing', 'heroEyebrow'], from: ['Ortodoncia y Ortopedia Maxilar en Durango'] },
  { path: ['landing', 'heroTitle'], from: ['Valoración clara, precios de referencia y cita por WhatsApp, cerca de usted'] },
  {
    path: ['landing', 'heroSubtitle'],
    from: ['Para niños, adolescentes y adultos. En el consultorio de Analco y en días de consulta en clínicas de la región.'],
  },
  { path: ['landing', 'ctaPrimary'], from: ['Agendar valoración'] },
  { path: ['landing', 'ctaWhatsapp'], from: ['Mejor por WhatsApp'] },
  {
    path: ['landing', 'signsNote'],
    from: ['Esta lista es solo informativa, no un diagnóstico. Si nota alguna, el doctor puede valorar si conviene actuar ahora o esperar. La Asociación Americana de Ortodoncia (AAO) recomienda una primera revisión de ortodoncia a más tardar a los 7 años.'],
  },
  {
    path: ['landing', 'guide', 'text'],
    from: ['La Asociación Americana de Ortodoncia (AAO) recomienda una primera revisión de ortodoncia a más tardar a los 7 años. Revisar no es tratar: muchas veces solo se observa.'],
  },
  {
    path: ['landing', 'valorarNoEsTratar', 'text'],
    from: ['A veces la mejor respuesta es esperar y revisar más adelante. Si es así, se lo diremos con claridad y le recordaremos cuándo volver.'],
  },
  { path: ['landing', 'priceNote'], from: ['Precios de ejemplo: el doctor los confirmará. El tratamiento exacto se define en la valoración.'] },
  // SEED_VERSION 11 (cierre del diseño): una sola promesa de respuesta ("en horario de atención", sin "24 h"), la
  // nota del hero sin "Al final" y el consentimiento de marketing que nombra la invitación a reseñar.
  { path: ['landing', 'heroMicro'], from: ['Pocas preguntas, una por pantalla. Al final elige sede y horario.'] },
  {
    path: ['legal', 'marketingConsentText'],
    from: ['Quiero recibir por WhatsApp información útil y avisos de nuevas fechas (opcional; puedo cancelarlo cuando quiera).'],
  },
  {
    path: ['messaging', 'botTexts', 'pendingApproval'],
    from: ['Su horario queda apartado *por aprobar*: el doctor lo revisa en menos de 24 h y le confirmamos por aquí.'],
  },
  {
    path: ['routing', 'messages', 'adulto_revision'],
    from: ['Por lo que nos cuenta, el doctor prefiere revisar su caso antes de confirmar. Elija un horario: queda apartado al tocar el botón; el doctor lo aprueba en menos de 24 h y le avisamos por WhatsApp.'],
  },
];

// Respuestas de fábrica de la SEED_VERSION 10 que cambiaron en la 11 (por id de pregunta frecuente). Si la respuesta
// guardada es EXACTAMENTE la anterior (el doctor no la tocó), se cambia por la actual; si la editó, se respeta.
// - vender: sin el "No." de entrada (promesa absoluta). - pagos: sin el "Sí." (las mensualidades están por confirmar).
// - datos: nombra la invitación a reseñar, que es un aviso con consentimiento.
// - precio: la cifra literal pasó a {precio} (sigue al precio configurado con su estado "de ejemplo").
const V10_FAQ_ANSWERS = {
  precio: 'La valoración cuesta $400 (precio de ejemplo). Si hace falta tratamiento, el doctor le da por escrito el total y la mensualidad.',
  vender: 'No. Valorar no es tratar: a veces la mejor respuesta es esperar. Si es así, se lo decimos y le recordamos cuándo volver.',
  pagos: 'Sí. En la valoración le damos por escrito el total y la mensualidad, para que decida con calma.',
  datos: 'Los usamos para agendar y recordarle su cita. Los avisos de nuevas fechas, solo si usted acepta. Puede pedir verlos, corregirlos o borrarlos (derechos ARCO) desde el aviso de privacidad, o escribir BAJA por WhatsApp para dejar de recibir los avisos.',
};
// "Incluye" de fábrica anterior de la valoración con revisión previa (sin la promesa de "24 h").
const LEGACY_INCLUDES = { 'El doctor revisa sus respuestas antes de confirmar (menos de 24 h)': 'El doctor revisa sus respuestas antes de confirmar' };

// Listas de fábrica de la SEED_VERSION 9 (landing). Si la guardada es IGUAL a la de fábrica anterior (el doctor no la
// tocó), se cambia por la actual; si la editó, se respeta (y en el orden de secciones solo se agrega 'cierre').
const V9_SECTIONS_ORDER = ['hero', 'para_quien', 'sedes', 'precios', 'primera_cita', 'senales', 'valorar', 'doctor', 'casos', 'faq', 'legal'];
const V9_FIRST_VISIT = [
  { title: 'Platicamos', text: 'Nos cuenta qué le preocupa y qué ha notado. Si el paciente es adolescente, también lo escuchamos a él o a ella.' },
  { title: 'Revisión', text: 'El doctor revisa dientes, mordida y crecimiento de los maxilares (los huesos de la boca). Puede tomar fotografías de referencia.' },
  { title: 'Explicación clara', text: 'Le explica lo que encontró sin tecnicismos. Si hacen falta radiografías, le dice para qué y cuánto cuestan.' },
  { title: 'Resumen por escrito', text: 'Opciones, rango de inversión y mensualidad. Usted decide con calma; no tiene que decidir ese día.' },
];
const V9_FAQS = [
  { q: '¿Duele la ortodoncia?', a: 'Los primeros días después de colocar o ajustar el aparato puede haber molestia o presión, que suele pasar en pocos días. El doctor le explica cómo manejarla.' },
  { q: '¿Cuánto dura un tratamiento?', a: 'Depende de cada caso. Como referencia, la ortopedia en niños suele durar de 6 a 18 meses y la ortodoncia con brackets de 18 a 30 meses. En la valoración le damos un rango para su caso.' },
  { q: '¿No es muy pronto para mi hijo?', a: 'La Asociación Americana de Ortodoncia (AAO) recomienda una primera revisión de ortodoncia a más tardar a los 7 años, o antes si nota algo. Revisar no es tratar: muchas veces solo se observa.' },
  { q: '¿Ya es muy tarde para mí?', a: 'Muchos adultos reciben ortodoncia. En la valoración se revisa si es adecuada para su caso.' },
  { q: '¿Puedo pagar en mensualidades?', a: 'Sí. En la valoración le damos por escrito el total y la mensualidad, para que decida con calma.' },
  { q: '¿Necesito seguro dental?', a: 'No hace falta. Le damos por escrito el costo de la valoración, el rango del tratamiento y las formas de pago. Si tiene seguro o convenio, díganos cuál y revisamos si aplica.' },
  { q: '¿Me pueden decir por WhatsApp qué tiene mi hijo?', a: 'Por WhatsApp le orientamos y agendamos, pero el diagnóstico siempre es en persona: requiere revisar la boca y, a veces, radiografías.' },
  { q: '¿Qué pasa si no puedo ir a mi cita?', a: 'Si no puede venir, avísenos por WhatsApp y reprogramamos para liberar el lugar; así puede usarlo otra familia que lo necesite.' },
  { q: '¿Atiende en mi municipio?', a: 'El doctor atiende en Analco (Durango capital) y da consulta en CDent Súchil en fechas programadas. Si su clínica aún no tiene fecha, le anotamos en la lista de espera.' },
  { q: '¿Qué hacen con mis datos?', a: 'Los usamos para agendar y recordarle su cita; los avisos de nuevas fechas o reseñas, solo si usted acepta. Puede pedir verlos, corregirlos o borrarlos (derechos ARCO) desde el aviso de privacidad, o escribir BAJA por WhatsApp para dejar de recibir esos avisos.' },
];
// Duraciones de tratamiento publicadas en la 9 (se quitan: una cifra publicada es una expectativa sin confirmar).
const V9_SERVICE_DURATIONS = {
  ortopedia: '6 a 18 meses (primera fase)', brackets: '18 a 30 meses', esteticos: '18 a 30 meses', alineadores: '12 a 24 meses',
};
// Opciones que ganaron pictograma de línea en la 10 (la landing y el flujo ya no usan emoji).
const OPTION_ICONS = { para_quien: { hijo: 'child', adolescente: 'teen', yo: 'adult', paciente: 'patient', familiar: 'family' }, sede: { otra_ciudad: 'route' } };
const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Nombres de fábrica anteriores de los modificadores (se ven en la traza y en el editor de reglas).
const LEGACY_MODIFIER_NAMES = { M3: ['Score bajo → Nutrir (sin bloquear la reserva)'] };

const getPath = (obj, path) => path.reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);

export const LEGACY_TEMPLATE_BODIES = {
  tpl_abandono_d2: [
    'Hola {{tutor}}, le compartimos la guía "¿A qué edad llevar a mi hijo al ortodoncista?". Si tiene dudas sobre costos o fechas, aquí estamos.',
    'Hola {{tutor}}, en nuestra página está la guía "¿A qué edad llevar a mi hijo a revisión de ortodoncia?". Si tiene dudas sobre costos o fechas, aquí estamos.\n\nResponda BAJA para no recibir más.',
  ],
};

/**
 * Pone al día una config guardada con lo nuevo de fábrica, sin pisar ediciones:
 * - botMenu: cada opción con `action` explícita (las personalizadas sin acción → 'humano').
 * - preguntas: agrega textVariants de fábrica a preguntas cuyo texto no se editó.
 * - plantillas: agrega las de un disparador nuevo (p. ej. 'date_change'), corrige la categoría de las de fábrica
 *   sin editar (p. ej., abandono → marketing) y cambia el texto de fábrica anterior sin editar por el actual
 *   (LEGACY_TEMPLATE_BODIES, p. ej. el seguimiento del día 2).
 * - regla R11 de fábrica con tipo de cita fijo → null (el motor elige por segmento).
 * - textos de fábrica anteriores sin editar (LEGACY_TEXTS, nombre de M3) → los actuales; variantes de mensajes de ruta
 *   solo si el texto general de ese mensaje no se editó.
 * @returns {object} config nueva (no muta la recibida)
 */
export function upgradeConfig(config, defaults = buildConfig()) {
  if (!config || typeof config !== 'object') return config;
  const next = clone(config);
  const messaging = next.messaging || (next.messaging = {});

  if (Array.isArray(messaging.botMenu)) {
    messaging.botMenu = messaging.botMenu.map((item) => (item && !item.action ? { ...item, action: botMenuAction(item) } : item));
  }

  if (Array.isArray(next.questions)) {
    next.questions = next.questions.map((q) => {
      const factory = (defaults.questions || []).find((d) => d.key === q?.key);
      if (!factory?.textVariants || q.textVariants || q.text !== factory.text) return q;
      return { ...q, textVariants: clone(factory.textVariants) };
    });
    // Fase obligatoria de las preguntas reservadas (SEED_VERSION 8: la forma de pago pasó al cierre, después del horario).
    next.questions = next.questions.map((q) => {
      const phase = RESERVED_PHASE[q?.key];
      return phase && (q.phase || 'perfil') !== phase ? { ...q, phase } : q;
    });
    // Etiquetas de fábrica anteriores sin editar → etiqueta de fábrica actual.
    next.questions = next.questions.map((q) => {
      const legacy = LEGACY_QUESTION_LABELS.filter((l) => l.key === q?.key);
      const factory = (defaults.questions || []).find((d) => d.key === q?.key);
      if (!legacy.length || !factory) return q;
      let out = q;
      for (const l of legacy) {
        if (!l.option) {
          if (out[l.field] === l.from && factory[l.field] != null) out = { ...out, [l.field]: factory[l.field] };
          continue;
        }
        const fo = (factory.options || []).find((o) => o.id === l.option);
        if (!fo || fo[l.field] == null) continue;
        out = { ...out, options: (out.options || []).map((o) => (o.id === l.option && o[l.field] === l.from ? { ...o, [l.field]: fo[l.field] } : o)) };
      }
      return out;
    });
  }

  if (Array.isArray(messaging.templates)) {
    const factoryTemplates = defaults.messaging?.templates || [];
    messaging.templates = messaging.templates.map((t) => {
      const factory = factoryTemplates.find((d) => d.id === t?.id);
      if (!factory) return t;
      // Texto de fábrica anterior sin editar → texto (y categoría) de fábrica actual.
      if ((LEGACY_TEMPLATE_BODIES[t.id] || []).includes(t.body)) return { ...t, body: factory.body, category: factory.category };
      return factory.body === t.body && factory.category !== t.category ? { ...t, category: factory.category } : t;
    });
    // Solo disparadores nuevos de esta versión: una plantilla que el doctor borró no se vuelve a agregar.
    for (const factory of factoryTemplates.filter((t) => NEW_TEMPLATE_TRIGGERS.includes(t.trigger))) {
      const exists = messaging.templates.some((t) => t.id === factory.id || t.trigger === factory.trigger);
      if (!exists) messaging.templates.push(clone(factory));
    }
  }

  // Frase de fábrica anterior que, sin especialidad verificada, insinuaba el título ("con un ortodoncista").
  const replaceLegacy = (value) => {
    if (typeof value === 'string') return value.split(LEGACY_AAO_PHRASE).join(CURRENT_AAO_PHRASE);
    if (Array.isArray(value)) return value.map(replaceLegacy);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaceLegacy(v)]));
    return value;
  };
  if (next.landing) next.landing = replaceLegacy(next.landing);
  if (next.routing?.messages) next.routing.messages = replaceLegacy(next.routing.messages);

  // Textos de fábrica anteriores sin editar → texto de fábrica actual.
  for (const { path, from } of LEGACY_TEXTS) {
    const parent = getPath(next, path.slice(0, -1));
    const key = path[path.length - 1];
    const factory = getPath(defaults, path);
    if (parent && typeof parent === 'object' && from.includes(parent[key]) && typeof factory === 'string') parent[key] = factory;
  }
  if (Array.isArray(next.routing?.modifiers)) {
    const factoryMods = defaults.routing?.modifiers || [];
    next.routing.modifiers = next.routing.modifiers.map((m) => {
      const factory = factoryMods.find((d) => d.id === m?.id);
      return factory && (LEGACY_MODIFIER_NAMES[m.id] || []).includes(m.name) ? { ...m, name: factory.name } : m;
    });
  }
  // Variantes de mensajes de ruta (nuevas en la 9; fillDefaults las agrega). Si el doctor editó el texto general de
  // ese mensaje, las variantes de fábrica ya no le corresponden: se quitan para que su texto se use siempre.
  const variants = next.routing?.messageVariants;
  if (variants && typeof variants === 'object') {
    for (const [key, list] of Object.entries(defaults.routing?.messageVariants || {})) {
      const edited = next.routing.messages?.[key] !== defaults.routing?.messages?.[key];
      if (edited && JSON.stringify(variants[key]) === JSON.stringify(list)) delete variants[key];
    }
  }

  const rules = next.routing?.rules;
  if (Array.isArray(rules)) {
    next.routing.rules = rules.map((r) =>
      r?.id === 'R11' && !r.when && r.name === 'Por defecto' && FACTORY_R11_TYPES.includes(r.action?.appointmentTypeId)
        ? { ...r, action: { ...r.action, appointmentTypeId: null } }
        : r,
    );
  }

  // SEED_VERSION 10: listas de la landing sin editar → las de fábrica; orden editado → solo se agrega 'cierre'.
  const landing = next.landing;
  const factoryLanding = defaults.landing || {};
  if (landing && typeof landing === 'object') {
    if (sameJSON(landing.firstVisit, V9_FIRST_VISIT) && Array.isArray(factoryLanding.firstVisit)) landing.firstVisit = clone(factoryLanding.firstVisit);
    if (sameJSON(landing.faqs, V9_FAQS) && Array.isArray(factoryLanding.faqs)) landing.faqs = clone(factoryLanding.faqs);
    // SEED_VERSION 11: respuestas de fábrica anteriores sin editar → las actuales (por id).
    if (Array.isArray(landing.faqs)) {
      landing.faqs = landing.faqs.map((f) => {
        const factory = (factoryLanding.faqs || []).find((d) => d.id === f?.id);
        return factory && V10_FAQ_ANSWERS[f.id] === f.a ? { ...f, a: factory.a } : f;
      });
    }
    if (Array.isArray(landing.sectionsOrder)) {
      if (sameJSON(landing.sectionsOrder, V9_SECTIONS_ORDER) && Array.isArray(factoryLanding.sectionsOrder)) {
        landing.sectionsOrder = [...factoryLanding.sectionsOrder];
      } else if (!landing.sectionsOrder.includes('cierre')) {
        const at = landing.sectionsOrder.indexOf('legal');
        landing.sectionsOrder = at < 0 ? [...landing.sectionsOrder, 'cierre'] : [...landing.sectionsOrder.slice(0, at), 'cierre', ...landing.sectionsOrder.slice(at)];
      }
    }
  }
  // Duraciones de tratamiento de fábrica anteriores sin editar → "Se define en la valoración".
  if (Array.isArray(next.services)) {
    next.services = next.services.map((x) => {
      const factory = (defaults.services || []).find((d) => d.id === x?.id);
      return factory && V9_SERVICE_DURATIONS[x.id] === x.durationText ? { ...x, durationText: factory.durationText } : x;
    });
  }
  // Pictogramas de línea en las opciones de fábrica que aún no tienen uno.
  if (Array.isArray(next.questions)) {
    next.questions = next.questions.map((q) => {
      const icons = OPTION_ICONS[q?.key];
      if (!icons || !Array.isArray(q.options)) return q;
      return { ...q, options: q.options.map((o) => (o && icons[o.id] && !o.icon ? { ...o, icon: icons[o.id] } : o)) };
    });
  }
  // Tipos de cita de fábrica: duración e "Incluye / No incluye" quedan sin confirmar hasta que el doctor lo diga.
  if (Array.isArray(next.appointmentTypes)) {
    next.appointmentTypes = next.appointmentTypes.map((t) => {
      const factory = (defaults.appointmentTypes || []).find((d) => d.id === t?.id);
      if (!factory) return t;
      const out = { ...t };
      if (!('durationConfirmed' in out)) out.durationConfirmed = false;
      if (!('includesConfirmed' in out)) out.includesConfirmed = false;
      if (!('notIncludes' in out) && Array.isArray(factory.notIncludes)) out.notIncludes = clone(factory.notIncludes);
      if (Array.isArray(out.includes)) out.includes = out.includes.map((item) => LEGACY_INCLUDES[item] || item);
      return out;
    });
  }
  return next;
}

// ---------------------------------------------------------------------------
// Leads y citas de demostración (coherentes con el motor)

const contact = (name, whatsapp, relation, patientName, extra = {}) => ({ name, whatsapp, relation, patientName, privacy: true, marketing: false, ...extra });

/** Definiciones: answers + canal + qué pasó después (book / past / status). */
function demoSpecs() {
  return [
    {
      minutesAgo: 26 * 60, channel: 'web', firstResponseSec: 2, contacted: 12,
      answers: { para_quien: 'hijo', edad: 8, sede: 'analco', consent_salud: true, ninos_senales: ['mordida_cruzada', 'respira_boca'], ronca_pediatra: 'no', revisado_antes: 'si_recomendaron', decisor: 'yo_decido', pago: 'mensualidades', fuente: 'google', contacto: contact('Laura Hernández', '618 555 0101', 'Mamá', 'Sofía Hernández') },
      book: { minDays: 2, status: 'confirmada' },
    },
    {
      minutesAgo: 3 * 24 * 60, channel: 'aliada', source: 'CDent Súchil (QR en recepción)', firstResponseSec: 6, contacted: 25,
      answers: { para_quien: 'hijo', edad: 9, sede: 'suchil', consent_salud: true, ninos_senales: ['encimados'], revisado_antes: 'no', decisor: 'decide_otro', pago: 'opciones', fuente: 'clinica', contacto: contact('Ana Ríos', '618 555 0102', 'Mamá', 'Mateo Ríos') },
      book: { status: 'pendiente' },
    },
    {
      minutesAgo: 2 * 24 * 60, channel: 'whatsapp', source: 'Instagram (enlace en bio)', firstResponseSec: 5, contacted: 9,
      answers: { para_quien: 'hijo', edad: 7, sede: 'cuellar', consent_salud: true, ninos_senales: ['menton'], revisado_antes: 'si_nada', decisor: 'yo_decido', pago: 'mensualidades', fuente: 'redes', contacto: contact('Jorge Castro', '618 555 0103', 'Papá', 'Regina Castro') },
      notes: 'Pidió Clínica Dental Cuellar: sede por confirmar, en lista de espera.',
    },
    {
      minutesAgo: 20 * 60, channel: 'web', firstResponseSec: 2, contacted: 40,
      answers: { para_quien: 'adolescente', edad: 14, sede: 'analco', consent_salud: true, teen_motivo: 'estetica', teen_quiere: 'no_se', teen_molesta: 'Que en las fotos se me ven chuecos los de enfrente.', decisor: 'yo_decido', pago: 'mensualidades', fuente: 'redes', contacto: contact('Patricia Soto', '618 555 0104', 'Mamá', 'Valeria Soto', { marketing: true }) },
      book: { minDays: 3, status: 'pendiente' },
    },
    {
      minutesAgo: 4 * 24 * 60, channel: 'whatsapp', source: 'Anuncio Click-to-WhatsApp', firstResponseSec: 4, contacted: 7,
      answers: { para_quien: 'adolescente', edad: 15, sede: 'suchil', consent_salud: true, teen_motivo: 'mordida', teen_quiere: 'si', teen_molesta: '', decisor: 'yo_decido', pago: 'contado', fuente: 'anuncio', contacto: contact('Rocío Martínez', '618 555 0105', 'Mamá', 'Diego Martínez') },
      book: { status: 'confirmada', index: 1 },
    },
    {
      minutesAgo: 30 * 60, channel: 'web', firstResponseSec: 2, contacted: 18,
      answers: { para_quien: 'yo', edad: 29, sede: 'analco', consent_salud: true, adulto_motivo: 'alinear', adulto_preferencia: 'alineadores', adulto_banderas: 'no', fecha_importante: 'si_6m', pago: 'mensualidades', fuente: 'google', contacto: contact('Ana Paula Gutiérrez', '618 555 0106', 'Paciente', '') },
      book: { minDays: 1, status: 'confirmada' },
    },
    {
      minutesAgo: 5 * 60, channel: 'whatsapp', source: 'Facebook', firstResponseSec: 7, contacted: null,
      answers: { para_quien: 'yo', edad: 41, sede: 'analco', consent_salud: true, adulto_motivo: 'mordida', adulto_preferencia: 'recomiende', adulto_banderas: 'si', fecha_importante: 'no', pago: 'opciones', fuente: 'redes', contacto: contact('Roberto Salas', '618 555 0107', 'Paciente', '') },
      book: { minDays: 4 },
    },
    {
      minutesAgo: 2 * 60, channel: 'web', firstResponseSec: 2, contacted: null,
      answers: { para_quien: 'yo', edad: 35, sede: 'analco', consent_salud: true, adulto_motivo: 'atm', adulto_preferencia: 'brackets', adulto_banderas: 'no_se', fecha_importante: 'no', pago: 'mensualidades', fuente: 'dentista', contacto: contact('Carmen Villarreal', '618 555 0108', 'Paciente', '') },
      book: { minDays: 5, index: 2 },
    },
    {
      minutesAgo: 3 * 24 * 60, channel: 'web', firstResponseSec: 2, contacted: 60, notes: 'Recordar revisión a los 6 años.',
      answers: { para_quien: 'hijo', edad: 4, sede: 'analco', consent_salud: true, ninos_senales: ['nada'], revisado_antes: 'no', decisor: 'yo_decido', pago: 'opciones', fuente: 'redes', contacto: contact('Daniela Torres', '618 555 0109', 'Mamá', 'Emiliano Torres', { marketing: true }) },
    },
    {
      minutesAgo: 40, channel: 'whatsapp', firstResponseSec: 3, contacted: null,
      answers: { para_quien: 'paciente', sede: 'analco', consent_salud: true, paciente_necesita: 'roto', fuente: 'otro', contacto: contact('Jorge Luis Peña', '618 555 0110', 'Paciente', 'Jorge Luis Peña') },
    },
    {
      minutesAgo: 2 * 24 * 60, channel: 'whatsapp', firstResponseSec: 4, contacted: 5,
      answers: { para_quien: 'paciente', sede: 'analco', consent_salud: true, paciente_necesita: 'control', fuente: 'otro', contacto: contact('Mónica Ramírez', '618 555 0111', 'Mamá', 'Lucía Ramírez') },
      book: { today: true, status: 'confirmada' },
    },
    {
      minutesAgo: 6 * 24 * 60, channel: 'whatsapp', source: 'Google Maps', firstResponseSec: 5, contacted: 14,
      answers: { para_quien: 'yo', edad: 33, sede: 'analco', consent_salud: true, adulto_motivo: 'general', adulto_preferencia: 'recomiende', adulto_banderas: 'no', fecha_importante: 'no', pago: 'economico', fuente: 'google', contacto: contact('Fernando Ortiz', '618 555 0112', 'Paciente', '') },
    },
    {
      minutesAgo: 24 * 60, channel: 'web', firstResponseSec: 2, contacted: 95,
      answers: { para_quien: 'yo', edad: 25, sede: 'otra_ciudad', consent_salud: true, adulto_motivo: 'alinear', adulto_preferencia: 'alineadores', adulto_banderas: 'no', fecha_importante: 'no', pago: 'opciones', fuente: 'redes', contacto: contact('Mariana López', '871 555 0113', 'Paciente', '') },
      notes: 'Vive en Torreón. Ofrecer llamada de orientación de 15 minutos.',
    },
    {
      minutesAgo: 8 * 24 * 60, channel: 'whatsapp', source: 'Anuncio Click-to-WhatsApp', firstResponseSec: 6, contacted: 30,
      ctx: { priceOnly: true },
      answers: { para_quien: 'hijo', edad: 10, sede: 'suchil', consent_salud: false, decisor: 'otra_persona', pago: 'economico', fuente: 'anuncio', contacto: contact('Gabriela Flores', '618 555 0114', 'Mamá', 'Santiago Flores') },
      notes: 'Prefirió no compartir datos de salud. Solo preguntó precio.',
    },
    {
      minutesAgo: 25, channel: 'whatsapp', source: 'Instagram', firstResponseSec: 4, contacted: null,
      ctx: { completed: true },
      answers: { para_quien: 'hijo', edad: 6, sede: 'analco', consent_salud: true, ninos_senales: ['dedo', 'encimados'], dedo_edad: 'todavia', revisado_antes: 'no', decisor: 'yo_decido', pago: 'mensualidades', fuente: 'redes', contacto: contact('Camila Medina', '618 555 0115', 'Mamá', 'Nicolás Medina') },
    },
    {
      minutesAgo: 2 * 24 * 60, channel: 'aliada', source: 'Dentista Durango (referido)', firstResponseSec: 8, contacted: 50,
      ctx: { completed: true },
      answers: { para_quien: 'hijo', edad: 11, sede: 'dentista-durango', consent_salud: true, ninos_senales: ['salidos'], revisado_antes: 'si_recomendaron', decisor: 'yo_decido', pago: 'mensualidades', fuente: 'dentista', contacto: contact('Verónica Aguilar', '618 555 0116', 'Mamá', 'Tomás Aguilar') },
    },
    {
      channel: 'web', firstResponseSec: 2, contacted: 20, status: 'plan_presentado',
      answers: { para_quien: 'adolescente', edad: 16, sede: 'analco', consent_salud: true, teen_motivo: 'recomendado', teen_quiere: 'si', teen_molesta: '', decisor: 'yo_decido', pago: 'mensualidades', fuente: 'dentista', contacto: contact('Teresa Vázquez', '618 555 0117', 'Mamá', 'Daniela Vázquez') },
      past: { daysAgo: 6, time: '17:00', status: 'asistio' },
    },
    {
      channel: 'whatsapp', firstResponseSec: 5, contacted: 8, status: 'inicio',
      answers: { para_quien: 'adolescente', edad: 13, sede: 'analco', consent_salud: true, teen_motivo: 'mordida', teen_quiere: 'si', teen_molesta: '', decisor: 'yo_decido', pago: 'mensualidades', fuente: 'familiar', contacto: contact('Sergio Navarro', '618 555 0118', 'Papá', 'Pablo Navarro') },
      past: { daysAgo: 13, time: '11:00', status: 'asistio' },
    },
    {
      channel: 'web', firstResponseSec: 2, contacted: 35, status: 'perdido', lossReason: 'no_show',
      answers: { para_quien: 'yo', edad: 38, sede: 'analco', consent_salud: true, adulto_motivo: 'mordida', adulto_preferencia: 'brackets', adulto_banderas: 'no', fecha_importante: 'no', pago: 'opciones', fuente: 'google', contacto: contact('Isabel Cruz', '618 555 0119', 'Paciente', '') },
      past: { daysAgo: 7, time: '18:00', status: 'no_show' },
    },
    {
      channel: 'whatsapp', source: 'Instagram', firstResponseSec: 4, contacted: 11, status: 'perdido', lossReason: 'precio', maxStage: 4,
      answers: { para_quien: 'yo', edad: 27, sede: 'analco', consent_salud: true, adulto_motivo: 'alinear', adulto_preferencia: 'alineadores', adulto_banderas: 'no', fecha_importante: 'no', pago: 'economico', fuente: 'redes', contacto: contact('Andrea Morales', '618 555 0120', 'Paciente', '') },
      past: { daysAgo: 10, time: '12:00', status: 'asistio' },
    },
  ];
}

function pickFutureSlot(config, appointments, { sedeId, typeId, priority, now, book }) {
  if (book.today) {
    const today = slotsFor(config, appointments, { sedeId, typeId, priority, fromDate: now, days: 1, now: startOfDay(now) });
    const later = today.filter((s) => new Date(s.start) >= addMinutes(now, 60));
    if (later.length) return later[0];
  }
  const slots = slotsFor(config, appointments, { sedeId, typeId, priority, now, days: 42 }).filter(
    (s) => daysBetween(now, s.date) >= (book.minDays ?? 0),
  );
  return slots[book.index ?? 0] || slots[0] || null;
}

function addTimeline(lead, at, text) {
  lead.timeline.push({ at: new Date(at).toISOString(), text });
}

function buildDemoData(config, now) {
  const leads = [];
  const appointments = [];
  const events = [];

  for (const spec of demoSpecs()) {
    const pastStart = spec.past ? atTime(previousWeekday(addDays(now, -spec.past.daysAgo)), spec.past.time) : null;
    const createdAt = pastStart ? addDays(pastStart, -3) : addMinutes(now, -(spec.minutesAgo || 60));
    let lead = buildLead(
      config,
      {
        answers: spec.answers,
        channel: spec.channel,
        source: spec.source,
        ctx: spec.ctx,
        notes: spec.notes,
        createdAt,
        contactedAt: spec.contacted != null ? addMinutes(createdAt, spec.contacted) : null,
        firstResponseSec: spec.firstResponseSec,
      },
      { now, appointments, leads },
    );
    events.push({ id: uid('ev'), at: lead.createdAt, type: 'lead_created', leadId: lead.id, channel: lead.channel });
    if (lead.contactedAt) addTimeline(lead, lead.contactedAt, 'Primer contacto humano por WhatsApp');

    const typeId = lead.route.action.appointmentTypeId || defaultTypeId(config);
    const priority = Boolean(lead.route.action.priority) || lead.score.tier === 'prioridad';
    let appointment = null;

    if (spec.book && lead.sedeId) {
      const slot = pickFutureSlot(config, appointments, { sedeId: lead.sedeId, typeId, priority, now, book: spec.book });
      if (slot) {
        appointment = buildAppointment(
          config,
          { leadId: lead.id, sedeId: lead.sedeId, typeId, start: slot.start, priority, status: spec.book.status, createdAt: addMinutes(createdAt, 3), confirmedAt: now },
          { now },
        );
      }
    } else if (spec.past) {
      appointment = buildAppointment(
        config,
        { leadId: lead.id, sedeId: lead.sedeId, typeId, start: pastStart, priority, status: spec.past.status, createdAt: addMinutes(createdAt, 3), confirmedAt: addDays(pastStart, -2) },
        { now },
      );
    }

    if (appointment) {
      if (appointment.status !== 'pendiente' && appointment.status !== 'por_aprobar') {
        appointment.reminders = appointment.reminders.map((r) =>
          r.trigger === 'before_72h' && r.status === 'enviado' ? { ...r, status: 'respondido' } : r,
        );
      }
      appointments.push(appointment);
      lead.appointmentId = appointment.id;
      lead.flags = { ...lead.flags, expectationsSent: true, waitlist: false };
      addTimeline(lead, appointment.createdAt, `Cita agendada: ${config.appointmentTypes.find((t) => t.id === appointment.typeId)?.name}`);
      if (appointment.confirmedAt) addTimeline(lead, appointment.confirmedAt, 'Confirmó con el botón del recordatorio');
      if (appointment.status === 'asistio') addTimeline(lead, appointment.start, 'Asistió a la valoración');
      if (appointment.status === 'no_show') addTimeline(lead, appointment.end, 'No asistió; se envió mensaje para reprogramar');
      events.push({ id: uid('ev'), at: appointment.createdAt, type: 'appointment_created', leadId: lead.id, appointmentId: appointment.id });
      lead = rescoreLead(config, lead, { now, appointments, leads });
    }

    lead.status = spec.status || (appointment ? APPOINTMENT_TO_LEAD_STATUS[appointment.status] || 'agendado' : initialLeadStatus(lead.route));
    lead.lossReason = spec.lossReason || null;
    lead.maxStage = Math.max(nextMaxStage(lead, appointment), spec.maxStage || 0);
    if (spec.status === 'plan_presentado') addTimeline(lead, addDays(pastStart, 1), 'Plan escrito enviado por WhatsApp');
    if (spec.status === 'inicio') addTimeline(lead, addDays(pastStart, 4), 'Inició tratamiento');
    if (spec.status === 'perdido') addTimeline(lead, addDays(pastStart, 2), `Perdido: ${spec.lossReason}`);
    leads.push(lead);
  }
  return { leads, appointments, events: events.sort((a, b) => a.at.localeCompare(b.at)) };
}

/** Estado inicial completo { config, leads, appointments, events, meta }. */
export function buildSeed(now = new Date()) {
  const config = buildConfig(now);
  const { leads, appointments, events } = buildDemoData(config, now);
  const stamp = now.toISOString();
  return {
    config,
    leads,
    appointments,
    events,
    meta: { seedVersion: SEED_VERSION, seededAt: stamp, updatedAt: stamp, dirty: false },
  };
}
