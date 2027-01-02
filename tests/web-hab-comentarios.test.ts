// El H1 «N comentarios» que pone el tema: una vez para toda la web, cuándo no, y que vuelve.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { esRotuloComentarios } from '@/lib/core/h1';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { ejecutorDe } from '@/lib/seo/tareas/ejecutor';
import { encargoDeWeb } from '@/lib/seo/tareas/web-brain';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-comentarios-test');
const pide = () => b.prepara('comentarios', { pages: [{ url: `${O}/uno/` }, { url: `${O}/dos/` }] });
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => {
  await b.otraWeb();
  await db.update(webSites).set({ env: { capacidades: ['copia.crear', 'comentarios.titulo'] } }).where(eq(webSites.id, b.site.id));
  b.web.pagina('/', [relleno]);
  b.web.pagina('/uno/', [{ tipo: 'h1', html: 'Uno' }, relleno]);
  b.web.pagina('/dos/', [{ tipo: 'h1', html: 'Dos' }, relleno]);
  b.web.rotulo = '1 Comentario';
});

describe('comentarios', () => {
  it('se cambia una vez, se ve en todas y se deshace', async () => {
    const r = await pide();
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado', payload: { vista: [{ antes: 'H1: 1 Comentario', despues: 'H2: 1 Comentario' }] } }] });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/dos/')).toContain('<h2 id="comments">');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/dos/')).toContain('<h1 id="comments">');
  });
  it('no toca nada si no hace falta o si dejaría la página sin H1', async () => {
    b.web.rotulo = null;
    expect((await pide()).items[0]).toMatchObject({ payload: { ya: true } });
    b.web.rotulo = '3 comentarios';
    b.web.pagina('/uno/', [relleno]);
    expect((await pide()).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining('sin ningún H1') });
  });
  it('reconoce el rótulo y no confunde un titular', () => {
    for (const t of ['0 comentarios', '1 Comentario', ' 12  Comentarios ', 'Un comentario', 'Una respuesta a «Uno»', 'Sin comentarios', 'No Comments', '2 respuestas a «Uno»']) expect(esRotuloComentarios(t), t).toBe(true);
    for (const t of ['Cómo responder comentarios en Instagram', 'Comentarios de texto: guía', '10 respuestas que buscas', 'Respuestas a tus dudas sobre tintes', 'Uno']) expect(esRotuloComentarios(t), t).toBe(false);
  });
  it('la tarea la hace Brain', () => {
    expect(ejecutorDe('plan', 'h1_comentarios')).toMatchObject({ quien: 'brain', receta: 'comentarios' });
    const h = (i: number, h1: string[]) => ({ kind: 'seo.h1_multiple', url: `${O}/${i}/`, evidence: { h1 } });
    expect(encargoDeWeb('comentarios', [h(1, ['A', '0 comentarios']), h(2, ['A', 'B'])])).toEqual({ input: { pages: [{ url: `${O}/1/` }] }, paginas: 1 });
    expect(encargoDeWeb('comentarios', [h(2, ['A', 'B'])])).toBeNull();
  });
});
