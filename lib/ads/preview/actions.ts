'use server';

// Módulo Google Ads · ensayo de cambios (ADS-17-EXECUI). Única acción: ensayar. Comprueba el permiso en el servidor,
// rehace la foto de la cuenta de la organización del usuario (nunca la que diga el navegador) y corre el motor de vista
// previa. No escribe en la base de datos, no habla con Google y no devuelve ids, operaciones ni huellas.
import { getUserIfAllowed } from '@/lib/auth/permissions';
import { loadRehearsal } from '@/lib/ads/preview/load';
import { simulateRehearsal } from '@/lib/ads/preview/simulate';
import type { RehearsalResult } from '@/lib/ads/preview/contract';

export async function simulateRehearsalAction(accountId: string, request: unknown): Promise<RehearsalResult> {
  const user = await getUserIfAllowed('edit');
  if (!user) return { ok: false, error: 'No tienes permiso para ensayar cambios.' };
  if (typeof accountId !== 'string' || !/^[0-9a-f-]{36}$/i.test(accountId)) return { ok: false, error: 'Cuenta no disponible.' };
  const source = request && typeof request === 'object' ? (request as { source?: unknown }).source : null;
  if (source !== 'real' && source !== 'ejemplo') return { ok: false, error: 'Petición no válida.' };
  try {
    // El ejemplo también exige una cuenta de la organización: el ensayo vive en su pantalla.
    const real = await loadRehearsal(user.tenantId, accountId, 'real');
    if (!real) return { ok: false, error: 'Cuenta no disponible.' };
    const ctx = source === 'real' ? real : await loadRehearsal(user.tenantId, accountId, 'ejemplo');
    if (!ctx) return { ok: false, error: 'Cuenta no disponible.' };
    return simulateRehearsal(ctx, request);
  } catch (e) {
    console.error('[ads/preview] ensayo', e instanceof Error ? e.message : 'error');
    return { ok: false, error: 'No se pudo preparar el ensayo.' };
  }
}
