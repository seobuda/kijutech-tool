// Agencia autónoma, fase 4 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.4 y «Auditoría» G4, M10 y bloque H).
// Reglas PURAS de los objetivos (se prueban sin base de datos): periodos, topes, veredicto por código, qué tarjeta toca,
// bloqueos y plantillas de plan. Sin `server-only` a propósito: no toca base de datos ni secretos.
//
// «Objetivo del periodo» (definición): el objetivo que una orden permanente crea para UN periodo (mes o semana ISO),
// identificado por (orden, clave del periodo: «2026-12» o «2026-W50»). Vive solo ese periodo: si al empezar el siguiente
// sigue abierto, se cierra como «fallido» («terminó el periodo sin cumplirse») y se crea el del periodo nuevo. Un objetivo
// suelto (sin orden) no tiene clave de periodo y vive hasta lograrse, cancelarse, su fecha límite o sus topes de por vida.
// Los TOPES POR PERIODO (turnos y gasto del día, la semana o el mes) valen para los dos: al llegar, el objetivo espera al
// periodo siguiente en vez de morir; los topes DE POR VIDA (turnos y gasto totales) lo paran del todo («sin_presupuesto»).

export const GOAL_SWITCH = 'agencia_objetivos';
export const GOAL_DEFAULTS = { turnEveryMin: 60, maxTurns: 20, goalUsd: 5, globalMonthlyUsd: 20, globalDailyUsd: 3 } as const;
export type GoalConfig = { turnEveryMin: number; maxTurns: number; goalUsd: number; globalMonthlyUsd: number; globalDailyUsd: number };

export function goalConfig(cfg: Record<string, unknown>): GoalConfig {
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    turnEveryMin: Math.max(15, n(cfg.turnEveryMin, GOAL_DEFAULTS.turnEveryMin)),
    maxTurns: n(cfg.maxTurns, GOAL_DEFAULTS.maxTurns),
    goalUsd: n(cfg.goalUsd, GOAL_DEFAULTS.goalUsd),
    globalMonthlyUsd: n(cfg.globalMonthlyUsd, GOAL_DEFAULTS.globalMonthlyUsd),
    globalDailyUsd: n(cfg.globalDailyUsd, GOAL_DEFAULTS.globalDailyUsd)
  };
}

/** Pasos por turno como mucho (un turno corto: el siguiente llega por next_run_at, nunca encolado desde dentro). */
export const MAX_STEPS_PER_TURN = 3;
/** Un turno que lleva más de esto «en curso» se da por caído y se puede reclamar otra vez. */
export const TURN_CLAIM_STALE_MIN = 20;
/** Tiempo máximo del trabajo de un turno en la cola (M10: explícito). */
export const TURN_TIMEOUT_S = 600;
/** Sin latido: tarjeta de agente en curso sin referencia que lleva más de esto, «terminó sin cerrar». */
export const CARD_STALE_MIN = 30;
/** Con tareas de personas abiertas, se vuelve a mirar cada (horas). */
export const HUMAN_RECHECK_H = 6;
/** Todo hecho pero la métrica no llega: se vuelve a medir a los (días) y, si la plantilla lo permite, se amplía el plan. */
export const MEASURE_AGAIN_DAYS = 7;

export type Period = 'dia' | 'semana' | 'mes';
const TZ = 'Europe/Madrid';

/** Fecha local de Madrid (AAAA-MM-DD) de un instante. */
export function madridDate(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Semana ISO («2026-W50») de una fecha AAAA-MM-DD. */
export function isoWeekKey(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Clave del periodo (hora de Madrid): «2026-12-11» (día), «2026-W50» (semana) o «2026-12» (mes). */
export function periodKey(now: Date, period: Period): string {
  const ymd = madridDate(now);
  if (period === 'dia') return ymd;
  if (period === 'semana') return isoWeekKey(ymd);
  return ymd.slice(0, 7);
}

/** Inicio (fecha local AAAA-MM-DD) del periodo que contiene `now`. */
export function periodStartDate(now: Date, period: Period): string {
  const ymd = madridDate(now);
  if (period === 'dia') return ymd;
  if (period === 'mes') return `${ymd.slice(0, 7)}-01`;
  const [y, m, d] = ymd.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - (dow - 1));
  return date.toISOString().slice(0, 10);
}

/** Inicio (fecha local AAAA-MM-DD) del periodo SIGUIENTE. */
export function nextPeriodStartDate(now: Date, period: Period): string {
  const start = periodStartDate(now, period);
  const [y, m, d] = start.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (period === 'dia') date.setUTCDate(date.getUTCDate() + 1);
  else if (period === 'semana') date.setUTCDate(date.getUTCDate() + 7);
  else date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 10);
}

