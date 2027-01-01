// SEO · Qué dice Google de cada página (1 ene 2027; docs/web/habilidades/PLAN-SEARCH-CONSOLE.md). Reglas puras.
// El motivo sale de los campos con valores fijos de la inspección de URL. El texto de Google solo sirve para callar
// (redirección, duplicada): no está documentado y puede cambiar.
import type { UrlInspection } from '@/lib/core/capabilities';
import type { FindingInput } from '@/lib/core/findings-rules';

export const INDEXACION_SOURCE = 'seo.indexacion:gsc';
export const INDEXACION_KINDS = ['seo.not_indexed', 'seo.google_sin_indexar', 'seo.google_sin_rastrear'];

export const MOTIVOS = {
  indexada: 'Está en Google',
  sin_rastrear: 'Google aún no ha entrado',
  sin_indexar: 'Google ha entrado y no la enseña',
  noindex: 'La página pide a Google que no la enseñe',
  robots: 'El archivo robots.txt no deja entrar a Google',
  falso_404: 'Google cree que está vacía o que no existe',
  error: 'A Google le da un error',
  otra: 'Google prefiere otra dirección',
  redirige: 'Google la ve como redirección',
  otro: 'Google no aclara el motivo'
} as const;
export type Motivo = keyof typeof MOTIVOS;

const DIA = 86_400_000;
const clave = (u: string) => {
  try {
    const x = new URL(u);
    return `${x.hostname.toLowerCase().replace(/^www\./, '')}${decodeURI(x.pathname).replace(/\/+$/, '')}${x.search}`;
  } catch {
    return u;
  }
};

export function motivoDe(url: string, r: UrlInspection): Motivo {
  if (r.verdict === 'PASS') return 'indexada';
  if (r.indexing?.startsWith('BLOCKED_BY_META') || r.indexing === 'BLOCKED_BY_HTTP_HEADER') return 'noindex';
  if (r.robots === 'DISALLOWED' || r.fetch === 'BLOCKED_ROBOTS_TXT') return 'robots';
  if (r.fetch === 'SOFT_404') return 'falso_404';
  if (r.fetch === 'REDIRECT_ERROR') return 'redirige';
  if (r.fetch && ['NOT_FOUND', 'ACCESS_DENIED', 'SERVER_ERROR', 'ACCESS_FORBIDDEN', 'BLOCKED_4XX'].includes(r.fetch)) return 'error';
  const texto = (r.coverage ?? '').toLowerCase();
  if (/redirec/.test(texto)) return 'redirige';
  if (r.canonical && clave(r.canonical) !== clave(url)) return 'otra';
  if (/duplicad|alternativ|duplicate|alternate/.test(texto)) return 'otra';
  if (r.verdict !== 'NEUTRAL') return 'otro';
  if (!r.lastCrawl) return 'sin_rastrear';
  return r.fetch === 'SUCCESSFUL' ? 'sin_indexar' : 'otro';
}

/** Fuera de Google sin que nadie lo haya pedido. */
export const fuera = (m: Motivo): boolean => m === 'sin_rastrear' || m === 'sin_indexar';
const BLOQUEO: Motivo[] = ['noindex', 'robots', 'falso_404', 'error'];

export type Candidata = { url: string; hash: string; importante: boolean; /** AAAA-MM-DD */ publicada: string | null };
export type Mirada = { hash: string; motivo: Motivo; miradaEl: Date; malDesde: Date | null; ultimoRastreo: string | null };

/** Cada cuánto se vuelve a mirar: lo que está mal, cada 14 días; lo que está bien, antes de 30. */
export const CADA_MAL = 14;
export const CADA_BIEN = 27;
/** Cuántas al día: todas en menos de un mes, sin pasar de 200 (Google deja 2.000 por web y día). */
export const cupo = (n: number): number => Math.min(200, Math.max(30, Math.ceil(n / 20)));

/** Las de hoy: primero las que nunca se han mirado (importantes y recién publicadas delante); luego las que toca repetir. */
export function paraHoy(todas: Candidata[], miradas: Map<string, Mirada>, ahora: Date, max = cupo(todas.length)): Candidata[] {
  const nuevas: Candidata[] = [];
  const toca: { c: Candidata; pasado: number }[] = [];
  for (const c of todas) {
    const m = miradas.get(c.hash);
    if (!m) {
      nuevas.push(c);
      continue;
    }
    const pasado = (ahora.getTime() - m.miradaEl.getTime()) / DIA - (m.motivo === 'indexada' ? CADA_BIEN : CADA_MAL);
    if (pasado >= 0) toca.push({ c, pasado });
  }
  nuevas.sort((a, b) => Number(b.importante) - Number(a.importante) || (b.publicada ?? '').localeCompare(a.publicada ?? ''));
  toca.sort((a, b) => Number(b.c.importante) - Number(a.c.importante) || b.pasado - a.pasado);
  return [...nuevas, ...toca.map((t) => t.c)].slice(0, max);
}

/** Días que se espera antes de avisar de una página que Google aún no guarda. */
export const ESPERA = 21;

