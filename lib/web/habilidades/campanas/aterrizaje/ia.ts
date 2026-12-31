import 'server-only';

import { datosPagina, type ParaEscribir } from '@/lib/web/habilidades/comun/pagina-nueva';
import { instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';

export const escribirAterrizaje = (q: QuienPide, e: ParaEscribir): Promise<ConCoste<unknown>> =>
  pedir(q, { habilidad: 'aterrizaje', esfuerzo: 'high', tarea: `${instruccion('aterrizaje')}\n\n${instruccion('pagina')}`, datos: datosPagina(e) });
