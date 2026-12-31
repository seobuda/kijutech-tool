// Panel de Automatizaciones (paso 6E): registro de todas las automatizaciones de Operaciones, con sus
// valores por defecto (los que antes estaban fijos en el código), validación, lectura y guardado.
// En la base de datos (ops_automations) solo se guarda lo que el usuario cambia; el resto son estos valores.
// Los cambios quedan en ops_automation_changes. Las funciones que envían avisos leen siempre de aquí.
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAutomationChanges, opsAutomations, opsClickupWatch, users } from '@/lib/db/schema';

export type FieldDef = {
  key: string;
  label: string;
  type: 'number' | 'times' | 'time' | 'bool';
  unit?: string;
  min?: number;
  max?: number;
  default: number | string | boolean;
  help?: string;
};

export type PlaceholderDef = {
  name: string;
  label: string;
  sample: string; // ya escapado (HTML)
  optional?: boolean; // si está vacío, desaparece la línea que lo contiene
  required?: boolean;
};

export type AutomationDef = {
  key: string;
  title: string;
  what: string; // qué hace y cuándo, en una frase
  fields: FieldDef[];
  canDisable: boolean;
  template?: { default: string; placeholders: PlaceholderDef[] };
  link?: { href: string; label: string };
  testNote?: string; // qué manda «Enviarme una prueba» cuando no hay texto editable
  defaultEnabled?: boolean; // si no se ha guardado nada (por defecto, encendida)
};

