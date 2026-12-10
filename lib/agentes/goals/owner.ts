import 'server-only';

// ¿Es el dueño (quien lleva las operaciones)? Lo responde Operaciones por el directorio del equipo del núcleo
// (TeamDirectory.isOwnerUser = isInboxOwner, el mismo que usan Mi bandeja y Google Ads); si no hay directorio
// registrado (p. ej. en una prueba sin wireApp), lo prudente: solo un super_admin.
import { teamDirectory } from '@/lib/core/capabilities';
import { getTenantRoleNames } from '@/lib/auth/permissions';

export const OWNER_ONLY_MESSAGE = 'Esto es solo de quien lleva las operaciones.';

export async function userIsOwner(user: { id: number; tenantId: string }): Promise<boolean> {
  const dir = teamDirectory();
  if (dir) return dir.isOwnerUser(user.tenantId, user.id);
  return (await getTenantRoleNames(user.id)).includes('super_admin');
}
