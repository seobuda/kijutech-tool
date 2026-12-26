import 'server-only';

// Programa de reseñas contra la base (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §1 y §3). Es una recomendación aparte de la
// estrategia: guarda el punto de partida, junta lecturas a mano y de la ficha, y recuerda a la persona responsable una vez al mes.
// No envía nada al cliente, no crea encargos y no consulta nada de pago.
import { and, desc, eq, inArray, isNull, like } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoLocalPlaces, seoLocalSnapshots, seoPlanItems, seoReviewPrograms, seoReviewReadings, seoTaskEvents, seoTasks } from '@/lib/db/schema';
import { StrategyError, type ReviewProgram, type ReviewReading } from '@/lib/seo/estrategia/contrato';
import { writeReviewLink } from '@/lib/seo/local/ficha-rules';
import { cleanReviewUrl, clientTextOf, kitFor, mergeReadings, monthlyRate, reminderDueOf, REMINDER_KEY, reminderTitle, rivalsOf } from '@/lib/seo/resenas/programa-rules';
import { addDays, madridToday } from '@/lib/seo/tareas/rules';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const TECHNIQUE = 'campana_resenas';
/** Los recordatorios de un proyecto en el plan. */
const reminders = (tenantId: string, projectId: string) => and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.technique, TECHNIQUE), like(seoPlanItems.planKey, `${REMINDER_KEY}%`));
const program = (tenantId: string, projectId: string) => and(eq(seoReviewPrograms.projectId, projectId), eq(seoReviewPrograms.tenantId, tenantId));

