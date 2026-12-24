// Módulo Google Ads · presentación de Hoy, la tarjeta del hallazgo y Cartera (lote 4A de la revisión del 29 nov:
// U6, U8, U9, U12 y el P3 del resumen semanal). Funciones puras, sin dependencias de servidor: las usan las pantallas
// (también componentes de cliente) y las pruebas. No deciden nada del motor: solo ordenan, cuentan, filtran y redactan.
import { weeklyAccountText, type WeekAccount } from '@/lib/ads/revision-rules';
import { day, when } from '@/lib/ads/format';
import { problemsText, RESPONSE_BUTTON } from '@/lib/ads/glossary';
import { closeAt } from '@/lib/ads/cierre-rules';
import { METRIC_SLOTS } from '@/lib/ads/quota';
import { addDays, dayClosed, zonedParts } from '@/lib/ads/rules';

// --- Fechas para la gestora (5C: salen de lib/ads/format.ts, el formato común del módulo) --------------------------

/** «28 nov» para un día AAAA-MM-DD. */
export const dayEs = (ymd: string): string => day(ymd);

/** «hoy 06:30», «ayer 06:30» o «27 nov 06:30» (hora de Madrid). */
export const whenEs = (iso: string, now: Date = new Date()): string => when(iso, now);

// --- U12: de cuándo son los datos -----------------------------------------------------------------------------------

export type DataFreshness = {
  /** Último día completo más reciente entre las cuentas (AAAA-MM-DD) o `null` si ninguna tiene un día completo. */
  completeUntil: string | null;
  /** Cuentas con un último día completo más antiguo (o ninguno). */
  behind: number;
  /** Última descarga de métricas que fue bien (ISO) o `null`. */
  lastDownload: string | null;
  /** ¿Están sanas las métricas de todas las cuentas? Sin definir: no se sabe, y no se promete nada. */
  metricsOk?: boolean;
  text: string;
};

/** Un solo nombre para las cuentas con menos días que la más adelantada: «van por detrás». */
const porDetras = (n: number): string => `${n} cuenta${n > 1 ? 's van' : ' va'} por detrás`;

/**
 * «Datos cerrados hasta el 28 nov · última descarga hoy 06:30», y si alguna cuenta va por detrás, cuántas. Nunca dice
 * más de lo que hay: sin ningún día completo, lo dice.
 */
export function dataFreshness(input: { lastComplete: (string | null)[]; lastDownloads: (string | null)[] }, now: Date = new Date()): DataFreshness {
  const days = input.lastComplete.filter((d): d is string => Boolean(d)).sort();
  const completeUntil = days.length ? days[days.length - 1] : null;
  const behind = completeUntil ? input.lastComplete.filter((d) => !d || d < completeUntil).length : input.lastComplete.length;
  const downloads = input.lastDownloads.filter((d): d is string => Boolean(d)).sort();
  const lastDownload = downloads.length ? downloads[downloads.length - 1] : null;
  const parts = [
    completeUntil ? `Datos cerrados hasta el ${dayEs(completeUntil)}` : 'Aún no hay ningún día cerrado descargado',
    lastDownload ? `última descarga ${whenEs(lastDownload, now)}` : 'sin ninguna descarga correcta'
  ];
  if (completeUntil && behind > 0) parts.push(porDetras(behind));
  return { completeUntil, behind, lastDownload, text: parts.join(' · ') };
}

/**
 * Aviso para las pantallas si ayer sigue sin cerrar pasada su hora (03:10 en Madrid): cuándo viene la siguiente descarga y
 * cuántas cuentas van por detrás. `null` si todas tienen ayer, si aún no ha llegado la hora del cierre, o si no hay ningún día
 * completo (eso lo dice cada pantalla). «La última comprobación» solo se promete mientras se conserva en todas: las
 * condiciones de lib/ads/espera-ayer.ts.
 */
