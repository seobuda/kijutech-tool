import 'server-only';

// Google Ads · G7 (APR-07, lote 5B de la tanda 5): tasa de avisos útiles que recalibra sola, con una persona que aprueba.
// docs/ads/REVISION-FABLE-29NOV.md G7: «la única forma honesta de sostener la mejor herramienta del mundo con cifras».
//
// Con lo que la gente responde a cada hallazgo (y las marcas «era real» / «falsa» de la calibración) se calcula, por regla
// y por cuenta, qué parte de los avisos sirvió. Si una regla es ruidosa (por debajo del 60 % de útiles y no por azar), se
// propone mover su umbral hacia «más callado». La propuesta la aprueba o la descarta una persona de administración
// (Aprendizaje); nunca se cambia sola. Tras cada decisión la tasa de esa regla vuelve a contar desde cero.
//
// Lo que NO mide (se dice en pantalla): lo que no se avisó y luego fue un problema (la otra mitad, con los casos de oro y
// la repetición de 90 días), y los avisos que nadie respondió (no se cuentan ni como útiles ni como ruido).
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindingResponses, adsFindings, adsThresholdDecisions } from '@/lib/db/schema';
import { KIND_INFO, RESPONSES, type FindingKind, type ResponseKind } from '@/lib/ads/finding-rules';
import { mergeThresholds, THRESHOLD_LIMITS, type Thresholds } from '@/lib/ads/thresholds';
import { getSettingsRow, listAccounts } from '@/lib/ads/store';
import { findExample, loadCalibration, loadMarkRows } from '@/lib/ads/calibration-store';

// --- Clasificación de las respuestas (puro) -----------------------------------------------------------------------------

export type UsefulClass = 'util' | 'ruido' | 'criterio' | 'aplazado' | 'sin_respuesta';

/**
 * Qué dice cada respuesta del aviso (no de la persona), con los nombres del glosario:
 *  - útil: «Ya está arreglado», «Lo arreglo yo», «Crear tarea» (había que hacer algo) y «Esperando al cliente» (era real;
 *    falta un tercero);
 *  - ruido: «Falsa alarma» y «Ya lo sabía» (el aviso no hacía falta). Pero «Visto» (también `ya_lo_sabia`) en un aviso
 *    «Para que lo sepas» (`fyi`) es solo acuse de recibo: cuenta como criterio, ni útil ni ruido (revisor de la tanda 5);
 *  - criterio: «El cliente lo quiere así» (el aviso era correcto, la decisión es del cliente: ni útil ni ruido);
 *  - aplazado: «Posponer» (aún no se sabe).
 */
export const RESPONSE_CLASS: Record<ResponseKind, Exclude<UsefulClass, 'sin_respuesta'>> = {
  hecho: 'util',
  lo_hago_yo: 'util',
  encargar: 'util',
  esperando_cliente: 'util',
  no_es_problema: 'ruido',
  ya_lo_sabia: 'ruido',
  cliente_lo_quiere: 'criterio',
  posponer: 'aplazado'
};

/**
 * Lo que dijo la gente de un hallazgo: cuenta la última respuesta que no sea «Posponer», después de la última reapertura
 * (reabrir deshace la respuesta anterior). Solo aplazamientos → aplazado; nada → sin respuesta.
 */
export function classifyFinding(responses: { response: string; createdAt: Date }[], reopenedAt: Date[] = [], fyi = false): UsefulClass {
  const cut = reopenedAt.reduce((m, d) => Math.max(m, d.getTime()), -Infinity);
  const live = responses.filter((r) => r.createdAt.getTime() > cut && (RESPONSES as readonly string[]).includes(r.response)).sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
  const decisive = live.filter((r) => r.response !== 'posponer');
  if (decisive.length) {
    const last = decisive[decisive.length - 1].response as ResponseKind;
    return fyi && last === 'ya_lo_sabia' ? 'criterio' : RESPONSE_CLASS[last];
  }
  return live.length ? 'aplazado' : 'sin_respuesta';
}

// --- Tasa y veredicto (puro) --------------------------------------------------------------------------------------------

