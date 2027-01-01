// Módulo Web · el catálogo de una tienda: qué se lee, qué se avisa y qué no. Los casos salen de una tienda real de iluminación.
import { describe, expect, it } from 'vitest';
import { buildPlan, KIND_TECHNIQUE, type PlanFinding } from '@/lib/seo/plan/rules';
import { claveUrl, isStarted, marcasSolas, planTask } from '@/lib/seo/tareas/rules';
import { leerCatalogo, type LeerJson } from '@/lib/web/diagnostico/catalogo';
import { auditarCatalogo, DE_CATALOGO, enganya, leerCategoria, leerProducto, legible, medidas, noCuadra, type Producto } from '@/lib/web/diagnostico/tienda';

const O = 'https://tienda.es';
const LARGA = `<p>${'palabra '.repeat(60)}</p>`;
let id = 0;
const crudo = (name: string, o: Record<string, unknown> = {}) => ({ id: ++id, name, permalink: `${O}/product/p${id}/`, type: 'simple', sku: `R-${id}`, global_unique_id: '', brands: [], short_description: '', description: `${LARGA}${id}`, images: [{}], is_purchasable: true, is_in_stock: true, categories: [{ id: 1 }], attributes: [], ...o });
const prod = (name: string, o: Record<string, unknown> = {}): Producto => leerProducto(crudo(name, o))!;
const cat = (o: Record<string, unknown> = {}) => leerCategoria({ id: 1, name: 'Tiras', permalink: `${O}/tiras/`, description: '', count: 5, ...o })!;
const audita = (productos: Producto[], categorias = [cat({ description: LARGA })]) => auditarCatalogo({ productos, categorias, entero: true }).map((f) => [f.kind.slice(4), f.evidence?.detalle ?? null]);
const ficha = (nombre: string, description: string, o = {}) => noCuadra(prod(nombre, { description, ...o }));

describe('catálogo: reglas', () => {
  it('lee lo que llega y descarta lo que no es un producto', () => {
    expect(legible('<p>Panel 300&#215;600 &amp; m&aacute;s</p><style>.x{}</style>')).toBe('Panel 300×600 & m&aacute;s');
    expect([leerProducto(null), leerProducto({ id: 1 }), leerProducto({ ...crudo('x'), permalink: 'no' }), leerProducto({ ...crudo('x'), is_password_protected: true })]).toEqual([null, null, null, null]);
  });
  it('medidas: entiende intervalos y miles', () => {
    expect([...medidas('AC220-240V, 3.000K y 2,5W')]).toEqual([['v', [[220, 240]]], ['k', [[3000, 3000]]], ['w', [[2.5, 2.5]]]]);
    expect(medidas('Rollo de 5 m con 2 años').size).toBe(0);
  });
  it('avisa de lo que se contradice de verdad', () => {
    expect(ficha('Bombilla Globo G125 4W E27 2200K', 'Luz cálida de 2700K y 4W')).toEqual({ que: 'color de la luz', nombre: '2200 K', ficha: '2700 K' });
    expect(ficha('Panel superficie 300×600 32W', 'Potencia: 24W')).toMatchObject({ nombre: '32 W', ficha: '24 W' });
    expect(ficha('Tira LED 24V', 'Funciona a 12V')).toMatchObject({ que: 'voltaje' });
  });
  it('y calla si no está claro', () => {
    for (const [n, d] of [['Foco 6W 220V', 'AC220-265V'], ['Bombilla G9 230V', '240V'], ['Regleta 40W', 'Hay de 40W y de 50W'], ['Tira 14.4W', '14.4 W por metro'], ['Pack tira 24V 200W', '50W'], ['Lámpara', '20W'], ['Barra 3000K', '3000K, 4000K o 6500K']]) expect(ficha(n, d), n).toBeNull();
    expect(ficha('Bombilla 5W', '7W', { type: 'variable' })).toBeNull();
  });
  it('repetidos: por nombre o por referencia; con opciones distintas son dos productos', () => {
    expect(audita([prod('Plafón 18W', { sku: 'JLR-1' }), prod('Plafón 24W', { sku: 'jlr-1' })])).toEqual([['producto_repetido', 'Lleva la misma referencia (jlr-1) que «Plafón 18W»']]);
    const [a, b] = [prod('Bombilla E14'), prod('Bombilla  e14')];
    expect(audita([a, b])).toEqual([['producto_repetido', `Se llama igual que otro producto: ${new URL(a.url).pathname}`]]);
    const color = (c: string) => ({ attributes: [{ terms: [{ name: c }] }] });
    expect(audita([prod('Cojín', color('Rojo')), prod('Cojín', color('Azul'))])).toEqual([]);
    expect(audita([prod('A', { sku: '' }), prod('B', { sku: '' })])).toEqual([]);
  });
  it('sin precio o sin foto; un escaparate o un producto agrupado no cuentan', () => {
    const resto = Array.from({ length: 9 }, (_, i) => prod(`Lámpara modelo ${i}`, { global_unique_id: '84' }));
    expect(audita([...resto, prod('Perfil', { is_purchasable: false, images: [] })])).toEqual([['producto_incompleto', 'No tiene foto. Y no se puede comprar: suele ser que falta el precio']]);
    expect(audita([...resto, prod('Guirnalda', { is_purchasable: false, type: 'grouped' })])).toEqual([]);
    expect(audita(resto.map((p) => ({ ...p, seVende: false })))).toEqual([]);
  });
  it('texto copiado: un aviso por grupo, para una persona', () => {
    const d = { description: LARGA };
    expect(audita([prod('Aro blanco', d), prod('Aro negro', d), prod('Aro gris', d)])).toEqual([['texto_copiado', 'Mismo texto que «Aro negro», «Aro gris». Pregunta si son un solo producto con opciones']]);
    expect(KIND_TECHNIQUE['web.texto_copiado']).toBe('datos_tienda');
  });
  it('marca y código: un solo aviso de toda la tienda', () => {
    const muchos = Array.from({ length: 10 }, (_, i) => prod(`Silla modelo ${i}`));
    expect(audita(muchos)).toEqual([['productos_sin_codigo', null]]);
    expect(audita(muchos.map((p, i) => (i < 3 ? { ...p, marca: true } : p)))).toEqual([]);
  });
  it('sin texto: primero lo de las categorías grandes, lo agotado al final', () => {
    const f = auditarCatalogo({ productos: [prod('A', { description: '' }), prod('B', { description: '', is_in_stock: false }), prod('C', { description: '', categories: [{ id: 2 }] })], categorias: [cat(), cat({ id: 2, permalink: `${O}/focos/`, count: 30 }), cat({ id: 3, permalink: `${O}/vacia/`, count: 0 })], entero: true });
    expect(f.filter((x) => x.kind === 'web.producto_sin_texto').map((x) => x.evidence?.peso)).toEqual([6, 0, 31]);
    expect(f.filter((x) => x.kind === 'web.categoria_sin_texto').map((x) => x.url)).toEqual([`${O}/tiras/`, `${O}/focos/`]);
  });
  it('si el texto se lee en la página, no se cree al catálogo; lo de la plantilla no cuenta', () => {
    const p = (...t: string[]) => ({ bloques: t.map((texto) => ({ tipo: 'p', texto })) });
    const envio = 'Envío gratis a partir de cincuenta euros en toda la península, en dos o tres días laborables como mucho, sin letra pequeña ni sorpresas.';
    const propio = (x: string) => `${x} sirve para iluminar cocinas, baños y pasillos con una luz suave que no cansa, se instala en un momento y dura muchos años.`;
    expect(enganya([p(envio), p(envio), p(envio)], 20)).toBe(false);
    expect(enganya([p(envio, propio('Esta tira')), p(envio, propio('Este foco')), p(envio)], 20)).toBe(true);
    expect(enganya([p(propio('Sola'))], 20)).toBe(false);
  });
});