/** Un instante «hacia las 7:00 de Madrid» de una fecha local (aprox.: 06:00 UTC, que en Madrid es 7:00 u 8:00). */
export function morningOf(ymd: string): Date {
  return new Date(`${ymd}T06:00:00.000Z`);
}

// --- Topes -----------------------------------------------------------------------------------------------------------

export type CapInput = {
  turnsUsed: number;
  maxTurns: number;
  spentUsd: number;
  maxUsd: number;
  periodTurns: number;
  periodMaxTurns: number;
  periodUsd: number;
  periodMaxUsd: number;
  globalDayUsd: number;
  globalDailyUsd: number;
  globalMonthUsd: number;
  globalMonthlyUsd: number;
};
export type CapVerdict =
  | { ok: true }
  | { ok: false; scope: 'vida'; reason: string }
  | { ok: false; scope: 'periodo' | 'global_dia' | 'global_mes'; reason: string };

const usd = (n: number) => `${n.toFixed(2).replace('.', ',')} $`;

/**
 * ¿Puede correr otro turno? De por vida → el objetivo se para («sin_presupuesto»). Del periodo o global → espera al
 * periodo siguiente. Llegar al tope ya corta (>=).
 */
export function capVerdict(c: CapInput): CapVerdict {
  if (c.maxTurns > 0 && c.turnsUsed >= c.maxTurns) return { ok: false, scope: 'vida', reason: `Ha usado sus ${c.maxTurns} turnos.` };
  if (c.maxUsd > 0 && c.spentUsd >= c.maxUsd) return { ok: false, scope: 'vida', reason: `Ha gastado su tope total (${usd(c.spentUsd)} de ${usd(c.maxUsd)}).` };
  if (c.globalDailyUsd > 0 && c.globalDayUsd >= c.globalDailyUsd) return { ok: false, scope: 'global_dia', reason: `Los objetivos ya han gastado hoy ${usd(c.globalDayUsd)} (tope ${usd(c.globalDailyUsd)}).` };
  if (c.globalMonthlyUsd > 0 && c.globalMonthUsd >= c.globalMonthlyUsd) return { ok: false, scope: 'global_mes', reason: `Los objetivos ya han gastado este mes ${usd(c.globalMonthUsd)} (tope ${usd(c.globalMonthlyUsd)}).` };
  if (c.periodMaxTurns > 0 && c.periodTurns >= c.periodMaxTurns) return { ok: false, scope: 'periodo', reason: `Ha usado sus ${c.periodMaxTurns} turnos de este periodo.` };
  if (c.periodMaxUsd > 0 && c.periodUsd >= c.periodMaxUsd) return { ok: false, scope: 'periodo', reason: `Ha gastado su tope del periodo (${usd(c.periodUsd)} de ${usd(c.periodMaxUsd)}).` };
  return { ok: true };
}

// --- Métrica y veredicto ---------------------------------------------------------------------------------------------

export type MetricSpec = { key: string; spec?: Record<string, unknown>; op: '>=' | '<='; target: number };
export type SuccessSpec = { metric?: MetricSpec; deadline?: string };

export function parseSuccess(raw: unknown): SuccessSpec {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: SuccessSpec = {};
  const m = o.metric as Record<string, unknown> | undefined;
  if (m && typeof m.key === 'string' && (m.op === '>=' || m.op === '<=') && Number.isFinite(Number(m.target))) {
    out.metric = { key: m.key, op: m.op, target: Number(m.target), spec: m.spec && typeof m.spec === 'object' ? (m.spec as Record<string, unknown>) : {} };
  }
  if (typeof o.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.deadline)) out.deadline = o.deadline;
  return out;
}

export function metricMet(m: MetricSpec, value: number | null): boolean {
  if (value === null || !Number.isFinite(value)) return false;
  return m.op === '>=' ? value >= m.target : value <= m.target;
}

export type Verdict = 'hecho' | 'seguir' | 'bloqueado' | 'esperar';
export type BoardSummary = {
  runnable: number; // pendientes de agente listas para correr ya
  agentRunning: number; // de agente en curso (esperando su comprobación)
  humanOpen: number; // de persona abiertas (ClickUp)
  review: number; // esperando aprobación
  blocked: number; // bloqueadas o en triaje
  scheduledNext: Date | null; // la próxima fecha programada de una pendiente
  open: number; // todo lo que no está hecho ni cancelado
};

