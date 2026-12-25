// Módulo Google Ads · reglas puras de los hallazgos del paso 2 (sin base de datos ni red; pruebas en tests/ads-hallazgos.test.ts).
// Diseño: docs/ads/DISENO-TECNICO-ADS.md v2 §6 (lista cerrada, precedencia, ciclo de vida, avisos) y §7 (Cartera,
// objetivo provisional). Investigación: 5.1 (medición rota con binomial negativa), 7.1-7.4 (hallazgos, tope de atención,
// silencios y respuestas).
//
// Cada regla recibe la foto de UNA cuenta (lo que findings.ts lee de las tablas ads_*) y devuelve «ok», «hallazgo» o
// «no_comprobado». Antes de evaluarla, `gateRule` mira que sus fuentes estén sanas (MED-00) y su ventana de días cubierta
// (cero frente a «sin dato», §3.1): si no, la regla NO afirma nada. Todo va en la moneda de la cuenta.
import { addDays, CORE_SOURCES, daysBetween, SOURCE_LABEL, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { SHARE_FLOOR } from '@/lib/ads/share';
import { CHANGE_STATUS, changeFieldKey, changeFieldLabel, changeLabel, changeRowText } from '@/lib/ads/glossary';
import { day as dayEs, money as moneyEs } from '@/lib/ads/format';
import { esFestivoNacional } from '@/lib/ads/festivos-es';

// --- Tipos ------------------------------------------------------------------------------------------------------------

export type FindingKind =
  | 'fuente_sin_datos'
  | 'cuenta_no_sirve'
  | 'campana_parada_desbocada'
  | 'landing_caida'
  | 'rechazo_con_gasto'
  | 'medicion_rota'
  | 'ritmo_gasto'
  | 'pausado_aportaba'
  | 'cambio_ajeno'
  // Paso 4 (lote de términos, lib/ads/terms.ts): hallazgos visibles 9 y 10.
  | 'termino_come_gasto'
  | 'lote_terminos'
  // Paso 5 (lo que no se ve desde las métricas de campaña, lib/ads/signal-rules.ts): hallazgos visibles 5, 7 y 14.
  | 'lead_no_llega'
  | 'llamadas'
  | 'lanzamiento'
  // Paso 6 (diagnóstico con el porqué, lib/ads/diagnostics.ts): hallazgo visible 13, solo con el interruptor encendido.
  | 'caida_leads';

/** Número de la lista cerrada (investigación 7.1) y texto corto para la pantalla. */
export const KIND_INFO: Record<FindingKind, { n: number; label: string }> = {
  cuenta_no_sirve: { n: 1, label: 'Publicación de anuncios bloqueada' },
  rechazo_con_gasto: { n: 2, label: 'Anuncio rechazado con gasto' },
  landing_caida: { n: 3, label: 'Página de destino caída con gasto' },
  campana_parada_desbocada: { n: 4, label: 'Campaña parada o gasto desbocado' },
  lead_no_llega: { n: 5, label: 'El lead no llega al cliente' },
  pausado_aportaba: { n: 6, label: 'Algo pausado que aportaba leads, o cierre sin pausar' },
  llamadas: { n: 7, label: 'Llamadas a cero o que nadie coge' },
  ritmo_gasto: { n: 8, label: 'Ritmo de gasto fuera de banda' },
  termino_come_gasto: { n: 9, label: 'Un término nuevo se come el gasto del día' },
  lote_terminos: { n: 10, label: 'Lote de términos de la cuenta' },
  cambio_ajeno: { n: 11, label: 'Cambio ajeno en algo con gasto' },
  medicion_rota: { n: 12, label: 'Medición rota' },
  caida_leads: { n: 13, label: 'Caída de leads o subida de CPL, con su porqué' },
  lanzamiento: { n: 14, label: 'Lanzamiento de campaña que no arranca' },
  fuente_sin_datos: { n: 15, label: 'Nuestra fuente está sin datos' }
};

/**
 * Precedencia de causas (§6.2): 15 > 1 > 4 > 3 > 2 > 12 > 8 / 6 / 11. Menor número = manda más. Paso 5 (§15.4): el lead
 * que no llega (5) va entre el rechazo y la medición (si no llega ningún lead, eso explica una medición «rota»); las
 * llamadas (7) y el lanzamiento (14), con los partes (8 / 6 / 11): no tapan a esos ni esos a ellas.
 */
export const PRECEDENCE: Record<FindingKind, number> = {
  fuente_sin_datos: 0,
  cuenta_no_sirve: 1,
  campana_parada_desbocada: 2,
  landing_caida: 3,
  rechazo_con_gasto: 4,
  lead_no_llega: 4.5,
  medicion_rota: 5,
  llamadas: 6,
  lanzamiento: 6,
  ritmo_gasto: 6,
  pausado_aportaba: 6,
  cambio_ajeno: 6,
  termino_come_gasto: 6,
  // Paso 6: la caída con su porqué va detrás de las causas concretas (si una de ellas está abierta, es evidencia dentro).
  caida_leads: 6,
  // El lote es una rutina semanal, no una causa: nunca tapa a otro (lo gestiona lib/ads/terms.ts directamente).
  lote_terminos: 7
};

export type Outcome = 'ok' | 'hallazgo' | 'no_comprobado';
export type Channel = 'interrupcion' | 'parte' | 'lote';
export type Severity = 'alta' | 'media' | 'baja';

export type FindingDraft = {
  kind: FindingKind;
  scope: 'cuenta' | 'campana' | 'agencia';
  campaignNativeId: string | null;
  causeKey: string;
  channel: Channel;
  recipient: 'gestor' | 'tecnico';
  severity: Severity;
  /** «Para que lo sepas» (no pide decisión): cuenta en el corte de 3, no en el de 5. */
  fyi: boolean;
  title: string;
  /** Líneas legibles de evidencia (la pantalla las enseña tal cual) y datos en bruto. */
  lines: string[];
  data: Record<string, unknown>;
  exposure: number | null;
  confidence: 'alta' | 'media' | 'baja';
  /**
   * Causas que este hallazgo sustituye (la cuenta entera a cero, en vez de cada acción): la fila viva de una de ellas pasa
   * a ser la suya, con su tarea. Lo que se respondió sobre ellas solo lo tapa si se respondió sobre TODAS y desde `since`,
   * el primer día del problema nuevo: una respuesta sobre una acción no habla de la cuenta entera, ni una vieja de esta racha.
   */
  absorbs?: { keys: string[]; since: string };
};

/**
 * `uncheckedCauses`: causas que esta vez no se pudieron comprobar dentro de una regla que sí se evaluó (p. ej. una acción
 * con clics fuera de banda): su hallazgo vivo no se resuelve, queda «sin comprobar desde…» (revisor, 28 nov).
 */
/** `missingDays`: días sin completar que impidieron comprobar la regla entera o alguna de sus causas (lib/ads/espera-ayer.ts).
 *  `lastConversionDay`: último día con alguna conversión principal (medición): cierra la racha de la cuenta (`silenceBroken`). */
export type RuleResult = { outcome: Outcome; reason: string | null; findings: FindingDraft[]; dataThrough: string | null; uncheckedCauses?: string[]; missingDays?: string[]; lastConversionDay?: string };

export type ScheduleSlot = { day: string; startHour: number; startMinute: number; endHour: number; endMinute: number };
export type CampaignIn = {
  nativeId: string;
  name: string | null;
  status: string | null;
  servingStatus: string | null;
  channelType: string | null;
  budgetNativeId: string | null;
  startDate: string | null;
  endDate: string | null;
  adSchedule: ScheduleSlot[] | null;
  /** Mejora D2: la consulta aislada de fechas falló (error literal); las fechas son las últimas guardadas o ninguna. */
  datesError?: string | null;
  /** Mejora D6: estrategia de puja y si lleva CPA o ROAS objetivo (maximizar conversiones sin objetivo = limitada por diseño). */
  biddingStrategyType?: string | null;
  hasTarget?: boolean;
};
export type BudgetIn = { nativeId: string; amount: number | null; period: string | null; status: string | null };
export type DailyIn = {
  campaignNativeId: string;
  day: string;
  cost: number;
  impressions: number;
  clicks: number;
  conversions: number;
  /** Mejora D6: cuota de impresiones de Búsqueda y la perdida por presupuesto de ese día (null = Google no la da). */
  is?: number | null;
  budgetLost?: number | null;
};
export type HourlyIn = { campaignNativeId: string; day: string; hour: number; impressions: number; clicks: number; cost: number; conversions: number };
export type PolicyIn = { campaignNativeId: string | null; adGroupNativeId: string; name: string | null; status: string | null; entityKind: string; adsTotal: number; adsApproved: number; adsDisapproved: number; keywordsDisapproved: number };
export type LandingIn = {
  url: string;
  urlNormalized: string;
  cost7d: number;
  clicks7d: number;
  lastCheckAt: Date | null;
  lastCheckStatus: string | null;
  lastCheckOk: boolean | null;
  consecutiveFailures: number;
  campaignNativeIds: string[];
  /** Paso 5 (MED-18, MED-16): prueba activa del formulario sin envío. */
  formStatus?: string | null;
  formSeenAt?: Date | null;
  formChangedAt?: Date | null;
  formFailures?: number;
  formSummary?: Record<string, unknown>;
};
export type ChangeIn = {
  changeAt: Date;
  userEmail: string | null;
  actorClass: string;
  clientType: string | null;
  resourceType: string | null;
  campaignNativeId: string | null;
  operation: string | null;
  changedFields: string[];
  newValue: Record<string, unknown> | null;
  /** H-07: valor anterior (old_resource), para escribir «30 € → 45 €» en el cambio ajeno. */
  oldValue?: Record<string, unknown> | null;
  /** Mejora D3: recurso cambiado (customers/…/campaignBudgets/ID en un cambio de presupuesto). */
  changedResource?: string | null;
};
/** Mejora D4: festivo del calendario del diagnóstico (ads_diag_events de la cuenta o de la agencia y el calendario del núcleo). */
export type HolidayIn = { day: string; endDay: string | null; title: string };
export type ConversionIn = { conversionAction: string; day: string; conversionsByConvDate: number };
export type ActionIn = { resourceName: string; name: string | null; primaryForGoal: boolean | null; includeInConversions: boolean | null; status: string | null; category?: string | null; type?: string | null; /** Mejora D9: ONE_PER_CLICK («una») o MANY_PER_CLICK («todas»). */ countingType?: string | null };
export type GoalIn = { kind: 'provisional' | 'acordado'; cplMax: number | null; budgetUsual: number | null } | null;

export { DEFAULT_THRESHOLDS, mergeThresholds, THRESHOLD_LIMITS, type Thresholds } from '@/lib/ads/thresholds';
import type { Thresholds } from '@/lib/ads/thresholds';
import type { CallsIn, ClosureIn, CrmIn, LeadFormsIn } from '@/lib/ads/signal-rules';
export { isInflatedMeasurement } from '@/lib/ads/medicion-rama';
import { biddingStatusText, learnsFromConversionChange, summarizeBidding, type BiddingDay, type BiddingSummary } from '@/lib/ads/bidding-status';
import { tagKindLabel, tagLosses, type TagLoss } from '@/lib/ads/tag-check';

/** Foto de una cuenta para evaluar sus reglas. */
export type AccountInput = {
  accountId: string;
  name: string;
  status: string | null;
  currency: string | null;
  /** R9 · D1: tipo de cuenta elegido por una persona. undefined (consumidor parcial) = null = desconocido; nunca «contactos».
   *  En «tienda» no hay avisos de formulario; en desconocido solo cuenta la evidencia de formulario si antes se vio uno. */
  accountType?: 'contactos' | 'tienda' | null;
  /** Fecha, hora (0-23) y día de la semana (0 = domingo) de ahora en la zona de la cuenta. */
  today: string;
  hour: number;
  now: Date;
  /** Último día con las conversiones ya llegadas (ayer desde las 15:00 de la cuenta; antes, anteayer). Sin él, ayer. */
  convThrough?: string;
  campaigns: CampaignIn[];
  budgets: BudgetIn[];
  /** Filas diarias de campaña (sin fila = 0 SOLO si el día está en `covered`). */
  daily: DailyIn[];
  covered: Set<string>;
  /** Filas horarias de hoy y de las 4 semanas anteriores; `hourlyDays`: días con latido guardado. */
  hourly: HourlyIn[];
  hourlyDays: Set<string>;
  /** Última hora completa de hoy cuyo dato horario se da por bueno (latido con su retraso); null = no hay. */
  hourlyThrough: number | null;
  policies: PolicyIn[];
  landing: LandingIn[];
  changes: ChangeIn[];
  conversions: ConversionIn[];
  actions: ActionIn[];
  goal: GoalIn;
  health: Partial<Record<AdsSource, SourceHealth>>;
  /** Lo que hay que saber de las fuentes para la regla 15 (con su última vez bien y su error). */
  sourceDetail?: Partial<Record<AdsSource, { lastOkAt: string | null; lastError: string | null; critical: boolean }>>;
  /** Desde cuándo se ve la cuenta (una recién dada de alta aún no tiene datos: no es «fuente caída»). */
  firstSeenAt?: Date | null;
  /** Paso 3 (EST-06): controles de la auditoría de higiene que reaparecieron hace poco, con el autor del cambio que lo explica. */
  auditRegressions?: { control: string; title: string; actor: string | null; at: Date }[];
  /** Paso 5 (lib/ads/signal-rules.ts): leads del CRM (núcleo o simulado), llamadas, formularios de Google y cierres. */
  crm?: CrmIn | null;
  calls?: CallsIn | null;
  leadForms?: LeadFormsIn | null;
  closures?: ClosureIn[];
  /** Mejora D4: festivos del calendario del diagnóstico de las últimas 5 semanas (sin calendario: ninguno). */
  holidays?: HolidayIn[];

  /** Mejora G3: estado de Smart Bidding de cada campaña por día (id nativo), de ads_campaign_status_daily. */
  bidding?: BiddingDay[];
  t: Thresholds;
};

// --- Definición de cada regla: fuentes, ventana y cadencia -------------------------------------------------------------

export type Cadence = 'horaria' | 'diaria';
export type RuleDef = { kind: FindingKind; sources: AdsSource[]; windowDays: number; cadence: Cadence; run: (a: AccountInput) => RuleResult };

/**
 * Comprobación previa (MED-00): fuentes sanas y ventana de días cubierta, que termina ayer. Si algo falla, la regla dice
 * «sin comprobar» con el motivo y no afirma nada (ni hallazgo ni «todo bien»).
 */
export function gateRule(def: Pick<RuleDef, 'sources' | 'windowDays'>, health: Partial<Record<AdsSource, SourceHealth>>, covered: Set<string>, today: string): { ok: true } | { ok: false; reason: string; missingDays?: string[] } {
  for (const s of def.sources) {
    const h = health[s] ?? 'sin_datos';
    if (h !== 'sana') return { ok: false, reason: `${SOURCE_LABEL[s]}: ${h === 'sin_datos' ? 'sin datos' : h === 'caida' ? 'caída' : 'atrasada'}` };
  }
  if (def.windowDays > 0) {
    const missing: string[] = [];
    for (let i = def.windowDays; i >= 1; i--) {
      const d = addDays(today, -i);
      if (!covered.has(d)) missing.push(d);
    }
    if (missing.length) return { ok: false, reason: `faltan días completos (${missing.length}): ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}`, missingDays: missing };
  }
  return { ok: true };
}

// --- Utilidades -------------------------------------------------------------------------------------------------------

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
export function weekdayOf(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

/** ¿Sirve la campaña en esa hora de ese día de la semana según su programación? Sin programación: siempre. */
export function servesAt(slots: ScheduleSlot[] | null | undefined, weekday: number, hour: number): boolean {
  if (!slots || !slots.length) return true;
  const name = DAY_NAMES[weekday];
  // Una hora cuenta si el tramo la cubre entera o en parte (de 9:30 a 10:00 sirve «a las 9»).
  return slots.some((s) => s.day === name && hour * 60 + 59 >= s.startHour * 60 + s.startMinute && hour * 60 < s.endHour * 60 + s.endMinute);
}

/** ¿Sirve en algún momento ese día de la semana? */
export function servesOnDay(slots: ScheduleSlot[] | null | undefined, weekday: number): boolean {
  for (let h = 0; h < 24; h++) if (servesAt(slots, weekday, h)) return true;
  return false;
}

/** Las últimas `n` horas programadas de hoy hasta `through` (incluida). Menos de `n` si no hay tantas. */
export function lastServiceHours(slots: ScheduleSlot[] | null | undefined, weekday: number, through: number, n: number): number[] {
  const out: number[] = [];
  for (let h = through; h >= 0 && out.length < n; h--) if (servesAt(slots, weekday, h)) out.push(h);
  return out.reverse();
}

/** Campaña activa ese día: habilitada (hoy), empezada y sin terminar. */
export function campaignActiveOn(c: CampaignIn, day: string): boolean {
  if (c.status !== 'ENABLED') return false;
  if (c.startDate && c.startDate > day) return false;
  if (c.endDate && c.endDate < day) return false;
  return true;
}

/** Valor de un día: la fila si existe; 0 si el día está cubierto (la API no da fila sin impresiones); null si no se sabe. */
export function dayValue(rows: Map<string, DailyIn>, covered: Set<string>, campaignNativeId: string, day: string, field: 'cost' | 'impressions' | 'clicks' | 'conversions'): number | null {
  const r = rows.get(`${campaignNativeId}|${day}`);
  if (r) return r[field];
  return covered.has(day) ? 0 : null;
}

const dailyIndex = (daily: DailyIn[]) => new Map(daily.map((d) => [`${d.campaignNativeId}|${d.day}`, d]));
export const round2 = (v: number) => Math.round(v * 100) / 100;
export function money(v: number, currency: string | null): string {
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: currency || 'EUR', maximumFractionDigits: v >= 100 ? 0 : 2 });
  } catch {
    return `${v.toFixed(2)} ${currency ?? ''}`.trim();
  }
}
export const cname = (c: CampaignIn | undefined, id: string | null) => (c?.name ? `«${c.name}»` : id ? `la campaña ${id}` : 'la cuenta');

function sumCost(daily: DailyIn[], from: string, to: string, filter?: (d: DailyIn) => boolean): number {
  let s = 0;
  for (const d of daily) if (d.day >= from && d.day <= to && (!filter || filter(d))) s += d.cost;
  return round2(s);
}

/** Gasto de cada campaña en los `days` días que terminan ayer. */
function costByCampaign(daily: DailyIn[], today: string, days: number): Map<string, number> {
  const from = addDays(today, -days);
  const to = addDays(today, -1);
  const m = new Map<string, number>();
  for (const d of daily) if (d.day >= from && d.day <= to) m.set(d.campaignNativeId, (m.get(d.campaignNativeId) ?? 0) + d.cost);
  return m;
}

/** Suma horaria de una campaña (o de todas si `campaign` es null) en un día y unas horas. */
export function hourSum(hourly: HourlyIn[], day: string, hours: number[], campaign: string | null, field: 'impressions' | 'cost' | 'conversions' | 'clicks'): number {
  const set = new Set(hours);
  let s = 0;
  for (const h of hourly) if (h.day === day && set.has(h.hour) && (campaign === null || h.campaignNativeId === campaign)) s += h[field];
  return s;
}

/** Mismo día de la semana de las 4 semanas anteriores con latido guardado (mejora D4: sin los festivos). */
function refWeeks(a: AccountInput, day: string = a.today): string[] {
  return [7, 14, 21, 28].map((n) => addDays(day, -n)).filter((d) => a.hourlyDays.has(d) && !holidayOn(a, d));
}

// --- Mejora D3, D4, D6 y D10: ayudantes de las reglas horarias y diarias ------------------------------------------------

/** D4: festivo del calendario que cae ese día (o null). */
export function holidayOn(a: Pick<AccountInput, 'holidays'>, day: string): HolidayIn | null {
  return (a.holidays ?? []).find((h) => day >= h.day && day <= (h.endDay ?? h.day)) ?? null;
}

/**
 * D4: si hoy o ayer es festivo, una «parada» no es un hecho seguro: va al parte (no interrumpe), con confianza media y el
 * festivo en la evidencia. Sin festivo, el borrador tal cual.
 */
export function softenForHoliday(a: Pick<AccountInput, 'holidays' | 'today'>, f: FindingDraft): FindingDraft {
  const today = holidayOn(a, a.today);
  const h = today ?? holidayOn(a, addDays(a.today, -1));
  if (!h) return f;
  return {
    ...f,
    channel: 'parte',
    severity: 'media',
    confidence: 'media',
    lines: [...f.lines, `${today ? 'Hoy es' : 'Ayer fue'} festivo según el calendario («${h.title}»): puede explicarlo. Va en el parte, no como aviso urgente.`],
    data: { ...f.data, holiday: h.title }
  };
}

/** Las últimas `n` horas de hoy hasta `through` (incluida) en que se sirve según `serves`. */
function serviceHoursBack(serves: (h: number) => boolean, through: number, n: number): number[] {
  const out: number[] = [];
  for (let h = through; h >= 0 && out.length < n; h--) if (serves(h)) out.push(h);
  return out.reverse();
}

export type StoppedWindow = { hours: number[]; expected: number; today: number; /** Tanda 3 (D4-3): alguna semana de referencia también tuvo 0 en el tramo. */ refZero?: boolean };
/**
 * D4: tramo de hoy para decidir «parada». Empieza con las 3 últimas horas de servicio y se alarga hacia atrás (como mucho
 * `paradaMaxHoras`) hasta que las impresiones esperadas (media del mismo tramo en las semanas de referencia) lleguen a
 * `paradaMinImpresiones`. Si hoy hubo alguna impresión en el tramo, se para ahí: no está parada. null = aún no hay 3 horas.
 *
 * Tanda 3 (D4-3): Poisson es optimista si las impresiones van a rachas. Guarda sin distribución: si alguna semana de
 * referencia también tuvo 0 impresiones en el tramo, se sigue alargando como si lo esperado no llegara; si al final del
 * tramo máximo alguna sigue a cero, `refZero` y quien llama no afirma «parada».
 */
export function stoppedWindow(a: AccountInput, serves: (h: number) => boolean, campaign: string | null, refs: string[]): StoppedWindow | null {
  if (a.hourlyThrough === null || !refs.length) return null;
  let last: StoppedWindow | null = null;
  for (let n = 3; n <= Math.max(3, a.t.paradaMaxHoras); n++) {
    const hours = serviceHoursBack(serves, a.hourlyThrough, n);
    if (hours.length < n) break;
    const perRef = refs.map((d) => hourSum(a.hourly, d, hours, campaign, 'impressions'));
    const expected = perRef.reduce((s, v) => s + v, 0) / refs.length;
    const today = hourSum(a.hourly, a.today, hours, campaign, 'impressions');
    const refZero = perRef.some((v) => v === 0);
    last = refZero ? { hours, expected, today, refZero } : { hours, expected, today };
    if (today > 0 || (expected >= a.t.paradaMinImpresiones && !refZero)) break;
  }
  return last;
}

/**
 * Tanda 3 (D4-2): gasto del mes del presupuesto de la campaña (todas las que lo comparten), de los días cubiertos hasta
 * ayer y, si hay latido, lo de hoy, frente al límite mensual de Google (30,4 × el diario). Si llega a `paradaLimiteMesPct`
 * de ese límite, Google puede dejar de servir hasta fin de mes: un cero no es una «parada». Con días sin cubrir, la suma es
 * un mínimo: si ya pasa, pasa; si no, no se puede decir que lo alcanzó (null). null también sin presupuesto diario.
 */
export function monthLimitReached(a: AccountInput, c: CampaignIn, through: string): { spent: number; limit: number } | null {
  const b = dailyBudgetOf(a, c);
  if (!b) return null;
  const ids = new Set(a.campaigns.filter((x) => x.budgetNativeId === b.nativeId).map((x) => x.nativeId));
  const first = `${through.slice(0, 8)}01`;
  let spent = sumCost(a.daily, first, through < a.today ? through : addDays(a.today, -1), (d) => ids.has(d.campaignNativeId));
  if (through >= a.today && a.hourlyThrough !== null) {
    const hours = Array.from({ length: a.hourlyThrough + 1 }, (_, h) => h);
    for (const id of ids) spent += hourSum(a.hourly, a.today, hours, id, 'cost');
  }
  const limit = MONTH_BUDGET_DAYS * b.amount!;
  return spent >= a.t.paradaLimiteMesPct * limit ? { spent: round2(spent), limit: round2(limit) } : null;
}

