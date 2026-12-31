import 'server-only';

import { instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

/** Texto alternativo mirando cada imagen. En el mismo orden en que se mandan. */
export async function describirImagenes(q: QuienPide, pagina: Leido, imagenes: string[]): Promise<ConCoste<string[]>> {
  const r = await pedir(q, { habilidad: 'alt', esfuerzo: 'medium', tarea: instruccion('alt'), datos: `Página: ${pagina.titulo} (${pagina.url}). Imágenes: ${imagenes.length}.`, imagenes });
  const v = (r.valor as { alts?: unknown } | null)?.alts;
  return { usd: r.usd, valor: Array.isArray(v) && v.length === imagenes.length ? v.map((x) => String(x ?? '').replace(/\s+/g, ' ').trim()) : null };
}