export function avisoSinAyer(f: Pick<DataFreshness, 'completeUntil' | 'behind' | 'lastDownload' | 'metricsOk'>, now: Date = new Date()): { titulo: string; texto: string } | null {
  if (!f.completeUntil) return null;
  const z = zonedParts(now, 'Europe/Madrid');
  const ayer = addDays(z.date, -1);
  const hasta = `Datos hasta el ${dayEs(f.completeUntil)}.`;
  const atras = f.behind > 0 ? `${porDetras(f.behind)}.` : null;
  const soloAtras = atras ? { titulo: atras, texto: `El resto tiene datos hasta el ${dayEs(f.completeUntil)}.` } : null;
  if (f.completeUntil >= ayer) return soloAtras;
  const unDia = f.completeUntil === addDays(ayer, -1);
  const cierre = closeAt(ayer, 'Europe/Madrid');
  // Antes de su hora no falta nada: ayer aún no ha cerrado, vaya como vaya la descarga (su fallo lo dice la cobertura).
  if (unDia && cierre && now < cierre) return soloAtras;
  const hora = (s: { hour: number; minute: number }) => `${String(s.hour).padStart(2, '0')}:${String(s.minute).padStart(2, '0')}`;
  const siguiente = METRIC_SLOTS.find((s) => s.hour * 60 + s.minute > z.hour * 60 + z.minute);
  const seConserva = unDia && f.metricsOk === true && Boolean(f.lastDownload) && !dayClosed(ayer, 'Europe/Madrid', new Date(f.lastDownload!));
  const manana = closeAt(z.date, 'Europe/Madrid');
  const cuando = `Próxima descarga: ${siguiente ? hora(siguiente) : `mañana, ${hora(manana ? zonedParts(manana, 'Europe/Madrid') : METRIC_SLOTS[0])}`}.`;
  return { titulo: unDia ? 'Ayer sin cerrar.' : hasta, texto: `${cuando} ${atras ?? (seConserva ? 'Mientras, ves la última comprobación.' : 'Mientras, verás «sin comprobar».')}` };
}

/**
 * Las cuentas que van por detrás o sin comprobar, con su motivo. Ningún filtro de Todas las cuentas las enseña todas: «Por
 * comprobar» deja fuera las que tienen tarea y las que solo tienen menos días.
 */
