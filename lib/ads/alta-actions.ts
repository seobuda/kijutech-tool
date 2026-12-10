'use server';

// Google Ads · alta en bloque de las cuentas (11 dic 2026). Una sola acción, de administración (vincular y seguir ya lo
// son): aplica lo elegido en la pantalla «Cuentas: completar las fichas» con las mismas funciones que la edición de una
// en una. Nada escribe en Google Ads. Las funciones internas viven en lib/ads/alta.ts ('server-only').
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { applyBulk, cleanBulkInput, type BulkResult } from '@/lib/ads/alta';

export async function applyAdsBulkSetupAction(input: unknown): Promise<{ ok: true; results: BulkResult[] } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('admin');
    const clean = cleanBulkInput(input);
    if (!clean.rows.length && !clean.clients.length) return { ok: false, error: 'No hay nada que aplicar.' };
    const results = await applyBulk(user.tenantId, user, clean);
    for (const p of ['/dashboard/ads', '/dashboard/ads/cartera', '/dashboard/ads/ajustes', '/dashboard/ads/ajustes/cuentas', '/dashboard/ads/ajustes/dia-cero', '/dashboard/clientes']) revalidatePath(p);
    return { ok: true, results };
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo aplicar') };
  }
}