/** Campos de un cambio que tocan presupuesto, puja o estado (un cambio de nombre o de anuncio no cuenta). */
const OWN_CHANGE_FIELDS = /amount|budget|bid|cpc|cpa|roas|target|status|bidding|strategy/i;
const OWN_CHANGE_TYPES = new Set(['CAMPAIGN', 'CAMPAIGN_BUDGET', 'BIDDING_STRATEGY', 'AD_GROUP', 'AD_GROUP_CRITERION']);

/**
 * Tanda 3 (D4-4): el último cambio PROPIO (de la agencia o de su herramienta) de presupuesto, puja o estado de esa campaña
 * (o de su presupuesto) del día `day` o de los 2 anteriores. Explica una caída: la «parada» va al parte y lo cita.
 */
export function recentOwnChange(a: AccountInput, c: CampaignIn, day: string, changeDayOf: (d: Date) => string): ChangeIn | null {
  const from = addDays(day, -2);
  const budget = c.budgetNativeId;
  const hits = a.changes.filter((ch) => {
    if (ch.actorClass !== 'agencia' && ch.actorClass !== 'herramienta') return false;
    const d = changeDayOf(ch.changeAt);
    if (d < from || d > day) return false;
    const rt = (ch.resourceType ?? '').toUpperCase();
    if (!OWN_CHANGE_TYPES.has(rt)) return false;
    const mine = ch.campaignNativeId === c.nativeId || (rt === 'CAMPAIGN_BUDGET' && Boolean(budget) && Boolean(ch.changedResource?.endsWith(`/campaignBudgets/${budget}`)));
    if (!mine) return false;
    // Revisor (tanda 3): sin lista de campos solo cuenta en la campaña o su presupuesto (un alta de palabra clave o de grupo
    // sin campos no explica una parada).
    if (!ch.changedFields.length) return rt === 'CAMPAIGN' || rt === 'CAMPAIGN_BUDGET';
    return ch.changedFields.some((f) => OWN_CHANGE_FIELDS.test(f));
  });
  return hits.sort((x, y) => y.changeAt.getTime() - x.changeAt.getTime())[0] ?? null;
}

/**
 * E1 (revisión de la tanda 3): ¿cambió el ESTADO de la campaña (pausar, activar, quitar), de quien sea, entre `fromDay` y
 * ahora? `campaignActiveOn` mira el estado de hoy: una campaña pausada hace 4-6 días y reactivada hoy tiene «0 impresiones
 * ayer» porque estaba pausada, no porque esté parada. Un cambio de la campaña sin lista de campos también cuenta (no se
 * puede descartar que fuera el estado).
 */
export function recentStatusChange(a: Pick<AccountInput, 'changes'>, c: CampaignIn, fromDay: string, changeDayOf: (d: Date) => string): ChangeIn | null {
  const hits = a.changes.filter((ch) => {
    if (ch.campaignNativeId !== c.nativeId || (ch.resourceType ?? '').toUpperCase() !== 'CAMPAIGN') return false;
    if (changeDayOf(ch.changeAt) < fromDay) return false;
    if (!ch.changedFields.length) return (ch.operation ?? '').toUpperCase() !== 'CREATE';
    return ch.changedFields.some((f) => /(^|\.)status$/i.test(f));
  });
  return hits.sort((x, y) => y.changeAt.getTime() - x.changeAt.getTime())[0] ?? null;
}
/** Días hacia atrás desde ayer en los que un cambio de estado de la campaña impide afirmar el cero del día (E1). */
export const STATUS_CHANGE_DAYS = 6;

/** D4-4: la «parada» con un cambio propio reciente va al parte, con confianza media, y cita el cambio. */
function softenForOwnChange(f: FindingDraft, ch: ChangeIn | null, changeDayOf: (d: Date) => string): FindingDraft {
  if (!ch) return f;
  // Tanda 2: en castellano y con la fecha corta («El 23 nov … : cambio en campaña (estrategia de puja)»), nunca
  // «CAMPAIGN (bidding_strategy_type)».
  const what = changeRowText(ch.resourceType ?? 'CAMPAIGN', ch.operation, ch.changedFields);
  return {
    ...f,
    channel: 'parte',
    severity: 'media',
    confidence: 'media',
    lines: [...f.lines, `El ${dayEs(changeDayOf(ch.changeAt))} ${ch.userEmail ?? 'la agencia'} hizo un cambio que puede explicarlo: ${what.charAt(0).toLowerCase()}${what.slice(1)}. Va en el parte, no como aviso urgente.`],
    data: { ...f.data, ownChange: { day: changeDayOf(ch.changeAt), by: ch.userEmail, resourceType: ch.resourceType, fields: ch.changedFields.slice(0, 5) } }
  };
}

/** Presupuesto diario de una campaña (null si no tiene o es de periodo total). */
function dailyBudgetOf(a: Pick<AccountInput, 'budgets'>, c: CampaignIn): BudgetIn | null {
  const b = c.budgetNativeId ? a.budgets.find((x) => x.nativeId === c.budgetNativeId) : undefined;
  return b && b.period !== 'CUSTOM_PERIOD' && b.amount ? b : null;
}

/**
 * D4: parte del presupuesto diario de la campaña ya gastada hoy (con todas las campañas del presupuesto si es compartido).
 * null = sin presupuesto diario o sin latido.
 */
export function budgetSpentToday(a: AccountInput, c: CampaignIn): { pct: number; cost: number; amount: number } | null {
  const b = dailyBudgetOf(a, c);
  if (!b || a.hourlyThrough === null) return null;
  const hours = Array.from({ length: a.hourlyThrough + 1 }, (_, h) => h);
  const ids = a.campaigns.filter((x) => x.budgetNativeId === b.nativeId).map((x) => x.nativeId);
  const cost = ids.reduce((s, id) => s + hourSum(a.hourly, a.today, hours, id, 'cost'), 0);
  return { pct: cost / b.amount!, cost: round2(cost), amount: b.amount! };
}

/** Mediana de una lista (vacía → null). */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((x, y) => x - y);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/**
 * D3: días con un cambio de importe de ese presupuesto en el historial (por su recurso, o por una campaña que lo usa si el
 * recurso no viene). Un cambio de nombre no cuenta.
 */
export function budgetChangeDays(a: Pick<AccountInput, 'changes'>, budgetNativeId: string, campaignIds: Set<string>, changeDayOf: (d: Date) => string): string[] {
  return a.changes
    .filter((ch) => (ch.resourceType ?? '').toUpperCase() === 'CAMPAIGN_BUDGET')
    .filter((ch) => (ch.changedResource ? ch.changedResource.endsWith(`/campaignBudgets/${budgetNativeId}`) : false) || (ch.campaignNativeId !== null && campaignIds.has(ch.campaignNativeId)))
    .filter((ch) => !ch.changedFields.length || ch.changedFields.some((f) => /amount/i.test(f)))
    .map((ch) => changeDayOf(ch.changeAt))
    .sort();
}

/** Día UTC de una fecha (lo que usan las reglas cuando no se les da la zona de la cuenta). */
const utcDay = (d: Date) => d.toISOString().slice(0, 10);

export const draft = (d: Omit<FindingDraft, 'fyi' | 'recipient' | 'confidence'> & Partial<Pick<FindingDraft, 'fyi' | 'recipient' | 'confidence'>>): FindingDraft => ({ fyi: false, recipient: 'gestor', confidence: 'alta', ...d });

// --- Binomial negativa (regla 12, 5.1) ---------------------------------------------------------------------------------

/** P(0) de una binomial negativa de media μ y dispersión k: (k / (k + μ))^k. Con k → ∞ tiende a la de Poisson e^−μ. */
export function nbZeroProbability(mu: number, k: number): number {
  if (mu <= 0) return 1;
  if (!Number.isFinite(k) || k <= 0) return Math.exp(-mu);
  return Math.pow(k / (k + mu), k);
}

/**
 * Mejora D1 (revisión del 29 nov): P(N días seguidos a cero) si cada día es una binomial negativa independiente de
 * esperanza e_d y dispersión k: Π (k / (k + e_d))^k. Es coherente con `estimateK`, que mide k con datos DIARIOS; aplicar
 * la fórmula de una ventana a la suma de la racha supone que toda la racha comparte una sola «mala suerte» (lo más
 * pesimista posible) y retrasaba la alarma semanas. Se suma en logaritmos para no perder precisión con rachas largas.
 * Con k infinito o no válido, la de Poisson: e^(−Σe).
 */
export function nbZeroRunProbability(days: { e: number }[], k: number): number {
  const poisson = !Number.isFinite(k) || k <= 0;
  let log = 0;
  for (const d of days) {
    if (!(d.e > 0)) continue;
    log += poisson ? -d.e : -k * Math.log1p(d.e / k);
  }
  return Math.exp(log);
}

export const K_MAX = 50;

/**
 * Mejora D1: suma mínima de e² de la base para fiarse de la k estimada. Con datos de Poisson, el error típico del
 * estimador de 1/k es ≈ √(2 / Σe²): con Σe² ≥ 50 queda en ±0,2. Con 0,5 conversiones al día y 56 días (Σe² = 14) el
 * estimador oscila entre k ≈ 2,5 y el tope, y la latencia de la alarma sería casi aleatoria.
 */
export const K_MIN_SUM_E2 = 50;

export type KInfo = { k: number; source: 'datos' | 'defecto' | 'pocos_datos' };

/**
 * k con su procedencia. Con datos suficientes, la estimada. Con pocos, la de partida, salvo que los datos muestren MÁS
 * dispersión que ella (k menor): entonces esa, que es la prudente. Así el ruido del estimador nunca hace la alarma más
 * agresiva que el valor por defecto.
 */
export function estimateKInfo(days: { x: number; e: number }[], fallback: number): KInfo {
  const useful = days.filter((d) => d.e > 0);
  const sumE2 = useful.reduce((s, d) => s + d.e ** 2, 0);
  const est = estimateK(days, fallback);
  if (useful.length >= 28 && sumE2 >= K_MIN_SUM_E2) return { k: est, source: 'datos' };
  if (useful.length >= 28 && est < fallback) return { k: est, source: 'pocos_datos' };
  return { k: fallback, source: 'defecto' };
}

/** Texto de la evidencia: qué k se usó y de dónde sale. */
export function kText(ki: KInfo): string {
  const k = ki.k.toFixed(1);
  if (ki.source === 'datos') return `k = ${k}, estimada con sus 8 semanas`;
  if (ki.source === 'pocos_datos') return `k = ${k}: pocos datos para estimarla, se usa la dispersión que muestran porque es más prudente que la de partida`;
  return `k = ${k} por defecto: pocos datos para estimarla`;
}

/** Probabilidad para la evidencia: «< 0,01 %» o con dos decimales. */
export function pctText(p: number): string {
  return p < 0.0001 ? '< 0,01 %' : `${(p * 100).toFixed(2)} %`;
}

/**
 * Dispersión k por momentos con la esperanza de cada día (clics × tasa): 1/k = Σ((x − e)² − x) / Σ e². Si no hay más
 * variación que la de Poisson, k = K_MAX. Con menos de 28 días con esperanza, k por defecto (5.1: «k = 2 si no hay datos»).
 */
export function estimateK(days: { x: number; e: number }[], fallback: number): number {
  const useful = days.filter((d) => d.e > 0);
  if (useful.length < 28) return fallback;
  let num = 0;
  let den = 0;
  for (const d of useful) {
    num += (d.x - d.e) ** 2 - d.x;
    den += d.e ** 2;
  }
  if (den <= 0) return fallback;
  const inv = num / den;
  if (inv <= 1 / K_MAX) return K_MAX;
  return Math.max(0.5, Math.min(K_MAX, 1 / inv));
}

// --- Regla 15: nuestra fuente sin datos (MED-00) ------------------------------------------------------------------------

/** Lo que necesita la regla 15 (B4: se evalúa también sola, desde el planificador, sin la foto entera de la cuenta). */
export type SourceHealthInput = Pick<AccountInput, 'accountId' | 'name' | 'today' | 'now' | 'firstSeenAt' | 'health' | 'sourceDetail'>;

export function ruleSourceHealth(a: SourceHealthInput): RuleResult {
  // «Sin datos» en una cuenta vista hace menos de 24 h es que está arrancando (sus primeros trabajos aún no terminaron).
  const starting = Boolean(a.firstSeenAt && a.now.getTime() - a.firstSeenAt.getTime() < 24 * 3_600_000);
  const bad = CORE_SOURCES.filter((s) => {
    const h = a.health[s] ?? 'sin_datos';
    return h !== 'sana' && !(h === 'sin_datos' && starting);
  });
  const critical = CORE_SOURCES.filter((s) => a.sourceDetail?.[s]?.critical);
  if (!bad.length && !critical.length) return { outcome: 'ok', reason: null, findings: [], dataThrough: a.today };
  const lines = [...new Set([...bad, ...critical])].map((s) => {
    const d = a.sourceDetail?.[s];
    const h = a.health[s] ?? 'sin_datos';
    return `${SOURCE_LABEL[s]}: ${h === 'sin_datos' ? 'sin datos' : h === 'caida' ? 'caída' : h === 'atrasada' ? 'atrasada' : 'al día'}${d?.lastOkAt ? ` (último dato bueno ${d.lastOkAt.slice(0, 16).replace('T', ' ')} UTC)` : ''}${d?.critical ? ' — más de 7 días: pasados 30 se pierde el historial' : ''}${d?.lastError ? ` · ${d.lastError.slice(0, 160)}` : ''}`;
  });
  return {
    outcome: 'hallazgo',
    reason: null,
    dataThrough: a.today,
    findings: [
      draft({
        kind: 'fuente_sin_datos',
        scope: 'cuenta',
        campaignNativeId: null,
        causeKey: `fuente:${a.accountId}`,
        channel: 'interrupcion',
        recipient: 'tecnico',
        severity: 'alta',
        title: `Sin datos al día de ${a.name}: no se puede vigilar`,
        lines: [...lines, 'Mientras tanto, las reglas de esta cuenta dicen «sin comprobar» en vez de «todo bien».'],
        data: { sources: bad },
        exposure: null
      })
    ]
  };
}

// --- Regla 1: la cuenta no puede servir --------------------------------------------------------------------------------

const BAD_ACCOUNT = new Set(['SUSPENDED', 'CANCELED', 'CLOSED']);

export function ruleAccountCannotServe(a: AccountInput): RuleResult {
  if (a.status && BAD_ACCOUNT.has(a.status)) {
    return {
      outcome: 'hallazgo',
      reason: null,
      dataThrough: a.today,
      findings: [
        draft({ kind: 'cuenta_no_sirve', scope: 'cuenta', campaignNativeId: null, causeKey: `cuenta:${a.accountId}:estado`, channel: 'interrupcion', severity: 'alta', title: `${a.name}: la cuenta está ${a.status === 'SUSPENDED' ? 'suspendida' : a.status === 'CANCELED' ? 'cancelada' : 'cerrada'} y no puede publicar anuncios`, lines: [`Estado de la cuenta en Google Ads: ${a.status}.`, 'Revisa en Google Ads el motivo (pago, verificación o política).'], data: { status: a.status }, exposure: null })
      ]
    };
  }
  const active = a.campaigns.filter((c) => campaignActiveOn(c, a.today));
  if (!active.length) return { outcome: 'ok', reason: 'sin campañas activas', findings: [], dataThrough: a.today };
  if (active.every((c) => c.servingStatus === 'SUSPENDED')) {
    return {
      outcome: 'hallazgo',
      reason: null,
      dataThrough: a.today,
      findings: [draft({ kind: 'cuenta_no_sirve', scope: 'cuenta', campaignNativeId: null, causeKey: `cuenta:${a.accountId}:suspendidas`, channel: 'interrupcion', severity: 'alta', title: `${a.name}: todas las campañas activas están suspendidas`, lines: [`${active.length} campaña(s) activas con estado de publicación «suspendida».`], data: { campaigns: active.map((c) => c.nativeId) }, exposure: null })]
    };
  }
  // (b) Cero impresiones en las últimas horas de servicio de toda la cuenta, cuando en ese tramo se esperaban ≥ N
  // (mejora D4: impresiones esperadas, tramo que se alarga hasta 8 horas, sin festivos en la referencia).
  if (a.hourlyThrough === null) return { outcome: 'ok', reason: 'sin latido de hoy todavía: solo se comprobó el estado', findings: [], dataThrough: a.today };
  const wd = weekdayOf(a.today);
  const refs = refWeeks(a);
  const win = refs.length >= 2 ? stoppedWindow(a, (h) => active.some((c) => servesAt(c.adSchedule, wd, h)), null, refs) : null;
  if (!win) return { outcome: 'ok', reason: refs.length < 2 ? 'sin 2 semanas de horas de referencia: solo se comprobó el estado' : 'aún no hay 3 horas de servicio hoy', findings: [], dataThrough: a.today };
  if (win.today === 0 && win.expected >= a.t.paradaMinImpresiones) {
    const key = `cuenta:${a.accountId}:sin_impresiones`;
    // Tanda 3 (D4-3): si alguna semana de referencia también tuvo 0 en el tramo, no se afirma (ni se resuelve a ciegas).
    if (win.refZero) return { outcome: 'ok', reason: 'sin impresiones, pero alguna semana de referencia también tuvo 0 en ese tramo: no se afirma', findings: [], dataThrough: a.today, uncheckedCauses: [key] };
    // D4: si todas las campañas activas ya gastaron su presupuesto de hoy, el cero es presupuesto agotado (regla 8).
    // Tanda 3 (D4-2): o su límite mensual (30,4 × el diario).
    const spent = active.map((c) => budgetSpentToday(a, c));
    if (spent.every((s) => s !== null && s.pct >= a.t.paradaAgotadoPct)) return { outcome: 'ok', reason: 'sin impresiones, pero todas las campañas ya gastaron su presupuesto de hoy: es presupuesto agotado', findings: [], dataThrough: a.today };
    if (active.every((c, i) => (spent[i] !== null && spent[i]!.pct >= a.t.paradaAgotadoPct) || monthLimitReached(a, c, a.today) !== null)) return { outcome: 'ok', reason: 'sin impresiones, pero todas las campañas ya gastaron su presupuesto de hoy o alcanzaron su límite mensual', findings: [], dataThrough: a.today };
    const hours = win.hours;
    return {
      outcome: 'hallazgo',
      reason: null,
      dataThrough: a.today,
      findings: [
        softenForHoliday(
          a,
          draft({
            kind: 'cuenta_no_sirve',
            scope: 'cuenta',
            campaignNativeId: null,
            causeKey: key,
            channel: 'interrupcion',
            severity: 'alta',
            title: `${a.name}: ninguna campaña tiene impresiones desde las ${String(hours[0]).padStart(2, '0')}:00`,
            lines: [`0 impresiones de ${hours[0]}:00 a ${hours[hours.length - 1] + 1}:00 en las ${active.length} campañas activas.`, `En ese tramo se esperaban unas ${Math.round(win.expected)} impresiones (media del mismo día de la semana de ${refs.length} semanas anteriores).`, 'Mira en Google Ads el estado de pago y los avisos de la cuenta.'],
            data: { hours, expected: round2(win.expected), refs },
            exposure: null,
            confidence: refs.length >= 3 ? 'alta' : 'media'
          })
        )
      ]
    };
  }
  return { outcome: 'ok', reason: null, findings: [], dataThrough: a.today };
}

// --- Regla 4: campaña parada o gasto desbocado -------------------------------------------------------------------------

/** Mejora D3: el límite de Google es mensual: 30,4 × el presupuesto diario. */
export const MONTH_BUDGET_DAYS = 30.4;