/** Parte de avisos útiles por debajo de la cual una regla es ruidosa (la condición del día 17 del encendido: 60 %). */
export const USEFUL_TARGET = 0.6;
/** Respuestas que dicen útil o ruido (con las marcas) por debajo de las que no se dice nada. */
export const MIN_DECIDED = 5;
/** Días hacia atrás que se miran. */
export const USEFUL_WINDOW_DAYS = 90;

/** Intervalo de Wilson al 95 % de una proporción (k de n). n = 0 → [0, 1]. */
export function wilson(k: number, n: number, z = 1.96): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = k / n;
  const den = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return { low: Math.max(0, mid - half), high: Math.min(1, mid + half) };
}

export type UsefulCounts = { util: number; ruido: number; criterio: number; aplazado: number; sinRespuesta: number; resueltoSolo: number; marcasReal: number; marcasFalsa: number };
export type UsefulVerdict = 'sin_datos' | 'util' | 'dudosa' | 'ruidosa';

const emptyCounts = (): UsefulCounts => ({ util: 0, ruido: 0, criterio: 0, aplazado: 0, sinRespuesta: 0, resueltoSolo: 0, marcasReal: 0, marcasFalsa: 0 });
const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Útiles y ruido (respuestas y marcas) → tasa, intervalo y veredicto, con su texto. */
export function usefulVerdict(c: UsefulCounts): { decided: number; useful: number; rate: number | null; low: number | null; high: number | null; verdict: UsefulVerdict; text: string } {
  const useful = c.util + c.marcasReal;
  const decided = useful + c.ruido + c.marcasFalsa;
  if (decided < MIN_DECIDED) {
    return { decided, useful, rate: decided ? useful / decided : null, low: null, high: null, verdict: 'sin_datos', text: `Sin datos: ${decided} respuesta${decided === 1 ? '' : 's'} que diga${decided === 1 ? '' : 'n'} si sirvió (hacen falta ${MIN_DECIDED}).` };
  }
  const rate = useful / decided;
  const { low, high } = wilson(useful, decided);
  const base = { decided, useful, rate, low, high };
  if (rate >= USEFUL_TARGET) return { ...base, verdict: 'util', text: `Útil: ${useful} de ${decided} avisos sirvieron (${pct(rate)}).` };
  if (high < USEFUL_TARGET) return { ...base, verdict: 'ruidosa', text: `Ruidosa: solo ${useful} de ${decided} avisos sirvieron (${pct(rate)}; con estos datos, como mucho un ${pct(high)}, por debajo del ${pct(USEFUL_TARGET)}).` };
  return { ...base, verdict: 'dudosa', text: `Por debajo del ${pct(USEFUL_TARGET)} (${useful} de ${decided}, ${pct(rate)}), pero con tan pocas respuestas puede ser azar: entre un ${pct(low)} y un ${pct(high)}.` };
}

// --- Propuesta de umbral (puro) -----------------------------------------------------------------------------------------

/** El umbral que hace más callada cada regla y cómo se mueve un paso (siempre hacia avisar menos). */
export const KNOBS: Partial<Record<FindingKind, { key: keyof Thresholds; step: (v: number) => number; why: string }>> = {
  campana_parada_desbocada: { key: 'caidaPct', step: (v) => v + 0.1, why: 'pide una caída de impresiones mayor frente a la semana anterior' },
  ritmo_gasto: { key: 'ritmoBanda', step: (v) => v * 1.5, why: 'ensancha la banda del ritmo desde el día 16; si el ruido llega en la primera quincena, las bandas de los días 1 a 15 se cambian a mano en Ajustes' },
  pausado_aportaba: { key: 'pausadoPct', step: (v) => v * 2, why: 'solo avisa si lo pausado aportaba más parte de los leads' },
  medicion_rota: { key: 'medicionAlfa', step: (v) => v / 10, why: 'pide una racha a cero diez veces más improbable antes de llamarla rota' },
  lead_no_llega: { key: 'leadsAlfa', step: (v) => v / 10, why: 'pide un silencio de leads diez veces más improbable' },
  llamadas: { key: 'llamadasAlfa', step: (v) => v / 10, why: 'pide un silencio de llamadas diez veces más improbable' },
  lanzamiento: { key: 'lanzamientoFactorCpa', step: (v) => v + 1, why: 'espera a más gasto sin el primer lead' },
  rechazo_con_gasto: { key: 'rechazoPctInterrupcion', step: (v) => v * 2, why: 'interrumpe solo si el rechazo se lleva más parte del gasto (el resto va al parte)' },
  termino_come_gasto: { key: 'terminosNuevoPctDia', step: (v) => v * 1.5, why: 'pide que el término nuevo se lleve más parte del gasto del día' },
  caida_leads: { key: 'diagMinCambio', step: (v) => v + 0.1, why: 'pide un cambio mayor de leads o de CPL' }
};
/** Por qué no hay umbral que tocar en las demás. */
export const NO_KNOB: Partial<Record<FindingKind, string>> = {
  cuenta_no_sirve: 'Es un hecho comprobado, no un umbral: si avisa de más, falla la comprobación (díselo al técnico).',
  landing_caida: 'Es un hecho comprobado, no un umbral: si avisa de más, falla la comprobación de la página (díselo al técnico).',
  fuente_sin_datos: 'Es un hecho de nuestras descargas, no un umbral: si avisa de más, díselo al técnico.',
  cambio_ajeno: 'No tiene un umbral que lo haga más callado. Si avisa de cambios de la propia agencia, añade sus correos o su dominio en Ajustes; si es el cliente, «El cliente lo quiere así».',
  lote_terminos: 'Es la rutina semanal de términos, no una alarma.'
};

