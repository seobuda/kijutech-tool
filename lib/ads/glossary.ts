// Módulo Google Ads · glosario único (lote 5C «Un solo idioma», U10 y U19 de la revisión del 29 nov). Una palabra para
// cada cosa en todo lo que lee la gestora:
//  - «hallazgo»: lo que la herramienta detecta en una cuenta (no «control», «alarma», «señal» ni «interrupción»);
//  - «aviso»: SOLO el mensaje interno (Telegram) al equipo;
//  - «mensaje al cliente»: lo que sale hacia el cliente (siempre lo aprueba y lo envía una persona);
//  - «tarea»: la tarea de ClickUp para el equipo; «tarea propuesta»: la que propone la herramienta y espera aprobación
//    (ya no «encargo» ni «propuesta» a secas);
//  - las dos carencias: «sin datos» (no hay datos: pocas conversiones, nada descargado aún) y «sin comprobar» (no se
//    pudo mirar: una fuente caída, una regla que no se evaluó). Un cero de verdad es un 0, nunca una de estas dos.
// Sin importaciones ni servidor: lo usan las pantallas (también de cliente), los textos y las pruebas. Las CLAVES que se
// guardan o se envían al servidor no cambian: aquí solo están los textos.

/** Frase unica de seguridad: una sola redaccion en todas las pantallas de Google Ads. */
export const SAFETY_NOTE = 'La herramienta no cambia nada en Google Ads sin que una persona lo confirme.';

// --- Palabras ---------------------------------------------------------------------------------------------------------

export const WORD = {
  finding: 'hallazgo',
  findings: 'hallazgos',
  notice: 'aviso',
  notices: 'avisos',
  clientMessage: 'mensaje al cliente',
  task: 'tarea',
  proposedTask: 'tarea propuesta',
  noData: 'sin datos',
  unchecked: 'sin comprobar',
  account: 'cuenta'
} as const;

/** Lo que se enseña en «Palabras de esta pantalla» (Hoy) y lo que comprueban las pruebas. */
export const GLOSSARY: { term: string; meaning: string }[] = [
  { term: 'Hallazgo', meaning: 'Algo que la herramienta ha visto en una cuenta y pide atención (una campaña parada, una página caída, gasto sin leads…). Se responde desde su tarjeta.' },
  { term: 'Aviso', meaning: 'Mensaje interno por Telegram a quien lleva la cuenta. Nunca le llega al cliente.' },
  { term: 'Mensaje al cliente', meaning: 'Lo que sale hacia el cliente (un correo, el informe del mes). Siempre lo revisa y lo aprueba una persona: la herramienta no envía nada sola.' },
  { term: 'Tarea', meaning: 'Una tarea en ClickUp para el equipo, en la lista del cliente, con el hallazgo dentro.' },
  { term: 'Tarea propuesta', meaning: 'Una tarea que la herramienta propone y espera a que la apruebe quien lleva las operaciones o un administrador.' },
  { term: 'Sin datos', meaning: 'No hay datos con los que decir nada (pocas conversiones, nada descargado todavía). No es un cero.' },
  { term: 'Sin cerrar', meaning: 'Un día que Google todavía no ha terminado de contar. Sus cifras se enseñan aparte.' },
  { term: 'Aún no cuenta', meaning: 'Hoy y los 2 últimos días: siguen llegando leads o ventas, y no entran en las cifras ni en las comparaciones.' },
  { term: 'Sin comprobar', meaning: 'No se pudo mirar (una descarga falló, una regla no se evaluó). No significa «todo bien».' },
  { term: 'Cupo diario', meaning: 'Las consultas que Google deja hacer cada día. Si se agota, la descarga espera y sigue sola cuando se reinicia.' },
  { term: 'Avisos apagados (modo sombra)', meaning: 'Los hallazgos se ven en Hoy, pero no se avisa a nadie por Telegram hasta que un administrador encienda los avisos.' },
  { term: 'Diagnóstico de caídas: en pruebas', meaning: 'El porqué de una caída de leads se calcula y se puntúa aquí antes de usarlo en los avisos.' },
  { term: 'Vencido', meaning: 'Algo que se dio por arreglado, se pospuso o se esperaba del cliente, y la fecha ya pasó sin que desaparezca.' }
];

// --- Las dos carencias ------------------------------------------------------------------------------------------------

export const NO_DATA = 'sin datos';
export const UNCHECKED = 'sin comprobar';