export function ruleCampaignStoppedOrRunaway(a: AccountInput, changeDayOf: (d: Date) => string = utcDay): RuleResult {
  const idx = dailyIndex(a.daily);
  const yesterday = addDays(a.today, -1);
  const wd = weekdayOf(a.today);
  const refs = refWeeks(a);
  const findings: FindingDraft[] = [];
  const notes: string[] = [];
  const unchecked: string[] = [];
  const byId = new Map(a.campaigns.map((c) => [c.nativeId, c]));

  for (const c of a.campaigns.filter((x) => campaignActiveOn(x, a.today))) {
    const budget = dailyBudgetOf(a, c);
    const dailyBudget = budget ? budget.amount : null;
    // Parada A (latido): 0 impresiones en las últimas horas de servicio, cuando en ese tramo se esperaban ≥ N (D4: lo
    // esperado es la media de las semanas de referencia sin festivos, y el tramo se alarga hasta 8 horas de servicio).
    let stopped: FindingDraft | null = null;
    if (a.hourlyThrough !== null) {
      // Revisor (tanda 3): sin las semanas anteriores al inicio de la campaña, que darían un cero de referencia falso.
      const campRefs = refs.filter((d) => !c.startDate || c.startDate <= d);
      const win = campRefs.length >= 2 ? stoppedWindow(a, (h) => servesAt(c.adSchedule, wd, h), c.nativeId, campRefs) : null;
      if (win && win.today === 0 && win.expected >= a.t.paradaMinImpresiones) {
        const spent = budgetSpentToday(a, c);
        const capped = monthLimitReached(a, c, a.today);
        // D4: con el presupuesto de hoy ya gastado, el cero es «presupuesto agotado» (regla 8), no una parada.
        if (spent && spent.pct >= a.t.paradaAgotadoPct) notes.push(`${c.name ?? c.nativeId}: sin impresiones, pero hoy ya gastó el ${Math.round(spent.pct * 100)} % de su presupuesto (presupuesto agotado)`);
        // Tanda 3 (D4-3): una semana de referencia también a cero en el tramo: no se afirma ni se resuelve a ciegas.
        else if (win.refZero) {
          notes.push(`${c.name ?? c.nativeId}: sin impresiones, pero alguna semana de referencia también tuvo 0 en ese tramo`);
          unchecked.push(`parada:${a.accountId}:${c.nativeId}`);
        }
        // Tanda 3 (D4-2): alcanzó el límite mensual (30,4 × el diario): Google puede no servir hasta fin de mes.
        else if (capped) {
          notes.push(`${c.name ?? c.nativeId}: sin impresiones, pero alcanzó el límite mensual de su presupuesto (${money(capped.spent, a.currency)} de ${money(capped.limit, a.currency)})`);
          unchecked.push(`parada:${a.accountId}:${c.nativeId}`);
        }
        // E1: pausada o reactivada hoy (por quien sea): el cero del tramo puede ser de cuando estaba pausada.
        else if (recentStatusChange(a, c, a.today, changeDayOf)) {
          notes.push(`${c.name ?? c.nativeId}: sin impresiones, pero hoy se pausó o se reactivó: no se afirma`);
          unchecked.push(`parada:${a.accountId}:${c.nativeId}`);
        }
        else {
          const hours = win.hours;
          stopped = draft({
            kind: 'campana_parada_desbocada',
            scope: 'campana',
            campaignNativeId: c.nativeId,
            causeKey: `parada:${a.accountId}:${c.nativeId}`,
            channel: 'interrupcion',
            severity: 'alta',
            title: `${cname(c, c.nativeId)} está parada: 0 impresiones desde las ${String(hours[0]).padStart(2, '0')}:00`,
            lines: [`0 impresiones de ${hours[0]}:00 a ${hours[hours.length - 1] + 1}:00, dentro de su horario programado.`, `En ese tramo se esperaban unas ${Math.round(win.expected)} impresiones (media del mismo día de la semana de ${campRefs.length} semanas anteriores).`],
            data: { branch: 'horas', hours, expected: round2(win.expected) },
            exposure: null,
            confidence: campRefs.length >= 3 ? 'alta' : 'media'
          });
          stopped = softenForOwnChange(stopped, recentOwnChange(a, c, a.today, changeDayOf), changeDayOf);
        }
      } else if (campRefs.length < 2 && serviceHoursBack((h) => servesAt(c.adSchedule, wd, h), a.hourlyThrough, 3).length === 3) notes.push('sin 2 semanas de horas de referencia');
    }
    // Parada B (diario): ayer −70 % de impresiones frente a la MEDIANA del mismo día de la semana de las 4 semanas
    // anteriores (D4: no frente a un solo día; sin festivos y sin días anteriores al inicio de la campaña), con suelo.
    if (!stopped && campaignActiveOn(c, yesterday) && servesOnDay(c.adSchedule, weekdayOf(yesterday))) {
      const y = dayValue(idx, a.covered, c.nativeId, yesterday, 'impressions');
      const refDays = [7, 14, 21, 28].map((n) => addDays(yesterday, -n)).filter((d) => (!c.startDate || c.startDate <= d) && !holidayOn(a, d));
      const refVals = refDays.map((d) => ({ d, v: dayValue(idx, a.covered, c.nativeId, d, 'impressions') })).filter((x): x is { d: string; v: number } => x.v !== null);
      const w = refVals.length >= 2 ? median(refVals.map((x) => x.v)) : null;
      const capped = monthLimitReached(a, c, yesterday);
      const dropped = y !== null && w !== null && w >= a.t.caidaSueloImpresiones && y <= w * (1 - a.t.caidaPct);
      // Tanda 3 (D4-3): un cero ayer con alguna semana de referencia también a cero ese día: no se afirma.
      if (dropped && y === 0 && refVals.some((x) => x.v === 0)) {
        notes.push(`${c.name ?? c.nativeId}: 0 impresiones ayer, pero alguna semana de referencia también tuvo 0 ese día`);
        unchecked.push(`parada:${a.accountId}:${c.nativeId}`);
      } else if (dropped && capped) {
        notes.push(`${c.name ?? c.nativeId}: cayó ayer, pero alcanzó el límite mensual de su presupuesto (${money(capped.spent, a.currency)} de ${money(capped.limit, a.currency)})`);
        unchecked.push(`parada:${a.accountId}:${c.nativeId}`);
      } else if (dropped && recentStatusChange(a, c, addDays(yesterday, -STATUS_CHANGE_DAYS), changeDayOf)) {
        // E1: estuvo pausada o se reactivó entre ayer −6 días y ahora (de quien sea): «activa» es el estado de HOY, así
        // que el cero de ayer puede ser de cuando estaba pausada. No se afirma (ni se resuelve a ciegas).
        notes.push(`${c.name ?? c.nativeId}: cayó ayer, pero estuvo pausada o se reactivó en los últimos días: no se afirma`);
        unchecked.push(`parada:${a.accountId}:${c.nativeId}`);
      } else if (dropped && y !== null && w !== null) {
        stopped = draft({
          kind: 'campana_parada_desbocada',
          scope: 'campana',
          campaignNativeId: c.nativeId,
          causeKey: `parada:${a.accountId}:${c.nativeId}`,
          channel: 'interrupcion',
          severity: 'alta',
          title: y === 0 ? `${cname(c, c.nativeId)} no tuvo ni una impresión ayer` : `${cname(c, c.nativeId)} cayó un ${Math.round((1 - y / w) * 100)} % de impresiones ayer`,
          lines: [
            `Ayer (${yesterday}): ${y} impresiones${y === 0 && !idx.has(`${c.nativeId}|${yesterday}`) ? ' (día completo y sin fila: es un cero de verdad)' : ''}.`,
            `Lo normal ese día de la semana (mediana de ${refVals.length} semanas anteriores): ${Math.round(w)} (${refVals.map((x) => `${x.d}: ${x.v}`).join(', ')}).`,
            'Sigue activa y dentro de su horario: mira estado, presupuesto, pujas y rechazos.'
          ],
          data: { branch: 'dia', yesterday: y, median: w, refs: refVals.map((x) => x.d) },
          exposure: null,
          confidence: refVals.length >= 3 ? 'alta' : 'media'
        });
        // Tanda 3 (D4-4): un cambio propio de presupuesto, puja o estado ayer o los 2 días anteriores lo puede explicar.
        stopped = softenForOwnChange(stopped, recentOwnChange(a, c, yesterday, changeDayOf), changeDayOf);
      }
    }
    if (stopped) findings.push(softenForHoliday(a, stopped));

    // Desbocada A (latido, 24 dic): lo de hoy hasta esta hora ya supera 2,1 × el presupuesto diario y 1,5 × lo típico a esta
    // hora. Google puede gastar hasta 2 × el presupuesto cualquier día: por debajo no hay nada anómalo que avisar. Las
    // conversiones de hoy no cuentan (aún están llegando), solo se mencionan. Como en la del día, interrumpe el exceso sobre
    // el umbral. Con un cambio de presupuesto hoy, o sin historial de cambios al día, no se sabe con qué comparar.
    if (!stopped && dailyBudget && a.hourlyThrough !== null && refs.length >= 2) {
      const hours = Array.from({ length: a.hourlyThrough + 1 }, (_, h) => h);
      const cost = hourSum(a.hourly, a.today, hours, c.nativeId, 'cost');
      const conv = hourSum(a.hourly, a.today, hours, c.nativeId, 'conversions');
      const typical = refs.reduce((s, d) => s + hourSum(a.hourly, d, hours, c.nativeId, 'cost'), 0) / refs.length;
      const typicalConv = refs.reduce((s, d) => s + hourSum(a.hourly, d, hours, c.nativeId, 'conversions'), 0) / refs.length;
      const limit = dailyBudget * Math.max(a.t.desbocadaDiaFactor, a.t.desbocadaFactorPresupuesto);
      const over = cost >= a.t.sueloMoneda && cost > typical * a.t.desbocadaFactorTipico && cost > limit;
      const sharing = new Set(a.campaigns.filter((x) => x.budgetNativeId === c.budgetNativeId).map((x) => x.nativeId));
      const changedToday = over && budgetChangeDays(a, c.budgetNativeId ?? '', sharing, changeDayOf).some((d) => d >= a.today);
      if (over && (changedToday || (a.health.cambios ?? 'sin_datos') !== 'sana')) {
        notes.push(`${c.name ?? c.nativeId}: gasta más de lo que permite su presupuesto, pero ${changedToday ? 'el presupuesto cambió hoy' : 'el historial de cambios no está al día'}: no se afirma`);
        unchecked.push(`desbocada:${a.accountId}:${c.nativeId}`);
      } else if (over) {
        const urgent = cost - limit >= 3 * a.t.sueloMoneda;
        findings.push(
          draft({
            kind: 'campana_parada_desbocada',
            scope: 'campana',
            campaignNativeId: c.nativeId,
            causeKey: `desbocada:${a.accountId}:${c.nativeId}`,
            channel: urgent ? 'interrupcion' : 'parte',
            severity: urgent ? 'alta' : 'media',
            title: `${cname(c, c.nativeId)} gasta de más: ${money(cost, a.currency)} hoy con ${money(dailyBudget, a.currency)} de presupuesto`,
            lines: [
              `Hoy hasta las ${a.hourlyThrough + 1}:00: ${money(cost, a.currency)}, ${(cost / dailyBudget).toFixed(1).replace('.', ',')} veces su presupuesto diario.`,
              'Google puede gastar hasta el doble en un día. Esto ya lo supera.',
              `Lo típico a esta hora el mismo día de la semana: ${money(typical, a.currency)}.`,
              `Conversiones de hoy hasta ahora: ${round2(conv)} (lo típico, ${typicalConv.toFixed(1)}). Aún pueden llegar más.`
            ],
            data: { branch: 'horas', cost: round2(cost), typical: round2(typical), budget: dailyBudget, limit: round2(limit) },
            exposure: round2(cost - typical)
          })
        );
      }
    }
  }

  // Desbocada B (diario, por presupuesto: los compartidos cuentan una vez). Mejora D3: Google puede gastar hasta el doble
  // del presupuesto diario cualquier día, varios días seguidos; lo que limita es el mes (30,4 × el diario). Se avisa solo
  // de dos hechos que sí son anomalías: (a) un día de los 3 últimos por encima de 2 × su presupuesto, y (b) el gasto del mes
  // hasta ayer por encima de lo que el presupuesto permite a estas alturas (× 1,15). Con un cambio del importe dentro de la
  // ventana no se evalúa (el presupuesto de esos días no es el de hoy): «sin comprobar», con el motivo.
  const first = `${a.today.slice(0, 8)}01`;
  const dayOfMonth = Number(a.today.slice(8, 10));
  const elapsed = daysBetween(first, a.today);
  const dim = daysInMonth(a.today);
  for (const b of a.budgets) {
    if (!b.amount || b.period === 'CUSTOM_PERIOD') continue;
    const camps = a.campaigns.filter((c) => c.budgetNativeId === b.nativeId && campaignActiveOn(c, yesterday));
    if (!camps.length) continue;
    const ids = new Set(camps.map((c) => c.nativeId));
    const label = camps.length > 1 ? `Presupuesto compartido (${camps.length} campañas)` : cname(byId.get(camps[0].nativeId), camps[0].nativeId);
    const sharedLine = camps.length > 1 ? [`Campañas que lo usan: ${camps.map((c) => c.name ?? c.nativeId).join(', ')}.`] : [];
    const changes = budgetChangeDays(a, b.nativeId, ids, changeDayOf);
    // Sin historial de cambios al día no se sabe si cambió el presupuesto: no se afirma (revisor, 29 nov).
    const changesOk = (a.health.cambios ?? 'sin_datos') === 'sana';
    const keyDay = `desbocadadia:${a.accountId}:${b.nativeId}`;
    const keyMonth = `desbocadames:${a.accountId}:${b.nativeId}`;
    const topOf = (from: string, to: string) => [...camps].sort((x, y) => sumCost(a.daily, from, to, (d) => d.campaignNativeId === y.nativeId) - sumCost(a.daily, from, to, (d) => d.campaignNativeId === x.nativeId))[0];
    const stoppedTop = (id: string) => findings.some((f) => f.campaignNativeId === id && f.causeKey.startsWith('parada:'));

    // (a) Un día por encima de 2 × el presupuesto de ese día.
    let dayFired = false;
    const d3from = addDays(a.today, -3);
    const changedIn3 = changes.filter((d) => d >= d3from);
    if (!changesOk) {
      notes.push(`${label}: el historial de cambios no está al día, no se mira el gasto diario ni el del mes`);
      unchecked.push(keyDay, keyMonth);
      continue;
    }
    if (changedIn3.length) {
      notes.push(`${label}: cambio de presupuesto el ${changedIn3[changedIn3.length - 1]}, no se mira el gasto diario`);
      unchecked.push(keyDay);
    } else {
      let worst: { day: string; cost: number } | null = null;
      for (const d of [yesterday, addDays(a.today, -2), d3from]) {
        if (!a.covered.has(d)) continue;
        const cost = sumCost(a.daily, d, d, (x) => ids.has(x.campaignNativeId));
        if (cost >= a.t.sueloMoneda && cost > a.t.desbocadaDiaFactor * b.amount && (!worst || cost > worst.cost)) worst = { day: d, cost };
      }
      if (worst) {
        const top = topOf(worst.day, worst.day);
        if (!stoppedTop(top.nativeId)) {
          dayFired = true;
          // B6 (revisión de la tanda 2): interrumpe el EXCESO sobre el umbral, no el gasto total. Con 10 €/día, 21,40 € es
          // parte (0,40 € de más); 40 €, interrupción (19 € de más ≥ 3 × el suelo).
          const urgent = worst.cost - a.t.desbocadaDiaFactor * b.amount >= 3 * a.t.sueloMoneda;
          findings.push(
            draft({
              kind: 'campana_parada_desbocada',
              scope: 'campana',
              campaignNativeId: top.nativeId,
              causeKey: keyDay,
              channel: urgent ? 'interrupcion' : 'parte',
              severity: urgent ? 'alta' : 'media',
              title: `${label}: ${money(worst.cost, a.currency)} el ${worst.day} con ${money(b.amount, a.currency)}/día (${(worst.cost / b.amount).toFixed(1)} × su presupuesto)`,
              lines: [
                `Gasto del ${worst.day}: ${money(worst.cost, a.currency)}, ${(worst.cost / b.amount).toFixed(2)} × el presupuesto diario de ${money(b.amount, a.currency)} (sin cambios de presupuesto esos días).`,
                'Google puede gastar hasta el doble del presupuesto diario cualquier día; el límite es mensual (30,4 × el diario). Pasar del doble en un día no debería ocurrir: revisa en Google Ads el gasto de ese día y la facturación.',
                ...sharedLine
              ],
              data: { branch: 'dia', day: worst.day, cost: worst.cost, budget: b.amount, budgetId: b.nativeId },
              exposure: round2(worst.cost - 2 * b.amount)
            })
          );
        }
      }
    }

    // (b) El mes va por encima de lo que permite el presupuesto (desde el día `desbocadaMesDesdeDia`).
    if (dayFired) {
      // El aviso del mes, si estaba vivo, no se resuelve a ciegas mientras manda el del día (revisor, 29 nov).
      unchecked.push(keyMonth);
      continue;
    }
    if (dayOfMonth < a.t.desbocadaMesDesdeDia) continue;
    const changedInMonth = changes.filter((d) => d >= first);
    if (changedInMonth.length) {
      notes.push(`${label}: cambio de presupuesto el ${changedInMonth[changedInMonth.length - 1]}, no se mira el gasto del mes`);
      unchecked.push(keyMonth);
      continue;
    }
    let monthCovered = true;
    for (let d = first; d <= yesterday; d = addDays(d, 1)) if (!a.covered.has(d)) monthCovered = false;
    if (!monthCovered) {
      notes.push(`${label}: faltan días del mes para mirar su gasto`);
      unchecked.push(keyMonth);
      continue;
    }
    const spent = sumCost(a.daily, first, yesterday, (x) => ids.has(x.campaignNativeId));
    // Tanda 3 (D3 b): la parte del mes transcurrida se cuenta en DÍAS DE SERVICIO del presupuesto (algún día en que alguna
    // de sus campañas sirve según su programación semanal). Una campaña de lunes a viernes que gasta su media en los
    // laborables no da un falso «por encima» (7 × 10 ÷ (12 × 5) = 1,167 con el mes empezando en lunes). Sin programación,
    // todos los días sirven y sale lo de antes (días naturales).
    const service = serviceDaysOfMonth(camps, first, yesterday, dim);
    if (!service.month) {
      unchecked.push(keyMonth);
      continue;
    }
    const allowed = round2((MONTH_BUDGET_DAYS * b.amount * service.elapsed) / service.month);
    const natural = service.month === dim && service.elapsed === elapsed;
    if (spent > allowed * a.t.desbocadaMesFactor && spent - allowed >= a.t.sueloMoneda) {
      const top = topOf(first, yesterday);
      if (stoppedTop(top.nativeId)) continue;
      findings.push(
        draft({
          kind: 'campana_parada_desbocada',
          scope: 'campana',
          campaignNativeId: top.nativeId,
          causeKey: keyMonth,
          channel: 'parte',
          severity: 'media',
          title: `${label}: ${money(spent, a.currency)} este mes con ${money(b.amount, a.currency)}/día (+${Math.round((spent / allowed - 1) * 100)} % sobre lo que permite el presupuesto)`,
          lines: [
            natural
              ? `Del ${first} al ${yesterday}: ${money(spent, a.currency)}. Lo que permite el presupuesto en ${elapsed} días: ${money(allowed, a.currency)} (30,4 × ${money(b.amount, a.currency)} × ${elapsed}/${dim}).`
              : `Del ${first} al ${yesterday}: ${money(spent, a.currency)}. Lo que permite el presupuesto en ${service.elapsed} días de servicio: ${money(allowed, a.currency)} (30,4 × ${money(b.amount, a.currency)} × ${service.elapsed}/${service.month} días de servicio del mes, según su programación).`,
            'Google puede gastar hasta el doble del presupuesto diario cualquier día; el límite es mensual (30,4 × el diario). Ir por encima a estas alturas quiere decir que gastará menos al final del mes o que algo no cuadra (un cambio de presupuesto que no está en el historial, una campaña nueva en este presupuesto).',
            ...sharedLine
          ],
          data: { branch: 'mes', spent, allowed, budget: b.amount, budgetId: b.nativeId, elapsed, serviceElapsed: service.elapsed, serviceMonth: service.month },
          exposure: round2(spent - allowed)
        })
      );
    }
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: notes.length ? [...new Set(notes)].join('; ') : null, findings, dataThrough: yesterday, uncheckedCauses: unchecked };
}

/**
 * Tanda 3 (D3 b): días de servicio de un presupuesto en el mes (del día 1 al último) y hasta `through` (incluido): días
 * en que alguna de sus campañas sirve ese día de la semana según su programación. Las fechas de inicio y fin no cuentan
 * (cómo reparte Google el límite de un mes empezado a medias no está comprobado): solo el horario semanal.
 */
export function serviceDaysOfMonth(camps: CampaignIn[], first: string, through: string, dim: number): { elapsed: number; month: number } {
  let elapsed = 0;
  let month = 0;
  for (let i = 0; i < dim; i++) {
    const d = addDays(first, i);
    const wd = weekdayOf(d);
    const serves = camps.some((c) => servesOnDay(c.adSchedule, wd));
    if (!serves) continue;
    month++;
    if (d <= through) elapsed++;
  }
  return { elapsed, month };
}

// --- Regla 3: página de destino caída con gasto ------------------------------------------------------------------------

export type LandingVerdict = 'ok' | 'caida' | 'no_comprobable';

/**
 * Qué es «caída» (R5 M12): DNS, TLS, conexión rechazada o agotada, 5xx, 404 y 410. 403/429 → «no comprobable»
 * (cortafuegos ante un bot); una dirección no pública tampoco se comprueba. Redirecciones y 2xx: bien.
 */
export function classifyLanding(r: { status: number; error?: string | null }): LandingVerdict {
  if (r.status === 0) return r.error && /no permitida/i.test(r.error) ? 'no_comprobable' : 'caida';
  if (r.status === 403 || r.status === 429 || r.status === 401) return 'no_comprobable';
  if (r.status === 404 || r.status === 410 || r.status >= 500) return 'caida';
  return 'ok';
}

export function ruleLandingDown(a: AccountInput): RuleResult {
  const findings: FindingDraft[] = [];
  const spending = a.landing.filter((l) => l.cost7d > 0);
  let unchecked = 0;
  // Un aviso vivo solo se cierra si la página (o su formulario) se comprobó y está bien: una dirección que deja de ser
  // comprobable, o un primer fallo tras no poder comprobarla, lo dejan «sin comprobar». Sin gasto en 7 días sí se cierra.
  const uncheckedCauses: string[] = [];
  const landingKey = (kind: 'landing' | 'formulario', l: LandingIn) => `${kind}:${a.accountId}:${l.urlNormalized}`.slice(0, 300);
  for (const l of spending) {
    if (l.lastCheckAt === null) unchecked++;
    if (l.lastCheckOk !== true) uncheckedCauses.push(landingKey('landing', l));
    if (l.lastCheckOk === false && l.consecutiveFailures >= 2) {
      const perHour = l.cost7d / 7 / 24;
      findings.push(
        draft({
          kind: 'landing_caida',
          scope: l.campaignNativeIds.length === 1 ? 'campana' : 'cuenta',
          campaignNativeId: l.campaignNativeIds.length === 1 ? l.campaignNativeIds[0] : null,
          causeKey: landingKey('landing', l),
          channel: 'interrupcion',
          severity: 'alta',
          title: `Página de destino caída con gasto: ${l.urlNormalized.replace(/^https?:\/\//, '').slice(0, 80)}`,
          lines: [`Falla en ${l.consecutiveFailures} comprobaciones seguidas (al menos 10 minutos entre ellas): ${l.lastCheckStatus ?? 'error'}.`, `Gasto de 7 días hacia esa página: ${money(l.cost7d, a.currency)} (unos ${money(perHour, a.currency)} por hora).`],
          data: { url: l.url, status: l.lastCheckStatus, failures: l.consecutiveFailures },
          exposure: round2(l.cost7d / 7)
        })
      );
    }
  }
  // Paso 5 (MED-18): el formulario de una página con gasto que lo tenía y ya no lo tiene (o envía a una dirección que no
  // existe), visto en tres comprobaciones con al menos una hora entre ellas. Sin envío: solo se lee la página (diseño §15.3).
  // D1 · R9: en una tienda no se busca formulario; las páginas caídas (arriba) sí siguen avisando.
  const formRulesApply = a.accountType !== 'tienda';
  const down = new Set(findings.map((f) => (f.data as { url?: string }).url));
  for (const l of spending) {
    if (formRulesApply && l.formStatus === 'no_comprobable') uncheckedCauses.push(landingKey('formulario', l));
    // Tres comprobaciones seguidas con al menos una hora entre ellas (un formulario que se pinta con JavaScript o una página
    // de desafío anti-bot no deben avisar a la primera; revisor, 29 nov).
    if (!formRulesApply || down.has(l.url) || !l.formSeenAt || (l.formFailures ?? 0) < 3) continue;
    const s = l.formSummary ?? {};
    const gone = l.formStatus === 'sin_formulario';
    const badEndpoint = l.formStatus === 'con_formulario' && s.endpointOk === false;
    if (!gone && !badEndpoint) continue;
    findings.push(
      draft({
        kind: 'landing_caida',
        scope: l.campaignNativeIds.length === 1 ? 'campana' : 'cuenta',
        campaignNativeId: l.campaignNativeIds.length === 1 ? l.campaignNativeIds[0] : null,
        causeKey: landingKey('formulario', l),
        channel: 'interrupcion',
        severity: 'alta',
        title: gone ? `El formulario ha desaparecido de la página de destino: ${l.urlNormalized.replace(/^https?:\/\//, '').slice(0, 70)}` : `El formulario envía a una dirección que no existe: ${l.urlNormalized.replace(/^https?:\/\//, '').slice(0, 70)}`,
        lines: [
          gone ? `La página carga, pero en ${l.formFailures} comprobaciones seguidas no tiene formulario (lo tenía el ${l.formSeenAt.toISOString().slice(0, 10)}).` : `El destino del formulario (${String((s.actionHosts as string[] | undefined)?.join(', ') ?? '¿?')}) no se resuelve en ${l.formFailures} comprobaciones seguidas.`,
          `Gasto de 7 días hacia esa página: ${money(l.cost7d, a.currency)}.`,
          'Comprobación sin enviar nada: se lee la página como un visitante. Prueba tú el formulario antes de tocar la campaña.'
        ],
        data: { url: l.url, branch: gone ? 'sin_formulario' : 'destino', failures: l.formFailures },
        exposure: round2(l.cost7d / 7)
      })
    );
  }
  if (!findings.length && spending.length && unchecked === spending.length) return { outcome: 'no_comprobado', reason: 'las páginas con gasto aún no se han comprobado', findings: [], dataThrough: null };
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: unchecked ? `${unchecked} página(s) sin comprobar todavía` : null, findings, dataThrough: a.today, uncheckedCauses: uncheckedCauses.filter((k) => !findings.some((f) => f.causeKey === k)) };
}

// --- Regla 2: anuncio rechazado con gasto ------------------------------------------------------------------------------

