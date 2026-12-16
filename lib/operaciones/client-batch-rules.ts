import 'server-only';

// «Completar fichas desde internet» en bloque (16 dic 2026, docs/DISENO-INVESTIGAR-FICHA.md §Lote): reglas puras.
// Lo que sale de internet solo se guarda SOLO (sin que una persona lo apruebe una a una) si:
//   1. la identidad es fiable: la investigación la confirma Y la comprueban dos fuentes que no son la IA (la web que ya
//      tiene la ficha, o una ficha de Google —anotada por el código— que enlaza a esa web y se llama como el cliente);
//      un homónimo con otra web, una web distinta de la de la ficha o una duda sobre la identidad → «revisar» a mano;
//   2. cada dato tiene procedencia: una página de la web oficial (o la ficha de Google comprobada, solo para los datos
//      que salen de ella); lo que no la tiene se omite;
//   3. solo rellena huecos (onlyEmpty estricto): nunca sobrescribe un campo, ni añade a las notas, ni alias.
// Los servicios que el cliente CONTRATA a la agencia son de Operaciones (ficha de Operaciones e historial de ClickUp):
// nunca se deducen de la web. Lo que el cliente VENDE (productos_servicios) sí sale de su web.
import { domainOf, normText, sameSite } from '@/lib/core/client-rules';
import type { ClientSheet } from '@/lib/core/clients';
import { isPublicUrl } from '@/lib/core/net';

/** Fichas por lote como mucho (cada una es una investigación de 1-3 min). */
export const BATCH_MAX_CLIENTS = 20;
/** Coste prudente de una investigación (IA con búsqueda y lectura web + hasta 6 consultas de ficha de Google). */
export const BATCH_EST_USD = 0.6;
/** Tope de gasto que puede poner un administrador a un lote. */
export const BATCH_MIN_USD = 1;
export const BATCH_MAX_USD = 15;
/** Una ficha investigada hace menos de esto no se propone por defecto (se puede marcar a mano). */
export const RECENT_RESEARCH_DAYS = 30;

export type GoogleEvidence = { busqueda?: string; titulo: string; dominio: string | null; cid: string | null };
export type ResearchResult = {
  input: Record<string, unknown>;
  identidad: { confirmada: boolean; web_oficial: string; motivo: string } | null;
  procedencia: Record<string, string>;
  google: GoogleEvidence[];
  dudas: string[];
};

/** Lee el resultado guardado de una investigación (jobs.result) sin fiarse de su forma. */
export function readResearchResult(r: Record<string, unknown> | null | undefined): ResearchResult | null {
  if (!r || typeof r !== 'object' || !r.input || typeof r.input !== 'object' || Array.isArray(r.input)) return null;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const id = r.identidad && typeof r.identidad === 'object' ? (r.identidad as Record<string, unknown>) : null;
  const pr = r.procedencia && typeof r.procedencia === 'object' && !Array.isArray(r.procedencia) ? (r.procedencia as Record<string, unknown>) : {};
  const google = (Array.isArray(r.google) ? r.google : []).flatMap((g) => {
    if (!g || typeof g !== 'object') return [];
    const x = g as Record<string, unknown>;
    return [{ titulo: typeof x.titulo === 'string' ? x.titulo : '', dominio: typeof x.dominio === 'string' ? x.dominio : null, cid: typeof x.cid === 'string' ? x.cid : null }];
  });
  return {
    input: r.input as Record<string, unknown>,
    identidad: id ? { confirmada: id.confirmada === true, web_oficial: typeof id.web_oficial === 'string' ? id.web_oficial : '', motivo: typeof id.motivo === 'string' ? id.motivo : '' } : null,
    procedencia: Object.fromEntries(Object.entries(pr).filter((e): e is [string, string] => typeof e[1] === 'string')),
    google,
    dudas: strs(r.dudas)
  };
}

const compact = (s: string) => normText(s).replace(/[^a-z0-9]/g, '');
const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'en', 'the', 'and', 'sl', 'slu', 'sa', 'sc', 'cb', 'com', 'es', 'www']);