/** Ayuda corta de los tres estados de salud (Hoy y Cartera la dicen igual; tanda 2 del recorte, 12 dic 2026). */
export const HEALTH_HELP = 'Mal: pierde dinero o no mide. Sin comprobar: faltan datos al día. Vigilar: algo por decidir, ritmo fuera de banda o revisión vencida.';

/** Estado de la medición en Cartera: una sola palabra por carencia (antes, tres en la misma columna). */
export const MEASUREMENT_LABEL: Record<'sana' | 'rota' | 'sin_datos' | 'no_comprobado' | 'sin_evaluar', { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning'; why: string }> = {
  sana: { label: 'sana', tone: 'success', why: 'Las conversiones cuentan lo que deben.' },
  rota: { label: 'rota', tone: 'danger', why: 'Las conversiones han dejado de contar o cuentan de más: mira el hallazgo de la cuenta.' },
  sin_datos: { label: NO_DATA, tone: 'neutral', why: 'Pocas conversiones para afirmar si la medición está bien o mal.' },
  no_comprobado: { label: UNCHECKED, tone: 'neutral', why: 'No se pudo mirar: faltan los datos de la cuenta al día.' },
  sin_evaluar: { label: UNCHECKED, tone: 'neutral', why: 'Las reglas aún no se han evaluado en esta cuenta.' }
};

/** Estado de la medición en la ficha de la cuenta (Estado y punto 1 de Revisión), con la misma palabra en los dos (supervisión F6). */
export const MEASUREMENT_TITLE: Record<'sana' | 'rota' | 'sin_datos' | 'no_comprobado' | 'sin_evaluar', string> = {
  sana: 'Sana',
  rota: 'Rota',
  sin_datos: 'Sin datos',
  no_comprobado: 'Sin comprobar',
  sin_evaluar: 'Sin comprobar'
};

/** Salud de una fuente de datos (antes salía la clave en crudo: «caida»). */
export const HEALTH_LABEL: Record<string, string> = { sana: 'al día', atrasada: 'atrasada', caida: 'caída', sin_datos: NO_DATA };

/** ¿La fuente espera al cupo diario? El motivo queda anotado en `lastError` y se borra con la siguiente descarga buena.
 *  Una fuente caída no espera al cupo: ya fallaba antes, y la nota del cupo solo pisa el error que la tumbó. */
export const waitsForQuota = (p: { health: string; lastError: string | null }): boolean => p.health !== 'caida' && /cupo diario|tope propio/i.test(p.lastError ?? '');
const SOURCE_SHORT: Record<string, string> = { estructura: 'configuración', metricas: 'métricas', cambios: 'cambios', latido: 'latido horario' };
/** Qué le falta a una cuenta, una frase por motivo y lo caído primero: «Descarga caída: métricas», «Aplazado por el cupo diario: cambios». */
export function problemsText(problems: readonly { source: string; label: string; health: string; lastError: string | null }[]): string[] {
  const frase = (titulo: string, ps: typeof problems) => (ps.length ? [`${titulo}: ${ps.map((p) => SOURCE_SHORT[p.source] ?? p.label).join(', ')}`] : []);
  const otras = problems.filter((p) => !waitsForQuota(p));
  const estado = (health: string) => otras.filter((p) => p.health === health);
  return [
    ...frase(`Descarga ${HEALTH_LABEL.caida}`, estado('caida')),
    ...frase(`Descarga ${HEALTH_LABEL.atrasada}`, estado('atrasada')),
    ...frase('Sin datos', estado('sin_datos')),
    ...frase('Aplazado por el cupo diario', problems.filter(waitsForQuota))
  ];
}

/** Semáforo (antes salía «ambar», «gris»). */
export const LIGHT_LABEL: Record<string, string> = { verde: 'verde', ambar: 'ámbar', rojo: 'rojo', gris: NO_DATA };

// --- Riesgo de un cambio (sin los códigos R0-R3) ----------------------------------------------------------------------

export const RISK_LABEL: Record<string, string> = { R0: 'sin riesgo', R1: 'riesgo bajo', R2: 'riesgo medio', R3: 'riesgo alto' };
export const riskLabel = (r: string | null | undefined): string => (r ? (RISK_LABEL[r] ?? 'riesgo sin clasificar') : 'riesgo sin clasificar');

// --- Respuestas a un hallazgo (claves del motor; solo cambian los textos) ---------------------------------------------

export type FindingResponseKey = 'hecho' | 'lo_hago_yo' | 'esperando_cliente' | 'cliente_lo_quiere' | 'ya_lo_sabia' | 'no_es_problema' | 'posponer' | 'encargar';

