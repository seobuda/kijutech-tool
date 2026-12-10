// Módulo Google Ads · alta en bloque de las cuentas (11 dic 2026). Reglas puras (sin base de datos, sin IA y sin llamar a
// Google): emparejar cada cuenta descubierta con su cliente por el nombre y por el dominio de sus URL finales ya
// descargadas, decir qué le falta a su ficha y qué cambiaría al aplicar. Las prueba tests/ads-alta-en-bloque.test.ts.
//
// Emparejamiento determinista. Señales, de más a menos fuerte:
//  - alta: el dominio de las URL finales de la cuenta es el de una web, dominio, tienda o dominio de correo de la ficha;
//    o el nombre normalizado de la cuenta es igual al del cliente (o a uno de sus alias);
//  - media: todas las palabras del cliente están en el nombre de la cuenta y alguna es distintiva (solo la tiene ese
//    cliente); o el dominio sin su terminación es el nombre del cliente sin espacios;
//  - baja: comparten una palabra distintiva y la mitad de las palabras (índice de Jaccard ≥ 0,5).
// Si dos clientes empatan en la señal más fuerte, no hay propuesta: se dice entre quiénes duda.
import { domainOf, normClientName } from '@/lib/core/client-rules';
import { regionOfPostalCode } from '@/lib/ads/festivos-es';

export type Confidence = 'alta' | 'media' | 'baja' | 'ninguna';
export const CONFIDENCE_LABEL: Record<Confidence, string> = { alta: 'Confianza alta', media: 'Confianza media', baja: 'Confianza baja', ninguna: 'Sin propuesta' };
const RANK: Record<Exclude<Confidence, 'ninguna'>, number> = { alta: 3, media: 2, baja: 1 };

/** Formas jurídicas: solo se quitan al final del nombre («Grupo SA Norte» conserva «sa»). */
export const LEGAL_FORMS = new Set(['sl', 'slu', 'sa', 'sau', 'slp', 'sll', 'scp', 'cb', 'sc', 'scoop', 'coop', 'ltd', 'inc', 'llc', 'gmbh']);
/** Palabras de la plataforma: solo se quitan al principio o al final («Google Ads - X», «X (cuenta SEM)»). */
export const PLATFORM_WORDS = new Set(['google', 'ads', 'adwords', 'gads', 'sem', 'ppc', 'cuenta', 'account', 'mcc', 'campana', 'campanas', 'publicidad']);
/** Artículos y nexos: no cuentan al comparar (en cualquier sitio). */
export const LINK_WORDS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'en', 'the', 'and', 'of']);
/** Un nombre normalizado más corto que esto no sirve para emparejar (ni «» = «»). */
export const MIN_NAME_LENGTH = 3;

/**
 * Palabras del nombre: la normalización de nombres del núcleo (`normClientName`: minúsculas, sin tildes, sin signos)
 * después de juntar «S.L.» → «sl», «&» = «y» y letras sueltas seguidas («s l u» → «slu»); fuera las formas jurídicas del
 * final, las palabras de la plataforma de los extremos y los artículos.
 */