/** Parte con nombre de un dominio («www.centrosdym.com» → «centrosdym»; «vilanova.centrosdym.com» → «centrosdym»). */
function domainLabel(s: string): string {
  const d = domainOf(s);
  if (!d) return s;
  const parts = d.split('.');
  return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
}

/**
 * ¿El texto (título de la ficha de Google o un dominio) se llama como el cliente? (pura). Sin tildes ni espacios: el
 * nombre entero dentro del texto o al revés (al menos 4 letras), o todas sus palabras con significado.
 */
export function nameMatches(names: string[], text: string): boolean {
  const t = compact(domainOf(text) ? domainLabel(text) : text);
  const tWords = normText(text).replace(/[^a-z0-9]+/g, ' ');
  if (t.length < 3) return false;
  for (const raw of names) {
    const n = compact(domainOf(raw) ? domainLabel(raw) : raw);
    if (n.length >= 4 && (t.includes(n) || (t.length >= 4 && n.includes(t)))) return true;
    const words = normText(domainOf(raw) ? domainLabel(raw) : raw)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !STOP.has(w));
    if (words.length >= 2 && words.every((w) => t.includes(w) || tWords.includes(w))) return true;
  }
  return false;
}

/** Dudas que hablan de la identidad (no de un dato suelto): con una así, nada se rellena solo. */
export function doubtsIdentity(dudas: string[]): boolean {
  return dudas.some((d) => /mismo negocio|misma empresa|hom[oó]nim|otro negocio|otra empresa|identidad|ambig|no (es|sea) (el|la) (mism|cliente)|varios negocios/i.test(d));
}

export type Identity = { ok: true; domain: string; cids: string[]; via: string } | { ok: false; motivo: string };

const OWN_SITE_KINDS = new Set(['web', 'tienda', 'dominio']);

/** ¿Es fiable que lo investigado sea ESTE cliente? (pura). Ver la cabecera del archivo. */
export function assessIdentity(sheet: Pick<ClientSheet, 'client' | 'assets'>, r: ResearchResult): Identity {
  const names = [sheet.client.name, ...(sheet.client.aliases ?? [])].filter(Boolean);
  if (!r.identidad?.confirmada) return { ok: false, motivo: 'La investigación no confirma que sea el mismo negocio.' };
  if (doubtsIdentity(r.dudas)) return { ok: false, motivo: 'La investigación tiene dudas sobre la identidad del negocio.' };
  const claimed = domainOf(r.identidad.web_oficial);
  if (!claimed || !isPublicUrl(`https://${claimed}/`)) return { ok: false, motivo: 'No se identificó una web oficial válida.' };
  const known = sheet.assets.filter((a) => OWN_SITE_KINDS.has(a.kind)).map((a) => domainOf(a.value)).filter((d): d is string => Boolean(d));
  if (known.length && !known.some((k) => sameSite(k, claimed))) return { ok: false, motivo: `La web encontrada (${claimed}) no es la de la ficha (${known[0]}).` };
  const google = r.google.filter((g) => g.dominio);
  const matched = google.filter((g) => sameSite(domainOf(g.dominio), claimed));
  // Otra ficha de Google que se llama como el cliente pero enlaza a OTRA web: homónimo → no se adivina.
  const other = google.find((g) => !sameSite(domainOf(g.dominio), claimed) && nameMatches(names, g.titulo));
  if (other) return { ok: false, motivo: `Hay otra ficha de Google con un nombre parecido y otra web (${other.dominio}).` };
  const cids = [...new Set(matched.map((g) => g.cid).filter((c): c is string => Boolean(c)))];
  if (known.length) return { ok: true, domain: claimed, cids, via: 'la web que ya tenía la ficha' };
  const named = matched.some((g) => nameMatches(names, g.titulo)) || (matched.length > 0 && nameMatches(names, claimed));
  if (named) return { ok: true, domain: claimed, cids, via: 'su ficha de Google, que enlaza a esa web' };
  return { ok: false, motivo: 'No hay dos fuentes que coincidan (ni web en la ficha ni una ficha de Google con su nombre que enlace a esa web).' };
}

