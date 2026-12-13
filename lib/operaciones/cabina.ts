import 'server-only';

// Cabina del piloto (M1 del modelo operativo, 13 dic 2026; docs/M1-CABINA-PILOTO.md con la auditoría Fable aplicada).
// Operaciones es la dueña de la bandeja y de las aprobaciones: aquí viven los pilotos por familia, la segunda verificación
// (retos de un solo uso), las tarjetas trampa (inyectadas por persona, nunca una fuente) y lo pendiente de verificar tras
// ejecutar (lo crea el ejecutor con recordExecution del núcleo). No importa ningún módulo: todo va por el núcleo.
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsCardChallenges, opsCardEvents, opsCardTraps, opsCardVerifications, opsPilotCalibration, opsSettings, users, type OpsCardTrap } from '@/lib/db/schema';
import { PILOT_FAMILIES, setExecutionRecorder, taskFamily, taskType, type ActionCard, type ExecutionRecord, type PilotFamily } from '@/lib/core/capabilities';
import { CHECK_TTL_MS, cardHash, checkQuestion } from '@/lib/operaciones/cabina-check';
import { aiLevel, checkRequired, inSample, pilotLevel, type PilotLevel, type TypeStats } from '@/lib/operaciones/cabina-ladders';
import { applyTrap, seedTrap, trapAlert, trapDue } from '@/lib/operaciones/cabina-trap';
import { decideCard, listCards, type CardEntry, type DecideCardInput } from '@/lib/operaciones/cards';
import { enqueueNotification } from '@/lib/operaciones/notifications';
import { getOwnerMember } from '@/lib/operaciones/telegram-config';
import { escapeHtml } from '@/lib/operaciones/telegram';

// --- Pilotos por familia (§2.1) --------------------------------------------------------------------------------------

export type PilotSlot = { titular: number | null; suplente: number | null };
export type PilotMap = Record<PilotFamily, PilotSlot>;
const PILOTS_KEY = 'cabina_pilots';
const TRAP_EVERY_KEY = 'cabina_trap_every';
export const TRAP_EVERY_DEFAULT = 40;

const emptyPilots = (): PilotMap => Object.fromEntries(PILOT_FAMILIES.map((f) => [f, { titular: null, suplente: null }])) as PilotMap;
const asId = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);

async function readSetting(tenantId: string, key: string): Promise<string | null> {
  const [r] = await db.select({ v: opsSettings.value }).from(opsSettings).where(and(eq(opsSettings.tenantId, tenantId), eq(opsSettings.key, key))).limit(1);
  return r?.v ?? null;
}
async function writeSetting(tenantId: string, key: string, value: string): Promise<void> {
  await db
    .insert(opsSettings)
    .values({ tenantId, key, value })
    .onConflictDoUpdate({ target: [opsSettings.tenantId, opsSettings.key], set: { value, updatedAt: new Date() } });
}

export async function getPilots(tenantId: string): Promise<PilotMap> {
  const out = emptyPilots();
  try {
    const raw = JSON.parse((await readSetting(tenantId, PILOTS_KEY)) ?? '{}') as Record<string, { titular?: unknown; suplente?: unknown }>;
    for (const f of PILOT_FAMILIES) out[f] = { titular: asId(raw[f]?.titular), suplente: asId(raw[f]?.suplente) };
  } catch {
    // ajuste corrupto: sin pilotos (decide solo administración)
  }
  return out;
}

/** Guarda los pilotos. Solo usuarios de la cuenta (lo comprueba aquí: nunca se confía en el navegador). */
export async function savePilots(tenantId: string, map: Partial<Record<PilotFamily, PilotSlot>>): Promise<void> {
  const ids = [...new Set(Object.values(map).flatMap((s) => [s?.titular, s?.suplente]).filter((v): v is number => typeof v === 'number'))];
  const valid = new Set(
    ids.length ? (await db.select({ id: users.id }).from(users).where(and(eq(users.tenantId, tenantId), inArray(users.id, ids), isNull(users.deletedAt)))).map((r) => r.id) : []
  );
  const out = emptyPilots();
  for (const f of PILOT_FAMILIES) {
    const s = map[f];
    out[f] = { titular: s?.titular && valid.has(s.titular) ? s.titular : null, suplente: s?.suplente && valid.has(s.suplente) ? s.suplente : null };
  }
  await writeSetting(tenantId, PILOTS_KEY, JSON.stringify(out));
}

/** Familias que pilota una persona (titular o suplente). */
export function familiesOf(pilots: PilotMap, userId: number): PilotFamily[] {
  return PILOT_FAMILIES.filter((f) => pilots[f].titular === userId || pilots[f].suplente === userId);
}

export async function getTrapEvery(tenantId: string): Promise<number> {
  const raw = await readSetting(tenantId, TRAP_EVERY_KEY);
  const v = Number(raw);
  return raw !== null && Number.isFinite(v) && v >= 0 ? Math.min(500, Math.round(v)) : TRAP_EVERY_DEFAULT;
}
export async function saveTrapEvery(tenantId: string, every: number): Promise<void> {
  await writeSetting(tenantId, TRAP_EVERY_KEY, String(Math.max(0, Math.min(500, Math.round(every)))));
}