export const AUTOMATIONS: AutomationDef[] = [
  {
    key: 'new_request',
    title: 'Aviso de encargo nuevo',
    what: 'Cuando se crea un encargo (o llega uno desde ClickUp), avisa por Telegram a su responsable con los botones del flujo.',
    canDisable: true,
    fields: [
      {
        key: 'onlyToday',
        label: 'Encargos de otro día: avisar el día que toca',
        type: 'bool',
        default: true,
        help: 'El aviso sale ese día a su hora de entrada (o el último día que trabaja antes). Los de hoy, sin fecha o urgentes avisan al momento'
      }
    ],
    template: {
      default:
        '📌 <b>Nuevo encargo</b>{etiqueta}\n<b>{tarea}</b>\n📂 Lista: {lista}\n📅 Entrega: <b>{fecha}</b>\n👤 Cliente: {cliente}\n\n{resumen}\n\n🔗 <a href="{url}">Abrir la tarea en ClickUp</a>',
      placeholders: [
        { name: 'tarea', label: 'Título del encargo', sample: 'Revisar la home de RF Serveis', required: true },
        { name: 'lista', label: 'Lista de ClickUp', sample: 'Web · RF Serveis' },
        { name: 'fecha', label: 'Fecha de entrega', sample: 'vie, 31 oct', optional: true },
        { name: 'cliente', label: 'Cliente', sample: 'RF Serveis', optional: true },
        { name: 'resumen', label: 'Resumen del resultado esperado', sample: 'La home carga rápido y el título es claro.', optional: true },
        { name: 'url', label: 'Enlace a la tarea', sample: 'https://app.clickup.com/t/ejemplo', optional: true },
        { name: 'etiqueta', label: 'Etiqueta (p. ej. «reasignado»), ya con formato', sample: '', }
      ]
    }
  },
  {
    key: 'reminder_unanswered',
    title: 'Recordatorio sin respuesta',
    what: 'Si nadie pulsa ningún botón de un encargo en un tiempo de jornada laboral de su responsable, le manda un único recordatorio.',
    canDisable: true,
    fields: [{ key: 'minutes', label: 'Tiempo sin respuesta', type: 'number', unit: 'min laborables', min: 15, max: 480, default: 120 }],
    template: {
      default: '⏰ <b>Recordatorio</b>: este encargo sigue sin empezar.\n<b>{tarea}</b>\n📅 Entrega: <b>{fecha}</b>\n🔗 <a href="{url}">Abrir la tarea en ClickUp</a>',
      placeholders: [
        { name: 'nombre', label: 'Nombre de la persona', sample: 'Mayelin' },
        { name: 'tarea', label: 'Título del encargo', sample: 'Revisar la home de RF Serveis', required: true },
        { name: 'fecha', label: 'Fecha de entrega', sample: '2026-10-31', optional: true },
        { name: 'cliente', label: 'Cliente', sample: 'RF Serveis', optional: true },
        { name: 'url', label: 'Enlace a la tarea', sample: 'https://app.clickup.com/t/ejemplo', optional: true }
      ]
    }
  },
  {
    key: 'reminder_later',
    title: 'Recordatorio tras «Más tarde»',
    what: 'Si alguien pulsó «Más tarde», el encargo vence hoy y a mitad de su jornada sigue sin empezar, le manda un recordatorio.',
    canDisable: true,
    fields: [{ key: 'dayPct', label: 'Punto de la jornada', type: 'number', unit: '% de la jornada', min: 10, max: 90, default: 50, help: '50 = a mitad de la jornada de esa persona' }],
    template: {
      default: '⏰ <b>Recordatorio</b>: este encargo sigue sin empezar y vence hoy.\n<b>{tarea}</b>\n📅 Entrega: <b>{fecha}</b>\n🔗 <a href="{url}">Abrir la tarea en ClickUp</a>',
      placeholders: [
        { name: 'nombre', label: 'Nombre de la persona', sample: 'Mayelin' },
        { name: 'tarea', label: 'Título del encargo', sample: 'Revisar la home de RF Serveis', required: true },
        { name: 'fecha', label: 'Fecha de entrega', sample: '2026-10-30', optional: true },
        { name: 'cliente', label: 'Cliente', sample: 'RF Serveis', optional: true },
        { name: 'url', label: 'Enlace a la tarea', sample: 'https://app.clickup.com/t/ejemplo', optional: true }
      ]
    }
  },
  {
    key: 'daily_team',
    title: 'Resumen diario del equipo',
    what: 'Cada día laborable, a la hora de entrada de cada persona, le manda sus tareas vencidas y de hoy (si no tiene ninguna, no manda nada).',
    canDisable: true,
    link: { href: '/dashboard/operaciones/equipo', label: 'La hora de entrada y los días se editan en la ficha de Equipo' },
    fields: [{ key: 'windowMin', label: 'Margen si el servidor estaba apagado', type: 'number', unit: 'min', min: 30, max: 360, default: 180, help: 'Pasado este margen, ese día ya no se envía' }],
    template: {
      default: '☀️ <b>Buenos días, {nombre}</b>\n\n{vencidas}\n\n{hoy}',
      placeholders: [
        { name: 'nombre', label: 'Nombre de la persona', sample: 'Mayelin', required: true },
        { name: 'vencidas', label: 'Lista de tareas vencidas (con su título)', sample: '<b>⚠️ Vencidas (1)</b>\n• Revisar la home <i>(Web · 29 oct)</i>', optional: true },
        { name: 'hoy', label: 'Lista de tareas de hoy (con su título)', sample: '<b>📅 Para hoy (2)</b>\n• Publicar el artículo <i>(Blog · hoy)</i>\n• Enviar el informe <i>(SEO · hoy)</i>', optional: true },
        { name: 'fecha', label: 'Fecha de hoy', sample: 'jue, 30 oct' }
      ]
    }
  },
  {
    key: 'jornada',
    title: 'Jornada real',
    what: 'A su hora de entrada da los buenos días a cada persona con sus tareas y botones para empezar; registra descansos, comida, salidas con motivo y la salida, y retiene los avisos mientras está fuera. Sustituye al resumen diario del equipo mientras está encendida.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/operaciones/jornada', label: 'Registros y correcciones en Equipo → Jornada' },
    testNote: 'Te manda el mensaje de buenos días con tus tareas y los botones de la jornada.',
    fields: [
      { key: 'repingMin', label: 'Volver a avisar si no empieza', type: 'number', unit: 'min', min: 5, max: 60, default: 10 },
      { key: 'maxPings', label: 'Avisos máximos sin respuesta', type: 'number', unit: 'avisos', min: 1, max: 10, default: 4, help: 'Después, sale en tu resumen como «no empezó»' },
      { key: 'emailPing', label: 'Avisar también por correo', type: 'bool', default: true, help: 'Desde el buzón del agente, al correo de ClickUp de la persona' },
      { key: 'breakQuotaMin', label: 'Cupo diario de descansos', type: 'number', unit: 'min', min: 0, max: 120, default: 20, help: 'Por encima, sale marcado en tu resumen y en la pestaña Jornada' },
      { key: 'lunchMarginMin', label: 'Margen de la comida', type: 'number', unit: 'min', min: 0, max: 60, default: 10, help: 'Tras la duración de la ficha más este margen, el bot pregunta si ha vuelto' },
      { key: 'autoCloseMin', label: 'Cierre automático tras el horario', type: 'number', unit: 'min', min: 5, max: 480, default: 120, help: 'Si no marcó «Termino», la jornada se cierra sola (marcada) y se le pregunta al día siguiente' },
      { key: 'holdNotices', label: 'Retener avisos mientras está fuera', type: 'bool', default: true, help: 'En pausa, tras terminar o ausente: los avisos no urgentes esperan a que vuelva' }
    ]
  },
  {
    key: 'tiempos',
    title: 'Tiempos de tarea',
    what: 'Mide el tiempo real de cada tarea con la jornada (una tarea activa a la vez; las pausas no cuentan). Al empezar pide una estimación de un toque y al terminar enseña cómo ha ido. Si una tarea pasa del margen de su tipo, pide el motivo y la URL. Necesita la Jornada real encendida.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/operaciones/tiempos', label: 'Márgenes y tiempos en Equipo → Tiempos' },
    fields: [
      { key: 'askEstimate', label: 'Pedir estimación al empezar', type: 'bool', default: true, help: 'Tres opciones de un toque alrededor de lo habitual del tipo; se puede saltar' },
      { key: 'askJustify', label: 'Pedir motivo y URL si pasa del margen', type: 'bool', default: true },
      { key: 'precisionPct', label: 'Tolerancia de la precisión', type: 'number', unit: '%', min: 5, max: 50, default: 20, help: 'Acierta si lo real queda dentro de este % de lo estimado (mínimo 5 min), por arriba o por abajo' },
      { key: 'minSamples', label: 'Tareas para proponer un margen', type: 'number', unit: 'tareas', min: 3, max: 50, default: 8, help: 'Con estas tareas terminadas de un tipo, la pestaña Tiempos propone su margen real' }
    ]
  },
  {
    key: 'owner_sla',
    title: 'Plazos de lo que espera de ti',
    what: 'Nada que necesite tu decisión espera en silencio: si una revisión, un bloqueo o una respuesta a un correo de cliente pasa de su plazo, te lo recuerda una vez con sus botones (de lunes a viernes, de 8:00 a 20:00 en tu zona).',
    canDisable: true,
    testNote: 'Te manda un recordatorio de ejemplo.',
    link: { href: '/dashboard/operaciones/bandeja', label: 'Lo pendiente está en Mi bandeja' },
    fields: [
      { key: 'reviewH', label: 'Revisión sin decidir', type: 'number', unit: 'h', min: 1, max: 168, default: 24 },
      { key: 'blockerH', label: 'Bloqueo escalado sin responder', type: 'number', unit: 'h', min: 1, max: 48, default: 2, help: 'Alguien del equipo está parado esperando' },
      { key: 'emailH', label: 'Respuesta a un correo de cliente sin decidir', type: 'number', unit: 'h', min: 1, max: 72, default: 4 },
      { key: 'topEmailH', label: 'Ídem si el cliente es de nivel Top', type: 'number', unit: 'h', min: 1, max: 24, default: 1 }
    ]
  },
  {
    key: 'reports',
    title: 'Informes',
    what: 'Parte de la mañana (quién ha empezado, quién falta y qué se cae, lo que vence hoy y lo que espera de ti), informe semanal del lunes (equipo, clientes, agente y sistema) y, el primer día laborable del mes, el aviso de que los borradores del trabajo del mes por cliente están listos. Llegan por Telegram; el detalle está en Operaciones → Informes y el semanal también por correo.',
    canDisable: true,
    testNote: 'Te manda el parte de la mañana de hoy.',
    link: { href: '/dashboard/operaciones/informes', label: 'Informes en Operaciones → Informes' },
    fields: [
      { key: 'morning', label: 'Parte de la mañana', type: 'bool', default: true },
      { key: 'morningTime', label: 'Hora del parte', type: 'time', default: '09:30', help: 'Hora de Madrid, de lunes a viernes. Si no hay nada que decir, no se envía.' },
      { key: 'weekly', label: 'Informe semanal (lunes)', type: 'bool', default: true },
      { key: 'weeklyTime', label: 'Hora del semanal', type: 'time', default: '08:30' },
      { key: 'weeklyEmail', label: 'Copia del semanal por correo', type: 'bool', default: true, help: 'Desde el buzón del agente al dueño' },
      { key: 'monthly', label: 'Aviso del trabajo del mes por cliente', type: 'bool', default: true, help: 'El primer día laborable del mes, a la hora del semanal' }
    ]
  },
  {
    key: 'autopilot',
    title: 'Piloto automático',
    what: 'Decisiones de rutina que el sistema toma o propone solo: reparto cuando alguien falta y tiene tareas que vencen, limpieza semanal de vencidas, propuesta semanal de subir la autonomía del agente cuando acierta y bajada automática cuando falla.',
    canDisable: true,
    testNote: 'Te manda la propuesta semanal de autonomía con los datos de hoy.',
    link: { href: '/dashboard/operaciones/agente', label: 'Autonomía del agente en Operaciones → Agente' },
    fields: [
      { key: 'absenceReassign', label: 'Proponer reparto si alguien falta', type: 'bool', default: true, help: 'Con botones; nada se reasigna sin tu pulsación' },
      { key: 'weeklyCleanup', label: 'Limpieza semanal de vencidas (lunes)', type: 'bool', default: false, help: 'A la hora de entrada de cada persona, con el tope de «Limpieza de vencidas»' },
      { key: 'minOverdue', label: 'Vencidas mínimas para la limpieza', type: 'number', unit: 'tareas', min: 1, max: 50, default: 3 },
      { key: 'autonomyWeekly', label: 'Proponer subir la autonomía (lunes)', type: 'bool', default: true },
      { key: 'autoDemote', label: 'Bajar sola la autonomía si falla', type: 'bool', default: true, help: 'Con 10+ decisiones en 7 días y menos del 80 % aprobadas tal cual, «Autónomo» pasa a «Con tu aprobación» y te avisa' }
    ]
  },
  {
    key: 'ai_budget',
    title: 'Vigía de gasto de IA',
    what: 'Vigila lo que cuesta la IA: previsión de fin de mes frente al presupuesto, picos anormales por función con su porqué y recomendaciones de ahorro. Avisa al 50/80/100 % del presupuesto, si la previsión lo supera (una vez por semana) y ante un pico (una vez por función y día). En Salud abre incidencia al 80 % y al 100 % de los topes. Solo avisa: para que la IA se pare de verdad al llegar a un tope, enciende «Agencia: tope duro de gasto de IA».',
    canDisable: true,
    link: { href: '/dashboard/operaciones/gasto-ia', label: 'Detalle en Sistema → Gasto de IA' },
    fields: [
      { key: 'monthlyUsd', label: 'Presupuesto mensual', type: 'number', unit: 'USD', min: 5, max: 2000, default: 80, help: 'Con la cuenta de Anthropic conectada, cuenta todo su gasto (también Claude Code u otras claves)' },
      { key: 'dailyUsd', label: 'Tope diario', type: 'number', unit: 'USD', min: 1, max: 200, default: 5 },
      { key: 'spikeFactor', label: 'Pico: veces lo normal', type: 'number', unit: '×', min: 2, max: 10, default: 3, help: 'Una función es un pico si hoy gasta este múltiplo de su mediana de 14 días (y al menos 0,30 $)' },
      { key: 'alerts', label: 'Avisos por Telegram', type: 'bool', default: true, help: 'Umbrales del mes, previsión y picos, de 8:00 a 21:00' }
    ]
  },
  // --- Agencia autónoma, fase 2 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §0.3 y «Auditoría» G4, M12). Nacen
  // APAGADAS: mientras lo están, el comportamiento es idéntico al de antes.
  {
    key: 'agencia_presupuesto',
    title: 'Agencia: tope duro de gasto de IA',
    what: 'Corta de verdad: al llegar al tope del día o del mes, toda la IA se para (agentes, correos, voz, transcripción, embeddings y clustering) hasta el día o el mes siguiente. Las llamadas sin precio cuentan con un coste estimado, nunca como cero. El «Vigía de gasto de IA» solo avisa; este interruptor es el que corta. Solo lo cambia quien lleva las operaciones.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/operaciones/gasto-ia', label: 'El gasto de hoy y del mes está en Sistema → Gasto de IA' },
    fields: [
      { key: 'hardMonthlyUsd', label: 'Tope duro del mes', type: 'number', unit: 'USD', min: 5, max: 5000, default: 150, help: 'Gasto de la herramienta (ai_jobs) en el mes, hora de Madrid' },
      { key: 'hardDailyUsd', label: 'Tope duro del día', type: 'number', unit: 'USD', min: 1, max: 500, default: 12 }
    ],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración.'
  },
  {
    key: 'agencia_calidad',
    title: 'Agencia: juez de calidad y mecánico',
    what: 'Un juez de IA (otro modelo de Anthropic, nunca el que lo escribió) puntúa una muestra de lo que producen los agentes con la rúbrica de cada tipo. Nace en sombra: solo anota, y no cuenta hasta que coincide con tus decisiones en el 85 % de al menos 30 casos. El mecánico propone arreglos de prompts solo si puede añadir al examen el caso que falló; aplicar un arreglo es siempre un clic de un super_admin.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/agentes/calidad', label: 'Rúbricas, revisiones y arreglos en Equipo → Agentes de IA → Calidad' },
    fields: [
      { key: 'samplePct', label: 'Muestra que revisa el juez', type: 'number', unit: '%', min: 1, max: 100, default: 10, help: 'Determinista: el mismo elemento siempre entra o no entra' },
      { key: 'dailyUsd', label: 'Gasto máximo del juez al día', type: 'number', unit: 'USD', min: 1, max: 50, default: 1 },
      { key: 'mechanic', label: 'Mecánico de prompts', type: 'bool', default: false, help: 'Agrupa los suspensos y prepara arreglos con su examen antes y después. Nunca aplica nada solo.' }
    ],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración.'
  },
  {
    key: 'infra',
    title: 'Servidor y costes (DigitalOcean)',
    what: 'Lee cada hora lo que va del mes en DigitalOcean, las facturas, los servidores y la capacidad del servidor de la herramienta (memoria, disco, carga). Avisa si el mes pasa del presupuesto (una vez por semana) y abre incidencia en Salud si la memoria o la CPU van al límite, con la propuesta de ampliación y su precio.',
    canDisable: true,
    link: { href: '/dashboard/operaciones/servidor', label: 'Detalle y token en Sistema → Servidor y costes' },
    fields: [
      { key: 'monthlyUsd', label: 'Presupuesto mensual de DigitalOcean', type: 'number', unit: 'USD', min: 5, max: 1000, default: 45, help: 'Toda la cuenta (también los otros servidores)' },
      { key: 'memPct', label: 'Memoria alta a partir de', type: 'number', unit: '%', min: 50, max: 98, default: 85, help: 'Percentil 95 de las últimas 24 h' },
      { key: 'alerts', label: 'Aviso de presupuesto por Telegram', type: 'bool', default: true }
    ]
  },
  {
    // Organigrama (20 nov 2026): el parte diario del departamento de Sistema, por su chat de Telegram.
    key: 'system_digest',
    title: 'Parte de Sistema',
    what: 'Una vez al día te manda, por el chat de Sistema y sin sonido, cómo está la plataforma: salud, pruebas simuladas, errores, gasto de IA y servidor. Lo prepara el código (sin IA); si el bot de Sistema no está listo, llega por el chat principal.',
    canDisable: true,
    link: { href: '/dashboard/agentes/departamentos', label: 'El bot de Sistema se configura en Agentes → Departamentos' },
    fields: [
      { key: 'time', label: 'Hora del parte', type: 'time', default: '09:00', help: 'En tu zona horaria (la de tu ficha de Equipo), todos los días' },
      { key: 'windowMin', label: 'Margen si el servidor estaba apagado', type: 'number', unit: 'min', min: 30, max: 360, default: 180 }
    ],
    testNote: 'Te envía el parte de Sistema con el estado actual.'
  },
  {
    key: 'digest',
    title: 'Resúmenes de mi bandeja',
    what: 'A las horas indicadas (lunes a viernes) te manda lo completado, lo que ha resuelto el agente solo y lo que necesita de ti.',
    canDisable: true,
    link: { href: '/dashboard/operaciones/equipo', label: 'Tu zona horaria sale de tu ficha de Equipo' },
    fields: [
      { key: 'times', label: 'Horas de envío', type: 'times', default: '13:00,18:00', help: 'Formato HH:MM separadas por coma (máximo 4). Las alertas de clientes van en el último.' },
      { key: 'windowMin', label: 'Margen si el servidor estaba apagado', type: 'number', unit: 'min', min: 30, max: 360, default: 180 },
      { key: 'includeUnanswered', label: 'Incluir «Sin respuesta»', type: 'bool', default: true, help: 'Encargos recordados que siguen sin empezar al terminar la jornada' }
    ],
    template: {
      default: '📋 <b>Resumen</b>\n\n{secciones}',
      placeholders: [
        {
          name: 'secciones',
          label: 'Secciones del resumen (completado, agente, sin respuesta, clientes, necesita de ti)',
          sample: '✅ <b>Completado (1)</b>\n• Revisar la home <i>(Mayelin)</i>\n\n🙋 <b>Necesita de ti (1)</b>\n• 👀 revisión: Enviar el informe <i>(espera 2 h)</i>',
          required: true
        }
      ]
    }
  },
  {
    key: 'client_alerts',
    title: 'Alertas de clientes',
    what: 'En el último resumen del día añade «Clientes en alerta» (sin actividad o sin trabajo planificado); si siguen, lo recuerda cada cierto tiempo.',
    canDisable: true,
    link: { href: '/dashboard/clientes', label: 'Los umbrales por nivel y por cliente se editan en Clientes' },
    fields: [{ key: 'remindDays', label: 'Recordar mientras sigan en alerta', type: 'number', unit: 'días', min: 1, max: 30, default: 7 }],
    template: {
      default: '📉 <b>Clientes en alerta ({total})</b>\n{lista}',
      placeholders: [
        { name: 'total', label: 'Número de clientes en alerta', sample: '2', required: true },
        { name: 'lista', label: 'Lista de clientes con su motivo', sample: '• 🔴 <b>san bernardo</b>: sin actividad en más de 62 días\n• 🟠 <b>CentrosDym.com</b>: sin trabajo planificado en 14 días', required: true }
      ]
    }
  },
  {
    key: 'activity_scan',
    title: 'Pasada diaria de actividad',
    what: 'De madrugada calcula, con una consulta agrupada a ClickUp, la actividad de cada cliente para el semáforo y las alertas.',
    canDisable: true,
    fields: [
      { key: 'time', label: 'Hora de la pasada (hora de Madrid)', type: 'time', default: '03:00' },
      { key: 'retryMin', label: 'Reintento si falla', type: 'number', unit: 'min', min: 5, max: 240, default: 30 }
    ],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración.'
  },
  {
    key: 'watch',
    title: 'Vigilancia de ClickUp',
    what: 'Cada pocos minutos mira ClickUp: tareas nuevas o asignadas entran como encargos; en las que ya son encargos copia la fecha, prioridad, título, descripción, lista, cliente y responsables (y pone al día sus avisos); los cierres los completan y las reasignaciones avisan al nuevo.',
    canDisable: true,
    fields: [{ key: 'everySec', label: 'Cada cuánto consulta', type: 'number', unit: 's', min: 60, max: 900, default: 150, help: 'Una consulta agrupada cada vez (límite de ClickUp: 100 por minuto)' }],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración.'
  },
  {
    key: 'cleanup',
    title: 'Limpieza de vencidas',
    what: 'A petición tuya (botón en Equipo o aquí), el bot envía a cada persona sus tareas vencidas de una en una para cerrarlas, reprogramarlas o descartarlas. El resumen de cada limpieza va en tus resúmenes.',
    canDisable: true,
    link: { href: '/dashboard/operaciones/equipo', label: 'Se lanza desde Equipo (a una persona o a todas)' },
    fields: [{ key: 'maxTasks', label: 'Tareas por tanda', type: 'number', unit: 'tareas', min: 5, max: 100, default: 30, help: 'Si hay más, las más antiguas van primero y puedes lanzar otra tanda después' }],
    template: {
      default: '🧹 <b>Limpieza de vencidas</b>\nHola {nombre}, vamos a revisar <b>{total}</b> tareas vencidas, de una en una: ciérrala, ponle una fecha nueva o descártala.',
      placeholders: [
        { name: 'nombre', label: 'Nombre de la persona', sample: 'Mayelin', required: true },
        { name: 'total', label: 'Número de tareas de esta tanda', sample: '10', required: true }
      ]
    },
    testNote: 'La prueba te muestra el texto de introducción; las limpiezas reales se lanzan desde Equipo.'
  },
  {
    key: 'startup',
    title: 'Aviso «Sistema en marcha»',
    what: 'Al arrancar el sistema te avisa por Telegram y, si estuvo apagado en horario laboral del equipo, te dice cuánto tiempo y qué quedó pendiente.',
    canDisable: true,
    fields: [{ key: 'minDownMin', label: 'Contar como apagado a partir de', type: 'number', unit: 'min', min: 1, max: 120, default: 3, help: 'Un reinicio más corto no se considera interrupción' }],
    testNote: 'Te envía el aviso de arranque con el estado actual de la cola.'
  },
  {
    key: 'urgent_block',
    title: 'Aviso urgente de bloqueo',
    what: 'Cuando alguien queda bloqueado en un encargo urgente (prioridad 1) y su pregunta llega a ti, te avisa al instante; lo no urgente va al resumen.',
    canDisable: true,
    fields: [],
    template: {
      default: '🔴 <b>URGENTE</b>\n{detalle}',
      placeholders: [{ name: 'detalle', label: 'Datos del bloqueo (tarea, persona y pregunta)', sample: '🚫 <b>Revisar la home</b>\nMayelin pregunta: ¿qué texto uso en el título?', required: true }]
    }
  },
  {
    key: 'urgent_review',
    title: 'Aviso urgente de revisión',
    what: 'Cuando alguien te pide revisar un encargo urgente (prioridad 1), te avisa al instante; lo no urgente va al resumen.',
    canDisable: true,
    fields: [],
    template: {
      default: '🔴 <b>URGENTE</b>\n{detalle}',
      placeholders: [{ name: 'detalle', label: 'Datos de la revisión (tarea, persona y nota)', sample: '👀 <b>Enviar el informe</b>\nMayelin lo da por hecho y pide tu revisión.', required: true }]
    }
  },
  {
    key: 'retention',
    title: 'Limpieza de registros antiguos',
    what: 'Una vez por semana (domingo de madrugada) borra los registros que ya no sirven: avisos de Telegram enviados, cambios hechos en ClickUp, historial de pulsaciones, correos recibidos ya resueltos y mensajes de conversaciones con agentes, más antiguos que la retención. De los trabajos de IA guarda siempre el coste y los tokens, y solo vacía el texto enviado y recibido. No toca encargos, clientes, fichas, memoria, planes ni informes.',
    canDisable: true,
    fields: [
      { key: 'logMonths', label: 'Guardar los registros', type: 'number', unit: 'meses', min: 3, max: 36, default: 6, help: 'Los informes y el piloto automático miran como mucho 2 meses atrás' },
      { key: 'aiTextDays', label: 'Guardar el texto de los trabajos de IA', type: 'number', unit: 'días', min: 30, max: 365, default: 90, help: 'Prompts y respuestas completos; el coste y los tokens se guardan siempre' }
    ],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración. El resultado de la última limpieza sale en el Mapa Visual.'
  },
  {
    key: 'kb_videos',
    title: 'Vídeos de ClickUp → borradores de conocimiento',
    what: 'Cada hora, convierte una tanda de las entradas de «Para más tarde» que son un vídeo de ClickUp: transcribe el vídeo (Gemini, con notas de lo que se hace en pantalla) y la IA lo ordena en un borrador «Pendiente de revisar» (título, resumen, pasos, a quién aplica y departamento). Nunca publica: lo apruebas tú. Para cuando el tope de gasto de la tanda se alcanzaría con el vídeo siguiente.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/conocimiento?estado=mas_tarde', label: 'Conocimiento → Para más tarde («Probar con 5» antes de encenderla)' },
    fields: [
      { key: 'perRun', label: 'Vídeos por tanda', type: 'number', unit: 'vídeos', min: 1, max: 20, default: 5 },
      { key: 'maxCentsRun', label: 'Tope de gasto por tanda', type: 'number', unit: 'céntimos de USD', min: 10, max: 2000, default: 100, help: 'Estimado antes de cada vídeo por su tamaño (precios no verificados); el coste real queda en Gasto de IA' },
      { key: 'maxMb', label: 'Tamaño máximo del vídeo', type: 'number', unit: 'MB', min: 5, max: 200, default: 100, help: 'Los más grandes se marcan como «no se puede convertir» (se descargan en memoria)' }
    ],
    testNote: 'No envía mensajes: la prueba te confirma su estado y su configuración. El resultado de cada vídeo sale en Conocimiento.'
  },
  {
    key: 'delivery',
    title: 'Envío y respuestas por Telegram',
    what: 'Reintenta los avisos que fallan y da un tiempo para contestar cuando el bot te pide una nota o una respuesta.',
    canDisable: false,
    fields: [
      { key: 'maxAttempts', label: 'Intentos máximos por aviso', type: 'number', min: 1, max: 10, default: 6 },
      { key: 'pendingMinutes', label: 'Tiempo para contestar al bot', type: 'number', unit: 'min', min: 5, max: 240, default: 30 }
    ],
    testNote: 'Mensaje de prueba sencillo para comprobar que el bot te llega.'
  },
  // --- Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §0.3). Todas nacen APAGADAS: mientras lo
  // están, el comportamiento es idéntico al de antes. Solo entran las que usa la fase 1 (auditoría M12).
  {
    key: 'agencia_aprobaciones',
    title: 'Agencia: aprobadores delegados',
    what: 'Lo que proponen los agentes, Google Ads o el plan SEO lo decide primero la persona que digas en Equipo → Agentes de IA → Aprobaciones, por Telegram, con un plazo; si no decide, pasa lo que diga la regla (casi siempre, llegarte a ti). Sin reglas, todo sigue llegándote a ti como hoy.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/agentes/aprobaciones', label: 'Quién aprueba qué se configura en Equipo → Agentes de IA → Aprobaciones' },
    fields: [
      { key: 'syncEveryMin', label: 'Cada cuánto mira las colas', type: 'number', unit: 'min', min: 1, max: 30, default: 2 },
      { key: 'defaultHours', label: 'Plazo por defecto de una etapa', type: 'number', unit: 'h laborables', min: 1, max: 168, default: 24, help: 'Se usa si la regla no dice otro' }
    ],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración.'
  },
  {
    key: 'agencia_confianza',
    title: 'Agencia: confianza por herramienta y agente',
    what: 'Cada acción de un agente tiene una clase (enviar, gastar, publicar o borrar nunca son autónomas). La autonomía se mide por herramienta y agente con tus decisiones (no las de un delegado ni las del plazo); los lunes te propone subirla y baja sola si falla. Tras actuar, comprueba que el cambio llegó de verdad.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/operaciones/agente', label: 'La autonomía de cada herramienta está en Propuestas del agente' },
    fields: [
      { key: 'promoteMin', label: 'Decisiones para proponer subir', type: 'number', unit: 'decisiones', min: 10, max: 200, default: 30 },
      { key: 'promotePct', label: 'Aprobadas tal cual para subir', type: 'number', unit: '%', min: 80, max: 100, default: 95 },
      { key: 'demoteMin', label: 'Decisiones para bajar sola', type: 'number', unit: 'decisiones', min: 5, max: 100, default: 10 },
      { key: 'demotePct', label: 'Bajar si las aprobadas son menos del', type: 'number', unit: '%', min: 50, max: 99, default: 80 },
      { key: 'verify', label: 'Comprobar el resultado tras actuar', type: 'bool', default: true, help: 'Sin peticiones extra a ClickUp: mira la cola de envío y los encargos' }
    ],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración.'
  },
  {
    key: 'agencia_alarmas',
    title: 'Agencia: alarmas de los agentes',
    what: 'Abre una incidencia en Salud (y te avisa una vez) si fallan muchas acciones de los agentes, si una comprobación tras actuar falla, si se acumulan aprobaciones vencidas o si fallan los trabajos de los subagentes.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/operaciones/salud', label: 'Las incidencias salen en Operaciones → Salud' },
    fields: [
      { key: 'failPct', label: 'Alarma si fallan o se rechazan más del', type: 'number', unit: '%', min: 1, max: 100, default: 8 },
      { key: 'minEvents', label: 'Con al menos', type: 'number', unit: 'acciones', min: 1, max: 500, default: 10 },
      { key: 'windowMin', label: 'En la ventana de', type: 'number', unit: 'min', min: 15, max: 1440, default: 60 },
      { key: 'overdueMax', label: 'Aprobaciones vencidas sin aplicar', type: 'number', unit: 'como máximo', min: 0, max: 100, default: 5 }
    ],
    testNote: 'No envía mensajes por sí misma: la prueba te confirma su estado y su configuración.'
  },
  {
    key: 'agencia_resumen',
    title: 'Agencia: resumen priorizado en el parte',
    what: 'Pone al principio del parte de la mañana lo que necesita tu decisión hoy (ordenado por código: urgente, plazo, cliente Top y clase), lo que ha fallado y una línea con lo que ha salido bien. Lo delegado y en plazo no sale.',
    canDisable: true,
    defaultEnabled: false,
    fields: [
      { key: 'maxDecide', label: 'Decisiones como máximo', type: 'number', unit: 'líneas', min: 1, max: 20, default: 5 },
      { key: 'maxFailed', label: 'Fallos como máximo', type: 'number', unit: 'líneas', min: 1, max: 20, default: 3 }
    ],
    testNote: 'No envía mensajes por sí misma: sale dentro del parte de la mañana.'
  },
  // --- Agencia autónoma, fase 3 (11 dic 2026): solo el interruptor que usa esta fase (M12). Nace APAGADO.
  {
    key: 'agencia_aprender',
    title: 'Agencia: los agentes aprenden de tus correcciones',
    what: 'Guarda lo que rechazas o corriges de los agentes; cuando corriges lo mismo dos veces propone una regla, y los agentes usan las reglas, procedimientos y recuerdos que TÚ apruebes. Nada se activa sin una persona; lo que viene de correos o webs va marcado. Apagado, los agentes trabajan como siempre y no se guarda ni se paga nada.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/agentes/aprendizaje', label: 'Reglas, procedimientos y memoria en Equipo → Agentes de IA → Aprendizaje' },
    fields: [
      { key: 'minCluster', label: 'Correcciones parecidas para proponer una regla', type: 'number', unit: 'casos', min: 2, max: 10, default: 2 },
      { key: 'staleDays', label: 'Sin usarse, pasa a obsoleta a los', type: 'number', unit: 'días', min: 7, max: 180, default: 14 },
      { key: 'archiveDays', label: 'Obsoleta, se archiva a los', type: 'number', unit: 'días', min: 7, max: 365, default: 30 },
      { key: 'consolidate', label: 'Consolidar de noche la memoria', type: 'bool', default: false, help: 'Lee las conversaciones del día por canales internos (nunca correos) y propone recuerdos para aprobar' }
    ],
    testNote: 'No envía mensajes por sí misma: lo aprendido sale en Equipo → Agentes de IA → Aprendizaje.'
  },
  // --- Agencia autónoma, fase 4 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.4 y «Auditoría» G4, M10, bloque H).
  {
    key: 'agencia_objetivos',
    title: 'Agencia: objetivos y órdenes permanentes',
    what: 'El jefe persigue los objetivos que TÚ activas (p. ej. «posicionar la web propia X») turno a turno: ejecuta los pasos que registran los módulos (SEO, Desarrollo web), crea tareas en ClickUp para lo que es de personas, espera por fecha o a que las cierren, mide la métrica y un juez decide si seguir. Para cuando se cumple, o al llegar a un tope de turnos o de gasto (por objetivo y global, por periodo). Solo actúa sobre proyectos marcados como propios. Apagado, no corre ningún turno.',
    canDisable: true,
    defaultEnabled: false,
    link: { href: '/dashboard/agentes/objetivos', label: 'Objetivos, órdenes y tablero en Equipo → Agentes de IA → Objetivos' },
    fields: [
      { key: 'turnEveryMin', label: 'Tras «seguir», siguiente turno en', type: 'number', unit: 'min', min: 15, max: 1440, default: 60 },
      { key: 'maxTurns', label: 'Turnos por objetivo y periodo (valor por defecto)', type: 'number', unit: 'turnos', min: 1, max: 200, default: 20 },
      { key: 'goalUsd', label: 'Gasto por objetivo y periodo (valor por defecto)', type: 'number', unit: 'USD', min: 1, max: 200, default: 5 },
      { key: 'globalMonthlyUsd', label: 'Gasto de TODOS los objetivos en el mes', type: 'number', unit: 'USD', min: 1, max: 1000, default: 20, help: 'Al llegar, ningún objetivo sigue hasta el mes siguiente (además del tope duro de IA)' },
      { key: 'globalDailyUsd', label: 'Gasto de TODOS los objetivos en el día', type: 'number', unit: 'USD', min: 1, max: 200, default: 3 }
    ],
    testNote: 'No envía mensajes por sí misma: los objetivos y su tablero están en Equipo → Agentes de IA → Objetivos.'
  }
];

