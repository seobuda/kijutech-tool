import 'server-only';

// Módulo Google Ads · Avisos y tareas: acceso a la base de datos (reparto, parte por persona, entregas y propuestas de
// tarea). Quien llama ya ha comprobado el permiso.
import { and, desc, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAlertDeliveries, adsAlertPeople, adsAlertRoutes, adsFindings, adsTaskProposals, adsTaskRules, clients, type AdsTaskProposalRow } from '@/lib/db/schema';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

export type RoutingConfig = {
  routes: { kind: string; target: string; channels: string }[];
  people: { target: string; parteChannels: string }[];
  tasks: { kind: string; mode: string; assignee: string | null; dueDays: number | null }[];
};

export async function loadRouting(tenantId: string): Promise<RoutingConfig> {
  const [routes, people, tasks] = await Promise.all([
    db.select({ kind: adsAlertRoutes.kind, target: adsAlertRoutes.target, channels: adsAlertRoutes.channels }).from(adsAlertRoutes).where(eq(adsAlertRoutes.tenantId, tenantId)),
    db.select({ target: adsAlertPeople.target, parteChannels: adsAlertPeople.parteChannels }).from(adsAlertPeople).where(eq(adsAlertPeople.tenantId, tenantId)),
    db.select({ kind: adsTaskRules.kind, mode: adsTaskRules.mode, assignee: adsTaskRules.assignee, dueDays: adsTaskRules.dueDays }).from(adsTaskRules).where(eq(adsTaskRules.tenantId, tenantId))
  ]);
  return { routes, people, tasks };
}

/** Sustituye el reparto entero de la cuenta (es configuración, no datos: se guarda de una vez desde la pantalla). */
export async function saveRouting(tenantId: string, cfg: RoutingConfig, by: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(adsAlertRoutes).where(eq(adsAlertRoutes.tenantId, tenantId));
    await tx.delete(adsAlertPeople).where(eq(adsAlertPeople.tenantId, tenantId));
    await tx.delete(adsTaskRules).where(eq(adsTaskRules.tenantId, tenantId));
    if (cfg.routes.length) await tx.insert(adsAlertRoutes).values(cfg.routes.map((r) => ({ tenantId, ...r, updatedBy: by })));
    if (cfg.people.length) await tx.insert(adsAlertPeople).values(cfg.people.map((p) => ({ tenantId, ...p, updatedBy: by })));
    if (cfg.tasks.length) await tx.insert(adsTaskRules).values(cfg.tasks.map((t) => ({ tenantId, ...t, updatedBy: by })));
  });
}

// --- Entregas ------------------------------------------------------------------------------------------------------------

export type DeliveryInsert = { tenantId: string; findingId: string | null; target: string; channel: 'telegram' | 'email'; sort: 'interrupcion' | 'agrupado' | 'parte' | 'tecnico' | 'prueba'; key: string; day: string; status?: 'pendiente' | 'enviado' | 'omitido'; fellBack?: boolean };

/** Inserta la entrega si no existía (clave única e índice único hallazgo-destino-canal). Devuelve su id o null si ya estaba. */
export async function claimDelivery(d: DeliveryInsert): Promise<string | null> {
  const rows = await db
    .insert(adsAlertDeliveries)
    .values({ ...d, key: d.key.slice(0, 200), status: d.status ?? 'pendiente', attempts: d.status === 'enviado' || d.status === 'omitido' ? 0 : 1, ...(d.status === 'enviado' ? { sentAt: new Date() } : {}) })
    .onConflictDoNothing()
    .returning({ id: adsAlertDeliveries.id });
  return rows[0]?.id ?? null;
}

