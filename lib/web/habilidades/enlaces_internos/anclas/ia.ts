import 'server-only';

import { deLaWeb, indicacion, instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

export type AnclaPedida = { id: string; /** Con el enlace entre [[ y ]]. */ frase: string; destino: { titulo: string; url: string } };
/** El texto nuevo de cada enlace. Los que no quedan naturales no vienen. */
export async function proponerAnclas(q: QuienPide, pagina: Leido, enlaces: AnclaPedida[], nota?: string | null): Promise<ConCoste<Map<string, string>>> {
  const r = await pedir(q, {
    habilidad: 'anclas',
    esfuerzo: 'medium',
    tarea: instruccion('anclas'),
    datos: `${deLaWeb(`Página: ${pagina.titulo} (${pagina.url})\n\n${enlaces.map((e) => `[${e.id}] Frase: ${e.frase}\nLleva a: ${e.destino.titulo} (${e.destino.url})`).join('\n\n')}`)}${indicacion(nota)}`
  });
  const filas = (r.valor as { enlaces?: unknown } | null)?.enlaces;
  if (!Array.isArray(filas)) return { usd: r.usd, valor: null };
  return { usd: r.usd, valor: new Map((filas as { id?: unknown; texto?: unknown }[]).flatMap((f) => (typeof f?.id === 'string' && typeof f.texto === 'string' && f.texto.trim() ? [[f.id, f.texto.replace(/\s+/g, ' ').trim()] as const] : []))) };
}