export function nameTokens(raw: string | null | undefined): string[] {
  const base = normClientName(String(raw ?? '').replace(/&/g, ' y ').replace(/[.'’`´]/g, ''));
  if (!base) return [];
  const merged: string[] = [];
  let run = '';
  for (const w of base.split(/\s+/)) {
    if (w.length === 1 && /[a-z]/.test(w)) run += w;
    else {
      if (run) merged.push(run);
      run = '';
      merged.push(w);
    }
  }
  if (run) merged.push(run);
  const words = merged.filter((w) => !LINK_WORDS.has(w));
  while (words.length && PLATFORM_WORDS.has(words[0])) words.shift();
  while (words.length && (LEGAL_FORMS.has(words[words.length - 1]) || PLATFORM_WORDS.has(words[words.length - 1]))) words.pop();
  return words;
}

/** Nombre normalizado para comparar («Clínica Dental Pérez, S.L.» → «clinica dental perez»). */
export const normalizeName = (raw: string | null | undefined): string => nameTokens(raw).join(' ');

/** Terminaciones de dos niveles habituales (el dominio registrable lleva tres partes). */
const SECOND_LEVEL = new Set(['com.es', 'org.es', 'nom.es', 'gob.es', 'edu.es', 'co.uk', 'org.uk', 'com.ar', 'com.mx', 'com.br', 'com.pt', 'com.co', 'co.es']);
/**
 * Dominios compartidos por muchos negocios (constructores de webs, directorios, redes, acortadores). Con subdominio propio
 * («x.wixsite.com») cuenta el subdominio entero; sin él («doctoralia.es/perfil», «facebook.com/x») no dice nada.
 */
export const SHARED_HOSTS = [
  'wixsite.com', 'business.site', 'negocio.site', 'linktr.ee', 'doctoralia.es', 'doctoralia.com', 'wordpress.com', 'blogspot.com', 'webnode.es', 'webnode.com',
  'jimdosite.com', 'jimdo.com', 'site123.me', 'sites.google.com', 'godaddysites.com', 'square.site', 'carrd.co', 'canva.site', 'webflow.io', 'netlify.app',
  'vercel.app', 'github.io', 'google.com', 'goo.gl', 'g.page', 'facebook.com', 'instagram.com', 'wa.me', 'whatsapp.com', 'linkedin.com', 'youtube.com',
  'bit.ly', 'calendly.com', 'tiktok.com', 'booksy.com', 'treatwell.es', 'thefork.es', 'tripadvisor.es', 'booking.com', 'idealista.com', 'fotocasa.es', 'milanuncios.com'
];

/**
 * Dominio registrable de una URL o dominio («https://www.Tienda.Ejemplo.com.es/x» → «ejemplo.com.es»); null si no lo es,
 * si es un dominio compartido sin subdominio propio o si está en `ignore` (los dominios de la agencia).
 */
export function registrableDomain(url: string | null | undefined, ignore: ReadonlySet<string> = new Set()): string | null {
  const host = domainOf(url);
  if (!host) return null;
  const shared = SHARED_HOSTS.find((h) => host === h || host.endsWith(`.${h}`));
  if (shared) {
    if (host === shared) return null;
    const label = host.slice(0, -shared.length - 1).split('.').pop()!;
    return `${label}.${shared}`;
  }
  const parts = host.split('.');
  const rd = parts.length <= 2 ? host : SECOND_LEVEL.has(parts.slice(-2).join('.')) ? parts.slice(-3).join('.') : parts.slice(-2).join('.');
  return ignore.has(rd) ? null : rd;
}

/** El dominio sin su terminación («clinica-perez.com.es» → «clinicaperez»). */
function domainLabel(domain: string): string {
  const parts = domain.split('.');
  if (SHARED_HOSTS.some((h) => domain.endsWith(`.${h}`))) return parts[0].replace(/[^a-z0-9]/g, '');
  const keep = SECOND_LEVEL.has(parts.slice(-2).join('.')) ? parts.length - 2 : parts.length - 1;
  return parts.slice(0, Math.max(1, keep)).join('').replace(/[^a-z0-9]/g, '');
}

export type ClientCandidate = { id: string; name: string; aliases: string[]; domains: string[] };
export type AccountForMatch = { name: string | null; finalUrls: string[] };
export type ClientProposal = {
  clientId: string | null;
  clientName: string | null;
  confidence: Confidence;
  /** Motivo legible («el dominio de los anuncios, x.com, es el de la web de la ficha»). */
  reason: string;
  /** Si duda: los clientes empatados, para ponerlos primero en la lista. */
  candidates: { id: string; name: string }[];
};

type Signal = { rank: number; reason: string };

/** Mejor señal de un cliente para una cuenta (o null). `distinct`: palabras que solo tiene un cliente de la lista. */
function signalFor(acc: { tokens: string[]; norm: string; domains: Set<string> }, c: ClientCandidate, distinct: Set<string>, opts: MatchOptions): Signal | null {
  const signals: Signal[] = [];
  for (const d of c.domains) {
    const rd = registrableDomain(d, opts.ignoreDomains);
    if (!rd || !acc.domains.has(rd)) continue;
    // Un dominio que sale en varias cuentas (franquicias, una web para varias sedes) no basta para «alta».
    if (opts.domainsInSeveralAccounts?.has(rd)) signals.push({ rank: RANK.media, reason: `el dominio de los anuncios (${rd}) es el de la ficha, pero también sale en otra cuenta` });
    else signals.push({ rank: RANK.alta, reason: `el dominio de las URL de los anuncios (${rd}) es el de la ficha del cliente` });
  }
  const names = [c.name, ...c.aliases].filter((n) => normalizeName(n));
  for (const n of names) {
    const toks = nameTokens(n);
    const norm = toks.join(' ');
    const isAlias = n !== c.name;
    if (acc.norm.length >= MIN_NAME_LENGTH && norm === acc.norm) {
      signals.push({ rank: RANK.alta, reason: isAlias ? `el nombre de la cuenta es el alias «${n}» del cliente` : 'el nombre de la cuenta es el del cliente (sin tildes, mayúsculas ni «S.L.»)' });
      continue;
    }
    const accSet = new Set(acc.tokens);
    const set = new Set(toks);
    const shared = [...set].filter((t) => accSet.has(t));
    const sharedDistinct = shared.filter((t) => distinct.has(t));
    if (toks.length && toks.every((t) => accSet.has(t)) && sharedDistinct.length) {
      signals.push({ rank: RANK.media, reason: `el nombre ${isAlias ? `del alias «${n}»` : 'del cliente'} aparece entero en el de la cuenta` });
      continue;
    }
    const union = new Set([...accSet, ...set]).size;
    if (sharedDistinct.length && union && shared.length / union >= 0.5) signals.push({ rank: RANK.baja, reason: `los nombres se parecen (comparten «${sharedDistinct.join('», «')}»)` });
  }
  for (const d of acc.domains) {
    const label = domainLabel(d);
    if (label.length >= 4 && names.some((n) => nameTokens(n).join('') === label)) signals.push({ rank: RANK.media, reason: `el dominio de los anuncios (${d}) es el nombre del cliente` });
  }
  if (!signals.length) return null;
  signals.sort((a, b) => b.rank - a.rank);
  return signals[0];
}

/** Dominios registrables de las URL finales de una cuenta. */
export function accountDomains(urls: string[], ignore?: ReadonlySet<string>): Set<string> {
  return new Set(urls.map((u) => registrableDomain(u, ignore)).filter((d): d is string => Boolean(d)));
}

/** Palabras que aparecen en un solo cliente (nombre o alias): las que distinguen. */
export function distinctiveTokens(clients: ClientCandidate[]): Set<string> {
  const seen = new Map<string, number>();
  for (const c of clients) {
    const own = new Set([c.name, ...c.aliases].flatMap((n) => nameTokens(n)));
    for (const t of own) seen.set(t, (seen.get(t) ?? 0) + 1);
  }
  return new Set([...seen].filter(([t, n]) => n === 1 && t.length >= 3).map(([t]) => t));
}

export type MatchOptions = {
  /** Palabras distintivas ya calculadas (una vez para todas las cuentas). */
  distinct?: Set<string>;
  /** Dominios que no dicen nada del cliente (los de la agencia). */
  ignoreDomains?: ReadonlySet<string>;
  /** Dominios registrables que salen en más de una cuenta: como mucho «media». */
  domainsInSeveralAccounts?: ReadonlySet<string>;
};

/** Propuesta de cliente para una cuenta. */
export function proposeClient(account: AccountForMatch, clients: ClientCandidate[], opts: MatchOptions = {}): ClientProposal {
  const distinct = opts.distinct ?? distinctiveTokens(clients);
  const tokens = nameTokens(account.name);
  const acc = { tokens, norm: tokens.join(' '), domains: accountDomains(account.finalUrls, opts.ignoreDomains) };
  const scored = clients.map((c) => ({ c, s: signalFor(acc, c, distinct, opts) })).filter((x): x is { c: ClientCandidate; s: Signal } => x.s !== null);
  if (!scored.length) {
    return { clientId: null, clientName: null, confidence: 'ninguna', reason: acc.domains.size ? 'ni el nombre ni el dominio de los anuncios encajan con ningún cliente' : 'el nombre no encaja con ningún cliente (y aún no hay URL de anuncios descargadas para mirar el dominio)', candidates: [] };
  }
  scored.sort((a, b) => b.s.rank - a.s.rank || a.c.name.localeCompare(b.c.name, 'es'));
  const top = scored[0];
  const ties = scored.filter((x) => x.s.rank === top.s.rank);
  if (ties.length > 1) {
    const names = ties.slice(0, 3).map((x) => x.c.name);
    return { clientId: null, clientName: null, confidence: 'ninguna', reason: `dudosa entre ${names.map((n) => `«${n}»`).join(' y ')}: elige a mano`, candidates: ties.slice(0, 3).map((x) => ({ id: x.c.id, name: x.c.name })) };
  }
  const confidence: Confidence = top.s.rank === RANK.alta ? 'alta' : top.s.rank === RANK.media ? 'media' : 'baja';
  return { clientId: top.c.id, clientName: top.c.name, confidence, reason: top.s.reason, candidates: [] };
}

// --- Código postal ----------------------------------------------------------------------------------------------------

/** Código postal español válido (5 cifras de una provincia 01-52), sin espacios; null si no lo es. */
export function cleanPostalCode(raw: string | null | undefined): string | null {
  const v = String(raw ?? '').replace(/\s+/g, '');
  return regionOfPostalCode(v) ? v : null;
}

// --- Qué falta y qué cambia -------------------------------------------------------------------------------------------

export type RowFacts = {
  simulated: boolean;
  status: string | null;
  tracked: boolean;
  clientId: string | null;
  gestorId: string | null;
  /** El cliente tiene un objetivo (provisional o acordado) con CPL máximo. */
  hasCpl: boolean;
  /** Código postal del local principal de la ficha (o null). */
  postalCode: string | null;
  /**
   * La comunidad (los festivos) sale de la ficha del cliente: la misma lectura que el paso 3b del día cero
   * (`guessRegion` sin las campañas). Si no se pasa, vale un código postal válido.
   */
  regionFromFicha?: boolean;
};
export type Missing = 'cliente' | 'gestor' | 'cpl' | 'codigo_postal';
export const MISSING_LABEL: Record<Missing, string> = { cliente: 'cliente', gestor: 'gestor', cpl: 'CPL máximo', codigo_postal: 'código postal' };

/** Lo que le falta a la ficha de una cuenta. En simulado solo cuenta el cliente (no hay fichas ni objetivos). */
export function missingOf(f: RowFacts): Missing[] {
  if (f.simulated) return [];
  const out: Missing[] = [];
  if (!f.clientId) out.push('cliente');
  if (!f.gestorId) out.push('gestor');
  if (!f.hasCpl) out.push('cpl');
  if (!(f.regionFromFicha ?? Boolean(cleanPostalCode(f.postalCode)))) out.push('codigo_postal');
  return out;
}

/** ¿Sale en «Por completar»? Las activas con algo pendiente (las canceladas o suspendidas solo en «Todas»). */
export function isIncomplete(f: RowFacts): boolean {
  return f.status === 'ENABLED' && missingOf(f).length > 0;
}

/** Un cambio de una fila: de qué a qué, y si pisa un dato ya rellenado. */
export type FieldChange = { field: 'cliente' | 'seguir' | 'gestor' | 'cpl' | 'codigo_postal'; from: string | null; to: string; overwrites: boolean };
export const FIELD_LABEL: Record<FieldChange['field'], string> = { cliente: 'Cliente', seguir: 'Seguir', gestor: 'Gestor', cpl: 'CPL máximo', codigo_postal: 'Código postal' };

export type RowEdit = {
  clientId: string | null;
  tracked: boolean;
  gestorId: string | null;
  postalCode: string;
  fixCpl: boolean;
};

/**
 * Qué cambiaría al aplicar una fila (lo que se enseña en la confirmación). `names` traduce ids de cliente y de gestor a
 * nombres. Un campo que ya tenía valor y cambia lleva `overwrites` («cambia X por Y»).
 */
export function rowChanges(before: RowFacts, edit: RowEdit, names: { client: (id: string) => string; person: (id: string) => string }, cplLabel: string | null): FieldChange[] {
  const out: FieldChange[] = [];
  if (edit.clientId && edit.clientId !== before.clientId) out.push({ field: 'cliente', from: before.clientId ? names.client(before.clientId) : null, to: names.client(edit.clientId), overwrites: Boolean(before.clientId) });
  if (edit.tracked !== before.tracked) out.push({ field: 'seguir', from: before.tracked ? 'sí' : 'no', to: edit.tracked ? 'sí' : 'no', overwrites: false });
  if (edit.gestorId && edit.gestorId !== before.gestorId) out.push({ field: 'gestor', from: before.gestorId ? names.person(before.gestorId) : null, to: names.person(edit.gestorId), overwrites: Boolean(before.gestorId) });
  const cp = cleanPostalCode(edit.postalCode);
  if (cp && cp !== (before.postalCode ?? '').replace(/\s+/g, '')) out.push({ field: 'codigo_postal', from: before.postalCode || null, to: cp, overwrites: Boolean(before.postalCode) });
  if (edit.fixCpl && !before.hasCpl) out.push({ field: 'cpl', from: null, to: cplLabel ?? 'objetivo provisional', overwrites: false });
  return out;
}

/** Recuento por campo de los cambios de varias filas (para la confirmación: «Cliente: 4 · Gestor: 6»). */
export function changeSummary(changes: FieldChange[][]): { field: FieldChange['field']; label: string; n: number; overwrites: number }[] {
  const order: FieldChange['field'][] = ['cliente', 'seguir', 'gestor', 'codigo_postal', 'cpl'];
  return order
    .map((field) => {
      const all = changes.flat().filter((c) => c.field === field);
      return { field, label: FIELD_LABEL[field], n: all.length, overwrites: all.filter((c) => c.overwrites).length };
    })
    .filter((x) => x.n > 0);
}