export async function markDelivery(id: string, ok: boolean, error?: string | null, extra: { fellBack?: boolean } = {}): Promise<void> {
  const [row] = await db.select({ attempts: adsAlertDeliveries.attempts }).from(adsAlertDeliveries).where(eq(adsAlertDeliveries.id, id)).limit(1);
  const attempts = row?.attempts ?? 1;
  await db
    .update(adsAlertDeliveries)
    .set(
      ok
        ? { status: 'enviado', sentAt: new Date(), lastError: null, nextAttemptAt: null, ...(extra.fellBack ? { fellBack: true } : {}) }
        : { status: 'fallido', lastError: String(error ?? 'error').slice(0, 500), nextAttemptAt: new Date(Date.now() + Math.min(3600, 60 * 2 ** attempts) * 1000), ...(extra.fellBack ? { fellBack: true } : {}) }
    )
    .where(eq(adsAlertDeliveries.id, id));
}

/** Entrega que ya no se reintenta («omitido»): hallazgo cerrado, o el aviso fue al dueño por otra vía. */
export async function skipDelivery(id: string, reason: string, fellBack = false): Promise<void> {
  await db.update(adsAlertDeliveries).set({ status: 'omitido', lastError: reason.slice(0, 500), nextAttemptAt: null, ...(fellBack ? { fellBack: true } : {}) }).where(eq(adsAlertDeliveries.id, id));
}

/** Correos fallidos que toca reintentar (como mucho 5 intentos). */
export async function dueRetries(tenantId: string, now: Date): Promise<(typeof adsAlertDeliveries.$inferSelect)[]> {
  return db
    .select()
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), eq(adsAlertDeliveries.status, 'fallido'), eq(adsAlertDeliveries.channel, 'email'), lte(adsAlertDeliveries.nextAttemptAt, now), sql`${adsAlertDeliveries.attempts} < 5`))
    .limit(20);
}
export async function bumpAttempt(id: string): Promise<boolean> {
  // Reclamar el reintento: solo un proceso lo coge.
  const rows = await db
    .update(adsAlertDeliveries)
    .set({ attempts: sql`${adsAlertDeliveries.attempts} + 1`, nextAttemptAt: new Date(Date.now() + 300_000) })
    .where(and(eq(adsAlertDeliveries.id, id), eq(adsAlertDeliveries.status, 'fallido')))
    .returning({ id: adsAlertDeliveries.id });
  return rows.length > 0;
}

/** Interrupciones por Telegram ya enviadas hoy a cada destino (para el tope por persona). */
export async function telegramSentToday(tenantId: string, day: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ target: adsAlertDeliveries.target, n: sql<number>`count(*)::int` })
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), eq(adsAlertDeliveries.day, day), eq(adsAlertDeliveries.channel, 'telegram'), eq(adsAlertDeliveries.sort, 'interrupcion'), eq(adsAlertDeliveries.fellBack, false)))
    .groupBy(adsAlertDeliveries.target);
  return new Map(rows.map((r) => [r.target, Number(r.n)]));
}

/**
 * A1: interrupciones por Telegram ya enviadas hoy, con lo necesario para saber si eran urgentes (los urgentes no cuentan
 * para el tope; se decide al contar, con la regla de hoy, sin otra columna).
 */
export async function telegramInterruptionsToday(tenantId: string, day: string): Promise<{ target: string; kind: string; causeKey: string; channel: string; confidence: string | null; evidence: Record<string, unknown> }[]> {
  return db
    .select({ target: adsAlertDeliveries.target, kind: adsFindings.kind, causeKey: adsFindings.causeKey, channel: adsFindings.channel, confidence: adsFindings.confidence, evidence: adsFindings.evidence })
    .from(adsAlertDeliveries)
    .innerJoin(adsFindings, eq(adsFindings.id, adsAlertDeliveries.findingId))
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), eq(adsAlertDeliveries.day, day), eq(adsAlertDeliveries.channel, 'telegram'), eq(adsAlertDeliveries.sort, 'interrupcion'), eq(adsAlertDeliveries.fellBack, false)));
}