describe('catálogo: de aviso a tarea', () => {
  const fallo = (kind: string, n: number, mas: Partial<PlanFinding> = {}): PlanFinding => ({ id: `${kind}${n}`, kind, url: `${O}/product/p${n}/`, severity: 'aviso', ...mas });
  it('las fichas salen de veinte en veinte, y antes las que pesan más', () => {
    const [d] = buildPlan(Array.from({ length: 50 }, (_, i) => fallo('web.producto_sin_texto', i, { peso: i })), new Map(), null);
    expect(d).toMatchObject({ technique: 'producto_descrito', title: 'Describir 20 productos de la tienda' });
    expect(d.urls[0]).toBe(`${O}/product/p49/`);
    expect(d.findingIds).toHaveLength(20);
  });
  it('los datos que no cuadran son una sola tarea, con lo que pasa en cada producto', () => {
    const ds = buildPlan([fallo('web.medidas_no_cuadran', 1), fallo('web.producto_repetido', 2), fallo('web.productos_sin_codigo', 0, { url: null })], new Map(), null);
    expect(ds).toMatchObject([{ technique: 'datos_tienda', title: 'Revisar los datos de 2 productos' }]);
    expect(buildPlan([fallo('web.productos_sin_codigo', 0, { url: null })], new Map(), null)[0].title).toBe('Poner marca y código a los productos');
    const t = planTask({ id: '1', title: ds[0].title, technique: 'datos_tienda', recipe: null, description: '', urls: ds[0].urls, estHours: 1, priority: 2, origin: 'reglas', evidence: {}, hypothesis: {}, requestRef: null, perPage: true, detalles: [{ url: `${O}/a/`, detalle: 'Uno' }, { url: `${O}/a/`, detalle: 'Dos' }, { url: null, detalle: 'Falta la marca' }] }, 'p');
    expect(t.points).toMatchObject([{ detail: 'Uno. Dos', url: `${O}/a/` }, { text: 'En toda la tienda', detail: 'Falta la marca' }]);
  });
  it('cada punto lleva el nombre del producto, y la tarea la fecha del encargo', () => {
    const t = planTask({ id: '1', title: 'x', technique: 'datos_tienda', recipe: null, description: '', urls: [`${O}/a/`], estHours: 1, priority: 2, origin: 'reglas', evidence: {}, hypothesis: {}, requestRef: null, dueOn: '2027-01-04', detalles: [{ url: `${O}/a/`, nombre: 'Lámpara de mimbre', detalle: 'No tiene foto' }] }, 'p');
    expect(t).toMatchObject({ dueOn: '2027-01-04', points: [{ text: 'Lámpara de mimbre', detail: 'No tiene foto' }] });
  });
  it('lo ya arreglado se marca solo; si vuelve a fallar se desmarca, y lo de una persona no se toca', () => {
    const points = ['a', 'b', 'c', 'd'].map((k) => ({ key: claveUrl(`${O}/${k}/`), text: k }));
    const [a, b, c, d] = points.map((p) => p.key);
    const marks = { [b]: { by: 'Brain', at: 'x', sola: true as const }, [c]: { by: 'Jesús', at: 'x' } };
    const r = marcasSolas({ points, marks }, [{ url: `${O}/a/`, abierto: false }, { url: `${O}/b/`, abierto: true }, { url: `${O}/c/`, abierto: true }, { url: `${O}/d/`, abierto: false }, { url: `${O}/d/`, abierto: true }], 'hoy');
    expect(r).toEqual({ poner: { [a]: { by: 'Brain', at: 'hoy', sola: true } }, quitar: [b] });
    expect(r.poner[d]).toBeUndefined();
    expect(marcasSolas({ points, marks: { [a]: { by: 'Jesús', at: 'x', falta: 'Sigue mal' } } }, [{ url: `${O}/a/`, abierto: false }], 'hoy').poner).toEqual({});
    const base = { origin: 'plan', status: 'pendiente', waitReason: null, returns: 0, actualMinutes: null };
    expect(isStarted({ ...base, marks: r.poner }, [])).toBe(false);
    expect(isStarted({ ...base, marks }, [])).toBe(true);
  });
  it('todo lo que avisa tiene tarea', () => expect(DE_CATALOGO.map((k) => KIND_TECHNIQUE[k])).toEqual(DE_CATALOGO.map(() => 'datos_tienda')));
});