/** Redondeo a 3 cifras significativas (0,15 y no 0,15000000000000002). */
const nice = (v: number) => Number(v.toPrecision(3));

export type ThresholdProposal = { key: keyof Thresholds; label: string; from: number; to: number; text: string };

/** Un paso hacia «más callado» del umbral de la regla, dentro de sus límites; null + motivo si no hay propuesta. */
export function proposeThreshold(kind: FindingKind, t: Thresholds): { proposal: ThresholdProposal | null; reason: string | null } {
  const k = KNOBS[kind];
  if (!k) return { proposal: null, reason: NO_KNOB[kind] ?? 'Sin umbral que ajustar.' };
  const lim = THRESHOLD_LIMITS[k.key];
  const from = t[k.key];
  const to = nice(Math.min(lim.max, Math.max(lim.min, k.step(from))));
  if (to === from) return { proposal: null, reason: `«${lim.label}» ya está en su límite (${from}): revisa la regla con el técnico.` };
  return { proposal: { key: k.key, label: lim.label, from, to, text: `Propuesta: «${lim.label}» de ${String(from).replace('.', ',')} a ${String(to).replace('.', ',')} (${k.why}).` }, reason: null };
}

// --- Recuento por regla y por cuenta (puro) -----------------------------------------------------------------------------

/** Un hallazgo ya clasificado. */
export type FindingFact = { kind: FindingKind; accountId: string; cls: UsefulClass; startedAt: Date; resolvedAlone: boolean; /** Horas hasta la primera respuesta (null sin respuesta). */ hours: number | null };
/** Una marca de la calibración ya resuelta (regla y cuenta). */
export type MarkFact = { kind: FindingKind; accountId: string; mark: 'real' | 'falsa'; at: Date };

