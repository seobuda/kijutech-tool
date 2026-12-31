// Módulo Web · qué le falta a una web (31 dic 2026): aciertos y, sobre todo, cuándo NO debe avisar.
import { describe, expect, it } from 'vitest';
import { aCiegas, cuentaContactos, diagnosticar, mirados, mirarPagina, TIPOS } from '@/lib/web/diagnostico/reglas';
import { elegirPaginas } from '@/lib/web/diagnostico/paginas';
import { KIND_TECHNIQUE } from '@/lib/seo/plan/rules';
import { raiz } from '@/lib/web/runs/rules';

const HOY = new Date('2027-03-01T10:00:00Z');
const GA = '<script src="https://www.googletagmanager.com/gtag/js?id=G-ABCDEFGH12"></script><script>gtag("consent","default",{})</script><script id="cookieyes"></script>';
const pag = (cuerpo: string, o: { cabeza?: string; pie?: string } = {}) => `<html><head>${o.cabeza ?? GA}</head><body><header><a href="/contacto/">Contacto</a></header><main>${cuerpo}</main><footer>${o.pie ?? '© 2027 Ejemplo <a href="/politica-de-privacidad/">Privacidad</a>'}</footer></body></html>`;
const BIEN = '<h1>Servicio</h1><p>Hacemos reformas.</p><a href="/contacto/">Pide presupuesto</a>';
const ver = (cuerpo: string, o = {}) => diagnosticar([{ url: 'https://a.es/', html: pag(cuerpo, o), vende: true }], null, HOY).map((f) => f.kind);

