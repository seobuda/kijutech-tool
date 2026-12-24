// Módulo Google Ads · cupo por clases (lote 3A, 29 nov 2026: R1, R2 y R8 de docs/ads/PLAN-HASTA-CUENTA-REAL.md). PURO:
// sin red ni base de datos, para que las pruebas y la pantalla de Ajustes usen las mismas cuentas que el cliente.
//
// El día del cupo de Google es el del Pacífico: acaba a las 09:00 de Madrid (08:00 unas tres semanas al año), justo después
// de la descarga de las 06:30 y del parte de la mañana. Si lo aplazable (el histórico, la sonda, «Repetir») gasta el cupo de
// noche, la mañana sale ciega. Por eso cada consulta lleva una CLASE con su techo sobre el tope propio:
//   - vigilancia (100 %): latido, métricas, cambios, lista de cuentas y las lecturas de la escritura;
//   - diaria (85 %): estructura, auditoría, términos, señales, planificación, diagnóstico, repaso y el histórico reciente;
//   - fondo (60 %): el histórico antiguo, la sonda y lo que pide una persona con «Repetir»/«Rehacer».
// Una consulta de una clase solo sale si el total del día está por debajo del techo de su clase: lo de fondo para al 60 % y
// deja el 40 % para lo demás; lo diario para al 85 % y deja siempre un 15 % para la vigilancia de la mañana.
// Las cifras de consumo por cuenta son ESTIMACIONES del plan (contando las llamadas del código), no medidas: la pantalla
// enseña al lado lo medido de verdad (por clase y por tipo de trabajo).
import { addDays, localToUtc, pacificDay, zonedParts } from '@/lib/ads/rules';

export type QuotaClass = 'vigilancia' | 'diaria' | 'fondo';
export const QUOTA_CLASSES: QuotaClass[] = ['vigilancia', 'diaria', 'fondo'];
/** Techo de cada clase, en fracción del tope propio de operaciones al día. */
export const CLASS_SHARE: Record<QuotaClass, number> = { vigilancia: 1, diaria: 0.85, fondo: 0.6 };
export const CLASS_LABEL: Record<QuotaClass, string> = {
  vigilancia: 'Vigilancia (latido, métricas y cambios)',
  diaria: 'Diaria (estructura, auditoría, términos, planificación…)',
  fondo: 'De fondo (histórico antiguo, sonda, «Repetir»)'
};

/** Tipo de trabajo que gasta la operación (para el desglose de Ajustes). */
export type QuotaKind =
  | 'descubrir'
  | 'estructura'
  | 'metricas'
  | 'cambios'
  | 'latido'
  | 'historico_reciente'
  | 'historico'
  | 'repaso'
  | 'auditoria'
  | 'terminos'
  | 'senales'
  | 'planificacion'
  | 'diagnostico'
  | 'sonda'
  | 'escritura'
  // Lote 5A (D5): la foto diaria de la cuota de impresiones (2 consultas al día por cuenta).
  | 'cuota'
  // Relleno de fondo (24 dic 2026): meses antiguos de búsquedas y palabras, y lo que le falta a una cuenta nueva.
  | 'relleno'
  // Rediseño E6: rendimiento por grupo, palabra y anuncio (5 consultas al día por cuenta).
  | 'detalle'
  // 24 dic 2026: estado de la cuenta, las campañas y los anuncios cada 3 horas (lo dice `syncStatus`).
  | 'estado';

export const KIND_LABEL: Record<QuotaKind, string> = {
  descubrir: 'Lista de cuentas y «Probar conexión»',
  estructura: 'Estructura',
  metricas: 'Métricas',
  cambios: 'Historial de cambios',
  latido: 'Latido horario',
  historico_reciente: 'Histórico (últimos 14 meses)',
  historico: 'Histórico antiguo',
  repaso: 'Repaso de conversiones tardías',
  auditoria: 'Auditoría',
  terminos: 'Términos de búsqueda',
  senales: 'Llamadas y formularios',
  planificacion: 'Planificación',
  diagnostico: 'Diagnóstico',
  sonda: 'Sonda de compatibilidad',
  cuota: 'Cuota de impresiones (foto diaria)',
  detalle: 'Grupos, palabras y anuncios (una vez al día)',
  relleno: 'Relleno de meses anteriores',
  estado: 'Estado cada 3 horas',
  escritura: 'Lecturas de la escritura'
};

