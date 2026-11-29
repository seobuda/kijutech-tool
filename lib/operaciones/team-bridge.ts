import 'server-only';

// Operaciones pone al servicio de los demás módulos (Avisos y tareas de Google Ads, 29 nov 2026), por contratos del
// núcleo (lib/core/capabilities.ts) y sin que nadie lea sus tablas:
//   - el directorio del equipo (fichas, usuario, miembro de ClickUp, correo, Telegram vinculado, zona y horario);
//   - el aviso por Telegram a UNA persona (misma cola ops_notifications, clave única y reintentos) y cerrar un aviso con
//     botones ya decidido por otra vía;
//   - el correo interno a una persona del equipo (buzón del agente, sendInternalEmail, con clave de idempotencia). Solo a
//     direcciones del equipo (usuarios de la cuenta sin borrar o miembros de ClickUp), nunca a un cliente. En modo pruebas
//     va a la copia oculta del buzón (el dueño), como el correo de la jornada.
// ops_notifications y sendOne no cambian: el urgente usa el tipo urgente que ya existe (block_alert).
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsClickupMembers, opsTeamProfiles, opsTelegramMembers, users } from '@/lib/db/schema';
import type { OutboundButton, OutboundOptions, TeamDirectory, TeamMail, TeamOwner, TeamPerson } from '@/lib/core/capabilities';
import { isInboxOwner } from '@/lib/operaciones/inbox-owner';
import { closeDecidedNotice, enqueueNotification } from '@/lib/operaciones/notifications';
import { getClickUpConnection } from '@/lib/operaciones/queries';
import { getEmailConfig, sendInternalEmail } from '@/lib/operaciones/resend';
import { parseWorkDays } from '@/lib/operaciones/team-profiles';
import { getMemberByUser, getOwnerMember, getTelegramConfig } from '@/lib/operaciones/telegram-config';
import { clampMessage, htmlToPlain } from '@/lib/operaciones/telegram';

async function memberMaps(tenantId: string): Promise<{ emails: Map<string, string>; names: Map<string, string>; linked: Set<string> }> {
  const [members, tg] = await Promise.all([
    db.select({ id: opsClickupMembers.clickupUserId, email: opsClickupMembers.email, name: opsClickupMembers.username }).from(opsClickupMembers).where(eq(opsClickupMembers.tenantId, tenantId)),
    db.select({ id: opsTelegramMembers.clickupUserId, chat: opsTelegramMembers.telegramChatId }).from(opsTelegramMembers).where(eq(opsTelegramMembers.tenantId, tenantId))
  ]);
  return {
    emails: new Map(members.filter((m) => m.email).map((m) => [m.id, m.email as string])),
    names: new Map(members.map((m) => [m.id, m.name])),
    linked: new Set(tg.filter((t) => t.chat).map((t) => t.id))
  };
}

