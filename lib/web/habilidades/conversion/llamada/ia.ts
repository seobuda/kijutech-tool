import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

export type Llamada = { titulo: string; frase: string; boton: string };
/** Tres formas de invitar a contactar desde una página. */
export async function escribirLlamada(q: QuienPide, pagina: Leido, pide: { destino: string; donde?: string; nota?: string | null }): Promise<ConCoste<Llamada[]>> {
  const r = await pedir(q, {
    habilidad: 'llamada',
    esfuerzo: 'medium',
    tarea: instruccion('llamada', { destino: pide.destino, donde: pide.donde ?? 'el final de esta página. Quien llega hasta aquí ya la ha leído' }),
    datos: `${deLaWeb(`Dirección: ${pagina.url}\nTítulo: ${pagina.titulo}\n\n${paginaEntera(pagina, 40_000)}`)}${indicacion(pide.nota)}`
  });
  const v = (r.valor as { opciones?: unknown } | null)?.opciones;
  const s = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');
  return { usd: r.usd, valor: Array.isArray(v) ? v.slice(0, 3).map((x: Record<string, unknown> | null) => ({ titulo: s(x?.titulo).replace(/\.$/, ''), frase: s(x?.frase), boton: s(x?.boton).replace(/\.$/, '') })) : null };
}
