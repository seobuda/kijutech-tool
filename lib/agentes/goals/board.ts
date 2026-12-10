import 'server-only';

// Agencia autónoma, fase 4 (11 dic 2026): tablero de los objetivos (solo trabajo de agentes; lo de personas va a ClickUp
// por la fuente de trabajo del núcleo y aquí queda su referencia). Cada cambio de estado deja un evento.
//   - Reclamo atómico de una tarjeta (pendiente → en_curso).
//   - Bloqueos tipados: el mismo bloqueo dos veces seguidas → triaje; dos fallos al arrancar → bloqueada.
//   - «Terminó sin cerrar»: en curso sin referencia y sin latido 30 min → vuelve a pendiente una vez, después triaje.
//   - Cerrar con referencia verifica antes con el paso del módulo (GoalStepKind.verify): si no se confirma, «revision».
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { agtBoardCards, agtBoardEvents, type AgtBoardCard } from '@/lib/db/schema';
import { blockTransition, failStartTransition, isStale, type BlockKind } from '@/lib/agentes/goals/rules';

export class BoardError extends Error {}

type NewCard = {
  tenantId: string;
  goalId: string | null;
  programId?: string | null;
  title: string;
  detail?: string;
  stepKind?: string | null;
  input?: Record<string, unknown>;
  assigneeType?: 'agente' | 'persona';
  assigneeKey?: string | null;
  dependsOn?: string[];
  scheduledFor?: Date | null;
  position?: number;
  createdBy: string;
};

export async function addEvent(tenantId: string, cardId: string, type: string, by: string, detail: string | null, from?: string | null, to?: string | null): Promise<void> {
  await db.insert(agtBoardEvents).values({ tenantId, cardId, type: type.slice(0, 20), byName: by.slice(0, 255), detail: detail ? detail.slice(0, 2000) : null, fromStatus: from ?? null, toStatus: to ?? null });
}

export async function createCard(c: NewCard): Promise<AgtBoardCard> {
  const [row] = await db
    .insert(agtBoardCards)
    .values({
      tenantId: c.tenantId,
      goalId: c.goalId,
      programId: c.programId ?? null,
      title: c.title.slice(0, 300),
      detail: (c.detail ?? '').slice(0, 4000),
      stepKind: c.stepKind ?? null,
      input: c.input ?? {},
      assigneeType: c.assigneeType ?? 'agente',
      assigneeKey: c.assigneeKey ?? null,
      dependsOn: c.dependsOn ?? [],
      scheduledFor: c.scheduledFor ?? null,
      position: c.position ?? 0,
      createdBy: c.createdBy.slice(0, 255)
    })
    .returning();
  await addEvent(c.tenantId, row.id, 'creada', c.createdBy, null, null, row.status);
  return row;
}

export async function getCard(tenantId: string, id: string): Promise<AgtBoardCard | null> {
  const [row] = await db.select().from(agtBoardCards).where(and(eq(agtBoardCards.tenantId, tenantId), eq(agtBoardCards.id, id))).limit(1);
  return row ?? null;
}

export async function goalCards(tenantId: string, goalId: string): Promise<AgtBoardCard[]> {
  return db.select().from(agtBoardCards).where(and(eq(agtBoardCards.tenantId, tenantId), eq(agtBoardCards.goalId, goalId))).orderBy(asc(agtBoardCards.position), asc(agtBoardCards.createdAt));
}

/** Cambio de estado con condición (atómico): solo si la tarjeta está en uno de `from`. Devuelve la fila o null. */
async function transition(tenantId: string, id: string, from: string[], set: PgUpdateSetSource<typeof agtBoardCards>, event: { type: string; by: string; detail?: string | null }): Promise<AgtBoardCard | null> {
  const [before] = await db.select({ status: agtBoardCards.status }).from(agtBoardCards).where(and(eq(agtBoardCards.tenantId, tenantId), eq(agtBoardCards.id, id))).limit(1);
  const [row] = await db
    .update(agtBoardCards)
    .set({ ...set, updatedAt: new Date() })
    .where(and(eq(agtBoardCards.tenantId, tenantId), eq(agtBoardCards.id, id), inArray(agtBoardCards.status, from)))
    .returning();
  if (row) await addEvent(tenantId, id, event.type, event.by, event.detail ?? null, before?.status ?? null, row.status);
  return row ?? null;
}