/** Texto del botón. «encargar» es «Crear tarea…» (antes «Encargar», que se leía como «encargárselo al cliente»). */
export const RESPONSE_BUTTON: Record<FindingResponseKey, string> = {
  hecho: 'Ya está arreglado',
  lo_hago_yo: 'Lo arreglo yo',
  esperando_cliente: 'Esperando al cliente…',
  encargar: 'Crear tarea…',
  posponer: 'Posponer',
  ya_lo_sabia: 'Ya lo sabía',
  cliente_lo_quiere: 'El cliente lo quiere así',
  no_es_problema: 'Falsa alarma'
};

/** Botón único de las tarjetas «Para que lo sepas»: no hay nada que arreglar. Guarda «ya lo sabía». */
export const FYI_SEEN_BUTTON = 'Visto';
export const FYI_SEEN_HINT = 'No hay nada que arreglar: se guarda como visto y no vuelve a salir en 7 días.';

/** Texto en el historial de la tarjeta («28 nov 09:12 · Crear tarea (Eury)»): el mismo que el botón, sin puntos suspensivos. */
export const RESPONSE_HISTORY: Record<FindingResponseKey, string> = Object.fromEntries(
  Object.entries(RESPONSE_BUTTON).map(([k, v]) => [k, v.replace(/…$/, '')])
) as Record<FindingResponseKey, string>;

export function responseLabel(key: string | null | undefined): string {
  if (!key) return '';
  return RESPONSE_HISTORY[key as FindingResponseKey] ?? key.replace(/_/g, ' ');
}

// --- Hoy ---------------------------------------------------------------------------------------------------------------

/** Las dos «sombras» de Hoy, con nombres distintos (antes las dos se llamaban «sombra»). */
export const SHADOW = {
  notices: 'Avisos apagados (modo sombra)',
  // Recorte del 12 dic (auditoría U1): antes, una frase de 24 palabras en cada vista de Hoy.
  noticesText: 'nadie recibe Telegram',
  diagnosisTesting: 'Diagnóstico de caídas: en pruebas',
  diagnosisOn: 'Diagnóstico de caídas: encendido'
} as const;

/** T6: cuentas sin vigilar porque falló NUESTRA descarga (antes «fuentes de datos propias»). */
export function ownSourcesDownText(n: number): string {
  return `${n} cuenta${n === 1 ? '' : 's'} sin vigilar porque falló nuestra descarga de datos.`;
}

// --- Historial de cambios de Google Ads (U18: antes «CAMPAIGN_BUDGET (update)») ---------------------------------------

const CHANGE_RESOURCE: Record<string, string> = {
  CAMPAIGN: 'campaña',
  CAMPAIGN_BUDGET: 'presupuesto',
  CAMPAIGN_CRITERION: 'segmentación de la campaña',
  AD_GROUP: 'grupo de anuncios',
  AD_GROUP_AD: 'anuncio',
  AD_GROUP_CRITERION: 'palabra clave o segmentación del grupo',
  AD_GROUP_BID_MODIFIER: 'ajuste de puja',
  BIDDING_STRATEGY: 'estrategia de puja',
  ASSET: 'recurso (texto, imagen o extensión)',
  CAMPAIGN_ASSET: 'recurso de la campaña',
  AD_GROUP_ASSET: 'recurso del grupo',
  CUSTOMER_ASSET: 'recurso de la cuenta',
  FEED: 'feed',
  CONVERSION_ACTION: 'acción de conversión',
  // H-07 (pruebas de usabilidad del 11 dic): el resto de tipos que da el historial de cambios de Google.
  AD: 'anuncio',
  FEED_ITEM: 'elemento del feed',
  CAMPAIGN_FEED: 'feed de la campaña',
  AD_GROUP_FEED: 'feed del grupo',
  ASSET_SET: 'conjunto de recursos',
  ASSET_SET_ASSET: 'recurso de un conjunto',
  CAMPAIGN_ASSET_SET: 'conjunto de recursos de la campaña',
  UNKNOWN: 'otro elemento'
};
const CHANGE_OPERATION: Record<string, string> = { CREATE: 'Alta de', UPDATE: 'Cambio en', REMOVE: 'Baja de' };

/**
 * «Cambio en presupuesto», «Alta de anuncio», «Baja de campaña» para una fila del historial de cambios. Tanda 2: el
 * sustantivo va delante (antes «campaña · cambiado», con el participio sin concordar) y es la misma forma que la línea
 * del cambio ajeno (`foreignChangeLine`). Un tipo desconocido o ausente sale como «otro elemento» y una operación
 * desconocida como «Cambio en»: nunca el nombre de la API.
 */
