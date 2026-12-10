import { redirect } from 'next/navigation';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsNotifications } from '@/lib/db/schema';
import { getUser } from '@/lib/db/queries';
import { requirePagePermission } from '@/lib/auth/permissions';
import { maskSecret } from '@/lib/auth/mask';
import { decodeBotToken, ensureTelegramMembers, getOwnerMember, getTelegramConfig, linkUrl } from '@/lib/operaciones/telegram-config';
import { getOwnerTimezone, getScheduleMap, scheduleOrDefault } from '@/lib/operaciones/team-profiles';
import { getAuto } from '@/lib/operaciones/automations';
import { getWorkerState } from '@/lib/operaciones/telegram-worker';
import { TelegramAjustes, type TelegramView } from '../ajustes/telegram-ajustes';
import { canTouchOwner } from '@/lib/operaciones/owner-guard';

export const dynamic = 'force-dynamic';

export default async function TelegramPage() {
  const user = await getUser();
  if (!user) redirect('/sign-in');
  await requirePagePermission('admin');

  const tgCfg = await getTelegramConfig(user.tenantId);

  // Una fila por miembro de ClickUp (se crean las que falten) y el registro de avisos.
  const tgMembers = tgCfg ? await ensureTelegramMembers(user.tenantId) : [];
  const owner = tgCfg ? await getOwnerMember(user.tenantId) : null;
  const notifications = tgCfg
    ? await db
        .select()
        .from(opsNotifications)
        .where(eq(opsNotifications.tenantId, user.tenantId))
        .orderBy(desc(opsNotifications.createdAt))
        .limit(15)
    : [];
  const worker = getWorkerState();
  const schedules = await getScheduleMap(user.tenantId);
  // A2 (auditoría 11 dic): el enlace de vinculación del dueño solo lo ve el propio dueño o un super_admin.
  const seesOwnerLink = await canTouchOwner(user);

  const telegram: TelegramView = {
    hasBot: Boolean(tgCfg),
    maskedToken: tgCfg ? maskSecret(decodeBotToken(tgCfg)) : null,
    botName: tgCfg?.botName ?? null,
    botUsername: tgCfg?.botUsername ?? null,
    testMode: tgCfg?.testMode ?? true,
    receiveMode: tgCfg?.receiveMode ?? 'polling',
    webhookUrl: tgCfg?.webhookUrl ?? null,
    pollAgeSeconds: tgCfg?.lastPollAt ? Math.round((Date.now() - tgCfg.lastPollAt.getTime()) / 1000) : null,
    lastError: tgCfg?.lastError ?? null,
    digestTimes: String((await getAuto(user.tenantId, 'digest')).cfg.times),
    digestTimezone: await getOwnerTimezone(user.tenantId),
    workerRole: worker?.role ?? 'unknown',
    members: tgMembers.map((m) => ({
      clickupUserId: m.clickupUserId,
      username: m.username,
      isOwner: owner?.id === m.id,
      linked: m.telegramChatId !== null,
      telegramUsername: m.telegramUsername,
      linkUrl: owner?.id === m.id && !seesOwnerLink ? null : linkUrl(tgCfg?.botUsername ?? null, m.linkCode),
      timezone: scheduleOrDefault(schedules, m.clickupUserId).timezone,
      workStart: scheduleOrDefault(schedules, m.clickupUserId).workStart,
      dailyEnabled: m.dailyEnabled
    })),
    notifications: notifications.map((n) => ({
      id: n.id,
      createdAt: n.createdAt.toISOString(),
      kind: n.kind,
      forName: n.forName,
      status: n.status,
      attempts: n.attempts,
      lastError: n.lastError,
      skipped: (n.payload as { skipped?: string } | null)?.skipped ?? null
    }))
  };

  return (
    <div className="max-w-3xl">
      <TelegramAjustes view={telegram} />
    </div>
  );
}
