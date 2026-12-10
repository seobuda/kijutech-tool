import 'server-only';

// Agencia autónoma, fase 1 (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md §4.1, paso 1.5): verificación tras actuar.
// Cuando un agente hace algo solo (o tras una aprobación), se comprueba que el cambio llegó de verdad, SIN peticiones
// extra a ClickUp (regla de la caché): se mira la bandeja de salida (ops_clickup_outbox, estados pendiente/hecho/fallido)
// y los encargos (ops_requests con su tarea de ClickUp). Lo que no tiene verificador queda «sin_comprobar».
// Puerta (M4): nada de esto corre con «Agencia: confianza» apagada o con «Comprobar el resultado» en «no».
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, opsClickupOutbox, opsRequests } from '@/lib/db/schema';
import { actionVerifier, emitDecision, registerActionVerifier, type VerifyResult } from '@/lib/core/capabilities';
import { trustSwitch } from '@/lib/operaciones/trust';

export type VerifyOutcome = VerifyResult | { status: 'sin_comprobar'; detail: string };
export const VERIFY_RECHECK_MS = 2 * 60_000;
export const VERIFY_GIVEUP_MS = 30 * 60_000;

/** Junta los resultados de varias cosas creadas: un fallo manda; si alguna sigue pendiente, pendiente. Pura. */
export function combineVerify(parts: VerifyResult[]): VerifyResult {
  if (!parts.length) return { status: 'pendiente', detail: 'Sin referencias que comprobar' };
  const failed = parts.filter((p) => p.status === 'fallo');
  if (failed.length) return { status: 'fallo', detail: failed.map((p) => p.detail).join('; ').slice(0, 480) };
  const pending = parts.filter((p) => p.status === 'pendiente');
  if (pending.length) return { status: 'pendiente', detail: pending.map((p) => p.detail).join('; ').slice(0, 480) };
  return { status: 'ok', detail: parts.map((p) => p.detail).join('; ').slice(0, 480) };
}

/** Estado de un cambio en la bandeja de salida → resultado. Pura. */
export function outboxVerdict(row: { status: string; lastError: string | null } | null): VerifyResult {
  if (!row) return { status: 'fallo', detail: 'El cambio no está en la bandeja de salida' };
  if (row.status === 'hecho') return { status: 'ok', detail: 'ClickUp confirmó el cambio' };
  if (row.status === 'fallido') return { status: 'fallo', detail: `ClickUp no aceptó el cambio${row.lastError ? `: ${row.lastError.slice(0, 200)}` : ''}` };
  return { status: 'pendiente', detail: 'En la bandeja de salida, esperando a ClickUp' };
}

/** Estado de un encargo → resultado. Pura. */
export function requestVerdict(row: { status: string; clickupTaskId: string | null; errorMessage?: string | null } | null): VerifyResult {
  if (!row) return { status: 'fallo', detail: 'El encargo no existe' };
  if (row.status === 'creado' && row.clickupTaskId) return { status: 'ok', detail: 'Encargo creado en ClickUp' };
  if (row.status === 'error_sync') return { status: 'pendiente', detail: `ClickUp falló; se reintenta solo${row.errorMessage ? ` (${row.errorMessage.slice(0, 120)})` : ''}` };
  return { status: 'pendiente', detail: 'Encargo guardado, esperando a ClickUp' };
}

async function verifyOutbox(tenantId: string, refs: { kind: string; id: string }[]): Promise<VerifyResult> {
  const keys = refs.filter((r) => r.kind === 'outbox').map((r) => r.id);
  if (!keys.length) return { status: 'pendiente', detail: 'Sin referencia de la bandeja de salida' };
  const rows = await db.select({ key: opsClickupOutbox.dedupeKey, status: opsClickupOutbox.status, lastError: opsClickupOutbox.lastError }).from(opsClickupOutbox).where(and(eq(opsClickupOutbox.tenantId, tenantId), inArray(opsClickupOutbox.dedupeKey, keys)));
  return combineVerify(keys.map((k) => outboxVerdict(rows.find((r) => r.key === k) ?? null)));
}

async function verifyRequests(tenantId: string, refs: { kind: string; id: string }[]): Promise<VerifyResult> {
  const ids = refs.filter((r) => r.kind === 'request').map((r) => r.id);
  if (!ids.length) return { status: 'pendiente', detail: 'Sin encargos que comprobar' };
  const rows = await db.select({ id: opsRequests.id, status: opsRequests.status, clickupTaskId: opsRequests.clickupTaskId, errorMessage: opsRequests.errorMessage }).from(opsRequests).where(and(eq(opsRequests.tenantId, tenantId), inArray(opsRequests.id, ids)));
  return combineVerify(ids.map((id) => requestVerdict(rows.find((r) => r.id === id) ?? null)));
}

