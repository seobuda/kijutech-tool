import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

/** Tres versiones de una sección, que sobra o qué datos faltan. */
export const escribirSeccion = (q: QuienPide, pagina: Leido, encargo: string, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'seccion',
    esfuerzo: 'medium',
    tarea: instruccion('seccion'),
    datos: `Encargo:\n${deLaWeb(encargo || 'Lo que dice la indicación de la persona que revisa.')}${indicacion(nota)}\n\n${deLaWeb(`Página: ${pagina.titulo} (${pagina.url})\n\n${paginaEntera(pagina, 40_000)}`)}`
  });