/** Último envío agrupado de cada destino por un canal en las últimas 24 h (A1: Telegram cada 2 h; A6: correo). */
export async function lastGroupedAt(tenantId: string, channel: 'telegram' | 'email', now: Date): Promise<Map<string, Date>> {
  const rows = await db
    // mapWith: el máximo se decodifica como la columna (timestamp sin zona = UTC), no con la zona del proceso.
    .select({ target: adsAlertDeliveries.target, at: sql<Date>`max(${adsAlertDeliveries.createdAt})`.mapWith(adsAlertDeliveries.createdAt) })
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), eq(adsAlertDeliveries.channel, channel), eq(adsAlertDeliveries.sort, 'agrupado'), gte(adsAlertDeliveries.createdAt, new Date(now.getTime() - 86_400_000))))
    .groupBy(adsAlertDeliveries.target);
  return new Map(rows.map((r) => [r.target, new Date(r.at)]));
}

/** A6: correos agrupados enviados hoy a cada destino (filas del mismo minuto = el mismo correo). */
export async function groupedMailsToday(tenantId: string, day: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ target: adsAlertDeliveries.target, n: sql<number>`count(DISTINCT date_trunc('minute', ${adsAlertDeliveries.createdAt}))::int` })
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), eq(adsAlertDeliveries.day, day), eq(adsAlertDeliveries.channel, 'email'), eq(adsAlertDeliveries.sort, 'agrupado')))
    .groupBy(adsAlertDeliveries.target);
  return new Map(rows.map((r) => [r.target, Number(r.n)]));
}

/** Entregas que ya existen de estos hallazgos («<hallazgo>|<destino>|<canal>»): lo ya reclamado no se vuelve a planificar. */
export async function deliveredSet(tenantId: string, findingIds: string[]): Promise<Set<string>> {
  if (!findingIds.length) return new Set();
  const rows = await db
    .select({ f: adsAlertDeliveries.findingId, target: adsAlertDeliveries.target, channel: adsAlertDeliveries.channel, status: adsAlertDeliveries.status })
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), inArray(adsAlertDeliveries.findingId, findingIds)));
  // Una entrega «pendiente» se retoma (el proceso cayó a mitad): no cuenta como hecha.
  return new Set(rows.filter((r) => r.status !== 'pendiente').map((r) => `${r.f}|${r.target}|${r.channel}`));
}

/** Claves de los avisos por Telegram de un hallazgo (A3: al responder por cualquier vía, pierden los botones). */
export async function telegramKeysOfFinding(tenantId: string, findingId: string): Promise<string[]> {
  const rows = await db
    .select({ key: adsAlertDeliveries.key })
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), eq(adsAlertDeliveries.findingId, findingId), eq(adsAlertDeliveries.channel, 'telegram'), eq(adsAlertDeliveries.sort, 'interrupcion')));
  return rows.map((r) => r.key);
}

/**
 * A7: tareas creadas o enlazadas cuyo hallazgo resolvieron los datos (no una persona) en los últimos 7 días y aún sin nota
 * en la tarea (`evidence.taskNotedAt`).
 */
