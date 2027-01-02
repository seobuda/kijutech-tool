import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aniosPasados, tituloPasado } from '@/lib/core/fechado';
import { pegaDe } from '@/lib/web/habilidades/contenido/al_dia/habilidad';
import { banco, O, relleno, todoVale } from './web-hab-banco';

const ia = vi.hoisted(() => ({ escribe: vi.fn(), repasar: vi.fn() }));
vi.mock('@/lib/web/runs/ia', () => ({ quitarAnio: ia.escribe, repasar: ia.repasar }));
const HOY = new Date('2027-01-02T10:00:00Z');

describe('títulos con un año pasado', () => {
  it.each([['Tendencias de decoración 2024: transforma tu espacio', '2024'], ['Diseños de cocinas modernas: consejos para 2024', '2024'], ['Top 7 estilos de barbas para hombres en 2024', '2024'], ['Tendencias 2020 en barandillas de cristal', '2020'], ['Ideas para 2025 y 2026', '2026']])('se ha quedado atrás: %s', (t, a) => expect(tituloPasado(t, HOY)).toBe(a));
  it.each([['Ideas que vimos en la feria del mueble 2024'], ['Gracias por un 2024 lleno de ideas'], ['Tendencias de cocinas 2027'], ['De 2019 a 2027: tendencias'], ['Nuevo proyecto de escalera de cristal en 2021'], ['Guía del perfil 2024.5'], ['Ideas para tu cocina'], ['Precio de la ley 2023'], ['Mejores focos JLR 2011-90']])('se deja: %s', (t) => expect(tituloPasado(t, HOY)).toBeNull());
  it('un número de referencia o una fecha entera no son un año', () => expect(aniosPasados('Ref. 20245, el 12/03/2024 y 2.024 euros', HOY)).toEqual([]));
});
describe('lo que no se acepta al quitar el año', () => {
  const viejo = 'En 2024 se llevan las ⟦1⟧islas⟦2⟧ de 90 cm.';
  it.each([['Ahora se llevan las ⟦1⟧islas⟦2⟧ de 90 cm.', null], [viejo, null], ['En 2027 se llevan las ⟦1⟧islas⟦2⟧ de 90 cm.', 'un año o un número'], ['Se llevan las islas de 90 cm.', 'un enlace'], ['Se llevan las ⟦1⟧islas⟦2⟧.', 'se perdía un número'], ['Este año se llevan las ⟦1⟧islas⟦2⟧ de 90 cm.', 'actualizado'], ['', 'faltaba']])('%s', (nuevo, pega) => {
    const r = pegaDe(viejo, nuevo, HOY);
    if (pega) expect(r).toContain(pega); else expect(r).toBeNull();
  });
});

const b = banco('webhab-aldia-test');
beforeAll(b.montar);
afterAll(b.limpiar);
const T = 'Tendencias de cocinas para 2024: ideas';
const PIDE = { pages: [{ url: `${O}/cocinas-2024/` }] };
/** Quita « para 2024», «En 2024, » y « en 2024», como haría la IA. */
const quita = (s: string) => s.replace(/^En 2024, (.)/, (_, c: string) => c.toUpperCase()).replace(/ (para|en) 2024/g, '');
beforeEach(async () => {
  await b.otraWeb();
  b.web.pagina('/cocinas-2024/', [relleno, 'En 2024, las islas <strong>centrales</strong> mandan.', 'La ley de 2024 cambió la norma.'], { titulo: T });
  ia.escribe.mockReset().mockImplementation(async (_q: unknown, _p: unknown, ts: { id: string; texto: string }[]) => ({ usd: 0.01, valor: { textos: ts.map((x) => ({ id: x.id, texto: quita(x.texto) })) } }));
  ia.repasar.mockReset().mockImplementation(todoVale);
});
describe('habilidad al_dia', () => {
  it('quita el año del título y del texto, respeta lo que pasó entonces y se deshace', async () => {
    const antes = b.web.html('/cocinas-2024/');
    const r = await b.prepara('al_dia', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'preparado' });
    expect(b.web.html('/cocinas-2024/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    const html = b.web.html('/cocinas-2024/');
    expect(html).toContain('Tendencias de cocinas: ideas');
    expect(html).toContain('Las islas <strong>centrales</strong> mandan.');
    expect(html).toContain('La ley de 2024 cambió la norma.');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/cocinas-2024/')).toBe(antes);
  });
  it('si la IA pone el año nuevo, no se publica', async () => {
    ia.escribe.mockImplementation(async (_q: unknown, _p: unknown, ts: { id: string; texto: string }[]) => ({ usd: 0.01, valor: { textos: ts.map((x) => ({ id: x.id, texto: x.texto.replace('2024', '2027') })) } }));
    expect((await b.prepara('al_dia', PIDE)).items[0]).toMatchObject({ status: 'manual', payload: { elige: true } });
    expect(b.web.escrituras).toBe(0);
  });
  it('si otra página ya se llama así, propone juntarlas', async () => {
    b.web.pagina('/cocinas/', [relleno], { titulo: 'Tendencias de cocinas: ideas' });
    expect((await b.prepara('al_dia', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('/cocinas/') });
  });
  it('sin año en el título no gasta IA', async () => {
    b.web.pagina('/cocinas-2024/', [relleno], { titulo: 'Tendencias de cocinas' });
    expect((await b.prepara('al_dia', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(ia.escribe).not.toHaveBeenCalled();
  });
});
