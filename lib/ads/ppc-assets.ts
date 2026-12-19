import { type PpcInventory, type PpcInput } from '@/lib/ads/ppc-types';
import { adDraft } from '@/lib/ads/execution/ad-draft';

type Asset = { id: string; type: string; text: string; url?: string; end?: string; phone?: string; country?: string; action?: string; reporting?: string };
type X = PpcInput & { target?: string; headline?: string; evidence?: string };
type V = PpcInventory & { assets?: Asset[]; today?: string };
const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/;
function fail(m:string):never { throw new Error(`Bloqueado: ${m}`); };
const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];

export function assetPlan(customerId: string, x: PpcInput, v: PpcInventory): { operations: Record<string, unknown>[]; description: string } {
  const i = x as X, inv = v as V;
  if (!CID.test(customerId ?? '') || !NID.test(i?.campaignId ?? '')) fail('ids inválidos');
  if (![4, 50, 51, 52].includes(i.op)) fail('operación no soportada');
  const ev = typeof i.evidence === 'string' ? i.evidence.trim() : '';
  if (i.reviewed !== true || ev.length < 12 || ev.length > 300) fail('falta revisión o evidencia documental');
  const assets = Array.isArray(inv.assets) ? inv.assets : [];
  const c = `customers/${customerId}`;
  if (i.op === 4) {
    const a = assets.find(s => s.id === i.target && s.type === 'CALL');
    if (!a || !NID.test(a.id)) return fail('recurso de llamada no encontrado');
    const { from, to } = i;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from! < 0 || to! > 24 || from! >= to!) fail('franja inválida');
    if (!/^[A-Z]{2}$/.test(a.country ?? '') || !/^\+?[0-9 ]{6,20}$/.test(a.phone ?? '')) fail('datos de llamada incompletos');
    if (a.action !== undefined && !new RegExp(`^${c}/conversionActions/[1-9]\\d{0,18}$`).test(a.action)) fail('acción de conversión ajena');
    if (a.reporting !== undefined && !/^[A-Z_]+$/.test(a.reporting)) fail('estado de informe inválido');
    const callAsset: Record<string, unknown> = {
      countryCode: a.country, phoneNumber: a.phone,
      adScheduleTargets: DAYS.map(dayOfWeek => ({ dayOfWeek, startHour: from, endHour: to, startMinute: 'ZERO', endMinute: 'ZERO' })),
      ...(a.action ? { callConversionAction: a.action } : {}), ...(a.reporting ? { callConversionReportingState: a.reporting } : {}),
    };
    return {
      operations: [
        { assetOperation: { create: { resourceName: `${c}/assets/-1`, callAsset } } },
        { campaignAssetOperation: { create: { campaign: `${c}/campaigns/${i.campaignId}`, asset: `${c}/assets/-1`, fieldType: 'CALL' } } },
        { campaignAssetOperation: { remove: `${c}/campaignAssets/${i.campaignId}~${a.id}~CALL` } },
      ],
      description: `Sustituir en la campaña ${i.campaignId} el recurso de llamada ${a.id} por una copia con horario de lunes a viernes de ${from} a ${to}. El recurso original no se borra.`,
    };
  }
  const hosts = [...new Set((inv.ads ?? []).flatMap(ad => { try { const u = new URL(ad.url); return u.protocol === 'https:' ? [u.hostname] : []; } catch { return []; } }))];
  const type = i.op === 50 ? 'SITELINK' : 'CALLOUT';
  const existingTexts = assets.filter(s => s.type === type).map(s => s.text);
  if (i.op === 52) {
    const a = assets.find(s => s.id === i.target && ['SITELINK', 'CALLOUT', 'PROMOTION'].includes(s.type));
    if (!a) return fail('recurso no encontrado');
    const operations = adDraft(52, { customerId, campaignId: i.campaignId, humanReviewed: true, assetId: a.id,
      fieldType: a.type as 'SITELINK' | 'CALLOUT' | 'PROMOTION', assetEndDate: a.end, today: inv.today });
    return { operations, description: `Desvincular de la campaña ${i.campaignId} el recurso caducado ${a.id} (${a.type}). No se borra de la cuenta.` };
  }
  if (!hosts.length && i.op === 50) fail('sin hosts HTTPS de anuncios');
  const operations = adDraft(i.op, { customerId, campaignId: i.campaignId, humanReviewed: true, linkText: i.headline, calloutText: i.headline,
    finalUrl: i.op === 50 ? i.url : undefined, allowedHosts: hosts, existingTexts });
  return { operations, description: `Añadir ${i.op === 50 ? 'enlace de sitio' : 'texto destacado'} «${i.headline}» ${i.op===50?i.url:""} a la campaña ${i.campaignId}.` };
}
