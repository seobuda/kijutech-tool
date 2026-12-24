// Pruebas de Google Ads con base de datos real (3 dic 2026): que el trabajador de la app local no toque la empresa de
// pruebas mientras corre la prueba. Con la descarga encendida, el planificador de Ads lanza las pasadas por reloj (06:30,
// 13:00 y 19:00) y las programaciones de la empresa enseguida, y el trabajador local las corre EN PARALELO con la prueba
// (descargas, evaluaciones, avisos): por eso fallaban a veces, sobre todo justo después del mediodía. Aquí se marcan las
// pasadas del día (con el cierre de ayer y el estado cada 3 horas) como hechas y se pausan sus programaciones. Solo usa datos que el trabajador ya respeta (estado de Ads y
// `job_schedules.paused_until`), así que vale también con una app local de una versión anterior.
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { jobSchedules } from '@/lib/db/schema';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { METRIC_SLOTS } from '@/lib/ads/quota';
import { zonedParts } from '@/lib/ads/rules';

export async function quietAdsTenant(tenantId: string): Promise<void> {
  const today = zonedParts(new Date(), 'Europe/Madrid').date;
  await patchSettingsState(tenantId, { lastMorningSync: today, metricSlots: Object.fromEntries(METRIC_SLOTS.map((s) => [s.key, today])), cierres: { '*': today }, estados: { '*': `${today}T99` } });
  await db.update(jobSchedules).set({ pausedUntil: sql`now() + interval '1 day'` }).where(eq(jobSchedules.tenantId, tenantId));
}