async function base(tenantId: string, projectId: string) {
  const [p] = await db.select({ clientId: projects.clientId, project: projects.name, client: clients.name, status: projects.status }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
  const [row] = await db.select().from(seoReviewPrograms).where(program(tenantId, projectId)).limit(1);
  return { p, row: row ?? null };
}

/** Lecturas (a mano y de la ficha confirmada), competencia y enlace. */
async function measures(tenantId: string, projectId: string, clientId: string | null) {
  const manual = await db.select().from(seoReviewReadings).where(and(eq(seoReviewReadings.projectId, projectId), eq(seoReviewReadings.tenantId, tenantId)));
  const places = clientId ? await db.select({ id: seoLocalPlaces.id, role: seoLocalPlaces.role, placeId: seoLocalPlaces.placeId }).from(seoLocalPlaces).where(and(eq(seoLocalPlaces.tenantId, tenantId), eq(seoLocalPlaces.clientId, clientId), eq(seoLocalPlaces.status, 'confirmada'))) : [];
  const own = places.find((x) => x.role === 'cliente');
  const rivals = places.filter((x) => x.role === 'competidor').map((x) => x.id);
  const snaps = own ? await db.select({ at: seoLocalSnapshots.takenAt, votes: seoLocalSnapshots.votes, rating: seoLocalSnapshots.rating }).from(seoLocalSnapshots).where(eq(seoLocalSnapshots.placeRowId, own.id)).orderBy(desc(seoLocalSnapshots.takenAt)).limit(200) : [];
  const last = rivals.length ? await db.selectDistinctOn([seoLocalSnapshots.placeRowId], { votes: seoLocalSnapshots.votes }).from(seoLocalSnapshots).where(inArray(seoLocalSnapshots.placeRowId, rivals)).orderBy(seoLocalSnapshots.placeRowId, desc(seoLocalSnapshots.takenAt)) : [];
  const automatic = snaps.reverse().flatMap((s): ReviewReading[] => (s.votes === null ? [] : [{ takenOn: madridToday(s.at), votes: s.votes, rating: s.rating, source: 'automatica' }]));
  return {
    readings: mergeReadings(manual.map((r) => ({ takenOn: r.takenOn, votes: r.votes, rating: r.rating, source: 'manual' as const })), automatic),
    rivals: rivalsOf(last.map((x) => x.votes)),
    placeUrl: own?.placeId ? writeReviewLink(own.placeId) : null
  };
}

/** Desde cuándo se compara: el inicio del programa o, si la primera lectura llegó más tarde, el día de esa lectura (va en `kit`). */
const comparedFrom = (row: { startedOn: string; kit: Record<string, unknown> }): string => (typeof row.kit.baselineOn === 'string' ? row.kit.baselineOn : row.startedOn);

export async function getReviewProgram(tenantId: string, projectId: string, now = new Date()): Promise<ReviewProgram> {
  const { p, row } = await base(tenantId, projectId);
  const m = await measures(tenantId, projectId, p.clientId);
  const last = m.readings.at(-1) ?? null;
  const reviewUrl = m.placeUrl ?? row?.reviewUrl ?? null;
  const baseline = { votes: row?.baselineVotes ?? null, rating: row?.baselineRating ?? null, monthly: row?.baselineMonthly ?? null };
  const from = row ? comparedFrom(row) : null;
  // El ritmo de ahora cuenta desde el inicio de la comparación, con el punto de partida como primera lectura.
  const since = from && baseline.votes !== null ? mergeReadings([{ takenOn: from, votes: baseline.votes, rating: baseline.rating, source: 'manual' }], m.readings) : m.readings;
  const current = { votes: last?.votes ?? null, rating: last?.rating ?? null, monthly: last ? monthlyRate(since, last.takenOn, from ?? undefined) : null, asOf: last?.takenOn ?? null };
  return {
    status: (row?.status as ReviewProgram['status'] | undefined) ?? 'sin_empezar',
    startedOn: row?.startedOn ?? null,
    baseline,
    now: current,
    readings: m.readings,
    rivals: m.rivals,
    reviewUrl,
    kit: kitFor(p.client ?? p.project, reviewUrl),
    deliveredOn: row?.deliveredOn ?? null,
    lastReminderOn: row?.lastReminderOn ?? null,
    reminderDue: row ? reminderDueOf(row, madridToday(now)) : false,
    clientText: clientTextOf(from, baseline, current)
  };
}

const checkReading = (votes: number, rating: number | null) => {
  if (!Number.isInteger(votes) || votes < 0 || votes > 1_000_000) throw new StrategyError('El número de reseñas no es válido.');
  if (rating !== null && !(rating >= 1 && rating <= 5)) throw new StrategyError('La nota va de 1 a 5.');
};
function urlOf(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const url = cleanReviewUrl(raw);
  if (!url) throw new StrategyError('Pega un enlace de Google para dejar reseñas.');
  return url;
}

/** Empieza (o vuelve a poner en marcha) el programa. El punto de partida se guarda una vez y no se toca. */
export async function startReviewProgram(tenantId: string, projectId: string, by: string, input: { votes?: number | null; rating?: number | null; reviewUrl?: string | null } = {}, now = new Date()): Promise<void> {
  const { row } = await base(tenantId, projectId);
  if (row) return setReviewProgram(tenantId, projectId, { status: 'activo', ...(input.reviewUrl ? { reviewUrl: input.reviewUrl } : {}) }, by);
  const today = madridToday(now);
  const reviewUrl = urlOf(input.reviewUrl);
  if (input.votes != null) checkReading(input.votes, input.rating ?? null);
  await db.transaction(async (tx) => {
    const r = await tx.insert(seoReviewPrograms).values({ projectId, tenantId, startedOn: today, reviewUrl, updatedBy: by.slice(0, 120) }).onConflictDoNothing().returning({ id: seoReviewPrograms.projectId });
    if (r.length && input.votes != null) await upsertReading(tx, tenantId, projectId, { votes: input.votes, rating: input.rating ?? null, takenOn: today }, by);
  });
  await fillBaseline(tenantId, projectId);
}

/**
 * Completa lo que falte del punto de partida: la lectura más cercana al inicio (siete días como mucho) o, si no la hay, la primera
 * posterior, con su fecha. Y el ritmo anterior al programa.
 */
async function fillBaseline(tenantId: string, projectId: string): Promise<void> {
  const { p, row } = await base(tenantId, projectId);
  if (!row || (row.baselineVotes !== null && row.baselineMonthly !== null)) return;
  const { readings } = await measures(tenantId, projectId, p.clientId);
  const gap = (r: ReviewReading) => Math.abs(Date.parse(r.takenOn) - Date.parse(row.startedOn));
  const near = readings.filter((r) => r.takenOn >= addDays(row.startedOn, -7) && r.takenOn <= addDays(row.startedOn, 7)).sort((a, b) => gap(a) - gap(b))[0];
  const later = near ? undefined : readings.find((r) => r.takenOn > row.startedOn);
  const first = near ?? later;
  const monthly = row.baselineMonthly === null ? monthlyRate(readings, row.startedOn) : null;
  const at = { updatedAt: new Date() };
  if (row.baselineVotes === null && first)
    await db.update(seoReviewPrograms).set({ baselineVotes: first.votes, baselineRating: first.rating, ...(later ? { kit: { ...row.kit, baselineOn: later.takenOn } } : {}), ...at }).where(and(program(tenantId, projectId), isNull(seoReviewPrograms.baselineVotes)));
  if (monthly !== null) await db.update(seoReviewPrograms).set({ baselineMonthly: monthly, ...at }).where(and(program(tenantId, projectId), isNull(seoReviewPrograms.baselineMonthly)));
}

export async function setReviewProgram(tenantId: string, projectId: string, input: { status?: 'activo' | 'pausado' | 'terminado'; reviewUrl?: string | null }, by: string): Promise<void> {
  await base(tenantId, projectId);
  if (input.status && !['activo', 'pausado', 'terminado'].includes(input.status)) throw new StrategyError('Estado no válido.');
  const reviewUrl = input.reviewUrl === undefined ? undefined : urlOf(input.reviewUrl);
  await db.transaction(async (tx) => {
    const r = await tx
      .update(seoReviewPrograms)
      .set({ ...(input.status ? { status: input.status } : {}), ...(reviewUrl !== undefined ? { reviewUrl } : {}), updatedBy: by.slice(0, 120), updatedAt: new Date() })
      .where(program(tenantId, projectId))
      .returning({ id: seoReviewPrograms.projectId });
    if (!r.length) throw new StrategyError('El programa de reseñas no ha empezado.');
    if (input.status && input.status !== 'activo') await settle(tx, tenantId, projectId, 'caducada', 'programa_parado', by);
  });
}

async function upsertReading(q: Pick<Tx, 'insert'>, tenantId: string, projectId: string, r: { votes: number; rating: number | null; takenOn: string }, by: string): Promise<void> {
  const v = { votes: r.votes, rating: r.rating, byName: by.slice(0, 120) };
  await q.insert(seoReviewReadings).values({ tenantId, projectId, takenOn: r.takenOn, ...v }).onConflictDoUpdate({ target: [seoReviewReadings.projectId, seoReviewReadings.takenOn], set: v });
}
/** Lectura a mano. Repetir el día la corrige. Vale una fecha pasada: sirve para saber el ritmo de antes. */
export async function addReading(tenantId: string, projectId: string, input: { votes: number; rating?: number | null; takenOn?: string | null }, by: string, now = new Date()): Promise<void> {
  await base(tenantId, projectId);
  const today = madridToday(now);
  const takenOn = input.takenOn || today;
  checkReading(input.votes, input.rating ?? null);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(takenOn) || Number.isNaN(Date.parse(takenOn)) || takenOn > today || takenOn < addDays(today, -730)) throw new StrategyError('La fecha tiene que ser de los dos últimos años.');
  await upsertReading(db, tenantId, projectId, { votes: input.votes, rating: input.rating ?? null, takenOn }, by);
  await fillBaseline(tenantId, projectId);
}

