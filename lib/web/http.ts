// Módulo Web · transporte HTTP inyectable (11 dic 2026). Todo lo que sale a GitHub, Cloudflare o al conector de WordPress
// pasa por una función HttpFn: en modo «simulado» (el de serie) la da el simulador (lib/web/sim.ts) y nunca sale a
// internet; en modo «real», realHttp (destinos en lista blanca) y, para las webs, fetchPublic del núcleo (sin redes privadas).
import { fetchPublic } from '@/lib/core/net';

export type HttpRequest = { method: string; url: string; headers: Record<string, string>; body?: string; /** Cuánto se espera. De serie, 30 segundos. */ plazoMs?: number };
export type HttpResponse = { status: number; body: string; headers?: Record<string, string> };
export type HttpFn = (req: HttpRequest) => Promise<HttpResponse>;

export const GITHUB_API = 'https://api.github.com';
export const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';

/** Destinos de las APIs con token: solo estos dos orígenes exactos. */
export function isApiDestination(url: string): boolean {
  return url.startsWith(`${GITHUB_API}/`) || url.startsWith(`${CLOUDFLARE_API}/`);
}

/** Transporte real. Las APIs con token van con fetch a su origen fijo; el resto (webs) por fetchPublic, que bloquea IPs privadas. */
export const realHttp: HttpFn = async (req) => {
  const init = { method: req.method, headers: req.headers, body: req.body, signal: AbortSignal.timeout(req.plazoMs ?? 30_000) };
  if (isApiDestination(req.url)) {
    const res = await fetch(req.url, { ...init, redirect: 'error' });
    return { status: res.status, body: await res.text() };
  }
  if (!/^https:\/\//i.test(req.url)) return { status: 0, body: 'Solo https.' };
  // Ni un POST ni una petición firmada siguen redirecciones: la firma va ligada a la ruta, y las cabeceras X-Kiju-* y el
  // cuerpo no deben viajar a otro origen (fetchPublic reenviaría las cabeceras). Solo las descargas sin firma las siguen.
  const signed = Object.keys(req.headers).some((h) => /^x-kiju-/i.test(h));
  const r = await fetchPublic(req.url, init, req.method === 'GET' && !signed ? 3 : 0);
  if ('error' in r) return { status: 0, body: r.error };
  return { status: r.res.status, body: (await r.res.text()).slice(0, 3_000_000) };
};

export class WebHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export function parseJson<T>(body: string): T | null {
  try {
    return JSON.parse(body) as T;
  } catch {
    return null;
  }
}
