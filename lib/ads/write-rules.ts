// Módulo Google Ads · escrituras del paquete C (decisiones 9 y 10a; diseño «Paso escritura» con la auditoría E.11).
// Reglas PURAS, con pruebas:
//  - La lista blanca de lo que la herramienta puede escribir (`checkMutateOperations`): el cliente la aplica antes de salir.
//  - Las barreras de las negativas con un clic (`negativeConflicts`, `checkApplyRequest`).
//  - Qué campañas pausar por página caída y cuándo reanudarlas (`pausePlan`, `resumeVerdict`, `firewallSuspect`).
// Nada de aquí habla con Google ni con la base de datos.
import { buildPpc } from '@/lib/ads/ppc-plan';
import type { PpcInventory } from '@/lib/ads/ppc-types';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { trialTemplate } from '@/lib/ads/execution/trial-plan';
import { exactTrialChecks,fixtureKind } from '@/lib/ads/trial-channel';
import { negativeBlocks, normTerm } from '@/lib/ads/term-rules';

// --- Lista blanca de escrituras ---------------------------------------------------------------------------------------

/** Prefijo del nombre de las listas de exclusión que crea la herramienta: es su «etiqueta» visible en Google Ads. */
export const TOOL_LIST_PREFIX = '[Kijutech] Negativas · ';
/** Tipos de operación admitidos dentro de `googleAds:mutate` (una sola petición, todo o nada). */
export const WRITE_OPERATION_TYPES = ['sharedSetOperation', 'campaignSharedSetOperation', 'sharedCriterionOperation', 'campaignOperation'] as const;
export type MutateOperation = Record<string, unknown>;
export const MAX_OPS_PER_REQUEST = 1000;
/** Caracteres que Google no admite en una palabra clave (y que no deben llegar nunca a una negativa nuestra). */
const BAD_KEYWORD_CHARS = /[!@%,*=<>^~`|\\{};"[\]\n\r\t]/;

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

/** ¿Es un texto válido para una negativa nuestra? (≤ 80 caracteres, ≤ 10 palabras, sin símbolos que Google rechaza). */
export function keywordTextOk(text: unknown): boolean {
  if (typeof text !== 'string') return false;
  const t = text.trim();
  return t.length > 0 && t.length <= 80 && t === text && t.split(/\s+/).length <= 10 && !BAD_KEYWORD_CHARS.test(t);
}

/**
 * Comprueba unas operaciones de `googleAds:mutate` para ESA cuenta. Devuelve el motivo del rechazo o null. Permitido:
 * crear una lista «[Kijutech] …» de negativas (con id temporal negativo), vincularla a una campaña, crear negativas
 * EXACT/PHRASE en una lista, quitar una negativa de una lista, y pausar o reanudar una campaña (solo el estado).
 * Nada más: ni pujas, ni presupuestos, ni anuncios, ni conversiones, ni accesos.
 */
export function checkMutateOperations(customerId: string, operations: unknown, fixture?:'crear_prueba'|'retirar_prueba', ppc?:{input:unknown;inventory:PpcInventory;resolved:string}): string | null {
  if (!/^\d{10}$/.test(customerId)) return 'cuenta no válida';
  if (!Array.isArray(operations) || !operations.length) return 'sin operaciones';
  if (operations.length > MAX_OPS_PER_REQUEST) return `demasiadas operaciones (${operations.length})`;
  if(ppc){
    try{
      const expected=buildPpc(customerId,ppc.input,ppc.inventory,ppc.resolved);
      return isDeepStrictEqual(operations,expected.operations)?null:'La operación no coincide con la propuesta verificada.';
    }catch{return 'Propuesta de optimización no válida.';}
  }
  // El cliente exige billete y cuenta local. El lote de criterios solo admite validación.
  if(fixture)return fixtureKind(customerId,operations)===fixture?null:'Ensayo no permitido';
  if(exactTrialChecks(customerId,operations))return null;
  if (operations[0]?.campaignBudgetOperation) {
    const name=operations[1]?.campaignOperation?.create?.name;
    return typeof name==='string' && /^Brain-LAB-[a-f0-9]{24}$/.test(name) &&
      isDeepStrictEqual(operations, trialTemplate(customerId,name).mutateOperations) ? null : 'alta de laboratorio no permitida';
  }
  const own = (re: string) => new RegExp(`^customers/${customerId}/${re}$`);
  const sharedSet = own('sharedSets/-?\\d+');
  const tempSet = own('sharedSets/-\\d+');
  const campaign = own('campaigns/\\d+');
  const criterion = own('sharedCriteria/\\d+~\\d+');
  let campaignOps = 0;
  const kinds = new Set<string>();
  for (const op of operations) {
    if (!isObj(op) || Object.keys(op).length !== 1) return 'operación no válida';
    const [type] = Object.keys(op);
    if (!(WRITE_OPERATION_TYPES as readonly string[]).includes(type)) return `operación no permitida: ${type}`;
    kinds.add(type);
    const body = op[type];
    if (!isObj(body)) return 'operación no válida';
    if (type === 'sharedSetOperation') {
      const c = body.create;
      if (!onlyKeys(body, ['create']) || !isObj(c) || !onlyKeys(c, ['resourceName', 'name', 'type'])) return 'en listas solo se pueden crear (nombre y tipo)';
      if (c.type !== 'NEGATIVE_KEYWORDS') return 'solo listas de palabras clave negativas';
      if (typeof c.name !== 'string' || !c.name.startsWith(TOOL_LIST_PREFIX) || c.name.length > 255) return 'la lista debe llevar el nombre de la herramienta';
      if (typeof c.resourceName !== 'string' || !tempSet.test(c.resourceName)) return 'la lista nueva lleva un id temporal de esta cuenta';
    } else if (type === 'campaignSharedSetOperation') {
      const c = body.create;
      if (!onlyKeys(body, ['create']) || !isObj(c) || !onlyKeys(c, ['campaign', 'sharedSet'])) return 'vínculo mal formado';
      if (typeof c.campaign !== 'string' || !campaign.test(c.campaign) || typeof c.sharedSet !== 'string' || !sharedSet.test(c.sharedSet)) return 'el vínculo debe ser de esta cuenta';
    } else if (type === 'sharedCriterionOperation') {
      if (onlyKeys(body, ['remove'])) {
        if (typeof body.remove !== 'string' || !criterion.test(body.remove)) return 'solo se quita una negativa de una lista de esta cuenta';
        continue;
      }
      const c = body.create;
      if (!onlyKeys(body, ['create']) || !isObj(c) || !onlyKeys(c, ['sharedSet', 'keyword'])) return 'negativa mal formada';
      if (typeof c.sharedSet !== 'string' || !sharedSet.test(c.sharedSet)) return 'la negativa debe ir a una lista de esta cuenta';
      const kw = c.keyword;
      if (!isObj(kw) || !onlyKeys(kw, ['text', 'matchType'])) return 'negativa mal formada';
      if (kw.matchType !== 'EXACT' && kw.matchType !== 'PHRASE') return 'solo negativas exactas o de frase';
      if (!keywordTextOk(kw.text)) return `texto de negativa no válido: ${String(kw.text).slice(0, 40)}`;
    } else if (type === 'campaignOperation') {
      const u = body.update;
      if (!onlyKeys(body, ['update', 'updateMask']) || body.updateMask !== 'status' || !isObj(u) || !onlyKeys(u, ['resourceName', 'status'])) return 'en campañas solo se cambia el estado';
      if (typeof u.resourceName !== 'string' || !campaign.test(u.resourceName)) return 'campaña de otra cuenta';
      if (u.status !== 'PAUSED' && u.status !== 'ENABLED') return 'solo pausar o reanudar';
      campaignOps++;
    }
  }
  // Nunca se mezclan pausas con negativas en una misma petición, y como mucho 10 campañas por petición.
  if (campaignOps && kinds.size > 1) return 'una pausa no va junto a otras escrituras';
  if (campaignOps > 10) return 'como mucho 10 campañas por petición';
  return null;
}

/** Nombre de la lista de la herramienta de una campaña (máx. 255; el id la hace única aunque se repita el nombre). */
export function toolListName(campaignName: string | null, campaignNativeId: string): string {
  const name = (campaignName ?? '').replace(/\s+/g, ' ').trim().slice(0, 150) || 'campaña';
  return `${TOOL_LIST_PREFIX}${name} (${campaignNativeId})`;
}

/** Límite de listas de exclusión por cuenta [20, sin verificar] menos 5 plazas que se dejan libres para las personas. */
export const MAX_TOOL_LISTS_ACCOUNT = 15;

// --- Negativas con un clic: barreras ------------------------------------------------------------------------------------

export type ProtectionCtx = {
  /** Fragmentos que protegen todo término que los contenga: lista «protegidos» actual y marcas de la ficha (normalizados). */
  fragments: { value: string; why: string }[];
  /** Términos completos intocables (cualquier conversión en su vida, protección dura o `protected`), normalizados. */
  terms: { value: string; why: string }[];
  /** Palabras clave activas por campaña leídas EN VIVO (texto normalizado). null = no se pudieron leer. */
  keywords: Map<string, string[]> | null;
};

const contains = (hay: string, needle: string) => Boolean(needle) && ` ${hay} `.includes(` ${needle} `);

/**
 * ¿Bloquearía esta negativa algo que no se puede tocar? (decisión 9: «nunca un término protegido»). Comprobación en el
 * servidor en el momento de aplicar. Devuelve el motivo o null.
 *  - Fragmento protegido (lista «protegidos», marca): una negativa exacta que lo contiene bloquea un término que lo
 *    contiene; una de frase choca si contiene el fragmento o está contenida en él.
 *  - Término intocable: `negativeBlocks` (la misma regla que usó el lote, TER-06).
 *  - Palabra clave activa de su campaña (leída en vivo): la negativa no puede bloquearla. Sin poder leerlas, no se aplica.
 */
export function negativeConflicts(neg: { text: string; matchType: string; campaignNativeId: string | null }, ctx: ProtectionCtx): string | null {
  const n = normTerm(neg.text);
  if (!n) return 'texto vacío';
  const match = neg.matchType === 'EXACT' ? 'EXACT' : neg.matchType === 'PHRASE' ? 'PHRASE' : null;
  if (!match) return 'concordancia no admitida';
  for (const f of ctx.fragments) {
    if (!f.value) continue;
    if (contains(n, f.value) || (match === 'PHRASE' && contains(f.value, n))) return `toca «${f.value}» (${f.why})`;
  }
  for (const t of ctx.terms) if (negativeBlocks(n, match, t.value)) return `bloquearía «${t.value}» (${t.why})`;
  if (ctx.keywords === null) return 'no se pudieron leer las palabras clave activas de la campaña';
  for (const k of ctx.keywords.get(neg.campaignNativeId ?? '') ?? []) if (negativeBlocks(n, match, k) || n === k) return `bloquearía la palabra clave activa «${k}»`;
  return null;
}

export type ApplyCandidate = {
  id: string;
  accountId: string;
  kind: string;
  decision: string;
  decidedBy: number | null;
  decidedAt: Date | null;
  appliedAt: Date | null;
  batchStatus: string;
  /** Riesgo de la propuesta: R2 (frases que a veces venden, cola larga del juez, n-gramas) nunca va con un clic (D7, D8). */
  risk?: string | null;
  text: string;
  matchType: string;
  campaignNativeId: string | null;
};

export const APPROVAL_MAX_DAYS = 14;

/** Barreras de forma de la petición «aplicar»: una sola cuenta, todo aprobado por una persona hace ≤ 14 días, sin aplicar, vigente y de riesgo bajo (R2 se pega a mano). */
export function checkApplyRequest(requested: string[], found: ApplyCandidate[], maxPerClick: number, now: Date): { ok: true; accountId: string } | { ok: false; error: string } {
  const ids = [...new Set(requested)];
  if (!ids.length) return { ok: false, error: 'No hay negativas elegidas.' };
  if (ids.length > maxPerClick) return { ok: false, error: `Como mucho ${maxPerClick} negativas por clic.` };
  if (found.length !== ids.length) return { ok: false, error: 'Alguna de esas propuestas ya no existe.' };
  const accounts = new Set(found.map((p) => p.accountId));
  if (accounts.size !== 1) return { ok: false, error: 'Las negativas son de más de una cuenta: se aplican cuenta a cuenta.' };
  for (const p of found) {
    if (p.kind !== 'negativa') return { ok: false, error: `«${p.text}» no es una negativa nueva (las revisiones se deciden a mano).` };
    if (p.risk && p.risk !== 'R0' && p.risk !== 'R1') return { ok: false, error: `«${p.text}» es de las que se revisan con calma: pégala a mano desde la lista de abajo.` };
    if (p.decision !== 'aprobada' || p.decidedBy === null || !p.decidedAt) return { ok: false, error: `«${p.text}» no está aprobada por una persona.` };
    if (now.getTime() - p.decidedAt.getTime() > APPROVAL_MAX_DAYS * 86_400_000) return { ok: false, error: `«${p.text}» se aprobó hace más de ${APPROVAL_MAX_DAYS} días: vuelve a aprobarla.` };
    if (p.appliedAt) return { ok: false, error: `«${p.text}» ya está aplicada.` };
    if (p.batchStatus !== 'abierto') return { ok: false, error: `«${p.text}» es de un lote que ya no está abierto: abre el lote vigente.` };
    if (!p.campaignNativeId) return { ok: false, error: `«${p.text}» no tiene campaña.` };
    if (p.matchType !== 'EXACT' && p.matchType !== 'PHRASE') return { ok: false, error: `«${p.text}»: concordancia no admitida.` };
    if (!keywordTextOk(p.text)) return { ok: false, error: `«${p.text}» tiene un texto que Google no admite: pégala a mano.` };
  }
  return { ok: true, accountId: [...accounts][0] };
}

// --- Pausa de emergencia (decisión 10a) ---------------------------------------------------------------------------------

export type LandingLite = {
  id: string;
  url: string;
  urlNormalized: string;
  campaignNativeIds: string[];
  cost7d: number;
  lastCheckAt: Date | null;
  lastCheckOk: boolean | null;
  lastCheckStatus: string | null;
  consecutiveFailures: number;
};
export type CampaignLite = { nativeId: string; name: string | null; status: string | null; channelType: string | null; spentRecently: boolean };

export const PAUSE_FRESH_MS = 90 * 60_000;

/** «Caída» confirmada en lo guardado: dos fallos seguidos recientes de los que cuentan (nunca 401/403/429). */
export function landingDownConfirmed(l: Pick<LandingLite, 'lastCheckOk' | 'consecutiveFailures' | 'lastCheckAt' | 'lastCheckStatus'>, now: Date): boolean {
  if (l.lastCheckOk !== false || l.consecutiveFailures < 2 || !l.lastCheckAt) return false;
  if (now.getTime() - l.lastCheckAt.getTime() > PAUSE_FRESH_MS) return false;
  return !/\b(401|403|429)\b|no comprobable/i.test(l.lastCheckStatus ?? '');
}

export type PausePick = { campaign: CampaignLite; urls: LandingLite[] };

/**
 * Candidatas a pausar en una cuenta (antes de las comprobaciones en vivo): activas, con gasto reciente, cuyas URL con gasto
 * están TODAS caídas y confirmadas (si una va bien, no se pausa: queda el aviso de la regla 3). No se repiten las ya
 * pausadas por la herramienta ni las que una persona reactivó tras una pausa nuestra (`blocked`, E.11 G1).
 */
export function pausePlan(landings: LandingLite[], campaigns: CampaignLite[], now: Date, blocked: Set<string>): PausePick[] {
  const spending = landings.filter((l) => l.cost7d > 0);
  const out: PausePick[] = [];
  for (const c of campaigns) {
    if (c.status !== 'ENABLED' || !c.spentRecently || blocked.has(c.nativeId)) continue;
    const mine = spending.filter((l) => l.campaignNativeIds.includes(c.nativeId));
    if (!mine.length) continue;
    if (!mine.every((l) => landingDownConfirmed(l, now))) continue;
    out.push({ campaign: c, urls: mine });
  }
  return out;
}

/**
 * ¿Están caídas TODAS las URL finales vigentes de la campaña? (E.11 G2: lo guardado puede ser una página vieja que ya no
 * usa ningún anuncio). Cada URL vigente debe estar en lo guardado con la caída confirmada; una sin comprobar cuenta como
 * «no caída».
 */
export function currentUrlsAllDown(currentNormalized: string[], stored: Map<string, Pick<LandingLite, 'lastCheckOk' | 'consecutiveFailures' | 'lastCheckAt' | 'lastCheckStatus'>>, now: Date): { ok: boolean; reason: string } {
  const list = [...new Set(currentNormalized.filter(Boolean))];
  if (!list.length) return { ok: false, reason: 'no se pudieron leer las URL finales vigentes de la campaña' };
  const notDown = list.filter((u) => {
    const s = stored.get(u);
    return !s || !landingDownConfirmed(s, now);
  });
  if (notDown.length) return { ok: false, reason: `${notDown.length} de ${list.length} URL vigentes no están caídas confirmadas (p. ej. ${notDown[0].slice(0, 80)})` };
  return { ok: true, reason: `las ${list.length} URL vigentes están caídas` };
}

/** ¿La respuesta huele a cortafuegos o a bloqueo de bots? (Wordfence, Cloudflare, captchas…): entonces no es «caída». */
export function firewallSuspect(r: { status: number; body: string | null; headers?: Record<string, string | null> }): boolean {
  if (r.status === 401 || r.status === 403 || r.status === 429) return true;
  const h = r.headers ?? {};
  if (h['cf-ray'] || h['cf-mitigated'] || /cloudflare|sucuri|imperva|akamai/i.test(String(h.server ?? ''))) return r.status >= 500 || r.status === 0 ? true : false;
  return /wordfence|attention required|captcha|access denied|cf-browser-verification|ddos protection|are you a robot|incapsula/i.test(r.body ?? '');
}

/** Veredicto de la sonda independiente (agente de navegador) para una URL. 404/410 son caída sin dudas; 5xx/red, solo si la sonda también falla sin cortafuegos. */
export function probeVerdict(stored: { lastCheckStatus: string | null }, probe: { status: number; body: string | null; headers?: Record<string, string | null>; error?: string | null }): 'caida' | 'bien' | 'dudosa' {
  if (probe.status >= 200 && probe.status < 400) return 'bien';
  if (firewallSuspect(probe)) return 'dudosa';
  if (probe.status === 404 || probe.status === 410) return 'caida';
  if (probe.status >= 500 || probe.status === 0) return /^(404|410)\b/.test(stored.lastCheckStatus ?? '') ? 'dudosa' : 'caida';
  return 'dudosa';
}

/** Salud de nuestro rastreador en la agencia: con ≥ 4 URL comprobadas en 2 h, que fallen menos de la mitad. */
export function trackerHealthy(recent: { ok: boolean | null }[]): { ok: boolean; reason: string } {
  const judged = recent.filter((r) => r.ok !== null);
  if (judged.length < 4) return { ok: true, reason: `pocas comprobaciones recientes (${judged.length}) para sospechar del rastreador` };
  const failing = judged.filter((r) => r.ok === false).length;
  if (failing * 2 >= judged.length) return { ok: false, reason: `fallan ${failing} de ${judged.length} páginas comprobadas en 2 h: lo más probable es que el problema sea nuestro` };
  return { ok: true, reason: `${failing} de ${judged.length} páginas fallan en 2 h` };
}

/** Cuenta las comprobaciones buenas seguidas de las URL de una pausa (cada comprobación nueva se cuenta una sola vez). */
export function nextOkChecks(prev: Record<string, { ok: number; seenAt: string | null }>, landings: Pick<LandingLite, 'id' | 'lastCheckAt' | 'lastCheckOk'>[]): Record<string, { ok: number; seenAt: string | null }> {
  const out: Record<string, { ok: number; seenAt: string | null }> = {};
  for (const l of landings) {
    const p = prev[l.id] ?? { ok: 0, seenAt: null };
    const at = l.lastCheckAt?.toISOString() ?? null;
    if (!at || at === p.seenAt) {
      out[l.id] = p;
      continue;
    }
    out[l.id] = { ok: l.lastCheckOk === true ? p.ok + 1 : 0, seenAt: at };
  }
  return out;
}

/**
 * ¿La tocó alguien más desde la pausa? Solo cuenta como nuestro un cambio hecho con el correo con el que escribe la
 * herramienta Y por la API (`client_type = GOOGLE_ADS_API`; I2 de la auditoría del 30 nov). Con la conexión OAuth ese
 * correo es el de una persona (Enric): lo que él cambie a mano desde la interfaz, desde Editor o con un script sale con
 * otro `client_type` y es «otro autor», igual que un script (también el del tope 10b), una regla automática u otra persona.
 */
export function otherAuthor(changes: { userEmail: string | null; clientType: string | null }[], ourEmail: string | null): string | null {
  const own = (ourEmail ?? '').toLowerCase();
  for (const c of changes) {
    const e = (c.userEmail ?? '').toLowerCase();
    if (own && e === own && String(c.clientType ?? '').toUpperCase() === 'GOOGLE_ADS_API') continue;
    if (own && e === own) return `${c.userEmail} (a mano, no la herramienta)`;
    return c.userEmail || c.clientType || 'alguien';
  }
  return null;
}

// --- Billete de confirmación (30 nov 2026, G2 de la auditoría) -------------------------------------------------------

/** JSON canónico (claves ordenadas): dos listas de operaciones iguales dan siempre el mismo texto. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** Huella (sha256) de las operaciones EXACTAS de un plan: el billete solo vale para esas. */
export function opsHash(operations: unknown): string {
  return createHash('sha256').update(canonicalJson(operations)).digest('hex');
}

/** Minutos que vale un plan guardado al «Aplicar» antes de tener que volver a prepararlo. */
export const PLAN_TTL_MINUTES = 10;

export type ResumeVerdict = { action: 'esperar' | 'reanudar' | 'no_reanudar' | 'anulada' | 'caducada'; reason: string };

/** ¿Se reanuda una campaña pausada por la herramienta? (todas sus URL con 2 comprobaciones buenas seguidas, nadie la tocó). */
export function resumeVerdict(x: { pausedAt: Date; now: Date; okChecks: Record<string, { ok: number }>; urlIds: string[]; liveStatus: string | null; touchedBy: string | null }): ResumeVerdict {
  if (x.liveStatus === 'ENABLED') return { action: 'anulada', reason: `${x.touchedBy ? `${x.touchedBy} la reactivó` : 'alguien la reactivó'}: no se vuelve a pausar por este incidente` };
  if (x.liveStatus === 'REMOVED') return { action: 'no_reanudar', reason: 'la campaña se eliminó' };
  if (x.touchedBy) return { action: 'no_reanudar', reason: `la tocó ${x.touchedBy} después de la pausa: queda como la dejó` };
  const ready = x.urlIds.length > 0 && x.urlIds.every((id) => (x.okChecks[id]?.ok ?? 0) >= 2);
  if (ready && x.liveStatus === 'PAUSED') return { action: 'reanudar', reason: 'la página responde bien en dos comprobaciones seguidas' };
  if (x.now.getTime() - x.pausedAt.getTime() > 7 * 86_400_000) return { action: 'caducada', reason: 'la página lleva 7 días sin volver: se deja de intentar' };
  return { action: 'esperar', reason: ready ? 'estado de la campaña desconocido' : 'la página aún no está confirmada' };
}
