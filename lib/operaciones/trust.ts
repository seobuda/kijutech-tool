import 'server-only';

// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.1 y «Auditoría»): escalera de confianza por
// herramienta y agente, con las clases de acción como tope.
//   - Con «Agencia: confianza» APAGADA, `effectiveToolAutonomy` devuelve exactamente lo de siempre (`getToolAutonomy`):
//     el comportamiento no cambia (M4, con prueba).
//   - Encendida: la autonomía por agente si existe (clave en ops_settings) y siempre recortada por la clase de la acción
//     concreta (G3: editar una ficha quitando contactos es «borrar» y nunca es autónomo).
//   - M2: la estadística solo cuenta las decisiones del DUEÑO (decided_how NULL o 'dueno'): lo aprobado por un delegado o
//     por el plazo vencido no sube la escalera.
//   - Las reversiones y los fallos de verificación bajan la escalera (una sola basta).
import { createHash } from 'crypto';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, opsSettings } from '@/lib/db/schema';
import { clampAutonomy, type ActionClass, type AutonomyLevel } from '@/lib/core/action-classes';
import { emitDecision, readSwitch } from '@/lib/core/capabilities';

export const TRUST_SWITCH = 'agencia_confianza';

export type TrustCfg = { promoteMin: number; promotePct: number; demoteMin: number; demotePct: number; verify: boolean };
export const TRUST_DEFAULTS: TrustCfg = { promoteMin: 30, promotePct: 95, demoteMin: 10, demotePct: 80, verify: true };

export function trustCfg(cfg: Record<string, unknown>): TrustCfg {
  const n = (k: keyof TrustCfg) => (typeof cfg[k] === 'number' ? (cfg[k] as number) : (TRUST_DEFAULTS[k] as number));
  return { promoteMin: n('promoteMin'), promotePct: n('promotePct'), demoteMin: n('demoteMin'), demotePct: n('demotePct'), verify: typeof cfg.verify === 'boolean' ? cfg.verify : true };
}

export async function trustSwitch(tenantId: string): Promise<{ on: boolean; cfg: TrustCfg }> {
  const s = await readSwitch(tenantId, TRUST_SWITCH);
  return { on: s.on, cfg: trustCfg(s.cfg) };
}

// --- Claves de ops_settings (M6: varchar(100); si no cabe, se acorta con un hash estable) ---------------------------

export function agentAutonomyKey(tool: string, agentKey: string): string {
  const k = `agent_autonomy:tool:${tool}:agent:${agentKey}`;
  if (k.length <= 100) return k;
  const h = createHash('sha256').update(k).digest('hex').slice(0, 16);
  return `agent_autonomy:tool:${tool.slice(0, 40)}:agent:h${h}`.slice(0, 100);
}

async function readSetting(tenantId: string, key: string): Promise<string | null> {
  const [r] = await db.select({ value: opsSettings.value }).from(opsSettings).where(and(eq(opsSettings.tenantId, tenantId), eq(opsSettings.key, key))).limit(1);
  return r?.value ?? null;
}
async function writeSetting(tenantId: string, key: string, value: string): Promise<void> {
  await db
    .insert(opsSettings)
    .values({ tenantId, key, value })
    .onConflictDoUpdate({ target: [opsSettings.tenantId, opsSettings.key], set: { value, updatedAt: new Date() } });
}
const asAutonomy = (v: string | null): AutonomyLevel | null => (v === 'autonomo' || v === 'sombra' || v === 'aprobacion' ? v : null);

// --- Autonomía por herramienta (lo de siempre; antes en agent-capabilities.ts, que lo reexporta) ----------------------

const toolAutonomyKey = (tool: string) => `agent_autonomy:tool:${tool}`;

export async function getToolAutonomy(tenantId: string, tool: string): Promise<AutonomyLevel> {
  return asAutonomy(await readSetting(tenantId, toolAutonomyKey(tool))) ?? 'aprobacion';
}

