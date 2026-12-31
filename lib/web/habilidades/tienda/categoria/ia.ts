import 'server-only';

import { deLaWeb, indicacion, instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';

export type CategoriaPedida = { nombre: string; ruta: string; actual: string; dentro: string[]; busqueda: string | null };
export const escribirCategoria = (q: QuienPide, c: CategoriaPedida, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'categoria',
    esfuerzo: 'high',
    tarea: instruccion('categoria'),
    datos: `${deLaWeb(`Categoría: ${c.nombre} (${c.ruta})${c.busqueda ? `\nBúsqueda principal: ${c.busqueda}` : ''}\n\nDescripción actual:\n${c.actual || '(no tiene)'}\n\nAlgunas de las cosas que hay dentro:\n${c.dentro.map((t) => `- ${t}`).join('\n')}`)}${indicacion(nota)}`
  });