async function people(tenantId: string): Promise<TeamPerson[]> {
  const [rows, maps, conn] = await Promise.all([
    db
      .select({ p: opsTeamProfiles, userEmail: users.email, userDeleted: users.deletedAt })
      .from(opsTeamProfiles)
      .leftJoin(users, eq(users.id, opsTeamProfiles.userId))
      .where(and(eq(opsTeamProfiles.tenantId, tenantId), eq(opsTeamProfiles.active, true))),
    memberMaps(tenantId),
    getClickUpConnection(tenantId)
  ]);
  return rows
    .map(({ p, userEmail, userDeleted }) => ({
      profileId: p.id,
      name: p.name,
      userId: p.userId,
      userEmail: userEmail ?? null,
      userDeleted: Boolean(userDeleted),
      clickupUserId: p.clickupUserId,
      email: (p.clickupUserId ? maps.emails.get(p.clickupUserId) : null) ?? (userDeleted ? null : (userEmail ?? null)),
      telegramLinked: Boolean(p.clickupUserId && maps.linked.has(p.clickupUserId)),
      timezone: p.timezone,
      workStart: p.workStart,
      workDays: parseWorkDays(p.workDays),
      isOwner: Boolean(conn?.meClickupId && p.clickupUserId === conn.meClickupId)
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

async function owner(tenantId: string): Promise<TeamOwner | null> {
  const m = await getOwnerMember(tenantId);
  if (!m) return null;
  const maps = await memberMaps(tenantId);
  const [p] = await db
    .select({ userId: opsTeamProfiles.userId, name: opsTeamProfiles.name })
    .from(opsTeamProfiles)
    .where(and(eq(opsTeamProfiles.tenantId, tenantId), eq(opsTeamProfiles.clickupUserId, m.clickupUserId)))
    .limit(1);
  return { name: p?.name ?? m.username, clickupUserId: m.clickupUserId, email: maps.emails.get(m.clickupUserId) ?? null, telegramLinked: Boolean(m.telegramChatId), userId: p?.userId ?? null };
}

export const OPS_TEAM_DIRECTORY: TeamDirectory = {
  people,
  owner,
  isOwnerUser: (tenantId, userId) => isInboxOwner({ id: userId, tenantId })
};

/** Telegram a una persona por la cola de avisos. false = no se puede entregar (quien llama se lo da a otro). */
export async function notifyMember(tenantId: string, clickupUserId: string, key: string, html: string, buttons?: OutboundButton[][], opts?: OutboundOptions & { urgent?: boolean }): Promise<boolean> {
  const cfg = await getTelegramConfig(tenantId);
  if (!cfg) return false;
  const own = await getOwnerMember(tenantId);
  const isOwner = own?.clickupUserId === clickupUserId;
  const m = isOwner ? own : await getMemberByUser(tenantId, clickupUserId);
  // En modo pruebas todo llega al dueño (con la cabecera «iba dirigido a»): basta con que el dueño esté vinculado.
  const deliverable = cfg.testMode ? Boolean(own?.telegramChatId) : Boolean(m?.telegramChatId);
  if (!deliverable) return false;
  await enqueueNotification({
    tenantId,
    // El tipo urgente que ya existe en la cola (no espera a «Empiezo» ni a la comida); el resto, como un resumen.
    kind: opts?.urgent ? 'block_alert' : 'digest',
    dedupeKey: key.slice(0, 200),
    forClickupUserId: clickupUserId,
    forName: m?.username ?? null,
    payload: { text: clampMessage(html), buttons: buttons?.length ? buttons : undefined, ...(isOwner ? { toOwner: true } : {}), ...(isOwner && opts?.bot ? { bot: opts.bot } : {}), ...(opts?.silent ? { silent: true } : {}) }
  });
  // Si la clave ya existía, el aviso ya está en la cola: también cuenta como entregado.
  return true;
}

export const closeNotice = (tenantId: string, key: string, line: string) => closeDecidedNotice(tenantId, key.slice(0, 200), line);

/**
 * Direcciones a las que se puede escribir: usuarios de la cuenta sin borrar y miembros de ClickUp CON ficha de equipo
 * activa (un invitado de ClickUp, p. ej. un cliente, no tiene ficha: nunca recibe un correo interno).
 */
async function teamEmails(tenantId: string): Promise<Set<string>> {
  const [u, m] = await Promise.all([
    db.select({ email: users.email }).from(users).where(and(eq(users.tenantId, tenantId), isNull(users.deletedAt))),
    db
      .select({ email: opsClickupMembers.email })
      .from(opsClickupMembers)
      .innerJoin(opsTeamProfiles, and(eq(opsTeamProfiles.tenantId, opsClickupMembers.tenantId), eq(opsTeamProfiles.clickupUserId, opsClickupMembers.clickupUserId), eq(opsTeamProfiles.active, true)))
      .where(eq(opsClickupMembers.tenantId, tenantId))
  ]);
  return new Set([...u, ...m].map((r) => (r.email ?? '').trim().toLowerCase()).filter(Boolean));
}

export const OPS_TEAM_MAIL: TeamMail = {
  async send(tenantId, input) {
    try {
      const email = String(input.email ?? '').trim().toLowerCase();
      if (!email || !(await teamEmails(tenantId)).has(email)) return { ok: false, error: 'Esa dirección no es de nadie del equipo.' };
      const cfg = await getEmailConfig(tenantId);
      if (!cfg.apiKey) return { ok: false, error: 'El buzón del agente no está conectado.' };
      const testMode = Boolean((await getTelegramConfig(tenantId))?.testMode);
      const to = testMode ? cfg.bcc : email;
      if (!to) return { ok: false, error: 'Modo pruebas sin copia oculta configurada.' };
      await sendInternalEmail(cfg, {
        to,
        subject: `${testMode ? `[Modo pruebas · iba para ${email}] ` : ''}${input.subject}`.slice(0, 250),
        text: htmlToPlain(input.html),
        idempotencyKey: input.key
      });
      return { ok: true };
    } catch (e) {
      console.error('[operaciones] correo interno:', e instanceof Error ? e.message : e);
      return { ok: false, error: 'No se pudo enviar el correo.' };
    }
  }
};