/**
 * M3 (auditoría): automatizaciones que solo puede cambiar el dueño (quien lleva las operaciones), no cualquier admin:
 * la confianza decide cuánto actúan solos los agentes y el tope duro de gasto corta toda la IA (G4).
 */
export const OWNER_ONLY_AUTOMATIONS = new Set(['agencia_confianza', 'agencia_presupuesto']);

export const DEF = new Map(AUTOMATIONS.map((d) => [d.key, d]));

// ---------------------------------------------------------------------------
// Textos con huecos
// ---------------------------------------------------------------------------

const ALLOWED_TAGS = new Set(['b', 'i', 'u', 'code', 'a']);

export function validateTemplate(def: AutomationDef, tpl: string): string | null {
  if (!def.template) return 'Esta automatización no tiene texto editable';
  const text = tpl.trim();
  if (!text) return 'El texto no puede estar vacío';
  if (text.length > 2000) return 'El texto es demasiado largo (máximo 2000 caracteres)';
  const known = new Set(def.template.placeholders.map((p) => p.name));
  const used = new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
  for (const u of used) if (!known.has(u)) return `El hueco {${u}} no existe. Disponibles: ${[...known].map((k) => `{${k}}`).join(', ')}`;
  for (const p of def.template.placeholders) if (p.required && !used.has(p.name)) return `Falta el hueco obligatorio {${p.name}}`;
  // Telegram solo admite unas pocas etiquetas: se comprueba que estén bien cerradas.
  const stack: string[] = [];
  for (const m of text.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g)) {
    const [, close, tag, attrs] = m;
    const name = tag.toLowerCase();
    if (!ALLOWED_TAGS.has(name)) return `La etiqueta <${tag}> no está permitida (solo b, i, u, code y a)`;
    if (close) {
      if (stack.pop() !== name) return `La etiqueta </${tag}> no está bien cerrada`;
    } else {
      if (name === 'a' && !/^\s+href="(\{url\}|https?:\/\/[^"]+)"\s*$/.test(attrs)) return 'Un enlace debe ser <a href="{url}">texto</a> o llevar una dirección http(s)';
      if (name !== 'a' && attrs.trim()) return `La etiqueta <${tag}> no admite atributos`;
      stack.push(name);
    }
  }
  if (stack.length) return `Falta cerrar la etiqueta <${stack.at(-1)}>`;
  if (/<(?!\/?(b|i|u|code|a)\b)/i.test(text)) return 'Hay un «<» suelto: escríbelo como &lt;';
  // A1 (auditoría 11 dic): una etiqueta sin cerrar («<b onmouseover=… {hueco}») pasaba lo anterior y el «>» de la
  // muestra la cerraba. Se quitan las etiquetas exactas permitidas y no puede quedar ningún «<» ni «>».
  if (/[<>]/.test(stripAllowedTags(text))) return 'Hay un «<» o «>» suelto o una etiqueta mal escrita: escríbelos como &lt; y &gt;';
  return null;
}