export function cuentasSinPonerAlDia(
  cuentas: readonly { id: string; name: string | null; customerIdLabel: string; lastCoverage: string | null }[],
  cobertura: readonly { accountId: string; checked: boolean; problems: Parameters<typeof problemsText>[0] }[],
  completeUntil: string | null
): { id: string; nombre: string; motivo: string }[] {
  const de = new Map(cobertura.map((c) => [c.accountId, c]));
  return cuentas
    .map((a) => {
      const c = de.get(a.id);
      const dias = completeUntil && (!a.lastCoverage || a.lastCoverage < completeUntil) ? [a.lastCoverage ? `Datos hasta el ${dayEs(a.lastCoverage)}` : 'Sin ningún día cerrado'] : [];
      return { id: a.id, nombre: a.name ?? a.customerIdLabel, motivo: [...dias, ...(c && !c.checked ? problemsText(c.problems) : [])].join('. ') };
    })
    .filter((x) => x.motivo)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

// --- U6: Hoy en treinta segundos ------------------------------------------------------------------------------------

/** Orden de las bandas de Hoy: lo urgente arriba; lo técnico (solo administración) va al final, fuera de esta lista. */
export const TODAY_ORDER = ['urgente', 'vencido', 'por_decidir', 'tareas', 'lotes', 'esperando', 'seguimiento'] as const;
export type TodayBand = (typeof TODAY_ORDER)[number];
export const TODAY_BAND_LABEL: Record<TodayBand, string> = {
  urgente: 'Urgente',
  vencido: 'Vencido',
  por_decidir: 'Por decidir',
  tareas: 'Tareas por aprobar',
  lotes: 'Lotes de términos',
  esperando: 'Esperando a terceros',
  seguimiento: 'En seguimiento'
};

type Len = { length: number };
export type TodayCountsInput = { urgent: Len; overdue: Len; decide: { decisions: Len; fyi: Len; below: Len }; lots: Len; waiting: Len; following: Len };

export function todayCounts(v: TodayCountsInput, proposals: number): Record<TodayBand, number> {
  return {
    urgente: v.urgent.length,
    vencido: v.overdue.length,
    por_decidir: v.decide.decisions.length + v.decide.fyi.length + v.decide.below.length,
    tareas: proposals,
    lotes: v.lots.length,
    esperando: v.waiting.length,
    seguimiento: v.following.length
  };
}

/**
 * Las bandas con algo, en el orden de Hoy, para la línea de arriba («2 urgentes · 1 vencido · 4 por decidir»).
 * `mine`: la vista está filtrada con «Solo lo mío» (nunca verde: puede haber hallazgos de otras personas).
 * `blindRules`: cuentas con alguna regla «sin comprobar» aunque sus fuentes estén sanas (el verde no afirma «todas
 * comprobadas» si las hay; el tono sigue verde porque «el lead no llega» sale «sin comprobar» en toda cuenta sin CRM).
 * `canApprove: false` (5C): quien no puede aprobar tareas las ve como «esperando aprobación», y no cuentan como pendiente
 * suyo (no le ponen la cabecera en ámbar). Sin el campo, como siempre.
 * `extraPending` (ADS-17-HOY): lo que «Por hacer» pinta fuera de estas bandas (tarjetas y verificaciones del piloto, lotes
 * con negativas aprobadas sin aplicar): cuenta como pendiente, así que el titular nunca dice «nada pendiente» en verde.
 * `incomplete`: alguna de esas lecturas falló; no se sabe si hay algo, así que ni verde ni «nada pendiente».
 */
export function todayHeadline(
  c: Record<TodayBand, number>,
  cov: { checked: number; total: number; evaluated: boolean; mine?: boolean; blindRules?: number; canApprove?: boolean; extraPending?: number; reviews?:number; incomplete?: boolean } = { checked: 1, total: 1, evaluated: true }
): { tone: 'danger' | 'warning' | 'success'; text: string; bands: { band: TodayBand; count: number; label: string }[] } {
  const waitApproval = cov.canApprove === false;
  const bands = TODAY_ORDER.filter((b) => c[b] > 0 && b !== 'seguimiento').map((b) => ({ band: b, count: c[b], label: `${c[b]} ${b==='vencido' && cov.reviews ? 'por revisar':bandWord(b, c[b], waitApproval)}` }));
  const extra = (cov.extraPending ?? 0) > 0;
  const pending = c.vencido + c.por_decidir + (waitApproval ? 0 : c.tareas) + c.lotes > 0 || extra;
  // «Cero frente a sin dato»: sin evaluación o con cuentas sin comprobar, «nada pendiente» nunca sale en verde.
  const blind = !cov.evaluated || cov.checked < cov.total;
  const tone = c.urgente > 0 ? 'danger' : pending || blind || cov.mine || cov.incomplete ? 'warning' : 'success';
  const rest = cov.reviews ? `Pendientes de revisión (${c.vencido}).` : c.vencido > 0 ? `Empieza por lo vencido (${c.vencido}).` : '';
  let text: string;
  if (c.urgente > 0) text = cov.mine ? `${c.urgente} urgente${c.urgente > 1 ? 's' : ''} tuyo${c.urgente > 1 ? 's' : ''}: empieza por ahí.` : `${c.urgente} urgente${c.urgente > 1 ? 's' : ''}: empieza por ahí.`;
  else if (!cov.evaluated) text = 'Reglas aún sin evaluar: todavía no se sabe si hay hallazgos.';
  else if (!bands.length && !extra && cov.incomplete) text = 'No se pudo leer todo lo pendiente: reintenta en «Por hacer».';
  else if (bands.length || extra) text = (cov.mine ? `Nada urgente tuyo. ${rest}` : `Nada urgente${blind ? ` en las ${cov.checked} cuentas comprobadas` : ''}. ${rest}`).trim();
  else if (cov.mine) text = 'Nada tuyo pendiente hoy. Estás viendo solo lo tuyo: puede haber hallazgos de otras personas.';
  else if (blind) text = `Sin hallazgos en ${cov.checked === 1 ? 'la cuenta comprobada' : `las ${cov.checked} cuentas comprobadas`}; ${cov.total - cov.checked} no se ${cov.total - cov.checked === 1 ? 'pudo' : 'pudieron'} comprobar.`;
  else if (cov.blindRules) text = `Nada pendiente hoy. En ${cov.blindRules} cuenta${cov.blindRules > 1 ? 's' : ''} alguna regla quedó sin comprobar (mira «ver cuáles no»).`;
  else text = 'Nada pendiente hoy: todas las cuentas comprobadas y sin hallazgos.';
  return { tone, text, bands };
}

function bandWord(b: TodayBand, n: number, waitApproval = false): string {
  const pl = n > 1;
  switch (b) {
    case 'urgente':
      return pl ? 'urgentes' : 'urgente';
    case 'vencido':
      return pl ? 'vencidos' : 'vencido';
    case 'por_decidir':
      return 'por decidir';
    case 'tareas':
      if (waitApproval) return pl ? 'tareas esperando aprobación' : 'tarea esperando aprobación';
      return pl ? 'tareas por aprobar' : 'tarea por aprobar';
    case 'lotes':
      return pl ? 'lotes de términos' : 'lote de términos';
    case 'esperando':
      return 'esperando a terceros';
    case 'seguimiento':
      return 'en seguimiento';
  }
}

/**
 * A dónde va un hallazgo tras responderlo (piloto, F1): «el cliente lo quiere» y «no es un problema» lo descartan (queda en
 * «Cerrados» de la ficha); el resto lo deja en «En espera» (esperando, en seguimiento o pospuesto).
 */
export function responseDestination(key: ResponseKey): 'descartado' | 'espera' {
  return key === 'cliente_lo_quiere' || key === 'no_es_problema' ? 'descartado' : 'espera';
}

/** Bandas de la vista «Por hacer» de Hoy (piloto PA-PRES-01), en orden. «Esperando» y «En seguimiento» van a «En espera». */
export const HACER_BANDS = ['urgente', 'vencido', 'por_decidir', 'tareas', 'lotes'] as const satisfies readonly TodayBand[];
export const ESPERA_BANDS = ['esperando', 'seguimiento'] as const satisfies readonly TodayBand[];

/** Cuentas sin vigilar: cuentas distintas con alguna descarga nuestra caída (pestaña Técnico, titular y su bloque, F3). */
export function technicalAccountCount(technical: { id: string; accountId: string | null }[]): number {
  return new Set(technical.map((f) => f.accountId ?? f.id)).size;
}

/**
 * Recuentos de las pestañas de vista de Hoy (piloto PA-PRES-01): cada uno es la suma de las bandas que pinta su vista.
 * `mine` («Solo lo mío»): las tareas por aprobar (de todos) no se pintan, así que no cuentan (como `todayCounts(v, 0)`).
 * `technical`: cuentas con nuestra descarga caída (solo lo ve administración). Las tareas cuentan aunque quien mira no
 * pueda aprobarlas: la banda se pinta igual («esperando aprobación»), y el recuento es el de lo que se ve.
 */
export function hoyTabCounts(c: Record<TodayBand, number>, opts: { mine?: boolean; technical?: number } = {}): { hacer: number; espera: number; tecnico: number } {
  const hacer = HACER_BANDS.reduce((s, b) => s + (b === 'tareas' && opts.mine ? 0 : c[b]), 0);
  const espera = ESPERA_BANDS.reduce((s, b) => s + c[b], 0);
  return { hacer, espera, tecnico: opts.technical ?? 0 };
}

// --- ADS-17-MIO: «Solo lo mío» y los lotes aprobados sin aplicar ---------------------------------------------------------
// El aviso del lote se resuelve al aprobar la última propuesta (terms.ts, refreshLotFinding), así que con «Solo lo mío» lo
// aprobado quedaba sin camino a Términos. Se recupera solo para quien puede editar, y sin cuentas ajenas: el piloto de Ads
// (decide lo de Ads de todas las cuentas) o las cuentas cuyo aviso de lote le toca con el reparto actual.

export type RouteLike = { recipients: { target: string }[]; muted?: boolean };

/** El aviso le toca a `target` (misma regla que el filtro «lo mío»: lo silenciado es del dueño). */
export function routedTo(res: RouteLike, target: string | null): boolean {
  if (!target) return false;
  return res.recipients.some((r) => r.target === target) || (Boolean(res.muted) && target === 'dueno');
}

/** Lotes aprobados sin aplicar que «Solo lo mío» enseña. Sin permiso de edición, ninguno. */
export function mineLots<T extends { accountId: string }>(rows: T[], o: { canEdit: boolean; isPilot: boolean; mineAccounts: ReadonlySet<string> }): T[] {
  if (!o.canEdit) return [];
  if (o.isPilot) return rows;
  return rows.filter((r) => o.mineAccounts.has(r.accountId));
}

/** Una línea de cobertura: «23 de 25 cuentas comprobadas · evaluado hoy 09:12». */
export function coverageLine(c: { checked: number; total: number }, evaluatedAt: string | null, now: Date = new Date()): string {
  const acc = `${c.checked} de ${c.total} cuenta${c.total === 1 ? '' : 's'} comprobada${c.total === 1 ? '' : 's'}`;
  return `${acc} · ${evaluatedLine(evaluatedAt, now)}`;
}

/** La segunda mitad de `coverageLine` («evaluado hoy 09:12»), para donde la cifra de cuentas ya está a la vista. */
export function evaluatedLine(evaluatedAt: string | null, now: Date = new Date()): string {
  return evaluatedAt ? `evaluado ${whenEs(evaluatedAt, now)}` : 'aún sin evaluar';
}

// --- U8: respuestas del hallazgo, tres a la vista y el resto en «Otra respuesta» -------------------------------------------------

export type ResponseKey = 'hecho' | 'lo_hago_yo' | 'esperando_cliente' | 'cliente_lo_quiere' | 'ya_lo_sabia' | 'no_es_problema' | 'posponer' | 'encargar';
export type ResponseOption = { key: ResponseKey; label: string; needs?: 'reason' | 'until' | 'days' | 'untilOptional'; hint: string; primary: boolean };

/**
 * Las ocho respuestas (las mismas claves que el motor; solo cambian los textos, que salen del glosario). Las
 * explicaciones dicen lo que pasa de verdad (`responseEffect` de finding-rules.ts).
 */
export const RESPONSE_OPTIONS: ResponseOption[] = [
  { key: 'hecho', label: RESPONSE_BUTTON.hecho, primary: true, hint: 'La herramienta lo comprueba: si deja de verlo, lo cierra; si sigue a los 2 días, vuelve como vencido.' },
  { key: 'lo_hago_yo', label: RESPONSE_BUTTON.lo_hago_yo, primary: true, hint: 'Tienes 2 días. Si deja de verse, se cierra; si no, vuelve como vencido.' },
  { key: 'esperando_cliente', label: RESPONSE_BUTTON.esperando_cliente, needs: 'until', primary: true, hint: 'En «Esperando a terceros» hasta la fecha; si sigue ahí, vuelve como vencido.' },
  { key: 'encargar', label: RESPONSE_BUTTON.encargar, needs: 'untilOptional', primary: false, hint: 'Crea una tarea en ClickUp para el equipo, en la lista del cliente. En espera hasta la entrega (7 días sin fecha). Sin cliente vinculado, solo queda anotado.' },
  { key: 'posponer', label: RESPONSE_BUTTON.posponer, needs: 'days', primary: false, hint: 'Vuelve en 1, 7 o 28 días. Máximo dos veces.' },
  { key: 'ya_lo_sabia', label: RESPONSE_BUTTON.ya_lo_sabia, primary: false, hint: 'No hace falta hacer nada ahora. Se guarda y no vuelve a salir en 7 días.' },
  { key: 'cliente_lo_quiere', label: RESPONSE_BUTTON.cliente_lo_quiere, needs: 'reason', primary: false, hint: 'Di qué quiere el cliente. No se avisa de esta causa en un año.' },
  { key: 'no_es_problema', label: RESPONSE_BUTTON.no_es_problema, needs: 'reason', primary: false, hint: 'Explica por qué. No se avisa de esta causa en 90 días.' }
];

/**
 * T2 (Fable, tanda 4): las tarjetas «Para que lo sepas» no tienen nada que arreglar. Un solo botón a la vista, «Visto»
 * (clave `ya_lo_sabia`, la que ya existe: no hace falta otra respuesta en el servidor), y el resto en «Otra respuesta».
 */
export function primaryResponses(fyi: boolean): ResponseKey[] {
  return fyi ? ['ya_lo_sabia'] : RESPONSE_OPTIONS.filter((o) => o.primary).map((o) => o.key);
}

// --- U9: buscar y filtrar en Cartera ----------------------------------------------------------------------------------

export type CarteraFilter = { q: string; urgent: boolean; reviewOverdue: boolean; unchecked: boolean; levels: string[] };
export const EMPTY_FILTER: CarteraFilter = { q: '', urgent: false, reviewOverdue: false, unchecked: false, levels: [] };

export type FilterableRow = { name: string; customerIdLabel: string; clientName: string | null; level: string | null; checked: boolean; urgentFindings: number; reviewOverdue: boolean };

/** Minúsculas, sin tildes ni guiones, para buscar «clinica» o «1234567890» igual que «Clínica» o «123-456-7890». */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[-\s]+/g, ' ')
    .trim();
}