export function ruleDisapprovedWithSpend(a: AccountInput): RuleResult {
  if (!a.policies.length) return { outcome: 'ok', reason: 'sin políticas descargadas', findings: [], dataThrough: a.today };
  const cost14 = costByCampaign(a.daily, a.today, 14);
  const total14 = [...cost14.values()].reduce((s, v) => s + v, 0);
  const topId = [...cost14.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  const byId = new Map(a.campaigns.map((c) => [c.nativeId, c]));
  const groups = new Map<string, string[]>();
  for (const p of a.policies) {
    if (!p.campaignNativeId) continue;
    const c = byId.get(p.campaignNativeId);
    if (!c || !campaignActiveOn(c, a.today)) continue;
    if (p.status && p.status !== 'ENABLED') continue;
    const problems: string[] = [];
    if (p.entityKind === 'asset_group' && p.adsDisapproved > 0) problems.push('grupo de recursos rechazado');
    else if (p.adsTotal > 0 && p.adsApproved === 0 && p.adsDisapproved > 0) problems.push(`ningún anuncio aprobado (${p.adsDisapproved} rechazado${p.adsDisapproved > 1 ? 's' : ''})`);
    if (p.keywordsDisapproved > 0) problems.push(`${p.keywordsDisapproved} palabra${p.keywordsDisapproved > 1 ? 's' : ''} clave rechazada${p.keywordsDisapproved > 1 ? 's' : ''}`);
    if (problems.length) groups.set(p.campaignNativeId, [...(groups.get(p.campaignNativeId) ?? []), `${p.name ?? p.adGroupNativeId}: ${problems.join(' y ')}`]);
  }
  const findings: FindingDraft[] = [];
  for (const [cid, lines] of groups) {
    const spent = round2(cost14.get(cid) ?? 0);
    if (spent <= 0) continue;
    const share = total14 > 0 ? spent / total14 : 0;
    const urgent = cid === topId || share > a.t.rechazoPctInterrupcion;
    const c = byId.get(cid);
    findings.push(
      draft({
        kind: 'rechazo_con_gasto',
        scope: 'campana',
        campaignNativeId: cid,
        causeKey: `rechazo:${a.accountId}:${cid}`,
        channel: urgent ? 'interrupcion' : 'parte',
        severity: urgent ? 'alta' : 'media',
        title: `Rechazos en ${cname(c, cid)}, que gasta ${money(spent, a.currency)} en 14 días`,
        lines: [...lines.slice(0, 6), `Es el ${Math.round(share * 100)} % del gasto de la cuenta${cid === topId ? ' (la campaña que más gasta)' : ''}.`, 'El gasto es de la campaña: Google Ads no da el gasto por grupo en esta descarga.'],
        data: { groups: lines.length, share: round2(share) },
        exposure: round2(spent / 14)
      })
    );
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: null, findings, dataThrough: addDays(a.today, -1) };
}

// --- Regla 12: medición rota (5.1; binomial negativa día a día, R5 G2, mejora D1) ---------------------------------------

/** Resultado de la prueba de «racha a cero» de una serie de conversiones frente a sus 8 semanas previas. */
export type ZeroRunTest =
  | { status: 'pocos'; convBase: number }
  | { status: 'sin_racha' }
  | { status: 'fuera_banda' }
  | { status: 'probada'; run: number; runFrom: string; runTo: string; clicksRun: number; rate: number; mu: number; ki: KInfo; p0: number; lagDays: number; highClicks: boolean };

/**
 * Mejora N2 (tanda 3): días con que llegan tarde las conversiones de una acción. Las importadas de Analytics y las subidas
 * (desde el CRM o un archivo) aparecen con 24-48 h de retraso [supuesto de la revisión, sin medir]: sus dos últimos días
 * están casi siempre a cero y la racha no debe empezar en ellos. Las de etiqueta web (y las desconocidas), 0.
 * No se usa `ads_conversion_lag`: mide el tiempo entre el clic y la conversión, no lo que tarda en aparecer, y esta
 * prueba cuenta por fecha de conversión (ese retraso no le afecta).
 */
export const IMPORT_LAG_DAYS = 2;
export function reportingLagDays(x: Pick<ActionIn, 'type'>): number {
  return /^(GOOGLE_ANALYTICS|UNIVERSAL_ANALYTICS|FIREBASE|UPLOAD|SALESFORCE|STORE_SALES|THIRD_PARTY_APP)/.test(String(x.type ?? '')) ? IMPORT_LAG_DAYS : 0;
}

/**
 * E6 (revisión de la tanda 3): las subidas (`UPLOAD_*`, Salesforce, ventas en tienda) no tienen un retraso fijo: depende de
 * cada cuánto sube alguien el archivo o el CRM. Con una subida semanal, los últimos días siempre están a cero.
 */
export function isBatchUpload(x: Pick<ActionIn, 'type'>): boolean {
  return /^(UPLOAD|SALESFORCE|STORE_SALES)/.test(String(x.type ?? ''));
}
export const UPLOAD_LAG_MIN = 2;
export const UPLOAD_LAG_MAX = 10;

/**
 * E6 · retraso de una subida: el mayor hueco entre días con conversiones de sus 8 semanas de base (sin los últimos
 * `UPLOAD_LAG_MAX` días, que pueden estar aún sin subir), acotado entre 2 y 10. Las demás acciones, `reportingLagDays`.
 * Es una estimación: mientras no se mida el retraso real, una subida nunca pasa de «sospecha» (ver `ruleMeasurementBroken`).
 */
export function actionLagDays(x: Pick<ActionIn, 'type'>, conv: (day: string) => number, covered: Set<string>, today: string): number {
  if (!isBatchUpload(x)) return reportingLagDays(x);
  const to = addDays(today, -1 - UPLOAD_LAG_MAX);
  const from = addDays(to, -55);
  let prev: string | null = null;
  let gap = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (!covered.has(d) || !(conv(d) > 0)) continue;
    if (prev) gap = Math.max(gap, Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${prev}T00:00:00Z`)) / 86_400_000));
    prev = d;
  }
  return Math.min(UPLOAD_LAG_MAX, Math.max(UPLOAD_LAG_MIN, gap));
}

/** Último día cuyas conversiones cuentan: ayer, o anteayer mientras las de ayer aún están llegando. */
export const convDay = (a: Pick<AccountInput, 'today' | 'convThrough'>): string => a.convThrough ?? addDays(a.today, -1);
/** Último día de una racha a cero: sin los días que aún no han llegado (por retraso de la acción o por madurez). */
function zeroRunEnd(a: Pick<AccountInput, 'today' | 'convThrough'>, lagDays: number): string {
  const byLag = addDays(a.today, -1 - Math.max(0, lagDays));
  return byLag < convDay(a) ? byLag : convDay(a);
}
/** ¿Ya hay alguna conversión después de ese día? Un día sin madurar no alarga una racha, pero una conversión suya la rompe. */
function convertedAfter(a: Pick<AccountInput, 'today'>, conv: (day: string) => number, end: string): boolean {
  for (let d = addDays(end, 1); d <= a.today; d = addDays(d, 1)) if (conv(d) > 0) return true;
  return false;
}
/** Lo mismo, contando también ese día. */
const convertedSince = (a: Pick<AccountInput, 'today'>, conv: (day: string) => number, day: string): boolean => convertedAfter(a, conv, addDays(day, -1));

/**
 * Días seguidos a cero hasta el último día maduro (solo días cubiertos: uno sin cubrir corta la racha), su base de 8
 * semanas por fecha de
 * conversión y la probabilidad de ese cero DÍA A DÍA (mejora D1): la esperanza de cada día de la racha son sus clics por
 * la tasa de la base. Mejora N2: con `lagDays` > 0 la racha termina `lagDays` días antes de ayer (esos días aún no han
 * llegado). Si los clics se hunden (menos de la mitad de lo normal) la causa es de entrega (reglas 1 y 4): «fuera de
 * banda». Mejora N5: con más del doble de clics sí se prueba (lo esperado es mayor y un cero, más raro), marcado
 * `highClicks`: el doble de clics sin ninguna conversión es tráfico raro o una medición rota, no algo que callar.
 */
export function zeroRunTest(a: AccountInput, conv: (day: string) => number, clicksOn: (day: string) => number, minConv: number, lagDays = 0): ZeroRunTest {
  const end = zeroRunEnd(a, lagDays);
  let start = end;
  let run = 0;
  const back = convertedAfter(a, conv, end);
  while (!back && run < 90 && a.covered.has(start) && conv(start) === 0) {
    run++;
    start = addDays(start, -1);
  }
  const runFrom = addDays(end, -(run - 1));
  const baseTo = addDays(runFrom, -1);
  const baseFrom = addDays(baseTo, -55);
  const baseDays: string[] = [];
  for (let d = baseFrom; d <= baseTo; d = addDays(d, 1)) if (a.covered.has(d)) baseDays.push(d);
  const convBase = baseDays.reduce((s, d) => s + conv(d), 0);
  const clicksBase = baseDays.reduce((s, d) => s + clicksOn(d), 0);
  if (baseDays.length < 50 || convBase < minConv || clicksBase <= 0) return { status: 'pocos', convBase };
  if (run === 0) return { status: 'sin_racha' };
  const rate = convBase / clicksBase;
  const runDays: string[] = [];
  for (let d = runFrom; d <= end; d = addDays(d, 1)) runDays.push(d);
  const clicksRun = runDays.reduce((s, d) => s + clicksOn(d), 0);
  const meanRun = clicksRun / run;
  const meanBase = clicksBase / baseDays.length;
  if (meanRun < meanBase * 0.5) return { status: 'fuera_banda' };
  const ki = estimateKInfo(baseDays.map((d) => ({ x: conv(d), e: clicksOn(d) * rate })), a.t.medicionKDefecto);
  const p0 = nbZeroRunProbability(runDays.map((d) => ({ e: clicksOn(d) * rate })), ki.k);
  return { status: 'probada', run, runFrom, runTo: end, clicksRun, rate, mu: clicksRun * rate, ki, p0, lagDays: Math.max(0, lagDays), highClicks: meanRun > meanBase * 2 };
}

// La cuenta entera sin conversiones (24 dic 2026, pedido de Enric: «más de 2 días sin conversiones», según su volumen).
/** Días completos seguidos a cero, como mínimo. */
export const SILENCE_MIN_DAYS = 3;
/** Probabilidad de ese cero en la propia cuenta por debajo de la que se avisa. */
export const SILENCE_ALFA = 0.01;
/** Si ni en estos días llegaría a ser raro, el volumen es demasiado bajo para interrumpir: se queda en el panel. */
export const SILENCE_REACH_DAYS = 21;
/** Base de las cuentas con pocas conversiones: 26 semanas, si están descargadas. */
export const SILENCE_BASE_DAYS = 182;

/** ¿Ha convertido la cuenta desde que empezó esa racha? Entonces ha terminado, se pueda probar o no la siguiente. */
export function silenceBroken(data: unknown, lastConversionDay: string | undefined): boolean {
  const d = (data ?? {}) as { silence?: unknown; from?: unknown };
  return d.silence === true && typeof d.from === 'string' && Boolean(lastConversionDay) && lastConversionDay! >= d.from;
}

export type Silence =
  | { status: 'nada' }
  | { status: 'fuera_banda' }
  | { status: 'racha'; days: number; from: string; to: string; clicks: number; mu: number; rate: number; ki: KInfo; p0: number; base: number; convBase: number; everyDays: number; reachable: boolean; highClicks: boolean };

/**
 * ¿Lleva la cuenta demasiados días sin ninguna conversión para lo que es normal en ella? Misma prueba día a día que la
 * medición rota (clics de cada día × su tasa, con su dispersión), con todas las acciones principales, llamadas incluidas. La
 * base son 8 semanas; con menos de `medicionMinConversiones` en ellas, hasta 26. Los festivos no cuentan como día
 * esperado. Con los clics por debajo de la mitad de lo normal, la causa es de entrega y aquí no se afirma nada.
 */
export function accountSilence(a: AccountInput, conv: (day: string) => number, clicksOn: (day: string) => number, lagDays = 0): Silence {
  const to = zeroRunEnd(a, lagDays);
  if (convertedAfter(a, conv, to)) return { status: 'nada' };
  const runDays: string[] = [];
  for (let d = to; runDays.length < 90 && a.covered.has(d) && conv(d) === 0; d = addDays(d, -1)) runDays.unshift(d);
  const working = runDays.filter((d) => !holidayOn(a, d));
  if (working.length < SILENCE_MIN_DAYS) return { status: 'nada' };
  const from = runDays[0];
  const baseOf = (n: number) => {
    const out: string[] = [];
    for (let d = addDays(from, -n); d < from; d = addDays(d, 1)) if (a.covered.has(d)) out.push(d);
    return out;
  };
  const total = (ds: string[], f: (d: string) => number) => ds.reduce((s, d) => s + f(d), 0);
  const recent = baseOf(56);
  const base = total(recent, conv) >= a.t.medicionMinConversiones ? recent : baseOf(SILENCE_BASE_DAYS);
  const convBase = total(base, conv);
  const clicksBase = total(base, clicksOn);
  if (recent.length < 50 || convBase < a.t.medicionMinConversionesCuenta || clicksBase <= 0) return { status: 'nada' };
  const clicksRatio = total(runDays, clicksOn) / runDays.length / (total(recent, clicksOn) / recent.length);
  if (!(clicksRatio >= 0.5)) return { status: 'fuera_banda' };
  const rate = convBase / clicksBase;
  const ki = estimateKInfo(base.map((d) => ({ x: conv(d), e: clicksOn(d) * rate })), a.t.medicionKDefecto);
  const p0 = nbZeroRunProbability(working.map((d) => ({ e: clicksOn(d) * rate })), ki.k);
  if (p0 >= SILENCE_ALFA) return { status: 'nada' };
  const perDay = convBase / base.length;
  const reachable = nbZeroRunProbability(Array.from({ length: SILENCE_REACH_DAYS }, () => ({ e: perDay })), ki.k) < SILENCE_ALFA;
  return { status: 'racha', days: runDays.length, from, to, clicks: total(runDays, clicksOn), mu: total(working, clicksOn) * rate, rate, ki, p0, base: base.length, convBase, everyDays: 1 / perDay, reachable, highClicks: clicksRatio > 2 };
}

/** Qué se cuenta en esa cuenta, en plural, con su artículo para «uno/una cada X días». */
function convNoun(a: Pick<AccountInput, 'accountType'>, acts: ActionIn[]): { many: string; one: string } {
  if (talksOrders(a, acts)) return { many: 'ventas', one: 'una' };
  return a.accountType === 'contactos' || acts.every(isLeadAction) ? { many: 'leads', one: 'uno' } : { many: 'conversiones', one: 'una' };
}

/** «lo normal es uno cada 1,5 días» o «lo normal son 2,3 al día». */
export function usualPace(everyDays: number, one: string): string {
  if (everyDays < 0.95) return `lo normal son ${dec1(1 / everyDays)} al día`;
  if (everyDays < 1.05) return `lo normal es ${one} al día`;
  return `lo normal es ${one} cada ${everyDays >= 10 ? Math.round(everyDays) : dec1(everyDays).replace(/,0$/, '')} días`;
}

/**
 * Mejora D9: P(X ≥ x) de una binomial negativa de media μ y forma r (x se redondea hacia abajo: con conversiones
 * fraccionarias es la cola más prudente). Con r infinito o no válido, la de Poisson. La cola se suma hacia arriba en
 * logaritmos para no perder precisión con probabilidades muy pequeñas.
 */
export function nbUpperTail(x: number, mu: number, r: number): number {
  const n = Math.floor(x);
  if (n <= 0) return 1;
  if (!(mu > 0)) return 0;
  const poisson = !Number.isFinite(r) || r <= 0;
  // log P(0) y log de la razón entre términos consecutivos P(j) / P(j − 1).
  const log0 = poisson ? -mu : r * Math.log(r / (r + mu));
  const q = poisson ? 0 : mu / (r + mu);
  const step = (j: number) => (poisson ? Math.log(mu / j) : Math.log(((r + j - 1) / j) * q));
  let term = log0;
  for (let j = 1; j <= n; j++) term += step(j);
  let sum = 0;
  for (let j = n; j < n + 100_000; j++) {
    if (j > n) term += step(j);
    const v = Math.exp(term);
    sum += v;
    if (j > mu && v < sum * 1e-12) break;
  }
  return Math.min(1, sum);
}

/** Resultado de la prueba de «conversiones de más» de los últimos 7 días frente a sus 8 semanas previas (mejora D9). */
export type InflationTest =
  | { status: 'pocos'; convBase: number }
  | { status: 'incompleto' }
  | { status: 'sin_clics' }
  | { status: 'probada'; from: string; to: string; obs: number; clicks: number; mu: number; rate: number; rateBase: number; ratio: number; ki: KInfo; p: number };

/** Días de la ventana de la medición inflada (hasta ayer). */
export const INFLATION_DAYS = 7;

/**
 * Cola superior de la misma binomial negativa de la medición rota: conversiones de los últimos 7 días (por fecha de
 * conversión) frente a lo esperado con sus clics y la tasa de las 8 semanas previas. La suma de 7 días con dispersión k
 * cada uno se aproxima con una binomial negativa de forma r = k·μ² / Σe² (igualando la varianza: con días iguales es
 * 7k exacto; con días distintos r baja y la prueba es más prudente). La ventana tiene que estar entera.
 */
export function inflationTest(a: AccountInput, conv: (day: string) => number, clicksOn: (day: string) => number, minConv: number, baseGapDays = 0): InflationTest {
  const to = convDay(a);
  const from = addDays(to, -(INFLATION_DAYS - 1));
  const win: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) win.push(d);
  if (!win.every((d) => a.covered.has(d))) return { status: 'incompleto' };
  const baseTo = addDays(from, -1 - baseGapDays);
  const baseFrom = addDays(baseTo, -55);
  const baseDays: string[] = [];
  for (let d = baseFrom; d <= baseTo; d = addDays(d, 1)) if (a.covered.has(d)) baseDays.push(d);
  const convBase = baseDays.reduce((s, d) => s + conv(d), 0);
  const clicksBase = baseDays.reduce((s, d) => s + clicksOn(d), 0);
  if (baseDays.length < 50 || convBase < minConv || clicksBase <= 0) return { status: 'pocos', convBase };
  const clicks = win.reduce((s, d) => s + clicksOn(d), 0);
  if (clicks <= 0) return { status: 'sin_clics' };
  const rateBase = convBase / clicksBase;
  const e = win.map((d) => clicksOn(d) * rateBase);
  const mu = e.reduce((s, v) => s + v, 0);
  const sumE2 = e.reduce((s, v) => s + v * v, 0);
  const obs = win.reduce((s, d) => s + conv(d), 0);
  const ki = estimateKInfo(baseDays.map((d) => ({ x: conv(d), e: clicksOn(d) * rateBase })), a.t.medicionKDefecto);
  const r = sumE2 > 0 ? (ki.k * mu * mu) / sumE2 : ki.k;
  const p = nbUpperTail(obs, mu, r);
  const rate = obs / clicks;
  return { status: 'probada', from, to, obs, clicks, mu, rate, rateBase, ratio: rate / rateBase, ki, p };
}

/**
 * Categorías de acción que son un lead (en ellas el recuento debe ser «una» por clic). Sin las de llamada: su recuento
 * por defecto en Google no está comprobado y la medición inflada no las mira (revisor). Tampoco las de compra: cada pedido
 * cuenta, así que «todas» es lo correcto en ellas. Sin categoría no se afirma nada.
 */
export const LEAD_CATEGORIES = new Set(['SUBMIT_LEAD_FORM', 'IMPORTED_LEAD', 'QUALIFIED_LEAD', 'CONVERTED_LEAD', 'BOOK_APPOINTMENT', 'REQUEST_QUOTE', 'CONTACT', 'SIGNUP']);
const isLeadAction = (x: { category?: string | null }) => LEAD_CATEGORIES.has(String(x.category ?? ''));
/** ¿Se habla de pedidos? En una tienda, salvo que todas las acciones sean de contacto. */
const talksOrders = (a: Pick<AccountInput, 'accountType'>, acts: ActionIn[]) => a.accountType === 'tienda' && !acts.every(isLeadAction);
/** ¿Acción de lead que cuenta «todas» las conversiones de cada clic? (mejora D9; también la mira la auditoría). */
export const countsMany = (x: { countingType?: string | null; category?: string | null }) => x.countingType === 'MANY_PER_CLICK' && isLeadAction(x);

/** D9-2: clics mínimos de un día para que «más conversiones que clics» cuente como señal. */
export const MAS_QUE_CLICS_MIN_CLICKS = 10;

/**
 * Señales que acompañan a una medición inflada (mejora D9). `second`: las que cuentan como segunda señal para el nivel
 * de sospecha. `real`: el CRM recibió casi tantos leads de Google como conversiones cuenta Google: es una subida de
 * verdad, no una medición inflada (no se avisa).
 */
export function inflationSignals(a: Pick<AccountInput, 'crm' | 'changes' | 'accountType'>, from: string, to: string, obs: number, acts: ActionIn[], conv: (day: string) => number, clicksOn: (day: string) => number, obsAll: number = obs): { lines: string[]; second: string[]; real: boolean } {
  const lines: string[] = [];
  const second: string[] = [];
  let real = false;
  const many = acts.filter(countsMany);
  if (many.length) {
    lines.push(`${many.map((x) => `«${x.name ?? x.resourceName}»`).join(', ')} cuenta${many.length > 1 ? 'n' : ''} «todas» las conversiones de cada clic: en un lead debe ser «una» (cada recarga de la página de gracias suma otra).`);
    second.push('recuento_todas');
  }
  const over: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const c = conv(d);
    const k = clicksOn(d);
    // D9-2 (tanda 3): las conversiones van por fecha de conversión y los clics son los de ese día: un domingo con 3 clics
    // puede tener 4 conversiones de clics de días anteriores. Solo cuenta con al menos 10 clics ese día.
    if (k >= MAS_QUE_CLICS_MIN_CLICKS && c > k) over.push(`el ${d} (${round2(c)} conversiones con ${Math.round(k)} clics)`);
  }
  if (over.length) {
    lines.push(`Más conversiones que clics ${over.slice(0, 2).join(' y ')}: ${talksOrders(a, acts) ? 'es raro aunque algún cliente repita; mira si hay pedidos contados dos veces' : 'no cuadra si cada clic cuenta una vez'}.`);
    second.push('mas_que_clics');
  }
  const dayOf = (c: ChangeIn) => c.changeAt.toISOString().slice(0, 10);
  const changed = a.changes.filter((c) => (c.resourceType ?? '').toUpperCase() === 'CONVERSION_ACTION' && dayOf(c) >= addDays(from, -7) && dayOf(c) <= to);
  if (changed.length) {
    const c = [...changed].sort((x, y) => y.changeAt.getTime() - x.changeAt.getTime())[0];
    lines.push(`Se cambió una acción de conversión el ${dayOf(c)}${c.userEmail ? ` (${c.userEmail})` : ''}: puede ser el origen.`);
    second.push('cambio_conversion');
  }
  const crm = a.crm;
  if (crm && crm.health === 'sana' && crm.completeThrough && crm.dataFrom && crm.dataFrom <= from && crm.completeThrough >= to) {
    let google = 0;
    for (const d of crm.days) if (d.day >= from && d.day <= to) google += d.google;
    // B2 (revisión de la tanda 2): el CRM recibe los leads de TODAS las acciones, así que se compara con la suma de todas
    // las principales sin llamada (`obsAll`), no con las de una sola: con el formulario inflado (30 contadas, 10 reales) y
    // otra acción con 15, el CRM tiene 25, que es ≥ 0,7 × 30 pero no ≥ 0,7 × 45.
    if (google >= obsAll * 0.7) {
      lines.push(`El CRM recibió ${google} lead${google === 1 ? '' : 's'} de anuncios de Google en esos días, parecido a lo que cuenta Google: parece una subida de verdad.`);
      real = true;
    } else {
      lines.push(`Google Ads cuenta ${round2(obsAll)} conversiones y al CRM solo llegaron ${google} lead${google === 1 ? '' : 's'} de anuncios de Google en esos días: cuenta de más (o el CRM pierde leads).`);
      second.push('crm');
    }
  } else lines.push('Sin CRM con datos al día: no se puede contrastar cuántos leads llegaron de verdad.');
  return { lines, second, real };
}

const dec1 = (v: number) => v.toFixed(1).replace('.', ',');

/**
 * Regla 12 con dos niveles (mejora D1). Alarma: p < `medicionAlfa`, como siempre. Sospecha: p < `medicionAlfaSospecha`,
 * al menos 2 días y una segunda señal independiente (el CRM sí recibió leads de Google, el formulario cambió, la prueba
 * del formulario falla o, mejora N3, la etiqueta de la página desapareció); va con confianza «media» (con la etiqueta
 * desaparecida y 2 días a cero, «alta»). Sin segunda señal, la sospecha solo queda en el motivo y su hallazgo vivo no se
 * resuelve a ciegas. Además de cada acción primaria (sin las de llamada), una prueba de la cuenta entera con la suma de
 * todas ellas y su propio mínimo (`medicionMinConversionesCuenta`): así una cuenta con 20 formularios en 8 semanas también
 * se comprueba. Si alguna acción ya avisa, la de la cuenta calla (es la misma causa). Mejora N2: las acciones importadas
 * o subidas no cuentan sus 2 últimos días. Mejora N3: la etiqueta desaparecida sin racha a cero es un hallazgo propio
 * del parte (rama «etiqueta»). Mejora N5: si ninguna serie se pudo probar porque los clics se hundieron, la regla dice
 * «sin comprobar» con el motivo, no «bien».
 *
 * 24 dic 2026: (1) las conversiones de ayer no cuentan hasta las 15:00 de la cuenta (`convDay`): se evalúa con el último día
 * maduro. (2) Antes que nada, la cuenta entera sin ninguna conversión (`accountSilence`): es la única rama que interrumpe y,
 * si salta, sustituye a las de cada acción (una causa, una tarea). Su clave es siempre la de la cuenta (`absorbs` lleva las
 * de las acciones) y termina con la primera conversión (`lastConversionDay`), aunque con tan pocas ya no se pueda probar nada.
 */
export function ruleMeasurementBroken(a: AccountInput): RuleResult {
  const counted = countedActions(a);
  const ids = new Set(counted.map((x) => x.resourceName));
  let lastConversionDay: string | undefined;
  for (const c of a.conversions) if (c.conversionsByConvDate > 0 && c.day <= a.today && ids.has(c.conversionAction) && c.day > (lastConversionDay ?? '')) lastConversionDay = c.day;
  return { ...measurementResult(a, counted), ...(lastConversionDay ? { lastConversionDay } : {}) };
}

const countedActions = (a: AccountInput) => a.actions.filter((x) => x.primaryForGoal && x.includeInConversions !== false && x.status !== 'REMOVED');

function measurementResult(a: AccountInput, counted: ActionIn[]): RuleResult {
  const yesterday = addDays(a.today, -1);
  const last = convDay(a);
  if (!a.covered.has(last)) return { outcome: 'no_comprobado', reason: `${last === yesterday ? 'ayer' : 'el día'} (${last}) aún no está completo`, findings: [], dataThrough: null, missingDays: [last] };
  const clicksByDay = new Map<string, number>();
  for (const d of a.daily) clicksByDay.set(d.day, (clicksByDay.get(d.day) ?? 0) + d.clicks);
  const clicksOn = (day: string) => clicksByDay.get(day) ?? 0;
  // Las acciones de llamada las mira la regla 7 (LLA-03, paso 5) con su propio cruce con los formularios.
  const primary = counted.filter((x) => !isCallAction(x));
  const convIdx = new Map<string, number>();
  for (const c of a.conversions) convIdx.set(`${c.conversionAction}|${c.day}`, (convIdx.get(`${c.conversionAction}|${c.day}`) ?? 0) + c.conversionsByConvDate);
  const findings: FindingDraft[] = [];
  const thin: string[] = [];
  const offBand: string[] = [];
  const suspectAlone: string[] = [];
  const unchecked: string[] = [];
  // N5: series que sí se pudieron probar (con racha o sin ella).
  let probed = 0;
  // E6: retraso de cada acción (el de las subidas, por el hueco de su base).
  const lagOf = (act: ActionIn) => actionLagDays(act, (day) => convIdx.get(`${act.resourceName}|${day}`) ?? 0, a.covered, a.today);
  const immature = last < yesterday ? ['Las conversiones de ayer aún están llegando: cuentan desde las 15:00.'] : [];
  const wholeKey = `medicion:${a.accountId}:cuenta`;

  // La cuenta entera a cero. Con una subida desde fuera entre las principales no se sabe cuándo llega cada dato (E6): no se usa.
  const sumAll = (day: string) => counted.reduce((s, act) => s + (convIdx.get(`${act.resourceName}|${day}`) ?? 0), 0);
  const lagAll = Math.max(0, ...counted.map(lagOf));
  const silence: Silence = counted.length && !counted.some(isBatchUpload) ? accountSilence(a, sumAll, clicksOn, lagAll) : { status: 'nada' };
  if (silence.status === 'racha') {
    const z = silence;
    const noun = convNoun(a, counted);
    const signals = measurementSignals(a, z.from, last);
    const firm = z.p0 < a.t.medicionAlfa;
    const names = counted.map((x) => x.name ?? x.resourceName);
    findings.push(
      draft({
        kind: 'medicion_rota',
        scope: 'cuenta',
        campaignNativeId: null,
        causeKey: wholeKey,
        absorbs: { keys: counted.map((x) => `medicion:${a.accountId}:${x.resourceName}`.slice(0, 300)), since: z.from },
        channel: z.reachable ? 'interrupcion' : 'parte',
        severity: z.reachable ? 'alta' : 'media',
        title: `${a.name} lleva ${z.days} días sin ${noun.many} (${usualPace(z.everyDays, noun.one)})`,
        lines: [
          `Ninguna conversión del ${z.from} al ${z.to} (contadas por fecha de conversión), ${z.highClicks ? 'con más del doble de clics de lo normal' : 'con los clics de siempre'}.`,
          ...(z.highClicks ? ['Mira también si es tráfico basura (una palabra clave muy amplia, la red de display) o una página equivocada.'] : []),
          ...immature,
          ...(lagAll ? [`Se ignoran los últimos ${lagAll} días: esta acción llega con retraso (importada de Analytics).`] : []),
          `Con ${Math.round(z.clicks)} clics y su tasa habitual (${(z.rate * 100).toFixed(2)} %), lo esperado eran ${z.mu.toFixed(1)} conversiones.`,
          `Probabilidad de un cero así en esta cuenta: ${pctText(z.p0)} (binomial negativa día a día, ${z.base > 56 ? kText(z.ki).replace('sus 8 semanas', 'esa base') : kText(z.ki)}).`,
          `Base: ${Math.round(z.convBase)} conversiones en ${z.base} días.`,
          ...(counted.length > 1 ? [`Prueba de la cuenta entera: suma ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` y ${names.length - 3} más` : ''}.`] : []),
          ...(z.reachable ? [] : ['Con tan poco volumen no se avisa por Telegram: se queda en el panel.']),
          ...signals.lines,
          'Haz una conversión de prueba antes de tocar pujas o presupuestos.'
        ],
        data: { branch: 'cero', silence: true, level: firm ? 'alarma' : 'racha', action: null, actions: counted.map((x) => x.resourceName), from: z.from, to: z.to, reachable: z.reachable, run: z.days, everyDays: round2(z.everyDays), mu: round2(z.mu), p0: z.p0, k: round2(z.ki.k), kSource: z.ki.source, baseDays: z.base, clicks: z.clicks, rate: z.rate, secondSignals: signals.second, ...(lagAll ? { lagDays: lagAll } : {}), ...(z.highClicks ? { highClicks: true } : {}) },
        exposure: null,
        confidence: firm ? 'alta' : 'media'
      })
    );
  }
  if (!primary.length) {
    if (silence.status === 'racha') return { outcome: 'hallazgo', reason: null, findings, dataThrough: last };
    return { outcome: 'ok', reason: 'sin datos para afirmar: la cuenta no tiene acciones primarias', findings: [], dataThrough: last, uncheckedCauses: silence.status === 'fuera_banda' ? [wholeKey] : [] };
  }

  const judge = (z: Extract<ZeroRunTest, { status: 'probada' }>, label: string, causeKey: string, scope: { action: string | null; actions?: string[]; upload?: boolean }) => {
    // E6: una subida (retraso estimado, no medido) no pasa de «sospecha»: necesita una segunda señal para avisar.
    const alarm = z.p0 < a.t.medicionAlfa && !scope.upload;
    const signals = measurementSignals(a, z.runFrom, last);
    if (!alarm) {
      if (z.p0 >= a.t.medicionAlfaSospecha || z.run < 2) return;
      if (!signals.second.length) {
        suspectAlone.push(`${label} (${pctText(z.p0)} en ${z.run} días)`);
        unchecked.push(causeKey);
        return;
      }
    }
    const whole = scope.action === null;
    const what = whole ? `ninguna acción principal de la cuenta (${label})` : `«${label}»`;
    const tagGone = signals.second.includes('etiqueta_desaparecida');
    const head = alarm ? 'Medición rota' : 'Posible medición rota';
    findings.push(
      draft({
        kind: 'medicion_rota',
        scope: 'cuenta',
        campaignNativeId: null,
        causeKey,
        channel: 'parte',
        severity: 'media',
        title: z.highClicks ? `${head}: ${what} lleva ${z.run} días a cero con más del doble de clics de lo normal` : `${head}: ${what} lleva ${z.run} días a cero con los clics de siempre`,
        lines: [
          `Última conversión antes del ${z.runFrom} (contadas por fecha de conversión).`,
          ...immature,
          ...(z.lagDays ? [`Se ignoran los últimos ${z.lagDays} días: esta acción llega con retraso (importada de Analytics o subida desde fuera).`] : []),
          ...(scope.upload ? ['Se sube desde fuera (archivo o CRM) y no se sabe cada cuánto: como mucho es una sospecha hasta que se mida su retraso.'] : []),
          `Con ${Math.round(z.clicksRun)} clics y su tasa de las 8 semanas previas (${(z.rate * 100).toFixed(2)} %), lo esperado eran ${z.mu.toFixed(1)} conversiones.`,
          `Probabilidad de un cero así en una cuenta sana: ${pctText(z.p0)} (binomial negativa día a día, ${kText(z.ki)}).`,
          ...(z.highClicks ? ['Los clics de estos días son más del doble de lo normal: además de la etiqueta, mira si es tráfico basura (una palabra clave muy amplia, la red de display) o si los anuncios llevan a una página equivocada.'] : []),
          ...(whole ? [`Prueba de la cuenta entera: suma todas sus acciones principales salvo las de llamada (basta con ${a.t.medicionMinConversionesCuenta} conversiones en 8 semanas aunque ninguna acción llegue sola a ${a.t.medicionMinConversiones}).`] : []),
          ...(alarm ? [] : [`Es una sospecha, no una alarma: por debajo del ${pctText(a.t.medicionAlfaSospecha)} pero no del ${pctText(a.t.medicionAlfa)}. Se avisa porque hay una segunda señal (abajo).`]),
          ...signals.lines,
          'Mira la etiqueta o la importación de esa acción antes de tocar pujas o presupuestos.'
        ],
        data: { branch: 'cero', action: scope.action, ...(scope.actions ? { actions: scope.actions } : {}), level: alarm ? 'alarma' : 'sospecha', run: z.run, mu: round2(z.mu), p0: z.p0, k: round2(z.ki.k), kSource: z.ki.source, clicks: z.clicksRun, rate: z.rate, secondSignals: signals.second, ...(z.lagDays ? { lagDays: z.lagDays } : {}), ...(z.highClicks ? { highClicks: true } : {}) },
        exposure: null,
        // N3: la etiqueta desaparecida explica el cero; con 2 días ya es firme.
        confidence: (alarm && z.run >= 3) || (tagGone && z.run >= 2) ? 'alta' : 'media'
      })
    );
  };

  // Con la cuenta entera a cero no se prueba cada acción: sería la misma causa.
  for (const act of silence.status === 'racha' ? [] : primary) {
    const conv = (day: string) => convIdx.get(`${act.resourceName}|${day}`) ?? 0;
    const label = act.name ?? act.resourceName;
    const causeKey = `medicion:${a.accountId}:${act.resourceName}`.slice(0, 300);
    const z = zeroRunTest(a, conv, clicksOn, a.t.medicionMinConversiones, lagOf(act));
    if (z.status === 'pocos') {
      thin.push(`${label} (${Math.round(z.convBase)} en 8 semanas)`);
      // Pocos datos para afirmar un cero, pero si acaba de convertir es seguro que no está a cero: se puede cerrar.
      if (!convertedSince(a, conv, last)) unchecked.push(causeKey);
    } else if (z.status === 'fuera_banda') {
      offBand.push(label);
      unchecked.push(causeKey);
    } else {
      probed++;
      if (z.status === 'probada') judge(z, label, causeKey, { action: act.resourceName, upload: isBatchUpload(act) });
    }
  }

  // Prueba de la cuenta entera. Con una sola acción que ya se probó sola sería la misma serie: se omite.
  let wholeThin = false;
  let wholeNote = '';
  let wholeOffBand = false;
  if (findings.length) {
    // Alguna acción ya avisa: el agregado sería la misma causa; su hallazgo vivo (si lo hay) queda sustituido.
  } else if (primary.length > 1 || thin.length === 1) {
    const sum = (day: string) => primary.reduce((s, act) => s + (convIdx.get(`${act.resourceName}|${day}`) ?? 0), 0);
    const names = primary.map((x) => x.name ?? x.resourceName);
    const label = names.length > 3 ? `${names.slice(0, 3).join(', ')} y ${names.length - 3} más` : names.join(', ');
    // N2: la suma espera a la más lenta (prudente: retrasa la alarma, nunca la adelanta).
    const z = zeroRunTest(a, sum, clicksOn, a.t.medicionMinConversionesCuenta, Math.max(0, ...primary.map(lagOf)));
    if (z.status === 'pocos') {
      wholeThin = true;
      if (!convertedSince(a, sum, last)) unchecked.push(wholeKey);
    } else if (z.status === 'fuera_banda') {
      wholeOffBand = true;
      unchecked.push(wholeKey);
    } else if (z.status === 'probada') {
      probed++;
      judge(z, label, wholeKey, { action: null, actions: primary.map((x) => x.resourceName), upload: primary.some(isBatchUpload) });
      if (!findings.length && thin.length) wholeNote = 'la cuenta entera sí se comprobó (suma de sus acciones principales)';
    } else {
      probed++;
      if (thin.length) wholeNote = 'la cuenta entera sí se comprobó (suma de sus acciones principales)';
    }
  }

  // Clics hundidos: no se sabe si la cuenta sigue a cero; su aviso vivo no se cierra a ciegas.
  if (silence.status === 'fuera_banda' && !unchecked.includes(wholeKey)) unchecked.push(wholeKey);

  // Mejora D9: la otra mitad, conversiones de más (cola superior). Misma estructura: alarma, o sospecha con segunda señal.
  const inflated = measurementInflated(a, primary, convIdx, clicksOn, unchecked);
  findings.push(...inflated.findings);

  // Mejora N3: la etiqueta desapareció de una página con gasto y no hay racha a cero que la lleve como señal (aún no hay
  // racha, o la acción no se puede probar): hallazgo propio del parte, por página. Si una racha ya la lleva, es la misma causa.
  const zeroWithTag = findings.some((f) => f.data.branch === 'cero' && Array.isArray(f.data.secondSignals) && (f.data.secondSignals as string[]).includes('etiqueta_desaparecida'));
  if (!zeroWithTag) findings.push(...tagLossFindings(a, yesterday));
  else for (const f of tagLossFindings(a, yesterday)) unchecked.push(f.causeKey);

  const notes = [
    thin.length ? `sin datos para afirmar: ${thin.join(', ')}` : '',
    wholeNote,
    offBand.length ? `clics fuera de su banda (causa de entrega): ${offBand.join(', ')}` : '',
    suspectAlone.length ? `sospecha sin segunda señal, no se avisa: ${suspectAlone.join(', ')}` : '',
    ...inflated.notes
  ].filter(Boolean);
  if (!findings.length && thin.length === primary.length && wholeThin) {
    return { outcome: 'ok', reason: `sin datos para afirmar: menos de ${a.t.medicionMinConversiones} conversiones en 8 semanas por acción y menos de ${a.t.medicionMinConversionesCuenta} en la cuenta`, findings: [], dataThrough: last, uncheckedCauses: unchecked };
  }
  // N5: nada se pudo probar y algo quedó fuera por clics hundidos: no se dice «bien». Si la inflada sí se comprobó en
  // alguna serie, el resultado sigue siendo firme (solo esas causas quedan sin comprobar), para no dejar vivo a ciegas lo
  // que sí se comprobó (revisor).
  const inflatedChecked = primary.some((x) => !unchecked.includes(`medicion:${a.accountId}:${x.resourceName}:inflada`.slice(0, 300)));
  if (!findings.length && probed === 0 && !inflatedChecked && (offBand.length || wholeOffBand)) {
    return { outcome: 'no_comprobado', reason: notes.join('; ') || 'clics fuera de su banda (causa de entrega)', findings: [], dataThrough: last, uncheckedCauses: unchecked };
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: notes.join('; ') || null, findings, dataThrough: last, uncheckedCauses: unchecked };
}

/** Mejora N3: hallazgos «la página X ya no carga la etiqueta Y desde el día D» (rama «etiqueta» del 12, parte, media). */
export function tagLossFindings(a: Pick<AccountInput, 'accountId' | 'landing' | 'currency'>, asOf: string): FindingDraft[] {
  const byUrl = new Map<string, TagLoss[]>();
  for (const l of tagLosses(a.landing, asOf)) byUrl.set(l.url, [...(byUrl.get(l.url) ?? []), l]);
  return [...byUrl].map(([url, ls]) => {
    const host = url.replace(/^https?:\/\//, '').replace(/\/$/, '').slice(0, 60);
    const first = ls[0];
    const ids = ls.map((l) => l.id);
    return draft({
      kind: 'medicion_rota',
      scope: 'cuenta',
      campaignNativeId: null,
      causeKey: `medicion:${a.accountId}:etiqueta:${url}`.slice(0, 300),
      channel: 'parte',
      severity: 'media',
      title: `La página ${host} ya no carga ${tagKindLabel(first.id)} ${first.id} desde el ${first.goneDay}`,
      lines: [
        `${ids.length > 1 ? `Ya no aparecen ${ids.join(', ')}` : `${first.id} ya no aparece`} en el HTML de la página (estaba desde el ${first.firstDay}; dos comprobaciones seguidas sin verlo).`,
        `La página tiene gasto: ${money(first.cost7d, a.currency)} en 7 días. Si la web se ha rehecho, las conversiones de Google Ads pueden dejar de contarse.`,
        'Solo se mira el HTML que sirve la página: si la etiqueta se carga desde otro sitio, puede ser una falsa alarma. Comprueba con Tag Assistant que la conversión sigue disparándose.'
      ],
      data: { branch: 'etiqueta', url, ids, goneDay: first.goneDay, secondSignals: ['etiqueta_desaparecida'] },
      exposure: null,
      confidence: 'media'
    });
  });
}

/**
 * Mejora D9: medición inflada (recuento «todas» en un lead, etiqueta que salta al recargar la página de gracias, dos
 * acciones que cuentan el mismo envío). Por acción principal (sin las de llamada) y, si ninguna avisa sola, por la cuenta
 * entera: así se ve también la acción nueva que duplica a la de siempre (sola no tiene base con la que compararse).
 * Alarma: p < `medicionAlfa` y tasa ≥ `medicionInfladaRatio` veces la de 8 semanas. Sospecha: p < `medicionAlfaSospecha`,
 * la misma tasa y una segunda señal (recuento «todas», más conversiones que clics, acción de conversión cambiada o el
 * CRM muy por debajo). Si el CRM confirma la subida, no se avisa. Va dentro del hallazgo 12 (`medicion_rota`) con
 * `data.branch = 'inflada'` y su propia clave de causa: la lista cerrada no crece.
 */
function measurementInflated(a: AccountInput, primary: ActionIn[], convIdx: Map<string, number>, clicksOn: (day: string) => number, unchecked: string[]): { findings: FindingDraft[]; notes: string[] } {
  const findings: FindingDraft[] = [];
  const realUp: string[] = [];
  const alone: string[] = [];
  const convOf = (acts: ActionIn[]) => (day: string) => acts.reduce((s, x) => s + (convIdx.get(`${x.resourceName}|${day}`) ?? 0), 0);
  // B2: conversiones de todas las acciones principales sin llamada en la ventana (lo que se compara con el CRM).
  const convAll = convOf(primary);
  const obsAllOf = (from: string, to: string) => {
    let n = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) n += convAll(d);
    return n;
  };
  const signalsOf = (z: { from: string; to: string; obs: number }, acts: ActionIn[]) => inflationSignals(a, z.from, z.to, z.obs, acts, convOf(acts), clicksOn, obsAllOf(z.from, z.to));
  /** B2: con una segunda señal basta 1,5 veces la tasa (dos acciones que cuentan el mismo envío dan 2,0 y el ruido de 7 días
   *  la baja de 2 la mitad de las veces); sin ella se sigue pidiendo `medicionInfladaRatio` (2). */
  const minRatio = (second: string[]) => (second.length ? a.t.medicionInfladaRatioSenal : a.t.medicionInfladaRatio);

  /**
   * Revisor: la base de 8 semanas va justo antes de la ventana, así que una inflación que dura se mete en ella y a las dos
   * semanas deja de verse. Para no resolver a ciegas un hallazgo vivo: si la acción sigue contando «todas», o si frente a
   * una base 4 semanas más antigua sigue siendo una subida rara, la causa queda «sin comprobar» (no se emite nada nuevo).
   */
  const keepAlive = (causeKey: string, acts: ActionIn[], minConv: number) => {
    if (acts.some(countsMany)) {
      unchecked.push(causeKey);
      return;
    }
    const old = inflationTest(a, convOf(acts), clicksOn, minConv, 28);
    if (old.status === 'probada' && old.p < a.t.medicionAlfaSospecha && old.ratio >= minRatio(signalsOf(old, acts).second)) unchecked.push(causeKey);
  };

  const judge = (z: Extract<InflationTest, { status: 'probada' }>, label: string, causeKey: string, acts: ActionIn[], whole: boolean, minConv: number) => {
    // B2: las señales se calculan antes del filtro de la tasa, que depende de ellas.
    const sig = signalsOf(z, acts);
    if (z.ratio < minRatio(sig.second) || z.p >= a.t.medicionAlfaSospecha) {
      keepAlive(causeKey, acts, minConv);
      return;
    }
    const alarm = z.p < a.t.medicionAlfa;
    if (sig.real) {
      realUp.push(label);
      return;
    }
    if (!alarm && !sig.second.length) {
      alone.push(`${label} (${pctText(z.p)}, ${dec1(z.ratio)} veces)`);
      unchecked.push(causeKey);
      return;
    }
    const what = whole ? `la cuenta entera (${label})` : `«${label}»`;
    // B2: la alarma sola (sin segunda señal) no afirma «inflada»: una subida real (ola de calor, oferta, landing nueva) es
    // más probable que un fallo de medición. «Medición inflada» a secas solo con una señal que lo prueba (recuento «todas»,
    // más conversiones que clics o el CRM muy por debajo); un cambio de acción solo apunta, no prueba.
    const lone = alarm && !sig.second.length;
    const proven = sig.second.some((x) => x === 'recuento_todas' || x === 'mas_que_clics' || x === 'crm');
    const perAction: string[] = [];
    // D9-3 (tanda 3): acciones principales nuevas (no contaron nada en las 8 semanas previas y ahora sí).
    const fresh: string[] = [];
    if (whole) {
      for (const x of acts) {
        const c = convOf([x]);
        let obs = 0;
        for (let d = z.from; d <= z.to; d = addDays(d, 1)) obs += c(d);
        let base = 0;
        for (let d = addDays(z.from, -56); d < z.from; d = addDays(d, 1)) if (a.covered.has(d)) base += c(d);
        if (base === 0 && obs > 0) fresh.push(x.name ?? x.resourceName);
        if (obs > 0 || base > 0) perAction.push(`«${x.name ?? x.resourceName}» ${round2(obs)}${base === 0 && obs > 0 ? ' (nueva: no contó nada en las 8 semanas previas)' : ''}`);
      }
    }
    // D9-3: una acción nueva y legítima (se añade WhatsApp) sube la tasa sin que nada esté roto: el título no dice
    // «inflada», dice qué cambió y qué comprobar.
    const freshName = fresh.length ? `«${fresh[0]}»${fresh.length > 1 ? ` y ${fresh.length - 1} más` : ''}` : '';
    const orders = talksOrders(a, acts);
    const title = fresh.length
      ? `Las conversiones ${z.ratio < 1.8 ? `han subido un ${Math.round((z.ratio - 1) * 100)} %` : z.ratio < 2.5 ? 'se han duplicado' : `se han multiplicado por ${dec1(z.ratio)}`} desde que cuenta ${freshName}: comprueba que no es el mismo ${orders ? 'pedido' : 'contacto'} dos veces`
      : lone
        ? `Conversiones muy por encima de lo normal: comprueba que no se cuentan de más (${what}, ${dec1(z.ratio)} veces más conversiones por clic que en sus 8 semanas)`
        : `${alarm && proven ? 'Medición inflada' : 'Posible medición inflada'}: ${what} cuenta ${dec1(z.ratio)} veces más conversiones por clic que en sus 8 semanas`;
    findings.push(
      draft({
        kind: 'medicion_rota',
        scope: 'cuenta',
        campaignNativeId: null,
        causeKey,
        channel: 'parte',
        severity: 'media',
        title,
        lines: [
          `Del ${z.from} al ${z.to}: ${round2(z.obs)} conversiones con ${Math.round(z.clicks)} clics (${(z.rate * 100).toFixed(2)} %); en las 8 semanas previas convertía el ${(z.rateBase * 100).toFixed(2)} %. Con esa tasa lo esperado eran ${z.mu.toFixed(1)}.`,
          `Probabilidad de tantas en una cuenta sana: ${pctText(z.p)} (binomial negativa, ${kText(z.ki)}).`,
          ...(perAction.length ? [`Por acción en esos 7 días: ${perAction.join('; ')}.`] : []),
          ...(alarm ? [] : [`Es una sospecha, no una alarma: por debajo del ${pctText(a.t.medicionAlfaSospecha)} pero no del ${pctText(a.t.medicionAlfa)}. Se avisa porque hay una segunda señal (abajo).`]),
          ...(fresh.length ? [orders ? `Si ${freshName} mide ventas que antes no se contaban, no es un fallo: confirma solo que no cuenta el mismo pedido que otra acción.` : `Si ${freshName} es un contacto nuevo de verdad (por ejemplo, WhatsApp), no es un fallo: confirma solo que no cuenta el mismo envío que otra acción.`] : []),
          ...(lone && !fresh.length ? ['No hay otra señal de fallo de medición: puede ser una subida real (temporada, una oferta, una página nueva). Compruébalo antes de dar las conversiones por buenas.'] : []),
          ...sig.lines,
          orders
            ? `Busca pedidos contados dos veces: mismo identificador de transacción (o ninguno), etiqueta que salta al recargar la página de gracias o dos acciones que cuentan el mismo pedido. ${lone ? 'Hasta saberlo' : 'Mientras tanto Smart Bidding puja hacia ventas que no existen'}${lone ? ',' : ':'} no subas pujas ni presupuesto por este coste por venta.`
            : lone
            ? 'Revisa el recuento de la acción («una» en leads), si la etiqueta salta al recargar la página de gracias y si dos acciones cuentan el mismo envío. Hasta saberlo, no subas pujas ni presupuesto por este CPL.'
            : 'Revisa el recuento de la acción («una» en leads), si la etiqueta salta al recargar la página de gracias y si dos acciones cuentan el mismo envío. Mientras tanto Smart Bidding puja hacia conversiones que no existen: no subas pujas ni presupuesto por este CPL.'
        ],
        data: { branch: 'inflada', action: whole ? null : acts[0].resourceName, ...(whole ? { actions: acts.map((x) => x.resourceName) } : {}), level: lone ? 'alarma_sola' : alarm ? 'alarma' : 'sospecha', from: z.from, to: z.to, obs: round2(z.obs), mu: round2(z.mu), p: z.p, ratio: round2(z.ratio), k: round2(z.ki.k), kSource: z.ki.source, clicks: z.clicks, rate: z.rate, rateBase: z.rateBase, secondSignals: sig.second, ...(fresh.length ? { newActions: fresh } : {}) },
        exposure: null,
        confidence: alarm && !lone && proven ? 'alta' : 'media'
      })
    );
  };

  const thin: string[] = [];
  for (const act of primary) {
    const label = act.name ?? act.resourceName;
    const causeKey = `medicion:${a.accountId}:${act.resourceName}:inflada`.slice(0, 300);
    const z = inflationTest(a, convOf([act]), clicksOn, a.t.medicionMinConversiones);
    if (z.status === 'pocos' || z.status === 'incompleto' || z.status === 'sin_clics') {
      if (z.status !== 'sin_clics') thin.push(label);
      unchecked.push(causeKey);
    } else judge(z, label, causeKey, [act], false, a.t.medicionMinConversiones);
  }
  const wholeKey = `medicion:${a.accountId}:cuenta:inflada`;
  if (!findings.length && (primary.length > 1 || thin.length === 1)) {
    const names = primary.map((x) => x.name ?? x.resourceName);
    const label = names.length > 3 ? `${names.slice(0, 3).join(', ')} y ${names.length - 3} más` : names.join(', ');
    const z = inflationTest(a, convOf(primary), clicksOn, a.t.medicionMinConversionesCuenta);
    if (z.status !== 'probada') unchecked.push(wholeKey);
    else judge(z, label, wholeKey, primary, true, a.t.medicionMinConversionesCuenta);
  }
  const notes = [
    realUp.length ? `más conversiones, pero el CRM confirma que es una subida de verdad: ${realUp.join(', ')}` : '',
    alone.length ? `posible medición inflada sin segunda señal, no se avisa: ${alone.join(', ')}` : ''
  ];
  return { findings, notes };
}

/** ¿Es una acción de llamada? (LLA-03 la mira aparte; la medición rota mira las demás). */
export function isCallAction(x: Pick<ActionIn, 'category' | 'type' | 'name'>): boolean {
  if (x.category === 'PHONE_CALL_LEAD') return true;
  return /^(AD_CALL|WEBSITE_CALL|CLICK_TO_CALL|STORE_CALL|GOOGLE_HOSTED_CALL)/.test(String(x.type ?? ''));
}

/**
 * D1 · R9: ¿cuenta la evidencia de formulario de esta página? Tienda: nunca. Contactos: siempre (controles de siempre).
 * Desconocido (null o undefined): solo si alguna vez se vio un formulario en ella (no se afirma una pérdida sin visto previo).
 */
export function formEvidenceEligible(a: Pick<AccountInput, 'accountType'>, l: { formSeenAt?: Date | null }): boolean {
  if (a.accountType === 'tienda') return false;
  if (a.accountType === 'contactos') return true;
  return Boolean(l.formSeenAt);
}

/**
 * MED-03 firma (a), MED-16 y MED-18 en la evidencia de la medición rota: qué dice el CRM de esos mismos días (si sigue
 * recibiendo leads de anuncios, falla la etiqueta y no la entrega), si el formulario de alguna página con gasto cambió
 * entonces y si la prueba sin envío deja de verlo. `second`: las que cuentan como segunda señal para la sospecha (D1).
 * R9: en tiendas no hay señales ni mensajes de formulario; el CRM y las etiquetas desaparecidas siguen contando.
 */
export function measurementSignals(a: Pick<AccountInput, 'crm' | 'landing' | 'accountType'>, from: string, to: string): { lines: string[]; second: string[] } {
  const out: string[] = [];
  const second: string[] = [];
  const store = a.accountType === 'tienda';
  // Sin tipo y sin ningún formulario visto antes: tampoco se sugiere el formulario como causa.
  const noFormEvidence = !store && a.accountType !== 'contactos' && !a.landing.some((l) => Boolean(l.formSeenAt));
  const crm = a.crm;
  if (crm && crm.health === 'sana' && crm.completeThrough && crm.dataFrom && crm.dataFrom <= from) {
    const until = crm.completeThrough < to ? crm.completeThrough : to;
    let paid = 0;
    let all = 0;
    for (const d of crm.days) {
      if (d.day < from || d.day > until) continue;
      paid += d.google;
      all += d.total;
    }
    if (until >= from) {
      if (paid > 0) {
        out.push(`En esos días el CRM sí recibió ${paid} lead${paid > 1 ? 's' : ''} de anuncios de Google: falla la etiqueta de conversión, no la entrega (firma a).`);
        second.push('crm');
      } else if (all > 0)
        out.push(
          store
            ? `El CRM recibió ${all} lead${all > 1 ? 's' : ''} en esos días, ninguno de anuncios: mira los UTM.`
            : `El CRM recibió ${all} lead${all > 1 ? 's' : ''} en esos días, ninguno de anuncios: mira también la entrega (hallazgo 5) y los UTM.`
        );
      else
        out.push(
          store
            ? 'El CRM tampoco recibió ningún lead en esos días.'
            : noFormEvidence
              ? 'El CRM tampoco recibió ningún lead en esos días: mira la entrega (hallazgo 5).'
              : 'El CRM tampoco recibió ningún lead en esos días: puede ser el formulario o la entrega (hallazgo 5).'
        );
    }
  } else out.push(store ? 'Sin CRM con datos al día: compara con los pedidos de la tienda para saber si es la etiqueta.' : 'Sin CRM con datos al día: no se puede saber si es la etiqueta o la entrega del lead.');
  // D1 · R9: solo evidencia elegible (tienda nunca; desconocido solo con formulario visto antes).
  const changed = store ? [] : a.landing.filter((l) => l.cost7d > 0 && l.formChangedAt && formEvidenceEligible(a, l) && l.formChangedAt.toISOString().slice(0, 10) >= addDays(from, -2));
  if (changed.length) {
    out.push(`El formulario de ${changed.length === 1 ? changed[0].urlNormalized.replace(/^https?:\/\//, '').slice(0, 60) : `${changed.length} páginas con gasto`} cambió el ${changed[0].formChangedAt!.toISOString().slice(0, 10)}: es la causa nº 1 de una medición rota (MED-16).`);
    second.push('formulario_cambiado');
  }
  // La prueba sin envío deja de ver el formulario o su destino no existe (dos comprobaciones seguidas al menos).
  const failing = store
    ? []
    : a.landing.filter((l) => l.cost7d > 0 && formEvidenceEligible(a, l) && (l.formFailures ?? 0) >= 2 && (l.formStatus === 'sin_formulario' || (l.formStatus === 'con_formulario' && (l.formSummary ?? {}).endpointOk === false)));
  if (failing.length) {
    out.push(`La prueba sin envío falla en ${failing.length === 1 ? failing[0].urlNormalized.replace(/^https?:\/\//, '').slice(0, 60) : `${failing.length} páginas con gasto`}: no encuentra el formulario o su destino no existe (MED-18).`);
    second.push('prueba_formulario');
  }
  // Mejora N3: una etiqueta de Google (contenedor GTM, Google Ads o Analytics) que llevaba 7 días en una página con gasto
  // dejó de verse en esos días (o justo antes). Se mira «a fecha de» `to`, así la repetición de 90 días también la ve.
  const lost = tagLosses(a.landing, to).filter((l) => l.goneDay >= addDays(from, -2));
  if (lost.length) {
    const l = lost[0];
    out.push(`La página ${l.url.replace(/^https?:\/\//, '').slice(0, 60)} ya no carga ${tagKindLabel(l.id)} ${l.id} desde el ${l.goneDay}${lost.length > 1 ? ` (y ${lost.length - 1} etiqueta${lost.length > 2 ? 's' : ''} más)` : ''}: si la web se ha rehecho, es la causa más probable.`);
    second.push('etiqueta_desaparecida');
  }
  return { lines: out, second };
}

/** Las líneas de evidencia de `measurementSignals` (se mantiene por compatibilidad). */
export function measurementCrossCheck(a: Pick<AccountInput, 'crm' | 'landing' | 'accountType'>, from: string, to: string): string[] {
  return measurementSignals(a, from, to).lines;
}

// --- Regla 8: ritmo de gasto -------------------------------------------------------------------------------------------

export function daysInMonth(day: string): number {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Referencia del mes: el presupuesto mensual de medios del acuerdo (`ads_goals.budget_usual`) o, sin acuerdo, la suma de
 * PRESUPUESTOS diarios (un compartido cuenta una vez) por los días del mes en que alguna de sus campañas está activa.
 */
export function monthReference(a: Pick<AccountInput, 'goal' | 'budgets' | 'campaigns' | 'today'>): { amount: number; mode: 'acuerdo' | 'presupuestos' } | null {
  // Solo el acordado con el cliente: el provisional es un supuesto calculado por la herramienta (revisor, 28 nov).
  if (a.goal?.kind === 'acordado' && a.goal.budgetUsual && a.goal.budgetUsual > 0) return { amount: a.goal.budgetUsual, mode: 'acuerdo' };
  const first = `${a.today.slice(0, 8)}01`;
  const n = daysInMonth(a.today);
  let total = 0;
  for (const b of a.budgets) {
    if (!b.amount || b.period === 'CUSTOM_PERIOD' || (b.status && b.status !== 'ENABLED')) continue;
    const camps = a.campaigns.filter((c) => c.budgetNativeId === b.nativeId && c.status === 'ENABLED');
    if (!camps.length) continue;
    let days = 0;
    for (let i = 0; i < n; i++) {
      const d = addDays(first, i);
      if (camps.some((c) => campaignActiveOn(c, d))) days++;
    }
    total += b.amount * days;
  }
  return total > 0 ? { amount: round2(total), mode: 'presupuestos' } : null;
}

/**
 * Mejora D10: gasto medio de la cuenta por día de la semana (0 = domingo) en las 4 semanas que terminan ayer, solo con
 * días completos. Un día de la semana con menos de 2 días completos usa la media de todos los días completos de esas 4
 * semanas; sin ninguno, null (la proyección vuelve a ser lineal).
 * B1 (revisión de la tanda 2): solo cuentan los días desde el primero con gasto de la ventana (una cuenta que empezó hace
 * 10 días no arrastra 18 ceros), y `shape` es la FORMA: el gasto de cada día de la semana ÷ la media de los 7 (null si la
 * media es 0). El nivel lo pone `monthPace` con los últimos días.
 */
export function weekdaySpend(a: Pick<AccountInput, 'today' | 'daily' | 'covered'>): { byWeekday: number[]; shape: number[] | null; days: number } | null {
  const sums = Array(7).fill(0) as number[];
  const counts = Array(7).fill(0) as number[];
  let total = 0;
  let days = 0;
  let firstSpend: string | null = null;
  for (let i = 28; i >= 1; i--) {
    const d = addDays(a.today, -i);
    if (a.covered.has(d) && sumCost(a.daily, d, d) > 0) {
      firstSpend = d;
      break;
    }
  }
  for (let i = 1; i <= 28; i++) {
    const d = addDays(a.today, -i);
    if (!a.covered.has(d) || (firstSpend !== null && d < firstSpend)) continue;
    const cost = sumCost(a.daily, d, d);
    const w = weekdayOf(d);
    sums[w] += cost;
    counts[w]++;
    total += cost;
    days++;
  }
  if (!days) return null;
  const all = total / days;
  const byWeekday = sums.map((s, w) => (counts[w] >= 2 ? s / counts[w] : all));
  const mean = byWeekday.reduce((x, v) => x + v, 0) / 7;
  return { byWeekday, shape: mean > 0 ? byWeekday.map((v) => v / mean) : null, days };
}

/**
 * B1: días con un cambio del importe de algún presupuesto activo de la cuenta (los compartidos, una vez), ordenados.
 * El ritmo del mes necesita saber desde cuándo el gasto refleja los presupuestos de hoy.
 */
export function accountBudgetChangeDays(a: Pick<AccountInput, 'budgets' | 'campaigns' | 'today' | 'changes'>, changeDayOf: (d: Date) => string = utcDay): string[] {
  const out: string[] = [];
  for (const b of a.budgets) {
    if (!b.amount || b.period === 'CUSTOM_PERIOD') continue;
    const ids = new Set(a.campaigns.filter((c) => c.budgetNativeId === b.nativeId && campaignActiveOn(c, a.today)).map((c) => c.nativeId));
    if (!ids.size) continue;
    out.push(...budgetChangeDays(a, b.nativeId, ids, changeDayOf));
  }
  return [...new Set(out)].sort();
}

/**
 * Ritmo del mes: gasto hasta ayer, proyección a fin de mes y su relación con la referencia. Mejora D10: los días que
 * faltan (hoy incluido) se proyectan con la FORMA de las 4 últimas semanas (un negocio que gasta menos el fin de semana no
 * se «desboca» por empezar el mes en lunes); sin esas semanas, lineal como antes.
 * B1 (revisión de la tanda 2): el NIVEL sale de los 7 últimos días completos, no de las 4 semanas: tras bajar el
 * presupuesto el día 1, lo que falta se proyecta con el gasto nuevo, no con el de antes. Si en esos 7 días cambió el
 * importe de un presupuesto, solo cuentan los días posteriores al cambio; con menos de 3, el ritmo no se afirma
 * (`pending`, con el motivo). nivel = Σ coste de esos días ÷ Σ forma de su día de la semana; resto = Σ forma × nivel.
 * Sin `changes` (Cartera los pasa cuando los tiene) no se sabe de cambios y el nivel son los 7 días.
 */
export function monthPace(
  a: Pick<AccountInput, 'goal' | 'budgets' | 'campaigns' | 'today' | 'daily' | 'covered'> & Partial<Pick<AccountInput, 'changes'>>,
  changeDayOf: (d: Date) => string = utcDay
): { spent: number; projection: number; reference: { amount: number; mode: 'acuerdo' | 'presupuestos' } | null; ratio: number | null; elapsed: number; complete: boolean; method: 'dia_semana' | 'lineal'; level: number | null; levelDays: number; lastChange: string | null; pending: string | null } {
  const first = `${a.today.slice(0, 8)}01`;
  const yesterday = addDays(a.today, -1);
  const elapsed = daysBetween(first, a.today);
  const spent = elapsed > 0 ? sumCost(a.daily, first, yesterday) : 0;
  let complete = true;
  for (let d = first; d <= yesterday; d = addDays(d, 1)) if (!a.covered.has(d)) complete = false;
  const dim = daysInMonth(a.today);
  const ws = weekdaySpend(a);
  // B1: días de nivel: los 7 últimos días completos; tras un cambio de importe en ellos, solo los posteriores.
  const changeDays = a.changes ? accountBudgetChangeDays({ ...a, changes: a.changes }, changeDayOf) : [];
  const from7 = addDays(a.today, -7);
  const lastChange = changeDays.filter((d) => d >= from7 && d <= a.today).pop() ?? null;
  const levelDays: string[] = [];
  for (let i = 7; i >= 1; i--) {
    const d = addDays(a.today, -i);
    if (a.covered.has(d) && (!lastChange || d > lastChange)) levelDays.push(d);
  }
  let pending: string | null = null;
  if (lastChange && levelDays.length < 3) pending = `cambio de presupuesto el ${lastChange}: el ritmo se recalcula con 3 días completos después del cambio`;
  let projection: number;
  let method: 'dia_semana' | 'lineal';
  let level: number | null = null;
  const shapeSum = ws?.shape ? levelDays.reduce((x, d) => x + ws.shape![weekdayOf(d)], 0) : 0;
  if (ws?.shape && levelDays.length && shapeSum > 0) {
    level = levelDays.reduce((x, d) => x + sumCost(a.daily, d, d), 0) / shapeSum;
    let rest = 0;
    for (let i = elapsed; i < dim; i++) rest += ws.shape[weekdayOf(addDays(first, i))] * level;
    projection = round2(spent + rest);
    method = 'dia_semana';
  } else {
    projection = elapsed > 0 ? round2((spent / elapsed) * dim) : 0;
    method = 'lineal';
  }
  const reference = monthReference(a);
  return { spent, projection, reference, ratio: reference && elapsed > 0 ? projection / reference.amount : null, elapsed, complete, method, level: level === null ? null : round2(level), levelDays: levelDays.length, lastChange, pending };
}

/** Mejora D10: banda del ritmo que se estrecha con el mes (±20 % hasta el día 10, ±15 % hasta el 15, ±10 % después). */
export function paceBand(dayOfMonth: number, t: Pick<Thresholds, 'ritmoBanda' | 'ritmoBandaInicio' | 'ritmoBandaMedia'>): number {
  return dayOfMonth <= 10 ? t.ritmoBandaInicio : dayOfMonth <= 15 ? t.ritmoBandaMedia : t.ritmoBanda;
}

/** Suma de los presupuestos diarios activos hoy (un compartido cuenta una vez). */
function activeDailyBudgets(a: Pick<AccountInput, 'budgets' | 'campaigns' | 'today'>): number {
  let total = 0;
  for (const b of a.budgets) {
    if (!b.amount || b.period === 'CUSTOM_PERIOD' || (b.status && b.status !== 'ENABLED')) continue;
    if (a.campaigns.some((c) => c.budgetNativeId === b.nativeId && campaignActiveOn(c, a.today))) total += b.amount;
  }
  return round2(total);
}

/**
 * Mejora D10: el presupuesto diario que haría acabar el mes en la referencia (la cifra que da Optmyzr): suma de
 * presupuestos × lo que falta de la referencia ÷ lo que falta de la proyección. Supone que el gasto sigue al presupuesto.
 */
export function recommendedDailyBudget(pace: { spent: number; projection: number; reference: { amount: number } | null }, budgetsNow: number): { kind: 'cifra'; amount: number } | { kind: 'agotado' } | null {
  if (!pace.reference || budgetsNow <= 0) return null;
  const left = pace.reference.amount - pace.spent;
  if (left <= 0) return { kind: 'agotado' };
  const projected = pace.projection - pace.spent;
  if (projected <= 0) return null;
  return { kind: 'cifra', amount: round2((budgetsNow * left) / projected) };
}

/**
 * Mejora D6: cuota perdida por presupuesto de los 7 días que terminan ayer, ponderada por las impresiones ELEGIBLES
 * (impresiones ÷ cuota), no por las conseguidas. null si Google no la da en al menos 3 de esos días.
 * Tanda 6 (Fable R5): un día con cuota «menos del 10 %» ya no se excluye (era justo el día más limitado y la pérdida salía
 * más baja en la campaña que más pierde): pesa impresiones ÷ 0,0999, sus elegibles mínimas. La pérdida resultante es un
 * suelo, que es lo que la regla necesita para confirmar.
 */
export function budgetLostShare7(a: Pick<AccountInput, 'daily' | 'today'>, ids: Set<string>): number | null {
  const from = addDays(a.today, -7);
  const to = addDays(a.today, -1);
  let elig = 0;
  let lost = 0;
  const days = new Set<string>();
  for (const d of a.daily) {
    if (d.day < from || d.day > to || !ids.has(d.campaignNativeId)) continue;
    if (d.is === null || d.is === undefined || d.budgetLost === null || d.budgetLost === undefined || d.is <= 0 || d.is > 1 || d.impressions <= 0) continue;
    const e = d.impressions / (d.is <= 0.1 ? SHARE_FLOOR : d.is);
    elig += e;
    lost += d.budgetLost * e;
    days.add(d.day);
  }
  return days.size >= 3 && elig > 0 ? lost / elig : null;
}

/** Hora (fin de la hora, 1-24) en que el gasto acumulado del día llegó al 98 % del presupuesto antes de `untilHour`; null si no llegó. */
export function exhaustedAt(a: Pick<AccountInput, 'hourly'>, day: string, ids: Set<string>, amount: number, untilHour: number, minCost: number): number | null {
  const byHour = Array(24).fill(0) as number[];
  for (const x of a.hourly) if (x.day === day && x.hour >= 0 && x.hour < 24 && ids.has(x.campaignNativeId)) byHour[x.hour] += x.cost;
  let cum = 0;
  for (let h = 0; h < Math.min(untilHour, 24); h++) {
    cum += byHour[h];
    if (cum >= amount * 0.98 && cum >= minCost) return h + 1;
  }
  return null;
}

export function rulePacing(a: AccountInput, changeDayOf: (d: Date) => string = utcDay): RuleResult {
  const findings: FindingDraft[] = [];
  const notes: string[] = [];
  const unchecked: string[] = [];
  const pace = monthPace(a, changeDayOf);
  const dayOfMonth = Number(a.today.slice(8, 10));
  if (!pace.complete) {
    const missingDays: string[] = [];
    for (let d = `${a.today.slice(0, 8)}01`; d < a.today; d = addDays(d, 1)) if (!a.covered.has(d)) missingDays.push(d);
    return { outcome: 'no_comprobado', reason: 'faltan días completos del mes en curso', findings: [], dataThrough: null, missingDays };
  }
  const band = paceBand(dayOfMonth, a.t);
  const paceKey = `ritmo:${a.accountId}:${a.today.slice(0, 7)}`;
  if ((a.health.cambios ?? 'sin_datos') !== 'sana' && dayOfMonth >= a.t.ritmoDesdeDia) {
    // Revisor de la tanda 2: sin el historial de cambios al día no se ve una bajada de presupuesto reciente y el nivel
    // mezclaría gasto viejo y nuevo (lo que B1 quería evitar). Igual que el presupuesto agotado.
    notes.push('ritmo del mes: el historial de cambios no está al día, no se mira');
    unchecked.push(paceKey);
  } else if (pace.pending && dayOfMonth >= a.t.ritmoDesdeDia) {
    // B1: tras un cambio de presupuesto con menos de 3 días completos, ni se avisa ni se resuelve a ciegas un aviso vivo.
    notes.push(pace.pending);
    unchecked.push(paceKey);
  } else if (pace.reference && pace.ratio !== null && dayOfMonth >= a.t.ritmoDesdeDia) {
    const over = pace.ratio > 1 + band;
    const under = pace.ratio < 1 - band;
    // Sin acuerdo, la suma de presupuestos es un techo, no un objetivo: solo se avisa de pasarse (desviación justificada en
    // el documento de sesión; con acuerdo de negocio, en los dos sentidos como dice PRO-07).
    if (over || (under && pace.reference.mode === 'acuerdo')) {
      const budgetsNow = activeDailyBudgets(a);
      const rec = recommendedDailyBudget(pace, budgetsNow);
      findings.push(
        draft({
          kind: 'ritmo_gasto',
          scope: 'cuenta',
          campaignNativeId: null,
          causeKey: paceKey,
          channel: 'parte',
          severity: 'media',
          title: `${a.name}: el mes acabará en ${money(pace.projection, a.currency)} (${over ? '+' : ''}${Math.round((pace.ratio - 1) * 100)} % frente a ${pace.reference.mode === 'acuerdo' ? 'lo acordado' : 'la suma de presupuestos'})`,
          lines: [
            `Gastado hasta ayer: ${money(pace.spent, a.currency)} en ${pace.elapsed} días.`,
            pace.method === 'dia_semana'
              ? `Lo que falta del mes se proyecta con el gasto medio de ${pace.lastChange ? `los ${pace.levelDays} días desde el cambio de presupuesto del ${pace.lastChange}` : `los últimos ${pace.levelDays} días`}, repartido según cada día de la semana de las 4 últimas semanas.`
              : 'Proyección lineal (aún no hay 4 semanas de días completos).',
            `${pace.reference.mode === 'acuerdo' ? 'Presupuesto mensual del acuerdo' : 'Suma de presupuestos diarios por los días activos del mes'}: ${money(pace.reference.amount, a.currency)}.`,
            ...(rec?.kind === 'cifra'
              ? [`Para acabar el mes en ${money(pace.reference.amount, a.currency)}, la suma de presupuestos diarios debería pasar de ${money(budgetsNow, a.currency)} a unos ${money(rec.amount, a.currency)} (supone que el gasto sigue al presupuesto; en campañas que no lo agotan, cambiarlo mueve menos).`]
              : rec?.kind === 'agotado'
                ? [`Ya se ha gastado ${money(pace.spent, a.currency)} de ${money(pace.reference.amount, a.currency)}: lo del mes está gastado.`]
                : []),
            `Banda de hoy: ±${Math.round(band * 100)} % (se estrecha con el mes: ±${Math.round(a.t.ritmoBandaInicio * 100)} % hasta el día 10, ±${Math.round(a.t.ritmoBandaMedia * 100)} % hasta el 15 y ±${Math.round(a.t.ritmoBanda * 100)} % después).`
          ],
          data: { projection: pace.projection, reference: pace.reference, ratio: round2(pace.ratio), band, method: pace.method, level: pace.level, levelDays: pace.levelDays, lastChange: pace.lastChange, budgetsNow, recommendedDaily: rec?.kind === 'cifra' ? rec.amount : null },
          exposure: round2(Math.abs(pace.projection - pace.reference.amount))
        })
      );
    }
  } else if (dayOfMonth < a.t.ritmoDesdeDia) notes.push(`antes del día ${a.t.ritmoDesdeDia} solo se mira el presupuesto agotado`);
  else if (!pace.reference) notes.push('sin presupuesto de referencia');

  // Presupuesto agotado antes de las 14:00 (por presupuesto; los compartidos, con todas sus campañas). Mejora D6: llegar al
  // presupuesto a mediodía no prueba que la campaña se pare (Google puede gastar hasta el doble) y un día no es un patrón.
  // Hace falta (a) que pase en `agotadoMinDias` de los últimos 7 días con latido guardado, y (b) una confirmación: cuota
  // perdida por presupuesto de 7 días ≥ 10 %, o impresiones de la tarde por debajo del 40 % de las de sus semanas de
  // referencia. Con maximizar conversiones sin objetivo, estar limitada es el diseño: «para que lo sepas».
  const H = a.t.agotadoHora;
  const from7 = addDays(a.today, -6);
  for (const b of a.budgets) {
    if (!b.amount || b.period === 'CUSTOM_PERIOD') continue;
    const camps = a.campaigns.filter((c) => c.budgetNativeId === b.nativeId && campaignActiveOn(c, a.today));
    if (!camps.length) continue;
    const ids = new Set(camps.map((c) => c.nativeId));
    const key = `agotado:${a.accountId}:${b.nativeId}`;
    const label = camps.length === 1 ? cname(camps[0], camps[0].nativeId) : `${camps.length} campañas con presupuesto compartido`;
    if ((a.health.cambios ?? 'sin_datos') !== 'sana') {
      notes.push(`${label}: el historial de cambios no está al día, no se mira el presupuesto agotado`);
      unchecked.push(key);
      continue;
    }
    // Tras un cambio del importe, solo cuentan los días siguientes (antes el presupuesto era otro).
    const lastChange = budgetChangeDays(a, b.nativeId, ids, changeDayOf).filter((d) => d >= from7).pop() ?? null;
    const hits: { day: string; hour: number }[] = [];
    let unknown = 0;
    for (let i = 6; i >= 0; i--) {
      const d = addDays(a.today, -i);
      if (lastChange && d <= lastChange) continue;
      if (d === a.today ? a.hourlyThrough === null : !a.hourlyDays.has(d)) {
        unknown++;
        continue;
      }
      const until = d === a.today ? Math.min(a.hourlyThrough! + 1, H) : H;
      const hour = exhaustedAt(a, d, ids, b.amount, until, a.t.sueloMoneda);
      if (hour !== null) hits.push({ day: d, hour });
    }
    if (hits.length < a.t.agotadoMinDias) {
      // Con días sin latido que podrían completar el patrón, no se resuelve a ciegas un aviso vivo (revisor, 29 nov).
      if (hits.length + unknown >= a.t.agotadoMinDias && hits.length > 0) {
        notes.push(`${label}: presupuesto agotado ${hits.length} de 7 días y ${unknown} sin latido guardado`);
        unchecked.push(key);
      }
      continue;
    }
    // Confirmaciones.
    const lost = budgetLostShare7(a, ids);
    const pmHours = Array.from({ length: Math.max(0, 20 - H) }, (_, i) => H + i);
    let pm = 0;
    let pmRef = 0;
    for (const h of hits) {
      // Límite conocido (revisor, 29 nov): de un día pasado no se guarda hasta qué hora llegó el latido, y un día agotado
      // tampoco tiene filas por la tarde (sin impresiones no hay fila); un latido cortado a mediodía contaría como tarde baja.
      if (!pmHours.length || (h.day === a.today && (a.hourlyThrough ?? -1) < 19)) continue;
      const refs = refWeeks(a, h.day);
      if (!refs.length) continue;
      pm += [...ids].reduce((s, id) => s + hourSum(a.hourly, h.day, pmHours, id, 'impressions'), 0);
      pmRef += [...ids].reduce((s, id) => s + refs.reduce((x, r) => x + hourSum(a.hourly, r, pmHours, id, 'impressions'), 0) / refs.length, 0);
    }
    const pmKnown = pmRef >= a.t.paradaMinImpresiones;
    const byLost = lost !== null && lost >= a.t.agotadoCuotaPerdida;
    const byPm = pmKnown && pm < a.t.agotadoTardePct * pmRef;
    if (!byLost && !byPm) {
      if (lost === null && !pmKnown) {
        notes.push(`${label}: presupuesto agotado ${hits.length} de 7 días, sin cuota ni horas de referencia para confirmarlo`);
        unchecked.push(key);
      }
      continue;
    }
    const design = camps.every((c) => /MAXIMIZE_CONVERSION/.test(c.biddingStrategyType ?? '') && c.hasTarget === false);
    const last = hits[hits.length - 1];
    const hh = (n: number) => `${String(n).padStart(2, '0')}:00`;
    findings.push(
      draft({
        kind: 'ritmo_gasto',
        scope: camps.length === 1 ? 'campana' : 'cuenta',
        campaignNativeId: camps.length === 1 ? camps[0].nativeId : null,
        causeKey: key,
        channel: 'parte',
        severity: design ? 'baja' : 'media',
        fyi: design,
        title: design ? `${label}: limitada por presupuesto por diseño (lo agota antes de las ${H}:00 ${hits.length} de 7 días)` : `Presupuesto agotado antes de las ${H}:00 ${hits.length} de los últimos 7 días: ${label}`,
        lines: [
          `${last.day === a.today ? 'Hoy' : `El ${last.day}`} alcanzó su presupuesto a las ${hh(last.hour)}; en los últimos 7 días ha pasado ${hits.length} veces (${hits.map((h) => `${h.day} a las ${hh(h.hour)}`).join(', ')}).`,
          ...(lost !== null ? [`Cuota de impresiones perdida por presupuesto en 7 días: ${Math.round(lost * 100)} %.`] : []),
          ...(pmKnown ? [`De ${H}:00 a 20:00, esos días tuvo ${Math.round(pm)} impresiones frente a unas ${Math.round(pmRef)} de sus semanas de referencia.`] : []),
          design
            ? `Limitada por presupuesto por diseño (maximizar conversiones sin objetivo de CPA ni de ROAS): solo importa si el ${a.accountType === 'tienda' ? 'coste por venta' : 'CPL'} está dentro del máximo.`
            : `Presupuesto de ${money(b.amount, a.currency)} al día. Valora subirlo o repartirlo: Google puede seguir gastando algo por la tarde, pero sale menos.`
        ],
        data: { budgetId: b.nativeId, amount: b.amount, hits, budgetLost: lost === null ? null : round2(lost), afternoon: pmKnown ? { impressions: Math.round(pm), reference: Math.round(pmRef) } : null, byDesign: design },
        exposure: null
      })
    );
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: notes.length ? notes.join('; ') : null, findings, dataThrough: addDays(a.today, -1), uncheckedCauses: unchecked };
}

// --- Regla 6: algo pausado que aportaba leads (PRO-13) -----------------------------------------------------------------

function pausedEvent(changes: ChangeIn[], campaignNativeId: string): ChangeIn | null {
  return (
    changes
      .filter((ch) => ch.campaignNativeId === campaignNativeId && ch.resourceType === 'CAMPAIGN' && ch.changedFields.some((f) => /(^|\.)status$/.test(f)))
      .filter((ch) => {
        const nv = ch.newValue as { campaign?: { status?: string } } | null;
        return !nv?.campaign?.status || nv.campaign.status === 'PAUSED';
      })
      .sort((x, y) => y.changeAt.getTime() - x.changeAt.getTime())[0] ?? null
  );
}

export function rulePausedContributor(a: AccountInput, changeDayOf: (d: Date) => string): RuleResult {
  const findings: FindingDraft[] = [];
  const notes: string[] = [];
  const unchecked: string[] = [];
  for (const c of a.campaigns) {
    const ended = c.status === 'ENABLED' && c.endDate && c.endDate < a.today;
    if (c.status !== 'PAUSED' && !ended) continue;
    let pauseDay: string | null = null;
    let who = 'desconocido';
    let actor = 'desconocido';
    const ev = c.status === 'PAUSED' ? pausedEvent(a.changes, c.nativeId) : null;
    if (ended) {
      pauseDay = addDays(c.endDate!, 1);
      who = 'su fecha de fin';
      actor = 'fecha_fin';
    } else if (ev) {
      pauseDay = changeDayOf(ev.changeAt);
      who = ev.userEmail || (ev.actorClass === 'google' ? 'Google' : ev.actorClass);
      actor = ev.actorClass;
    } else {
      const last = a.daily.filter((d) => d.campaignNativeId === c.nativeId && d.impressions > 0).map((d) => d.day).sort().pop();
      if (last) pauseDay = addDays(last, 1);
    }
    if (!pauseDay) continue;
    const paused = daysBetween(pauseDay, a.today);
    if (paused < a.t.pausadoDias || paused > 30) continue;
    const from = addDays(pauseDay, -60);
    const to = addDays(pauseDay, -1);
    let coveredDays = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) if (a.covered.has(d)) coveredDays++;
    if (coveredDays < 55) {
      notes.push(`${c.name ?? c.nativeId}: faltan días de los 60 previos a la pausa`);
      unchecked.push(`pausado:${a.accountId}:${c.nativeId}`);
      continue;
    }
    let mine = 0;
    let all = 0;
    for (const d of a.daily) {
      if (d.day < from || d.day > to) continue;
      all += d.conversions;
      if (d.campaignNativeId === c.nativeId) mine += d.conversions;
    }
    if (all < 5 || mine / all <= a.t.pausadoPct) continue;
    const ours = actor === 'agencia';
    findings.push(
      draft({
        kind: 'pausado_aportaba',
        scope: 'campana',
        campaignNativeId: c.nativeId,
        causeKey: `pausado:${a.accountId}:${c.nativeId}`,
        channel: 'parte',
        severity: ours ? 'baja' : 'media',
        fyi: ours,
        title: `${cname(c, c.nativeId)} lleva ${paused} días ${ended ? 'terminada' : 'pausada'} y aportaba el ${Math.round((mine / all) * 100)} % de ${a.accountType === 'tienda' ? 'las ventas' : 'los leads'}`,
        lines: [`${ended ? 'Terminó' : 'Pausada'} el ${pauseDay}${ended ? ' (fecha de fin)' : ` por ${who}`}.`, `En los 60 días anteriores: ${mine.toFixed(0)} de ${all.toFixed(0)} conversiones de la cuenta.`, ours ? 'La pausó la agencia: es solo para que lo sepas.' : 'Si no fue a propósito, valora reactivarla.'],
        data: { pauseDay, who, actor, share: round2(mine / all) },
        exposure: null
      })
    );
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: notes.length ? notes.join('; ') : null, findings, dataThrough: addDays(a.today, -1), uncheckedCauses: unchecked };
}

// --- Regla 11: cambio ajeno en algo con gasto (PRO-08) -----------------------------------------------------------------

/** Campos genéricos: solo se buscan en el recurso cambiado (raíz o su envoltorio), nunca en un sub-recurso anidado. */
const GENERIC_CHANGE_KEYS = new Set(['status', 'name', 'startdate', 'enddate', 'text']);

/** Hoja de un recurso del historial cuyo nombre (sin guiones bajos ni mayúsculas) coincide con `key`. */
function changeLeaf(v: unknown, key: string, depth = 0): unknown {
  const maxDepth = GENERIC_CHANGE_KEYS.has(key) ? 1 : 6;
  if (!v || typeof v !== 'object' || Array.isArray(v) || depth > maxDepth) return undefined;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k.replace(/_/g, '').toLowerCase() === key && (x === null || typeof x !== 'object')) return x;
  }
  for (const x of Object.values(v as Record<string, unknown>)) {
    const inner = changeLeaf(x, key, depth + 1);
    if (inner !== undefined) return inner;
  }
  return undefined;
}