export function changeLabel(resourceType: string | null | undefined, operation: string | null | undefined): string {
  const noun = (operation && CHANGE_OPERATION[operation.toUpperCase()]) || 'Cambio en';
  return `${noun} ${changeResourceLabel(resourceType)}`;
}

/**
 * Tanda 2: textos del historial que se guardaron en la base antes de traducirse (el «Aplicado:» de Planificación y la
 * causa de la auditoría, p. ej. «CAMPAIGN_BUDGET de x@…» o «x cambió CAMPAIGN el …»). Al pintarlos, cada tipo de la API
 * conocido se cambia por su nombre; el resto del texto no se toca.
 */
export function humanizeStoredChange(text: string): string {
  return text.replace(/\b[A-Z]+(?:_[A-Z]+)+\b|\b(?:CAMPAIGN|ASSET|FEED|AD)\b/g, (m) => CHANGE_RESOURCE[m] ?? m);
}

/**
 * Tanda 2: campos cambiados en castellano, sin repetir y como mucho `max`: «estado; presupuesto diario y 2 más». Los que
 * no están en `CHANGE_FIELD` se cuentan como «otro ajuste» / «otros N ajustes», nunca con su nombre de la API. '' si no hay.
 */
export function changeFieldsText(fields: readonly string[], max = 3): string {
  const parts: string[] = [];
  let unknown = 0;
  for (const f of fields) {
    const name = changeFieldLabel(f);
    if (!name) unknown++;
    else if (!parts.includes(name)) parts.push(name);
  }
  if (unknown) parts.push(unknown === 1 ? 'otro ajuste' : `otros ${unknown} ajustes`);
  const shown = parts.slice(0, max);
  const more = parts.length - shown.length;
  return shown.length ? `${shown.join('; ')}${more > 0 ? ` y ${more} más` : ''}` : '';
}

/** Tanda 2: una fila del historial en una frase: «Cambio en presupuesto (presupuesto diario)». */
export function changeRowText(resourceType: string | null | undefined, operation: string | null | undefined, fields: readonly string[], max = 3): string {
  const f = changeFieldsText(fields, max);
  return `${changeLabel(resourceType, operation)}${f ? ` (${f})` : ''}`;
}

/** H-07: tipo de recurso del historial en castellano; lo que no está en la tabla, «otro elemento» (nunca el de la API). */
export function changeResourceLabel(resourceType: string | null | undefined): string {
  return (resourceType && CHANGE_RESOURCE[resourceType.toUpperCase()]) || 'otro elemento';
}

/**
 * H-07: nombre en castellano de un campo cambiado del historial («amount_micros», «campaign.status»,
 * «maximize_conversions.target_cpa_micros»…). Se mira el último tramo, sin guiones bajos ni mayúsculas. Si no está en la
 * tabla devuelve null: quien lo pinta pone un texto genérico, nunca el identificador de la API.
 */
export const CHANGE_FIELD: Record<string, string> = {
  amountmicros: 'presupuesto diario',
  totalamountmicros: 'presupuesto total',
  deliverymethod: 'forma de repartir el presupuesto',
  period: 'periodo del presupuesto',
  status: 'estado',
  name: 'nombre',
  startdate: 'fecha de inicio',
  enddate: 'fecha de fin',
  targetcpamicros: 'CPA objetivo',
  targetroas: 'ROAS objetivo',
  cpcbidmicros: 'puja de CPC',
  cpcbidceilingmicros: 'puja máxima de CPC',
  cpmbidmicros: 'puja de CPM',
  biddingstrategytype: 'estrategia de puja',
  biddingstrategy: 'estrategia de puja de cartera',
  maximizeconversions: 'estrategia de puja',
  maximizeconversionvalue: 'estrategia de puja',
  targetcpa: 'estrategia de puja',
  targetspend: 'estrategia de puja',
  manualcpc: 'estrategia de puja',
  targetimpressionshare: 'estrategia de puja',
  networksettings: 'redes donde sale',
  targetgooglesearch: 'Búsqueda de Google',
  targetsearchnetwork: 'socios de búsqueda',
  targetcontentnetwork: 'red de Display',
  targetpartnersearchnetwork: 'socios de búsqueda',
  geotargettypesetting: 'tipo de segmentación por zona',
  positivegeotargettype: 'tipo de segmentación por zona',
  negativegeotargettype: 'tipo de exclusión por zona',
  location: 'zona',
  proximity: 'radio alrededor de un punto',
  language: 'idioma',
  adschedule: 'horario de los anuncios',
  bidmodifier: 'ajuste de puja',
  keyword: 'palabra clave',
  text: 'texto',
  matchtype: 'concordancia',
  negative: 'exclusión',
  finalurls: 'URL final',
  finalmobileurls: 'URL final para móvil',
  trackingurltemplate: 'plantilla de seguimiento',
  finalurlsuffix: 'sufijo de la URL final',
  urlcustomparameters: 'parámetros de la URL',
  headlines: 'títulos',
  descriptions: 'descripciones',
  path1: 'ruta visible',
  path2: 'ruta visible',
  primaryforgoal: 'acción principal del objetivo',
  includeinconversionsmetric: 'cuenta en «Conversiones»',
  countingtype: 'recuento (una o todas)',
  category: 'categoría',
  valuesettings: 'valor de la conversión',
  attributionmodelsettings: 'modelo de atribución',
  clickthroughlookbackwindowdays: 'ventana de conversión',
  autotaggingenabled: 'etiquetado automático'
};

