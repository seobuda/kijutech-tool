// Borradores simulados de mutateOperations (Google Ads REST) para anuncios y recursos. Sin transporte ni credenciales.
export type AdInput = {
  customerId: string; campaignId?: string; adGroupId?: string; adId?: string; enabledAdIds?: string[];
  headlines?: string[]; descriptions?: string[]; currentHeadlines?: string[]; currentDescriptions?: string[];
  path1?: string; path2?: string; finalUrl?: string; currentUrl?: string; allowedHosts?: string[];
  linkText?: string; sitelinkLines?: [string, string]; calloutText?: string; existingTexts?: string[];
  assetId?: string; fieldType?: 'SITELINK' | 'CALLOUT' | 'PROMOTION'; assetEndDate?: string; today?: string;
  humanReviewed?: boolean;
};
type Op = Record<string, unknown>;

const SUPPORTED = new Set([46, 47, 48, 49, 50, 51, 52, 53, 57]);
const TEXT = /^[A-Za-z0-9ÁÉÍÓÚÜÑÇáéíóúüñçªº¿?¡.,:;%€+\-\/() ]+$/;
const URL_RE = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/[A-Za-z0-9\-._~\/]*)?(\?[A-Za-z0-9=&_\-]*)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isId = (s: unknown): s is string => typeof s === 'string' && /^[1-9]\d{0,18}$/.test(s);
const fail = (m: string): never => { throw new Error(`Bloqueado: ${m}`); };
const id = (v: unknown, n: string) => isId(v) ? v : fail(`${n} inválido`);
const key = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');

function text(v: unknown, max: number, label: string, headline = false): string {
  if (typeof v !== 'string') return fail(`${label}: no es texto`);
  const t = v.trim().replace(/\s+/g, ' ');
  if (!t || t.length > max) fail(`${label}: longitud fuera de 1-${max}`);
  if (!TEXT.test(t)) fail(`${label}: caracteres no permitidos`);
  if (/([?¡.,:;%€+\-\/])\1/.test(t)) fail(`${label}: puntuación repetida`);
  if (headline && /[¡!]/.test(t)) fail(`${label}: exclamación no permitida en titulares`);
  if (/\b[A-ZÁÉÍÓÚÑ]{5,}\b/.test(t)) fail(`${label}: mayúsculas excesivas`);
  return t;
}
function list(v: unknown, min: number, max: number, len: number, label: string, headline = false): string[] {
  if (!Array.isArray(v) || v.length < min || v.length > max) return fail(`${label}: se requieren ${min}-${max}`);
  const out = v.map((t, i) => text(t, len, `${label} ${i + 1}`, headline));
  if (new Set(out.map(key)).size !== out.length) fail(`${label}: duplicados`);
  return out;
}
function url(v: unknown, hosts: unknown): string {
  const m = typeof v === 'string' ? URL_RE.exec(v.trim()) : null;
  if (!m) return fail('URL no HTTPS o con formato no permitido');
  const allowed = Array.isArray(hosts) ? hosts.map(h => typeof h === 'string' ? key(h) : '') : [];
  if (!allowed.includes(m[1])) fail(`host no permitido: ${m[1]}`);
  return v as string;
}
const changed = (next: string[], cur: unknown) =>
  !Array.isArray(cur) || next.some(t => !cur.map(c => typeof c === 'string' ? key(c) : '').includes(key(t)));

