import 'server-only';

import { deLaWeb, indicacion, instruccion, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';

export type MenuPedido = { menu: { id: string; texto: string; dentro: string | null; ruta: string }[]; nuevas: { id: string; titulo: string; ruta: string }[]; rotos: string[]; paginas: { id: string; titulo: string; ruta: string }[]; cuantas: number; cabeArriba: boolean };
const lista = (x: { id: string; titulo: string; ruta: string }[]) => x.map((p) => `${p.id} · ${p.titulo} (${p.ruta})`).join('\n') || '(ninguna)';

export const ordenarMenu = (q: QuienPide, p: MenuPedido, nota?: string | null): Promise<ConCoste<unknown>> =>
  pedir(q, {
    habilidad: 'menu',
    esfuerzo: 'medium',
    tarea: instruccion('menu', { cuantas: String(p.cuantas), arriba: p.cabeArriba ? 'Mejor dentro que arriba si las dos valen.' : 'Arriba ya no cabe nada: aquí «dentro» es obligatorio.' }),
    datos: `${deLaWeb(`MENÚ:\n${p.menu.map((m) => `${m.dentro ? '  ' : ''}${m.id} · ${m.texto} (${m.ruta})${m.dentro ? ` · dentro de ${m.dentro}` : ''}`).join('\n')}\n\nPÁGINAS PARA AÑADIR:\n${lista(p.nuevas)}\n\nROTOS:\n${p.rotos.join(', ') || '(ninguno)'}${p.rotos.length ? `\n\nPÁGINAS DE LA WEB:\n${lista(p.paginas)}` : ''}`)}${indicacion(nota)}`
  });
