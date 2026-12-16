import 'server-only';

// «Completar fichas desde internet» en bloque (16 dic 2026, docs/DISENO-INVESTIGAR-FICHA.md §Lote): reglas puras.
// Lo que sale de internet solo se guarda SOLO (sin que una persona lo apruebe una a una) si:
//   1. la identidad es fiable: la investigación la confirma Y la comprueban dos fuentes que no son la IA (la web que ya
//      tiene la ficha, o una ficha de Google —anotada por el código— que enlaza a esa web y se llama como el cliente);
//      un homónimo con otra web, una web distinta de la de la ficha o una duda sobre la identidad → «revisar» a mano.
//      Sin web: vale la ficha de Google si casa con un dato que la ficha YA tenía (el mismo cid de Maps, o su teléfono y
//      su nombre); entonces solo entra lo que el código vio en esa ficha de Google (no lo que diga la IA);
//   2. cada dato tiene procedencia: una página de la web oficial QUE EL MOTOR LEYÓ (web_fetch con éxito, no la URL que
//      declara la IA) o un enlace oficial de Maps (https, host de la lista, un único cid comprobado); si no, se omite;
//   3. solo rellena huecos, y solo campos descriptivos y públicos (AUTO_KEYS): nunca notas, objetivos, datos fiscales,
//      tono, propuesta de valor ni alias; esos se quedan en la ficha para revisarlos a mano.
// Los servicios que el cliente CONTRATA a la agencia son de Operaciones (ficha de Operaciones e historial de ClickUp):
// nunca se deducen de la web. Lo que el cliente VENDE (productos_servicios) sí sale de su web.
import { domainOf, normText, sameSite } from '@/lib/core/client-rules';
import type { ClientSheet, GapAsset, GapLocation, GapProfileKey } from '@/lib/core/clients';
import { isBusinessType } from '@/lib/core/business-types';
import { isPublicUrl } from '@/lib/core/net';

/** Fichas por lote como mucho (cada una es una investigación de 1-3 min). */
export const BATCH_MAX_CLIENTS = 20;
/** Coste prudente de una investigación (IA con búsqueda y lectura web + hasta 6 consultas de ficha de Google). */
export const BATCH_EST_USD = 0.6;
/**
 * Presupuesto ESTIMADO que puede poner un administrador a un lote. No es un tope duro: no se lanza otra investigación si
 * su coste prudente no cabe, pero la última puede costar más de lo estimado (el tope duro es el de IA de la cuenta).
 */
export const BATCH_MIN_USD = 1;
export const BATCH_MAX_USD = 15;
/** Una ficha investigada hace menos de esto no se propone por defecto (se puede marcar a mano). */
export const RECENT_RESEARCH_DAYS = 30;

export type GoogleEvidence = { busqueda?: string; titulo: string; dominio: string | null; cid: string | null; direccion: string | null; telefono: string | null; categoria: string | null };
export type ResearchResult = {
  input: Record<string, unknown>;
  identidad: { confirmada: boolean; web_oficial: string; motivo: string } | null;
  procedencia: Record<string, string>;
  google: GoogleEvidence[];
  /** Páginas que el motor leyó CON ÉXITO (web_fetch, anotadas por el código). La procedencia web solo vale si está aquí. */
  leidas: string[];
  dudas: string[];
};

/** Lee el resultado guardado de una investigación (jobs.result) sin fiarse de su forma. */
export function readResearchResult(r: Record<string, unknown> | null | undefined): ResearchResult | null {
  if (!r || typeof r !== 'object' || !r.input || typeof r.input !== 'object' || Array.isArray(r.input)) return null;
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const id = r.identidad && typeof r.identidad === 'object' ? (r.identidad as Record<string, unknown>) : null;
  const pr = r.procedencia && typeof r.procedencia === 'object' && !Array.isArray(r.procedencia) ? (r.procedencia as Record<string, unknown>) : {};
  const google = (Array.isArray(r.google) ? r.google : []).flatMap((g) => {
    if (!g || typeof g !== 'object') return [];
    const x = g as Record<string, unknown>;
    const cid = str(x.cid);
    return [{ titulo: typeof x.titulo === 'string' ? x.titulo : '', dominio: str(x.dominio), cid: cid && /^\d{1,30}$/.test(cid) ? cid : null, direccion: str(x.direccion), telefono: str(x.telefono), categoria: str(x.categoria) }];
  });
  return {
    input: r.input as Record<string, unknown>,
    identidad: id ? { confirmada: id.confirmada === true, web_oficial: typeof id.web_oficial === 'string' ? id.web_oficial : '', motivo: typeof id.motivo === 'string' ? id.motivo : '' } : null,
    procedencia: Object.fromEntries(Object.entries(pr).filter((e): e is [string, string] => typeof e[1] === 'string')),
    google,
    leidas: strs(r.leidas).slice(0, 50),
    dudas: strs(r.dudas)
  };
}