describe('Diagnóstico de la web', () => {
  it('una web correcta no da ningún aviso', () => expect(ver(BIEN)).toEqual([]));
  it('teléfono: solo si no se puede pulsar, y no confunde otros números', () => {
    expect(ver(`${BIEN}<p>Llama al 977 12 34 56</p>`)).toEqual(['web.telefono_sin_enlace']);
    expect(ver(`${BIEN}<p>Llama al <a href="tel:+34977123456">977 12 34 56</a> o 977.123.456</p>`)).toEqual([]);
    expect(ver(`${BIEN}<p>Referencia 9771234567, pedido 612345678901, ISBN 978-84-376-0494-7, NIF B65432198</p>`)).toEqual([]);
  });
  it('un teléfono de la cabecera es un solo fallo de toda la web', () => {
    const p = ['/', '/a/', '/b/'].map((r) => ({ url: `https://a.es${r}`, vende: true, html: pag(BIEN).replace('<header>', '<header>977 12 34 56 ') }));
    expect(diagnosticar(p, null, HOY)).toMatchObject([{ kind: 'web.telefono_sin_enlace', url: null }]);
  });
  it('contactar: el menú no cuenta; un formulario, un WhatsApp o un botón sí; y solo en las que venden', () => {
    expect(ver('<h1>Servicio</h1><p>Hacemos reformas.</p>')).toEqual(['web.sin_llamada']);
    for (const x of ['<a href="https://wa.me/34600">Escríbenos</a>', '<form><input type="email"></form>', '<button>Reservar cita</button>', '<a href="/producto/?add-to-cart=3">Comprar</a>']) expect(ver(`<h1>S</h1>${x}`)).toEqual([]);
    expect(diagnosticar([{ url: 'https://a.es/blog/x/', vende: false, html: pag('<h1>Artículo</h1>') }], null, HOY)).toEqual([]);
  });
  it('a un blog no se le pide vender', () => {
    const art = { url: 'https://a.es/diez-ideas/', vende: true, html: pag('<h1>Diez ideas</h1>').replace('<body>', '<body class="post-template-default single single-post">') };
    const portada = { url: 'https://a.es/', vende: true, html: pag('<h1>Ideas</h1>') };
    expect(diagnosticar([portada, art], null, HOY)).toEqual([]);
    expect(diagnosticar([portada, art, { ...portada, url: 'https://a.es/s/' }], null, HOY).map((f) => f.url)).toEqual(['https://a.es/', 'https://a.es/s/']);
  });
  it('botones: los que tienen nombre de cualquier manera no se avisan', () => {
    expect(ver(`${BIEN}<button><svg></svg></button>`)).toEqual(['web.boton_sin_nombre']);
    expect(ver(`${BIEN}<button aria-label="Menú"><svg></svg></button><a href="/x/"><img src="x.jpg" alt="Obra"></a><a href="/y/"><svg><title>Instagram</title></svg></a><button style="display:none"></button>`)).toEqual([]);
  });
  it('imagen principal: solo la primera grande y arriba', () => {
    const img = '<img src="/hero.jpg" width="1200" loading="lazy" alt="">';
    expect(ver(img + BIEN)).toEqual(['web.imagen_principal_tarde']);
    expect(ver(`${BIEN}<p>${'palabra '.repeat(200)}</p>${img}`)).toEqual([]);
    expect(ver(img.replace(' loading="lazy"', '') + BIEN)).toEqual([]);
  });
  it('medición, permiso, textos legales, relleno y año', () => {
    expect(ver(BIEN, { cabeza: '' })).toEqual(['web.sin_medicion']);
    expect(ver(BIEN, { cabeza: '<script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC123"></script>' })).toEqual(['web.medir_sin_permiso']);
    expect(ver(BIEN, { pie: '© 2027' })).toEqual(['web.sin_textos_legales']);
    expect(ver(`${BIEN}<p>Lorem ipsum dolor sit amet</p>`)).toEqual(['web.texto_de_relleno']);
    const pie = (a: string) => ({ pie: `© ${a} Ejemplo <a href="/privacidad/">Privacidad</a>` });
    expect(ver(BIEN, pie('2019'))).toEqual(['web.anio_antiguo']);
    expect(ver(BIEN, pie('2019-2027'))).toEqual([]);
    expect(diagnosticar([{ url: 'https://a.es/', vende: true, html: pag(BIEN, pie('2026')) }], null, new Date('2027-01-10T10:00:00Z'))).toEqual([]);
  });
  it('lo que cuenta el plugin', () => {
    const k = diagnosticar([], { wp: { version: '6.8', disponible: '6.9' }, plugins: [{ nombre: 'A', version: '1', disponible: '2', activo: true }, { nombre: 'B', version: '1', disponible: '2', activo: false }], copias: { plugin: null }, correo: { plugin_smtp: null }, formularios: [{}], depuracion_visible: true, tareas_atrasadas: 9 }, HOY);
    expect(k.map((f) => f.kind)).toEqual(['web.wordpress_antiguo', 'web.plugins_antiguos', 'web.sin_copias', 'web.errores_a_la_vista', 'web.tareas_atrasadas', 'web.correo_sin_configurar']);
    expect(k[1].value).toBe(1);
    expect(diagnosticar([], { wp: { version: '6.9', disponible: null }, plugins: [], copias: { plugin: 'UpdraftPlus' }, correo: { plugin_smtp: null }, formularios: [] }, HOY)).toEqual([]);
  });
  describe('estructura, tienda y contactos', () => {
    const URLS = ['/', '/a/', '/b/', '/c/', '/d/', '/e/'].map((r) => `https://a.es${r}`);
    const menu = (hs: string[]) => pag(BIEN).replace('<header>', `<header><nav>${hs.map((x) => `<a href="${x}">x</a>`).join('')}</nav>`);
    const con = (hs: string[], mas: object, html = menu(hs)) => diagnosticar(URLS.slice(0, 4).map((url) => ({ url, vende: true, html })), null, HOY, mas);
    const filas = URLS.map((url) => ({ url, statusCode: 200 }));
    it('menú: enlaces rotos o movidos, sin confundir la barra final ni otra web', () => {
      const f = con(['/a', 'https://www.a.es/b/', 'https://otra.es/c/'], { filas: [{ url: 'https://a.es/a/', statusCode: 404 }, { url: 'https://a.es/b/', statusCode: 301 }, { url: 'https://a.es/c/', statusCode: 404 }] });
      expect(f).toMatchObject([{ kind: 'web.menu_roto', evidence: { rotas: ['https://a.es/a/'], movidas: ['https://a.es/b/'] } }]);
      expect(con(['/a'], { filas })).toEqual([]);
    });
    it('un teléfono, otra web o una dirección con «?» en la cabecera no son un menú roto', () => {
      expect(con(['tel:977123456', 'https://instagram.com/x', '/a/'], { filas: [{ url: 'https://a.es/?p=12', statusCode: 301 }, { url: 'https://a.es/?s=x', statusCode: 404 }] })).toEqual([]);
    });
    it('fuera del menú: solo si casi todos los demás están', () => {
      const venden = URLS.slice(1);
      expect(con(['/a/', '/b/', '/c/', '/d/'], { filas, venden })).toMatchObject([{ kind: 'web.fuera_del_menu', evidence: { paginas: ['https://a.es/e/'] } }]);
      expect(con(['/a/', '/b/'], { filas, venden })).toEqual([]);
    });
    it('migas: solo en webs grandes donde no se ven', () => {
      const muchas = Array.from({ length: 20 }, (_, i) => ({ url: `https://a.es/p${i}/`, statusCode: 200 }));
      expect(con([], { filas: muchas })).toMatchObject([{ kind: 'web.sin_migas', evidence: { pagina: 'https://a.es/a/' } }]);
      expect(con([], { filas })).toEqual([]);
      expect(con([], { filas: muchas }, pag(`<div class="rank-math-breadcrumb">Inicio</div>${BIEN}`))).toEqual([]);
    });
    it('tienda: ficha y categoría casi vacías', () => {
      const t = (clase: string, x: string) => ver(`${BIEN}${x}`, {}).concat(diagnosticar([{ url: 'https://a.es/p/', vende: true, html: pag(`${BIEN}${x}`).replace('<body>', `<body class="${clase}">`) }], null, HOY).map((f) => f.kind));
      expect(t('single-product', '<div id="tab-description">Mesa bonita</div>')).toEqual(['web.producto_sin_texto']);
      expect(t('single-product', `<div id="tab-description">${'palabra '.repeat(60)}</div>`)).toEqual([]);
      expect(t('archive tax-product_cat', '')).toEqual(['web.categoria_sin_texto']);
    });
    it('contactos: solo si el contenedor se entiende y no los cuenta', () => {
      const js = (x: string) => `{"function":"_eq","arg0":["macro",0],"arg1":"${x}"}`;
      expect(cuentaContactos(js('gtm.js'))).toBe(false);
      expect(cuentaContactos(js('gtm.js') + js('gtm.linkClick'))).toBe(true);
      expect(cuentaContactos(js('gtm.js') + js('envio_formulario'))).toBe(true);
      expect(cuentaContactos('var x=1')).toBeNull();
      expect(con([], { contactos: false }).map((f) => f.kind)).toEqual(['web.contactos_sin_medir']);
      expect(con([], { contactos: null })).toEqual([]);
      expect(aCiegas({})).toContain('web.contactos_sin_medir');
      expect(aCiegas({ filas, contactos: true })).toEqual([]);
    });
  });
  it('sin poder mirar algo no se da por arreglado', () => {
    const SANA = { wp: {}, plugins: [], copias: {}, correo: {}, formularios: [], depuracion_visible: false, tareas_atrasadas: 0 };
    expect(mirados(false, { wp: {} })).toEqual(['web.wordpress_antiguo']);
    expect(mirados(false, SANA)).not.toContain('web.sin_llamada');
    expect(mirados(true, null)).not.toContain('web.sin_copias');
    expect(mirados(true, SANA)).toHaveLength(TIPOS.length);
  });
  it('cada tipo acaba en una tarea', () => expect(TIPOS.filter((t) => !KIND_TECHNIQUE[t.kind]).map((t) => t.kind)).toEqual([]));
  it('no lee dos veces igual una página enorme mal cerrada', () => expect(() => mirarPagina('<div>'.repeat(3000))).not.toThrow());
  it('elige la portada y las que venden, sin blog, legales ni páginas ocultas', () => {
    const f = (url: string, o = {}) => ({ url: `https://a.es${url}`, statusCode: 200, title: null, wordCount: 300, depth: 1, robotsMeta: null, ...o });
    const r = elegirPaginas('https://a.es/', [f('/'), f('/reformas/'), f('/blog/x/'), f('/contacto/'), f('/rota/', { statusCode: 404 }), f('/oculta/', { robotsMeta: 'noindex' })]);
    expect(r).toEqual([{ url: 'https://a.es/', vende: true }, { url: 'https://a.es/reformas/', vende: true }, { url: 'https://a.es/blog/x/', vende: false }, { url: 'https://a.es/contacto/', vende: false }]);
  });
  it('la raíz junta singular y plural', () => {
    for (const [a, b] of [['bano', 'banos'], ['reforma', 'reformas'], ['plan', 'planes'], ['clase', 'clases']]) expect(raiz(a)).toBe(raiz(b));
    expect(raiz('cocina')).not.toBe(raiz('coche'));
  });
});