/** Reclama una tarjeta pendiente (solo una vez aunque dos turnos lo intenten a la vez). */
export async function claimCard(tenantId: string, id: string, by: string): Promise<AgtBoardCard | null> {
  return transition(tenantId, id, ['pendiente'], { status: 'en_curso', claimedAt: new Date() }, { type: 'tomada', by });
}

export async function blockCard(tenantId: string, id: string, kind: BlockKind, detail: string, by: string): Promise<AgtBoardCard | null> {
  const card = await getCard(tenantId, id);
  if (!card) return null;
  const t = blockTransition(card, kind, detail);
  return transition(
    tenantId,
    id,
    ['pendiente', 'en_curso', 'bloqueada', 'revision'],
    { status: t.status, blockKind: kind, blockDetail: detail.slice(0, 2000), blockSignature: t.signature, sameBlockCount: t.sameBlockCount },
    { type: t.status === 'triaje' ? 'triaje' : 'bloqueada', by, detail }
  );
}

/** Un fallo al arrancar: el primero deja la tarjeta pendiente para reintentar; el segundo la bloquea. */
export async function failStart(tenantId: string, id: string, detail: string, by: string): Promise<AgtBoardCard | null> {
  const card = await getCard(tenantId, id);
  if (!card) return null;
  const t = failStartTransition(card.startFailures);
  return transition(
    tenantId,
    id,
    ['pendiente', 'en_curso'],
    {
      status: t.status,
      startFailures: t.startFailures,
      claimedAt: null,
      ...(t.status === 'bloqueada' ? { blockKind: 'transitorio' as const, blockDetail: `Falló dos veces al arrancar: ${detail}`.slice(0, 2000) } : {})
    },
    { type: t.status === 'bloqueada' ? 'bloqueada' : 'comentario', by, detail: `Fallo al arrancar: ${detail}` }
  );
}

/** Deja una tarjeta en marcha con su referencia (para comprobarla en los turnos siguientes). */
export async function markRunning(tenantId: string, id: string, ref: { kind: string; id: string; url?: string | null } | null, output: string, costUsd: number, by: string): Promise<AgtBoardCard | null> {
  return transition(
    tenantId,
    id,
    ['pendiente', 'en_curso'],
    { status: 'en_curso', refKind: ref?.kind.slice(0, 30) ?? null, refId: ref?.id.slice(0, 64) ?? null, refUrl: ref?.url?.slice(0, 500) ?? null, output: output.slice(0, 8000), costUsd: sql`${agtBoardCards.costUsd} + ${costUsd.toFixed(6)}::numeric`, verifyStatus: ref ? 'pendiente' : null },
    { type: 'comentario', by, detail: output.slice(0, 500) }
  );
}

/** Suma coste a una tarjeta (p. ej. lo que gastó una comprobación). */
export async function addCardCost(tenantId: string, id: string, costUsd: number): Promise<void> {
  if (!(costUsd > 0)) return;
  await db.update(agtBoardCards).set({ costUsd: sql`${agtBoardCards.costUsd} + ${costUsd.toFixed(6)}::numeric`, updatedAt: new Date() }).where(and(eq(agtBoardCards.tenantId, tenantId), eq(agtBoardCards.id, id)));
}