export type AccountUsefulness = UsefulCounts & { accountId: string; name: string; decided: number; useful: number };
export type KindUsefulness = UsefulCounts & {
  kind: FindingKind;
  label: string;
  n: number;
  decided: number;
  useful: number;
  rate: number | null;
  low: number | null;
  high: number | null;
  verdict: UsefulVerdict;
  text: string;
  /** Mediana de horas hasta la primera respuesta. */
  medianHours: number | null;
  /** Desde cuándo cuenta (la última decisión sobre su umbral o el inicio de la ventana). */
  since: string;
  sinceDecision: boolean;
  accounts: AccountUsefulness[];
  /** Si el ruido viene casi todo de una cuenta, se dice (quizá es la cuenta y no la regla). */
  concentration: string | null;
  proposal: ThresholdProposal | null;
  /** Por qué no hay propuesta (solo si la regla es ruidosa). */
  noProposal: string | null;
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function add(c: UsefulCounts, f: FindingFact) {
  if (f.cls === 'util') c.util++;
  else if (f.cls === 'ruido') c.ruido++;
  else if (f.cls === 'criterio') c.criterio++;
  else if (f.cls === 'aplazado') c.aplazado++;
  else {
    c.sinRespuesta++;
    if (f.resolvedAlone) c.resueltoSolo++;
  }
}

/**
 * Recuento por regla: los hallazgos y las marcas desde `sinceOf(kind)` (la última decisión sobre su umbral, o el inicio de
 * la ventana), su veredicto y, si es ruidosa, la propuesta de umbral con los umbrales de hoy.
 */
export function tallyUsefulness(
  facts: FindingFact[],
  marks: MarkFact[],
  opts: { from: Date; decidedAt: Partial<Record<FindingKind, Date>>; names: Map<string, string>; t: Thresholds }
): Record<FindingKind, KindUsefulness> {
  const out = {} as Record<FindingKind, KindUsefulness>;
  for (const kind of Object.keys(KIND_INFO) as FindingKind[]) {
    const dec = opts.decidedAt[kind];
    const since = dec && dec > opts.from ? dec : opts.from;
    const fs = facts.filter((f) => f.kind === kind && f.startedAt >= since);
    const ms = marks.filter((m) => m.kind === kind && m.at >= since);
    const c = emptyCounts();
    const per = new Map<string, UsefulCounts>();
    const of = (id: string) => per.get(id) ?? (per.set(id, emptyCounts()), per.get(id)!);
    for (const f of fs) {
      add(c, f);
      add(of(f.accountId), f);
    }
    for (const m of ms) {
      if (m.mark === 'real') {
        c.marcasReal++;
        of(m.accountId).marcasReal++;
      } else {
        c.marcasFalsa++;
        of(m.accountId).marcasFalsa++;
      }
    }
    const v = usefulVerdict(c);
    const accounts: AccountUsefulness[] = [...per].map(([accountId, a]) => ({ ...a, accountId, name: opts.names.get(accountId) ?? 'Cuenta', useful: a.util + a.marcasReal, decided: a.util + a.marcasReal + a.ruido + a.marcasFalsa })).sort((x, y) => y.ruido + y.marcasFalsa - (x.ruido + x.marcasFalsa) || x.name.localeCompare(y.name));
    const noise = c.ruido + c.marcasFalsa;
    const top = accounts[0];
    const topNoise = top ? top.ruido + top.marcasFalsa : 0;
    const concentration = accounts.length > 1 && noise >= 3 && topNoise / noise >= 0.6 ? `El ruido viene sobre todo de «${top.name}» (${topNoise} de ${noise}): quizá es esa cuenta y no la regla. Mírala antes de cambiar el umbral para todas.` : null;
    const p = v.verdict === 'ruidosa' ? proposeThreshold(kind, opts.t) : { proposal: null, reason: null };
    out[kind] = {
      ...c,
      kind,
      label: KIND_INFO[kind].label,
      n: KIND_INFO[kind].n,
      ...v,
      medianHours: median(fs.map((f) => f.hours).filter((h): h is number => h !== null)),
      since: since.toISOString(),
      sinceDecision: Boolean(dec && dec > opts.from),
      accounts,
      concentration,
      proposal: p.proposal,
      noProposal: p.reason
    };
  }
  return out;
}

// --- Con la base de datos -----------------------------------------------------------------------------------------------

/** Fechas de las reaperturas guardadas en la evidencia (`evidence.reopened[].at`). */
function reopenDates(evidence: unknown): Date[] {
  const list = (evidence as { reopened?: unknown } | null)?.reopened;
  if (!Array.isArray(list)) return [];
  return list.map((e) => new Date(String((e as { at?: unknown })?.at ?? ''))).filter((d) => Number.isFinite(d.getTime()));
}

/** Hallazgos de la ventana (cuentas del modo actual) con sus respuestas, ya clasificados. */
async function loadFacts(tenantId: string, simulated: boolean, from: Date): Promise<FindingFact[]> {
  const rows = await db
    .select({ id: adsFindings.id, kind: adsFindings.kind, accountId: adsFindings.accountId, status: adsFindings.status, startedAt: adsFindings.episodeStartedAt, evidence: adsFindings.evidence })
    .from(adsFindings)
    .innerJoin(adsAccounts, eq(adsAccounts.id, adsFindings.accountId))
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsAccounts.simulated, simulated), gte(adsFindings.episodeStartedAt, from)));
  if (!rows.length) return [];
  const byFinding = new Map<string, { response: string; createdAt: Date }[]>();
  // Por tandas de 500 ids: con 25 cuentas y 90 días caben de sobra en una o dos.
  for (let i = 0; i < rows.length; i += 500) {
    const ids = rows.slice(i, i + 500).map((r) => r.id);
    const rs = await db
      .select({ findingId: adsFindingResponses.findingId, response: adsFindingResponses.response, createdAt: adsFindingResponses.createdAt })
      .from(adsFindingResponses)
      .where(and(eq(adsFindingResponses.tenantId, tenantId), inArray(adsFindingResponses.findingId, ids)));
    for (const r of rs) byFinding.set(r.findingId, [...(byFinding.get(r.findingId) ?? []), r]);
  }
  return rows
    .filter((r) => r.accountId && r.kind in KIND_INFO)
    .map((r) => {
      const rs = byFinding.get(r.id) ?? [];
      const first = rs.reduce<Date | null>((m, x) => (!m || x.createdAt < m ? x.createdAt : m), null);
      const cls = classifyFinding(rs, reopenDates(r.evidence), (r.evidence as { fyi?: unknown } | null)?.fyi === true);
      return { kind: r.kind as FindingKind, accountId: r.accountId!, cls, startedAt: r.startedAt, resolvedAlone: cls === 'sin_respuesta' && r.status === 'resuelto', hours: first ? Math.max(0, (first.getTime() - r.startedAt.getTime()) / 3_600_000) : null };
    });
}