let registered = false;
/** Verificadores propios de Operaciones (se registran en el núcleo; otros módulos pueden registrar los suyos). */
export function registerOpsVerifiers(): void {
  if (registered) return;
  registered = true;
  registerActionVerifier('crear_encargo', (tenantId, _data, refs) => verifyRequests(tenantId, refs));
  for (const tool of ['reasignar_tarea', 'mover_fecha', 'comentar_tarea']) registerActionVerifier(tool, (tenantId, _data, refs) => verifyOutbox(tenantId, refs));
}

/** Comprueba una acción recién hecha. Sin verificador para la herramienta: «sin_comprobar». */
export async function verifyAction(tenantId: string, tool: string, data: Record<string, unknown>, refs: { kind: string; id: string }[] | undefined): Promise<VerifyOutcome> {
  registerOpsVerifiers();
  const fn = actionVerifier(tool);
  if (!fn) return { status: 'sin_comprobar', detail: 'Esta acción no tiene comprobación automática' };
  try {
    return await fn(tenantId, data, refs ?? []);
  } catch (e) {
    return { status: 'pendiente', detail: `No se pudo comprobar ahora: ${e instanceof Error ? e.message.slice(0, 120) : 'error'}` };
  }
}

/** Texto para el modelo según la verificación (solo con la puerta encendida). Pura. */
export function verifySuffix(v: VerifyOutcome): string {
  if (v.status === 'ok') return ' (hecho y comprobado)';
  if (v.status === 'pendiente') return ' (encolado, pendiente de comprobar: no lo des por hecho todavía)';
  if (v.status === 'fallo') return ` (ATENCIÓN: la comprobación falló: ${v.detail}. Dilo así.)`;
  return '';
}

/**
 * Planificador: repasa las acciones con verificación «pendiente» de más de 2 min; a los 30 min sin confirmar, «fallo» y
 * aviso a los oyentes (verificacion_fallida). Puerta: «Agencia: confianza» encendida y «Comprobar el resultado» en sí.
 */
export async function runActionVerify(tenantId: string, now = new Date()): Promise<{ checked: number; failed: number }> {
  const sw = await trustSwitch(tenantId);
  if (!sw.on || !sw.cfg.verify) return { checked: 0, failed: 0 };
  const rows = await db
    .select()
    .from(opsAgentActions)
    .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.verifyStatus, 'pendiente'), lt(opsAgentActions.executedAt, new Date(now.getTime() - VERIFY_RECHECK_MS)), isNull(opsAgentActions.revertedAt)))
    .limit(50);
  let failed = 0;
  for (const a of rows) {
    const p = (a.proposal ?? {}) as { tool?: string; data?: Record<string, unknown> };
    const refs = ((a.final ?? {}) as { refs?: { kind: string; id: string }[] }).refs ?? [];
    let v = await verifyAction(tenantId, a.tool ?? p.tool ?? '', p.data ?? {}, refs);
    const age = now.getTime() - (a.executedAt ?? a.createdAt).getTime();
    if (v.status === 'pendiente' && age >= VERIFY_GIVEUP_MS) v = { status: 'fallo', detail: `Sin confirmar tras 30 min: ${v.detail}` };
    if (v.status === 'pendiente') continue;
    const [upd] = await db
      .update(opsAgentActions)
      .set({ verifyStatus: v.status, verifyDetail: v.detail.slice(0, 500), verifiedAt: now })
      .where(and(eq(opsAgentActions.id, a.id), eq(opsAgentActions.verifyStatus, 'pendiente')))
      .returning({ id: opsAgentActions.id });
    if (upd && v.status === 'fallo') {
      failed++;
      await emitDecision({ tenantId, source: 'ops.agent_tool', refId: a.id, agentKey: a.agentKey, tool: a.tool, outcome: 'verificacion_fallida', before: a.proposal, after: null, note: v.detail, byName: 'Verificación', how: 'sistema', at: now });
    }
  }
  return { checked: rows.length, failed };
}

/** Cuántas verificaciones fallaron en una ventana (alarmas de la fase 1). */
export async function verifyFailuresSince(tenantId: string, since: Date): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(opsAgentActions)
    .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.verifyStatus, 'fallo'), sql`${opsAgentActions.verifiedAt} >= ${since}`));
  return Number(r?.n ?? 0);
}