const STOP = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'en', 'the', 'and', 'sl', 'slu', 'sa', 'sc', 'cb', 'com', 'es', 'www']);

/** Parte con nombre de un dominio («www.centrosdym.com» → «centrosdym»; «vilanova.centrosdym.com» → «centrosdym»). */
function domainLabel(s: string): string {
  const d = domainOf(s);
  if (!d) return s;
  const parts = d.split('.');
  return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
}

const words = (s: string) => normText(domainOf(s) ? domainLabel(s) : s).split(/[^a-z0-9]+/).filter(Boolean);

/**
 * ¿El texto (título de la ficha de Google o un dominio) se llama como el cliente? (pura). Siempre por PALABRAS ENTERAS,
 * nunca por un trozo («Solmar» no es «Solmarina»): el nombre entero (sin espacios, al menos 3 letras) es una palabra
 * del texto o varias seguidas juntas («gimnasioprueba» = «Gimnasio Prueba»), o todas sus palabras con significado (2 o
 * más) están en el texto como palabras.
 */
export function nameMatches(names: string[], text: string): boolean {
  const tw = words(text);
  if (!tw.length) return false;
  // Todas las uniones de palabras seguidas del texto (tope corto: títulos de fichas).
  const runs = new Set<string>();
  for (let i = 0; i < tw.length && i < 12; i++) {
    let acc = '';
    for (let j = i; j < tw.length && j < i + 6; j++) runs.add((acc += tw[j]));
  }
  const tSet = new Set(tw);
  for (const raw of names) {
    const nw = words(raw);
    const full = nw.join('');
    const meaningful = nw.filter((w) => w.length >= 2 && !STOP.has(w));
    const core = meaningful.join('');
    if ((full.length >= 3 && runs.has(full)) || (core.length >= 3 && runs.has(core))) return true;
    if (meaningful.length >= 2 && meaningful.every((w) => tSet.has(w))) return true;
  }
  return false;
}

/** Teléfono comparable (pura): solo dígitos, sin prefijo de España; null si no llega a 9 cifras. */
export function phoneKey(p: string | null | undefined): string | null {
  let d = String(p ?? '').replace(/\D/g, '');
  if (d.startsWith('0034')) d = d.slice(4);
  else if (d.startsWith('34') && d.length === 11) d = d.slice(2);
  return d.length >= 9 ? d.slice(-9) : null;
}

/** Hosts oficiales de Google Maps admitidos como procedencia (solo https; nada de dominios parecidos). */
export const MAPS_HOSTS = new Set(['www.google.com', 'google.com', 'maps.google.com', 'www.google.es', 'google.es', 'maps.google.es']);

/** cid de un enlace oficial de Maps (pura): https, host de la lista, ruta de Maps, sin usuario ni puerto, UN solo cid numérico. */
export function mapsCid(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !MAPS_HOSTS.has(u.hostname.toLowerCase())) return null;
  const maps = u.hostname.toLowerCase().startsWith('maps.');
  const okPath = u.pathname === '/maps' || u.pathname === '/maps/' || (maps && u.pathname === '/');
  if (!okPath) return null;
  const cids = u.searchParams.getAll('cid');
  if (cids.length !== 1 || !/^\d{1,30}$/.test(cids[0])) return null;
  return cids[0];
}

