import 'server-only';

import { createHash } from 'node:crypto';
import { and, desc, eq, like, lt } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { jobSchedules, opsSettings } from '@/lib/db/schema';
import { registerJobKind, registerProcess } from '@/lib/core/jobs';
import { readPrivateClosureComments } from '@/lib/operaciones/clickup';
import { localTimeMs, shiftDate, todayIn } from '@/lib/operaciones/jornada';
import { getClickUpToken } from '@/lib/operaciones/queries';
import { getScheduleMap, listProfiles } from '@/lib/operaciones/team-profiles';
import { resolvePrivateClosures } from '@/lib/operaciones/private-closures';
import { briefWorkday, closureSummary, closureWindow, isClosureForDay, nextBriefCutoff, PRIVATE_BRIEF_HOUR, PRIVATE_BRIEF_TZ, type BriefRow } from '@/lib/operaciones/private-brief-core';

export const PRIVATE_BRIEF_PROCESS = 'ops.private-brief';
const PREFIX = 'private_brief_f1:';
const CONFIG_KEY = 'private_brief_f1_config';
const EVERY_MINUTES = 5;
const CONFIG = z.object({
  enabled: z.boolean(),
  sources: z.array(z.object({
    personId: z.string().regex(/^\d{1,20}$/),
    threadId: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
  }).strict()).max(3),
}).strict().refine(({ enabled, sources }) =>
  (!enabled || sources.length > 0) && new Set(sources.map((source) => source.personId)).size === sources.length);
export type PrivateBriefConfig = z.infer<typeof CONFIG>;
const defaultConfig: PrivateBriefConfig = { enabled: false, sources: [] };
const BRIEF = z.object({
  date: z.string(),
  attempts: z.number(),
  sourceVersion: z.string().optional(),
  rows: z.array(z.object({
    personId: z.string(),
    name: z.string(),
    workDate: z.string().optional(),
    status: z.enum(['closed', 'missing', 'excused', 'unavailable']),
    summary: z.string().optional(),
    decision: z.string().optional(),
  })),
});
type PrivateBrief = z.infer<typeof BRIEF>;
type BriefSource = z.infer<typeof CONFIG>['sources'][number];

function versionOf(config: PrivateBriefConfig): string {
  return createHash('sha256').update(JSON.stringify(config.sources)).digest('hex');
}

function parseBrief(value: string) {
  return BRIEF.parse(JSON.parse(value));
}

const owned = (tenantId: string, key: string) => and(eq(opsSettings.tenantId, tenantId), eq(opsSettings.key, key));

export async function getPrivateBriefConfig(tenantId: string): Promise<PrivateBriefConfig> {
  const [stored] = await db.select({ value: opsSettings.value }).from(opsSettings)
    .where(owned(tenantId, CONFIG_KEY)).limit(1);
  return stored ? CONFIG.parse(JSON.parse(stored.value)) : defaultConfig;
}

export async function savePrivateBriefConfig(tenantId: string, input: PrivateBriefConfig) {
  const config = CONFIG.parse(input);
  if (config.enabled) {
    const active = await getScheduleMap(tenantId);
    if (config.sources.some(({ personId }) => !active.get(personId)?.active)) {
      throw new Error('Todos los vínculos deben corresponder a fichas activas de la cuenta');
    }
  }
  const now = new Date();
  const day = todayIn(PRIVATE_BRIEF_TZ, now);
  const cutoff = new Date(localTimeMs(PRIVATE_BRIEF_TZ, day, PRIVATE_BRIEF_HOUR));
  const nextRunAt = !briefWorkday(day) ? nextBriefCutoff(day) : cutoff > now ? cutoff : now;
  const scope = {
    tenantId, processKey: PRIVATE_BRIEF_PROCESS, scopeId: '',
  };
  await db.transaction(async (tx) => {
    const value = JSON.stringify(config);
    await tx.insert(opsSettings).values({ tenantId, key: CONFIG_KEY, value })
      .onConflictDoUpdate({ target: [opsSettings.tenantId, opsSettings.key], set: { value, updatedAt: now } });
    await tx.insert(jobSchedules).values({
      ...scope, scopeType: 'cuenta', everyMinutes: EVERY_MINUTES, enabled: config.enabled, nextRunAt,
    }).onConflictDoUpdate({
      target: [jobSchedules.tenantId, jobSchedules.processKey, jobSchedules.scopeId],
      set: { enabled: config.enabled, everyMinutes: EVERY_MINUTES, nextRunAt, updatedAt: now },
    });
  });
}

export async function getPrivateBrief(tenantId: string): Promise<PrivateBrief | null> {
  const cfg = await getPrivateBriefConfig(tenantId);
  if (!cfg.enabled) return null;
  const [stored] = await db.select({ value: opsSettings.value }).from(opsSettings)
    .where(and(eq(opsSettings.tenantId, tenantId), like(opsSettings.key, 'private\\_brief\\_f1:%')))
    .orderBy(desc(opsSettings.key)).limit(1);
  const brief = stored ? parseBrief(stored.value) : null;
  return brief?.sourceVersion === versionOf(cfg) ? brief : null;
}

