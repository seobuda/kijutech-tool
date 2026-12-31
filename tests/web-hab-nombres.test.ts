import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { nombreDeDestino } from '@/lib/web/habilidades/comun/destinos';
import { banco, O, relleno } from './web-hab-banco';
import { otraWebC, type WebFalsaC } from './web-runs-sim-c';

const b = banco('webhab-nombres-test');
let w: WebFalsaC;
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(async () => { w = await otraWebC(b); });
const icono = (href: string, mas = '') => `<a href="${href}"${mas}><i class="i"></i></a>`;
const PIDE = { pages: [{ url: `${O}/a/` }] };
const IG = 'https://www.instagram.com/reformas/';

describe('nombres', () => {
  it('pone nombre a los que se entienden, avisa del resto y se deshace entero', async () => {
    w.pagina('/a/', [`Síguenos ${icono(IG)} ${icono('tel:+34977123456')} ${icono('#')}`, relleno]);
    const antes = w.html('/a/');
    const r = await b.prepara('nombres', PIDE);
    expect((r.items[0].payload as { vista: { despues: string }[] }).vista.map((v) => v.despues)).toEqual(['Ver el perfil de Instagram', 'Llamar por teléfono']);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/a/')).toContain('aria-label="Ver el perfil de Instagram"');
    const n = w.escrituras;
    expect((await b.prepara('nombres', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    expect(w.escrituras).toBe(n);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(w.html('/a/')).toBe(antes);
  });
  it('en la cabecera y el pie, y en el idioma de la web', async () => {
    w.lang = 'ca-ES';
    w.pagina('/', [relleno]);
    w.plantillas = [{ id: 'pie', zona: 'pie', trozos: [{ tipo: 'p', html: icono('mailto:hola@ejemplo.test') + icono(IG, ' data-divi="1"') }] }];
    const r = await b.prepara('nombres', { url: `${O}/`, plantilla: true });
    // El módulo que no lo guarda no tumba al otro.
    expect(r.items[0]).toMatchObject({ doubtful: true });
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(w.html('/')).toContain('aria-label="Enviar un correu"');
  });
  it('no toca el que ya tiene nombre ni adivina entre dos iguales', async () => {
    w.pagina('/a/', [icono(IG, ' aria-label="Instagram"'), relleno]);
    expect((await b.prepara('nombres', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    w.pagina('/a/', [icono(IG, ' aria-label="Instagram"') + icono(IG), relleno]);
    expect((await b.prepara('nombres', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    expect(w.escrituras).toBe(0);
  });
  it('si alguien cambia el enlace antes de publicar, no se toca', async () => {
    w.pagina('/a/', [icono(IG), relleno]);
    const r = await b.prepara('nombres', PIDE);
    w.paginas.get('/a/')!.trozos[0].html = icono('https://www.instagram.com/otro/');
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'falta' });
    expect(w.escrituras).toBe(0);
  });
  it.each([
    ['https://www.facebook.com/sharer/sharer.php?u=x', 'Compartir en Facebook'],
    ['https://www.facebook.com/reformas', 'Ver el perfil de Facebook'],
    ['https://www.instagram.com/p/abc/', null],
    ['https://www.youtube.com/watch?v=1', null],
    ['https://wa.me/34600111222', 'Escribir por WhatsApp'],
    ['https://wa.me/?text=hola', 'Compartir en WhatsApp'],
    [`${O}/`, 'Ir al inicio'],
    [`${O}/#`, null],
    [`${O}/carrito/`, 'Ver el carrito'],
    [`${O}/?s=`, 'Buscar'],
    [`${O}/servicios/`, null],
    ['https://otra.test/', null]
  ])('%s → %s', (url, nombre) => expect(nombreDeDestino(url, O, 'es')).toBe(nombre));
});
