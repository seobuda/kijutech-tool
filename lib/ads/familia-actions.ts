'use server';
// Google Ads v2 · decidir una familia de búsquedas (Búsquedas de la cuenta y de todas). SOLO ANOTA en el lote: nada escribe en
// Google Ads. Anotar una exclusión es de administración y el servidor vuelve a mirar las pruebas: una familia que da
// resultados no se excluye desde aquí, aunque la petición llegue sin pasar por el botón.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { num } from '@/lib/ads/format';
import { daResultados } from '@/lib/ads/familias';
import { familiasDePropuestas } from '@/lib/ads/familias-datos';
import { maturePeriod } from '@/lib/ads/periodo';
import { zonedParts } from '@/lib/ads/rules';
import { getAccount } from '@/lib/ads/store';
import { AdsTermError, decideProposals, undoDecision } from '@/lib/ads/terms';

type Res = { ok: true } | { ok: false; error: string };
const ID = /^[0-9a-f-]{36}$/i;
const limpios = (ids: unknown) => (Array.isArray(ids) ? ids : []).map(String).filter((x) => ID.test(x));
const fallo = (e: unknown, que: string): Res => ({ ok: false, error: e instanceof AdsTermError ? e.userMessage : publicError(e, que) });
const refresca = (accountId: string) => {
  for (const ruta of ['busquedas', 'terminos']) revalidatePath(`/dashboard/ads/cuentas/${accountId}/${ruta}`);
  for (const ruta of ['/dashboard/ads', '/dashboard/ads/busquedas', '/dashboard/ads/cartera', `/dashboard/ads/cuentas/${accountId}`]) revalidatePath(ruta);
};

export async function decidirFamiliaAction(accountId: string, ids: string[], decision: 'excluir' | 'dejar'): Promise<Res> {
  try {
    const user = await requirePermission(decision === 'dejar' ? 'edit' : 'admin');
    const lista = limpios(ids);
    const acc = ID.test(String(accountId)) ? await getAccount(user.tenantId, String(accountId)) : null;
    if (!acc || !lista.length || (decision !== 'dejar' && decision !== 'excluir')) return { ok: false, error: 'Esa familia no existe.' };
    const r = maturePeriod({ p: '30' }, zonedParts(new Date(), acc.timeZone || 'Europe/Madrid').date).effective;
    const fs = r ? await familiasDePropuestas(user.tenantId, acc.id, lista, r) : [];
    if (!fs.length || fs.reduce((n, f) => n + f.ids.length, 0) !== new Set(lista).size) return { ok: false, error: 'Esa familia ha cambiado: recarga la página.' };
    const da = fs.find(daResultados);
    if (decision === 'excluir' && da) return { ok: false, error: `No se excluye: en los últimos 30 días dio ${num(da.resultados)} resultados.` };
    await decideProposals(user.tenantId, user, lista, decision === 'excluir' ? 'aprobada' : 'excluida', decision === 'dejar' ? 'Familia revisada: se deja como está' : null);
    refresca(acc.id);
    return { ok: true };
  } catch (e) {
    return fallo(e, 'No se pudo guardar la decisión');
  }
}

/** Vuelve a pendiente y, si el lote se cerró al decidir, lo reabre. */
export async function deshacerFamiliaAction(ids: string[]): Promise<Res> {
  try {
    const user = await requirePermission('edit');
    const lista = limpios(ids);
    if (!lista.length) return { ok: false, error: 'No hay nada que deshacer.' };
    refresca((await undoDecision(user.tenantId, lista)).accountId);
    return { ok: true };
  } catch (e) {
    return fallo(e, 'No se pudo deshacer');
  }
}
