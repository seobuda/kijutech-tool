// SEO · del diagnóstico de la web al encargo de cada habilidad (31 dic 2026).
import { describe, expect, it } from 'vitest';
import { encargoDeWeb } from '@/lib/seo/tareas/web-brain';
const h = (kind: string, url: string | null, evidence: unknown = {}) => ({ kind, url, evidence });
describe('del diagnóstico al encargo', () => {
  it('teléfono: páginas sueltas y la cabecera o el pie, por separado', () => {
    expect(encargoDeWeb('telefono', [h('web.telefono_sin_enlace', 'https://a.es/x/', { telefonos: ['977 1'] }), h('web.telefono_sin_enlace', null, { telefonos: ['977 2'] }), h('web.sin_llamada', 'https://a.es/y/')]))
      .toEqual({ input: { pages: [{ url: 'https://a.es/x/', telefonos: ['977 1'] }], plantilla: { telefonos: ['977 2'] } }, paginas: 1 });
  });
  it('menú, migas y contactos llevan lo que su habilidad pide', () => {
    expect(encargoDeWeb('menu', [h('web.menu_roto', null, { rotas: ['https://a.es/x/'] }), h('web.fuera_del_menu', null, { paginas: ['https://a.es/y/'] })])).toEqual({ input: { paginas: [{ url: 'https://a.es/y/' }] }, paginas: 1 });
    expect(encargoDeWeb('migas', [h('web.sin_migas', null, { pagina: 'https://a.es/y/' })])).toEqual({ input: { url: 'https://a.es/y/' }, paginas: 1 });
    expect(encargoDeWeb('medir_contactos', [h('web.contactos_sin_medir', null)])).toEqual({ input: {}, paginas: 1 });
    expect(encargoDeWeb('medir_contactos', [h('web.sin_medicion', null)])).toBeNull();
    expect(encargoDeWeb('ficha_producto', [h('web.producto_sin_texto', 'https://a.es/p/')])).toMatchObject({ paginas: 1 });
  });
  it('agotados: los dos avisos van a la misma habilidad, y cada producto una vez', () => {
    const [x, y] = ['https://a.es/p/', 'https://a.es/q/'];
    expect(encargoDeWeb('agotados', [h('web.aviso_agotado_de_mas', x), h('web.agotado_en_google', y), h('web.agotado_en_google', x)])).toEqual({ input: { pages: [{ url: x }, { url: y }] }, paginas: 2 });
    expect(encargoDeWeb('agotados', [h('web.producto_sin_texto', x)])).toBeNull();
  });
  it('idiomas: los pares seguros; sin ellos, a mano', () => {
    const g = { idiomas: [{ codigo: 'es', url: 'https://a.es/' }, { codigo: 'ca', url: 'https://a.es/ca/' }] };
    expect(encargoDeWeb('hreflang', [h('web.idiomas_sin_unir', null, { grupos: [g] })])).toEqual({ input: { grupos: [g] }, paginas: 2 });
    expect(encargoDeWeb('hreflang', [h('web.idiomas_sin_unir', null, { grupos: [] })])).toBeNull();
  });
  it('lo que no es suyo no se encarga', () => {
    expect(encargoDeWeb('nombres', [h('web.zoom_bloqueado', null)])).toBeNull();
    expect(encargoDeWeb('actualizar', [h('web.wordpress_antiguo', null)])).toBeNull();
    expect(encargoDeWeb('pie', [])).toBeNull();
    expect(encargoDeWeb('otra', [])).toBeNull();
  });
  it('actualizar: los que tienen un fallo van primero y ninguno sale dos veces', () => {
    const r = encargoDeWeb('actualizar', [h('web.plugins_antiguos', null, { plugins: [{ archivo: 'a/a.php' }, { archivo: 'b/b.php' }] }), h('web.plugin_con_fallo', null, { archivo: 'b/b.php', nombre: 'B', tiene: '1', hay: '2' }), h('web.plugin_con_fallo', null, { archivo: 'c/c.php', nombre: 'C', tiene: '1', hay: null })]);
    expect((r?.input as { plugins: { archivo: string }[] }).plugins.map((p) => p.archivo)).toEqual(['b/b.php', 'c/c.php', 'a/a.php']);
  });
  it('actualizar lleva cada plugin con su archivo', () => expect(encargoDeWeb('actualizar', [h('web.plugins_antiguos', null, { plugins: [{ archivo: 'a/a.php', nombre: 'A', tiene: '1', hay: '2' }] })])).toMatchObject({ paginas: 1, input: { plugins: [{ archivo: 'a/a.php' }] } }));
});
describe('teléfono distinto del de la ficha', () => {
  const f = h('seo.nap_phone_mismatch', null, { web: '977 111 222', ficha: '+34977333444' });
  it('mira las páginas vivas; el nombre y la dirección no son suyos', () => {
    expect(encargoDeWeb('contacto', [f], ['https://a.es/'])).toEqual({ input: { viejo: '977 111 222', nuevo: '+34977333444', pages: [{ url: 'https://a.es/' }] }, paginas: 1 });
    expect(encargoDeWeb('contacto', [f])).toBeNull();
    expect(encargoDeWeb('contacto', [h('seo.nap_address_mismatch', null, { web: 'a', ficha: 'b' })], ['https://a.es/'])).toBeNull();
  });
});
