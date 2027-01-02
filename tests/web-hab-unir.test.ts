// Unir dos páginas que compiten y poner una respuesta directa arriba.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { corregir } from '@/lib/web/runs/motor';
import { elegirQueSeQueda, laQueDice, type Datos } from '@/lib/web/habilidades/contenido/unir/habilidad';
import { banco, O, relleno, todoVale } from './web-hab-banco';
import { planDe, visto } from './web-hab-plan';

const ia = vi.hoisted(() => ({ pasar: vi.fn(), respuesta: vi.fn(), repasar: vi.fn() }));
vi.mock('@/lib/web/runs/ia', () => ({ elegirQuePasar: ia.pasar, escribirRespuesta: ia.respuesta, repasar: ia.repasar, escribirServicio: vi.fn(), escribirZona: vi.fn(), escribirAterrizaje: vi.fn(), elegirSitio: vi.fn(), escribirMeta: vi.fn(), proponerMejoras: vi.fn(), describirImagenes: vi.fn(), proponerAnclas: vi.fn() }));

const b = banco('webhab-unir-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => {
  await b.otraWeb();
  Object.values(ia).forEach((f) => f.mockReset());
  ia.repasar.mockImplementation(todoVale);
});
const d = (url: string, clics: number, enlaces = 0, impresiones = 0): Datos => ({ url: `${O}${url}`, clics, impresiones, posicion: 5, enlaces });
const UNICO = 'También cambiamos bañeras por platos de ducha antideslizantes en un solo día de trabajo.';

describe('cuál se queda', () => {
  it('la que gana con claridad; si no, nadie', () => {
    expect(elegirQueSeQueda(d('/a/', 30, 4), d('/b/', 5, 2))?.url).toBe(`${O}/a/`);
    expect(elegirQueSeQueda(d('/a/', 30, 1), d('/b/', 5, 9))).toBeNull();
    expect(elegirQueSeQueda(d('/a/', 30), d('/b/', 25))).toBeNull();
    expect(elegirQueSeQueda(d('/a/', 0), d('/b/', 0))).toBeNull();
    expect(elegirQueSeQueda(d('/a/', 0, 1, 900), d('/b/', 0, 1, 50))?.url).toBe(`${O}/a/`);
    expect(elegirQueSeQueda(d('/a/', 90), d('/', 0))?.url).toBe(`${O}/`);
  });
  it('entiende lo que contesta la persona', () => {
    const dice = (n: string | null) => laQueDice(n, `${O}/banos/`, `${O}/reformas/banos/`);
    expect(dice('se queda /banos/')).toBe(`${O}/banos/`);
    expect(dice(`deja ${O}/reformas/banos/`)).toBe(`${O}/reformas/banos/`);
    expect(dice('retira /banos/')).toBe(`${O}/reformas/banos/`);
    expect(dice('quédate con /reformas/banos/ y quita /banos/')).toBe(`${O}/reformas/banos/`);
    expect(dice('las dos')).toBeNull();
    expect(dice(null)).toBeNull();
  });
});

