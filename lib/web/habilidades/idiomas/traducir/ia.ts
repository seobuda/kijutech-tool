import 'server-only';

import { deLaWeb, indicacion, instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';

export type TextoPedido = { id: string; que: string; texto: string };
export type TraduccionPedida = { titulo: string; ruta: string; de: string; a: string; textos: TextoPedido[]; /** Lo ya traducido, para que las palabras sean las mismas. */ hechos: string[] };
export const traducirTextos = (q: QuienPide, t: TraduccionPedida, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'traducir',
    esfuerzo: 'high',
    tarea: instruccion('traducir', { de: t.de, a: t.a }),
    datos: `${deLaWeb(`Página: ${t.titulo} (${t.ruta})\n\n${t.textos.map((x) => `[${x.id}] (${x.que}) ${x.texto}`).join('\n')}`)}${t.hechos.length ? `\n\nOtras partes de la página, ya traducidas:\n${deLaWeb(t.hechos.join('\n').slice(0, 4000))}` : ''}${indicacion(nota)}`
  });
