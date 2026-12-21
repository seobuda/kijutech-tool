import 'server-only';

// Módulo Google Ads · vincular una cuenta con su cliente y seguirla o no (funciones internas; quien llama ya comprobó el
// permiso «admin»). Las usan las acciones de siempre de Ajustes (`linkAdsAccountAction`, `setAdsAccountTrackedAction`) y
// el alta en bloque (11 dic 2026), así que hacerlo a mano o en bloque da el mismo resultado. Nada escribe en Google Ads.
import { closeAccountFindings, resolveNotApplicableFormFindings } from '@/lib/ads/findings-store';
import { clientBelongs, getAccount, updateAccount } from '@/lib/ads/store';
import { syncSchedules } from '@/lib/ads/sync';

export type SetupResult = { ok: true } | { ok: false; error: string };

/** Tipo de cuenta (R9): «Que le contacten» = contactos; «Vender en su tienda online» = tienda. null = sin elegir. */
export type AccountType = 'contactos' | 'tienda';
const ACCOUNT_TYPES: readonly AccountType[] = ['contactos', 'tienda'];

export function isAccountType(v: unknown): v is AccountType {
  return typeof v === 'string' && (ACCOUNT_TYPES as readonly string[]).includes(v);
}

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

/**
 * Fijar el tipo de cuenta (o dejarlo sin elegir con null). Interna: quien llama ya comprobó el permiso. Acepta `unknown`
 * porque el valor llegará de un formulario; cualquier cosa distinta de 'contactos', 'tienda' o null se rechaza (también
 * undefined). Nunca se deduce: solo se guarda lo que una persona eligió.
 * D1 · R9: al pasar a «tienda» se resuelven («no_aplica_por_tipo») los hallazgos vivos que tratan SOLO del formulario.
 * Sin reevaluar, sin Google y sin avisos. Si alguno no se pudo resolver, no se devuelve ok (el tipo sí queda guardado).
 */
export async function setAccountType(tenantId: string, accountId: string, accountType: unknown): Promise<SetupResult> {
  if (accountType !== null && !isAccountType(accountType)) return { ok: false, error: 'Tipo de cuenta no válido: elige Contactos o Tienda online.' };
  const acc = await getAccount(tenantId, String(accountId ?? ''));
  if (!acc) return { ok: false, error: 'Esa cuenta no existe.' };
  await updateAccount(tenantId, acc.id, { accountType });
  if (accountType === 'tienda') {
    const partial = 'Tipo guardado, pero no se pudieron cerrar todos los avisos de formulario de esta cuenta: se cerrarán en la próxima evaluación.';
    try {
      const { pending } = await resolveNotApplicableFormFindings(tenantId, acc.id, new Date());
      if (pending > 0) return { ok: false, error: partial };
    } catch {
      return { ok: false, error: partial };
    }
  }
  return { ok: true };
}
