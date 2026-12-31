import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

export const escribirRespuesta = (q: QuienPide, pagina: Leido, busqueda: string | null, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'respuesta',
    esfuerzo: 'medium',
    tarea: instruccion('respuesta'),
    datos: `${deLaWeb(`Página: ${pagina.titulo} (${pagina.url})${busqueda ? `\nBúsqueda principal: ${busqueda}` : ''}\n\n${paginaEntera(pagina)}`)}${indicacion(nota)}`
  });
