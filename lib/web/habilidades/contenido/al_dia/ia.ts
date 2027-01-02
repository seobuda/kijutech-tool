import 'server-only';

import { deLaWeb, indicacion, instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';

export type TextoFechado = { id: string; que: string; texto: string };
export const quitarAnio = (q: QuienPide, pagina: { titulo: string; url: string }, textos: TextoFechado[], nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'al_dia',
    esfuerzo: 'medium',
    tarea: instruccion('al_dia'),
    datos: `${deLaWeb(`Página: ${pagina.titulo} (${pagina.url})\n\n${textos.map((x) => `[${x.id}] (${x.que}) ${x.texto}`).join('\n')}`)}${indicacion(nota)}`
  });
