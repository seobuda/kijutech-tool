import 'server-only';

// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.1, paso 1.9): bloque priorizado al principio
// del parte de la mañana. Prioridad POR CÓDIGO, sin IA (ordenar no necesita IA). Tres bloques:
//   «Necesita tu decisión hoy» (máx. maxDecide), «Ha fallado» (máx. maxFailed) y «Ha salido bien» (una línea).
// Lo delegado y en plazo no sale (no espera de ti). Solo se usa con «Agencia: resumen priorizado» encendida (lo comprueba
// reports.ts); se registra en wireApp() con setMorningBriefProvider.
import { and, eq, gte, isNull, like, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, opsApprovalAssignments, opsHealthIncidents } from '@/lib/db/schema';
import { readSwitch } from '@/lib/core/capabilities';
import { getParaTi, KINDS, type KindKey, type ParaTiEntry } from '@/lib/inicio/para-ti';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Clases que salen hacia fuera: suman prioridad. Por tipo de entrada de Para ti (aproximación sin leer cada elemento). */
const OUTWARD_KINDS = new Set<KindKey>(['mensajes', 'correos']);

export type RankCtx = { now: Date };
export type Ranked = ParaTiEntry & { score: number };

/**
 * Ordena lo que espera decisión. Puntos: urgente 3 · espera de más de 24 h (plazo vencido) 2 · sale hacia un cliente 1.
 * Excluye lo delegado y en plazo. Empate: lo que más espera primero. Pura.
 */
export function rankItems(items: ParaTiEntry[], ctx: RankCtx): Ranked[] {
  return items
    .filter((e) => !e.delegated)
    .map((e) => {
      const waitH = (ctx.now.getTime() - e.since.getTime()) / 3_600_000;
      const score = (e.urgent ? 3 : 0) + (waitH >= 24 ? 2 : 0) + (OUTWARD_KINDS.has(e.kind) ? 1 : 0);
      return { ...e, score };
    })
    .sort((a, b) => b.score - a.score || a.since.getTime() - b.since.getTime());
}

/** Las tres partes del bloque, ya en HTML (pura, para las pruebas). */
export function briefLines(p: { decide: Ranked[]; totalDecide: number; failed: string[]; good: { auto: number; delegated: number } }, max: { decide: number; failed: number }): string[] {
  const out: string[] = [];
  if (p.decide.length) {
    const top = p.decide.slice(0, max.decide).map((e) => `• ${e.urgent ? '🔴 ' : ''}${esc(KINDS[e.kind].label)}: ${esc(e.title.slice(0, 90))}${e.clientName ? ` <i>(${esc(e.clientName)})</i>` : ''}`);
    const more = p.totalDecide > max.decide ? `\n<i>…y ${p.totalDecide - max.decide} más en Para ti.</i>` : '';
    out.push(`🎯 <b>Necesita tu decisión hoy</b>\n${top.join('\n')}${more}`);
  }
  if (p.failed.length) out.push(`⚠️ <b>Ha fallado</b>\n${p.failed.slice(0, max.failed).map((f) => `• ${esc(f)}`).join('\n')}`);
  const good: string[] = [];
  if (p.good.auto) good.push(`${p.good.auto} acción(es) de los agentes hechas y comprobadas`);
  if (p.good.delegated) good.push(`${p.good.delegated} aprobación(es) resueltas por el equipo`);
  if (good.length) out.push(`✅ <b>Ha salido bien</b> (24 h): ${good.join(' · ')}.`);
  return out;
}

export async function buildPriorityBrief(tenantId: string, now: Date): Promise<{ lines: string[]; notable: boolean }> {
  const sw = await readSwitch(tenantId, 'agencia_resumen');
  const max = { decide: Number(sw.cfg.maxDecide ?? 5) || 5, failed: Number(sw.cfg.maxFailed ?? 3) || 3 };
  const since = new Date(now.getTime() - 86_400_000);
  const [pt, incidents, verifyFails, autoOk, delegated] = await Promise.all([
    getParaTi(tenantId),
    db.select({ title: opsHealthIncidents.title }).from(opsHealthIncidents).where(and(eq(opsHealthIncidents.tenantId, tenantId), isNull(opsHealthIncidents.resolvedAt), like(opsHealthIncidents.checkKey, 'agencia_%'))),
    db
      .select({ summary: opsAgentActions.summary, detail: opsAgentActions.verifyDetail })
      .from(opsAgentActions)
      .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.verifyStatus, 'fallo'), gte(opsAgentActions.verifiedAt, since)))
      .limit(10),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(opsAgentActions)
      .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.status, 'auto'), eq(opsAgentActions.verifyStatus, 'ok'), gte(opsAgentActions.createdAt, since))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(opsApprovalAssignments)
      .where(and(eq(opsApprovalAssignments.tenantId, tenantId), eq(opsApprovalAssignments.status, 'decidida'), eq(opsApprovalAssignments.assigneeType, 'persona'), sql`${opsApprovalAssignments.decidedVia} IN ('telegram', 'panel')`, gte(opsApprovalAssignments.closedAt, since)))
  ]);
  const ranked = rankItems(pt.entries, { now });
  const failed = [...incidents.map((i) => i.title), ...verifyFails.map((v) => `No se pudo comprobar: ${v.summary.slice(0, 80)}`)];
  const lines = briefLines({ decide: ranked, totalDecide: ranked.length, failed, good: { auto: Number(autoOk[0]?.n ?? 0), delegated: Number(delegated[0]?.n ?? 0) } }, max);
  return { lines, notable: ranked.some((r) => r.score >= 3) || failed.length > 0 };
}
