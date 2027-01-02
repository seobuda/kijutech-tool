import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webRunItems } from '@/lib/db/schema';
import { vaAntes } from '@/lib/web/habilidades/comun/vista';
import { mirarPagina, tardaEnInvitar } from '@/lib/web/diagnostico/reglas';
import { corregir, leerItems } from '@/lib/web/runs/motor';
import { banco, O, relleno, todoVale } from './web-hab-banco';
import { ctxDe, receta } from './web-hab-plan';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const ia = vi.hoisted(() => ({ escribe: vi.fn(), repasar: vi.fn() }));
vi.mock('@/lib/web/runs/ia', () => ({ escribirLlamada: ia.escribe, repasar: ia.repasar }));
const b = banco('webhab-llamada-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
const A = { titulo: 'Tu baño nuevo empieza aquí', frase: 'Cuéntanos cómo es tu baño y te decimos cómo lo haríamos.', boton: 'Cuéntanos tu caso' };
const B = { titulo: 'Hablemos de tu reforma', frase: 'Escríbenos y vemos juntos qué necesita tu baño.', boton: 'Ir a contacto' };
const C = { titulo: '¿Dudas con tu baño?', frase: 'Pregúntanos lo que quieras antes de decidirte.', boton: 'Hacer una pregunta' };
const linea = (o: typeof A) => `${o.titulo} · ${o.frase} · ${o.boton}`;
const PIDE = { pages: [{ url: `${O}/banos/` }] };
beforeEach(async () => {
  w = await otraWebC(b);
  w.pagina('/banos/', [relleno, 'Reformamos baños completos.'], { titulo: 'Baños' });
  w.pagina('/contacto/', [relleno], { titulo: 'Contacto' });
  ia.escribe.mockReset().mockResolvedValue({ usd: 0.02, valor: [A, B, C] });
  ia.repasar.mockReset().mockImplementation(todoVale);
});
const plan = (nota: string | null = null, conocido = '') => receta('llamada').planificar(ctxDe(w, { nota, conocido }), receta('llamada').entradas(PIDE)[0]);

describe('llamada', () => {
  it('propone tres, pone una al final, se deshace entera y repetir no duplica', async () => {
    const antes = w.html('/banos/');
    const r = await b.prepara('llamada', PIDE);
    expect((r.items[0].payload as { vista: unknown[] }).vista).toMatchObject([{ despues: linea(A), otras: [linea(B), linea(C)] }]);
    expect(w.html('/banos/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.paginas.get('/banos/')!.trozos.at(-1)!.html).toContain(`<a href="${O}/contacto/">${A.boton}</a>`);
    const n = w.escrituras;
    expect((await b.prepara('llamada', PIDE)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('ya lleva') });
    expect(w.escrituras).toBe(n);
    expect(ia.escribe).toHaveBeenCalledTimes(1);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.html('/banos/')).toBe(antes);
  });
  it('al elegir otra se pone tal cual, sin gastar IA, aunque la lista llegue cortada', async () => {
    const nota = `Título exacto: ${linea(B)} || Otros: ${JSON.stringify([linea(A), linea(C)])}`;
    expect(await plan(nota)).toMatchObject({ tipo: 'cambiar', vista: [{ despues: linea(B), otras: [linea(A), linea(C)] }] });
    expect(await plan(nota.slice(0, -20))).toMatchObject({ tipo: 'cambiar', vista: [{ despues: linea(B), otras: [linea(A)] }] });
    expect(await plan(`Título exacto: ${linea({ ...B, frase: 'Te llamamos hoy mismo.' })}`)).toMatchObject({ tipo: 'manual' });
    expect(ia.escribe).not.toHaveBeenCalled();
  });
  it.each([
    ['una promesa', { ...A, frase: 'El mejor baño, garantizado.' }],
    ['un plazo', { ...A, frase: 'Te respondemos en 24 horas.' }],
    ['prisa', { ...A, titulo: 'Últimas plazas' }],
    ['una oferta', { ...A, frase: 'Pide tu descuento para el baño.' }],
    ['un botón vacío', { ...A, boton: 'Aquí' }],
    ['código', { ...A, titulo: '<b>Baños</b>' }]
  ])('no propone %s', async (_que, mala) => {
    ia.escribe.mockResolvedValue({ usd: 0.02, valor: [mala] });
    expect(await plan()).toMatchObject({ tipo: 'manual' });
    ia.escribe.mockResolvedValue({ usd: 0.02, valor: [mala, B] });
    expect(await plan()).toMatchObject({ tipo: 'cambiar', vista: [{ despues: linea(B) }] });
  });
  it('si no da con una, la persona contesta y lo que dice vale', async () => {
    const gratis = { ...A, frase: 'La primera visita es gratis.' };
    ia.escribe.mockResolvedValue({ usd: 0.02, valor: [gratis] });
    expect(await plan()).toMatchObject({ tipo: 'manual', elige: true, motivo: expect.stringContaining('Escribe a qué hay que invitar') });
    // Una indicación no es un dato: «quita lo gratis» no lo vuelve cierto.
    expect(await plan('La primera visita es gratis')).toMatchObject({ tipo: 'manual' });
    const otra = { ...gratis, titulo: 'Ven a vernos' };
    ia.escribe.mockResolvedValue({ usd: 0.02, valor: [{ ...A, frase: 'Es gratis.' }] });
    const r = await b.prepara('llamada', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'manual', payload: { elige: true } });
    ia.escribe.mockResolvedValue({ usd: 0.02, valor: [gratis, otra] });
    await corregir(b.tenantId, r.id, r.items[0].id, 'La primera visita es gratis', b.by);
    await b.hasta(r.id);
    expect((await leerItems(r.id))[0].payload).toMatchObject({ vista: [{ despues: linea(gratis), otras: [linea(otra)] }] });
    // Y al elegir la otra, sigue valiendo.
    await corregir(b.tenantId, r.id, r.items[0].id, `Título exacto: ${linea(otra)}`, b.by);
    await b.hasta(r.id);
    expect((await leerItems(r.id))[0]).toMatchObject({ status: 'preparado', payload: { vista: [{ despues: linea(otra) }] } });
  });
  it('sin a dónde llevarla, basta con decir una página de la web', async () => {
    w.paginas.get('/contacto/')!.estado = 'draft';
    w.pagina('/hablemos/', [relleno], { titulo: 'Hablemos' });
    expect(await plan()).toMatchObject({ tipo: 'manual', elige: true });
    expect(await plan('/hablemos/')).toMatchObject({ tipo: 'cambiar', espera: { destino: `${O}/hablemos/` } });
  });
  it('lo que la segunda pasada descarta o corrige no sale', async () => {
    ia.repasar.mockResolvedValue({ usd: 0.01, valor: new Map([['o1', { veredicto: 'descartar', motivo: 'no' }], ['o2', { veredicto: 'corregir', texto: 'x', motivo: 'no' }], ['o3', { veredicto: 'vale', motivo: '' }]]) });
    const p = await plan();
    expect(p).toMatchObject({ tipo: 'cambiar', vista: [{ despues: linea(C) }] });
    expect(p.tipo === 'cambiar' && p.vista[0].otras).toBeUndefined();
  });
  it('al elegir otra, el botón sigue llevando donde llevaba', async () => {
    const D = { ...B, boton: 'Llamar ahora' };
    expect(await plan(`Título exacto: ${linea(D)}`, 'Tel. 977 123 456')).toMatchObject({ espera: { destino: `${O}/contacto/` } });
    const r = await b.prepara('llamada', PIDE);
    await db.update(webRunItems).set({ payload: { ...(r.items[0].payload as object), espera: { titulo: 'x', boton: 'x', destino: 'tel:+34977123456', que: 'una llamada de teléfono' } } }).where(eq(webRunItems.id, r.items[0].id));
    await corregir(b.tenantId, r.id, r.items[0].id, `Título exacto: ${linea(B)}`, b.by);
    await b.hasta(r.id);
    expect((await leerItems(r.id))[0]).toMatchObject({ status: 'preparado', payload: { espera: { boton: B.boton, destino: 'tel:+34977123456' } } });
  });
  it('lleva a donde existe: contacto, teléfono de la ficha o nada', async () => {
    expect(await plan(null, 'Tel. 977 123 456')).toMatchObject({ espera: { destino: `${O}/contacto/` } });
    expect(await plan('mejor que llamen por teléfono', 'Tel. 977 123 456')).toMatchObject({ espera: { destino: 'tel:+34977123456' } });
    w.paginas.get('/contacto/')!.estado = 'draft';
    expect(await plan(null, 'Tel. 977 123 456')).toMatchObject({ espera: { destino: 'tel:+34977123456' } });
    ia.escribe.mockClear();
    expect(await plan()).toMatchObject({ tipo: 'manual' });
    expect(ia.escribe).not.toHaveBeenCalled();
  });
  describe('a mitad de un artículo largo', () => {
    const P = (n: number, t = 'Texto') => `${t} ${'palabra '.repeat(n)}fin.`;
    const MEDIO = { pages: [{ url: `${O}/articulo/`, medio: true }] };
    beforeEach(() => void w.pagina('/articulo/', [P(200, 'Uno'), { tipo: 'h2', html: 'Segundo' }, P(200, 'Dos'), { tipo: 'h2', html: 'Tercero' }, P(300, 'Tres'), '<a href="/contacto/">Pide cita</a>'], { titulo: 'Artículo' }));
    it('la pone antes de un apartado, aunque al final ya hubiera una; repetir no duplica y se deshace', async () => {
      const antes = w.html('/articulo/');
      const r = await b.prepara('llamada', MEDIO);
      expect(r.items[0]).toMatchObject({ status: 'preparado', payload: { espera: { medio: true }, vista: [{ contexto: expect.stringContaining('A mitad del artículo') }] } });
      expect(ia.escribe.mock.calls[0][2].donde).toMatch(/mitad/);
      expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
      const html = w.html('/articulo/');
      expect(html.indexOf(A.titulo)).toBeGreaterThan(html.indexOf('Uno'));
      expect(html.indexOf(A.titulo)).toBeLessThan(html.indexOf('Tercero'));
      expect((await b.prepara('llamada', MEDIO)).items[0].reason).toContain('ya lleva');
      expect(await b.deshace(r.id)).toBe('deshecha');
      expect(w.html('/articulo/')).toBe(antes);
    });
    it('en uno muy largo queda en la primera parte, y el diagnóstico ya no se queja', async () => {
      const partes = Array.from({ length: 10 }, (_, i) => [P(200, `Parte${i}`), { tipo: 'h2', html: `Apartado ${i}` }]).flat();
      w.pagina('/articulo/', [...partes, P(50)], { titulo: 'Artículo' });
      const r = await b.prepara('llamada', MEDIO);
      expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
      expect(tardaEnInvitar(mirarPagina(w.html('/articulo/')))).toBe(false);
      expect(vaAntes(w.html('/articulo/'), A.titulo, 'Apartado 9')).toBe(true);
      expect(vaAntes(w.html('/articulo/'), A.titulo, 'Parte0')).toBe(false);
    });
    it('nunca pone dos, aunque la primera haya quedado más abajo de la cuenta', async () => {
      w.pagina('/articulo/', [P(700), `<div class="kiju-seccion kiju-seccion-llamada"><a href="/contacto/">Pide cita</a></div>`, { tipo: 'h2', html: 'Otro' }, P(100)], { titulo: 'Artículo' });
      expect((await b.prepara('llamada', MEDIO)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('ya puso') });
      expect(ia.escribe).not.toHaveBeenCalled();
    });
    it('un botón puesto por Brain cuenta como invitación, aunque no diga contacto', () => {
      const html = `<body><p>${'palabra '.repeat(200)}</p><div class="kiju-seccion kiju-seccion-llamada"><a href="/hablemos/">Cuéntanos tu caso</a></div><p>${'palabra '.repeat(600)}</p></body>`;
      expect(tardaEnInvitar(mirarPagina(html))).toBe(false);
      expect(tardaEnInvitar(mirarPagina(html.replace('-llamada', '-tarjetas')))).toBe(true);
    });
    it('sin un hueco entre apartados, a mano', async () => {
      w.pagina('/articulo/', [P(700)], { titulo: 'Artículo' });
      expect((await b.prepara('llamada', MEDIO)).items[0]).toMatchObject({ status: 'manual' });
      expect(ia.escribe).not.toHaveBeenCalled();
    });
  });
  it('no actúa si ya lleva a contactar', async () => {
    w.pagina('/banos/', [relleno, '<a href="/contacto/">Pide presupuesto</a>']);
    expect(await plan()).toMatchObject({ tipo: 'ya' });
  });
  it('si alguien edita ese texto antes de publicar, no se toca', async () => {
    const r = await b.prepara('llamada', PIDE);
    w.paginas.get('/banos/')!.trozos[1].html = 'Otro texto.';
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.escrituras).toBe(0);
  });
});
