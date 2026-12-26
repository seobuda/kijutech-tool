// SEO v2 · simulador de DataForSEO: reglas PURAS (26 dic 2026). Todo es inventado y sale siempre igual para la misma
// pregunta y la misma semana. Dominios `.example`: reservados, no existen. Ningún dato de aquí vale para un cliente real.
export const RIVALS = ['guia-del-sector.example', 'opiniones-locales.example', 'taller-central.example', 'directorio-norte.example', 'vecinos-del-barrio.example', 'todo-en-casa.example', 'expertos-cerca.example', 'comparador-local.example', 'la-revista-util.example'];

/** Número entre 0 y 1 estable para un texto (FNV-1a). */
export function rnd(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const int = (text: string, min: number, max: number) => min + Math.floor(rnd(text) * (max - min + 1));
export const weekOf = (now: Date): number => Math.floor(now.getTime() / (7 * 86_400_000));
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Fallos a propósito: «demo:saldo», «demo:error» o «demo:vacio» en la búsqueda, o la variable SEO_DEMO_FALLO para todo. */
export type Failure = 'saldo' | 'error' | 'vacio' | null;
export function failureOf(text: string, env = process.env.SEO_DEMO_FALLO ?? ''): Failure {
  const m = text.toLowerCase().match(/demo:(saldo|error|vacio)/)?.[1] ?? env;
  return m === 'saldo' || m === 'error' || m === 'vacio' ? m : null;
}

export type Own = { domain: string; url: string } | null;
/** Orgánico de 1 a `depth`. El cliente sale (o no) en una posición que se mueve ±2 por semana. */
export function organicFor(keyword: string, own: Own, now: Date, depth = 10): { rank: number; domain: string; url: string; title: string; description: string }[] {
  const n = Math.min(100, Math.max(10, depth));
  const base = own ? int(`${keyword}|${own.domain}`, 1, 34) : 0;
  const mine = own && base <= 26 ? Math.max(1, base + int(`${keyword}|${weekOf(now)}`, -2, 2)) : 0;
  const order = [...RIVALS].sort((a, b) => rnd(`${keyword}${a}`) - rnd(`${keyword}${b}`));
  return Array.from({ length: n }, (_, i) => {
    const rank = i + 1;
    if (own && rank === mine) return { rank, domain: own.domain, url: own.url, title: `${keyword} (DEMO)`, description: 'Resultado simulado del cliente.' };
    const lap = Math.floor(i / order.length);
    const domain = lap ? order[i % order.length].replace('.example', `-${lap}.example`) : order[i];
    return { rank, domain, url: `https://${domain}/${slug(keyword)}`, title: `${keyword[0]?.toUpperCase() ?? ''}${keyword.slice(1)} · resultado ${rank} (DEMO)`, description: 'Resultado simulado.' };
  });
}
export function localPackFor(keyword: string, own: { title: string; domain: string } | null, now: Date) {
  const mine = own ? int(`local|${keyword}|${own.domain}|${weekOf(now)}`, 1, 5) : 9;
  return [1, 2, 3].map((rank) =>
    own && rank === mine
      ? { rank, title: own.title, domain: own.domain as string | null, rating: 4.6, reviews: 84, paid: false }
      : { rank, title: `Negocio inventado ${int(`${keyword}${rank}`, 1, 40)}`, domain: RIVALS[int(`${rank}${keyword}`, 0, RIVALS.length - 1)] as string | null, rating: int(`${keyword}r${rank}`, 38, 49) / 10, reviews: int(`${keyword}n${rank}`, 9, 320), paid: false }
  );
}
export function volumeFor(keyword: string): number {
  const words = keyword.trim().split(/\s+/).length;
  const top = words <= 2 ? 2400 : words <= 4 ? 700 : 170;
  return Math.max(10, Math.round((rnd(`v|${keyword}`) * top) / 10) * 10);
}
export function monthlyFor(keyword: string, now: Date): { month: string; volume: number }[] {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12 + i, 1));
    return { month: d.toISOString().slice(0, 7), volume: Math.max(0, Math.round((volumeFor(keyword) * (0.7 + rnd(`${keyword}${d.getUTCMonth()}`) * 0.6)) / 10) * 10) };
  });
}
const AROUND = ['precio', 'opiniones', 'cuánto cuesta', 'cerca de mí', 'mejor', 'cómo elegir', 'qué incluye', 'ventajas', 'errores habituales', 'antes y después', 'cuánto dura', 'es seguro'];
export const ideasFor = (seeds: string[]): string[] => [...new Set(seeds.slice(0, 20).flatMap((s) => AROUND.map((a) => (/^(cuánto|cómo|qué|mejor|es )/.test(a) ? `${a} ${s}` : `${s} ${a}`)).filter((k) => rnd(k) > 0.35)))].map((k) => k.toLowerCase().slice(0, 80));
export const rankOnMap = (keyword: string, coordinate: string, now: Date): number => int(`mapa|${keyword}|${coordinate}|${weekOf(now)}`, 1, 24);
export const linksOf = (domain: string) => ({ backlinks: int(`b|${domain}`, 40, 2600), referringDomains: int(`d|${domain}`, 12, 240), rank: int(`k|${domain}`, 60, 420), spamScore: int(`s|${domain}`, 0, 18) });
export { int as between };