/** M3: tope por clase al guardar. Una herramienta cuya clase no admite autonomía no se puede poner en «autónomo». */
export async function setToolAutonomy(tenantId: string, tool: string, level: AutonomyLevel, cls?: ActionClass): Promise<void> {
  if (cls && clampAutonomy(cls, level) !== level) throw new Error(`La clase «${cls}» no admite ese nivel de autonomía`);
  await writeSetting(tenantId, toolAutonomyKey(tool), level);
}

export async function getAgentToolAutonomy(tenantId: string, tool: string, agentKey: string): Promise<AutonomyLevel | null> {
  return asAutonomy(await readSetting(tenantId, agentAutonomyKey(tool, agentKey)));
}

/** Autonomía de una herramienta para un agente, recortada por la clase (M3: tope por clase al guardar). */
export async function setAgentToolAutonomy(tenantId: string, tool: string, agentKey: string, level: AutonomyLevel, cls: ActionClass): Promise<AutonomyLevel> {
  const effective = clampAutonomy(cls, level);
  await writeSetting(tenantId, agentAutonomyKey(tool, agentKey), effective);
  return effective;
}

/**
 * La autonomía con la que se ejecuta una acción. Apagado: `getToolAutonomy` con el tope de la clase (M8 de seguridad). Encendido: la del agente
 * (si existe) o la de la herramienta, siempre con el tope de la clase.
 */
export async function effectiveToolAutonomy(tenantId: string, tool: string, agentKey: string, cls: ActionClass, on?: boolean): Promise<AutonomyLevel> {
  const enabled = on ?? (await trustSwitch(tenantId)).on;
  const base = await getToolAutonomy(tenantId, tool);
  if (!enabled) return clampAutonomy(cls, base); // M8 (auditoría seguridad 11 dic): el tope por clase vale SIEMPRE
  const perAgent = await getAgentToolAutonomy(tenantId, tool, agentKey);
  return clampAutonomy(cls, perAgent ?? base);
}

// --- Estadística por herramienta y agente ---------------------------------------------------------------------------

export type ToolAgentStats = {
  tool: string;
  agentKey: string;
  actionClass: ActionClass | null;
  approved: number;
  corrected: number;
  rejected: number;
  auto: number;
  reverted: number;
  verifyFailed: number;
};

/** Agrupa las acciones de herramientas de agente; aprobadas/corregidas/rechazadas SOLO del dueño (M2). */
export async function getTrustStats(tenantId: string, days: number): Promise<ToolAgentStats[]> {
  const since = new Date(Date.now() - days * 86_400_000);
  const owner = sql`(${opsAgentActions.decidedHow} IS NULL OR ${opsAgentActions.decidedHow} = 'dueno')`;
  const rows = await db
    .select({
      tool: opsAgentActions.tool,
      agentKey: opsAgentActions.agentKey,
      cls: sql<string | null>`max(${opsAgentActions.actionClass})`,
      approved: sql<number>`count(*) FILTER (WHERE ${opsAgentActions.status} = 'aprobado' AND ${owner})::int`,
      corrected: sql<number>`count(*) FILTER (WHERE ${opsAgentActions.status} = 'corregido' AND ${owner})::int`,
      rejected: sql<number>`count(*) FILTER (WHERE ${opsAgentActions.status} = 'rechazado' AND ${owner})::int`,
      auto: sql<number>`count(*) FILTER (WHERE ${opsAgentActions.status} = 'auto')::int`,
      reverted: sql<number>`count(*) FILTER (WHERE ${opsAgentActions.revertedAt} IS NOT NULL)::int`,
      verifyFailed: sql<number>`count(*) FILTER (WHERE ${opsAgentActions.verifyStatus} = 'fallo')::int`
    })
    .from(opsAgentActions)
    .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.kind, 'agent_tool'), gte(opsAgentActions.createdAt, since), sql`${opsAgentActions.tool} IS NOT NULL`))
    .groupBy(opsAgentActions.tool, opsAgentActions.agentKey);
  return rows.map((r) => ({
    tool: r.tool ?? '',
    agentKey: r.agentKey ?? '',
    actionClass: (r.cls as ActionClass | null) ?? null,
    approved: Number(r.approved),
    corrected: Number(r.corrected),
    rejected: Number(r.rejected),
    auto: Number(r.auto),
    reverted: Number(r.reverted),
    verifyFailed: Number(r.verifyFailed)
  }));
}

