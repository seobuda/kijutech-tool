'use server';

// Google Ads · bloque 3 (3 dic 2026): pedir los 90 días de grupos, palabras y anuncios de una cuenta (relleno hacia atrás,
// tarea de fondo con la clase de cupo «fondo»). Permiso «edit»: gasta cupo de la API. Solo lectura de Google Ads.
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { enqueueJob } from '@/lib/core/jobs';
import { getAccount } from '@/lib/ads/store';
import { ADS_JOB } from '@/lib/ads/sync';

const UUID = /^[0-9a-f-]{36}$/i;

export async function requestAdsDetailBackfillAction(accountId: string): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('edit');
    if (!UUID.test(String(accountId))) return { ok: false, error: 'Cuenta no válida.' };
    const acc = await getAccount(user.tenantId, accountId);
    if (!acc) return { ok: false, error: 'Esa cuenta no existe.' };
    const r = await enqueueJob({ tenantId: user.tenantId, kind: ADS_JOB.detalle90, payload: { accountId: acc.id }, scopeType: 'cuenta', scopeId: acc.id, priority: 8, dedupeKey: `${ADS_JOB.detalle90}:${acc.id}` });
    return { ok: true, message: r.created ? 'Pedido: se descarga en segundo plano (unos minutos). Recarga después.' : 'Ya estaba pedido: se está descargando.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo pedir la descarga') };
  }
}
