import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import {
  opsClickupConnections,
  opsTelegramConfig,
  opsTelegramMembers,
  type OpsTelegramConfig,
  type OpsTelegramMember
} from '@/lib/db/schema';
import { decrypt } from '@/lib/ai/encryption';
import { getStructure } from '@/lib/operaciones/structure';

// La zona horaria y el horario viven en la ficha del Equipo (team-profiles.ts), no aquí.
export { DEFAULT_TEAM_TIMEZONE, OWNER_TIMEZONE } from '@/lib/operaciones/team-profiles';

export async function getTelegramConfig(tenantId: string): Promise<OpsTelegramConfig | null> {
  const [row] = await db
    .select()
    .from(opsTelegramConfig)
    .where(eq(opsTelegramConfig.tenantId, tenantId))
    .limit(1);
  return row ?? null;
}

// Token descifrado: solo para uso en servidor.
export function decodeBotToken(cfg: OpsTelegramConfig): string {
  return decrypt(cfg.botTokenEncrypted, cfg.botTokenIv);
}

// Código de vinculación: aleatorio, no adivinable (22 caracteres url-safe).
export function newLinkCode(): string {
  return randomBytes(16).toString('base64url');
}

export function linkUrl(botUsername: string | null, code: string | null): string | null {
  return botUsername && code ? `https://t.me/${botUsername}?start=${code}` : null;
}

// Garantiza una fila por miembro de ClickUp (de la caché de estructura) y devuelve todas.
export async function ensureTelegramMembers(tenantId: string): Promise<OpsTelegramMember[]> {
  const structure = await getStructure(tenantId);
  const existing = await db
    .select()
    .from(opsTelegramMembers)
    .where(eq(opsTelegramMembers.tenantId, tenantId));
  const byUser = new Map(existing.map((m) => [m.clickupUserId, m]));

  const missing = structure.members.filter((m) => !byUser.has(m.id));
  if (missing.length > 0) {
    await db
      .insert(opsTelegramMembers)
      .values(
        missing.map((m) => ({
          tenantId,
          clickupUserId: m.id,
          username: m.username,
          linkCode: newLinkCode()
        }))
      )
      .onConflictDoNothing();
  }
  for (const m of structure.members) {
    const cur = byUser.get(m.id);
    if (cur && cur.username !== m.username) {
      await db
        .update(opsTelegramMembers)
        .set({ username: m.username })
        .where(and(eq(opsTelegramMembers.tenantId, tenantId), eq(opsTelegramMembers.clickupUserId, m.id)));
    }
  }

  const rows = await db
    .select()
    .from(opsTelegramMembers)
    .where(eq(opsTelegramMembers.tenantId, tenantId));
  return rows.sort((a, b) => a.username.localeCompare(b.username, 'es'));
}

// El miembro "dueño": el del token de ClickUp (el que recibe todo en modo pruebas).
export async function getOwnerMember(tenantId: string): Promise<OpsTelegramMember | null> {
  const [conn] = await db
    .select({ me: opsClickupConnections.meClickupId })
    .from(opsClickupConnections)
    .where(eq(opsClickupConnections.tenantId, tenantId))
    .limit(1);
  if (!conn?.me) return null;
  const [m] = await db
    .select()
    .from(opsTelegramMembers)
    .where(and(eq(opsTelegramMembers.tenantId, tenantId), eq(opsTelegramMembers.clickupUserId, conn.me)))
    .limit(1);
  return m ?? null;
}

export async function getMemberByUser(
  tenantId: string,
  clickupUserId: string
): Promise<OpsTelegramMember | null> {
  const [m] = await db
    .select()
    .from(opsTelegramMembers)
    .where(and(eq(opsTelegramMembers.tenantId, tenantId), eq(opsTelegramMembers.clickupUserId, clickupUserId)))
    .limit(1);
  return m ?? null;
}

export async function getMemberByChat(
  tenantId: string,
  chatId: number
): Promise<OpsTelegramMember | null> {
  const [m] = await db
    .select()
    .from(opsTelegramMembers)
    .where(and(eq(opsTelegramMembers.tenantId, tenantId), eq(opsTelegramMembers.telegramChatId, chatId)))
    .limit(1);
  return m ?? null;
}

// Secreto ANTIGUO del webhook: derivado de AUTH_SECRET y de la cuenta, fijo para siempre. Solo se acepta mientras el
// webhook no se haya reactivado tras el arreglo M1 (columna `webhook_secret_hash` nula).
export function webhookSecret(tenantId: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('Falta AUTH_SECRET');
  return createHmac('sha256', secret)
    .update(`telegram-webhook:${tenantId}`)
    .digest('hex')
    .slice(0, 48);
}

/**
 * M1 (auditoría 11 dic): la dirección del webhook sale SIEMPRE de BASE_URL (la del servidor), nunca de lo que escriba
 * alguien en el panel: antes un admin podía apuntar el bot a su servidor y quedarse con los mensajes y el secreto.
 */
export function webhookUrlFor(baseUrl: string | undefined, tenantId: string): string | null {
  const base = (baseUrl ?? '').trim().replace(/\/+$/, '');
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.hostname === 'localhost' || u.hostname === '127.0.0.1') return null;
  return `${u.origin}/api/telegram/webhook?t=${encodeURIComponent(tenantId)}`;
}

/** M1 (auditoría 11 dic): secreto aleatorio nuevo para cada activación del webhook (Telegram admite A-Z, a-z, 0-9, _ y -). */
export function newWebhookSecret(): { secret: string; hash: string } {
  const secret = randomBytes(32).toString('hex');
  return { secret, hash: webhookSecretHash(secret) };
}

export function webhookSecretHash(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** ¿Es este el secreto que espera el webhook del bot principal? Comparación en tiempo constante. */
export function webhookSecretMatches(cfg: Pick<OpsTelegramConfig, 'tenantId' | 'webhookSecretHash'>, given: string): boolean {
  const expected = cfg.webhookSecretHash ?? null;
  const a = Buffer.from(expected ? webhookSecretHash(given) : given);
  let b: Buffer;
  try {
    b = Buffer.from(expected ?? webhookSecret(cfg.tenantId));
  } catch {
    return false;
  }
  return a.length === b.length && timingSafeEqual(a, b);
}
