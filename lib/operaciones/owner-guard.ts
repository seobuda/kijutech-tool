import 'server-only';
// A2 (auditoría de seguridad del 11 dic 2026): las barreras «solo el dueño» (subir a autónomo, confianza, presupuesto,
// aprobar correos a clientes…) valían lo que el rol admin, porque un admin podía convertirse en «quien lleva las
// operaciones» por cuatro vías: enlazar su usuario a la ficha del dueño, mover el miembro de ClickUp del dueño a su
// ficha, cambiar el token de ClickUp (el dueño es el usuario del token) o regenerar el enlace de Telegram del dueño.
// Ahora esas operaciones, cuando tocan la ficha, el miembro o el token del dueño, exigen ser ya el dueño o super_admin,
// quedan registradas (logEvent) y, si se deniegan, avisan al dueño por la vía de avisos (ops_notifications).
import { getTenantRoleNames } from '@/lib/auth/permissions';
import type { User } from '@/lib/db/schema';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';
import { getClickUpConnection } from '@/lib/operaciones/queries';
import { logEvent } from '@/lib/operaciones/events';
import { enqueueNotification } from '@/lib/operaciones/notifications';
import { getOwnerMember } from '@/lib/operaciones/telegram-config';
import { escapeHtml } from '@/lib/operaciones/telegram';

export type OwnerOp = 'ficha_usuario_web' | 'ficha_miembro_clickup' | 'ficha_borrar' | 'token_clickup' | 'token_clickup_quitar' | 'telegram_enlace' | 'telegram_desvincular';

const OP_LABEL: Record<OwnerOp, string> = {
  ficha_usuario_web: 'enlazar un usuario de la web a tu ficha del equipo',
  ficha_miembro_clickup: 'cambiar tu miembro de ClickUp de ficha',
  ficha_borrar: 'borrar tu ficha del equipo',
  token_clickup: 'cambiar el token de ClickUp (su dueño es quien lleva las operaciones)',
  token_clickup_quitar: 'quitar el token de ClickUp',
  telegram_enlace: 'generar un enlace nuevo para vincular tu Telegram',
  telegram_desvincular: 'desvincular tu Telegram'
};

export const OWNER_GUARD_ERROR = 'Esto toca a quien lleva las operaciones: solo lo puede hacer esa persona o un super_admin.';

/** Id de ClickUp del dueño (el usuario del token), o null si aún no hay conexión. */
export async function ownerClickupId(tenantId: string): Promise<string | null> {
  return (await getClickUpConnection(tenantId))?.meClickupId ?? null;
}

/** ¿Puede este usuario tocar lo del dueño? Solo el propio dueño o un super_admin. */
export async function canTouchOwner(user: Pick<User, 'id' | 'tenantId'>): Promise<boolean> {
  if ((await getTenantRoleNames(user.id)).includes('super_admin')) return true;
  return isInboxOwner(user);
}

/**
 * Comprueba una operación sobre lo del dueño. Devuelve null si se permite o el mensaje de error si se deniega.
 * Siempre deja constancia en ops_request_events; si se deniega, avisa al dueño (nunca lanza por el aviso).
 */
export async function guardOwnerOp(user: Pick<User, 'id' | 'tenantId' | 'name' | 'email'>, op: OwnerOp, detail: Record<string, unknown> = {}): Promise<string | null> {
  const allowed = await canTouchOwner(user);
  const who = (user.name || user.email || `usuario ${user.id}`).slice(0, 120);
  await logEvent(user.tenantId, { type: 'seguridad', actor: { clickupUserId: null, name: who }, payload: { accion: op, permitido: allowed, userId: user.id, ...detail } });
  if (allowed) return null;
  try {
    const owner = await getOwnerMember(user.tenantId);
    await enqueueNotification({
      tenantId: user.tenantId,
      kind: 'health',
      dedupeKey: `seguridad:dueno:${op}:${user.id}:${Date.now()}`.slice(0, 200),
      forClickupUserId: owner?.clickupUserId ?? null,
      forName: owner?.username ?? null,
      payload: { text: `🔐 <b>Intento bloqueado</b>\n${escapeHtml(who)} ha intentado ${OP_LABEL[op]}. No se ha cambiado nada.\nSi no lo esperabas, revisa sus permisos en Usuarios.`, toOwner: true }
    });
  } catch (e) {
    console.error('[seguridad] no se pudo avisar al dueño:', e instanceof Error ? e.message : e);
  }
  return OWNER_GUARD_ERROR;
}