/** Cierra como hecha. `verified`: la comprobación del módulo lo confirmó (o el paso terminó en el momento). */
export async function finishCard(tenantId: string, id: string, output: string, ref: { kind: string; id: string; url?: string | null } | null, costUsd: number, by: string, verified = true): Promise<AgtBoardCard | null> {
  return transition(
    tenantId,
    id,
    ['pendiente', 'en_curso', 'revision', 'bloqueada'],
    {
      status: verified ? 'hecha' : 'revision',
      output: output.slice(0, 8000),
      ...(ref ? { refKind: ref.kind.slice(0, 30), refId: ref.id.slice(0, 64), refUrl: ref.url?.slice(0, 500) ?? null } : {}),
      verifyStatus: ref ? (verified ? 'ok' : 'pendiente') : null,
      costUsd: sql`${agtBoardCards.costUsd} + ${costUsd.toFixed(6)}::numeric`,
      finishedAt: verified ? new Date() : null
    },
    { type: verified ? 'hecha' : 'comentario', by, detail: output.slice(0, 500) }
  );
}

/** Tarjeta de persona: tarea creada en la herramienta de trabajo (ClickUp) con su referencia. */
export async function markHumanTask(tenantId: string, id: string, ref: string, url: string | null, instructions: string, by: string): Promise<AgtBoardCard | null> {
  return transition(
    tenantId,
    id,
    ['pendiente', 'en_curso', 'bloqueada'],
    { status: 'en_curso', assigneeType: 'persona', refKind: 'tarea', refId: ref.slice(0, 64), refUrl: url?.slice(0, 500) ?? null, output: instructions.slice(0, 8000), claimedAt: new Date() },
    { type: 'tomada', by, detail: 'Tarea creada para una persona' }
  );
}

export async function cancelCard(tenantId: string, id: string, by: string, reason: string): Promise<AgtBoardCard | null> {
  return transition(tenantId, id, ['pendiente', 'en_curso', 'bloqueada', 'revision', 'triaje'], { status: 'cancelada', finishedAt: new Date(), blockDetail: reason.slice(0, 2000) }, { type: 'cancelada', by, detail: reason });
}

/** Desbloquear a mano (admin): vuelve a pendiente con los contadores a cero. */
export async function unblockCard(tenantId: string, id: string, by: string): Promise<AgtBoardCard | null> {
  return transition(tenantId, id, ['bloqueada', 'triaje', 'revision'], { status: 'pendiente', blockKind: null, blockDetail: null, blockSignature: null, sameBlockCount: 0, startFailures: 0, claimedAt: null }, { type: 'desbloqueada', by });
}

/** Marca una tarjeta de persona como hecha porque su tarea se terminó (o cancelada si se canceló). */
export async function closeHumanCard(tenantId: string, id: string, done: boolean, by: string): Promise<AgtBoardCard | null> {
  return transition(tenantId, id, ['en_curso'], { status: done ? 'hecha' : 'cancelada', finishedAt: new Date(), verifyStatus: done ? 'ok' : null }, { type: done ? 'hecha' : 'cancelada', by, detail: done ? 'La tarea de la persona está terminada' : 'La tarea de la persona se canceló' });
}

/**
 * «Terminó sin cerrar»: tarjetas de agente en curso sin referencia y sin latido. La primera vez vuelven a pendiente; si ya
 * pasó antes (hay un evento «sin_cerrar»), van a triaje.
 */
export async function reapStaleCards(tenantId: string, cards: AgtBoardCard[], now: Date, by: string): Promise<number> {
  let n = 0;
  for (const c of cards) {
    if (!isStale({ ...c, dependsOn: c.dependsOn ?? [] }, now)) continue;
    const [prev] = await db.select({ id: agtBoardEvents.id }).from(agtBoardEvents).where(and(eq(agtBoardEvents.cardId, c.id), eq(agtBoardEvents.type, 'sin_cerrar'))).limit(1);
    const to = prev ? 'triaje' : 'pendiente';
    const row = await transition(tenantId, c.id, ['en_curso'], { status: to, claimedAt: null }, { type: prev ? 'triaje' : 'sin_cerrar', by, detail: 'Terminó sin cerrar (sin latido)' });
    if (row) n++;
  }
  return n;
}

export async function cardEvents(tenantId: string, cardId: string, limit = 30) {
  return db.select().from(agtBoardEvents).where(and(eq(agtBoardEvents.tenantId, tenantId), eq(agtBoardEvents.cardId, cardId))).orderBy(desc(agtBoardEvents.createdAt)).limit(limit);
}
