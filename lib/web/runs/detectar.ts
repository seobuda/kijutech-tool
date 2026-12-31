import 'server-only';

// Módulo Web · ¿la web es WordPress? Mira la portada una vez y lo recuerda: solo se pide conectar lo que se puede conectar.
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';

const PLAZO_MS = 2_500;
const vistas = new Map<string, { es: boolean | null; hasta: number }>();
export const pareceWordPress = (html: string): boolean => /\/wp-(content|includes|json)\b|<meta[^>]+generator[^>]+wordpress/i.test(html);

/** null: no se ha podido mirar, y se trata como si lo fuera. */
export async function esWordPress(url: string, fetcher: Fetcher = safeFetcher): Promise<boolean | null> {
  const u = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const v = vistas.get(u);
  if (v && v.hasta > Date.now()) return v.es;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const es = await Promise.race([mirar(u, fetcher).catch(() => null), new Promise<null>((r) => { timer = setTimeout(() => r(null), PLAZO_MS); })]);
  clearTimeout(timer);
  if (vistas.size > 500) vistas.clear();
  vistas.set(u, { es, hasta: Date.now() + (es === null ? 5 : 360) * 60_000 });
  return es;
}
async function mirar(url: string, fetcher: Fetcher): Promise<boolean | null> {
  let u = url;
  for (let i = 0; i < 4; i++) {
    const r = await fetcher(u);
    if (r.location && r.status >= 300 && r.status < 400) {
      u = new URL(r.location, u).toString();
      continue;
    }
    return r.status === 200 && r.body ? pareceWordPress(r.body) : null;
  }
  return null;
}
