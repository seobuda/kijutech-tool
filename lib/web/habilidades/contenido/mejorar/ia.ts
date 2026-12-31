import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

/** Retoques concretos sobre los textos de una página. Se aprueban antes de tocar nada. */
export const proponerMejoras = (q: QuienPide, pagina: Leido, encargo: string, busqueda: string | null, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'mejorar',
    esfuerzo: 'high',
    tarea: instruccion('mejorar'),
    datos: `Página: ${pagina.titulo} (${pagina.url})${busqueda ? `\nBúsqueda principal: ${busqueda}` : ''}\nEncargo: ${encargo.slice(0, 3000)}${indicacion(nota)}\n\n${deLaWeb(paginaEntera(pagina))}`
  });
