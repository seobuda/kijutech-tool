import 'server-only';

// Google Ads · lote 5B (tanda 5): la repetición de 90 días y sus marcas viven en tablas propias (migración 0096), no en
// ads_settings.state. La fila de ajustes se lee cada 30 s y cada `patchSettingsState` la reescribía entera; las marcas se
// reescribían como un objeto (dos marcas a la vez podían pisarse). Ahora: una fila por agencia para la repetición
// (`ads_calibration_runs`) y una por ejemplo marcado (`ads_calibration_marks`), cada cambio en una sola sentencia.
// Aparte de replay.ts para que la tasa de avisos útiles (usefulness.ts) lea las marcas sin importar la repetición.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsCalibrationMarks, adsCalibrationRuns } from '@/lib/db/schema';
import type { FindingKind } from '@/lib/ads/finding-rules';
import type { AccountReplay, CalibrationMark, CalibrationState } from '@/lib/ads/replay';

/** La última repetición guardada (o null). */
export async function loadCalibration(tenantId: string): Promise<CalibrationState | null> {
  const [r] = await db.select().from(adsCalibrationRuns).where(eq(adsCalibrationRuns.tenantId, tenantId)).limit(1);
  if (!r || !Array.isArray(r.accounts)) return null;
  return { at: r.at.toISOString(), by: r.by, mode: r.mode === 'real' ? 'real' : 'sim', days: r.days, accounts: r.accounts as AccountReplay[] };
}

/** Sustituye la repetición guardada (una sola sentencia). */
export async function saveCalibration(tenantId: string, st: CalibrationState): Promise<void> {
  const values = { at: new Date(st.at), by: st.by.slice(0, 120), mode: st.mode, days: st.days, accounts: st.accounts as unknown[], updatedAt: new Date() };
  await db.insert(adsCalibrationRuns).values({ tenantId, ...values }).onConflictDoUpdate({ target: adsCalibrationRuns.tenantId, set: values });
}

export type StoredMark = { id: string; mark: CalibrationMark; kind: string | null; accountId: string | null; markedAt: Date };

/** Todas las marcas de la agencia (también las de repeticiones anteriores: son prueba para la tasa de avisos útiles). */
export async function loadMarkRows(tenantId: string): Promise<StoredMark[]> {
  const rows = await db.select().from(adsCalibrationMarks).where(eq(adsCalibrationMarks.tenantId, tenantId));
  return rows.filter((r) => r.mark === 'real' || r.mark === 'falsa').map((r) => ({ id: r.exampleId, mark: r.mark as CalibrationMark, kind: r.kind, accountId: r.accountId, markedAt: r.markedAt }));
}

export async function loadMarks(tenantId: string): Promise<Record<string, CalibrationMark>> {
  return Object.fromEntries((await loadMarkRows(tenantId)).map((m) => [m.id, m.mark]));
}

/** Guarda (o quita, con null) la marca de un ejemplo: una sola sentencia, sin tocar las demás. */
export async function setMark(tenantId: string, id: string, mark: CalibrationMark | null, where: { kind: FindingKind; accountId: string }, userId: number | null): Promise<void> {
  if (!mark) {
    await db.delete(adsCalibrationMarks).where(and(eq(adsCalibrationMarks.tenantId, tenantId), eq(adsCalibrationMarks.exampleId, id)));
    return;
  }
  const set = { mark, kind: where.kind, accountId: where.accountId, markedBy: userId, markedAt: new Date() };
  await db
    .insert(adsCalibrationMarks)
    .values({ tenantId, exampleId: id, ...set })
    .onConflictDoUpdate({ target: [adsCalibrationMarks.tenantId, adsCalibrationMarks.exampleId], set });
}

/** Dónde está un ejemplo en la repetición guardada (cuenta y regla), o null si ya no está. */
export function findExample(st: CalibrationState | null, id: string): { accountId: string; kind: FindingKind } | null {
  for (const a of st?.accounts ?? []) {
    for (const [kind, t] of Object.entries(a.rules)) if ((t?.examples ?? []).some((e) => e.id === id)) return { accountId: a.accountId, kind: kind as FindingKind };
  }
  return null;
}