// --- Bandeja por persona, con la trampa inyectada ---------------------------------------------------------------------

export type CabinaCard = CardEntry & { family: PilotFamily };

const MAX_TRAP_AGE_MS = 7 * 86_400_000;

/**
 * Las tarjetas que ve una persona: las de sus familias (o todas si `families` es null) y, si es piloto, su trampa
 * activa en lugar de la tarjeta original (misma fuente e id: no se delata). Crea una trampa nueva cuando toca.
 */
export async function cardsForUser(tenantId: string, userId: number, families: PilotFamily[] | null, pilotFamilies: PilotFamily[], opts: { readOnly?: boolean } = {}): Promise<CabinaCard[]> {
  const all = (await listCards(tenantId)).map((c) => ({ ...c, family: taskFamily(c.card.taskType) }));
  const mine = families ? all.filter((c) => families.includes(c.family)) : all;
  if (!pilotFamilies.length) return mine;
  try {
    let trap: OpsCardTrap | undefined = (await db.select().from(opsCardTraps).where(and(eq(opsCardTraps.tenantId, tenantId), eq(opsCardTraps.userId, userId), eq(opsCardTraps.status, 'activa'))).limit(1))[0];
    // Solo lectura (las acciones: decidir, preguntar, responder): nunca crea ni caduca trampas; así una decisión no puede
    // caer sobre una trampa recién creada que la persona no llegó a ver (revisor, 13 dic).
    if (trap && !opts.readOnly) {
      const target = mine.find((c) => c.sourceKey === trap!.sourceKey && c.itemId === trap!.itemId);
      // El original ya no está abierto (otra persona lo decidió) o la trampa es vieja: caduca sin contar.
      if (!target || Date.now() - trap.createdAt.getTime() > MAX_TRAP_AGE_MS) {
        const [gone] = await db.update(opsCardTraps).set({ status: 'caducada', resolvedAt: new Date() }).where(and(eq(opsCardTraps.id, trap.id), eq(opsCardTraps.status, 'activa'))).returning({ id: opsCardTraps.id });
        // Dejarla 7 días sin decidir no es detectarla (revisor): por antigüedad cuenta como no detectada. Si otra persona
        // decidió el original, no cuenta.
        if (gone && target) await db.insert(opsPilotCalibration).values({ tenantId, userId, family: target.family, taskType: target.card.taskType.slice(0, 40), kind: 'trampa', ok: false, sourceKey: trap.sourceKey, itemId: trap.itemId, detail: { caducada: true } });
        trap = undefined;
      }
    }
    // Para sembrar el error vale cualquier tarjeta pendiente de la cuenta (otro tipo u otro cliente), no solo las suyas.
    if (!trap && !opts.readOnly) trap = await maybeCreateTrap(tenantId, userId, mine.filter((c) => pilotFamilies.includes(c.family)), all);
    if (!trap) return mine;
    const t = trap;
    return mine.map((c) => (c.sourceKey === t.sourceKey && c.itemId === t.itemId ? { ...c, card: applyTrap(c.card, { field: t.field as 'expected' | 'context', seeded: t.seeded }) } : c));
  } catch (e) {
    console.error('[cabina] trampa:', e instanceof Error ? e.message : e);
    return mine;
  }
}

async function maybeCreateTrap(tenantId: string, userId: number, candidates: CabinaCard[], all: CabinaCard[]): Promise<OpsCardTrap | undefined> {
  if (!candidates.length) return undefined;
  const every = await getTrapEvery(tenantId);
  if (every <= 0) return undefined;
  const [last] = await db.select({ at: opsCardTraps.createdAt }).from(opsCardTraps).where(and(eq(opsCardTraps.tenantId, tenantId), eq(opsCardTraps.userId, userId))).orderBy(desc(opsCardTraps.createdAt)).limit(1);
  const since = last?.at ?? new Date(0);
  const [{ n }] = await db
    .select({ n: count() })
    .from(opsCardEvents)
    .where(and(eq(opsCardEvents.tenantId, tenantId), eq(opsCardEvents.actorUserId, userId), gt(opsCardEvents.createdAt, since), inArray(opsCardEvents.event, ['aplicada', 'descartada', 'hecha_humano'])));
  const seedKey = `${userId}:${since.getTime()}`;
  if (!trapDue(Number(n), every, seedKey)) return undefined;
  const pool = candidates.filter((c) => c.card.severity !== 'critico');
  for (let i = 0; i < pool.length; i++) {
    const c = pool[(Number(n) + i) % pool.length];
    const seed = seedTrap(c.card, all.map((o) => o.card), `${seedKey}:${c.itemId}`);
    if (!seed) continue;
    const [row] = await db
      .insert(opsCardTraps)
      .values({ tenantId, userId, sourceKey: c.sourceKey, itemId: c.itemId, taskType: c.card.taskType.slice(0, 40), family: c.family, field: seed.field, original: seed.original, seeded: seed.seeded })
      .onConflictDoNothing()
      .returning();
    return row;
  }
  return undefined;
}