/** Valor legible de una hoja: micros a moneda, ROAS a %, estados en castellano. null si no se puede decir bien. */
function changeValueText(key: string, v: unknown, currency: string | null): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (key.endsWith('micros')) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
    return Number.isFinite(n) ? moneyEs(n / 1e6, currency) : null;
  }
  if (key === 'targetroas') {
    const n = Number(v);
    return Number.isFinite(n) ? `${Math.round(n * 100)} %` : null;
  }
  if (key === 'status') return typeof v === 'string' ? (CHANGE_STATUS[v.toUpperCase()] ?? null) : null;
  if (key === 'startdate' || key === 'enddate' || key === 'name') return typeof v === 'string' ? v : null;
  return null;
}

/**
 * H-07 (pruebas de usabilidad del 11 dic): una línea del cambio ajeno en castellano, con el valor anterior y el nuevo
 * cuando Google los da: «24 nov · Cambio en presupuesto en «Marca»: presupuesto diario 30 € → 45 €». Nunca deja el
 * identificador de la API a secas: un campo que no está en la tabla sale como «otro ajuste».
 */
export function foreignChangeLine(ch: ChangeIn, day: string, campaignName: string | null, currency: string | null): string {
  // Sustantivo de la operación delante (sin concordancia de género) y el tipo del glosario; lo desconocido, genérico.
  // Tanda 2: el mismo rótulo que el resto del historial (`changeLabel`: «Cambio en presupuesto», «Alta de anuncio»).
  const head = `${dayEs(day)} · ${changeLabel(ch.resourceType, ch.operation)}${campaignName ? ` en ${campaignName}` : ''}`;
  const isBudget = (ch.resourceType ?? '').toUpperCase() === 'CAMPAIGN_BUDGET';
  const fields = ch.changedFields.length ? ch.changedFields : isBudget && (ch.operation ?? '').toUpperCase() === 'UPDATE' ? ['amount_micros'] : [];
  const parts: string[] = [];
  let unknown = 0;
  for (const f of fields) {
    const key = changeFieldKey(f);
    const name = changeFieldLabel(f);
    if (!name) {
      unknown++;
      continue;
    }
    const before = changeValueText(key, changeLeaf(ch.oldValue, key), currency);
    const after = changeValueText(key, changeLeaf(ch.newValue, key), currency);
    let text: string;
    if (before && after) text = before === after ? name : `${name} ${before} → ${after}`;
    else if (after) text = `${name}, ahora ${after}`;
    else if (key === 'amountmicros') text = 'cambió el presupuesto (Google no da la cifra)';
    else text = name;
    if (!parts.includes(text)) parts.push(text);
  }
  if (unknown) parts.push(unknown === 1 ? 'otro ajuste' : `otros ${unknown} ajustes`);
  const shown = parts.slice(0, 3);
  const more = parts.length - shown.length;
  return `${head}${shown.length ? `: ${shown.join('; ')}${more > 0 ? ` y ${more} más` : ''}` : ''}`;
}

