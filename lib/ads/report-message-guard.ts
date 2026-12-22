import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsClientReports, clientMessages } from '@/lib/db/schema';
import { AdsRevisionError, assertReportMonthReady } from '@/lib/ads/revision';

// Guarda de los informes de Google Ads en la bandeja de mensajes al cliente. El núcleo la consulta antes de aprobar y antes
// de enviar o reintentar. Solo lee: no cambia el mensaje ni el informe.
// La cuenta y el mes salen siempre del informe vinculado en la base de datos, nunca de la clave del mensaje ni de la web.

const REPORT_KEY_PREFIX = 'ads-informe';

/**
 * Motivo por el que un mensaje no puede aprobarse o enviarse, o null si Ads no tiene nada que objetar.
 * Los errores inesperados se propagan: el núcleo los convierte en un bloqueo genérico.
 */
export async function adsReportMessageBlocker(
  tenantId: string,
  messageId: string,
  phase: 'approve' | 'send',
  now: Date = new Date(),
): Promise<string | null> {
  const [message] = await db
    .select({ clientId: clientMessages.clientId, kind: clientMessages.kind, key: clientMessages.dedupeKey })
    .from(clientMessages)
    .where(and(eq(clientMessages.tenantId, tenantId), eq(clientMessages.id, messageId)))
    .limit(1);
  // Que el mensaje exista lo comprueba el núcleo.
  if (!message) return null;

  // Sin límite a propósito: dos informes con el mismo mensaje son un vínculo roto y tienen que verse.
  const reports = await db
    .select({
      accountId: adsClientReports.accountId,
      clientId: adsClientReports.clientId,
      month: adsClientReports.month,
      status: adsClientReports.status,
    })
    .from(adsClientReports)
    .where(and(eq(adsClientReports.tenantId, tenantId), eq(adsClientReports.messageId, messageId)));

  const action = phase === 'approve' ? 'aprobar' : 'enviar';
  const brokenLink = `No se puede ${action}: el mensaje no coincide con su informe de Google Ads. Vuelve a prepararlo desde Informe al cliente.`;

  if (reports.length === 0) {
    // Un mensaje de otro módulo no es asunto de Ads; uno que dice ser de Ads y no tiene informe se bloquea.
    return message.key?.startsWith(REPORT_KEY_PREFIX) ? brokenLink : null;
  }
  if (reports.length > 1) return brokenLink;

  const report = reports[0];
  if (
    message.kind !== 'informes' ||
    !report.clientId ||
    message.clientId !== report.clientId ||
    !message.key?.startsWith(`${REPORT_KEY_PREFIX}:${report.accountId}:${report.month}:`)
  ) {
    return brokenLink;
  }

  // La vinculación de la cuenta puede haber cambiado desde que se preparó el informe.
  const [account] = await db
    .select({ clientId: adsAccounts.clientId, simulated: adsAccounts.simulated })
    .from(adsAccounts)
    .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.id, report.accountId)))
    .limit(1);
  if (!account || account.clientId !== report.clientId) {
    return `No se puede ${action}: la cuenta de Google Ads ya no está vinculada a este cliente.`;
  }
  if (account.simulated !== false) {
    return `No se puede ${action}: el informe es de una cuenta simulada.`;
  }
  if (report.status !== 'en_aprobacion') {
    return `No se puede ${action}: el informe de Google Ads no está pendiente de aprobación.`;
  }

  try {
    await assertReportMonthReady(tenantId, report.accountId, report.month, now);
  } catch (error) {
    if (error instanceof AdsRevisionError) return error.userMessage;
    throw error;
  }
  return null;
}