/** Cierra el recordatorio abierto y su tarea. */
async function settle(tx: Tx, tenantId: string, projectId: string, status: 'hecha' | 'caducada', event: string, by: string): Promise<void> {
  const items = await tx.update(seoPlanItems).set({ status, updatedAt: new Date() }).where(and(reminders(tenantId, projectId), eq(seoPlanItems.status, 'aprobada'))).returning({ id: seoPlanItems.id });
  if (!items.length) return;
  const rows = await tx
    .update(seoTasks)
    .set({ status: 'cerrada', waitUntil: null, waitReason: null, verifyOn: null, ...(status === 'hecha' ? { doneAt: new Date() } : {}), updatedAt: new Date() })
    .where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.origin, 'plan'), inArray(seoTasks.originRef, items.map((i) => i.id)), inArray(seoTasks.status, ['pendiente', 'esperando'])))
    .returning({ id: seoTasks.id });
  if (rows.length) await tx.insert(seoTaskEvents).values(rows.map((t) => ({ tenantId, taskId: t.id, kind: event, byName: by.slice(0, 120) })));
}

async function mark(tenantId: string, projectId: string, by: string, delivered: boolean, now: Date): Promise<void> {
  const { p, row } = await base(tenantId, projectId);
  if (row?.status !== 'activo') throw new StrategyError('El programa de reseñas no está en marcha.');
  const today = madridToday(now);
  const { placeUrl } = await measures(tenantId, projectId, p.clientId);
  await db.transaction(async (tx) => {
    // Al entregar se guarda el material tal como se dio.
    await tx.update(seoReviewPrograms).set({ lastReminderOn: today, ...(delivered ? { deliveredOn: today, kit: { ...row.kit, ...kitFor(p.client ?? p.project, placeUrl ?? row.reviewUrl) } } : {}), updatedBy: by.slice(0, 120), updatedAt: new Date() }).where(program(tenantId, projectId));
    await settle(tx, tenantId, projectId, 'hecha', 'hecha', by);
  });
}
export const markDelivered = (tenantId: string, projectId: string, by: string, now = new Date()) => mark(tenantId, projectId, by, true, now);
export const markReminded = (tenantId: string, projectId: string, by: string, now = new Date()) => mark(tenantId, projectId, by, false, now);