/** La trampa activa de esta persona sobre este elemento, si la hay. */
export async function activeTrap(tenantId: string, userId: number, sourceKey: string, itemId: string) {
  const [t] = await db
    .select()
    .from(opsCardTraps)
    .where(and(eq(opsCardTraps.tenantId, tenantId), eq(opsCardTraps.userId, userId), eq(opsCardTraps.status, 'activa'), eq(opsCardTraps.sourceKey, sourceKey), eq(opsCardTraps.itemId, itemId)))
    .limit(1);
  return t ?? null;
}

/**
 * Resuelve una trampa (rama temprana de decideCard): NUNCA llama a la fuente, no escribe en ops_card_events ni emite
 * decisión. Aprobar = alerta + aviso al dueño; descartar o «ya lo hice» = detectada.
 */
export async function resolveTrap(tenantId: string, who: { userId: number; name: string }, trapId: string, approved: boolean): Promise<{ message: string; trap: 'aprobada' | 'detectada' }> {
  const [t] = await db
    .update(opsCardTraps)
    .set({ status: approved ? 'aprobada' : 'detectada', resolvedAt: new Date() })
    .where(and(eq(opsCardTraps.id, trapId), eq(opsCardTraps.tenantId, tenantId), eq(opsCardTraps.status, 'activa')))
    .returning();
  if (!t) return { message: 'Esta tarjeta ya no está pendiente.', trap: 'detectada' };
  await db.insert(opsPilotCalibration).values({ tenantId, userId: who.userId, family: t.family, taskType: t.taskType, kind: 'trampa', ok: !approved, sourceKey: t.sourceKey, itemId: t.itemId, detail: { field: t.field } });
  const owner = await getOwnerMember(tenantId).catch(() => null);
  if (!approved) return { message: 'Bien visto: era una tarjeta de prueba del sistema con un error a propósito. No se ha ejecutado nada.', trap: 'detectada' };
  if (owner) {
    const html = `🧪 <b>${escapeHtml(who.name)}</b> ha aprobado una tarjeta trampa (${t.family}).\nError sembrado en ${t.field === 'expected' ? 'el resultado esperado' : 'el cliente'}: «${escapeHtml(t.seeded)}» en vez de «${escapeHtml(t.original)}».\nNo se ejecutó nada.`;
    await enqueueNotification({ tenantId, kind: 'digest', dedupeKey: `trampa:${t.id}`, forClickupUserId: owner.clickupUserId, forName: owner.username, payload: { text: html, toOwner: true } }).catch(() => false);
  }
  return { message: trapAlert(t as { field: 'expected' | 'context'; original: string; seeded: string }, owner?.username ?? 'dirección'), trap: 'aprobada' };
}

// --- Segunda verificación: retos de un solo uso (§6.4) ----------------------------------------------------------------

export type ChallengeView = { required: false } | { required: true; challengeId: string; prompt: string; options: string[] };

/** Prepara la pregunta de una tarjeta para esta persona (si la tarjeta la pide). Cada llamada es un reto nuevo. */
export async function startChallenge(tenantId: string, userId: number, entry: CabinaCard, others: CabinaCard[]): Promise<ChallengeView> {
  const c = entry.card;
  if (!checkRequired(c, await pilotLevelOf(tenantId, userId, entry.family), taskType(c.taskType)?.actionClass)) return { required: false };
  // Un reto abierto (sin responder, sin caducar, misma tarjeta) se reutiliza: pedir otro para ver qué opción se repite no
  // vale (revisor). Solo hay reto nuevo tras responder o caducar.
  const [open] = await db
    .select()
    .from(opsCardChallenges)
    .where(and(eq(opsCardChallenges.tenantId, tenantId), eq(opsCardChallenges.userId, userId), eq(opsCardChallenges.sourceKey, entry.sourceKey), eq(opsCardChallenges.itemId, entry.itemId), eq(opsCardChallenges.cardHash, cardHash(c)), isNull(opsCardChallenges.ok), isNull(opsCardChallenges.usedAt), gt(opsCardChallenges.expiresAt, new Date())))
    .orderBy(desc(opsCardChallenges.createdAt))
    .limit(1);
  if (open) return { required: true, challengeId: open.id, prompt: open.about === 'resultado' ? '¿Qué resultado esperamos con este cambio?' : '¿Por qué se hace este cambio?', options: open.options };
  const [{ n }] = await db
    .select({ n: count() })
    .from(opsCardChallenges)
    .where(and(eq(opsCardChallenges.tenantId, tenantId), eq(opsCardChallenges.userId, userId), eq(opsCardChallenges.sourceKey, entry.sourceKey), eq(opsCardChallenges.itemId, entry.itemId)));
  // Tras fallar esta misma tarjeta (tal como está), se pregunta por el otro tema: la correcta del fallo ya se enseñó.
  const hash = cardHash(c);
  const [failed] = await db
    .select({ about: opsCardChallenges.about })
    .from(opsCardChallenges)
    .where(and(eq(opsCardChallenges.tenantId, tenantId), eq(opsCardChallenges.userId, userId), eq(opsCardChallenges.sourceKey, entry.sourceKey), eq(opsCardChallenges.itemId, entry.itemId), eq(opsCardChallenges.cardHash, hash), eq(opsCardChallenges.ok, false)))
    .orderBy(desc(opsCardChallenges.createdAt))
    .limit(1);
  const prefer = failed ? (failed.about === 'resultado' ? 'porque' : 'resultado') : undefined;
  const q = checkQuestion(c, others.filter((o) => o.key !== entry.key).map((o) => o.card), `${entry.key}:${userId}:${Number(n)}`, prefer);
  // Si no hay otro tema, se repite el mismo, pero la correcta del fallo no se enseñó (answerChallenge).
  if (!q) return { required: false };
  const trap = Boolean(await activeTrap(tenantId, userId, entry.sourceKey, entry.itemId));
  const [row] = await db
    .insert(opsCardChallenges)
    .values({ tenantId, userId, sourceKey: entry.sourceKey, itemId: entry.itemId.slice(0, 64), cardHash: cardHash(c), about: q.about, options: q.options, answer: q.answer, trap, expiresAt: new Date(Date.now() + CHECK_TTL_MS) })
    .returning({ id: opsCardChallenges.id });
  return { required: true, challengeId: row.id, prompt: q.prompt, options: q.options };
}

