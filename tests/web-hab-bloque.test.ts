// Reseñas reales: se eligen con código y se copian letra por letra.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { elegir, leerResenas, recortar } from '@/lib/web/habilidades/resenas/bloque/elegir';
import { contarPalabras } from '@/lib/web/runs/rules';
import { banco, O, relleno } from './web-hab-banco';
import { ctxDe, receta } from './web-hab-plan';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const cola = 'Todo quedó limpio y muy bien rematado, y el trato fue cercano desde el primer día hasta el último.';
const r = (autor: string, texto: string, x: Record<string, unknown> = {}) => ({ autor, texto, nota: 5, fecha: '2026-03-10', url: 'https://www.google.com/maps/reviews/1', ...x });
const MARTA = r('Marta Gil', `Nos reformaron el baño entero sin ningún susto. ${cola}`);
const PEP = r('Pep', `Cambiaron la bañera por una ducha en el baño pequeño. ${cola}`, { nota: 4, fecha: '2026-01-05' });
const LUIS = r('Luis', `Nos pintaron la cocina de arriba abajo con mucho cuidado. ${cola}`);
const larga = (medio: string) => `Estamos muy contentos con el baño nuevo que nos han hecho. ${cola} ${medio} ${'Los albañiles llegaron siempre puntuales y recogieron cada tarde sin que hubiera que decirles nada. '.repeat(3).trim()}`;

describe('elegir', () => {
  const lee = (...x: unknown[]) => leerResenas(x);
  it('solo buenas, completas, sin repetir y sin datos de contacto', () => {
    expect(lee(MARTA, MARTA, { ...PEP, nota: 3 }, { ...PEP, autor: '' }, { ...PEP, fecha: 'ayer' }, { ...PEP, fecha: '2090-01-01' }, { ...PEP, texto: `${PEP.texto} Llama al 977 111 222.` }, null, 'x').map((x) => x.autor)).toEqual(['Marta Gil']);
    expect(leerResenas('x')).toEqual([]);
  });
  it('las del tema primero; en la portada, todas; muy cortas, ninguna', () => {
    const rs = lee(LUIS, PEP, MARTA, r('Ana', 'Baño perfecto.'));
    expect(elegir(rs, 'Reformas de baños', false).map((x) => x.autor)).toEqual(['Marta Gil', 'Pep']);
    expect(elegir(rs, 'Inicio', true)).toHaveLength(3);
    expect(elegir(rs, 'Tejados', false)).toEqual([]);
  });
  it('recorta por frases enteras, marcándolo, y nunca esconde una pega', () => {
    const t = larga('El precio fue el acordado.');
    const s = recortar(t, new Set(['bañ', 'ban']))!;
    expect(s.endsWith(' …')).toBe(true);
    expect(t).toContain(s.replace(/^… | …$/g, ''));
    expect(contarPalabras(s)).toBeLessThanOrEqual(62);
    const [pega, lejos] = ['Pero tardaron dos semanas más.', 'Los pintores fueron amables y dejaron el piso recogido cada tarde antes de marcharse a su casa.'];
    expect(recortar(larga(pega), new Set())).toContain(pega);
    expect(recortar(`${pega} ${`${lejos} `.repeat(5).trim()}`, new Set())).toContain(pega);
    expect(recortar(`${pega} ${lejos} ${pega} ${`${lejos} `.repeat(3)}${pega}`, new Set())).toBeNull();
  });
});

const b = banco('webhab-bloque-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => { w = await otraWebC(b); w.pagina('/banos/', [relleno, 'Reformamos baños completos.'], { titulo: 'Reformas de baños | Ejemplo' }); });
const PIDE = { pages: [{ url: `${O}/banos/` }], resenas: [LUIS, PEP, MARTA] };
const plan = (nota: string | null = null, input: Record<string, unknown> = PIDE) => receta('bloque').planificar(ctxDe(w, { nota }), receta('bloque').entradas(input)[0]);

describe('bloque', () => {
  it('las pone tal cual con nombre y fecha, sin datos de valoración, y se deshace', async () => {
    const antes = w.html('/banos/');
    const x = await b.prepara('bloque', PIDE);
    expect(w.html('/banos/')).toBe(antes);
    expect((await b.aprueba(x.id)).items[0]).toMatchObject({ status: 'comprobado' });
    const html = w.html('/banos/');
    for (const t of [MARTA.texto, PEP.texto, 'Marta Gil, Google, marzo de 2026']) expect(html).toContain(t);
    expect(html).not.toMatch(/Luis|ld\+json|ratingValue|AggregateRating/);
    expect(await b.prepara('bloque', PIDE)).toMatchObject({ items: [{ status: 'comprobado', reason: expect.stringContaining('ya enseña') }] });
    expect(await b.deshace(x.id)).toBe('deshecha');
    expect(w.html('/banos/')).toBe(antes);
  });
  it('sin reseñas que valgan no hace nada', async () => {
    expect(await plan(null, { ...PIDE, resenas: [] })).toMatchObject({ tipo: 'omitir' });
    expect(await plan(null, { ...PIDE, resenas: [LUIS] })).toMatchObject({ tipo: 'omitir' });
    expect(await plan(null, { pages: PIDE.pages })).toMatchObject({ tipo: 'omitir' });
  });
  it('un código dentro de una reseña llega como texto', async () => {
    const p = await plan(null, { ...PIDE, resenas: [{ ...MARTA, texto: `<script>alert(1)</script> ${MARTA.texto}` }] });
    expect(p).toMatchObject({ peticiones: [{ ops: [{ seccion: { elementos: [{ texto: expect.stringMatching(/^&lt;script&gt;/) }] } }] }] });
  });
  it('quien revisa quita o elige por el nombre', async () => {
    const de = async (n: string) => { const p = await plan(n); return p.tipo === 'cambiar' ? [p.vista.slice(1).map((v) => v.etiqueta), Boolean(p.dudoso)] : p.tipo; };
    expect(await de('Quita la de Marta')).toEqual([['Reseña de Pep'], false]);
    expect(await de('Solo la de Marta')).toEqual([['Reseña de Marta Gil'], false]);
    expect(await de('Hazlas más alegres')).toEqual([['Reseña de Marta Gil', 'Reseña de Pep'], true]);
  });
  it('en catalán el título va en catalán; en un idioma que no sabe, sin título', async () => {
    w.lang = 'ca';
    expect(await plan()).toMatchObject({ peticiones: [{ ops: [{ seccion: { titulo: 'El que diuen els nostres clients', elementos: [{ origen: 'Google, març del 2026' }, {}] } }] }] });
    w.lang = 'fr';
    const p = await plan();
    expect(p.tipo === 'cambiar' && (p.peticiones[0].ops[0].seccion as { titulo?: string }).titulo).toBeUndefined();
  });
  it('si alguien edita ese texto antes de publicar, no se toca', async () => {
    const x = await b.prepara('bloque', PIDE);
    w.paginas.get('/banos/')!.trozos[1].html = 'Otro texto.';
    expect((await b.aprueba(x.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.escrituras).toBe(0);
  });
});
