import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

export type SitioEnlace = { ref: string; ancla: string; frase?: string };
/** Dónde poner un enlace cuando el texto propuesto no está en la página. */
export async function elegirSitio(q: QuienPide, pagina: Leido, destino: { titulo: string; url: string }, propuesto: string, nota?: string | null): Promise<ConCoste<SitioEnlace>> {
  const r = await pedir(q, {
    habilidad: 'enlaces',
    esfuerzo: 'medium',
    tarea: instruccion('enlaces'),
    datos: `${deLaWeb(`Página: ${pagina.titulo} (${pagina.url})\nDestino: ${destino.titulo} (${destino.url})\nTexto que se pensó para el enlace: ${propuesto}\n\n${paginaEntera(pagina)}`)}${indicacion(nota)}`
  });
  const v = r.valor as { ref?: unknown; ancla?: unknown; frase?: unknown } | null;
  const ok = v && typeof v.ref === 'string' && typeof v.ancla === 'string';
  return { usd: r.usd, valor: ok ? { ref: v.ref as string, ancla: v.ancla as string, ...(typeof v.frase === 'string' && v.frase ? { frase: v.frase } : {}) } : null };
}