export async function tasksToNote(tenantId: string, now: Date): Promise<{ proposalId: string; findingId: string; taskRef: string; resolvedAt: Date | null }[]> {
  const rows = await db
    .select({ proposalId: adsTaskProposals.id, findingId: adsTaskProposals.findingId, taskRef: adsTaskProposals.taskRef, resolvedAt: adsFindings.resolvedAt })
    .from(adsTaskProposals)
    .innerJoin(adsFindings, eq(adsFindings.id, adsTaskProposals.findingId))
    .where(
      and(
        eq(adsTaskProposals.tenantId, tenantId),
        inArray(adsTaskProposals.status, ['creada', 'enlazada']),
        sql`${adsTaskProposals.taskRef} IS NOT NULL`,
        eq(adsTaskProposals.simulated, false),
        eq(adsFindings.status, 'resuelto'),
        gte(adsFindings.resolvedAt, new Date(now.getTime() - 7 * 86_400_000)),
        sql`NOT (${adsFindings.evidence} ? 'taskNotedAt')`
      )
    )
    .orderBy(adsFindings.resolvedAt)
    .limit(10);
  return rows.map((r) => ({ ...r, taskRef: r.taskRef as string }));
}
/** G8: los individuales aún sin avisar esperan al aviso común (`notify_state` «comun»; la evidencia, con parche atómico). */
export async function holdForCommonCause(tenantId: string, ids: string[], key: string): Promise<void> {
  if (!ids.length) return;
  await db
    .update(adsFindings)
    .set({ notifyState: 'comun', evidence: sql`coalesce(${adsFindings.evidence}, '{}'::jsonb) || ${JSON.stringify({ commonCause: key })}::jsonb` })
    .where(and(eq(adsFindings.tenantId, tenantId), inArray(adsFindings.id, ids), sql`${adsFindings.notifyState} IS NULL`));
}
/** G8: cerrado el común, los individuales de ese tipo que siguen abiertos vuelven a la cola de avisos. */
export async function releaseCommonCause(tenantId: string, kind: string): Promise<void> {
  await db
    .update(adsFindings)
    .set({ notifyState: null })
    .where(and(eq(adsFindings.tenantId, tenantId), eq(adsFindings.kind, kind), eq(adsFindings.notifyState, 'comun'), eq(adsFindings.status, 'abierto')));
}

export async function markFindingTaskNoted(tenantId: string, findingId: string, at: Date, how: string): Promise<void> {
  await db.execute(sql`UPDATE ads_findings SET evidence = coalesce(evidence, '{}'::jsonb) || ${JSON.stringify({ taskNotedAt: at.toISOString(), taskNote: how })}::jsonb WHERE tenant_id = ${tenantId} AND id = ${findingId}`);
}

export async function deliveryExists(tenantId: string, key: string): Promise<{ id: string; status: string; attempts: number; nextAttemptAt: Date | null } | null> {
  const [r] = await db
    .select({ id: adsAlertDeliveries.id, status: adsAlertDeliveries.status, attempts: adsAlertDeliveries.attempts, nextAttemptAt: adsAlertDeliveries.nextAttemptAt })
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), eq(adsAlertDeliveries.key, key.slice(0, 200))))
    .limit(1);
  return r ?? null;
}

/** Entregas de los últimos días (vista previa de «qué le llegó a cada uno»). */
export async function recentDeliveries(tenantId: string, since: Date): Promise<{ target: string; channel: string; sort: string; status: string; fellBack: boolean }[]> {
  return db
    .select({ target: adsAlertDeliveries.target, channel: adsAlertDeliveries.channel, sort: adsAlertDeliveries.sort, status: adsAlertDeliveries.status, fellBack: adsAlertDeliveries.fellBack })
    .from(adsAlertDeliveries)
    .where(and(eq(adsAlertDeliveries.tenantId, tenantId), gte(adsAlertDeliveries.createdAt, since)));
}

// --- Propuestas de tarea -----------------------------------------------------------------------------------------------------

export type ProposalInsert = typeof adsTaskProposals.$inferInsert;
export async function insertProposal(p: ProposalInsert): Promise<AdsTaskProposalRow | null> {
  const rows = await db.insert(adsTaskProposals).values(p).onConflictDoNothing().returning();
  return rows[0] ?? null;
}

export async function getProposal(tenantId: string, id: string): Promise<AdsTaskProposalRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db.select().from(adsTaskProposals).where(and(eq(adsTaskProposals.tenantId, tenantId), eq(adsTaskProposals.id, id))).limit(1);
  return r ?? null;
}

export async function proposalOfFinding(tenantId: string, findingId: string): Promise<AdsTaskProposalRow | null> {
  const [r] = await db.select().from(adsTaskProposals).where(and(eq(adsTaskProposals.tenantId, tenantId), eq(adsTaskProposals.findingId, findingId))).limit(1);
  return r ?? null;
}