/** Datos que pueden salir de la ficha de Google (lo demás, solo de la web oficial). */
const GOOGLE_KEYS = new Set(['sector', 'zona', 'tipo_negocio', 'locales']);

export type Source = { kind: 'web' | 'google'; url: string };

/** ¿De dónde sale este enlace de procedencia? Solo de la web oficial o de una ficha de Google comprobada. (pura) */
export function sourceOf(url: string, id: Extract<Identity, { ok: true }>): Source | null {
  if (!url || !isPublicUrl(url) || /^[a-z]+:\/\/[^/]*@/i.test(url)) return null;
  const d = domainOf(url);
  if (d && sameSite(d, id.domain)) return { kind: 'web', url };
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  // Solo enlaces de Google con el cid exacto de una ficha comprobada (un enlace corto no dice de qué ficha es).
  const isGoogle = /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(u.hostname);
  const cid = u.searchParams.get('cid');
  if (isGoogle && cid && id.cids.includes(cid)) return { kind: 'google', url };
  return null;
}

/** Nombre de cada dato para la pantalla. «Qué vende» deja claro que es SU oferta, no lo que contrata a la agencia. */
export const FIELD_LABEL: Record<string, string> = {
  sector: 'Sector',
  descripcion: 'Resumen',
  negocio: 'A qué se dedica',
  productos_servicios: 'Qué vende a sus clientes',
  publico: 'Público',
  zona: 'Zona',
  tipo_negocio: 'Tipo de negocio',
  propuesta_valor: 'Propuesta de valor',
  tono_marca: 'Tono y marca',
  objetivos: 'Objetivos',
  notas: 'Notas',
  razon_social: 'Razón social',
  cif: 'CIF',
  direccion_fiscal: 'Dirección fiscal',
  locales: 'Locales',
  activos: 'Webs y redes'
};

const TEXT_INPUT_KEYS = ['sector', 'descripcion', 'negocio', 'productos_servicios', 'publico', 'zona', 'tipo_negocio', 'propuesta_valor', 'tono_marca', 'objetivos', 'notas', 'razon_social', 'cif', 'direccion_fiscal'];

export type Provenance = { campo: string; fuente: Source };

/**
 * Se queda con los datos que tienen procedencia válida (pura). Las webs del propio dominio no necesitan más prueba; el
 * enlace de Maps solo si es de una ficha comprobada; las redes, si su procedencia es la web oficial.
 */
export function evidencedInput(r: ResearchResult, id: Extract<Identity, { ok: true }>): { input: Record<string, unknown>; procedencia: Provenance[]; omitted: string[] } {
  const input: Record<string, unknown> = {};
  const procedencia: Provenance[] = [];
  const omitted: string[] = [];
  const src = (k: string) => {
    const s = sourceOf(r.procedencia[k] ?? '', id);
    if (!s) return null;
    if (s.kind === 'google' && !GOOGLE_KEYS.has(k)) return null;
    return s;
  };
  for (const k of TEXT_INPUT_KEYS) {
    const v = r.input[k];
    if (typeof v !== 'string' || !v.trim()) continue;
    const s = src(k);
    if (!s) {
      omitted.push(k);
      continue;
    }
    input[k] = v;
    procedencia.push({ campo: k, fuente: s });
  }
  if (Array.isArray(r.input.locales) && r.input.locales.length) {
    const s = src('locales');
    if (s) {
      input.locales = r.input.locales;
      procedencia.push({ campo: 'locales', fuente: s });
    } else omitted.push('locales');
  }
  if (Array.isArray(r.input.activos)) {
    const social = src('activos');
    const kept: unknown[] = [];
    for (const a of r.input.activos) {
      if (!a || typeof a !== 'object') continue;
      const x = a as Record<string, unknown>;
      const url = typeof x.url === 'string' ? x.url : '';
      const tipo = typeof x.tipo === 'string' ? x.tipo : '';
      if (!url) continue;
      const own = (tipo === 'web' || tipo === 'tienda') && sameSite(domainOf(url), id.domain);
      const maps = tipo === 'business_profile' && sourceOf(url, id)?.kind === 'google';
      if (own || maps || (social && social.kind === 'web' && tipo !== 'web' && tipo !== 'tienda' && tipo !== 'business_profile')) kept.push(a);
    }
    if (kept.length) {
      input.activos = kept;
      procedencia.push({ campo: 'activos', fuente: social ?? { kind: 'web', url: `https://${id.domain}/` } });
    }
    if (kept.length < r.input.activos.length) omitted.push('activos');
  }
  return { input, procedencia, omitted };
}

