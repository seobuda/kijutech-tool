// Director de cuenta (M3 del modelo operativo; docs/DISENO-DIRECTOR-CUENTA.md con la auditoría de Fable). Reglas puras:
// trimestres, limpieza de la salida de la IA, comprobaciones de código (horas, presupuesto de Ads, metas, restricciones,
// hipótesis y alternativa) y qué estrategia está vigente. Sin base de datos ni red: se prueba entero.
import type { ClientAdsLimits, ClientDirectives, DirectiveService } from '@/lib/core/capabilities';

export const DIRECTOR_PROMPT = 'est_director';
export const DIRECTOR_MODEL = 'claude-opus-5-5';
/** Topes por cliente (auditoría M4). */
export const DIRECTOR_LIMITS = { perDay: 1, perQuarter: 3, estimateUsd: 1.2, stuckMinutes: 20, proposeDaysBefore: 21 } as const;

// --- Trimestres ------------------------------------------------------------------------------------------------------

export function quarterOf(d: Date): string {
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}
export function quarterStart(q: string): Date {
  const [y, n] = q.split('-Q').map(Number);
  return new Date(Date.UTC(y, (n - 1) * 3, 1));
}
export function nextQuarter(q: string): string {
  const [y, n] = q.split('-Q').map(Number);
  return n === 4 ? `${y + 1}-Q1` : `${y}-Q${n + 1}`;
}
export const validQuarter = (q: string) => /^\d{4}-Q[1-4]$/.test(q);
/** El trimestre para el que toca preparar: el siguiente si faltan 21 días o menos para que acabe el actual. */
export function targetQuarter(now: Date): string {
  const cur = quarterOf(now);
  const next = nextQuarter(cur);
  return quarterStart(next).getTime() - now.getTime() <= DIRECTOR_LIMITS.proposeDaysBefore * 86_400_000 ? next : cur;
}

// --- Contenido -------------------------------------------------------------------------------------------------------

export const SERVICES: readonly DirectiveService[] = ['seo', 'ads', 'web', 'contenido'];
export type DirectionObjective = { objetivoId: string; titulo: string; kpi: string; meta: number | null; fecha: string; evidencia: string };
export type DirectionLine = { servicio: DirectiveService; objetivo: string; horasMes: number; acciones: string[] };
export type DirectionContent = {
  resumen: string;
  diagnostico: string[];
  tesis: string;
  objetivos: DirectionObjective[];
  lineas: DirectionLine[];
  limites: { horasMesTotal: number | null; adsPresupuestoMin: number | null; adsPresupuestoMax: number | null; noHacer: string[] };
  hipotesis: string[];
  riesgos: string[];
  alternativaDescartada: { que: string; porque: string } | null;
};

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const strs = (v: unknown, max: number, n: number) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Number(v)));

/** Limpia la salida de la IA (longitudes acotadas, tipos, servicios válidos). Nunca lanza. */
export function cleanDirection(raw: unknown): DirectionContent {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lim = (r.limites && typeof r.limites === 'object' ? r.limites : {}) as Record<string, unknown>;
  const alt = (r.alternativaDescartada && typeof r.alternativaDescartada === 'object' ? r.alternativaDescartada : null) as Record<string, unknown> | null;
  return {
    resumen: str(r.resumen, 1200),
    diagnostico: strs(r.diagnostico, 400, 10),
    tesis: str(r.tesis, 300),
    objetivos: (Array.isArray(r.objetivos) ? r.objetivos : []).slice(0, 8).map((o) => {
      const x = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
      return { objetivoId: str(x.objetivo_id, 10), titulo: str(x.titulo, 200), kpi: str(x.kpi, 60), meta: numOrNull(x.meta), fecha: /^\d{4}-\d{2}-\d{2}$/.test(str(x.fecha, 10)) ? str(x.fecha, 10) : '', evidencia: str(x.evidencia, 300) };
    }).filter((o) => o.titulo),
    lineas: (Array.isArray(r.lineas) ? r.lineas : []).slice(0, 8).flatMap((l) => {
      const x = (l && typeof l === 'object' ? l : {}) as Record<string, unknown>;
      const servicio = str(x.servicio, 12) as DirectiveService;
      if (!SERVICES.includes(servicio)) return [];
      return [{ servicio, objetivo: str(x.objetivo, 300), horasMes: numOrNull(x.horasMes) ?? 0, acciones: strs(x.acciones, 240, 8) }];
    }),
    limites: { horasMesTotal: numOrNull(lim.horasMesTotal), adsPresupuestoMin: numOrNull(lim.adsPresupuestoMin), adsPresupuestoMax: numOrNull(lim.adsPresupuestoMax), noHacer: strs(lim.noHacer, 200, 12) },
    hipotesis: strs(r.hipotesis, 300, 8),
    riesgos: strs(r.riesgos, 300, 8),
    alternativaDescartada: alt && str(alt.que, 300) ? { que: str(alt.que, 300), porque: str(alt.porque, 400) } : null
  };
}

