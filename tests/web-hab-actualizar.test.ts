import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { delicado, salto, sePasa } from '@/lib/web/habilidades/mantenimiento/actualizar/habilidad';
import { banco, O, relleno } from './web-hab-banco';
import { receta } from './web-hab-plan';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-actualizar-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
const p = (archivo: string, nombre: string, version: string, disponible: string | null) => ({ archivo, nombre, version, disponible });
beforeEach(async () => {
  w = await otraWebC(b);
  w.pagina('/', [relleno]);
  w.plugins = [p('grande/g.php', 'Grande', '1.9', '2.0'), p('menor/m.php', 'Menor', '3.1', '3.2'), p('parche/p.php', 'Parche', '5.0.1', '5.0.2'), p('woocommerce/woocommerce.php', 'WooCommerce', '9.1.0', '9.1.1')];
});
const PIDE = () => ({ url: `${O}/`, plugins: w.plugins.map((x) => ({ archivo: x.archivo, nombre: x.nombre, tiene: x.version, hay: x.disponible })) });
const uno = (i: number) => ({ url: `${O}/`, plugins: [PIDE().plugins[i]] });

describe('actualizar', () => {
  it('de uno en uno, los pequeños primero; los grandes y los de la tienda, a mano', async () => {
    const r = await b.prepara('actualizar', PIDE());
    expect(r.items.map((i) => [i.label, i.status])).toEqual([['Parche', 'preparado'], ['WooCommerce', 'manual'], ['Menor', 'preparado'], ['Grande', 'manual']]);
    expect((await b.aprueba(r.id)).items.filter((i) => i.status === 'comprobado')).toHaveLength(2);
    expect(w.copias).toEqual([0]);
    expect(w.plugins.map((x) => x.version)).toEqual(['1.9', '3.2', '5.0.2', '9.1.0']);
    const n = w.escrituras;
    expect((await b.prepara('actualizar', { url: `${O}/`, plugins: [{ nombre: 'Parche', tiene: '5.0.1', hay: '5.0.2' }] })).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.escrituras).toBe(n);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.plugins.map((x) => x.version)).toEqual(['1.9', '3.1', '5.0.1', '9.1.0']);
  });
  it('con un fallo de seguridad va el primero; sin versión nueva, lo decide una persona', async () => {
    const pide = PIDE();
    Object.assign(pide.plugins[1], { fallo: true, arregla: '3.2' });
    expect((await b.prepara('actualizar', pide)).items.map((i) => i.label)[0]).toBe('Menor');
    expect(JSON.stringify((await b.prepara('actualizar', { url: pide.url, plugins: [pide.plugins[1]] })).items[0].payload)).toContain('La versión nueva lo arregla');
    w.plugins[1].disponible = null;
    const sin = { url: pide.url, plugins: [pide.plugins[1]] };
    const i = (await b.prepara('actualizar', sin)).items[0];
    expect(i).toMatchObject({ status: 'manual' });
    expect(JSON.stringify(i)).toContain('no ofrece otra versión');
    // Cuatro números cuentan, y sin saber cuál lo arregla solo vale la versión que se miró.
    const con = (version: string, mas: object) => { w.plugins[1].version = version; return b.prepara('actualizar', { url: pide.url, plugins: [{ ...pide.plugins[1], ...mas }] }); };
    expect((await con('3.20.0.1', { arregla: '3.20.0.2' })).items[0]).toMatchObject({ status: 'manual' });
    expect((await con('3.1', { arregla: null, tiene: '3.1' })).items[0]).toMatchObject({ status: 'manual' });
    expect((await con('3.5', { arregla: null, tiene: '3.1' })).items[0]).toMatchObject({ status: 'comprobado' });
    w.plugins[1].version = '3.2';
    expect((await b.prepara('actualizar', sin)).items[0]).toMatchObject({ status: 'comprobado' });
  });
  it('si WordPress no deja, a mano; si ya no está, nada', async () => {
    Object.assign(w.plugins[2], { bloqueado: true });
    expect((await b.prepara('actualizar', uno(2))).items[0]).toMatchObject({ status: 'manual' });
    const pide = uno(1);
    w.plugins = [];
    expect((await b.prepara('actualizar', pide)).items[0]).toMatchObject({ status: 'omitido' });
    expect(w.escrituras).toBe(0);
  });
  it('si pide un PHP o un WordPress más nuevos, lo dice', async () => {
    Object.assign(w.plugins[2], { php_requerido: '99.1' });
    const i = (await b.prepara('actualizar', uno(2))).items[0];
    expect(i).toMatchObject({ status: 'manual' });
    expect(JSON.stringify(i)).toContain('pide PHP 99.1');
    expect([sePasa('8.3', '8.2.30'), sePasa('7.4', '8.0'), sePasa('8.0', '8.0.30'), sePasa('7.2', '7.2'), sePasa(null, '8'), sePasa('8', undefined)]).toEqual([true, false, false, false, false, false]);
  });
  it('si alguien lo actualiza antes, no se toca', async () => {
    const r = await b.prepara('actualizar', uno(1));
    Object.assign(w.plugins[1], { version: '3.1.5' });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.plugins[1].version).toBe('3.1.5');
  });
  it('sin una dirección con la que comprobarlo no empieza', () => expect(receta('actualizar').entradas({ plugins: [{ nombre: 'X', tiene: '1', hay: '2' }] })).toEqual([]));
  it('mide los saltos y reconoce los delicados', () => {
    expect([salto('1.2.3', '1.2.4'), salto('1.2', '1.3'), salto('1.2', '2.0'), salto('beta', '2.0')]).toEqual(['parche', 'menor', 'mayor', 'mayor']);
    for (const nombre of ['Elementor Pro', 'Pasarela Redsys', 'WPML', 'Bookly', 'KijuTech Connector']) expect(delicado({ nombre }), nombre).toBeTruthy();
    for (const nombre of ['Rank Math SEO', 'Contact Form 7', 'Smash Balloon Facebook Feed']) expect(delicado({ nombre }), nombre).toBeNull();
  });
});
