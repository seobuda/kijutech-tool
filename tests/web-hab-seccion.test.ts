import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { banco, O, relleno, todoVale } from './web-hab-banco';
import { ctxDe, receta } from './web-hab-plan';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const ia = vi.hoisted(() => ({ escribe: vi.fn(), repasar: vi.fn() }));
vi.mock('@/lib/web/runs/ia', () => ({ escribirSeccion: ia.escribe, repasar: ia.repasar }));
const b = banco('webhab-seccion-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
const e = (titulo: string, texto: string) => ({ titulo, texto });
const A = { tipo: 'pasos', titulo: 'Así reformamos tu baño', texto: 'Tres pasos y un solo equipo.', elementos: [e('Visita', 'Vamos a ver el baño y tomamos medidas.'), e('Obra', 'Hacemos la fontanería y el alicatado.')] };
const B = { tipo: 'tarjetas', titulo: 'Qué incluye la reforma', texto: '', elementos: [e('Fontanería', 'Cambiamos las tuberías del baño.'), e('Alicatado', 'Ponemos los azulejos & las juntas.')] };
const C = { tipo: 'preguntas', titulo: 'Dudas sobre la reforma', texto: 'Lo que más nos preguntan.', elementos: [e('¿Hacéis la fontanería?', 'Sí, también la fontanería.'), e('¿Venís a medir?', 'Sí, antes de empezar.')] };
const LA = 'Pasos · Así reformamos tu baño · Tres pasos y un solo equipo. · Visita: Vamos a ver el baño y tomamos medidas. · Obra: Hacemos la fontanería y el alicatado.';
const LB = 'Tarjetas · Qué incluye la reforma · Fontanería: Cambiamos las tuberías del baño. · Alicatado: Ponemos los azulejos & las juntas.';
const LC = 'Preguntas · Dudas sobre la reforma · Lo que más nos preguntan. · ¿Hacéis la fontanería? Sí, también la fontanería. · ¿Venís a medir? Sí, antes de empezar.';
const PIDE = { pages: [{ url: `${O}/banos/`, encargo: 'Explicar cómo se hace la reforma' }] };
const da = (...opciones: unknown[]) => ia.escribe.mockResolvedValue({ usd: 0.02, valor: { opciones } });
beforeEach(async () => {
  w = await otraWebC(b);
  w.pagina('/banos/', [relleno, 'Reformamos baños completos.'], { titulo: 'Baños' });
  ia.escribe.mockReset();
  da(A, B, C);
  ia.repasar.mockReset().mockImplementation(todoVale);
});
const plan = (nota: string | null = null, input: Record<string, unknown> = PIDE, conocido = '') => receta('seccion').planificar(ctxDe(w, { nota, conocido }), receta('seccion').entradas(input)[0]);

describe('seccion', () => {
  it('propone tres, pone la primera al final y deshacer deja todo idéntico', async () => {
    const antes = w.html('/banos/');
    const r = await b.prepara('seccion', PIDE);
    expect((r.items[0].payload as { vista: unknown[] }).vista).toMatchObject([{ despues: LA, otras: [LB, LC] }]);
    expect(w.html('/banos/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.paginas.get('/banos/')!.trozos.at(-1)!.html).toContain('<h3>Visita</h3>');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.html('/banos/')).toBe(antes);
  });
  it('al elegir otra llega entera, sin gastar IA, y se puede volver atrás', async () => {
    const p = await plan(`Título exacto: ${LC} || Otros: ${JSON.stringify([LA])}`);
    expect(p).toMatchObject({ tipo: 'cambiar', vista: [{ despues: LC, otras: [LA] }], peticiones: [{ ops: [{ seccion: { tipo: 'preguntas', titulo: C.titulo, elementos: C.elementos } }] }] });
    expect(await plan(`Título exacto: ${LB}`)).toMatchObject({ peticiones: [{ ops: [{ seccion: { tipo: 'tarjetas', elementos: [B.elementos[0], { texto: 'Ponemos los azulejos &amp; las juntas.' }] } }] }] });
    expect(await plan('Título exacto: Pasos · Así reformamos · Visita: Vamos a')).toMatchObject({ tipo: 'manual' });
    expect(ia.escribe).not.toHaveBeenCalled();
  });
  it('la elegida con el motor de verdad, aunque la indicación se corte', async () => {
    const { corregir } = await import('@/lib/web/runs/motor');
    const r = await b.prepara('seccion', PIDE);
    await corregir(b.tenantId, r.id, r.items[0].id, `Título exacto: ${LB} || Otros: ${JSON.stringify([LA, LC])}`, b.by, b.deps());
    await b.hasta(r.id);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.paginas.get('/banos/')!.trozos.at(-1)!.html).toContain(B.titulo);
  });
  it.each([
    ['una cifra', 'Hemos hecho 300 baños.'],
    ['años con letras', 'Llevamos veinte años en esto.'],
    ['un cliente', 'Trabajamos para Hoteles Marina y otros.'],
    ['un sello', 'Somos instaladores certificados.'],
    ['una prisa', 'Empezamos hoy mismo.'],
    ['código', 'Mira <b>esto</b>.'],
    ['una frase sin fin', 'Vamos a tu casa y medimos'],
    ['una frase larguísima', `${'muy '.repeat(26)}bien.`]
  ])('no propone %s', async (_que, texto) => {
    const mala = { ...B, elementos: [B.elementos[0], e('Más', texto)] };
    da(mala);
    expect(await plan()).toMatchObject({ tipo: 'manual' });
    da(mala, C);
    expect(await plan()).toMatchObject({ tipo: 'cambiar', vista: [{ despues: LC }] });
  });
  it('un dato que dice quien revisa sí vale; el del encargo no', async () => {
    da({ ...B, elementos: [B.elementos[0], e('Garantía', 'Cubrimos la obra 5 meses.')] });
    expect(await plan('Cuenta que cubrimos 5 meses y la garantía')).toMatchObject({ tipo: 'cambiar' });
    expect(await plan(null, { pages: [{ url: `${O}/banos/`, encargo: 'Cubrimos 5 meses, con garantía' }] })).toMatchObject({ tipo: 'manual', elige: true, motivo: expect.stringContaining('Escribe qué tiene que contar') });
  });
  it('la segunda pasada descarta o corrige, y lo corregido vuelve a comprobarse', async () => {
    ia.repasar.mockResolvedValue({ usd: 0.01, valor: new Map([['o1', { veredicto: 'descartar', motivo: 'no' }], ['o2', { veredicto: 'corregir', texto: LB.replace('del baño', 'viejas'), motivo: 'x' }], ['o3', { veredicto: 'corregir', texto: `${LC} · Más: 40 obras.`, motivo: 'x' }]]) });
    const p = await plan();
    expect(p).toMatchObject({ tipo: 'cambiar', vista: [{ despues: LB.replace('del baño', 'viejas') }] });
    expect(p.tipo === 'cambiar' && p.vista[0].otras).toBeUndefined();
  });
  it('no actúa si sobra, si faltan datos o si nadie dice qué contar', async () => {
    expect(await plan(null, { pages: [{ url: `${O}/banos/` }] })).toMatchObject({ tipo: 'manual', elige: true });
    expect(ia.escribe).not.toHaveBeenCalled();
    ia.escribe.mockResolvedValue({ usd: 0, valor: { sobra: true } });
    expect(await plan()).toMatchObject({ tipo: 'omitir' });
    ia.escribe.mockResolvedValue({ usd: 0, valor: { faltan: ['los plazos'] } });
    expect(await plan()).toMatchObject({ tipo: 'manual', elige: true, motivo: expect.stringContaining('los plazos') });
  });
  it('si alguien edita ese texto antes de publicar, no se toca', async () => {
    const r = await b.prepara('seccion', PIDE);
    w.paginas.get('/banos/')!.trozos[1].html = 'Otro texto.';
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.escrituras).toBe(0);
  });
});