const ALLOWED_TAG_RE = /<\/?(?:b|i|u|code)>|<a\s+href="(?:\{url\}|https?:\/\/[^"<>]+)"\s*>|<\/a>/gi;

function stripAllowedTags(text: string): string {
  return text.replace(ALLOWED_TAG_RE, '');
}

/**
 * A1 (auditoría 11 dic): HTML seguro para pintar la vista previa en el panel (`dangerouslySetInnerHTML`). Se escapa TODO
 * y solo se reponen las etiquetas exactas que admite Telegram (sin atributos, salvo enlaces http/https), como `tgHtml()`
 * en Pruebas. Así ni una plantilla guardada antes del arreglo ni una muestra pueden meter código en la página.
 */
export function previewHtml(html: string): string {
  const esc = html.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .replace(/&lt;(\/?)(b|i|u|code)&gt;/gi, '<$1$2>')
    .replace(/&lt;a href="(https?:\/\/[^"<>\s&]*)"&gt;/gi, '<a href="$1" target="_blank" rel="noopener noreferrer">')
    .replace(/&lt;\/a&gt;/gi, '</a>');
}

/** Vista previa de una plantilla con los datos de ejemplo, ya saneada para el navegador. */
export function renderPreview(def: AutomationDef, tpl: string): string {
  return previewHtml(renderTemplate(def, tpl, sampleValues(def)));
}