/** Clase por defecto de cada tipo de trabajo (quien llama puede bajarla: «Repetir» va a fondo). */
export const KIND_CLASS: Record<QuotaKind, QuotaClass> = {
  descubrir: 'vigilancia',
  metricas: 'vigilancia',
  cambios: 'vigilancia',
  latido: 'vigilancia',
  estado: 'vigilancia',
  escritura: 'vigilancia',
  estructura: 'diaria',
  historico_reciente: 'diaria',
  repaso: 'diaria',
  auditoria: 'diaria',
  terminos: 'diaria',
  senales: 'diaria',
  planificacion: 'diaria',
  diagnostico: 'diaria',
  historico: 'fondo',
  sonda: 'fondo',
  relleno: 'fondo',
  // Lote 5A: no es vigilancia (la cuota se lee una vez al día y, si no cabe, se agrega de los días): clase diaria.
  cuota: 'diaria',
  // Rediseño E6: no es vigilancia (una vez al día; si no cabe, la mesa de trabajo enseña la última descarga).
  detalle: 'diaria'
};

const KIND_BY_QUERY: Record<string, QuotaKind> = {
  customer_clients: 'descubrir',
  campaign_daily: 'metricas',
  conversion_daily: 'metricas',
  customer_daily: 'metricas',
  campaign_status: 'metricas',
  campaign_bidding_status: 'metricas',
  campaign_share_window: 'cuota',
  campaign_share_extra: 'cuota',
  campaign_hourly: 'latido',
  change_events: 'cambios'
};

/**
 * Tipo de trabajo deducido de la clave de la consulta: así la auditoría, los términos, las señales, la planificación, el
 * diagnóstico y las lecturas de la escritura caen en su clase sin tocar su código. El histórico, el repaso y la sonda
 * usan las mismas consultas que la descarga diaria y lo dicen ellos (`opts.kind` de runQuery).
 */
export function kindForQuery(key: string): QuotaKind {
  if (KIND_BY_QUERY[key]) return KIND_BY_QUERY[key];
  if (key.startsWith('audit_')) return 'auditoria';
  if (key.startsWith('terms_')) return 'terminos';
  if (key.startsWith('signal_')) return 'senales';
  if (key.startsWith('plan_')) return 'planificacion';
  if (key.startsWith('diag_')) return 'diagnostico';
  if (key.startsWith('detail_')) return 'detalle';
  if (key.startsWith('write_')) return 'escritura';
  return 'estructura';
}

/** Techo de una clase en operaciones (como mínimo 1). */
export function classCap(budget: number, cls: QuotaClass): number {
  return Math.max(1, Math.floor(Math.max(0, budget) * CLASS_SHARE[cls]));
}

/** Histórico antiguo: tope propio de operaciones al día (además del techo de fondo). */
export const DEFAULT_HISTORY_OPS_PER_DAY = 300;
export const HISTORY_OPS_LIMITS = { min: 30, max: 5000 };
/**
 * El histórico reciente baja al momento, como «diaria»: 14 meses contando los 10 días que ya trae la descarga de métricas, para
 * comparar con el mismo mes del año anterior desde el primer día (24 dic 2026, con el nivel Basic; antes, 180 días).
 */
export const RECENT_HISTORY_MONTHS = 14;
export const RECENT_HISTORY_DAYS = 416;
/** Relleno de fondo: tope propio de operaciones al día (además del techo de fondo). */
export const BACKFILL_OPS_PER_DAY = 300;

/**
 * Qué parte del histórico de una cuenta toca encolar. Lo reciente sale SIEMPRE: el tope diario solo frena lo antiguo (antes, con
 * ese tope gastado por otras cuentas, una cuenta nueva se quedaba sin su línea base hasta el día siguiente).
 */