/** Las marcas de la calibración, con su regla y su cuenta (las copiadas de antes se buscan en la repetición guardada). */
async function loadMarkFacts(tenantId: string, accountIds: Set<string>, from: Date): Promise<MarkFact[]> {
  const rows = (await loadMarkRows(tenantId)).filter((m) => m.markedAt >= from);
  // Solo las marcas copiadas de antes (sin regla ni cuenta) necesitan la repetición guardada; las que ya no están en ella
  // no se pueden atribuir y quedan fuera de la tasa.
  const st = rows.some((m) => !m.kind || !m.accountId) ? await loadCalibration(tenantId) : null;
  const out: MarkFact[] = [];
  for (const m of rows) {
    if (m.markedAt < from) continue;
    const where = m.kind && m.accountId ? { kind: m.kind as FindingKind, accountId: m.accountId } : findExample(st, m.id);
    if (!where || !(where.kind in KIND_INFO) || !accountIds.has(where.accountId)) continue;
    out.push({ kind: where.kind, accountId: where.accountId, mark: m.mark, at: m.markedAt });
  }
  return out;
}

export type ThresholdDecisionRow = { id: string; kind: FindingKind; label: string; thresholdKey: string; from: number; to: number; decision: 'aprobada' | 'descartada'; useful: number; noise: number; note: string | null; by: string | null; at: string };

async function loadDecisions(tenantId: string): Promise<ThresholdDecisionRow[]> {
  const rows = await db.select().from(adsThresholdDecisions).where(eq(adsThresholdDecisions.tenantId, tenantId)).orderBy(desc(adsThresholdDecisions.decidedAt)).limit(200);
  return rows
    .filter((r) => r.kind in KIND_INFO)
    .map((r) => ({ id: r.id, kind: r.kind as FindingKind, label: KIND_INFO[r.kind as FindingKind].label, thresholdKey: r.thresholdKey, from: Number(r.fromValue), to: Number(r.toValue), decision: r.decision === 'aprobada' ? 'aprobada' : 'descartada', useful: r.useful, noise: r.noise, note: r.note, by: r.decidedByName, at: r.decidedAt.toISOString() }));
}

export type UsefulnessView = { simulated: boolean; from: string; kinds: KindUsefulness[]; decisions: ThresholdDecisionRow[]; totals: { decided: number; useful: number; rate: number | null; sinRespuesta: number } };