/** ¿Proponer subir a autónomo esta pareja herramienta-agente? Pura (30 días de datos). */
export function shouldPromoteTool(s: ToolAgentStats, cls: ActionClass, current: AutonomyLevel, cfg: TrustCfg): boolean {
  if (current === 'autonomo') return false;
  if (clampAutonomy(cls, 'autonomo') !== 'autonomo') return false; // la clase no lo permite
  const decided = s.approved + s.corrected + s.rejected;
  if (decided < cfg.promoteMin) return false;
  if (s.reverted > 0 || s.verifyFailed > 0) return false;
  return (s.approved / decided) * 100 >= cfg.promotePct;
}

/** ¿Bajar sola a «con aprobación»? Pura (7 días): pocas aprobadas, o una reversión, o un fallo de verificación. */
export function shouldDemoteTool(s: ToolAgentStats, current: AutonomyLevel, cfg: TrustCfg): boolean {
  if (current !== 'autonomo') return false;
  if (s.reverted > 0 || s.verifyFailed > 0) return true;
  const decided = s.approved + s.corrected + s.rejected;
  return decided >= cfg.demoteMin && (s.approved / decided) * 100 < cfg.demotePct;
}

/** «Estuvo mal»: marca una acción autónoma como revertida por una persona (baja la escalera y avisa a los oyentes). */
export async function markReverted(tenantId: string, actionId: string, byName: string, note: string | null): Promise<boolean> {
  const [row] = await db
    .update(opsAgentActions)
    .set({ revertedAt: new Date(), revertedByName: byName.slice(0, 255), decisionNote: note?.slice(0, 2000) ?? null })
    .where(and(eq(opsAgentActions.id, actionId), eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.kind, 'agent_tool'), eq(opsAgentActions.status, 'auto'), sql`${opsAgentActions.revertedAt} IS NULL`))
    .returning();
  if (!row) return false;
  await emitDecision({ tenantId, source: 'ops.agent_tool', refId: row.id, agentKey: row.agentKey, tool: row.tool, outcome: 'revertido', before: row.proposal, after: null, note, byName, how: 'dueno', at: new Date() });
  return true;
}

// --- Ofertas de subida (botón ap:to:<código>) -----------------------------------------------------------------------
// El botón de Telegram solo lleva un código de 8 caracteres; la herramienta y el agente se guardan en ops_settings.
// Al pulsarlo: solo el dueño, caduca a los 7 días y se vuelve a evaluar con los datos de ese momento (M2).
export const TRUST_OFFER_TTL_MS = 7 * 86_400_000;
export type TrustOffer = { tool: string; agent: string; at: string };

export async function saveTrustOffer(tenantId: string, tool: string, agent: string, now = new Date()): Promise<string> {
  const code = createHash('sha256').update(`${tenantId}:${tool}:${agent}:${now.toISOString()}`).digest('hex').slice(0, 8);
  await writeSetting(tenantId, `trust_offer:${code}`, JSON.stringify({ tool, agent, at: now.toISOString() } satisfies TrustOffer));
  return code;
}

export async function readTrustOffer(tenantId: string, code: string): Promise<TrustOffer | null> {
  if (!/^[0-9a-f]{8}$/.test(code)) return null;
  const raw = await readSetting(tenantId, `trust_offer:${code}`);
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as TrustOffer;
    return typeof o.tool === 'string' && typeof o.agent === 'string' && typeof o.at === 'string' ? o : null;
  } catch {
    return null;
  }
}

/** ¿Ya no vale la oferta? Pura. */
export function offerExpired(o: TrustOffer, now: Date): boolean {
  const t = Date.parse(o.at);
  return !Number.isFinite(t) || now.getTime() - t > TRUST_OFFER_TTL_MS;
}