/** Responde un reto (solo el primer intento cuenta). Devuelve la correcta para enseñarla si falla. */
export async function answerChallenge(tenantId: string, userId: number, challengeId: string, choice: number, entry: CabinaCard | null): Promise<{ ok: boolean; correct: string | null; message: string }> {
  const [ch] = await db.select().from(opsCardChallenges).where(and(eq(opsCardChallenges.id, challengeId), eq(opsCardChallenges.tenantId, tenantId), eq(opsCardChallenges.userId, userId))).limit(1);
  if (!ch) return { ok: false, correct: null, message: 'Esa pregunta ya no existe.' };
  if (ch.usedAt) return { ok: false, correct: null, message: 'Esa pregunta ya se respondió: vuelve a pulsar el botón para otra.' };
  if (ch.expiresAt.getTime() < Date.now()) return { ok: false, correct: null, message: 'La pregunta ha caducado: vuelve a pulsar el botón.' };
  if (!entry || entry.sourceKey !== ch.sourceKey || entry.itemId !== ch.itemId || cardHash(entry.card) !== ch.cardHash) return { ok: false, correct: null, message: 'La tarjeta ha cambiado: vuelve a leerla.' };
  const ok = choice === ch.answer;
  // Calibración: solo cuenta el primer reto respondido de esta persona sobre esta tarjeta tal como está.
  const [prev] = await db
    .select({ id: opsCardChallenges.id })
    .from(opsCardChallenges)
    .where(and(eq(opsCardChallenges.tenantId, tenantId), eq(opsCardChallenges.userId, userId), eq(opsCardChallenges.sourceKey, ch.sourceKey), eq(opsCardChallenges.itemId, ch.itemId), eq(opsCardChallenges.cardHash, ch.cardHash), sql`${opsCardChallenges.usedAt} IS NOT NULL`))
    .limit(1);
  const [used] = await db.update(opsCardChallenges).set({ usedAt: new Date(), ok }).where(and(eq(opsCardChallenges.id, ch.id), isNull(opsCardChallenges.usedAt))).returning({ id: opsCardChallenges.id });
  if (!used) return { ok: false, correct: null, message: 'Esa pregunta ya se respondió.' };
  if (!prev) await db.insert(opsPilotCalibration).values({ tenantId, userId, family: taskFamily(entry.card.taskType), taskType: entry.card.taskType.slice(0, 40), kind: 'pregunta', ok, sourceKey: ch.sourceKey, itemId: ch.itemId, detail: { about: ch.about, trap: ch.trap } });
  // La correcta se enseña solo si queda otro tema por el que preguntar; si no, volver a preguntar sería regalarla.
  const otherTopic = ch.about === 'resultado' ? (entry.card.explain.why ?? '').trim().length >= 8 : (entry.card.expected ?? '').trim().length >= 8;
  const correct = ok || otherTopic ? ((ch.options as string[])[ch.answer] ?? null) : null;
  return ok ? { ok, correct, message: 'Correcto.' } : { ok, correct, message: 'No es esa. Vuelve a leer la tarjeta antes de decidir.' };
}

/** ¿Esta persona superó la pregunta de esta tarjeta tal como está ahora (y hace menos de 30 min)? */
export async function passedChallenge(tenantId: string, userId: number, sourceKey: string, itemId: string, card: ActionCard): Promise<boolean> {
  const [r] = await db
    .select({ id: opsCardChallenges.id })
    .from(opsCardChallenges)
    .where(
      and(
        eq(opsCardChallenges.tenantId, tenantId),
        eq(opsCardChallenges.userId, userId),
        eq(opsCardChallenges.sourceKey, sourceKey),
        eq(opsCardChallenges.itemId, itemId),
        eq(opsCardChallenges.cardHash, cardHash(card)),
        eq(opsCardChallenges.ok, true),
        gt(opsCardChallenges.expiresAt, new Date())
      )
    )
    .limit(1);
  return Boolean(r);
}