export function ruleForeignChange(a: AccountInput, changeDayOf: (d: Date) => string): RuleResult {
  const since = new Date(a.now.getTime() - a.t.cambioDias * 86_400_000);
  const cost14 = costByCampaign(a.daily, a.today, 14);
  const accountCost = [...cost14.values()].reduce((s, v) => s + v, 0);
  const byId = new Map(a.campaigns.map((c) => [c.nativeId, c]));
  const groups = new Map<string, ChangeIn[]>();
  for (const ch of a.changes) {
    if (ch.changeAt < since) continue;
    // D11 (lote 5B): también los de autor desconocido (sin correo ni `client_type` de Google), con su propio título.
    if (ch.actorClass !== 'cliente' && ch.actorClass !== 'google' && ch.actorClass !== 'desconocido') continue;
    const spent = ch.campaignNativeId ? (cost14.get(ch.campaignNativeId) ?? 0) : accountCost;
    if (spent <= 0) continue;
    const key = ch.actorClass === 'google' ? 'google' : ch.actorClass === 'desconocido' ? 'desconocido' : (ch.userEmail ?? 'cliente').toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), ch]);
  }
  const findings: FindingDraft[] = [];
  for (const [key, list] of groups) {
    list.sort((x, y) => y.changeAt.getTime() - x.changeAt.getTime());
    const perDay = new Map<string, number>();
    for (const ch of list) perDay.set(changeDayOf(ch.changeAt), (perDay.get(changeDayOf(ch.changeAt)) ?? 0) + 1);
    const burst = Math.max(...perDay.values()) >= 10;
    const google = key === 'google';
    const unknown = key === 'desconocido';
    const older = a.changes.some((ch) => ch.changeAt < since && (google || unknown ? ch.actorClass === key : (ch.userEmail ?? '').toLowerCase() === key));
    const n = `${list.length} cosa${list.length > 1 ? 's' : ''}`;
    const camps = [...new Set(list.map((ch) => ch.campaignNativeId).filter((x): x is string => Boolean(x)))];
    findings.push(
      draft({
        kind: 'cambio_ajeno',
        scope: 'cuenta',
        campaignNativeId: camps.length === 1 ? camps[0] : null,
        causeKey: `cambio:${a.accountId}:${key}`.slice(0, 300),
        channel: 'parte',
        severity: 'media',
        title: google ? `Google cambió ${n} en ${a.name} (recomendaciones aplicadas solas)` : unknown ? `Cambio de autor desconocido en ${a.name}: ${n}` : `${key} (cliente) cambió ${n} en ${a.name}`,
        lines: [
          ...list.slice(0, 6).map((ch) => foreignChangeLine(ch, changeDayOf(ch.changeAt), ch.campaignNativeId ? cname(byId.get(ch.campaignNativeId), ch.campaignNativeId) : null, a.currency)),
          ...(list.length > 6 ? [`…y ${list.length - 6} más.`] : []),
          ...(burst ? ['Ráfaga: 10 o más cambios en un mismo día.'] : []),
          ...(unknown ? ['Google no dice quién lo hizo (sin correo): puede ser alguien desde Editor, desde la interfaz con un usuario que la MCC no ve, o Google. No se le atribuye a nadie.'] : []),
          ...(!google && !unknown && !older ? ['Usuario nuevo: no aparece en el historial anterior.'] : []),
          // Paso 3 (EST-06): lo que este autor deshizo de la auditoría de higiene va aquí como evidencia, no como aviso aparte.
          ...(a.auditRegressions ?? []).filter((r) => r.actor === key && r.at >= since).map((r) => `Deshace una corrección de la auditoría de higiene: «${r.title}» volvió a fallar.`),
          google ? 'Revisa si encajan con la estrategia; si no, desactiva la aplicación automática de recomendaciones.' : unknown ? 'Abre el historial de cambios en Google Ads para ver quién fue; si fue alguien de la agencia, añade su correo en Ajustes.' : 'Pregunta al cliente qué buscaba antes de deshacer nada.'
        ],
        data: { actor: key, changes: list.length, burst, newUser: !google && !unknown && !older, auditRegressions: (a.auditRegressions ?? []).filter((r) => r.actor === key && r.at >= since).map((r) => r.control) },
        exposure: null
      })
    );
  }
  return { outcome: findings.length ? 'hallazgo' : 'ok', reason: null, findings, dataThrough: a.today };
}