/**
 * Veredicto por código (manda sobre el juez en lo que el código sabe): la métrica cumplida es «hecho»; sin métrica,
 * «hecho» solo con el tablero cerrado. Lo demás: seguir si hay algo que correr, esperar si depende de personas o de una
 * fecha, bloqueado si solo quedan bloqueos.
 */
export function codeVerdict(input: { metric: MetricSpec | null; value: number | null; board: BoardSummary; progressed: boolean }): { verdict: Verdict; reason: string } {
  const { metric, value, board } = input;
  if (metric && metricMet(metric, value)) return { verdict: 'hecho', reason: `La métrica cumple el objetivo (${value} ${metric.op} ${metric.target}).` };
  if (board.runnable > 0) return { verdict: 'seguir', reason: `Quedan ${board.runnable} pasos que se pueden hacer ya.` };
  if (board.agentRunning > 0 || board.humanOpen > 0 || board.review > 0) return { verdict: 'esperar', reason: 'Lo siguiente depende de pasos en marcha, de personas o de una aprobación.' };
  if (board.scheduledNext) return { verdict: 'esperar', reason: 'Lo siguiente está programado para más adelante.' };
  if (board.blocked > 0) return { verdict: 'bloqueado', reason: `Quedan ${board.blocked} pasos bloqueados que necesitan a alguien.` };
  if (board.open === 0 && !metric) return { verdict: 'hecho', reason: 'Todos los pasos están hechos.' };
  if (board.open === 0 && metric) return { verdict: 'esperar', reason: `Plan terminado; la métrica aún no llega (${value ?? 'sin dato'} frente a ${metric.target}): se vuelve a medir.` };
  return { verdict: input.progressed ? 'seguir' : 'bloqueado', reason: input.progressed ? 'Sigue avanzando.' : 'El turno no avanzó.' };
}

/**
 * El juez (otro modelo) opina; el código decide lo que sabe. «hecho» del juez no cierra si la métrica no cumple o si el
 * código no lo da por hecho; «hecho» del código (métrica cumplida) cierra aunque el juez dude. El juez puede convertir un
 * «seguir» sin avance en «bloqueado» (bucle que no avanza).
 */
export function combineVerdicts(code: { verdict: Verdict; reason: string }, judge: { verdict: Verdict; reason: string } | null, ctx: { progressed: boolean }): { verdict: Verdict; reason: string } {
  if (code.verdict === 'hecho') return code;
  if (!judge) return code;
  if (judge.verdict === 'bloqueado' && code.verdict === 'seguir' && !ctx.progressed) return { verdict: 'bloqueado', reason: `Juez: ${judge.reason}` };
  return code;
}

export function parseJudge(raw: unknown): { verdict: Verdict; reason: string } | null {
  const o = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
  if (!o) return null;
  const v = String(o.veredicto ?? o.verdict ?? '').trim().toLowerCase();
  if (!['hecho', 'seguir', 'bloqueado', 'esperar'].includes(v)) return null;
  return { verdict: v as Verdict, reason: String(o.motivo ?? o.reason ?? '').slice(0, 300) };
}

// --- Tablero ---------------------------------------------------------------------------------------------------------

export type CardLite = {
  id: string;
  status: string;
  assigneeType: string;
  dependsOn: string[];
  scheduledFor: Date | null;
  position: number;
  refId: string | null;
  claimedAt: Date | null;
};

const DONE = new Set(['hecha', 'cancelada']);

/** Tarjetas de agente pendientes cuyas dependencias están hechas y cuya fecha programada ya llegó, en orden. */
export function readyCards<T extends CardLite>(cards: T[], now: Date): T[] {
  const status = new Map(cards.map((c) => [c.id, c.status]));
  return cards
    .filter((c) => c.status === 'pendiente')
    .filter((c) => c.dependsOn.every((d) => status.get(d) === 'hecha' || !status.has(d)))
    .filter((c) => !c.scheduledFor || c.scheduledFor.getTime() <= now.getTime())
    .sort((a, b) => a.position - b.position || (a.scheduledFor?.getTime() ?? 0) - (b.scheduledFor?.getTime() ?? 0));
}

export function summarizeBoard(cards: CardLite[], now: Date): BoardSummary {
  const ready = readyCards(cards, now);
  const pendingFuture = cards.filter((c) => c.status === 'pendiente' && c.scheduledFor && c.scheduledFor.getTime() > now.getTime());
  const next = pendingFuture.reduce<Date | null>((acc, c) => (!acc || c.scheduledFor!.getTime() < acc.getTime() ? c.scheduledFor! : acc), null);
  return {
    runnable: ready.filter((c) => c.assigneeType === 'agente').length + ready.filter((c) => c.assigneeType === 'persona' && !c.refId).length,
    agentRunning: cards.filter((c) => c.status === 'en_curso' && c.assigneeType === 'agente').length,
    humanOpen: cards.filter((c) => c.status === 'en_curso' && c.assigneeType === 'persona').length,
    review: cards.filter((c) => c.status === 'revision').length,
    blocked: cards.filter((c) => c.status === 'bloqueada' || c.status === 'triaje').length,
    scheduledNext: next,
    open: cards.filter((c) => !DONE.has(c.status)).length
  };
}