/** El hallazgo de esa tarea cambió de causa (la racha de la cuenta sustituye a la de una acción): su tarea va con él. */
export async function setProposalCause(tenantId: string, findingId: string, causeKey: string): Promise<void> {
  await db.update(adsTaskProposals).set({ causeKey }).where(and(eq(adsTaskProposals.tenantId, tenantId), eq(adsTaskProposals.findingId, findingId)));
}

export async function proposalFindingIds(tenantId: string, findingIds: string[]): Promise<Set<string>> {
  if (!findingIds.length) return new Set();
  const rows = await db.select({ f: adsTaskProposals.findingId }).from(adsTaskProposals).where(and(eq(adsTaskProposals.tenantId, tenantId), inArray(adsTaskProposals.findingId, findingIds)));
  return new Set(rows.map((r) => r.f));
}

/** Última tarea creada o enlazada de la misma causa (para no proponer otra si sigue abierta). */
export async function lastTaskOfCause(tenantId: string, causeKey: string): Promise<{ taskRef: string; taskUrl: string | null } | null> {
  const [r] = await db
    .select({ taskRef: adsTaskProposals.taskRef, taskUrl: adsTaskProposals.taskUrl })
    .from(adsTaskProposals)
    .where(and(eq(adsTaskProposals.tenantId, tenantId), eq(adsTaskProposals.causeKey, causeKey), inArray(adsTaskProposals.status, ['creada', 'enlazada']), sql`${adsTaskProposals.taskRef} IS NOT NULL`))
    .orderBy(desc(adsTaskProposals.createdAt))
    .limit(1);
  return r?.taskRef ? { taskRef: r.taskRef, taskUrl: r.taskUrl } : null;
}

/**
 * Reclamar una propuesta de forma atómica: pasa a «creando» solo si sigue en uno de `from`. Devuelve la fila reclamada o
 * null si otra vía ya la decidió. Así web, Para ti y Telegram a la vez crean UNA sola tarea.
 */
export async function claimProposal(tenantId: string, id: string, from: string[], who: { userId: number | null; name: string; via: string }, patch: Partial<ProposalInsert> = {}, to: 'creando' | 'anotada' = 'creando'): Promise<AdsTaskProposalRow | null> {
  const rows = await db
    .update(adsTaskProposals)
    .set({ ...patch, status: to, decidedBy: who.userId, decidedByName: who.name.slice(0, 120), decidedVia: who.via, decidedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(adsTaskProposals.tenantId, tenantId), eq(adsTaskProposals.id, id), inArray(adsTaskProposals.status, from)))
    .returning();
  return rows[0] ?? null;
}

export async function setProposal(tenantId: string, id: string, patch: Partial<ProposalInsert>): Promise<void> {
  await db.update(adsTaskProposals).set({ ...patch, updatedAt: new Date() }).where(and(eq(adsTaskProposals.tenantId, tenantId), eq(adsTaskProposals.id, id)));
}

/** Pasa a `to` las propuestas abiertas cuyo hallazgo ya no está vivo. Devuelve las que cambiaron. */
export async function expireProposals(tenantId: string): Promise<AdsTaskProposalRow[]> {
  return db
    .update(adsTaskProposals)
    .set({ status: 'caducada', decidedVia: 'sistema', decidedAt: new Date(), updatedAt: new Date(), message: 'El hallazgo se cerró antes de decidir la tarea.' })
    .where(
      and(
        eq(adsTaskProposals.tenantId, tenantId),
        inArray(adsTaskProposals.status, ['pendiente', 'fallida']),
        sql`NOT EXISTS (SELECT 1 FROM ${adsFindings} f WHERE f.id = ${adsTaskProposals.findingId} AND f.status IN ('abierto', 'silenciado'))`
      )
    )
    .returning();
}

export async function pendingAutomatic(tenantId: string): Promise<AdsTaskProposalRow[]> {
  return db.select().from(adsTaskProposals).where(and(eq(adsTaskProposals.tenantId, tenantId), eq(adsTaskProposals.status, 'pendiente'), eq(adsTaskProposals.mode, 'automatica'))).limit(10);
}