export type Contexto = {
  ahora: Date;
  /** Cuándo la leyó Brain y la vio bien (AAAA-MM-DD). */
  leidaEl: string | null;
  /** Última mejora hecha en la página (clave de dirección → fecha). */
  mejoradas: Map<string, string>;
  /** Direcciones que ya tienen abierto un trabajo de contenido o de enlaces. */
  conContenido: Set<string>;
  conEnlaces: Set<string>;
};

/** Avisos de las páginas que deberían salir en Google y no salen. Lo que está bien así no avisa. */
export function avisosDe(filas: { c: Candidata; m: Mirada }[], x: Contexto): FindingInput[] {
  const out: FindingInput[] = [];
  for (const { c, m } of filas) {
    const base = { url: c.url, evidence: { motivo: m.motivo, detalle: detalleDe(m), lastCrawl: m.ultimoRastreo } };
    if (BLOQUEO.includes(m.motivo)) {
      // Si Brain la ha visto bien después que Google, solo falta que Google vuelva. Con robots.txt puede no haber visita.
      const sinEntrar = m.motivo === 'robots' && !m.ultimoRastreo;
      if (!sinEntrar && (!m.ultimoRastreo || !x.leidaEl || m.ultimoRastreo < x.leidaEl)) continue;
      out.push({ kind: 'seo.not_indexed', dedupeKey: `seo.not_indexed:${c.url}`, severity: c.importante ? 'importante' : 'aviso', ...base });
      continue;
    }
    if (!fuera(m.motivo) || !m.malDesde) continue;
    if (!c.importante && x.ahora.getTime() - m.malDesde.getTime() < ESPERA * DIA) continue;
    const k = clave(c.url);
    const mejora = x.mejoradas.get(k);
    if (mejora && (!m.ultimoRastreo || m.ultimoRastreo <= mejora)) continue;
    const leida = m.motivo === 'sin_indexar';
    if ((leida ? x.conContenido : x.conEnlaces).has(k)) continue;
    const kind = leida ? 'seo.google_sin_indexar' : 'seo.google_sin_rastrear';
    out.push({ kind, dedupeKey: `${kind}:${c.url}`, severity: c.importante ? 'importante' : 'aviso', ...base });
  }
  return out;
}

/**
 * ¿Un aviso abierto que hoy no sale está resuelto? Callarlo no es arreglarlo: cerrarlo marca la tarea como hecha. Solo
 * si Google dice otra cosa de la página o si la página ya no tiene que salir.
 */
export function resuelto(f: { kind: string; /** El motivo con el que se abrió. */ motivo?: unknown }, esCandidata: boolean, m: Mirada | undefined): boolean {
  if (!esCandidata) return true;
  if (!m) return false;
  if (['indexada', 'otra', 'redirige'].includes(m.motivo)) return true;
  // Google ya ha entrado, aunque no la enseñe: ese aviso era por no entrar.
  if (f.kind === 'seo.google_sin_rastrear') return m.motivo === 'sin_indexar';
  // Se ha quitado el bloqueo y Google ha vuelto.
  return f.kind === 'seo.not_indexed' && fuera(m.motivo) && BLOQUEO.includes(f.motivo as Motivo);
}

const dia = (d: string) => d.split('-').reverse().join('/');
export const detalleDe = (m: Pick<Mirada, 'motivo' | 'ultimoRastreo'>): string => `${MOTIVOS[m.motivo]}${m.ultimoRastreo ? `. Última visita: ${dia(m.ultimoRastreo)}` : ''}`;

export type Fuera = { url: string; motivo: string; miradaEl: string; /** Ya tiene su aviso abierto; si no, Brain espera unos días. */ avisada: boolean };
/** Las que viajan a la pantalla. */
const VISIBLES = 100;
export type Resumen = { total: number; miradas: number; dentro: number; /** Deberían salir y no salen (las primeras). */ fuera: Fuera[]; totalFuera: number; /** No salen y no hay nada que arreglar. */ bienAsi: number };
/** Cuántas de las que deben salir están en Google, y por qué no las demás. Solo cuenta lo mirado en 30 días. */
export function resumenDe(todas: Candidata[], miradas: Map<string, Mirada>, ahora: Date, avisadas: Set<string> = new Set()): Resumen {
  const r: Resumen = { total: todas.length, miradas: 0, dentro: 0, fuera: [], totalFuera: 0, bienAsi: 0 };
  for (const c of todas) {
    const m = miradas.get(c.hash);
    if (!m || ahora.getTime() - m.miradaEl.getTime() > 30 * DIA) continue;
    r.miradas++;
    if (m.motivo === 'indexada') r.dentro++;
    else if (!fuera(m.motivo) && !BLOQUEO.includes(m.motivo)) r.bienAsi++;
    else r.fuera.push({ url: c.url, motivo: MOTIVOS[m.motivo], miradaEl: m.miradaEl.toISOString(), avisada: avisadas.has(clave(c.url)) });
  }
  // Delante, lo que ya tiene arreglo pedido.
  r.fuera.sort((a, b) => Number(b.avisada) - Number(a.avisada) || a.motivo.localeCompare(b.motivo));
  return { ...r, totalFuera: r.fuera.length, fuera: r.fuera.slice(0, VISIBLES) };
}
export { clave as claveDe };