// --- Pendiente de verificar (§6.8) ------------------------------------------------------------------------------------

export const VERIFY_CATEGORIES = {
  dato: 'Dato incorrecto',
  tono: 'Tono o estilo',
  diseno: 'Diseño o maquetación',
  enlace: 'Enlace',
  intencion: 'Intención de búsqueda',
  cliente: 'No era lo que pidió el cliente',
  tecnico: 'Roto o técnico',
  otro: 'Otro'
} as const;
export type VerifyCategory = keyof typeof VERIFY_CATEGORIES;
export type VerifyStatus = 'todo_bien' | 'algo_mal' | 'deshecha' | 'no_puedo';

/** Lo registra el núcleo al cablear la app: los ejecutores llaman a recordExecution. */
export function wireExecutionRecorder(): void {
  setExecutionRecorder(async (r: ExecutionRecord) => {
    // Escalera A: con el tipo en «muestra», solo 1 de cada 5 ejecuciones queda por verificar.
    if (!inSample(`${r.sourceKey}:${r.itemId}`, aiLevel(await typeStats(r.tenantId, r.taskType), taskType(r.taskType)?.actionClass))) return;
    const due = new Date(Date.now() + Math.max(1, Math.min(14 * 24, r.dueHours ?? 48)) * 3_600_000);
    await db.insert(opsCardVerifications).values({
      tenantId: r.tenantId,
      sourceKey: r.sourceKey.slice(0, 40),
      itemId: r.itemId.slice(0, 64),
      taskType: r.taskType.slice(0, 40),
      family: taskFamily(r.taskType),
      title: r.title.slice(0, 300),
      clientName: r.clientName?.slice(0, 255) ?? null,
      href: r.href?.slice(0, 500) ?? null,
      checklist: r.checklist.slice(0, 6).map((c) => ({ text: c.text.slice(0, 300), href: c.href ?? null })),
      executedBy: r.executedBy ?? null,
      dueAt: due
    });
  });
}

export type VerificationRow = typeof opsCardVerifications.$inferSelect;

/** Lo pendiente de verificar (de unas familias o de todas), lo que antes vence primero. */
export async function pendingVerifications(tenantId: string, families: PilotFamily[] | null, limit = 20): Promise<VerificationRow[]> {
  const conds = [eq(opsCardVerifications.tenantId, tenantId), eq(opsCardVerifications.status, 'pendiente')];
  if (families) {
    if (!families.length) return [];
    conds.push(inArray(opsCardVerifications.family, families));
  }
  return db.select().from(opsCardVerifications).where(and(...conds)).orderBy(asc(opsCardVerifications.dueAt)).limit(limit);
}

export type VerifyInput = { status: VerifyStatus; fixMode?: 'ia' | 'yo' | null; category?: VerifyCategory | null; note?: string | null; minutes?: number | null };

/** Reglas de lo que pide cada botón (pura). Devuelve el error o null. */
export function verifyInputError(i: VerifyInput): string | null {
  const note = i.note?.trim() ?? '';
  if (i.status === 'algo_mal') {
    if (!i.category) return 'Elige qué estaba mal.';
    if (note.length < 3) return 'Di en una frase qué estaba mal.';
    if (i.fixMode !== 'ia' && i.fixMode !== 'yo') return 'Elige si lo corrige la IA o ya lo has arreglado tú.';
    if (i.fixMode === 'yo' && !(typeof i.minutes === 'number' && i.minutes > 0)) return 'Di cuántos minutos te llevó.';
  }
  if (i.status === 'deshecha') {
    if (!i.category) return 'Elige el motivo.';
    if (note.length < 3) return 'Di en una frase por qué hay que deshacerlo.';
  }
  if (i.status === 'no_puedo' && note.length < 3) return 'Di en una frase por qué no puedes comprobarlo.';
  return null;
}

/**
 * Califica una ejecución. Atómico (solo si sigue pendiente). En M1 ningún ejecutor sabe aún deshacer ni corregir por
 * su cuenta (llegan con cada ejecutor): «que lo corrija la IA», «deshacer» y «no puedo» avisan al dueño con el detalle.
 */