// --- Registro de reglas -----------------------------------------------------------------------------------------------

export function ruleDefs(changeDayOf: (d: Date) => string): RuleDef[] {
  return [
    { kind: 'cuenta_no_sirve', sources: ['estructura', 'latido'], windowDays: 0, cadence: 'horaria', run: ruleAccountCannotServe },
    { kind: 'campana_parada_desbocada', sources: ['estructura', 'latido', 'metricas'], windowDays: 8, cadence: 'horaria', run: (x) => ruleCampaignStoppedOrRunaway(x, changeDayOf) },
    { kind: 'landing_caida', sources: ['landing', 'estructura'], windowDays: 0, cadence: 'horaria', run: ruleLandingDown },
    { kind: 'rechazo_con_gasto', sources: ['estructura', 'metricas'], windowDays: 14, cadence: 'horaria', run: ruleDisapprovedWithSpend },
    { kind: 'medicion_rota', sources: ['metricas', 'estructura'], windowDays: 0, cadence: 'diaria', run: ruleMeasurementBroken },
    { kind: 'ritmo_gasto', sources: ['metricas', 'estructura'], windowDays: 0, cadence: 'diaria', run: (x) => rulePacing(x, changeDayOf) },
    { kind: 'pausado_aportaba', sources: ['cambios', 'metricas', 'estructura'], windowDays: 0, cadence: 'diaria', run: (x) => rulePausedContributor(x, changeDayOf) },
    { kind: 'cambio_ajeno', sources: ['cambios', 'metricas'], windowDays: 14, cadence: 'diaria', run: (x) => ruleForeignChange(x, changeDayOf) }
  ];
}

/** Evalúa una regla con su comprobación previa. La 15 no tiene comprobación previa: es la que mira las fuentes. */
export function runRule(def: RuleDef, a: AccountInput): RuleResult {
  const g = gateRule(def, a.health, a.covered, a.today);
  if (!g.ok) return { outcome: 'no_comprobado', reason: g.reason, findings: [], dataThrough: null, ...(g.missingDays ? { missingDays: g.missingDays } : {}) };
  return applyBiddingContext(def.run(a), a);
}

// --- Mejora G3: estado de Smart Bidding en los hallazgos estadísticos ----------------------------------------------------

