import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

export const elegirQuePasar = (q: QuienPide, queda: Leido, seVa: Leido, busqueda: string | null, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'unir',
    esfuerzo: 'high',
    tarea: instruccion('unir'),
    datos: `${busqueda ? `${deLaWeb(`Búsqueda por la que compiten: ${busqueda}`)}\n` : ''}${indicacion(nota)}\n\nLa que se queda:\n${deLaWeb(`${queda.titulo} (${queda.url})\n${paginaEntera(queda, 40_000)}`)}\n\nLa que se va:\n${deLaWeb(`${seVa.titulo} (${seVa.url})\n${paginaEntera(seVa, 40_000)}`)}`
  });
