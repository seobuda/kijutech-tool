import 'server-only';

// Módulo Google Ads · vincular una cuenta con su cliente y seguirla o no (funciones internas; quien llama ya comprobó el
// permiso «admin»). Las usan las acciones de siempre de Ajustes (`linkAdsAccountAction`, `setAdsAccountTrackedAction`) y
// el alta en bloque (11 dic 2026), así que hacerlo a mano o en bloque da el mismo resultado. Nada escribe en Google Ads.
import { closeAccountFindings } from '@/lib/ads/findings-store';
import { clientBelongs, getAccount, updateAccount } from '@/lib/ads/store';
import { syncSchedules } from '@/lib/ads/sync';

export type SetupResult = { ok: true } | { ok: false; error: string };

/** Vincular a mano una cuenta con su cliente (o desvincularla con null). Las simuladas nunca se vinculan. */
export async function linkAccount(tenantId: string, accountId: string, clientId: string | null): Promise<SetupResult> {
  const acc = await getAccount(tenantId, String(accountId ?? ''));
  if (!acc) return { ok: false, error: 'Esa cuenta no existe.' };
  if (acc.simulated) return { ok: false, error: 'Las cuentas simuladas no se vinculan a clientes reales.' };
  if (clientId) {
    if (!(await clientBelongs(tenantId, String(clientId)))) return { ok: false, error: 'Ese cliente no existe.' };
    await updateAccount(tenantId, acc.id, { clientId: String(clientId), linkedBy: 'manual', linkNote: null });
  } else {
    // Sin cliente: vuelve a mandar la ficha en la próxima vuelta de «descubrir».
    await updateAccount(tenantId, acc.id, { clientId: null, linkedBy: null, linkNote: null });
  }
  return { ok: true };
}

/**
 * Seguir o dejar de seguir una cuenta (no se borra nada: deja de descargarse). `schedule: false` deja para quien llama
 * el `syncSchedules` (el alta en bloque lo hace una vez al final).
 */
export async function setTracked(tenantId: string, accountId: string, tracked: boolean, opts: { schedule?: boolean } = {}): Promise<SetupResult> {
  const acc = await getAccount(tenantId, String(accountId ?? ''));
  if (!acc) return { ok: false, error: 'Esa cuenta no existe.' };
  if (tracked && acc.status !== 'ENABLED') return { ok: false, error: 'Esa cuenta no está activa en Google Ads (cancelada o suspendida): no se puede seguir.' };
  await updateAccount(tenantId, acc.id, { tracked: Boolean(tracked) });
  // Paso 2: lo vivo de una cuenta que se deja de seguir se cierra (nadie lo va a comprobar).
  if (!tracked) await closeAccountFindings(tenantId, acc.id, new Date());
  if (opts.schedule !== false) await syncSchedules(tenantId);
  return { ok: true };
}