export async function submitVerification(tenantId: string, who: { userId: number; name: string }, id: string, input: VerifyInput): Promise<{ ok: boolean; message: string }> {
  const err = verifyInputError(input);
  if (err) return { ok: false, message: err };
  const [row] = await db
    .update(opsCardVerifications)
    .set({
      status: input.status,
      fixMode: input.status === 'algo_mal' ? (input.fixMode ?? null) : null,
      category: input.category ?? null,
      note: input.note?.trim().slice(0, 2000) || null,
      minutes: typeof input.minutes === 'number' && input.minutes > 0 ? Math.min(600, Math.round(input.minutes)) : null,
      verifiedBy: who.userId,
      verifiedAt: new Date()
    })
    .where(and(eq(opsCardVerifications.id, id), eq(opsCardVerifications.tenantId, tenantId), eq(opsCardVerifications.status, 'pendiente')))
    .returning();
  if (!row) return { ok: false, message: 'Ya estaba verificada por otra persona.' };
  if (input.status === 'todo_bien') return { ok: true, message: 'Verificada. El resultado llegará cuando se mida.' };
  const what =
    input.status === 'algo_mal'
      ? input.fixMode === 'ia'
        ? 'pide que la IA lo corrija'
        : 'lo ha arreglado a mano'
      : input.status === 'deshecha'
        ? 'pide deshacerlo'
        : 'no puede comprobarlo';
  if (!(input.status === 'algo_mal' && input.fixMode === 'yo')) {
    const owner = await getOwnerMember(tenantId).catch(() => null);
    if (owner) {
      const cat = input.category ? ` (${VERIFY_CATEGORIES[input.category]})` : '';
      const html = `🔎 <b>${escapeHtml(who.name)}</b> ${what}${cat}: ${escapeHtml(row.title)}${row.clientName ? ` · ${escapeHtml(row.clientName)}` : ''}\n«${escapeHtml(row.note ?? '')}»`;
      await enqueueNotification({ tenantId, kind: 'digest', dedupeKey: `verificacion:${row.id}`, forClickupUserId: owner.clickupUserId, forName: owner.username, payload: { text: html, toOwner: true } }).catch(() => false);
    }
  }
  return {
    ok: true,
    message:
      input.status === 'algo_mal' && input.fixMode === 'yo'
        ? 'Anotado: lo que cambiaste servirá para que la IA no lo repita.'
        : 'Anotado. Este tipo aún no se deshace ni se corrige solo: se ha avisado a dirección con tu comentario.'
  };
}

/** Pasado el plazo: un aviso al dueño; dos días después, caduca (no cuenta como «todo bien»). Se llama al abrir la cabina. */
export async function sweepVerifications(tenantId: string, now = new Date()): Promise<void> {
  const late = await db
    .select()
    .from(opsCardVerifications)
    .where(and(eq(opsCardVerifications.tenantId, tenantId), eq(opsCardVerifications.status, 'pendiente'), lt(opsCardVerifications.dueAt, now), isNull(opsCardVerifications.remindedAt)))
    .limit(50);
  if (late.length) {
    const owner = await getOwnerMember(tenantId).catch(() => null);
    for (const v of late) {
      const [mark] = await db.update(opsCardVerifications).set({ remindedAt: now }).where(and(eq(opsCardVerifications.id, v.id), isNull(opsCardVerifications.remindedAt))).returning({ id: opsCardVerifications.id });
      if (mark && owner) {
        await enqueueNotification({ tenantId, kind: 'reminder', dedupeKey: `verificacion-tarde:${v.id}`, forClickupUserId: owner.clickupUserId, forName: owner.username, payload: { text: `⏰ Sin verificar pasado el plazo: ${v.title.replace(/</g, '&lt;')}${v.clientName ? ` · ${v.clientName.replace(/</g, '&lt;')}` : ''}`, toOwner: true } }).catch(() => false);
      }
    }
  }
  await db
    .update(opsCardVerifications)
    .set({ status: 'caducada' })
    .where(and(eq(opsCardVerifications.tenantId, tenantId), eq(opsCardVerifications.status, 'pendiente'), lt(opsCardVerifications.dueAt, new Date(now.getTime() - 2 * 86_400_000))));
}

// --- Lo que se le enseña al piloto y a I+D -------------------------------------------------------------------------

export type Calibration = { family: PilotFamily; preguntas: { ok: number; total: number }; trampas: { detectadas: number; total: number } };

/** Calibración de una persona en los últimos 90 días, por familia. */
export async function calibrationOf(tenantId: string, userId: number, days = 90): Promise<Calibration[]> {
  const rows = await db
    .select({ family: opsPilotCalibration.family, kind: opsPilotCalibration.kind, ok: opsPilotCalibration.ok, n: count() })
    .from(opsPilotCalibration)
    .where(and(eq(opsPilotCalibration.tenantId, tenantId), eq(opsPilotCalibration.userId, userId), gte(opsPilotCalibration.createdAt, new Date(Date.now() - days * 86_400_000))))
    .groupBy(opsPilotCalibration.family, opsPilotCalibration.kind, opsPilotCalibration.ok);
  const by = new Map<string, Calibration>();
  for (const r of rows) {
    const f = r.family as PilotFamily;
    const c = by.get(f) ?? { family: f, preguntas: { ok: 0, total: 0 }, trampas: { detectadas: 0, total: 0 } };
    const n = Number(r.n);
    if (r.kind === 'pregunta') {
      c.preguntas.total += n;
      if (r.ok) c.preguntas.ok += n;
    }
    if (r.kind === 'trampa') {
      c.trampas.total += n;
      if (r.ok) c.trampas.detectadas += n;
    }
    by.set(f, c);
  }
  return [...by.values()];
}