/** Lo que enseña Aprendizaje: la tasa de cada regla (en el orden del catálogo), las propuestas y las decisiones. */
export async function usefulnessView(tenantId: string, now: Date = new Date()): Promise<UsefulnessView> {
  const settings = await getSettingsRow(tenantId);
  const simulated = settings?.authMode === 'sim';
  const from = new Date(now.getTime() - USEFUL_WINDOW_DAYS * 86_400_000);
  const accounts = await listAccounts(tenantId, { simulated });
  const names = new Map(accounts.map((a) => [a.id, a.name ?? a.customerId]));
  const [facts, marks, decisions] = await Promise.all([loadFacts(tenantId, simulated, from), loadMarkFacts(tenantId, new Set(names.keys()), from), loadDecisions(tenantId)]);
  const decidedAt: Partial<Record<FindingKind, Date>> = {};
  for (const d of decisions) if (!decidedAt[d.kind]) decidedAt[d.kind] = new Date(d.at);
  const byKind = tallyUsefulness(facts, marks, { from, decidedAt, names, t: mergeThresholds((settings?.state as { thresholds?: unknown } | undefined)?.thresholds) });
  const kinds = Object.values(byKind).sort((x, y) => x.n - y.n);
  const decided = kinds.reduce((s, k) => s + k.decided, 0);
  const useful = kinds.reduce((s, k) => s + k.useful, 0);
  return { simulated, from: from.toISOString(), kinds, decisions: decisions.slice(0, 20), totals: { decided, useful, rate: decided ? useful / decided : null, sinRespuesta: kinds.reduce((s, k) => s + k.sinRespuesta, 0) } };
}

/** Solo la tasa por regla (para la calibración de Ajustes). */
export async function usefulByKind(tenantId: string, now: Date = new Date()): Promise<Record<FindingKind, KindUsefulness>> {
  const v = await usefulnessView(tenantId, now);
  return Object.fromEntries(v.kinds.map((k) => [k.kind, k])) as Record<FindingKind, KindUsefulness>;
}

/** Error con un mensaje para el usuario (el resto, genérico). */
export class UsefulnessError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

/**
 * Aprobar o descartar la propuesta de umbral de una regla. Se recalcula en el servidor (nunca se fía del navegador) y debe
 * coincidir con lo que vio la persona (`expectTo`): si cambió entretanto, no se aplica. Aprobar cambia el umbral con el
 * guardado normal de Ajustes (dentro de sus límites); las dos dejan rastro y la tasa de esa regla vuelve a contar.
 */
export async function decideThresholdProposal(
  tenantId: string,
  kind: FindingKind,
  decision: 'aprobada' | 'descartada',
  expect: { key: string; to: number },
  user: { id: number; name: string },
  note: string | null,
  apply: (key: keyof Thresholds, value: number) => Promise<void>
): Promise<ThresholdProposal> {
  // Revisor: en una transacción con un candado por agencia y aviso. Dos personas aprobando a la vez: la segunda espera,
  // recalcula, ve la decisión de la primera (la cuenta se reinició) y no encuentra propuesta. El rastro se escribe antes
  // de cambiar el umbral: si el cambio falla, la transacción deshace el rastro; nunca queda un umbral movido sin rastro.
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`ads_umbral:${tenantId}:${kind}`}))`);
    const view = await usefulnessView(tenantId);
    const k = view.kinds.find((x) => x.kind === kind);
    const p = k?.proposal;
    if (!k || !p) throw new UsefulnessError('Ya no hay ninguna propuesta para ese aviso: recarga la página.');
    if (p.key !== expect.key || p.to !== expect.to) throw new UsefulnessError('La propuesta ha cambiado desde que abriste la página: recarga y vuelve a mirarla.');
    // Fable (tanda 5, B1): los umbrales son de toda la agencia. Con datos simulados no se cambia ninguno de verdad.
    if (decision === 'aprobada' && view.simulated) throw new UsefulnessError('En modo simulado no se cambian los umbrales de verdad: las cifras son de cuentas de prueba.');
    await tx.insert(adsThresholdDecisions).values({
      tenantId,
      kind,
      thresholdKey: p.key,
      fromValue: String(p.from),
      toValue: String(p.to),
      decision,
      useful: k.useful,
      noise: k.decided - k.useful,
      note: note ? note.slice(0, 500) : null,
      decidedBy: user.id,
      decidedByName: user.name.slice(0, 120)
    });
    if (decision === 'aprobada') await apply(p.key, p.to);
    return p;
  });
}