// Rellena los huecos. Los valores deben venir ya escapados. Una línea con un hueco opcional vacío desaparece.
export function renderTemplate(def: AutomationDef, tpl: string, values: Record<string, string>): string {
  const optional = new Set((def.template?.placeholders ?? []).filter((p) => p.optional).map((p) => p.name));
  const lines = tpl.split('\n').filter((line) => {
    const names = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    return !names.some((n) => optional.has(n) && !(values[n] ?? '').trim());
  });
  return lines
    .join('\n')
    .replace(/\{(\w+)\}/g, (_, n: string) => values[n] ?? '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function sampleValues(def: AutomationDef): Record<string, string> {
  return Object.fromEntries((def.template?.placeholders ?? []).map((p) => [p.name, p.sample]));
}

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------

export type AutoState = {
  key: string;
  enabled: boolean;
  cfg: Record<string, number | string | boolean>;
  template: string; // texto vigente (el personalizado o el de por defecto)
  customTemplate: boolean;
  changedFields: string[]; // campos que se apartan del valor por defecto
};

const CACHE_MS = 10_000;
const cache = new Map<string, { at: number; data: Record<string, AutoState> }>();

export function invalidateAutomations(tenantId: string) {
  cache.delete(tenantId);
}

export async function getAutoAll(tenantId: string): Promise<Record<string, AutoState>> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const rows = await db.select().from(opsAutomations).where(eq(opsAutomations.tenantId, tenantId));
  const [watch] = await db.select().from(opsClickupWatch).where(eq(opsClickupWatch.tenantId, tenantId)).limit(1);
  const out: Record<string, AutoState> = {};
  for (const def of AUTOMATIONS) {
    const row = rows.find((r) => r.key === def.key);
    const saved = (row?.config ?? {}) as Record<string, unknown>;
    const cfg: AutoState['cfg'] = {};
    const changed: string[] = [];
    for (const f of def.fields) {
      const v = saved[f.key];
      const ok = v !== undefined && v !== null && typeof v === typeof f.default;
      cfg[f.key] = ok ? (v as number | string | boolean) : f.default;
      if (ok && v !== f.default) changed.push(f.key);
    }
    const custom = Boolean(row?.template);
    out[def.key] = {
      key: def.key,
      enabled: def.key === 'watch' ? Boolean(watch?.enabled) : (row?.enabled ?? def.defaultEnabled ?? true),
      cfg,
      template: row?.template ?? def.template?.default ?? '',
      customTemplate: custom,
      changedFields: changed
    };
  }
  cache.set(tenantId, { at: Date.now(), data: out });
  return out;
}