/** Las restricciones aceptadas del cliente entran literales en «noHacer» (auditoría M6: no se confía en la paráfrasis). */
export function withRestrictions(c: DirectionContent, restrictions: string[]): DirectionContent {
  const seen = new Set(c.limites.noHacer.map((x) => x.toLowerCase()));
  const extra = restrictions.map((r) => str(r, 200)).filter((r) => r && !seen.has(r.toLowerCase()));
  return { ...c, limites: { ...c.limites, noHacer: [...extra, ...c.limites.noHacer].slice(0, 20) } };
}

// --- Comprobaciones de código ----------------------------------------------------------------------------------------

export type DirectionCheck = { key: string; ok: boolean; detail: string };
export type CheckContext = {
  /** Horas al mes del contrato (suma de los proyectos del cliente); null si no se sabe. */
  hoursContract: number | null;
  /** Horas al mes del proyecto SEO (la línea SEO no puede pasar de ahí). */
  seoProjectHours: number | null;
  ads: ClientAdsLimits | null;
  /** Objetivos activos: código O1…, y el rango prudente-ambicioso de proposeTargets si hay línea base. */
  objectives: { code: string; low: number | null; high: number | null; lowerBetter: boolean }[];
  /** Hoy (AAAA-MM-DD); sin él, se usa la fecha del sistema. */
  today?: string;
};

/** ¿Es una fecha real (no 2027-02-30) y posterior a hoy? */
export function futureDate(d: string, today = new Date().toISOString().slice(0, 10)): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d && d > today;
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('es-ES');

export function checkDirection(c: DirectionContent, ctx: CheckContext): DirectionCheck[] {
  const out: DirectionCheck[] = [];
  const sum = c.lineas.reduce((a, l) => a + l.horasMes, 0);
  if (ctx.hoursContract !== null) {
    out.push({ key: 'horas', ok: sum <= ctx.hoursContract + 0.01, detail: `Líneas: ${fmt(sum)} h/mes de ${fmt(ctx.hoursContract)} contratadas.` });
  } else {
    out.push({ key: 'horas', ok: false, detail: 'No se saben las horas contratadas del cliente: revisa las horas de sus proyectos.' });
  }
  const seo = c.lineas.filter((l) => l.servicio === 'seo').reduce((a, l) => a + l.horasMes, 0);
  if (seo > 0 && ctx.seoProjectHours !== null) out.push({ key: 'horas_seo', ok: seo <= ctx.seoProjectHours + 0.01, detail: `SEO: ${fmt(seo)} h/mes de ${fmt(ctx.seoProjectHours)} del proyecto.` });
  const { adsPresupuestoMin: min, adsPresupuestoMax: max } = c.limites;
  if (min !== null || max !== null) {
    if (!ctx.ads?.agreed) out.push({ key: 'ads', ok: false, detail: 'Fija presupuesto de Google Ads sin un objetivo acordado con el cliente.' });
    else {
      const lo = ctx.ads.budgetMin ?? 0;
      const hi = ctx.ads.budgetMax ?? Number.POSITIVE_INFINITY;
      const ok = (min === null || (min >= lo && min <= hi)) && (max === null || (max >= lo && max <= hi)) && (min === null || max === null || min <= max);
      out.push({ key: 'ads', ok, detail: `Presupuesto de Ads ${min ?? '—'}-${max ?? '—'} frente al acordado ${ctx.ads.budgetMin ?? '—'}-${ctx.ads.budgetMax ?? '—'}.` });
    }
  }
  for (const o of c.objetivos) {
    if (!o.objetivoId) {
      if (o.fecha && !futureDate(o.fecha, ctx.today)) {
        out.push({ key: 'meta', ok: false, detail: `Objetivo nuevo «${o.titulo}»: la fecha ${o.fecha} no es válida o ya pasó (no se creará).` });
        continue;
      }
      out.push({ key: 'meta', ok: o.meta !== null && Boolean(o.fecha) && o.evidencia.length >= 8, detail: `Objetivo nuevo «${o.titulo}»: ${o.meta === null || !o.fecha ? 'falta meta o fecha' : o.evidencia.length < 8 ? 'falta el dato de partida' : 'con meta, fecha y dato'}.` });
      continue;
    }
    const ref = ctx.objectives.find((x) => x.code === o.objetivoId);
    if (!ref) {
      out.push({ key: 'meta', ok: false, detail: `«${o.objetivoId}» no es un objetivo activo del cliente.` });
      continue;
    }
    if (o.meta !== null && ref.low !== null && ref.high !== null) {
      const [lo, hi] = ref.lowerBetter ? [ref.high, ref.low] : [ref.low, ref.high];
      const ok = o.meta >= Math.min(lo, hi) * 0.9 && o.meta <= Math.max(lo, hi) * 1.1;
      out.push({ key: 'meta', ok, detail: `${o.objetivoId}: meta ${fmt(o.meta)} frente al rango prudente-ambicioso ${fmt(Math.min(lo, hi))}-${fmt(Math.max(lo, hi))}.` });
    }
  }
  out.push({ key: 'tesis', ok: c.tesis.length >= 15, detail: c.tesis.length >= 15 ? 'Tiene tesis.' : 'Falta la tesis del trimestre.' });
  out.push({ key: 'hipotesis', ok: c.hipotesis.length > 0, detail: c.hipotesis.length ? `${c.hipotesis.length} hipótesis.` : 'Falta al menos una hipótesis.' });
  out.push({ key: 'alternativa', ok: Boolean(c.alternativaDescartada), detail: c.alternativaDescartada ? 'Dice la alternativa descartada.' : 'Falta la alternativa descartada.' });
  const zero = c.lineas.filter((l) => !(l.horasMes > 0));
  if (zero.length) out.push({ key: 'horas_linea', ok: false, detail: `Líneas sin horas: ${zero.map((l) => l.servicio).join(', ')} (pon sus horas o quítalas).` });
  out.push({ key: 'lineas', ok: c.lineas.length > 0, detail: c.lineas.length ? `${c.lineas.length} líneas de servicio.` : 'No reparte horas entre servicios.' });
  return out;
}