export function changeFieldKey(field: string): string {
  const last = field.split('.').pop() ?? field;
  return last.replace(/_/g, '').toLowerCase();
}

export function changeFieldLabel(field: string): string | null {
  return CHANGE_FIELD[changeFieldKey(field)] ?? null;
}

/** Estados de campañas, grupos, anuncios y presupuestos en el historial. */
export const CHANGE_STATUS: Record<string, string> = { ENABLED: 'activado', PAUSED: 'en pausa', REMOVED: 'quitado' };

// --- Códigos del catálogo ---------------------------------------------------------------------------------------------

/**
 * Códigos internos del catálogo de la investigación (EST-01, MED-08, LEAD-01, R2, P10-P90, «(5.3)»…). No deben salir en lo
 * que lee la gestora: si hacen falta, van dentro de «Detalles técnicos». Lo usan las pruebas y `withoutCodes`.
 */
export const CATALOG_CODE = /\b(?:[A-Z]{2,5}-\d{2}|R[0-3]|P(?:10|50|90))\b|\(\d\.\d\)/;

/** Quita los códigos del catálogo de un texto heredado: «Duración (MED-08), 30 días» → «Duración, 30 días». */
export function withoutCodes(text: string): string {
  return text
    .replace(/\s*\((?:[^()]*?\b(?:[A-Z]{2,5}-\d{2}|R[0-3])\b[^()]*?)\)/g, '')
    .replace(/\s*\(\d\.\d\)/g, '')
    .replace(/\s*·?\s*\b[A-Z]{2,5}-\d{2}\b(?:\s*[·,]\s*\b[A-Z]{2,5}-\d{2}\b)*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// --- Visibilidad: la cuota de impresiones (tanda 6, Fable §4: antes, un glosario local en la sección) ----------------------

/** Lo que significa cada cifra de la sección «Visibilidad» de la ficha y de la columna «Sale en» de la Cartera. */
export const SHARE_GLOSSARY: { term: string; meaning: string }[] = [
  { term: 'Sale en (cuota de impresiones)', meaning: 'De todas las búsquedas en las que el anuncio podía salir (la palabra encaja, la zona y el horario también), en cuántas salió de verdad. Google solo la da en Búsqueda.' },
  { term: 'Perdida por presupuesto', meaning: 'Búsquedas en las que no salió porque el presupuesto del día ya se había gastado. Con más presupuesto se recupera una parte (la que se gana como las de ahora), y los clics de más suelen salir más caros.' },
  { term: 'Perdida por ranking', meaning: 'Búsquedas en las que no salió porque al anuncio le faltó fuerza: la puja o la calidad del anuncio y de la página. No siempre hay otro anunciante por delante. Con objetivo de CPA es normal perder entre 4 y 7 de cada 10: Google no puja donde el lead saldría caro.' },
  { term: 'Parte superior', meaning: 'De las búsquedas en las que el anuncio podía salir arriba (encima de los resultados normales), en cuántas salió arriba. «Arriba del todo» es lo mismo para la primera posición.' },
  { term: 'De dónde sale la cifra', meaning: 'Si pone «cifra de Google», es la de 30 días que enseña Google Ads. Si pone «calculada de los días», no la teníamos y se calcula de los días, ponderando cada día por las búsquedas en las que podía salir.' },
  { term: 'Lo esperable con más presupuesto', meaning: 'Lo que se recuperaría si las búsquedas que hoy se pierden por presupuesto se ganaran como las de ahora. El techo teórico (todas) solo se alcanza si además mejora el ranking.' }
];
