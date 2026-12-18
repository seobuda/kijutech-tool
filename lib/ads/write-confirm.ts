import 'server-only';

// Módulo Google Ads · planes de escritura y billetes de confirmación (30 nov 2026; diseño «Conexión OAuth y bloqueo de
// escrituras», G2 de la auditoría). Enric: «a menos que autoricemos un cambio con confirmación previa, que no se haga
// ningún cambio en Google Ads; la IA nunca».
//
//  - `createWritePlan`: «Aplicar» guarda el plan (operaciones EXACTAS, su huella, cuenta, persona, resumen legible) en
//    estado «pendiente», con caducidad de 10 min. SOLO lo importa lib/ads/write-actions.ts (acciones con guard, hechas por
//    una persona en el panel): barrera en tests/arquitectura-guardrails.test.ts. Nada de la IA, el bot, el planificador ni
//    los avisos puede crear un plan.
//  - Gastar el billete está aparte, en write-ticket.ts (solo lo llama lib/ads/client.ts, que fabrica la «prueba» sin la que
//    `googleAds:mutate` no sale).
//  - Lo demás (leer un plan pendiente, anularlo) no escribe en Google Ads.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsWriteConfirmations, type AdsWriteConfirmationRow } from '@/lib/db/schema';
import { opsHash, PLAN_TTL_MINUTES, type MutateOperation } from '@/lib/ads/write-rules';

export type WritePlanKind = 'ppc' | 'negativas' | 'deshacer' | 'pausar' | 'reanudar' | 'laboratorio' | 'alta_lab' | 'crear_prueba' | 'retirar_prueba';
export type WritePlanInput = { kind: WritePlanKind; accountId: string; customerId: string; operations: MutateOperation[]; summary: string; lines: string[]; context: Record<string, unknown> };
export type SavedPlan = { ticketId: string; summary: string; lines: string[]; expiresAt: string; operations: number; validationOnly?:boolean };

/** «Aplicar»: guarda el plan que la persona va a ver. Anula los pendientes que esa persona tuviera en la misma cuenta. */
export async function createWritePlan(tenantId: string, userId: number, plan: WritePlanInput, now = new Date()): Promise<SavedPlan> {
  if (!Number.isInteger(userId) || userId <= 0) throw new Error('Un plan de escritura solo lo crea una persona.');
  await db
    .update(adsWriteConfirmations)
    .set({ status: 'anulada' })
    .where(and(eq(adsWriteConfirmations.tenantId, tenantId), eq(adsWriteConfirmations.userId, userId), eq(adsWriteConfirmations.accountId, plan.accountId), eq(adsWriteConfirmations.status, 'pendiente')));
  const expiresAt = new Date(plan.kind==='laboratorio'||plan.kind==='alta_lab'||plan.kind==='crear_prueba'||plan.kind==='retirar_prueba'
    ? Math.min(now.getTime(), Number((plan.context.before as {checkedAt:number}).checkedAt))+60_000
    : plan.kind==='ppc' ? now.getTime()+120000 : now.getTime() + PLAN_TTL_MINUTES * 60_000);
  const [row] = await db
    .insert(adsWriteConfirmations)
    .values({
      tenantId,
      accountId: plan.accountId,
      customerId: plan.customerId,
      userId,
      kind: plan.kind,
      operations: plan.operations,
      opsHash: opsHash(plan.operations),
      summary: plan.summary.slice(0, 2000),
      lines: plan.lines.slice(0, 200).map((l) => l.slice(0, plan.kind === 'ppc' ? 5000 : 300)),
      context: plan.context,
      createdAt: now,
      expiresAt
    })
    .returning({ id: adsWriteConfirmations.id });
  return { ticketId: row.id, summary: plan.summary, lines: plan.lines.slice(0, 200), expiresAt: expiresAt.toISOString(), operations: plan.operations.length, validationOnly:plan.kind==='laboratorio' };
}

export async function getPlan(tenantId: string, id: string): Promise<AdsWriteConfirmationRow | null> {
  const [r] = await db
    .select()
    .from(adsWriteConfirmations)
    .where(and(eq(adsWriteConfirmations.tenantId, tenantId), eq(adsWriteConfirmations.id, id)))
    .limit(1);
  return r ?? null;
}

export async function setPlanStatus(tenantId: string, id: string, status: 'anulada' | 'caducada', onlyIfPending = true): Promise<void> {
  await db
    .update(adsWriteConfirmations)
    .set({ status })
    .where(and(eq(adsWriteConfirmations.tenantId, tenantId), eq(adsWriteConfirmations.id, id), onlyIfPending ? eq(adsWriteConfirmations.status, 'pendiente') : undefined));
}

export async function linkPlanWrite(tenantId: string, id: string, writeId: string): Promise<void> {
  await db.update(adsWriteConfirmations).set({ writeId }).where(and(eq(adsWriteConfirmations.tenantId, tenantId), eq(adsWriteConfirmations.id, id)));
}
