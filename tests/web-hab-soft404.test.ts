import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { banco, O, relleno } from './web-hab-banco';

const b = banco('webhab-soft404-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const PIDE = { pages: [{ url: `${O}/reformas-banos-antigua/` }] };
import { corregir } from '@/lib/web/runs/motor';

const VIEJA = '/reformas-banos-antigua/';
const monta = (destino = true) => {
  b.web.pagina(VIEJA, [{ tipo: 'h1', html: 'Página no encontrada' }, 'Vaya.'], { titulo: 'Reformas de baños' });
  if (destino) b.web.pagina('/reformas-banos/', [relleno], { titulo: 'Reformas de baños' });
  b.web.pagina('/contacto/', [relleno], { titulo: 'Contacto' });
};
describe('soft404', () => {
  it('propone llevarla a la más parecida, no toca nada sin permiso y se deshace', async () => {
    monta();
    const antes = b.web.html(VIEJA);
    const r = await b.prepara('soft404', PIDE);
    expect(r).toMatchObject({ estado: 'lista', items: [{ status: 'preparado', doubtful: true }] });
    expect(b.web.escrituras).toBe(0);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.redir.get(VIEJA)).toBe(`${O}/reformas-banos/`);
    expect(b.web.paginas.get(VIEJA)!.estado).toBe('draft');
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.redir.size).toBe(0);
    expect(b.web.html(VIEJA)).toBe(antes);
    expect(b.web.paginas.get(VIEJA)!.estado).toBe('publish');
  });
  it('sin una parecida pregunta, y «retirar» la pasa a borrador', async () => {
    monta(false);
    const r = await b.prepara('soft404', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'manual', payload: { elige: true } });
    await corregir(b.tenantId, r.id, r.items[0].id, 'retirar', b.by, b.deps());
    expect((await b.hasta(r.id)).status).toBe('lista');
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.paginas.get(VIEJA)!.estado).toBe('draft');
    expect(b.web.redir.size).toBe(0);
  });
  it('una página con contenido no se toca, ni aunque se complete después de prepararla', async () => {
    monta();
    const r = await b.prepara('soft404', PIDE);
    b.web.paginas.get(VIEJA)!.trozos = [{ tipo: 'h1', html: 'Reformas de baños' }, { tipo: 'p', html: relleno }];
    await b.aprueba(r.id);
    expect(b.web.redir.size).toBe(0);
    expect(b.web.paginas.get(VIEJA)!.estado).toBe('publish');
    await b.otraWeb();
    b.web.pagina(VIEJA, [relleno]);
    expect((await b.prepara('soft404', PIDE)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('contenido') });
  });
});