export async function getAuto(tenantId: string, key: string): Promise<AutoState> {
  return (await getAutoAll(tenantId))[key];
}

export const num = (a: AutoState, k: string) => Number(a.cfg[k]);

// ---------------------------------------------------------------------------
// Guardado con validación y registro de cambios
// ---------------------------------------------------------------------------

export function validateField(f: FieldDef, raw: unknown): { ok: true; value: number | string | boolean } | { ok: false; error: string } {
  if (f.type === 'bool') return { ok: true, value: Boolean(raw) };
  if (f.type === 'number') {
    const n = Number(raw);
    if (!Number.isInteger(n)) return { ok: false, error: `${f.label}: debe ser un número entero` };
    if (n < (f.min ?? -Infinity) || n > (f.max ?? Infinity)) return { ok: false, error: `${f.label}: debe estar entre ${f.min} y ${f.max}${f.unit ? ` ${f.unit}` : ''}` };
    return { ok: true, value: n };
  }
  const hhmm = /^([01]?\d|2[0-3]):[0-5]\d$/;
  if (f.type === 'time') {
    const s = String(raw).trim();
    if (!hhmm.test(s)) return { ok: false, error: `${f.label}: usa el formato HH:MM` };
    return { ok: true, value: s.padStart(5, '0') };
  }
  const list = String(raw)
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length < 1 || list.length > 4 || list.some((s) => !hhmm.test(s))) return { ok: false, error: `${f.label}: de 1 a 4 horas en formato HH:MM separadas por coma` };
  return { ok: true, value: [...new Set(list.map((s) => s.padStart(5, '0')))].sort().join(',') };
}