export type FeedbackRow = { id: string; taskType: string; family: string; status: string; category: string | null; note: string | null; title: string; clientName: string | null; who: string | null; at: Date };

/** Feedback para I+D IA (§6.9, a mano en M1): lo marcado «algo está mal» y «deshacer» de los últimos días. */
export async function feedbackSince(tenantId: string, days = 7): Promise<FeedbackRow[]> {
  const rows = await db
    .select({
      id: opsCardVerifications.id,
      taskType: opsCardVerifications.taskType,
      family: opsCardVerifications.family,
      status: opsCardVerifications.status,
      category: opsCardVerifications.category,
      note: opsCardVerifications.note,
      title: opsCardVerifications.title,
      clientName: opsCardVerifications.clientName,
      who: users.name,
      at: opsCardVerifications.verifiedAt
    })
    .from(opsCardVerifications)
    .leftJoin(users, eq(users.id, opsCardVerifications.verifiedBy))
    .where(and(eq(opsCardVerifications.tenantId, tenantId), inArray(opsCardVerifications.status, ['algo_mal', 'deshecha']), gte(opsCardVerifications.verifiedAt, new Date(Date.now() - days * 86_400_000))))
    .orderBy(asc(opsCardVerifications.taskType), asc(opsCardVerifications.category), desc(opsCardVerifications.verifiedAt))
    .limit(200);
  return rows.map((r) => ({ ...r, at: r.at ?? new Date(0) }));
}

/** Calidad de la IA por tipo (escalera A): verificadas, cuántas con «algo está mal» o deshechas, y deshechas. */
export async function aiQualityByType(tenantId: string, days = 90): Promise<({ taskType: string } & TypeStats)[]> {
  const rows = await db
    .select({ taskType: opsCardVerifications.taskType, status: opsCardVerifications.status, n: count() })
    .from(opsCardVerifications)
    .where(and(eq(opsCardVerifications.tenantId, tenantId), gte(opsCardVerifications.createdAt, new Date(Date.now() - days * 86_400_000)), sql`${opsCardVerifications.status} IN ('todo_bien', 'algo_mal', 'deshecha', 'caducada', 'no_puedo')`))
    .groupBy(opsCardVerifications.taskType, opsCardVerifications.status);
  const by = new Map<string, { taskType: string } & TypeStats>();
  for (const r of rows) {
    const x = by.get(r.taskType) ?? { taskType: r.taskType, verified: 0, bad: 0, undone: 0, unchecked: 0 };
    by.set(r.taskType, x);
    if (r.status === 'caducada' || r.status === 'no_puedo') {
      x.unchecked! += Number(r.n);
      continue;
    }
    x.verified += Number(r.n);
    if (r.status !== 'todo_bien') x.bad += Number(r.n);
    if (r.status === 'deshecha') x.undone += Number(r.n);
  }
  return [...by.values()];
}

/** Escalera A de un tipo (90 días). */
export async function typeStats(tenantId: string, type: string): Promise<TypeStats> {
  const rows = await db
    .select({ status: opsCardVerifications.status, n: count() })
    .from(opsCardVerifications)
    .where(and(eq(opsCardVerifications.tenantId, tenantId), eq(opsCardVerifications.taskType, type.slice(0, 40)), gte(opsCardVerifications.createdAt, new Date(Date.now() - 90 * 86_400_000)), sql`${opsCardVerifications.status} IN ('todo_bien', 'algo_mal', 'deshecha', 'caducada', 'no_puedo')`))
    .groupBy(opsCardVerifications.status);
  const s: TypeStats = { verified: 0, bad: 0, undone: 0, unchecked: 0 };
  for (const r of rows) {
    if (r.status === 'caducada' || r.status === 'no_puedo') {
      s.unchecked! += Number(r.n);
      continue;
    }
    s.verified += Number(r.n);
    if (r.status !== 'todo_bien') s.bad += Number(r.n);
    if (r.status === 'deshecha') s.undone += Number(r.n);
  }
  return s;
}

/** Escalera B de una persona en una familia (90 días). */
export async function pilotLevelOf(tenantId: string, userId: number, family: PilotFamily): Promise<PilotLevel> {
  // Solo mientras siga siendo piloto de la familia: quien deja de serlo ya no recibe trampas (revisor).
  const p = (await getPilots(tenantId))[family];
  if (p.titular !== userId && p.suplente !== userId) return 'siempre';
  return pilotLevel((await calibrationOf(tenantId, userId)).find((c) => c.family === family));
}

// --- Decidir una tarjeta desde la cabina o «Para ti» ------------------------------------------------------------------

export type CabinaDecider = { userId: number; name: string; isOwner: boolean; isAdmin: boolean; isSuperAdmin?: boolean };

