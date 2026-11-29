'use server';

// Google Ads · Ajustes → Calibración (tanda 3, lote 3C, mejora N1): «Repetir 90 días» y marcar cada ejemplo como «era
// real» o «falsa». De administración (comprobado en el servidor). Sin red: la repetición solo lee lo ya descargado.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { CalibrationError, enqueueCalibration, markCalibrationExample } from '@/lib/ads/replay';
import { getSettingsRow } from '@/lib/ads/store';

type Ok<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const PATH = '/dashboard/ads/ajustes';

/** Encola la repetición de los últimos 90 días de todas las cuentas seguidas (la hace la cola, no la pantalla). */
export async function runAdsCalibrationAction(): Promise<Ok<{ message: string }>> {
  try {
    const user = await requirePermission('admin');
    const settings = await getSettingsRow(user.tenantId);
    if (!settings || settings.authMode === 'none') return { ok: false, error: 'Primero conecta Google Ads (o el modo simulado) en esta misma página.' };
    const r = await enqueueCalibration(user.tenantId, (user.name || user.email).slice(0, 120));
    revalidatePath(PATH);
    return { ok: true, message: r.created ? 'Repetición en marcha: tarda un minuto o dos. Recarga la página para ver el resultado.' : 'Ya hay una repetición en marcha.' };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo poner en marcha la repetición') };
  }
}

/** Marca un ejemplo de la repetición como «era real» o «falsa» (null quita la marca). */
export async function markAdsCalibrationAction(id: string, mark: 'real' | 'falsa' | null): Promise<Ok> {
  try {
    const user = await requirePermission('admin');
    const key = String(id ?? '');
    if (!/^[A-Za-z0-9_-]{16}$/.test(key)) return { ok: false, error: 'Ejemplo no encontrado.' };
    if (mark !== null && mark !== 'real' && mark !== 'falsa') return { ok: false, error: 'Marca no válida.' };
    await markCalibrationExample(user.tenantId, key, mark, user.id);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof CalibrationError ? e.userMessage : publicError(e, 'No se pudo guardar la marca') };
  }
}