export type ProposalView = AdsTaskProposalRow & { findingTitle: string; accountName: string | null; accountType: TipoCuenta; clientName: string | null; findingStatus: string };
/** Propuestas para Hoy: las abiertas y las que se están creando, con su hallazgo, cuenta y cliente. */
export async function listOpenProposals(tenantId: string): Promise<ProposalView[]> {
  const rows = await db
    .select({ p: adsTaskProposals, findingTitle: adsFindings.title, findingStatus: adsFindings.status, accountName: adsAccounts.name, accountType: adsAccounts.accountType, clientName: clients.name })
    .from(adsTaskProposals)
    .innerJoin(adsFindings, eq(adsFindings.id, adsTaskProposals.findingId))
    .leftJoin(adsAccounts, eq(adsAccounts.id, adsTaskProposals.accountId))
    .leftJoin(clients, eq(clients.id, adsTaskProposals.clientId))
    .where(and(eq(adsTaskProposals.tenantId, tenantId), inArray(adsTaskProposals.status, ['pendiente', 'fallida', 'creando'])))
    .orderBy(adsTaskProposals.createdAt)
    .limit(100);
  return rows.map((r) => ({ ...r.p, findingTitle: r.findingTitle, findingStatus: r.findingStatus, accountName: r.accountName, accountType: r.accountType, clientName: r.clientName }));
}

/** Tarjeta de Acción: los datos de los hallazgos de unas propuestas (para explicar la tarjeta sin IA). */
export async function findingsForCards(tenantId: string, findingIds: string[]): Promise<Map<string, { kind: string; causeKey: string; severity: string; channel: string; confidence: string | null; exposure: number | null; currency: string | null; lines: string[]; uncheckedSince: Date | null }>> {
  if (!findingIds.length) return new Map();
  const rows = await db
    .select({ id: adsFindings.id, kind: adsFindings.kind, causeKey: adsFindings.causeKey, severity: adsFindings.severity, channel: adsFindings.channel, confidence: adsFindings.confidence, exposure: adsFindings.exposure, currency: adsFindings.currency, evidence: adsFindings.evidence, uncheckedSince: adsFindings.uncheckedSince })
    .from(adsFindings)
    .where(and(eq(adsFindings.tenantId, tenantId), inArray(adsFindings.id, findingIds)));
  return new Map(
    rows.map((r) => {
      const lines = (r.evidence as { lines?: unknown }).lines;
      return [r.id, { kind: r.kind, causeKey: r.causeKey, severity: r.severity, channel: r.channel, confidence: r.confidence, exposure: r.exposure === null ? null : Number(r.exposure), currency: r.currency, lines: Array.isArray(lines) ? lines.filter((l): l is string => typeof l === 'string') : [], uncheckedSince: r.uncheckedSince }];
    })
  );
}

// --- Lote 6C (R11): purga de entregas ------------------------------------------------------------------------------------

/**
 * Las entregas de avisos se guardan 400 días (la tasa de avisos útiles y el historial miran mucho menos). Nunca borra una
 * «pendiente» (se retoma si el proceso cayó a mitad) ni la de un hallazgo aún abierto o silenciado (no volvería a avisar). La registra la limpieza semanal del núcleo. Devuelve las filas borradas.
 */
export const DELIVERY_KEEP_DAYS = 400;
export async function purgeDeliveries(tenantId: string, before: Date): Promise<number> {
  const r = await db.delete(adsAlertDeliveries).where(and(eq(adsAlertDeliveries.tenantId, tenantId), lt(adsAlertDeliveries.createdAt, before), ne(adsAlertDeliveries.status, 'pendiente'), sql`NOT EXISTS (SELECT 1 FROM ads_findings f WHERE f.id = ${adsAlertDeliveries.findingId} AND f.status IN ('abierto', 'silenciado'))`)).returning({ id: adsAlertDeliveries.id });
  return r.length;
}
