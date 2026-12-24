import 'server-only';
// Módulo Google Ads · quién encola el cierre de cada día y el estado cada 3 horas (24 dic 2026). Las horas, en cierre-rules.ts;
// las descargas, en sync.ts (`syncClose` y `syncStatus`). Lo llama la tarea del planificador «google ads».
import { dueClose, dueStatus, markOf, type Marks } from '@/lib/ads/cierre-rules';
import { patchSettingsState } from '@/lib/ads/findings-store';
import { getSettingsRow, listAccounts } from '@/lib/ads/store';
import { ADS_JOB } from '@/lib/ads/sync';
import { reportError } from '@/lib/core/errors';
import { enqueueJob } from '@/lib/core/jobs';

/**
 * Encola lo que toca ahora en cada cuenta seguida, en su huso. La marca de una cuenta se guarda solo si su trabajo quedó
 * encolado (o ya lo estaba): un fallo al encolar se repite en la vuelta siguiente y no afecta a las demás.
 */
export async function enqueueCloseAndStatus(tenantId: string, now: Date = new Date()): Promise<{ cierres: number; estados: number }> {
  const settings = await getSettingsRow(tenantId);
  const out = { cierres: 0, estados: 0 };
  if (!settings?.syncEnabled || settings.authMode === 'none') return out;
  const state = (settings.state ?? {}) as { cierres?: Marks; estados?: Marks };
  const cierres: Marks = { ...state.cierres };
  const estados: Marks = { ...state.estados };
  for (const acc of await listAccounts(tenantId, { trackedOnly: true, simulated: settings.authMode === 'sim' })) {
    const tz = acc.timeZone || 'Europe/Madrid';
    const common = { tenantId, scopeType: 'cuenta', scopeId: acc.id } as const;
    try {
      const day = dueClose(now, tz, markOf(cierres, acc.id));
      if (day) {
        // Dos intentos, no tres: con tres fallos seguidos la fuente sale «caída» antes de la pasada de las 06:30.
        await enqueueJob({ ...common, kind: ADS_JOB.sincronizar, payload: { accountId: acc.id, cierre: day }, priority: 4, maxAttempts: 2, dedupeKey: `${ADS_JOB.sincronizar}:${acc.id}:cierre:${day}` });
        cierres[acc.id] = day;
        out.cierres++;
      }
      const slot = dueStatus(now, tz, markOf(estados, acc.id));
      if (slot) {
        await enqueueJob({ ...common, kind: ADS_JOB.estado, payload: { accountId: acc.id }, priority: 4, dedupeKey: `${ADS_JOB.estado}:${acc.id}` });
        estados[acc.id] = slot;
        out.estados++;
      }
    } catch (e) {
      reportError({ source: 'ads', area: 'cierre', tenantId, message: 'Google Ads: fallo al encolar el cierre del día o el estado de una cuenta', error: e, severity: 'aviso' });
    }
  }
  if (out.cierres || out.estados) await patchSettingsState(tenantId, { ...(out.cierres ? { cierres } : {}), ...(out.estados ? { estados } : {}) });
  return out;
}