export function historyToEnqueue(cursor: { done?: boolean; months?: number; nextTo?: string; oldest?: string }, opts: { today: string; months: number; oldCapSpent: boolean }): 'reciente' | 'antiguo' | null {
  if (cursor.done && opts.months <= (cursor.months ?? 0)) return null;
  const next = cursor.done ? (cursor.oldest ? addDays(cursor.oldest, -1) : undefined) : cursor.nextTo;
  if ((next ?? addDays(opts.today, -10)) > addDays(opts.today, -10 - RECENT_HISTORY_DAYS)) return 'reciente';
  return opts.oldCapSpent ? null : 'antiguo';
}

/** Mensaje del rechazo (siempre dice «tope propio»: así lo reconoce quien lo muestra). */
export function rejectionMessage(budget: number, cls: QuotaClass, kindCap: { kind: QuotaKind; cap: number } | null): string {
  if (kindCap) return `${KIND_LABEL[kindCap.kind]}: ya ha gastado hoy sus ${kindCap.cap} operaciones (tope propio); sigue cuando se reinicie el cupo (09:00 de Madrid).`;
  if (cls === 'vigilancia') return `Se ha llegado al tope propio de ${budget} operaciones al día; la descarga sigue mañana (se puede subir en Ajustes).`;
  const pct = Math.round(CLASS_SHARE[cls] * 100);
  return `Se ha llegado al ${pct} % del tope propio (${classCap(budget, cls)} de ${budget} operaciones): lo que queda se reserva para ${cls === 'fondo' ? 'el trabajo diario y la vigilancia' : 'la vigilancia de la mañana (latido, métricas y cambios)'}. Esto se aplaza hasta que se reinicie el cupo (09:00 de Madrid).`;
}

// --- Uso guardado (ads_api_usage.by_kind) -------------------------------------------------------------------------------

/** Forma de `by_kind`: { vigilancia: { latido: 12, … }, diaria: {…}, fondo: {…}, aplazadas: { historico: 3, … } }. */
export type UsageByKind = Partial<Record<QuotaClass | 'aplazadas', Partial<Record<QuotaKind, number>>>>;

export function readByKind(raw: unknown): UsageByKind {
  const out: UsageByKind = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [cls, kinds] of Object.entries(raw as Record<string, unknown>)) {
    if (!(QUOTA_CLASSES as string[]).includes(cls) && cls !== 'aplazadas') continue;
    if (!kinds || typeof kinds !== 'object') continue;
    const m: Partial<Record<QuotaKind, number>> = {};
    for (const [k, v] of Object.entries(kinds as Record<string, unknown>)) {
      const n = Number(v);
      if (k in KIND_LABEL && Number.isFinite(n) && n > 0) m[k as QuotaKind] = Math.round(n);
    }
    out[cls as QuotaClass | 'aplazadas'] = m;
  }
  return out;
}

const sum = (m: Partial<Record<string, number>> | undefined) => Object.values(m ?? {}).reduce((a: number, b) => a + (b ?? 0), 0);
export const classTotal = (u: UsageByKind, cls: QuotaClass | 'aplazadas') => sum(u[cls]);

// --- Previsión del día ----------------------------------------------------------------------------------------------------

/**
 * Consumo de una cuenta en régimen, por tipo y día [estimado: consultas contadas en el código el 24 dic 2026, con lo semanal
 * repartido entre siete; no incluye la estructura que sigue a un cambio (12) ni abrir la ficha (unas 28)]. Métricas: 4 pasadas
 * × 5 consultas (el cierre de ayer, 06:30, 13:00 y 19:00). Latido: 16 de hoy y las horas de ayer en el cierre. Estado: 5 pasadas
 * × 3 consultas y las palabras rechazadas una vez al día. Auditoría: 10 diarias y unas 10 semanales.
 */
export const REGIME_PER_ACCOUNT: Partial<Record<QuotaKind, number>> = {
  estructura: 12,
  metricas: 20,
  cambios: 5,
  latido: 17,
  estado: 16,
  auditoria: 11,
  terminos: 3,
  senales: 2,
  planificacion: 4,
  cuota: 4,
  detalle: 6,
  repaso: 1
};
export const REGIME_TOTAL_PER_ACCOUNT = sum(REGIME_PER_ACCOUNT);
/** Lo que el primer día gasta de más una cuenta recién activada [estimado]: histórico de 14 meses, relleno de 92 días (horas y detalle), primera auditoría y primera planificación. */
export const FIRST_DAY_EXTRA: Partial<Record<QuotaKind, number>> = { historico_reciente: 15, relleno: 8, auditoria: 7, planificacion: 10 };
export const FIRST_DAY_EXTRA_TOTAL = sum(FIRST_DAY_EXTRA);