// --- Vigencia y directrices ------------------------------------------------------------------------------------------

/**
 * La vigente: la aprobada de mayor trimestre que no sea posterior al actual (auditoría G5). Si el cliente aún no tiene
 * ninguna de ese tipo (su primera estrategia se aprobó para el trimestre siguiente), rige ya la primera aprobada
 * (revisor: si no, el cliente pasaría semanas sin estratega ni directrices).
 */
export function pickCurrent<T extends { quarter: string; status: string; version: number }>(rows: T[], now: Date): T | null {
  const cur = quarterOf(now);
  const ok = rows.filter((r) => r.status === 'aprobada');
  const byNewest = (a: T, b: T) => (a.quarter === b.quarter ? b.version - a.version : a.quarter < b.quarter ? 1 : -1);
  return ok.filter((r) => r.quarter <= cur).sort(byNewest)[0] ?? ok.sort((a, b) => (a.quarter === b.quarter ? b.version - a.version : a.quarter < b.quarter ? -1 : 1))[0] ?? null;
}

export function toDirectives(row: { id: string; quarter: string; decidedAt: Date | null; content: unknown }): ClientDirectives {
  const c = cleanDirection(row.content);
  return {
    directionId: row.id,
    quarter: row.quarter,
    approvedAt: row.decidedAt,
    thesis: c.tesis,
    hoursTotal: c.limites.horasMesTotal,
    lines: c.lineas.map((l) => ({ service: l.servicio, goal: l.objetivo, hoursMonth: l.horasMes })),
    adsBudgetMin: c.limites.adsPresupuestoMin,
    adsBudgetMax: c.limites.adsPresupuestoMax,
    noHacer: c.limites.noHacer
  };
}

/** Horas para un servicio: el mínimo entre las del proyecto y las de la directriz (auditoría G4). */
export function hoursWithDirective(projectHours: number | null, d: ClientDirectives | null, service: DirectiveService): number | null {
  const line = d?.lines.filter((l) => l.service === service).reduce((a, l) => a + l.hoursMonth, 0) ?? null;
  if (line === null || !d?.lines.some((l) => l.service === service)) return projectHours;
  return projectHours === null ? line : Math.min(projectHours, line);
}

/** Rondas de Enric en un trimestre (criterio del M3: ≤ 1). Cuentan los rechazos y las peticiones de cambio. */
export function roundsOf(rows: { quarter: string; status: string }[], quarter: string): number {
  return rows.filter((r) => r.quarter === quarter && (r.status === 'rechazada' || r.status === 'cambios')).length;
}

/** Lo que ve la pantalla de una estrategia (sin datos internos). */
export type DirectionView = {
  id: string;
  quarter: string;
  version: number;
  status: string;
  content: DirectionContent | null;
  checks: { key: string; ok: boolean; detail: string }[];
  reviewNote: string | null;
  error: string | null;
  reason: string | null;
  costUsd: number | null;
  createdAt: string;
  /** Es la que rige hoy (pickCurrent). */
  current: boolean;
};