async function generate(tenantId: string, signal: AbortSignal, heartbeat: () => Promise<void>) {
  const cfg = await getPrivateBriefConfig(tenantId);
  if (!cfg.enabled) return;
  const now = new Date();
  const date = todayIn(PRIVATE_BRIEF_TZ, now);
  const cutoff = localTimeMs(PRIVATE_BRIEF_TZ, date, PRIVATE_BRIEF_HOUR);
  if (!briefWorkday(date)) {
    await planNextBrief(tenantId, date, cfg);
    return;
  }
  if (now.getTime() < cutoff) return;

  const key = PREFIX + date;
  const [stored] = await db.select({ value: opsSettings.value }).from(opsSettings)
    .where(owned(tenantId, key)).limit(1);
  const sourceVersion = versionOf(cfg);
  const existing = stored ? parseBrief(stored.value) : null;
  const previous = existing?.sourceVersion === sourceVersion ? existing : null;
  if (previous && (previous.attempts >= 3 || previous.rows.every((row) => row.status !== 'unavailable'))) {
    await planNextBrief(tenantId, date, cfg);
    return;
  }

  const [profiles, schedules, connection] = await Promise.all([
    listProfiles(tenantId), getScheduleMap(tenantId), getClickUpToken(tenantId),
  ]);
  const dates = new Map<string, NonNullable<ReturnType<typeof closureWindow>>>();
  const names = new Map<string, string>();
  for (const profile of profiles) {
    if (profile.clickupUserId && profile.active) names.set(profile.clickupUserId, profile.name);
  }

  for (const source of cfg.sources) {
    const schedule = schedules.get(source.personId);
    if (!schedule?.active || !names.has(source.personId)) continue;
    const window = closureWindow(schedule, cutoff);
    if (window) dates.set(source.personId, window);
  }

  // Un hilo que se comparte entre personas se lee una vez, cubriendo la ventana más antigua.
  const earliest = new Map<string, number>();
  for (const source of cfg.sources) {
    const window = dates.get(source.personId);
    if (!window || window.excused || previous?.rows.some((row) => row.personId === source.personId && row.status !== 'unavailable')) continue;
    earliest.set(source.threadId, Math.min(earliest.get(source.threadId) ?? Infinity, window.startMs));
  }
  const sources = new Map<string, Awaited<ReturnType<typeof readPrivateClosureComments>>>();
  for (const [thread, since] of earliest) {
    if (!connection?.workspaceId) break;
    signal.throwIfAborted();
    try {
      const comments = await readPrivateClosureComments(connection.token, connection.workspaceId, thread, since, signal, heartbeat);
      sources.set(thread, comments);
    } catch {
      // Una fuente con fallo no vacía el resto del parte ni se interpreta como ausencia.
      signal.throwIfAborted();
    }
  }

  const rows = cfg.sources.map((source: BriefSource): BriefRow => {
    const last = previous?.rows.find((row) => row.personId === source.personId && row.status !== 'unavailable');
    if (last) return last;
    const name = names.get(source.personId) ?? 'Persona sin ficha activa';
    const window = dates.get(source.personId);
    const base = { personId: source.personId, name, workDate: window?.date };
    if (!window) return { ...base, status: 'unavailable' };
    const comments = sources.get(source.threadId)?.filter((comment) => isClosureForDay(comment, window));
    const [row] = resolvePrivateClosures([{ ...source, ...window }], new Map(comments ? [[source.threadId, { kind: 'read', comments }]] : []));
    if (row.status !== 'closed') return { ...base, status: row.status };
    return { ...base, status: 'closed', ...closureSummary(row.comment.text) };
  });

  signal.throwIfAborted();
  const attempts = (previous?.attempts ?? 0) + 1;
  const value = JSON.stringify({ date, attempts, sourceVersion, rows });
  const saved = await db.transaction(async (tx) => {
    const [active] = await tx.select({ value: opsSettings.value }).from(opsSettings)
      .where(owned(tenantId, CONFIG_KEY)).for('update');
    if (!active || active.value !== JSON.stringify(cfg)) return false;
    if (stored) {
      // Un trabajo tardío no pisa un reintento concurrente.
      const updated = await tx.update(opsSettings).set({ value, updatedAt: now })
        .where(and(owned(tenantId, key), eq(opsSettings.value, stored.value))).returning({ id: opsSettings.id });
      return updated.length > 0;
    }
    const inserted = await tx.insert(opsSettings).values({ tenantId, key, value })
      .onConflictDoNothing({ target: [opsSettings.tenantId, opsSettings.key] }).returning({ id: opsSettings.id });
    return inserted.length > 0;
  });
  if (!saved) return;
  if (attempts >= 3 || rows.every((row) => row.status !== 'unavailable')) await planNextBrief(tenantId, date, cfg);
  await db.delete(opsSettings).where(and(eq(opsSettings.tenantId, tenantId),
    like(opsSettings.key, 'private\\_brief\\_f1:%'), lt(opsSettings.key, PREFIX + shiftDate(date, -14))));
}

async function planNextBrief(tenantId: string, day: string, config: PrivateBriefConfig) {
  await db.transaction(async (tx) => {
    const [active] = await tx.select({ value: opsSettings.value }).from(opsSettings)
      .where(owned(tenantId, CONFIG_KEY)).for('update');
    if (!active || active.value !== JSON.stringify(config)) return;
    await tx.update(jobSchedules).set({ nextRunAt: nextBriefCutoff(day), updatedAt: new Date() })
      .where(and(eq(jobSchedules.tenantId, tenantId), eq(jobSchedules.processKey, PRIVATE_BRIEF_PROCESS), eq(jobSchedules.scopeId, '')));
  });
}

export function registerPrivateBrief(): void {
  registerJobKind({
    kind: PRIVATE_BRIEF_PROCESS, timeoutS: 240, maxConcurrent: 1, maxAttempts: 1,
    run: ({ tenantId, signal, heartbeat }) => generate(tenantId, signal, heartbeat),
  });
  registerProcess({
    key: PRIVATE_BRIEF_PROCESS, scopeType: 'cuenta', label: 'Parte privado de cierres',
    defaultEveryMinutes: EVERY_MINUTES, enqueue: () => ({ kind: PRIVATE_BRIEF_PROCESS }),
  });
}