/** Operaciones del histórico antiguo de una cuenta (de los 14 meses a `months` meses), en tramos de 90 días × 3 consultas. */
export function oldHistoryOps(months: number): number {
  const days = Math.max(0, Math.round(months * 30.44) - 10 - RECENT_HISTORY_DAYS);
  return Math.ceil(days / 90) * 3;
}

/** Lo que cuesta activar una cuenta HOY [estimado]: régimen + primer día; el histórico antiguo va aparte (se aplaza). */
export function activationCost(historyMonths: number): { today: number; regime: number; deferrable: number } {
  return { today: REGIME_TOTAL_PER_ACCOUNT + FIRST_DAY_EXTRA_TOTAL, regime: REGIME_TOTAL_PER_ACCOUNT, deferrable: oldHistoryOps(historyMonths) };
}

const LA = 'America/Los_Angeles';

/** Inicio y fin (UTC) del día de cupo que contiene `now` (medianoche del Pacífico, con sus cambios de hora). */
export function quotaDayBounds(now: Date): { day: string; start: Date; end: Date } {
  const day = pacificDay(now);
  const start = localToUtc(`${day} 00:00:00`, LA) ?? now;
  const end = localToUtc(`${addDays(day, 1)} 00:00:00`, LA) ?? new Date(start.getTime() + 86_400_000);
  return { day, start, end };
}

export type DayForecast = {
  day: string;
  resetsAt: string;
  budget: number;
  used: number;
  elapsed: number;
  byClass: Record<QuotaClass, number>;
  /** Operaciones sin clase (las escrituras, que cuentan por operación aparte, y lo de antes del lote 3A). */
  unclassified: number;
  deferred: number;
  caps: Record<QuotaClass, number>;
  /** Régimen estimado del día para las cuentas seguidas. */
  regime: number;
  /** Lo que falta por gastar hoy del régimen estimado (proporcional a lo que queda de día) más lo ya gastado. */
  projected: number;
  /** Ritmo de vigilancia más las operaciones no recurrentes ya consumidas. */
  atThisPace: number | null;
  verdict: 'holgado' | 'justo' | 'no_cabe';
  /** Lo que queda para la vigilancia aunque lo diario llegue a su techo. */
  morningReserve: number;
};

/**
 * Previsión del día de cupo [estimación]: lo gastado + lo que falta del régimen de las cuentas seguidas. «justo» por encima
 * del techo de lo diario (85 %), «no cabe» por encima del tope.
 */
export function forecastDay(input: { now: Date; budget: number; used: number; byKind: UsageByKind; trackedAccounts: number }): DayForecast {
  const { day, start, end } = quotaDayBounds(input.now);
  const elapsed = Math.min(1, Math.max(0, (input.now.getTime() - start.getTime()) / (end.getTime() - start.getTime())));
  const byClass = { vigilancia: classTotal(input.byKind, 'vigilancia'), diaria: classTotal(input.byKind, 'diaria'), fondo: classTotal(input.byKind, 'fondo') };
  const classified = byClass.vigilancia + byClass.diaria + byClass.fondo;
  const regime = input.trackedAccounts * REGIME_TOTAL_PER_ACCOUNT;
  // Las pasadas diarias se concentran tras el reinicio. Descontar lo ya consumido por tipo,
  // sin restar nunca más que la previsión restante de dicho tipo.
  let remaining=regime*(1-elapsed);
  for(const kind of Object.keys(REGIME_PER_ACCOUNT) as QuotaKind[]){
    if(KIND_CLASS[kind]!=='diaria')continue;
    const planned=(REGIME_PER_ACCOUNT[kind]??0)*input.trackedAccounts;
    const actual=input.byKind.diaria?.[kind]??0;
    remaining-=Math.min(planned*(1-elapsed),Math.max(0,actual-planned*elapsed));
  }
  const projected = Math.round(input.used + Math.max(0,remaining));
  const atThisPace = elapsed >= 1 / 24 ? Math.round(input.used + byClass.vigilancia*(1-elapsed)/elapsed) : null;
  const caps = { vigilancia: classCap(input.budget, 'vigilancia'), diaria: classCap(input.budget, 'diaria'), fondo: classCap(input.budget, 'fondo') };
  const worst = Math.max(projected, atThisPace ?? 0);
  return {
    day,
    resetsAt: end.toISOString(),
    budget: input.budget,
    used: input.used,
    elapsed: Math.round(elapsed * 100) / 100,
    byClass,
    unclassified: Math.max(0, input.used - classified),
    deferred: classTotal(input.byKind, 'aplazadas'),
    caps,
    regime,
    projected,
    atThisPace,
    verdict: worst > input.budget ? 'no_cabe' : worst > caps.diaria ? 'justo' : 'holgado',
    morningReserve: input.budget - caps.diaria
  };
}