/** Lo llama la respuesta a una tarea. Solo actúa si es un recordatorio de reseñas; en ese caso no queda nada que comprobar. */
export async function reminderAnswered(tx: Tx, task: { id: string; tenantId: string; projectId: string; originRef: string | null }, kind: 'hecha' | 'no_problema' | 'reabierta', by: string, today: string): Promise<boolean> {
  const [item] = await tx
    .update(seoPlanItems)
    .set({ status: kind === 'hecha' ? 'hecha' : kind === 'reabierta' ? 'aprobada' : 'descartada', updatedAt: new Date() })
    .where(and(reminders(task.tenantId, task.projectId), eq(seoPlanItems.id, task.originRef!)))
    .returning({ evidence: seoPlanItems.evidence });
  if (!item) return false;
  if (kind === 'hecha') {
    const entrega = (item.evidence as { paso?: string }).paso === 'entregar';
    await tx.update(seoTasks).set({ status: 'cerrada', verifyOn: null }).where(eq(seoTasks.id, task.id));
    await tx.update(seoReviewPrograms).set({ lastReminderOn: today, ...(entrega ? { deliveredOn: today } : {}), updatedBy: by.slice(0, 120), updatedAt: new Date() }).where(program(task.tenantId, task.projectId));
  }
  return true;
}

/**
 * Pasada diaria. Si toca recordárselo al cliente, deja una propuesta ya aprobada del plan (sin encargo ni ciclo), que se convierte en
 * tarea en la siguiente puesta al día. Como mucho una abierta y una al mes. «No es un problema» la salta hasta el mes siguiente.
 */
export async function reviewPass(tenantId: string, projectId: string, now = new Date()): Promise<{ created: boolean }> {
  const { p, row } = await base(tenantId, projectId);
  const today = madridToday(now);
  if (!row || p.status !== 'active') return { created: false };
  // Las lecturas de la ficha llegan solas: el punto de partida que faltaba se completa aquí.
  if (row.status === 'activo') await fillBaseline(tenantId, projectId);
  if (!reminderDueOf(row, today)) return { created: false };
  const [open] = await db.select({ id: seoPlanItems.id }).from(seoPlanItems).where(and(reminders(tenantId, projectId), eq(seoPlanItems.status, 'aprobada'))).limit(1);
  if (open) return { created: false };
  const entrega = !row.deliveredOn;
  // Sin `decidedAt`: no gasta las horas de Arreglos del mes (se cuentan aparte, como recomendación).
  const values = { title: reminderTitle(entrega), description: 'El material y las lecturas están en Estrategia, apartado Reseñas.', status: 'aprobada', evidence: { programa: 'resenas', paso: entrega ? 'entregar' : 'recordar' }, updatedAt: new Date() };
  return db.transaction(async (tx) => {
    // Al reanudar el programa en el mismo mes se recupera el recordatorio que se cerró al pausarlo.
    const [item] = await tx
      .insert(seoPlanItems)
      .values({ tenantId, projectId, planKey: `${REMINDER_KEY}${today.slice(0, 7)}`, technique: TECHNIQUE, priority: 3, estHours: '0.5', origin: 'persona', decidedBy: 'Programa de reseñas', ...values })
      .onConflictDoUpdate({ target: [seoPlanItems.projectId, seoPlanItems.planKey], set: values, setWhere: eq(seoPlanItems.status, 'caducada') })
      .returning({ id: seoPlanItems.id });
    if (!item) return { created: false };
    await tx.update(seoTasks).set({ status: 'pendiente', doneAt: null, updatedAt: new Date() }).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.originRef, item.id), eq(seoTasks.status, 'cerrada')));
    return { created: true };
  });
}