/** Misma página (pura): sin protocolo, www, ancla ni barra final. */
function pageKey(u: string): string {
  return u.trim().toLowerCase().replace(/#.*$/, '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
}

/** Dudas que hablan de la identidad (no de un dato suelto): con una así, nada se rellena solo. */
export function doubtsIdentity(dudas: string[]): boolean {
  return dudas.some((d) => /mismo negocio|misma empresa|hom[oó]nim|otro negocio|otra empresa|identidad|ambig|no (es|sea) (el|la) (mism|cliente)|varios negocios/i.test(d));
}

/**
 * Identidad fiable. `domain` = web oficial (null si se identificó solo por la ficha de Google). `google` = las fichas de
 * Google comprobadas (lo que vio el código), de las que pueden salir datos observados.
 */
export type OkIdentity = { ok: true; domain: string | null; cids: string[]; via: string; google: GoogleEvidence[] };
export type Identity = OkIdentity | { ok: false; motivo: string };

const OWN_SITE_KINDS = new Set(['web', 'tienda', 'dominio']);
type IdentitySheet = Pick<ClientSheet, 'client' | 'assets'> & Partial<Pick<ClientSheet, 'locations' | 'contacts'>>;

/** ¿Es fiable que lo investigado sea ESTE cliente? (pura). Ver la cabecera del archivo. */
export function assessIdentity(sheet: IdentitySheet, r: ResearchResult): Identity {
  const names = [sheet.client.name, ...(sheet.client.aliases ?? [])].filter(Boolean);
  if (doubtsIdentity(r.dudas)) return { ok: false, motivo: 'La investigación tiene dudas sobre la identidad del negocio.' };
  const known = sheet.assets.filter((a) => OWN_SITE_KINDS.has(a.kind)).map((a) => domainOf(a.value)).filter((d): d is string => Boolean(d));

  // 1) Por la web oficial (la IA la confirma y la comprueba otra fuente que no es la IA).
  let soft: string;
  const claimed = r.identidad?.confirmada ? domainOf(r.identidad.web_oficial) : null;
  if (!r.identidad?.confirmada) soft = 'La investigación no confirma que sea el mismo negocio.';
  else if (!claimed || !isPublicUrl(`https://${claimed}/`)) soft = 'No se identificó una web oficial válida.';
  else {
    if (known.length && !known.some((k) => sameSite(k, claimed))) return { ok: false, motivo: `La web encontrada (${claimed}) no es la de la ficha (${known[0]}).` };
    const withWeb = r.google.filter((g) => g.dominio);
    const matched = withWeb.filter((g) => sameSite(domainOf(g.dominio), claimed));
    // Otra ficha de Google que se llama como el cliente pero enlaza a OTRA web: homónimo → no se adivina.
    const other = withWeb.find((g) => !sameSite(domainOf(g.dominio), claimed) && nameMatches(names, g.titulo));
    if (other) return { ok: false, motivo: `Hay otra ficha de Google con un nombre parecido y otra web (${other.dominio}).` };
    const verified = matched.filter((g) => g.cid);
    const cids = [...new Set(verified.map((g) => g.cid as string))];
    if (known.length) return { ok: true, domain: claimed, cids, via: 'la web que ya tenía la ficha', google: verified };
    const named = matched.some((g) => nameMatches(names, g.titulo)) || (matched.length > 0 && nameMatches(names, claimed));
    if (named) return { ok: true, domain: claimed, cids, via: 'su ficha de Google, que enlaza a esa web', google: verified };
    soft = 'No hay dos fuentes que coincidan (ni web en la ficha ni una ficha de Google con su nombre que enlace a esa web).';
  }

  // 2) Sin web: la ficha de Google, si casa con un dato que la ficha YA tenía (no con lo que diga la IA).
  const knownCids = new Set(sheet.assets.map((a) => mapsCid(a.value ?? '')).filter((c): c is string => Boolean(c)));
  const phones = new Set(
    [...(sheet.locations ?? []).map((l) => l.phone), ...(sheet.contacts ?? []).flatMap((c) => [c.phone, c.whatsapp])].map((p) => phoneKey(p)).filter((p): p is string => Boolean(p))
  );
  const byCid = (g: GoogleEvidence) => Boolean(g.cid && knownCids.has(g.cid));
  const byPhone = (g: GoogleEvidence) => {
    const k = phoneKey(g.telefono);
    return Boolean(g.cid && k && phones.has(k) && nameMatches(names, g.titulo));
  };
  const hits = r.google.filter((g) => byCid(g) || byPhone(g));
  const hitCids = [...new Set(hits.map((g) => g.cid as string))];
  if (!hitCids.length) return { ok: false, motivo: soft };
  if (hitCids.length > 1) return { ok: false, motivo: 'Varias fichas de Google casan con los datos de la ficha: revísala a mano.' };
  const hit = hits[0];
  const homonym = r.google.find((g) => g.cid !== hit.cid && nameMatches(names, g.titulo));
  if (homonym) return { ok: false, motivo: 'Hay otra ficha de Google con un nombre parecido: revísala a mano.' };
  if (hit.dominio && known.length && !known.some((k) => sameSite(k, domainOf(hit.dominio)))) return { ok: false, motivo: `La ficha de Google enlaza a otra web (${hit.dominio}).` };
  return { ok: true, domain: null, cids: [hit.cid as string], via: byCid(hit) ? 'el enlace de Maps que ya tenía la ficha' : 'el teléfono y el nombre que ya tenía la ficha', google: [hit] };
}

export type Source = { kind: 'web' | 'google'; url: string };

/**
 * ¿De dónde sale este enlace de procedencia? (pura). Google: solo un enlace oficial de Maps (mapsCid) con el cid de una
 * ficha comprobada. Web: una página de la web oficial que el motor LEYÓ con éxito (`leidas`), no la que declara la IA.
 */
export function sourceOf(url: string, id: OkIdentity, leidas: string[]): Source | null {
  if (!url || /^[a-z]+:\/\/[^/]*@/i.test(url)) return null;
  const cid = mapsCid(url);
  if (cid) return id.cids.includes(cid) ? { kind: 'google', url: `https://www.google.com/maps?cid=${cid}` } : null;
  if (!id.domain || !isPublicUrl(url)) return null;
  const d = domainOf(url);
  if (!d || !sameSite(d, id.domain)) return null;
  const k = pageKey(url);
  return leidas.some((l) => pageKey(l) === k) ? { kind: 'web', url } : null;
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

/** Lo que el lote puede rellenar solo: textos descriptivos y públicos (clave de la IA → columna de la ficha). */
export const AUTO_KEYS: [string, GapProfileKey][] = [
  ['sector', 'sector'],
  ['descripcion', 'summary'],
  ['negocio', 'business'],
  ['productos_servicios', 'offerings'],
  ['publico', 'audience'],
  ['zona', 'area'],
  ['tipo_negocio', 'businessType']
];
/** Lo que NUNCA se guarda solo (interpretaciones de la IA o datos sensibles): queda en la ficha para revisarlo a mano. */
export const REVIEW_KEYS = ['propuesta_valor', 'tono_marca', 'objetivos', 'notas', 'razon_social', 'cif', 'direccion_fiscal', 'alias'];
const SOCIAL_KINDS = new Set(['instagram', 'meta', 'tiktok', 'linkedin', 'youtube']);
const MAPS_LABEL = 'Ficha de Google (Maps)';

export type Provenance = { campo: string; fuente: Source };
export type BatchFill = { profile: Partial<Record<GapProfileKey, string>>; locations: GapLocation[]; assets: GapAsset[] };

const mapsUrl = (cid: string) => `https://www.google.com/maps?cid=${cid}`;
const safeUrl = (u: string) => Boolean(u) && isPublicUrl(u) && !/^[a-z]+:\/\/[^/]*@/i.test(u);
const nonEmpty = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '');
/** Locales tal como los vio el CÓDIGO en la ficha de Google (no lo que diga la IA). */
const observedLocations = (gs: GoogleEvidence[]): GapLocation[] =>
  gs.filter((g) => g.direccion || g.telefono).map((g) => ({ name: g.titulo || undefined, address: g.direccion ?? undefined, phone: g.telefono ?? undefined }));

/**
 * Se queda con los datos que tienen procedencia válida y se pueden guardar solos (pura). Ver la cabecera del archivo.
 * `review`: lo que la IA propuso pero solo se puede aplicar a mano (se queda en la ficha).
 */
export function evidencedInput(r: ResearchResult, id: OkIdentity): { fill: BatchFill; procedencia: Provenance[]; omitted: string[]; review: string[] } {
  const fill: BatchFill = { profile: {}, locations: [], assets: [] };
  const procedencia: Provenance[] = [];
  const omitted: string[] = [];
  const review = REVIEW_KEYS.filter((k) => (k === 'alias' ? Array.isArray(r.input.alias) && r.input.alias.length > 0 : nonEmpty(r.input[k]) !== ''));
  const seen = id.google.filter((g) => g.cid && id.cids.includes(g.cid));
  const aiLocales = Array.isArray(r.input.locales) ? (r.input.locales as Record<string, unknown>[]) : [];
  const aiActivos = Array.isArray(r.input.activos) ? (r.input.activos as Record<string, unknown>[]) : [];

  // Sin web oficial: SOLO lo que el código vio en la ficha de Google comprobada (categoría, dirección, teléfono, enlace).
  if (!id.domain) {
    const g = seen[0];
    if (g?.categoria) {
      fill.profile.sector = g.categoria;
      procedencia.push({ campo: 'sector', fuente: { kind: 'google', url: mapsUrl(g.cid as string) } });
    }
    const locs = observedLocations(seen);
    if (locs.length) {
      fill.locations = locs;
      procedencia.push({ campo: 'locales', fuente: { kind: 'google', url: mapsUrl(seen[0].cid as string) } });
    }
    for (const x of seen) fill.assets.push({ kind: 'otro', value: mapsUrl(x.cid as string), label: MAPS_LABEL });
    if (seen.length) procedencia.push({ campo: 'activos', fuente: { kind: 'google', url: mapsUrl(seen[0].cid as string) } });
    for (const [k] of AUTO_KEYS) if (nonEmpty(r.input[k]) && !(k === 'sector' && fill.profile.sector)) omitted.push(k);
    if (aiLocales.length && !locs.length) omitted.push('locales');
    return { fill, procedencia, omitted, review };
  }

  for (const [k, col] of AUTO_KEYS) {
    const v = nonEmpty(r.input[k]);
    if (!v) continue;
    const s = sourceOf(r.procedencia[k] ?? '', id, r.leidas);
    if (s?.kind === 'web' && (k !== 'tipo_negocio' || isBusinessType(v))) {
      fill.profile[col] = v;
      procedencia.push({ campo: k, fuente: s });
      continue;
    }
    // De Google solo el sector, y con la categoría que vio el código (no el texto de la IA).
    const g = s?.kind === 'google' && k === 'sector' ? seen.find((x) => x.cid === mapsCid(s.url)) : undefined;
    if (s && g?.categoria) {
      fill.profile.sector = g.categoria;
      procedencia.push({ campo: k, fuente: s });
    } else omitted.push(k);
  }

  const ls = sourceOf(r.procedencia.locales ?? '', id, r.leidas);
  if (ls?.kind === 'web' && aiLocales.length) {
    fill.locations = aiLocales.slice(0, 10).map((l) => ({
      name: nonEmpty(l.nombre) || undefined,
      address: nonEmpty(l.direccion) || undefined,
      city: nonEmpty(l.ciudad) || undefined,
      postalCode: nonEmpty(l.codigo_postal) || undefined,
      region: nonEmpty(l.provincia) || undefined,
      country: nonEmpty(l.pais) || undefined,
      phone: nonEmpty(l.telefono) || undefined,
      hours: nonEmpty(l.horario) || undefined
    }));
    procedencia.push({ campo: 'locales', fuente: ls });
  } else if (ls?.kind === 'google') {
    const locs = observedLocations(seen.filter((x) => x.cid === mapsCid(ls.url)));
    if (locs.length) {
      fill.locations = locs;
      procedencia.push({ campo: 'locales', fuente: ls });
    } else if (aiLocales.length) omitted.push('locales');
  } else if (aiLocales.length) omitted.push('locales');

  const social = sourceOf(r.procedencia.activos ?? '', id, r.leidas);
  let dropped = 0;
  const srcs = new Map<string, Source>();
  for (const a of aiActivos) {
    const url = nonEmpty(a?.url);
    const tipo = nonEmpty(a?.tipo);
    const cid = mapsCid(url);
    if (cid && id.cids.includes(cid) && (tipo === 'business_profile' || tipo === 'otro')) {
      fill.assets.push({ kind: 'otro', value: mapsUrl(cid), label: MAPS_LABEL });
      srcs.set('google', { kind: 'google', url: mapsUrl(cid) });
    } else if (safeUrl(url) && (tipo === 'web' || tipo === 'tienda') && sameSite(domainOf(url), id.domain)) {
      fill.assets.push({ kind: tipo as GapAsset['kind'], value: url });
      srcs.set('own', { kind: 'web', url: `https://${id.domain}/` });
    } else if (safeUrl(url) && SOCIAL_KINDS.has(tipo) && social?.kind === 'web') {
      fill.assets.push({ kind: tipo as GapAsset['kind'], value: url });
      srcs.set('social', social);
    } else dropped++;
  }
  for (const s of srcs.values()) procedencia.push({ campo: 'activos', fuente: s });
  if (dropped) omitted.push('activos');
  return { fill, procedencia, omitted, review };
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
  if (spentUsd + BATCH_EST_USD > p.maxUsd + 1e-9) return { ...base, launch: null, finished: true, stopReason: `Se alcanzó el presupuesto estimado del lote (${p.maxUsd.toFixed(2)} $).` };
  if (!opts.budgetOk) return { ...base, launch: null, finished: true, stopReason: 'Se llegó al tope de gasto de IA de la cuenta.' };
  return { ...base, launch: remaining[0], finished: false, stopReason: null };
}

/** Presupuesto estimado de un lote de `count` fichas (pura): lo prudente de cada una, dentro de los límites. */
export function retryBudget(count: number): number {
  return Math.min(BATCH_MAX_USD, Math.max(BATCH_MIN_USD, Math.ceil(Math.max(0, count) * BATCH_EST_USD)));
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