// --- Calendario: ventana tras el reinicio del cupo y pasadas de métricas ------------------------------------------------

/** La primera ejecución de lo diario pesado (auditoría, términos, señales, planificación, repaso) cae en las 3 horas que
 *  siguen al reinicio del cupo (00:15-03:15 del Pacífico = 09:15-12:15 de Madrid), nunca junto a la descarga de las 06:30. */
export const QUOTA_WINDOW = { startMinutes: 15, lengthMinutes: 180 };

/** Cuándo poner la primera ejecución: dentro de la ventana de hoy si aún no ha pasado; si no, en la de mañana. */
export function firstRunInQuotaWindow(now: Date, offsetMinutes: number): Date {
  const off = Math.max(0, Math.min(QUOTA_WINDOW.lengthMinutes - 1, Math.round(offsetMinutes)));
  const day = pacificDay(now);
  const startOf = (d: string) => localToUtc(`${d} 00:${String(QUOTA_WINDOW.startMinutes).padStart(2, '0')}:00`, LA) ?? now;
  const start = startOf(day);
  const windowEnd = new Date(start.getTime() + QUOTA_WINDOW.lengthMinutes * 60_000);
  if (now.getTime() < windowEnd.getTime()) {
    const t = new Date(start.getTime() + off * 60_000);
    return t.getTime() > now.getTime() ? t : now;
  }
  return new Date(startOf(addDays(day, 1)).getTime() + off * 60_000);
}

/** Pasadas de métricas por reloj de Madrid (R1.4: de 5 a 3; el latido ya cubre el día en curso). El cierre de cada día no va
 *  aquí: es por cuenta y en su huso (lib/ads/cierre-rules.ts). */
export const METRIC_SLOTS: { key: 'manana' | 'mediodia' | 'tarde'; hour: number; minute: number }[] = [
  { key: 'manana', hour: 6, minute: 30 },
  { key: 'mediodia', hour: 13, minute: 0 },
  { key: 'tarde', hour: 19, minute: 0 }
];

/**
 * La pasada de métricas que toca ahora (la última ya vencida hoy en Madrid y no hecha), o null. Si el servidor estuvo
 * parado y vencieron dos, solo se lanza la última (una pasada pide los 10 días: no hace falta repetir).
 */
export function dueMetricSlot(now: Date, done: Partial<Record<string, string>>, timeZone = 'Europe/Madrid'): { key: string; date: string } | null {
  const z = zonedParts(now, timeZone);
  const minutes = z.hour * 60 + z.minute;
  const due = METRIC_SLOTS.filter((s) => s.hour * 60 + s.minute <= minutes);
  const last = due[due.length - 1];
  if (!last) return null;
  if (done[last.key] === z.date) return null;
  // Una pasada posterior ya hecha hoy cubre las anteriores.
  if (METRIC_SLOTS.slice(METRIC_SLOTS.indexOf(last) + 1).some((s) => done[s.key] === z.date)) return null;
  return { key: last.key, date: z.date };
}