describe('catálogo: lectura', () => {
  const tienda = (n: number, o: { total?: number | null; falla?: number; status?: number } = {}): LeerJson => async (u) => {
    const x = new URL(u);
    const p = Number(x.searchParams.get('page'));
    if (o.status) return { status: o.status, total: null, datos: null };
    if (x.pathname.endsWith('/categories')) return { status: 200, total: 1, datos: [{ id: 1, name: 'T', permalink: `${O}/t/`, description: '', count: n }] };
    if (p === o.falla) return null;
    return { status: 200, total: o.total === undefined ? n : o.total, datos: Array.from({ length: Math.max(0, Math.min(100, n - (p - 1) * 100)) }, (_, i) => crudo(`P${p}-${i}`)) };
  };
  const lee = (l: LeerJson) => leerCatalogo(`${O}/`, l, 0);
  it('pagina hasta tenerlo entero', async () => {
    expect(await lee(tienda(250))).toMatchObject({ entero: true, productos: { length: 250 }, categorias: [{ id: 1 }] });
    expect(await lee(tienda(250, { total: null }))).toMatchObject({ entero: true, productos: { length: 250 } });
  });
  it('a medias no es entero; más de 2.000, tampoco', async () => {
    expect(await lee(tienda(250, { falla: 2 }))).toMatchObject({ entero: false, productos: { length: 100 } });
    expect(await lee(tienda(2500))).toMatchObject({ entero: false, productos: { length: 2000 } });
  });
  it('lo que no se entiende o es de otra web: no está entero; lo protegido con contraseña no cuenta', async () => {
    const con = (...ps: unknown[]): LeerJson => async (u) => ({ status: 200, total: null, datos: u.includes('categories') ? [] : ps });
    expect(await lee(con(crudo('A'), crudo('B', { permalink: 'https://otra.es/b/' })))).toMatchObject({ entero: false, productos: { length: 1 } });
    expect(await lee(con(crudo('A'), { id: 'raro' }))).toMatchObject({ entero: false });
    expect(await lee(con(crudo('A'), crudo('B', { is_password_protected: true })))).toMatchObject({ entero: true, productos: { length: 1 } });
    // Contesta 200 con una página en vez de un catálogo.
    expect(await lee(async () => ({ status: 200, total: null, datos: null }))).toBe('cerrado');
  });
  it('un texto enorme y mal hecho no para el programa', () => {
    const t = Date.now();
    for (const s of ['<'.repeat(1_000_000), '<script>'.repeat(200_000), '5W '.repeat(400_000), ' '.repeat(900_000)]) { medidas(legible(s)); leerProducto(crudo('x', { description: s })); }
    expect(Date.now() - t).toBeLessThan(2_000);
  });
  it('cerrado no es lo mismo que no contestar', async () => {
    expect([await lee(tienda(5, { status: 403 })), await lee(tienda(5, { status: 503 })), await lee(tienda(5, { falla: 1 }))]).toEqual(['cerrado', null, null]);
  });
});