/**
 * Quién puede decidir una familia: la administración, o la persona que la pilota (titular o suplente). En los tipos
 * «solo piloto» (pilotOnly: los arreglos de prompts, que cambian la IA de todas las cuentas), solo el piloto o un
 * super_admin (revisor M2: antes de la cabina, aplicar un arreglo era solo super_admin).
 */
export function canDecideFamily(who: Pick<CabinaDecider, 'userId' | 'isAdmin' | 'isSuperAdmin'>, pilots: PilotMap, family: PilotFamily, pilotOnly = false): boolean {
  const isPilot = pilots[family].titular === who.userId || pilots[family].suplente === who.userId;
  return pilotOnly ? isPilot || Boolean(who.isSuperAdmin) : who.isAdmin || isPilot;
}

/** La tarjeta tal como la ve esta persona (con su trampa, si la tiene). */
export async function cardFor(tenantId: string, who: Pick<CabinaDecider, 'userId'>, sourceKey: string, itemId: string): Promise<{ entry: CabinaCard | null; all: CabinaCard[] }> {
  const pilots = await getPilots(tenantId);
  const all = await cardsForUser(tenantId, who.userId, null, familiesOf(pilots, who.userId), { readOnly: true });
  return { entry: all.find((c) => c.sourceKey === sourceKey && c.itemId === itemId) ?? null, all };
}

/**
 * Decide como piloto: comprueba la familia, resuelve la trampa antes de tocar nada (nunca llega a la fuente) y exige la
 * segunda verificación cuando la tarjeta la pide.
 */
export async function decideAsPilot(
  tenantId: string,
  who: CabinaDecider,
  input: DecideCardInput,
  seen?: string | null
): Promise<{ ok: boolean; message: string; needsCheck?: boolean; trap?: 'aprobada' | 'detectada' }> {
  const pilots = await getPilots(tenantId);
  const { entry } = await cardFor(tenantId, who, input.sourceKey, input.itemId);
  if (!entry) return { ok: false, message: 'Esta tarjeta ya no está pendiente: otra persona o el sistema la ha resuelto.' };
  if (!canDecideFamily(who, pilots, entry.family, Boolean(taskType(entry.card.taskType)?.pilotOnly))) return { ok: false, message: 'Esta tarjeta es de otra familia de trabajo.' };
  // Escalera B: con buena calibración en la familia, la pregunta solo en riesgo alto. «checked» = la pregunta está
  // respondida o esta persona no la necesita para esta tarjeta.
  const needs = checkRequired(entry.card, await pilotLevelOf(tenantId, who.userId, entry.family), taskType(entry.card.taskType)?.actionClass);
  const checked = input.decision === 'aplicar' ? !needs || (await passedChallenge(tenantId, who.userId, input.sourceKey, input.itemId, entry.card)) : false;
  // Lo que decide la persona tiene que ser lo que vio (huella de la tarjeta enviada por el navegador): si la tarjeta cambió
  // (o era una trampa ya resuelta en otra pestaña o por doble clic), no se decide nada.
  if (seen && seen !== cardHash(entry.card)) return { ok: false, message: 'La tarjeta ha cambiado desde que la abriste: vuelve a leerla.' };
  const trap = await activeTrap(tenantId, who.userId, input.sourceKey, input.itemId);
  if (trap && input.decision !== 'confusa') {
    // Las mismas barreras que la tarjeta real (decideCard), para que la trampa no se delate ni cuente de más.
    const t = taskType(entry.card.taskType);
    if (t?.decider === 'owner' && !who.isOwner) return { ok: false, message: 'Esto lo decide quien lleva las operaciones.' };
    if (input.decision === 'aplicar' && entry.level === 'N3') return { ok: false, message: 'Esto es solo un aviso: se resuelve fuera de la herramienta.' };
    if (input.decision === 'aplicar' && entry.card.applyHref) return { ok: false, message: 'Esto se aplica en su pantalla: usa el botón de la tarjeta.' };
    if (input.decision === 'descartar' && input.reason === 'otro' && (input.note?.trim().length ?? 0) < 3) return { ok: false, message: 'Escribe en una frase el motivo.' };
    if (input.decision === 'hecho' && !entry.canMarkDone) return { ok: false, message: 'Esta tarjeta no admite «Ya lo hice».' };
    if (input.decision === 'aplicar' && !checked) return { ok: false, message: 'Responde antes la pregunta de comprobación.', needsCheck: true };
    if (input.decision === 'descartar' && !input.reason) return { ok: false, message: 'Elige el motivo del descarte.' };
    const r = await resolveTrap(tenantId, who, trap.id, input.decision === 'aplicar');
    return { ok: true, message: r.message, trap: r.trap };
  }
  return decideCard(tenantId, { userId: who.userId, name: who.name, isOwner: who.isOwner }, input, { checked });
}

/** Personas de la cuenta que pueden ser piloto (para elegirlas en los ajustes). */
export async function tenantPeople(tenantId: string): Promise<{ id: number; name: string }[]> {
  const rows = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.tenantId, tenantId), isNull(users.deletedAt)));
  return rows.map((r) => ({ id: r.id, name: r.name || r.email })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