// --- El lote: qué hacer en cada vuelta (pura) --------------------------------------------------------------------------

export type ChildState = 'pendiente' | 'en_curso' | 'hecho' | 'fallido' | 'cancelado';
export type BatchChild = { id: string; clientId: string; status: ChildState | string; settled: boolean; costUsd: number | null };
export type BatchPayload = {
  loteId: string;
  clientIds: string[];
  actor: string;
  userId: number | null;
  maxUsd: number;
  /** Fichas que no se lanzaron y por qué (otra investigación abierta o sin revisar, ficha que ya no existe…). */
  skipped: Record<string, string>;
  step: number;
  startedAt: string;
};

export type StepPlan = {
  /** Investigaciones terminadas que aún no se han pasado a la ficha. */
  settle: BatchChild[];
  /** Ficha que se lanza ahora (una a la vez: el trabajo de investigar ya va de uno en uno). */
  launch: string | null;
  finished: boolean;
  stopReason: string | null;
  spentUsd: number;
};

const OPEN = new Set(['pendiente', 'en_curso']);

/** Gasto del lote: lo anotado por cada investigación terminada + lo prudente de las que siguen abiertas. */
export function batchSpend(children: BatchChild[]): number {
  return children.reduce((n, c) => n + (OPEN.has(c.status) ? BATCH_EST_USD : (c.costUsd ?? (c.status === 'hecho' ? BATCH_EST_USD : 0))), 0);
}

/** Qué hacer en esta vuelta del lote (pura). Nunca lanza dos veces la misma ficha en un lote. */
export function planBatchStep(p: BatchPayload, children: BatchChild[], opts: { cancelled: boolean; budgetOk: boolean }): StepPlan {
  const settle = children.filter((c) => !OPEN.has(c.status) && !c.settled);
  const running = children.filter((c) => OPEN.has(c.status));
  const spentUsd = batchSpend(children);
  const base = { settle, spentUsd };
  if (opts.cancelled) return { ...base, launch: null, finished: running.length === 0, stopReason: 'Lo canceló un administrador.' };
  if (running.length) return { ...base, launch: null, finished: false, stopReason: null };
  const started = new Set(children.map((c) => c.clientId));
  const remaining = p.clientIds.filter((id) => !started.has(id) && !p.skipped[id]);
  if (!remaining.length) return { ...base, launch: null, finished: true, stopReason: null };
  if (spentUsd + BATCH_EST_USD > p.maxUsd + 1e-9) return { ...base, launch: null, finished: true, stopReason: `Se llegó al tope de gasto del lote (${p.maxUsd.toFixed(2)} $).` };
  if (!opts.budgetOk) return { ...base, launch: null, finished: true, stopReason: 'Se llegó al tope de gasto de IA de la cuenta.' };
  return { ...base, launch: remaining[0], finished: false, stopReason: null };
}

/** Fichas para reintentar de un lote: las que fallaron o no llegaron a lanzarse (nunca las aplicadas ni las de revisar). */
export function retryableClients(p: Pick<BatchPayload, 'clientIds' | 'skipped'>, outcomes: Map<string, string>): string[] {
  return p.clientIds.filter((id) => {
    const o = outcomes.get(id);
    if (o === 'aplicada' || o === 'revisar' || o === 'sin_cambios' || o === 'en_curso') return false;
    const why = p.skipped[id];
    // La ficha que ya no existe no se reintenta; la que tenía otra investigación abierta, sí.
    if (why && /ya no existe/.test(why)) return false;
    return true;
  });
}
