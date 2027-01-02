import { describe, expect, it } from 'vitest';
import { senalado } from '@/lib/seo/salud/kinds';
import { planTask } from '@/lib/seo/tareas/rules';

describe('lo que ha visto la auditoría se enseña', () => {
  it('dice qué botón, qué frase o qué código', () => {
    expect([senalado({ boton: 'Reservar' }), senalado({ frase: 'Claro, aquí tienes' }), senalado({ codigo: '[gravityform id=2]' }), senalado({ title: 'x' }), senalado(null)]).toEqual(['Botón «Reservar»', 'Se lee «Claro, aquí tienes»', 'Código a la vista: «[gravityform id=2]»', null, null]);
  });
  it('en la tarea va bajo su página, y la que no trae detalle también sale', () => {
    const p = { id: '1', title: 'x', technique: 'botones_arreglados', recipe: null, description: '', urls: ['https://a.es/a/', 'https://a.es/b/'], estHours: 1, priority: 2, origin: 'auditoria', evidence: {}, hypothesis: {}, perPage: true, detalles: [{ url: 'https://a.es/a/', detalle: 'Botón «Reservar»' }, { url: 'https://a.es/b/', detalle: '' }] };
    expect(planTask(p as unknown as Parameters<typeof planTask>[0], 'p').points!.map((x) => x.detail)).toEqual(['Botón «Reservar»', '']);
  });
});
