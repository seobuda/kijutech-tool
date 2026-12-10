import 'server-only';

// ¿Es el dueño (quien lleva las operaciones)? Lo responde Operaciones por el núcleo (isInboxOwner); si no hay nadie
// registrado (p. ej. en una prueba sin wireApp), lo prudente: solo un super_admin.
import { isOwnerUser } from '@/lib/core/capabilities';
import { getTenantRoleNames } from '@/lib/auth/permissions';

export const OWNER_ONLY_MESSAGE = 'Esto es solo de quien lleva las operaciones.';

export async function userIsOwner(user: { id: number; tenantId: string }): Promise<boolean> {
  const r = await isOwnerUser(user);
  if (r !== null) return r;
  return (await getTenantRoleNames(user.id)).includes('super_admin');
}