const show = (v: unknown) => (v === null || v === undefined ? null : String(v));

export type SaveInput = { enabled?: boolean; config?: Record<string, unknown>; template?: string | null };

export async function saveAutomation(
  tenantId: string,
  userId: number,
  key: string,
  input: SaveInput
): Promise<{ ok: true } | { ok: false; error: string }> {
  const def = DEF.get(key);
  if (!def) return { ok: false, error: 'Automatización desconocida' };
  const current = (await getAutoAll(tenantId))[key];
  const [row] = await db.select().from(opsAutomations).where(and(eq(opsAutomations.tenantId, tenantId), eq(opsAutomations.key, key))).limit(1);
  const savedCfg = { ...((row?.config ?? {}) as Record<string, unknown>) };
  const log: { field: string; old: string | null; neu: string | null }[] = [];

  let enabled = row?.enabled ?? null;
  if (input.enabled !== undefined && key !== 'watch') {
    if (!def.canDisable && !input.enabled) return { ok: false, error: 'Esta automatización no se puede apagar' };
    if (input.enabled !== current.enabled) log.push({ field: 'enabled', old: current.enabled ? 'encendida' : 'apagada', neu: input.enabled ? 'encendida' : 'apagada' });
    // null = «como venga por defecto». Para las que vienen APAGADAS (jornada, tiempos) encender tiene que guardar true:
    // antes se guardaba null siempre al encender y se leían apagadas igual (lo encontró la prueba simulada, 19 nov 2026).
    enabled = input.enabled === (def.defaultEnabled ?? true) ? null : input.enabled;
  }
  if (input.config) {
    for (const f of def.fields) {
      if (!(f.key in input.config)) continue;
      const v = validateField(f, input.config[f.key]);
      if (!v.ok) return v;
      if (v.value !== current.cfg[f.key]) log.push({ field: `config.${f.key}`, old: show(current.cfg[f.key]), neu: show(v.value) });
      if (v.value === f.default) delete savedCfg[f.key];
      else savedCfg[f.key] = v.value;
    }
  }
  let template = row?.template ?? null;
  if (input.template !== undefined) {
    const next = input.template === null || input.template.trim() === (def.template?.default ?? '').trim() ? null : input.template.trim();
    if (next !== null) {
      const err = validateTemplate(def, next);
      if (err) return { ok: false, error: err };
    }
    if ((next ?? def.template?.default) !== current.template) log.push({ field: 'template', old: current.template, neu: next ?? '(texto por defecto)' });
    template = next;
  }
  if (log.length === 0) return { ok: true };

  await db
    .insert(opsAutomations)
    .values({ tenantId, key, enabled, config: savedCfg, template, updatedBy: userId })
    .onConflictDoUpdate({
      target: [opsAutomations.tenantId, opsAutomations.key],
      set: { enabled, config: savedCfg, template, updatedBy: userId, updatedAt: new Date() }
    });
  await db.insert(opsAutomationChanges).values(log.map((l) => ({ tenantId, automationKey: key, field: l.field, oldValue: l.old, newValue: l.neu, changedBy: userId })));
  invalidateAutomations(tenantId);
  return { ok: true };
}