export type BlockKind = 'dependencia' | 'falta_info' | 'falta_capacidad' | 'transitorio';

/** Firma de un bloqueo (mismo tipo y mismo texto normalizado = el mismo bloqueo). */
export function blockSignature(kind: BlockKind, detail: string): string {
  return `${kind}:${detail.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()}`.slice(0, 120);
}

/** Bloquear: el mismo bloqueo dos veces seguidas va a triaje (no se reintenta en bucle). */
export function blockTransition(card: { blockSignature: string | null; sameBlockCount: number }, kind: BlockKind, detail: string): { status: 'bloqueada' | 'triaje'; signature: string; sameBlockCount: number } {
  const signature = blockSignature(kind, detail);
  const same = card.blockSignature === signature ? card.sameBlockCount + 1 : 1;
  return { status: same >= 2 ? 'triaje' : 'bloqueada', signature, sameBlockCount: same };
}

/** Fallo al arrancar un paso: el segundo bloquea la tarjeta; el primero la deja pendiente para reintentar. */
export function failStartTransition(startFailures: number): { status: 'pendiente' | 'bloqueada'; startFailures: number } {
  const n = startFailures + 1;
  return { status: n >= 2 ? 'bloqueada' : 'pendiente', startFailures: n };
}

/** Tarjeta de agente «en curso» sin referencia y sin latido desde hace CARD_STALE_MIN: terminó sin cerrar. */
export function isStale(card: CardLite, now: Date): boolean {
  return card.status === 'en_curso' && card.assigneeType === 'agente' && !card.refId && !!card.claimedAt && now.getTime() - card.claimedAt.getTime() > CARD_STALE_MIN * 60_000;
}

// --- Plantillas de plan (bloque H) -----------------------------------------------------------------------------------

export type TemplateCard = {
  key: string; // clave local dentro de la plantilla (para dependencias)
  title: string;
  detail: string;
  step: string | null; // clave del GoalStepKind (registrado por un módulo) o null = solo persona
  assignee: 'agente' | 'persona';
  dependsOn?: string[];
  input?: Record<string, unknown>;
  /** Días desde el inicio del plan para la fecha programada (artículos semanales). */
  scheduleDays?: number;
};
export type GoalTemplate = {
  key: string;
  label: string;
  description: string;
  /** Proyecto obligatorio y PROPIO (toca la web). */
  needsOwnProject: boolean;
  cards: TemplateCard[];
  /** Ciclo de mejora: al terminar el plan sin llegar a la métrica, se añaden estas tarjetas (otra tanda). */
  cycle?: { count: number; everyDays: number; card: Omit<TemplateCard, 'key' | 'scheduleDays'> };
};

export const ARTICLES_PER_BATCH = 4;

