'use server';

// Google Ads v2 · Añadir una cuenta: decir si vende o busca contactos (R9). Solo administración. No escribe en Google Ads.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { setAccountType } from '@/lib/ads/account-setup';

export async function setAdsAccountTypeAction(accountId: string, tipo: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('admin');
    const r = await setAccountType(user.tenantId, String(accountId ?? ''), tipo);
    // También si queda algún aviso por cerrar: el tipo ya está guardado y las pantallas tienen que verlo.
    revalidatePath('/dashboard/ads', 'layout');
    return r;
  } catch (e) {
    return { ok: false, error: publicError(e, 'No se pudo guardar el tipo de cuenta') };
  }
}
