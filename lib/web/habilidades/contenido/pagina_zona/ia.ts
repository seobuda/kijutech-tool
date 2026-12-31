import 'server-only';

import { datosPagina, type ParaEscribir } from '@/lib/web/habilidades/comun/pagina-nueva';
import { instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';

export const escribirZona = (q: QuienPide, e: ParaEscribir): Promise<ConCoste<unknown>> =>
  pedir(q, { habilidad: 'pagina_zona', esfuerzo: 'high', tarea: `${instruccion('pagina_zona')}\n\n${instruccion('pagina')}`, datos: datosPagina(e) });