export function adDraft(op: number, x: AdInput): Record<string, unknown>[] {
  if (!Number.isInteger(op) || !SUPPORTED.has(op)) fail(`operación ${op} no soportada`);
  if (!x || typeof x.customerId !== 'string' || !/^\d{10}$/.test(x.customerId)) fail('customerId inválido');
  if (x.humanReviewed !== true) fail('falta revisión humana');
  const c = `customers/${x.customerId}`;
  const existing = new Set((x.existingTexts ?? []).filter(t => typeof t === 'string').map(key));
  const linkAsset = (fieldType: string, asset: Op): Op[] => [
    { assetOperation: { create: { resourceName: `${c}/assets/-1`, ...asset } } },
    { campaignAssetOperation: { create: { campaign: `${c}/campaigns/${id(x.campaignId, 'campaignId')}`, asset: `${c}/assets/-1`, fieldType } } },
  ];
  switch (op) {
    case 46: case 48: case 49: case 53: case 57: {
      const adGroup = `${c}/adGroups/${id(x.adGroupId, 'adGroupId')}`;
      const headlines = list(x.headlines, 3, 15, 30, 'Titular', true);
      const descriptions = list(x.descriptions, 2, 4, 90, 'Descripción');
      const finalUrl = url(x.finalUrl, x.allowedHosts);
      const paths = [x.path1, x.path2].filter(p => p !== undefined).map((p, i) => text(p, 15, `Ruta ${i + 1}`));
      if (paths.some(p => /\s/.test(p))) fail('ruta con espacios');
      if (op === 48 && !changed(headlines, x.currentHeadlines)) fail('no hay titular nuevo');
      if (op === 49 && !changed(descriptions, x.currentDescriptions)) fail('no hay descripción nueva');
      if (op === 53 && !changed([...headlines, ...descriptions], [...(x.currentHeadlines ?? []), ...(x.currentDescriptions ?? [])])) fail('variante idéntica');
      if (op === 57 && (typeof x.currentUrl !== 'string' || key(x.currentUrl) === key(finalUrl))) fail('URL nueva igual o actual desconocida');
      const rsa: Op = { headlines: headlines.map(t => ({ text: t })), descriptions: descriptions.map(t => ({ text: t })) };
      if (paths[0]) rsa.path1 = paths[0];
      if (paths[1]) rsa.path2 = paths[1];
      return [{ adGroupAdOperation: { create: { adGroup, status: 'PAUSED', ad: { finalUrls: [finalUrl], responsiveSearchAd: rsa } } } }];
    }
    case 47: {
      const ag = id(x.adGroupId, 'adGroupId'), ad = id(x.adId, 'adId');
      const enabled = [...new Set((x.enabledAdIds ?? []).filter(isId))];
      if (!enabled.includes(ad)) fail('el anuncio no está activo');
      if (enabled.length - 1 < 2) fail('quedarían menos de dos anuncios activos');
      return [{ adGroupAdOperation: { update: { resourceName: `${c}/adGroupAds/${ag}~${ad}`, status: 'PAUSED' }, updateMask: 'status' } }];
    }
    case 50: {
      const linkText = text(x.linkText, 25, 'Texto de enlace');
      if (existing.has(key(linkText))) fail('enlace de sitio duplicado');
      const lines = x.sitelinkLines;
      const sitelinkAsset: Op = { linkText };
      if (lines !== undefined) {
        if (!Array.isArray(lines) || lines.length !== 2) fail('se requieren ambas líneas de descripción');
        sitelinkAsset.description1 = text(lines[0], 35, 'Línea 1');
        sitelinkAsset.description2 = text(lines[1], 35, 'Línea 2');
      }
      return linkAsset('SITELINK', { sitelinkAsset, finalUrls: [url(x.finalUrl, x.allowedHosts)] });
    }
    case 51: {
      const calloutText = text(x.calloutText, 25, 'Destacado');
      if (existing.has(key(calloutText))) fail('destacado duplicado');
      return linkAsset('CALLOUT', { calloutAsset: { calloutText } });
    }
    case 52: {
      const camp = id(x.campaignId, 'campaignId'), asset = id(x.assetId, 'assetId'), ft = x.fieldType;
      if (ft !== 'SITELINK' && ft !== 'CALLOUT' && ft !== 'PROMOTION') fail('tipo de recurso no permitido');
      if (!DATE.test(x.assetEndDate ?? '') || !DATE.test(x.today ?? '')) fail('fechas inválidas');
      if ((x.assetEndDate as string) >= (x.today as string)) fail('el recurso no ha caducado');
      return [{ campaignAssetOperation: { remove: `${c}/campaignAssets/${camp}~${asset}~${ft}` } }];
    }
  }
  return fail(`operación ${op} no soportada`);
}
