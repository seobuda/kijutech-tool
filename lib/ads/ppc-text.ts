import type { PpcInventory, PpcInput } from '@/lib/ads/ppc-types';
import { adDraft } from '@/lib/ads/execution/ad-draft';

type Ad = { id: string; groupId: string; status: string; url: string; headlines: string[]; descriptions: string[]; rejected?: boolean };
type In = PpcInput & { index?: number; headline?: string; description?: string; evidence?: string };
function fail(m:string):never { throw new Error(`Bloqueado: ${m}`); };
const key = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');
const text = (v: unknown, n: string) => (typeof v === 'string' && v.trim() ? v.trim() : fail(`falta ${n}`));
const parse = (u: unknown) => { try { return typeof u === 'string' ? new URL(u) : null; } catch { return null; } };

export function textPlan(customerId: string, input: PpcInput, v: PpcInventory): { operations: Record<string, unknown>[]; description: string } {
  const x = input as In, op = x?.op;
  if (![46, 48, 49, 53, 58].includes(op)) fail('operación no soportada');
  if (x.reviewed !== true) fail('falta revisión humana');
  const ev = typeof x.evidence === 'string' ? x.evidence.trim() : '';
  if (ev.length < 12 || ev.length > 300) fail('falta evidencia de aprobación');
  if (!v?.campaigns?.some(c => c.id === x.campaignId)) fail('campaña fuera del inventario');
  if (!v.groups?.some(g => g.id === x.groupId)) fail('grupo fuera del inventario');
  const ad = (v.ads as Ad[] | undefined)?.find(a => a.id === x.adId && a.groupId === x.groupId);
  if (!ad || ad.status === 'REMOVED') fail('anuncio no encontrado en el grupo');
  const src = ad!;
  if (op === 46 && (src.rejected !== true || /url|destino|sector|dominio|web/i.test(ev))) fail('rechazo no corregible con texto');
  const cur = parse(src.url);
  if (!cur || cur.protocol !== 'https:') fail('URL actual no válida');
  const headlines = [...src.headlines], descriptions = [...src.descriptions], diffs: string[] = [];
  const i = x.index;
  const idx = (len: number) => (Number.isInteger(i) && (i as number) >= 0 && (i as number) < len ? (i as number) : fail('índice fuera de rango'));
  if (op === 48 || op === 53 || op === 46) {
    const k = idx(headlines.length), h = text(x.headline, 'titular');
    diffs.push(`Titular ${k + 1} «${headlines[k]}» pasa a «${h}»`);
    headlines[k] = h;
  }
  if (op === 49 || op === 53 || op === 46) {
    const k = idx(descriptions.length), d = text(x.description, 'descripción');
    diffs.push(`Descripción ${k + 1} «${descriptions[k]}» pasa a «${d}»`);
    descriptions[k] = d;
  }
  let finalUrl = src.url;
  if (op === 58) {
    const next = parse(x.url);
    if (!next || next.protocol !== 'https:' || next.origin !== cur!.origin || next.username || next.password) fail('URL nueva de otro origen o insegura');
    if (next!.href === cur!.href) fail('URL sin cambio');
    finalUrl = x.url as string;
    diffs.push(`URL «${src.url}» pasa a «${finalUrl}»`);
  }
  if (new Set(headlines.map(key)).size !== headlines.length || new Set(descriptions.map(key)).size !== descriptions.length) fail('textos duplicados');
  if (v.ads.some(a=>a.groupId===src.groupId&&a.url===finalUrl&&JSON.stringify(a.headlines)===JSON.stringify(headlines)&&JSON.stringify(a.descriptions)===JSON.stringify(descriptions))) fail('ya existe este anuncio');
  const operations = adDraft(op === 58 ? 57 : op, {
    customerId, campaignId: x.campaignId, adGroupId: x.groupId, adId: x.adId, humanReviewed: true,
    headlines, descriptions, currentHeadlines: src.headlines, currentDescriptions: src.descriptions,
    currentUrl: src.url, finalUrl, allowedHosts: [cur!.hostname],
  });
  if (JSON.stringify(operations).includes('"ENABLED"')) fail('el borrador intenta activar');
  return { operations, description: `Se creará un anuncio nuevo en pausa en el grupo ${x.groupId}, copia del anuncio ${src.id}. El original no cambia. ${diffs.join('. ')}. Confirma estas diferencias antes de continuar.` };
}
