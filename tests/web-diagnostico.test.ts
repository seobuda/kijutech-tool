// Módulo Web · qué le falta a una web (31 dic 2026): aciertos y, sobre todo, cuándo NO debe avisar.
import { describe, expect, it } from 'vitest';
import { aCiegas, cuentaContactos, diagnosticar, mirados, mirarPagina, TIPOS } from '@/lib/web/diagnostico/reglas';
import { estadoMapa, idiomasSueltos, paresDeIdioma, preguntasDe, sinTraducir, yaResponde } from '@/lib/web/diagnostico/sitio';
import { formularioEnCodigo } from '@/lib/core/formulario-roto';
import { deEstaSemana, elegirPaginas, fijas } from '@/lib/web/diagnostico/paginas';
import { KIND_TECHNIQUE } from '@/lib/seo/plan/rules';
import { raiz } from '@/lib/web/runs/rules';

const HOY = new Date('2027-03-01T10:00:00Z');
const GA = '<script src="https://www.googletagmanager.com/gtag/js?id=G-ABCDEFGH12"></script><script>gtag("consent","default",{})</script><script id="cookieyes"></script>';
const pag = (cuerpo: string, o: { cabeza?: string; pie?: string } = {}) => `<html><head>${o.cabeza ?? GA}</head><body><header><a href="/contacto/">Contacto</a></header><main>${cuerpo}</main><footer>${o.pie ?? '© 2027 Ejemplo <a href="/politica-de-privacidad/">Privacidad</a> <a href="/aviso-legal/">Aviso legal</a>'}</footer></body></html>`;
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
    expect(diagnosticar(p, null, HOY)).toMatchObject([{ kind: 'web.telefono_sin_enlace', url: null }, { kind: 'web.sin_boton_contacto', evidence: { telefono: '977123456' } }]);
  });
  it('contactar: el menú no cuenta; un formulario, un WhatsApp o un botón sí; y solo en las que venden', () => {
    expect(ver('<h1>Servicio</h1><p>Hacemos reformas.</p>')).toEqual(['web.sin_llamada']);
    for (const x of ['<a href="https://wa.me/34600">Escríbenos</a>', '<form><input type="email"></form>', '<button>Reservar cita</button>', '<a href="/producto/?add-to-cart=3">Comprar</a>']) expect(ver(`<h1>S</h1>${x}`)).toEqual([]);
    expect(diagnosticar([{ url: 'https://a.es/blog/x/', vende: false, html: pag('<h1>Artículo</h1>') }], null, HOY)).toEqual([]);
  });
  it('artículo con visitas: avisa si hay que leer casi todo para encontrar cómo contactar', () => {
    const largo = `<p>${'palabra '.repeat(300)}</p><h2>Otro</h2><p>${'palabra '.repeat(300)}</p>`;
    const art = (cuerpo: string) => ({ url: 'https://a.es/boxeo-40/', vende: true, html: pag(`<h1>Boxeo</h1>${cuerpo}`).replace('<body>', '<body class="single single-post">') });
    const casa = { url: 'https://a.es/', vende: true, html: pag(BIEN) };
    const k = (cuerpo: string, clics: number | null = 30) => diagnosticar([casa, art(cuerpo)], null, HOY, { visitados: new Map([['https://a.es/boxeo-40/', clics]]), muestra: new Set() }).filter((f) => f.kind === 'web.articulo_sin_llamada');
    const boton = '<a href="/contacto/">Pide presupuesto</a>';
    expect(k(largo)).toMatchObject([{ url: 'https://a.es/boxeo-40/', value: 30 }]);
    expect(k(`${largo}${boton}`)).toHaveLength(1);
    expect(k(`<p>Hola.</p>${boton}${largo}`)).toEqual([]);
    expect(k('<p>Corto.</p>')).toEqual([]);
    expect(diagnosticar([casa, art(largo)], null, HOY).map((f) => f.kind)).not.toContain('web.articulo_sin_llamada');
    // Una revista con todos sus artículos visitados sigue siendo una revista. Una empresa a la que se le añaden cuatro, no lo es.
    const todos = [1, 2, 3].map((n) => ({ ...art(largo), url: `https://a.es/otro-${n}/` }));
    const visitados = new Map(todos.map((x) => [x.url, 30] as const));
    const sinVia = { ...casa, html: pag('<h1>Revista</h1><p>Hola.</p>') };
    const ve = (muestra?: Set<string>) => diagnosticar([sinVia, ...todos], null, HOY, { visitados, muestra }).map((f) => f.kind);
    expect(ve()).not.toContain('web.sin_llamada');
    expect(ve(new Set(todos.map((x) => x.url)))).not.toContain('web.articulo_sin_llamada');
    expect(ve(new Set()).filter((x) => x === 'web.articulo_sin_llamada')).toHaveLength(3);
    // Una web hecha de artículos no vende.
    const otro = (n: number) => ({ ...art(largo), url: `https://a.es/otro-${n}/` });
    expect(diagnosticar([casa, otro(1), otro(2), art(largo)], null, HOY, { visitados: new Map([['https://a.es/boxeo-40/', 30]]) }).map((f) => f.kind)).not.toContain('web.articulo_sin_llamada');
  });
  it('los artículos visitados se miran por turno', () => {
    const xs = Array.from({ length: 10 }, (_, i) => i);
    const semana = (n: number) => deEstaSemana(xs, 4, new Date(Date.UTC(2027, 0, 7 + 7 * n)));
    expect(semana(0)).toHaveLength(4);
    expect(new Set([0, 1, 2, 3, 4].flatMap(semana)).size).toBe(10);
    expect(deEstaSemana([1, 2], 4, HOY)).toEqual([1, 2]);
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
    expect(ver(BIEN, { pie: '© 2027 <a href="/privacidad/">Privacidad</a>' })).toEqual(['web.sin_aviso_legal']);
    expect(ver(BIEN, { pie: '© 2027 <a href="/privacidad/">Privacidad</a> <a href="/terminos-legales/">Términos</a>' })).toEqual([]);
    expect(ver(`${BIEN}<p>Lorem ipsum dolor sit amet</p>`)).toEqual(['web.texto_de_relleno']);
    const pie = (a: string) => ({ pie: `© ${a} Ejemplo <a href="/privacidad/">Privacidad</a> <a href="/aviso-legal/">Aviso legal</a>` });
    expect(ver(BIEN, pie('2019'))).toEqual(['web.anio_antiguo']);
    expect(ver(BIEN, pie('2019-2027'))).toEqual([]);
    expect(diagnosticar([{ url: 'https://a.es/', vende: true, html: pag(BIEN, pie('2026')) }], null, new Date('2027-01-10T10:00:00Z'))).toEqual([]);
  });
  it('tienda en «Próximamente»: un solo aviso, y lo demás se mira en lo que está abierto', () => {
    const cartel = `<html><head><meta name='woo-coming-soon-page' content='yes'></head><body><p>Lorem ipsum</p></body></html>`;
    const abierta = { url: 'https://a.es/', vende: true, html: pag(BIEN) };
    const tienda = { url: 'https://a.es/producto/x/', vende: true, html: cartel };
    expect(diagnosticar([abierta, tienda], null, HOY).map((f) => [f.kind, f.url])).toEqual([['web.tienda_cerrada', tienda.url]]);
    expect(diagnosticar([{ ...abierta, html: cartel }, { ...tienda, html: pag(BIEN) }], null, HOY).map((f) => f.kind)).toEqual(['web.tienda_cerrada']);
  });
  it.each([['8.0.30', '8.0'], ['7.4.33', '7.4'], ['5.6.40', '5.6'], ['8.2.30', null], ['8.4.1', null], ['9.9.0', null], [undefined, null]])('PHP %s: sin arreglos → %s', (php, tiene) => {
    const k = diagnosticar([], { php }, HOY);
    expect(k.map((f) => [f.kind, (f.evidence as { tiene: string }).tiene])).toEqual(tiene ? [['web.php_antiguo', tiene]] : []);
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
      expect(con(['tel:977123456', 'https://instagram.com/x', '/a/'], { filas: [{ url: 'https://a.es/?p=12', statusCode: 301 }, { url: 'https://a.es/?s=x', statusCode: 404 }] }).map((f) => f.kind)).toEqual(['web.sin_boton_contacto']);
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
      // El contenedor de una web real: su única etiqueta sigue un enlace suelto, no los contactos.
      const caja = (f: string, v: string, de = 'gtm.elementId') => `"macros":[{"function":"__e"},{"function":"__v","vtp_name":"${de}"},{"function":"__v","vtp_name":"gtm.triggers"}],\n  "tags":[],\n  "predicates":[${js('gtm.js')},{"function":"${f}","arg0":["macro",1],"arg1":"${v}"},${js('gtm.linkClick')},{"function":"_re","arg0":["macro",2],"arg1":"(^$|((^|,)9_5($|,)))"}],\n  "rules":[[["if",0],["add",0,2]],[["if",1,2,3],["add",1]]]\n}`;
      expect(cuentaContactos(caja('_eq', 'seobudalink'))).toBe(false);
      expect(cuentaContactos(caja('_eq', 'tel:+34600'))).toBe(true);
      expect(cuentaContactos(caja('_cn', 'boton'))).toBe(true);
      // Todos los clics de un dominio sí los cuenta.
      expect(cuentaContactos(caja('_eq', 'web.es', 'otra'))).toBe(true);
      expect(cuentaContactos('var x=1')).toBeNull();
      expect(con([], { contactos: false }).map((f) => f.kind)).toEqual(['web.contactos_sin_medir']);
      expect(con([], { contactos: null })).toEqual([]);
      expect(aCiegas({})).toContain('web.contactos_sin_medir');
      expect(aCiegas({ filas, contactos: true, preguntas: [], destinos: new Map(), mapa: { caidos: [], vale: true, hreflang: false } })).toEqual([]);
      expect(aCiegas({ filas, contactos: true, preguntas: [], destinos: new Map(), permiso: null, mapa: { caidos: [], vale: true, hreflang: null } })).toEqual(['web.medir_sin_permiso', 'web.idiomas_sin_unir']);
    });
  });
  describe('contacto, datos, mapa, idiomas y preguntas', () => {
    const LARGO = '<p>Estamos en el centro y te atendemos con gusto todos los días de la semana, por la mañana y también por la tarde.</p>';
    const una = (url: string, cuerpo: string, mas: object = {}, clase = '') => diagnosticar([{ url, vende: false, html: pag(cuerpo).replace('<body>', `<body class="${clase}">`) }], null, HOY, mas).filter((f) => f.url === url);
    const k = (...a: Parameters<typeof una>) => una(...a).map((f) => f.kind);
    it('contacto: solo si no hay ninguna vía a la vista', () => {
      const C = 'https://a.es/contacto/';
      expect(k(C, LARGO)).toEqual(['web.contacto_vacio']);
      expect(k('https://a.es/lentes-de-contacto/', LARGO)).toEqual([]);
      expect(k(C, 'Cargando')).toEqual([]);
      for (const x of ['info@a.es', '977 12 34 56', '+44 20 7946 0958', '<form><input type="text"></form>', '<div class="wpforms-container"></div>', '<iframe src="https://form.example/1"></iframe>', '<a href="https://wa.me/34600">WhatsApp</a>', '<script src="https://js.hsforms.net/x.js"></script>']) expect(k(C, `${LARGO}<div>${x}</div>`), x).not.toContain('web.contacto_vacio');
      expect(k(C, `${LARGO}<iframe src="https://www.google.com/maps/embed?x"></iframe><form role="search" class="search-form"><input type="search"></form>`)).toEqual(['web.contacto_vacio']);
    });
    it('formulario: el código a la vista es un fallo; en un ejemplo o en un artículo, no', () => {
      const F = '[contact-form-7 id="12" title="Contacto"]';
      expect(k('https://a.es/x/', LARGO + F)).toEqual(['web.formulario_roto']);
      expect(k('https://a.es/x/', `${LARGO}<code>${F}</code>`)).toEqual([]);
      expect(k('https://a.es/x/', LARGO + F, {}, 'single-post')).toEqual([]);
    });
    it('servicio y producto: solo si de verdad falta el código', () => {
      const S = 'https://a.es/servicios/banos/';
      const ld = (t: string) => `<script type="application/ld+json">{"@type":${t}}</script>`;
      expect(k(S, LARGO)).toEqual(['web.servicio_sin_datos']);
      expect(k(S, LARGO + ld('["Service"]'))).toEqual([]);
      expect(k(S, LARGO + ld('"ProfessionalService"'))).toEqual(['web.servicio_sin_datos']);
      for (const u of ['https://a.es/servicios/', 'https://a.es/servicios/page/2/', 'https://a.es/banos/']) expect(k(u, LARGO), u).toEqual([]);
      const P = `<div id="tab-description">${'palabra '.repeat(60)}</div><span>25,00 €</span>`;
      expect(k('https://a.es/p/', P, {}, 'single-product')).toEqual(['web.producto_sin_datos']);
      expect(k('https://a.es/p/', P + ld('"Product"'), {}, 'single-product')).toEqual([]);
      expect(k('https://a.es/p/', P.replace('€', ''), {}, 'single-product')).toEqual([]);
    });
    it('cookies: el aviso puede venir del plugin o de Tag Manager', () => {
      const p = [{ url: 'https://a.es/', vende: true, html: pag(BIEN, { cabeza: '<script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABC123"></script>' }) }];
      const ks = (salud: object | null, mas: object) => diagnosticar(p, salud as never, HOY, mas).map((f) => f.kind);
      expect(ks(null, { permiso: false })).toEqual(['web.medir_sin_permiso']);
      expect([ks(null, { permiso: true }), ks(null, { permiso: null }), ks({ cookies: { plugin: 'Complianz' } }, {})]).toEqual([[], [], []]);
    });
    it('mapa: un corte no es un mapa roto, y si no vale ninguno ya lo dice SEO', () => {
      const e = (status: number, body: string | null) => estadoMapa({ status, body });
      expect([e(200, '<?xml?><urlset>'), e(404, ''), e(200, '<!doctype html><html>'), e(503, ''), e(403, '<html>'), e(200, null), estadoMapa(null)]).toEqual(['bien', 'caido', 'caido', 'no_se', 'no_se', 'no_se', 'no_se']);
      const con = (vale: boolean) => diagnosticar([{ url: 'https://a.es/', vende: true, html: pag(BIEN) }], null, HOY, { mapa: { caidos: ['https://a.es/b.xml'], vale, hreflang: false } });
      expect(con(true)).toMatchObject([{ kind: 'web.mapa_roto', url: 'https://a.es/b.xml' }]);
      expect(con(false)).toEqual([]);
    });
    const fila = (ruta: string, lang: string, hl: string[] = []) => ({ url: `https://a.es${ruta}`, statusCode: 200, lang, hreflang: hl.map((l) => ({ lang: l, url: 'x' })) });
    it('sin traducir: solo si lo normal en esa web es estar en todos', () => {
      const dos = ['es', 'ca'];
      const filas = [fila('/', 'es-ES', dos), ...['/a/', '/b/', '/c/'].map((r) => fila(r, 'es-ES', [...dos, 'x-default'])), fila('/d/', 'es-ES'), fila('/ca/a/', 'ca', dos)];
      const venden = filas.slice(1, 5).map((f) => f.url);
      expect(sinTraducir(filas, 'https://a.es/', venden)).toEqual({ abren: [{ url: 'https://a.es/d/', faltan: ['ca'] }], quedan: ['https://a.es/d/'] });
      // Ya no cuenta como página que vende: no se avisa, pero tampoco se da por traducida.
      expect(sinTraducir(filas, 'https://a.es/', [])).toEqual({ abren: [], quedan: ['https://a.es/d/'] });
      expect(sinTraducir([filas[0], filas[1], ...['/b/', '/c/', '/d/'].map((r) => fila(r, 'es'))], 'https://a.es/', venden)).toEqual({ abren: [], quedan: ['/b/', '/c/', '/d/'].map((r) => `https://a.es${r}`) });
      // Un corte no dice nada de esa página, y sin etiquetas pero con páginas en catalán no se sabe.
      expect(sinTraducir(filas.map((f) => (f.url.endsWith('/d/') ? { ...f, statusCode: 503 } : f)), 'https://a.es/', venden)).toEqual({ abren: [], quedan: ['https://a.es/d/'] });
      expect(sinTraducir(filas.map((f) => ({ ...f, hreflang: [] })), 'https://a.es/', venden)).toBeNull();
      expect(sinTraducir(filas.map((f) => ({ ...f, hreflang: f.hreflang.length ? [{ lang: 'es-es' }, { lang: 'es-mx' }] : [] })).filter((f) => f.lang !== 'ca'), 'https://a.es/', venden)).toEqual({ abren: [], quedan: [] });
    });
    it('idiomas sin unir: carpeta e idioma, y los pares solo con ida y vuelta', () => {
      const rs = ['/', '/a/', '/b/'];
      const filas = [...rs.map((r) => fila(r, 'es')), ...rs.map((r) => fila(`/ca${r}`, 'ca'))];
      const l = (de: string, a: string, texto: string) => ({ de: `https://a.es${de}`, a: `https://a.es${a}`, texto });
      expect(idiomasSueltos(filas, 'https://a.es/')).toEqual(['es', 'ca']);
      expect(idiomasSueltos([...filas, fila('/z/', 'es', ['es', 'ca'])], 'https://a.es/')).toEqual([]);
      expect(idiomasSueltos(filas.map((f) => ({ ...f, url: f.url.replace('/ca/', '/x/') })), 'https://a.es/')).toEqual([]);
      // /b/ no está traducida: su selector lleva a la portada catalana, que no vuelve a ella.
      const g = paresDeIdioma(filas, [l('/a/', '/ca/a/', 'Català'), l('/ca/a/', '/a/', 'ES'), l('/b/', '/ca/', 'CA'), l('/ca/', '/', 'Castellano'), l('/', '/ca/', 'CA')], ['es', 'ca']);
      expect(g).toEqual([{ idiomas: [{ codigo: 'es', url: 'https://a.es/' }, { codigo: 'ca', url: 'https://a.es/ca/' }] }, { idiomas: [{ codigo: 'es', url: 'https://a.es/a/' }, { codigo: 'ca', url: 'https://a.es/ca/a/' }] }]);
      const de = (hreflang: boolean | null) => diagnosticar([{ url: 'https://a.es/', vende: true, html: pag(BIEN) }], null, HOY, { filas, mapa: { caidos: [], vale: true, hreflang } }).map((f) => f.kind);
      expect([de(false), de(true), de(null)]).toEqual([['web.idiomas_sin_unir'], [], []]);
    });
    it('preguntas: buscadas, sin estar las primeras y sin respuesta en la página', () => {
      const U = 'https://a.es/banos/';
      const b = (busqueda: string, impresiones = 500, posicion = 7) => ({ url: U, busqueda, impresiones, posicion });
      expect(preguntasDe([b('reformas baño'), b('cómo llegar a reformas ejemplo'), b('cuánto cuesta', 900), b('que es un plato', 50), b('como limpiar azulejos', 300, 1.2), b('cuanto cuesta reformar un baño', 200), b('¿cuánto cuesta reformar un baño?', 400)])).toEqual([b('¿cuánto cuesta reformar un baño?', 400)]);
      const mas = { preguntas: [b('cuanto cuesta reformar un baño')] };
      expect(una(U, LARGO.repeat(3), mas)).toMatchObject([{ kind: 'web.pregunta_sin_respuesta', query: 'cuanto cuesta reformar un baño', evidence: { impresiones: 500 } }]);
      expect(k(U, `${LARGO.repeat(3)}<h2>Precio de reformar baños</h2>`, mas)).toEqual([]);
      expect(k(U, LARGO, mas)).toEqual([]);
      expect(yaResponde([{ tipo: 'p', texto: 'Reformar un baño completo cuesta según los metros, los materiales y si hay que mover las tuberías de sitio.' }], 'cuanto cuesta reformar un baño')).toBe(true);
    });
  });
  it('las explicaciones van en frases cortas', () => { for (const t of TIPOS) for (const f of t.explain.split(/(?<=[.:])\s+/)) expect(f.split(' ').length, f).toBeLessThan(25); });
  it('sin poder mirar algo no se da por arreglado', () => {
    const SANA = { php: '8.4.1', wp: {}, plugins: [], copias: {}, correo: { envios: { bien_30: 0, mal_30: 0, ultimo_bien: null, ultimo_mal: null, clase: null } }, formularios: [], depuracion_visible: false, tareas_atrasadas: 0 };
    expect(mirados(false, { wp: {} })).toEqual(['web.wordpress_antiguo']);
    expect(mirados(false, SANA)).not.toContain('web.sin_llamada');
    expect(mirados(true, null)).not.toContain('web.sin_copias');
    // El correo que no llega lo abre y lo cierra su propia prueba.
    expect(TIPOS.map((t) => t.kind).filter((k) => !mirados(true, SANA).includes(k))).toEqual(['web.correo_no_llega']);
  });
  it('cada tipo acaba en una tarea', () => expect(TIPOS.filter((t) => !KIND_TECHNIQUE[t.kind]).map((t) => t.kind)).toEqual([]));
  it('no lee dos veces igual una página enorme mal cerrada', () => expect(() => mirarPagina('<div>'.repeat(3000))).not.toThrow());
  it('elige la portada y las que venden, sin blog, legales ni páginas ocultas', () => {
    const f = (url: string, o = {}) => ({ url: `https://a.es${url}`, statusCode: 200, title: null, wordCount: 300, depth: 1, robotsMeta: null, ...o });
    const r = elegirPaginas('https://a.es/', [f('/'), f('/reformas/'), f('/blog/x/'), f('/contacto/'), f('/rota/', { statusCode: 404 }), f('/oculta/', { robotsMeta: 'noindex' })]);
    expect(r).toEqual([{ url: 'https://a.es/', vende: true }, { url: 'https://a.es/reformas/', vende: true }, { url: 'https://a.es/contacto/', vende: false }, { url: 'https://a.es/blog/x/', vende: false }]);
  });
  it('las cuatro que más venden, siempre; las demás se turnan y en unas semanas pasan todas', () => {
    const filas = ['/', ...Array.from({ length: 20 }, (_, i) => `/servicio-${String(i).padStart(2, '0')}/`)].map((u) => ({ url: `https://a.es${u}`, statusCode: 200, title: null, wordCount: 300, depth: 1, robotsMeta: null }));
    const semanas = [0, 1, 2, 3].map((n) => elegirPaginas('https://a.es/', filas, 12, new Date(Date.UTC(2027, 0, 4 + 7 * n))).map((p) => p.url));
    for (const s of semanas) { expect(s).toHaveLength(10); for (const n of ['00', '01', '02', '03']) expect(s).toContain(`https://a.es/servicio-${n}/`); }
    expect(new Set(semanas.flat()).size).toBe(21);
    // Lo que se dice de toda la web sale de páginas que se miran siempre.
    for (const s of semanas) for (const u of fijas('https://a.es/', filas)) expect(s).toContain(u);
  });
  it('ve el código de un formulario en una ventana emergente, no en un artículo que lo explica', () => {
    const form = '<div class="popup" style="display:none"><p>[gravityform id=”1″ title=”false”]</p></div>';
    expect(formularioEnCodigo(`<body class="page">${form}</body>`)).toContain('[gravityform');
    expect(formularioEnCodigo(`<body class="post single-post">${form}</body>`)).toBeNull();
    expect(formularioEnCodigo('<body><pre>[contact-form-7 id="1"]</pre><script>var a="[wpforms id=1]"</script></body>')).toBeNull();
  });
  it('la raíz junta singular y plural', () => {
    for (const [a, b] of [['bano', 'banos'], ['reforma', 'reformas'], ['plan', 'planes'], ['clase', 'clases']]) expect(raiz(a)).toBe(raiz(b));
    expect(raiz('cocina')).not.toBe(raiz('coche'));
  });
});