const compact = (s: string) => normalizeSearch(s).replace(/ /g, '');

/** Filtros combinados con «y»; los niveles entre sí con «o». Busca en cuenta, número y cliente. */
export function filterPortfolio<T extends FilterableRow>(rows: T[], f: CarteraFilter): T[] {
  const q = normalizeSearch(f.q);
  const qc = compact(f.q);
  return rows.filter((r) => {
    if (q) {
      const hay = [r.name, r.clientName ?? ''].map(normalizeSearch).some((x) => x.includes(q)) || (qc.length >= 3 && compact(r.customerIdLabel).includes(qc));
      if (!hay) return false;
    }
    if (f.urgent && r.urgentFindings === 0) return false;
    if (f.reviewOverdue && !r.reviewOverdue) return false;
    if (f.unchecked && r.checked) return false;
    if (f.levels.length && !f.levels.includes(r.level ?? '')) return false;
    return true;
  });
}

// --- F2 (Fable, tanda 4): filtros y orden de Cartera en la URL, para volver de una cuenta y encontrarlos igual --------

// Panel de la cartera (4 dic 2026): «spent», «cpl» y «conv7» ordenan ahora por el gasto, el CPL y las conversiones del
// periodo elegido (las claves no cambian para que los enlaces guardados sigan valiendo), y se suman impresiones, clics,
// CTR y CPC medio.
export const CARTERA_SORT_KEYS = ['name', 'client', 'spent', 'impr', 'clicks', 'ctr', 'cpc', 'pace', 'cpl', 'conv7', 'measurement', 'findings', 'audit', 'change', 'review', 'next', 'health'] as const;
export type CarteraSortKey = (typeof CARTERA_SORT_KEYS)[number];
export type CarteraSort = { key: CarteraSortKey; dir: 1 | -1 };
export const DEFAULT_SORT: CarteraSort = { key: 'findings', dir: -1 };
const FLAG_PARAM = { urgent: 'urgentes', reviewOverdue: 'vencida', unchecked: 'sin_comprobar' } as const;
/** Las columnas de texto se ordenan de la A a la Z al primer clic; las de cifras, de peor (mayor) a mejor. */
export const TEXT_SORT_KEYS: readonly CarteraSortKey[] = ['name', 'client'];