/** Días como mucho desde el último estado guardado para darlo por actual. */
export const BIDDING_FRESH_DAYS = 3;
/** Parte de los clics de 7 días en campañas con la puja «aprendiendo» (21 días o menos) para rebajar uno de cuenta. */
export const BIDDING_ACCOUNT_SHARE = 0.5;
/** Tanda 3 (G3-3): con más días seguidos aprendiendo ya no se rebaja: eso es el problema en sí (PUJ-01). */
export const BIDDING_LEARNING_MAX_DAYS = 21;
/** Por debajo de esta parte ni se menciona en uno de cuenta. */
export const BIDDING_MENTION_SHARE = 0.1;
/**
 * Hallazgos estadísticos (comparan lo visto con lo esperado por la historia): mientras la puja aprende o está limitada,
 * la historia predice peor. De campaña: desbocada (4; la parada es un cero duro). De cuenta: medición (12), llamadas (7) y ritmo (8).
 * El lanzamiento (14) no entra: una campaña nueva siempre está aprendiendo y la regla ya lo sabe. La caída de leads (13)
 * tampoco: el diagnóstico ya pesa Smart Bidding como causa.
 */
const BIDDING_CAMPAIGN_KINDS = new Set<FindingKind>(['campana_parada_desbocada']);
const BIDDING_ACCOUNT_KINDS = new Set<FindingKind>(['medicion_rota', 'llamadas', 'ritmo_gasto']);
/**
 * Revisor de la tanda 2: causas que comparan el gasto con el PRESUPUESTO (aritmética, no historia): que la puja aprenda no
 * las hace menos ciertas. Se menciona el estado de la puja, pero no se rebaja: el día por encima de 2,1 × el presupuesto,
 * el mes por encima de lo que permite y el presupuesto agotado antes de la hora, de cualquier ámbito.
 */
const BIDDING_BUDGET_MATH = /^(desbocadadia|desbocadames|agotado):/;
/**
 * Tanda 3 (G3-1, G3-2 y G3-3 de la revisión experta de la tanda 2): solo rebaja la puja «aprendiendo» de 21 días o
 * menos. «Limitada» puede ser crónica en cuentas pequeñas (dejaría todo en «media» para siempre) y «mal configurada» hace
 * el aviso más grave, no menos: se mencionan sin rebajar. Más de 21 días aprendiendo ya es el problema (PUJ-01).
 */
export const biddingLowers = (s: BiddingSummary) => s.kind === 'aprendiendo' && s.learningDays <= BIDDING_LEARNING_MAX_DAYS;

/** Estados actuales (de los últimos días) que mueven los datos, por campaña. */
export function currentBidding(a: Pick<AccountInput, 'bidding' | 'today'>): Map<string, BiddingSummary> {
  const out = new Map<string, BiddingSummary>();
  if (!a.bidding?.length) return out;
  const fresh = addDays(a.today, -BIDDING_FRESH_DAYS);
  for (const [id, s] of summarizeBidding(a.bidding)) if (s.kind && s.last.day >= fresh) out.set(id, s);
  return out;
}

function biddingLine(s: BiddingSummary, name: string): string {
  const days = s.kind === 'aprendiendo' && s.learningDays > 1 ? ` (${s.learningDays} días)` : '';
  const why =
    s.kind === 'aprendiendo'
      ? 'mientras aprende, el volumen y el gasto se mueven más de lo normal sin que nada esté roto'
      : s.kind === 'limitada'
        ? 'con la estrategia limitada, sus datos son más ruidosos que su historia'
        : 'la estrategia no puja como debería: arréglala antes de sacar conclusiones de sus datos';
  return `Smart Bidding de ${name}: ${biddingStatusText(s.last.biddingStatus)} desde el ${s.since}${days}; ${why}.`;
}

/**
 * Mejora G3 (PUJ-01): con la puja aprendiendo, limitada o mal configurada, la evidencia de los hallazgos estadísticos
 * de esa campaña lo dice. Tanda 3: la confianza solo baja a «media» con «aprendiendo» de 21 días o menos (`biddingLowers`);
 * el ritmo del mes (aritmética de gasto contra presupuesto, como el día y el mes desbocados) solo lo menciona. Uno de
 * cuenta solo baja si las campañas que aprenden llevan al menos la mitad de los clics de 7 días (si llevan menos, o si el
 * estado es otro, solo se menciona). Excepción: una medición rota con la puja aprendiendo porque cambiaron las conversiones
 * no baja: ese cambio la refuerza. No cambia el título, la gravedad ni el canal.
 */
export function applyBiddingContext(r: RuleResult, a: AccountInput): RuleResult {
  if (!r.findings.length) return r;
  const ctx = currentBidding(a);
  if (!ctx.size) return r;
  const camp = (id: string) => cname(a.campaigns.find((c) => c.nativeId === id), id);
  const from = addDays(a.today, -7);
  const clicks = new Map<string, number>();
  let total = 0;
  for (const d of a.daily) {
    if (d.day < from || d.day >= a.today) continue;
    clicks.set(d.campaignNativeId, (clicks.get(d.campaignNativeId) ?? 0) + d.clicks);
    total += d.clicks;
  }
  const lower = (d: FindingDraft, states: BiddingSummary[], lines: string[], share: number | null, lowerShare: number | null): FindingDraft => {
    // Una medición rota con la puja aprendiendo por un cambio de conversiones, o limitada por pocos datos (consecuencia
    // típica de que las conversiones se cayeron), no baja: sería un razonamiento circular (revisor).
    const reinforce = d.kind === 'medicion_rota' && states.every((s) => learnsFromConversionChange(s.last.biddingStatus) || /LIMITED_BY_DATA/.test(s.last.biddingStatus ?? ''));
    // G3-1 (tanda 3): el ritmo del mes también es aritmética de gasto contra presupuesto.
    const budgetMath = BIDDING_BUDGET_MATH.test(d.causeKey) || d.kind === 'ritmo_gasto';
    // G3-2 y G3-3: solo rebaja «aprendiendo» de 21 días o menos (de campaña: la suya; de cuenta: su parte de los clics).
    const learning = states.filter(biddingLowers);
    const enough = share === null ? learning.length > 0 : (lowerShare ?? 0) >= BIDDING_ACCOUNT_SHARE;
    const lowered = !reinforce && !budgetMath && d.confidence === 'alta' && enough;
    const longLearning = states.some((s) => s.kind === 'aprendiendo' && s.learningDays > BIDDING_LEARNING_MAX_DAYS);
    const tail = reinforce
      ? 'Ese estado de la puja es más bien una consecuencia o un cambio de la medición: refuerza este aviso, no lo rebaja.'
      : budgetMath
        ? 'Este aviso compara el gasto con el presupuesto: el estado de la puja no lo hace menos cierto.'
        : lowered
          ? 'Por eso la confianza de este aviso baja a media.'
          : !learning.length && longLearning
            ? `Lleva más de ${BIDDING_LEARNING_MAX_DAYS} días aprendiendo: eso ya es un problema en sí (le faltan conversiones o se tocó demasiado), no una razón para fiarse menos de este aviso.`
            : !learning.length && states.some((s) => s.kind === 'limitada' || s.kind === 'mal_configurada')
              ? 'Una puja limitada o mal configurada no hace este aviso menos cierto: se menciona, pero la confianza no baja.'
              : '';
    return {
      ...d,
      confidence: lowered ? 'media' : d.confidence,
      lines: [...d.lines, ...lines, ...(tail ? [tail] : [])],
      data: { ...d.data, bidding: states.map((s) => ({ campaign: s.campaign, status: s.last.biddingStatus, kind: s.kind, since: s.since, learningDays: s.learningDays })), biddingShare: share === null ? null : round2(share), biddingLearningShare: lowerShare === null ? null : round2(lowerShare), biddingLowered: lowered }
    };
  };
  const findings = r.findings.map((d) => {
    // De la regla 4 solo la desbocada (gasto frente a lo típico): una campaña parada es un cero duro, no una comparación.
    // Revisor de la tanda 2: `desbocada:` (la del latido) se rebaja; `desbocadadia:`/`desbocadames:` comparan con el
    // presupuesto y solo se mencionan (`BIDDING_BUDGET_MATH`, dentro de `lower`).
    if (BIDDING_CAMPAIGN_KINDS.has(d.kind) && d.scope === 'campana' && d.campaignNativeId && /^desbocada(dia|mes)?:/.test(d.causeKey)) {
      const s = ctx.get(d.campaignNativeId);
      return s ? lower(d, [s], [biddingLine(s, camp(s.campaign))], null, null) : d;
    }
    if (BIDDING_ACCOUNT_KINDS.has(d.kind) && d.scope === 'cuenta' && total > 0) {
      const states = [...ctx.values()].filter((s) => (clicks.get(s.campaign) ?? 0) > 0);
      const share = states.reduce((x, s) => x + (clicks.get(s.campaign) ?? 0), 0) / total;
      if (!states.length || share < BIDDING_MENTION_SHARE) return d;
      const lowerShare = states.filter(biddingLowers).reduce((x, s) => x + (clicks.get(s.campaign) ?? 0), 0) / total;
      const lines = [`Campañas con la puja en un estado que mueve los datos: ${Math.round(share * 100)} % de los clics de 7 días.`, ...states.slice(0, 3).map((s) => biddingLine(s, camp(s.campaign)))];
      return lower(d, states, lines, share, lowerShare);
    }
    return d;
  });
  return { ...r, findings };
}

/**
 * Precedencia (§6.2): un hallazgo de rango inferior no se emite sobre la misma cuenta (si el superior es de cuenta o de
 * agencia) o la misma campaña mientras haya uno superior. Devuelve los que se emiten y, aparte, los que quedan como
 * evidencia del superior.
 *
 * La cuenta sin conversiones, cuando avisa (`silence` e interrupción), va por delante de «el lead no llega» (ya dice lo que
 * recibió el CRM) y solo la tapan una fuente caída o una cuenta que no sirve: lo demás de la cuenta (una página caída) no
 * avisa por Telegram, así que va dentro como causa probable. Si se queda en el panel, tiene el rango normal de la medición.
 */
export type HigherOpen = { kind: FindingKind; scope: string; campaignNativeId: string | null; causeKey: string; channel?: string; title?: string; data?: Record<string, unknown> };
const isAlertingSilence = (h: Pick<HigherOpen, 'data' | 'channel'>) => h.data?.silence === true && h.channel === 'interrupcion';
export function applyPrecedence(drafts: FindingDraft[], openHigher: HigherOpen[] = []): { emit: FindingDraft[]; suppressed: { draft: FindingDraft; by: string }[] } {
  const rank = (h: HigherOpen) => (isAlertingSilence(h) ? PRECEDENCE.lead_no_llega - 0.1 : PRECEDENCE[h.kind]);
  const all: HigherOpen[] = [...drafts, ...openHigher];
  const emit: FindingDraft[] = [];
  const suppressed: { draft: FindingDraft; by: string }[] = [];
  for (const d of drafts) {
    const higher = all.filter((h) => rank(h) < rank(d) && (h.scope !== 'campana' || (d.campaignNativeId !== null && h.campaignNativeId === d.campaignNativeId)));
    const alerting = isAlertingSilence(d);
    const by = alerting ? higher.find((h) => PRECEDENCE[h.kind] <= PRECEDENCE.cuenta_no_sirve) : higher[0];
    if (by) suppressed.push({ draft: d, by: by.causeKey });
    // Segunda línea: el mensaje de Telegram lleva solo las cuatro primeras.
    else if (alerting && higher.length) emit.push({ ...d, lines: [...d.lines.slice(0, 1), ...higher.filter((h) => h.title).slice(0, 2).map((h) => `Causa probable: ${h.title}.`), ...d.lines.slice(1)] });
    else emit.push(d);
  }
  return { emit, suppressed };
}

// --- Tope de atención y horario (7.3) ----------------------------------------------------------------------------------

export type Rankable = { id: string; severity: string; fyi: boolean; exposure: number | null; firstSeenAt: Date };
const SEV: Record<string, number> = { alta: 0, media: 1, baja: 2 };

/** Orden del parte: gravedad, dinero expuesto y antigüedad. */
export function rankFindings<T extends Rankable>(list: T[]): T[] {
  return [...list].sort((x, y) => (SEV[x.severity] ?? 1) - (SEV[y.severity] ?? 1) || (y.exposure ?? 0) - (x.exposure ?? 0) || x.firstSeenAt.getTime() - y.firstSeenAt.getTime());
}

/** Parte de la mañana: 5 con decisión + 3 «para que lo sepas»; el resto, «N más por debajo del corte». */
export function morningCut<T extends Rankable>(list: T[], decisions = 5, fyi = 3): { decisions: T[]; fyi: T[]; below: T[] } {
  const ranked = rankFindings(list);
  const dec = ranked.filter((f) => !f.fyi);
  const info = ranked.filter((f) => f.fyi);
  return { decisions: dec.slice(0, decisions), fyi: info.slice(0, fyi), below: [...dec.slice(decisions), ...info.slice(fyi)] };
}

/** «09:00-19:00» → minutos [desde, hasta). Mal formado → el de partida. */
export function parseAlertHours(v: string | null | undefined): { from: number; to: number } {
  const m = String(v ?? '').match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
  if (!m) return { from: 9 * 60, to: 19 * 60 };
  const from = Number(m[1]) * 60 + Number(m[2]);
  const to = Number(m[3]) * 60 + Number(m[4]);
  return from < to && to <= 24 * 60 ? { from, to } : { from: 9 * 60, to: 19 * 60 };
}

/** «1,2,3,4,5» → días ISO (1 = lunes … 7 = domingo). */
export function parseAlertDays(v: string | null | undefined): number[] {
  const out = [...new Set(String(v ?? '').split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))];
  return out.length ? out.sort() : [1, 2, 3, 4, 5];
}

/**
 * ¿Estamos en horario laboral de avisos? (hora, día de la semana y fecha de Madrid, ya calculados). Un festivo nacional
 * cuenta como domingo: lo pendiente espera al siguiente día de avisos, salvo que se avise también los domingos.
 */
export function inAlertWindow(local: { hour: number; minute: number; weekday: number; date?: string }, hours: string, days: string): boolean {
  const iso = local.weekday === 0 || (local.date && esFestivoNacional(local.date)) ? 7 : local.weekday;
  if (!parseAlertDays(days).includes(iso)) return false;
  const w = parseAlertHours(hours);
  const m = local.hour * 60 + local.minute;
  return m >= w.from && m < w.to;
}

/** Tope por persona: como mucho `max` interrupciones al día; la siguiente y las demás van juntas en un solo mensaje. */
export function alertPlan<T>(pending: T[], sentToday: number, max: number): { send: T[]; group: T[] } {
  const room = Math.max(0, max - sentToday);
  return { send: pending.slice(0, room), group: pending.slice(room) };
}

// --- Respuestas del gestor (7.4) ---------------------------------------------------------------------------------------

export const RESPONSES = ['hecho', 'lo_hago_yo', 'esperando_cliente', 'cliente_lo_quiere', 'ya_lo_sabia', 'no_es_problema', 'posponer', 'encargar'] as const;
export type ResponseKind = (typeof RESPONSES)[number];
// Los mismos nombres que el botón y el historial (glosario, lib/ads/glossary.ts RESPONSE_HISTORY): lo usan el cierre del
// aviso de Telegram y el mensaje de «Deshacer». Las claves no cambian.
export const RESPONSE_LABEL: Record<ResponseKind, string> = {
  hecho: 'Ya está arreglado',
  lo_hago_yo: 'Lo arreglo yo',
  esperando_cliente: 'Esperando al cliente',
  cliente_lo_quiere: 'El cliente lo quiere así',
  ya_lo_sabia: 'Ya lo sabía',
  no_es_problema: 'Falsa alarma',
  posponer: 'Posponer',
  encargar: 'Crear tarea'
};
export const MAX_POSTPONES = 2;

export type ResponseEffect = { status: 'silenciado' | 'descartado'; silencedUntil: Date; until: string | null; reason: string | null; message: string };

/**
 * Qué hace cada respuesta (sin tocar umbrales: 7.4 «ajustan prioridad y presentación, nunca detección»):
 *  - hecho / lo hago yo: en seguimiento 2 días; se cierra solo cuando la regla deja de verlo (si no, vuelve como vencido).
 *  - esperando al cliente: silencio hasta la fecha (obligatoria, máx. 90 días).
 *  - el cliente lo quiere así: motivo obligatorio; descartado y sin volver a avisar de esa causa en 365 días.
 *  - ya lo sabía: silencio 7 días.
 *  - no es un problema: motivo obligatorio; descartado 90 días.
 *  - posponer: 1, 7 o 28 días, como mucho 2 veces (a la tercera, decidir o descartar con motivo).
 *  - encargar: silencio hasta la fecha de entrega del encargo (por defecto 7 días).
 */
export function responseEffect(kind: string, input: { reason?: string | null; until?: string | null; days?: number | null }, ctx: { now: Date; today: string; postpones: number }): { ok: true; effect: ResponseEffect } | { ok: false; error: string } {
  if (!(RESPONSES as readonly string[]).includes(kind)) return { ok: false, error: 'Esa respuesta no existe.' };
  const reason = String(input.reason ?? '').trim().slice(0, 500) || null;
  const plusDays = (n: number) => new Date(ctx.now.getTime() + n * 86_400_000);
  const endOf = (ymd: string) => new Date(`${addDays(ymd, 1)}T00:00:00Z`);
  switch (kind as ResponseKind) {
    case 'hecho':
    case 'lo_hago_yo':
      return { ok: true, effect: { status: 'silenciado', silencedUntil: plusDays(2), until: null, reason, message: 'Anotado. Se comprueba solo en las próximas evaluaciones: si desaparece, se cierra; si sigue, vuelve como vencido en 2 días.' } };
    case 'esperando_cliente': {
      const u = String(input.until ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(u) || u < ctx.today) return { ok: false, error: 'Pon la fecha hasta la que esperas al cliente (hoy o después).' };
      if (daysBetween(ctx.today, u) > 90) return { ok: false, error: 'Como mucho 90 días de espera.' };
      return { ok: true, effect: { status: 'silenciado', silencedUntil: endOf(u), until: u, reason, message: `En «esperando a terceros» hasta el ${u}. Si sigue abierto ese día, vuelve como vencido.` } };
    }
    case 'cliente_lo_quiere':
      if (!reason || reason.length < 3) return { ok: false, error: 'Escribe en una frase qué quiere el cliente: se guarda como su criterio.' };
      return { ok: true, effect: { status: 'descartado', silencedUntil: plusDays(365), until: null, reason, message: 'Guardado como criterio del cliente: no se vuelve a avisar de esta causa en un año.' } };
    case 'no_es_problema':
      if (!reason || reason.length < 3) return { ok: false, error: 'Explica en una frase por qué no es un problema.' };
      return { ok: true, effect: { status: 'descartado', silencedUntil: plusDays(90), until: null, reason, message: 'Descartado: no se vuelve a avisar de esta causa en 90 días.' } };
    case 'ya_lo_sabia':
      return { ok: true, effect: { status: 'silenciado', silencedUntil: plusDays(7), until: null, reason, message: 'Anotado (no cambia ningún umbral). Silenciado 7 días.' } };
    case 'posponer': {
      const d = Number(input.days);
      if (![1, 7, 28].includes(d)) return { ok: false, error: 'Se pospone 1, 7 o 28 días.' };
      if (ctx.postpones >= MAX_POSTPONES) return { ok: false, error: `Ya se pospuso ${MAX_POSTPONES} veces: decide o descártalo con un motivo.` };
      return { ok: true, effect: { status: 'silenciado', silencedUntil: plusDays(d), until: addDays(ctx.today, d), reason, message: `Pospuesto ${d} día${d > 1 ? 's' : ''} (${ctx.postpones + 1} de ${MAX_POSTPONES}).` } };
    }
    case 'encargar': {
      const u = input.until && /^\d{4}-\d{2}-\d{2}$/.test(input.until) && input.until >= ctx.today ? input.until : addDays(ctx.today, 7);
      return { ok: true, effect: { status: 'silenciado', silencedUntil: endOf(u), until: u, reason, message: `Silenciado mientras está la tarea (hasta el ${u}).` } };
    }
  }
}

// --- Reabrir / deshacer una respuesta (U3 de la revisión del 29 nov) ---------------------------------------------------

/** Rastro de cada reapertura, guardado en `evidence.reopened` (la evaluación lo conserva al refrescar la evidencia). */
export type ReopenEntry = { at: string; userId: number; by: string; from: string; undid: string | null };
export const REOPEN_TRAIL_MAX = 20;

/**
 * Deshacer una respuesta: solo se reabre lo que cerró o silenció una persona (silenciado o descartado). Lo que resolvió la
 * herramienta (la regla dejó de verlo) no se reabre a mano: si vuelve a pasar, se abre solo. Devuelve el cambio del
 * hallazgo (abierto, sin silencio ni fecha de cierre) y el mensaje de «qué pasa ahora».
 */
export function reopenEffect(
  f: { status: string; evidence: unknown },
  ctx: { now: Date; user: { id: number; name: string | null; email: string }; lastResponse: string | null; liveDuplicate: boolean }
): { ok: true; status: 'abierto'; evidence: Record<string, unknown>; entry: ReopenEntry; message: string } | { ok: false; error: string } {
  if (f.status === 'abierto') return { ok: false, error: 'Ese hallazgo ya está abierto.' };
  if (f.status === 'resuelto') return { ok: false, error: 'Lo cerró la herramienta porque la regla dejó de verlo: si vuelve a pasar, se abre solo.' };
  if (f.status !== 'silenciado' && f.status !== 'descartado') return { ok: false, error: 'Ese hallazgo no se puede reabrir.' };
  if (ctx.liveDuplicate) return { ok: false, error: 'Ya hay otro hallazgo abierto por la misma causa: responde en ese.' };
  const ev = (f.evidence && typeof f.evidence === 'object' ? f.evidence : {}) as Record<string, unknown>;
  const prev = Array.isArray(ev.reopened) ? (ev.reopened as ReopenEntry[]) : [];
  const undid = ctx.lastResponse;
  const entry: ReopenEntry = { at: ctx.now.toISOString(), userId: ctx.user.id, by: ctx.user.name || ctx.user.email, from: f.status, undid };
  const label = undid && (RESPONSES as readonly string[]).includes(undid) ? RESPONSE_LABEL[undid as ResponseKind] : null;
  const extra = undid === 'encargar' ? ' La tarea que se creó sigue existiendo: anúlala a mano en ClickUp si ya no hace falta.' : undid === 'posponer' ? ' El aplazamiento sigue contando para el máximo de dos.' : '';
  return {
    ok: true,
    status: 'abierto',
    evidence: { ...ev, reopened: [...prev, entry].slice(-REOPEN_TRAIL_MAX) },
    entry,
    message: `Reabierto${label ? ` (deshecho «${label}»)` : ''}: vuelve a la bandeja como abierto y la próxima evaluación lo comprueba de nuevo.${extra}`
  };
}

// --- Revisión de cuenta y objetivo provisional (§7) --------------------------------------------------------------------

export const REVIEW_DAYS: Record<string, number> = { A: 7, B: 14, C: 30 };
export const REVIEW_DAYS_NO_LEVEL = 14;
export function nextReviewDate(today: string, level: string | null | undefined): string {
  return addDays(today, level && REVIEW_DAYS[level] ? REVIEW_DAYS[level] : REVIEW_DAYS_NO_LEVEL);
}

export const PROVISIONAL_MIN_CONVERSIONS = 15;
/**
 * Objetivo provisional congelado (2.2, R5 I8): coste total de los 90 días previos / conversiones primarias totales de esos
 * 90 días (por fecha de clic), excluyendo los últimos 7 días (las conversiones aún maduran). Con menos de 15, no se fija.
 */
export function provisionalGoal(rows: { day: string; cost: number; conversions: number }[], today: string): { ok: true; from: string; to: string; cost: number; conversions: number; cpl: number; monthly: number } | { ok: false; error: string; conversions: number } {
  const to = addDays(today, -8);
  const from = addDays(to, -89);
  let cost = 0;
  let conversions = 0;
  for (const r of rows) {
    if (r.day < from || r.day > to) continue;
    cost += r.cost;
    conversions += r.conversions;
  }
  if (conversions < PROVISIONAL_MIN_CONVERSIONS) return { ok: false, error: `Sin datos suficientes: ${Math.round(conversions)} conversiones en esos 90 días (hacen falta ${PROVISIONAL_MIN_CONVERSIONS}).`, conversions };
  return { ok: true, from, to, cost: round2(cost), conversions: Math.round(conversions * 100) / 100, cpl: round2(cost / conversions), monthly: round2((cost / 90) * 30.4) };
}
