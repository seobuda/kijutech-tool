import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mirarPagina } from '@/lib/web/diagnostico/reglas';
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
  describe('el logotipo', () => {
    const SITIO = '<meta property="og:site_name" content="Reformas &amp; Cía">';
    const monta = (pie = '') => {
      w.pagina('/', [relleno + SITIO]);
      w.fotos = [{ id: 7, src: `${O}/logo.png`, alt: '' }];
      w.plantillas = [{ id: 'cab', zona: 'cabecera', trozos: [{ tipo: 'div', html: `<a href="${O}" data-divi="1"><img data-foto="7"></a>` }] }, { id: 'pie', zona: 'pie', trozos: [{ tipo: 'div', html: pie }] }];
    };
    const PLANTILLA = { url: `${O}/`, plantilla: true };
    it('recibe el nombre de la web una vez, vale en cabecera y pie, y se deshace', async () => {
      monta(`<a href="${O}/" data-divi="1"><img data-foto="7"></a>`);
      const r = await b.prepara('nombres', PLANTILLA);
      expect(r.items[0]).toMatchObject({ status: 'preparado', doubtful: false, payload: { vista: [{ despues: 'Reformas & Cía' }] } });
      expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
      expect(w.fotos[0].alt).toBe('Reformas & Cía');
      expect((await b.prepara('nombres', PLANTILLA)).items[0]).toMatchObject({ status: 'comprobado', reason: expect.stringContaining('tienen nombre') });
      expect(await b.deshace(r.id)).toBe('deshecha');
      expect(w.fotos[0].alt).toBe('');
    });
    it('sin permiso para los textos de imágenes, o con la foto borrada, los iconos se arreglan igual', async () => {
      monta(icono('mailto:hola@ejemplo.test'));
      w.fotos[0].alt = '';
      const sinFoto = w.http;
      const roto: typeof w.http = async (req) => (JSON.parse(req.body ?? '{}').objeto?.tipo === 'medio' ? { status: 404, body: JSON.stringify({ code: 'kiju_no_objeto', message: 'x' }) } : sinFoto(req));
      w.http = roto;
      const r = await b.prepara('nombres', PLANTILLA);
      expect((r.items[0].payload as { vista: { despues: string }[] }).vista.map((v) => v.despues)).toEqual(['Enviar un correo']);
      w = await otraWebC(b, w.capacidades.filter((c) => c !== 'imagen.alt'));
      monta(icono('mailto:hola@ejemplo.test'));
      const s = await b.prepara('nombres', PLANTILLA);
      expect((s.items[0].payload as { vista: { despues: string }[] }).vista.map((v) => v.despues)).toEqual(['Enviar un correo']);
    });
    it('si la foto no lleva a la portada, no se adivina', async () => {
      monta();
      w.plantillas[0].trozos[0].html = `<a href="${O}/servicios/"><img data-foto="7"></a>`;
      expect((await b.prepara('nombres', PLANTILLA)).items[0]).toMatchObject({ status: 'manual' });
    });
  });
  it('la foto de un listado que repite el enlace del título no es un fallo; sin título, sí', () => {
    const foto = '<a href="/a/" tabindex="-1"><img src="x.jpg" alt=""></a>';
    expect(mirarPagina(`<body>${foto}<a href="/a/">Maceteros</a></body>`).sinNombre).toBe(0);
    expect(mirarPagina(`<body>${foto}</body>`).sinNombre).toBe(1);
    expect(mirarPagina(`<body>${foto.replace(' tabindex="-1"', '')}<a href="/a/">Maceteros</a></body>`).sinNombre).toBe(1);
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
