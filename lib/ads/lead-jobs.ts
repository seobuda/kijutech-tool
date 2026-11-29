import 'server-only';

// Módulo Google Ads · alta de lo de leads en el núcleo (paquete D; diseño «Paso leads»). Lo llama registerAdsCapabilities().
//  - Sumidero de leads del núcleo (registerLeadSink): recibe el identificador de clic de los leads nuevos; sin los dos
//    interruptores, lo descarta.
//  - Oyente de respuestas del cliente (registerClientReplyListener): une la respuesta a su lista semanal.
//  - Trabajo diario «ads.leads»: purga (caducados, autorizaciones retiradas, textos de respuesta), los lunes el borrador
//    de la lista semanal y la comprobación MED-15 de las landings, el plan de saneamiento, el estado real de los avisos, y
//    la subida a Google con su comprobación y conciliación (que solo actúa con todos los interruptores).
import { registerClientReplyListener, registerLeadSink } from '@/lib/core/capabilities';
import { registerJobKind, registerProcess } from '@/lib/core/jobs';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsLeadClients } from '@/lib/db/schema';
import { adsLeadSink, checkCaptureLandings, getLeadSettings, onClientReply, prepareWeeklyLists, purgeLeadData } from '@/lib/ads/lead-store';
import { refreshPlan, syncNoticeStatus } from '@/lib/ads/lead-measure';
import { checkUploads, reconcileUploads, runUploads } from '@/lib/ads/lead-upload';

export const LEADS_JOB = 'ads.leads';

export async function runLeadsDaily(tenantId: string, now = new Date()): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      out[name] = await fn();
    } catch (e) {
      out[name] = `error: ${e instanceof Error ? e.message.slice(0, 200) : 'error'}`;
    }
  };
  await step('purga', () => purgeLeadData(tenantId, now));
  // El plan de saneamiento no usa datos personales: corre aunque los leads estén apagados.
  await step('plan', () => refreshPlan(tenantId, now));
  await step('avisos', () => syncNoticeStatus(tenantId));
  const s = await getLeadSettings(tenantId);
  if (!s?.legalDone) return { ...out, leads: 'apagado (sin consulta legal)' };
  const monday = now.getUTCDay() === 1;
  if (monday) {
    await step('listas', () => prepareWeeklyLists(tenantId, now));
    await step('captura', async () => {
      const rows = await db.select({ clientId: adsLeadClients.clientId }).from(adsLeadClients).where(and(eq(adsLeadClients.tenantId, tenantId), eq(adsLeadClients.authorized, true)));
      let n = 0;
      for (const r of rows) n += (await checkCaptureLandings(tenantId, r.clientId)).checked;
      return n;
    });
  }
  await step('subida', () => runUploads(tenantId, now));
  await step('estado', () => checkUploads(tenantId));
  await step('conciliacion', () => reconcileUploads(tenantId, now));
  return out;
}

let done = false;
export function registerLeadCapabilities(): void {
  if (done) return;
  done = true;
  registerLeadSink('ads', adsLeadSink);
  registerClientReplyListener('ads-leads', (r) => onClientReply({ tenantId: r.tenantId, messageId: r.messageId, kind: r.kind, text: r.text }));
  // Un solo intento: la subida reserva cada fila antes de enviar y nunca reenvía lo dudoso.
  registerJobKind({ kind: LEADS_JOB, timeoutS: 600, maxConcurrent: 1, maxAttempts: 1, run: async (ctx) => runLeadsDaily(ctx.tenantId) });
  registerProcess({ key: LEADS_JOB, scopeType: 'cuenta', label: 'Google Ads: leads (purga, lista semanal, saneamiento y subida a Google)', defaultEveryMinutes: 1440, enqueue: () => ({ kind: LEADS_JOB, priority: 7 }) });
}
