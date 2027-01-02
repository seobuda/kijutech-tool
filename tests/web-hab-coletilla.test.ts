// Acortar de una vez el final de todos los títulos: qué plantillas se tocan, cuándo no, y que todo vuelve.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { ejecutorDe } from '@/lib/seo/tareas/ejecutor';
import { encargoDeWeb } from '@/lib/seo/tareas/web-brain';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-coletilla-test');
const NOMBRE = 'Revista de Belleza & Cuidado | Muy';
const pon = (path: string, tipo: string, titulo: string) => { b.web.pagina(path, [relleno]); b.web.paginas.get(path)!.titulo = titulo; b.web.titulos!.de[path] = tipo; };
const pide = (pages = ['/uno/', '/dos/'], marca = 'Muy') => b.prepara('coletilla', { marca, pages: pages.map((p) => ({ url: O + p })) });
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => {
  await b.otraWeb();
  await db.update(webSites).set({ env: { capacidades: ['copia.crear', 'seo.plantilla'] } }).where(eq(webSites.id, b.site.id));
  b.web.titulos = { nombre: NOMBRE, tipos: { post: '[t] - [nombre]', page: '[t] - [nombre]', product: '[t] - [nombre]', home: '[nombre] - Lema' }, de: {} };
  pon('/', 'home', 'Inicio');
  pon('/uno/', 'post', 'Uno');
  pon('/dos/', 'page', 'Dos');
});

describe('coletilla', () => {
  it('cambia las plantillas de esos tipos, se ve, y se deshace entero', async () => {
    const r = await pide();
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado', payload: { vista: [{ antes: `Uno - ${NOMBRE}`, despues: 'Uno - Muy', contexto: expect.stringContaining('las entradas y las páginas') }] } }] });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.titulos!.tipos).toMatchObject({ post: '[t] - Muy', page: '[t] - Muy', product: '[t] - [nombre]' });
    expect(b.web.html('/dos/')).toContain('<title>Dos - Muy</title>');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.titulos!.tipos).toMatchObject({ post: '[t] - [nombre]', page: '[t] - [nombre]' });
  });
  it('si la portada usa la plantilla de las páginas, esa no se toca', async () => {
    b.web.titulos!.de['/'] = 'page';
    const r = await pide();
    expect(r.items[0]).toMatchObject({ payload: { vista: [{ contexto: expect.stringContaining('Las páginas no cambian') }] } });
    await b.aprueba(r.id);
    expect(b.web.titulos!.tipos).toMatchObject({ post: '[t] - Muy', page: '[t] - [nombre]' });
    expect((await pide(['/dos/'])).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('portada') });
  });
  it('sin el nombre de la web en la plantilla, con otra marca o sin plugin, lo mira una persona', async () => {
    expect((await pide(undefined, 'Otra')).items[0]).toMatchObject({ status: 'manual' });
    b.web.titulos!.tipos.post = `[t] - ${NOMBRE}`;
    expect((await pide()).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('a mano') });
    b.web.titulos!.tipos = { post: '[t] - Muy', page: '[t] - Muy' };
    expect((await pide()).items[0]).toMatchObject({ status: 'comprobado', payload: { ya: true } });
    b.web.titulos!.tipos.page = '[t] - [nombre]';
    expect((await pide()).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('otras siguen') });
    b.web.titulos!.tipos.page = '[t] - Muy';
    b.web.titulos!.tipos.post = '[t]';
    expect((await pide()).items[0]).toMatchObject({ status: 'manual' });
    b.web.titulos = null;
    expect((await pide()).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('plugin de SEO') });
  });
  it('con la plantilla ya bien, remata las páginas con su propio título, y vuelve', async () => {
    b.web.titulos!.tipos = { post: '[t] - Muy', page: '[t] - Muy' };
    // Sin tipo en el simulador: su título está escrito en la propia página.
    b.web.pagina('/suya/', [relleno]);
    b.web.paginas.get('/suya/')!.titulo = `¡Suya! - ${NOMBRE}`;
    for (const pages of [['/uno/', '/suya/'], ['/suya/', '/uno/']]) {
      const r = await pide(pages);
      expect(r.items[0]).toMatchObject({ status: 'preparado', payload: { vista: [{ etiqueta: '/suya/', antes: `¡Suya! - ${NOMBRE}`, despues: '¡Suya! - Muy', contexto: expect.stringContaining('propio título') }] } });
      expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
      expect(b.web.html('/suya/')).toContain('<title>¡Suya! - Muy</title>');
      expect(b.web.html('/uno/')).toContain('<title>Uno - Muy</title>');
      expect(await b.deshace(r.id)).toBe('deshecha');
      expect(b.web.html('/suya/')).toContain(NOMBRE);
    }
  });
  it('al rematar no toca la portada, ni va página a página si la plantilla lleva el nombre tecleado', async () => {
    b.web.titulos!.tipos = { post: '[t] - Muy', page: '[t] - Muy' };
    b.web.titulos!.de['/'] = '';
    b.web.paginas.get('/')!.titulo = `Servicios - ${NOMBRE}`;
    expect((await pide(['/uno/', '/'])).items[0]).toMatchObject({ status: 'comprobado', payload: { ya: true } });
    b.web.titulos!.tipos.post = `[t] - ${NOMBRE}`;
    expect((await pide(['/uno/'])).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('a mano') });
  });
  it('la tarea lleva la marca y las páginas que se arreglan con ella', () => {
    expect(ejecutorDe('plan', 'coletilla_titulos')).toMatchObject({ quien: 'brain', receta: 'coletilla' });
    const hs = Array.from({ length: 6 }, (_, i) => ({ kind: 'seo.title_long', url: `${O}/${i}/`, evidence: { title: `Un tema cualquiera ${i} - Revista de Belleza y Cuidado Personal | Muy` } }));
    expect(encargoDeWeb('coletilla', hs)).toMatchObject({ paginas: 6, input: { marca: 'Muy', pages: expect.arrayContaining([{ url: `${O}/0/` }]) } });
    expect(encargoDeWeb('coletilla', hs.slice(0, 2))).toBeNull();
    // Tras volver a auditar, solo queda la que sigue mal.
    const resto = (n: number) => hs.map((h, i) => ({ ...h, status: i < n ? 'abierto' : 'resuelto' }));
    expect(encargoDeWeb('coletilla', resto(1))).toEqual({ paginas: 1, input: { marca: 'Muy', pages: [{ url: `${O}/0/` }] } });
    expect(encargoDeWeb('coletilla', resto(0))).toBeNull();
  });
});