export async function resetAutomation(tenantId: string, userId: number, key: string) {
  const [row] = await db.select().from(opsAutomations).where(and(eq(opsAutomations.tenantId, tenantId), eq(opsAutomations.key, key))).limit(1);
  if (!row) return;
  await db.delete(opsAutomations).where(eq(opsAutomations.id, row.id));
  await db.insert(opsAutomationChanges).values({ tenantId, automationKey: key, field: 'reset', oldValue: 'valores personalizados', newValue: 'valores por defecto', changedBy: userId });
  invalidateAutomations(tenantId);
}

export async function logAutomationChange(tenantId: string, userId: number, key: string, field: string, oldValue: string | null, newValue: string | null) {
  await db.insert(opsAutomationChanges).values({ tenantId, automationKey: key, field, oldValue, newValue, changedBy: userId });
}

export async function listChanges(tenantId: string, limit = 100) {
  const rows = await db
    .select({
      id: opsAutomationChanges.id,
      key: opsAutomationChanges.automationKey,
      field: opsAutomationChanges.field,
      oldValue: opsAutomationChanges.oldValue,
      newValue: opsAutomationChanges.newValue,
      at: opsAutomationChanges.changedAt,
      who: users.name,
      email: users.email
    })
    .from(opsAutomationChanges)
    .leftJoin(users, eq(users.id, opsAutomationChanges.changedBy))
    .where(eq(opsAutomationChanges.tenantId, tenantId))
    .orderBy(desc(opsAutomationChanges.changedAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, at: r.at.getTime(), who: r.who || r.email || 'Sistema' }));
}