/** `?q=clinica&f=urgentes,vencida&n=A,B&o=cpl&d=asc` → filtro y orden. Lo que no se entiende se ignora. */
export function carteraFromQuery(p: { get(name: string): string | null }): { filter: CarteraFilter; sort: CarteraSort } {
  const list = (k: string) => (p.get(k) ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const flags = list('f');
  const o = p.get('o');
  const key = (CARTERA_SORT_KEYS as readonly string[]).includes(o ?? '') ? (o as CarteraSortKey) : DEFAULT_SORT.key;
  const d = p.get('d');
  const firstDir: 1 | -1 = key === DEFAULT_SORT.key ? DEFAULT_SORT.dir : TEXT_SORT_KEYS.includes(key) ? 1 : -1;
  return {
    filter: {
      q: (p.get('q') ?? '').slice(0, 100),
      urgent: flags.includes(FLAG_PARAM.urgent),
      reviewOverdue: flags.includes(FLAG_PARAM.reviewOverdue),
      unchecked: flags.includes(FLAG_PARAM.unchecked),
      levels: list('n').filter((l) => /^[A-Za-z0-9]{1,3}$/.test(l))
    },
    sort: { key, dir: d === 'asc' ? 1 : d === 'desc' ? -1 : firstDir }
  };
}

/** Filtro y orden → cadena de búsqueda («q=…&f=…»), vacía con lo de por defecto. */
export function carteraToQuery(filter: CarteraFilter, sort: CarteraSort): string {
  const p = new URLSearchParams();
  if (filter.q.trim()) p.set('q', filter.q.trim());
  const flags = (Object.keys(FLAG_PARAM) as (keyof typeof FLAG_PARAM)[]).filter((k) => filter[k]).map((k) => FLAG_PARAM[k]);
  if (flags.length) p.set('f', flags.join(','));
  if (filter.levels.length) p.set('n', filter.levels.join(','));
  if (sort.key !== DEFAULT_SORT.key || sort.dir !== DEFAULT_SORT.dir) {
    p.set('o', sort.key);
    p.set('d', sort.dir === 1 ? 'asc' : 'desc');
  }
  return p.toString();
}

export function activeFilters(f: CarteraFilter): number {
  return (f.q.trim() ? 1 : 0) + (f.urgent ? 1 : 0) + (f.reviewOverdue ? 1 : 0) + (f.unchecked ? 1 : 0) + f.levels.length;
}

// --- P3: resumen semanal por cuenta (sin casar por prefijo del nombre) ------------------------------------------------

export type WeekRow = { accountId: string; name: string; churn: WeekAccount['churn']; text: string };

/** Una fila por cuenta con novedad, con SU texto (por identificador, no por nombre); y cuántas sin novedad. */
export function weekSummaryRows(accounts: (WeekAccount & { accountId: string })[]): { rows: WeekRow[]; quiet: number; risky: { accountId: string; name: string }[] } {
  const rows: WeekRow[] = [];
  let quiet = 0;
  for (const a of accounts) {
    const text = weeklyAccountText(a);
    if (text === null) quiet++;
    else rows.push({ accountId: a.accountId, name: a.name, churn: a.churn, text });
  }
  return { rows, quiet, risky: accounts.filter((a) => a.churn !== 'verde').map((a) => ({ accountId: a.accountId, name: a.name })) };
}
