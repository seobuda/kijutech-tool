import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

export type TipoFicha = 'equipo' | 'casos';
const HUECOS: Record<TipoFicha, Record<string, string>> = {
  equipo: { que: 'a las personas del equipo', uno: 'persona', tarjeta: 'el nombre, tal como viene.', minimo: 'nombre y a qué se dedica' },
  casos: { que: 'los trabajos hechos', uno: 'trabajo', tarjeta: 'qué se hizo, en 2 a 8 palabras, sin dos puntos.', minimo: 'qué era y qué se hizo' }
};
/** Pone en tarjetas lo que ha contado una persona, sin añadir nada. */
export const ordenarFichas = (q: QuienPide, pagina: Leido, tipo: TipoFicha, datos: string, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'equipo_casos',
    esfuerzo: 'medium',
    tarea: instruccion('equipo_casos', HUECOS[tipo]),
    datos: `Los datos recibidos:\n${deLaWeb(datos || 'Están en la indicación de la persona que revisa.')}${indicacion(nota)}\n\n${deLaWeb(`Página: ${pagina.titulo} (${pagina.url})\n\n${paginaEntera(pagina, 15_000)}`)}`
  });