export const GOAL_TEMPLATES: Record<string, GoalTemplate> = {
  web_propia: {
    key: 'web_propia',
    label: 'Posicionar una web propia',
    description:
      'Investigación de palabras clave, estructura (transaccional e informativa, pilares y satélites), web Astro a revisión de Enric, alta en Search Console y Analytics (tarea de persona), enlazado interno, plan de linkbuilding (tareas de persona) y un artículo a la semana; mide la métrica y, si no llega, otra tanda de artículos.',
    needsOwnProject: true,
    cards: [
      { key: 'kw', title: 'Investigación de palabras clave', detail: 'Ideas de búsquedas con volumen a partir de los servicios confirmados.', step: 'seo.palabras_clave', assignee: 'agente' },
      { key: 'estructura', title: 'Estructura: transaccional e informativa, pilares y satélites', detail: 'Agrupa las búsquedas en páginas pilar (servicios) y artículos satélite.', step: 'seo.estructura', assignee: 'agente', dependsOn: ['kw'] },
      { key: 'web', title: 'Web Astro a revisión de Enric', detail: 'Crea la web con la plantilla Astro según la estructura. Enric la revisa antes de publicarla.', step: 'web.crear_sitio', assignee: 'agente', dependsOn: ['estructura'] },
      { key: 'alta', title: 'Alta en Search Console y Analytics', detail: 'Tarea de persona con instrucciones: verificar la web y crear la propiedad de Analytics.', step: 'seo.alta_search_console', assignee: 'agente', dependsOn: ['web'] },
      { key: 'enlazado', title: 'Plan de enlazado interno', detail: 'Pilar ↔ satélites y portada → pilares.', step: 'seo.enlazado', assignee: 'agente', dependsOn: ['estructura'] },
      { key: 'links', title: 'Plan de linkbuilding (tareas de persona)', detail: 'Enlaces externos hacia las páginas pilar.', step: 'seo.linkbuilding', assignee: 'agente', dependsOn: ['estructura', 'web'] },
      ...Array.from({ length: ARTICLES_PER_BATCH }, (_, i) => ({
        key: `art${i + 1}`,
        title: `Artículo semanal ${i + 1}`,
        detail: 'Brief, redacción con IA y borrador en la web propia (lo publica una persona).',
        step: 'seo.articulo',
        assignee: 'agente' as const,
        dependsOn: ['estructura', 'web'],
        input: { indice: i },
        scheduleDays: 7 * i
      })),
      { key: 'medir', title: 'Medir en Search Console', detail: 'Lee la métrica del objetivo.', step: 'seo.medir', assignee: 'agente', dependsOn: ['alta'] }
    ],
    cycle: { count: ARTICLES_PER_BATCH, everyDays: 7, card: { title: 'Artículo semanal (tanda de mejora)', detail: 'Otra tanda porque la métrica no llega.', step: 'seo.articulo', assignee: 'agente', dependsOn: [] } }
  }
};

/** Tarjetas de una plantilla con fecha programada y dependencias por clave local (las resuelve quien las crea). */
export function planFromTemplate(t: GoalTemplate, start: Date): { key: string; title: string; detail: string; step: string | null; assignee: 'agente' | 'persona'; dependsOn: string[]; input: Record<string, unknown>; scheduledFor: Date | null; position: number }[] {
  return t.cards.map((c, i) => ({
    key: c.key,
    title: c.title,
    detail: c.detail,
    step: c.step,
    assignee: c.assignee,
    dependsOn: c.dependsOn ?? [],
    input: c.input ?? {},
    scheduledFor: c.scheduleDays ? new Date(start.getTime() + c.scheduleDays * 86_400_000) : null,
    position: i
  }));
}

/** Siguiente tanda del ciclo de mejora: `count` tarjetas, una cada `everyDays`, empezando por `offsetIndex`. */
export function cycleBatch(t: GoalTemplate, start: Date, offsetIndex: number, basePosition: number) {
  if (!t.cycle) return [];
  const c = t.cycle;
  return Array.from({ length: c.count }, (_, i) => ({
    title: `${c.card.title} ${offsetIndex + i + 1}`,
    detail: c.card.detail,
    step: c.card.step,
    assignee: c.card.assignee,
    input: { ...(c.card.input ?? {}), indice: offsetIndex + i },
    scheduledFor: new Date(start.getTime() + i * c.everyDays * 86_400_000),
    position: basePosition + i
  }));
}

/** Texto corto del tablero para el juez (sin datos de clientes: títulos y estados). */
export function boardText(cards: { title: string; status: string; blockDetail?: string | null }[]): string {
  return cards
    .slice(0, 40)
    .map((c) => `- [${c.status}] ${c.title}${c.blockDetail ? ` (bloqueo: ${c.blockDetail.slice(0, 120)})` : ''}`)
    .join('\n');
}

/** Neutraliza la valla de datos no fiables dentro de un texto (no puede cerrarla ni abrir otra). */
export function fenceSafe(s: string): string {
  return s.replace(/<\/?\s*datos_no_fiables\s*>/gi, '«datos»');
}

export const GOAL_STATUS_LABEL: Record<string, string> = {
  propuesto: 'Propuesto (falta activarlo)',
  activo: 'Activo',
  esperando: 'Esperando',
  pausado: 'En pausa',
  bloqueado: 'Bloqueado',
  logrado: 'Logrado',
  fallido: 'Fallido',
  cancelado: 'Cancelado',
  sin_presupuesto: 'Sin presupuesto'
};
export const CARD_STATUS_LABEL: Record<string, string> = {
  pendiente: 'Pendiente',
  en_curso: 'En curso',
  bloqueada: 'Bloqueada',
  revision: 'Esperando aprobación',
  hecha: 'Hecha',
  cancelada: 'Cancelada',
  triaje: 'Triaje'
};
/** Estados que admiten turnos. */
export const RUNNABLE_GOAL = ['activo', 'esperando'] as const;
export const OPEN_GOAL = ['propuesto', 'activo', 'esperando', 'pausado', 'bloqueado'] as const;
