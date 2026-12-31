import 'server-only';

import { deLaWeb, indicacion, instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';

export type FichaPedida = { nombre: string; ruta: string; corta: string; larga: string; caracteristicas: string; busqueda: string | null; /** Falso: la larga está hecha con un maquetador. */ conLarga: boolean };
export const escribirFicha = (q: QuienPide, f: FichaPedida, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'ficha_producto',
    esfuerzo: 'high',
    tarea: instruccion('ficha_producto', { larga: f.conLarga ? '' : 'En este producto no se puede cambiar: deja "parrafos" y "puntos" vacíos.' }),
    datos: `${deLaWeb(`Producto: ${f.nombre} (${f.ruta})${f.busqueda ? `\nBúsqueda principal: ${f.busqueda}` : ''}\n\nDescripción corta:\n${f.corta || '(no tiene)'}\n\nDescripción:\n${f.larga || '(no tiene)'}\n\nCaracterísticas:\n${f.caracteristicas || '(no tiene)'}`)}${indicacion(nota)}`
  });