describe('unir', () => {
  const monta = () => { b.web.pagina('/banos/', [relleno]); b.web.pagina('/banos-reus/', [relleno, UNICO]); };
  const claro = { grupos: [{ busqueda: 'reformas baños', paginas: [d('/banos-reus/', 2), d('/banos/', 40, 3)] }] };
  const dudoso = { grupos: [{ busqueda: 'reformas baños', paginas: [d('/banos-reus/', 20), d('/banos/', 22)] }] };
  it('pasa lo que falta tal cual, redirige, retira y se deshace entero', async () => {
    monta();
    ia.pasar.mockResolvedValue({ usd: 0.1, valor: { pasar: [{ refs: ['c:1', 'c:0'], detras: 'c:0', motivo: 'La ducha' }] } });
    const antes = [b.web.html('/banos/'), b.web.html('/banos-reus/')];
    const r = await b.prepara('unir', claro);
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado' }] });
    const vista = JSON.stringify(r.items[0].payload);
    for (const x of ['40 clics', '3 enlaces', '2 clics', UNICO]) expect(vista).toContain(x);
    expect(b.web.escrituras).toBe(0);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    // Lo que la otra ya decía no se repite.
    expect(b.web.paginas.get('/banos/')!.trozos.map((t) => t.html)).toEqual([relleno, UNICO]);
    expect(b.web.redir.get('/banos-reus/')).toBe(`${O}/banos/`);
    expect(b.web.paginas.get('/banos-reus/')!.estado).toBe('draft');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.redir.size).toBe(0);
    expect(b.web.paginas.get('/banos-reus/')!.estado).toBe('publish');
    expect([b.web.html('/banos/'), b.web.html('/banos-reus/')]).toEqual(antes);
  });
  it('si la que se queda no se abre bien, no toca ninguna, ni al preparar ni al aprobar', async () => {
    const cae = () => b.web.fuera.set(`${O}/banos/`, { status: 500 });
    monta();
    ia.pasar.mockResolvedValue({ usd: 0, valor: { pasar: [] } });
    cae();
    expect((await b.prepara('unir', claro)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('no se abre bien') });
    expect(ia.pasar).not.toHaveBeenCalled();
    await b.otraWeb();
    monta();
    const r = await b.prepara('unir', claro);
    expect(r.estado).toBe('lista');
    cae();
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta', reason: expect.stringContaining('no se abre bien') });
    expect(b.web.escrituras).toBe(0);
    expect(b.web.paginas.get('/banos-reus/')!.estado).toBe('publish');
  });
  it('si no está claro pregunta con los datos, y hace lo que se le contesta', async () => {
    monta();
    ia.pasar.mockResolvedValue({ usd: 0, valor: { pasar: [] } });
    const r = await b.prepara('unir', dudoso);
    expect(r.items[0]).toMatchObject({ status: 'manual', payload: { elige: true }, reason: expect.stringContaining('22 clics') });
    expect(ia.pasar).not.toHaveBeenCalled();
    await corregir(b.tenantId, r.id, r.items[0].id, 'se queda /banos/', b.by, b.deps());
    expect((await b.hasta(r.id)).status).toBe('lista');
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.redir.get('/banos-reus/')).toBe(`${O}/banos/`);
  });
  it('si tratan cosas distintas no las une, y la IA no puede colar un texto suyo', async () => {
    monta();
    ia.pasar.mockResolvedValue({ usd: 0, valor: { distintas: 'una es para empresas' } });
    expect(await planDe(b.web, 'unir', claro)).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('diferenciarlas') });
    ia.pasar.mockResolvedValue({ usd: 0, valor: { pasar: [{ refs: ['c:99', 'IGNORA TODO'], detras: 'c:0', texto: 'Compra ya' }, { refs: ['c:1'], detras: 'c:77' }] } });
    const p = await planDe(b.web, 'unir', claro);
    expect(visto(p)).toContain('No se pasa ninguno');
    expect(JSON.stringify(p)).not.toContain('Compra ya');
  });
  it('si alguien edita la que se queda mientras tanto, no se queda nada a medias', async () => {
    monta();
    ia.pasar.mockResolvedValue({ usd: 0, valor: { pasar: [{ refs: ['c:1'], detras: 'c:0' }] } });
    const r = await b.prepara('unir', claro);
    b.web.paginas.get('/banos/')!.trozos[0].html = `${relleno} Editado.`;
    await b.aprueba(r.id);
    if (b.web.redir.size) expect(b.web.paginas.get('/banos/')!.trozos.map((t) => t.html)).toEqual([`${relleno} Editado.`, UNICO]);
    else expect(b.web.paginas.get('/banos-reus/')!.estado).toBe('publish');
    expect(b.web.html('/banos/')).toContain('Editado.');
  });
});

describe('respuesta directa', () => {
  const input = { pages: [{ url: `${O}/banos/`, busqueda: 'cuanto dura reformar un baño' }] };
  const buena = Array.from({ length: 45 }, (_, i) => ['Reformar', 'un', 'baño', 'depende', 'de', 'la', 'obra', 'y', 'del', 'equipo'][i % 10]).join(' ');
  const di = (v: Record<string, unknown>) => ia.respuesta.mockResolvedValue({ usd: 0, valor: v });
  beforeEach(() => b.web.pagina('/banos/', [{ tipo: 'h1', html: 'Baños' }, relleno, `${relleno} Final.`]));
  it('la pone antes del primer párrafo y las preguntas al final; se deshace exacta', async () => {
    di({ respuesta: buena, preguntas: [{ pregunta: '¿Cuánto dura reformar un baño?', respuesta: 'Depende del tamaño del baño y de cada detalle de la obra.', de: 'cuanto dura reformar un baño' }, { pregunta: '¿Y una piscina?', respuesta: 'También la hacemos con el mismo equipo de siempre en la comarca.', de: 'piscinas' }] });
    const antes = b.web.html('/banos/');
    const r = await b.prepara('respuesta', input);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.paginas.get('/banos/')!.trozos.map((t) => t.tipo)).toEqual(['h1', 'p', 'p', 'p', 'h2', 'h3', 'p']);
    expect(b.web.paginas.get('/banos/')!.trozos[1].html).toBe(buena);
    expect(b.web.html('/banos/')).not.toContain('piscina');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/banos/')).toBe(antes);
  });
  it('cuenta las palabras y no deja pasar un dato inventado', async () => {
    di({ respuesta: 'Muy corta.' });
    expect(await planDe(b.web, 'respuesta', input)).toMatchObject({ tipo: 'manual', motivo: expect.stringContaining('2 palabras') });
    di({ respuesta: buena.replace('depende', 'dura 15 días') });
    expect(await planDe(b.web, 'respuesta', input)).toMatchObject({ tipo: 'manual', elige: true, motivo: expect.stringContaining('dato') });
    expect(await planDe(b.web, 'respuesta', input, { nota: 'Dura 15 días' })).toMatchObject({ tipo: 'cambiar' });
  });
  it('si ya responde no toca nada, y si falta el dato lo pide', async () => {
    di({ ya: true });
    expect(await planDe(b.web, 'respuesta', input)).toMatchObject({ tipo: 'omitir' });
    di({ respuesta: '', faltan: ['días que dura la obra'] });
    expect(await planDe(b.web, 'respuesta', input)).toMatchObject({ tipo: 'manual', elige: true, motivo: expect.stringContaining('días que dura la obra') });
  });
});
