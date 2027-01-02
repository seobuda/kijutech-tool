// Una web de WordPress de mentira que habla el protocolo 2 del conector, para probar el motor de trabajos sin red.
import { createHash } from 'node:crypto';
import type { FetchResult, Fetcher } from '@/lib/core/crawler';
import type { HttpFn } from '@/lib/web/http';
import { decodificar } from '@/lib/web/runs/rules';

type Pagina = { id: number; titulo: string; descripcion: string; estado: string; trozos: { tipo: string; html: string }[]; canonical: string | null; noindex: boolean | null; /** Los datos para Google que pone el plugin de Brain. */ datos?: unknown; /** Descripción de una categoría o de un producto: su `/leer` cambia de forma. */ termino?: { descripcion: string }; producto?: { descripcion: string; corta: string; atributos: string; editor: string }; idiomas?: { codigo: string; url: string }[] | null };
export type MenuFalso = { id: number; nombre: string; ubicaciones: string[]; bloques?: boolean; elementos: { id: number | string; texto: string; url: string; padre: number | string | null }[] };
type Guardado = { id: number; op: string; antes: unknown; despues: unknown; deshecho: boolean; repone: () => boolean; objeto?: { tipo: string; id: number } };
const h = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

export class WebFalsa {
  paginas = new Map<string, Pagina>();
  redir = new Map<string, string>();
  /** Archivos sueltos: robots.txt y los mapas del sitio. */
  archivos = new Map<string, () => string>();
  /** Direcciones cuyo error 404 guarda la caché: solo se ve lo nuevo con un parámetro delante. */
  guardadas = new Set<string>();
  /** Lo que alguien ha editado después: ya no se puede devolver. */
  divergen = new Set<string>();
  cambios: Guardado[] = [];
  claves = new Map<string, unknown>();
  pedidos = new Map<string, string>();
  escrituras = 0;
  /** Cuántos cambios había al hacer cada copia. */
  copias: number[] = [];
  /** Fotos de la biblioteca, para «/medios». */
  biblioteca: { id: number; url: string; miniatura: string; titulo: string; ancho: number; alto: number; alt: string; usado_en: unknown[] }[] = [];
  /** El plugin ya es el 2.2, aunque ese grupo esté apagado. */
  conPortada = false;
  /** Qué foto abre cada contenido. */
  portadas = new Map<number, number>();
  buscado: unknown = null;
  /** Las de la última entrada creada. */
  categorias: number[] = [];
  private clase = () => ({ terminos: this.categorias, hash: h(`cat${this.categorias}`) });
  capacidades = ['texto.enlace@gutenberg', 'texto.sustituir@gutenberg', 'texto.insertar@gutenberg', 'texto.borrar@gutenberg', 'texto.nivel@gutenberg', 'enlace.editar', 'imagen.alt', 'meta', 'redireccion.crear', 'contenido.estado', 'contenido.crear', 'contenido.mudar', 'contenido.campos', 'datos_estructurados'];
  /** Otras direcciones: webs ajenas o variantes, por dirección completa. Estado 0: no contesta. */
  fuera = new Map<string, { status: number; location?: string }>();
  /** Averías que se quieran probar: se llama antes de cada petición al plugin. */
  averia: ((ruta: string, body: Record<string, unknown>) => { status: number; body: string } | null) | null = null;
  /** Después de escribir pero sin contestar: la red se corta con el trabajo hecho. */
  cortaTras: ((ruta: string) => boolean) | null = null;
  /** Lo que ve la gente, por si se quiere romper una página. */
  pinta: ((path: string, html: string) => { status: number; html: string }) | null = null;
  menus: MenuFalso[] = [];
  migas = false;
  /** Quién pone ya las migas, si no es Brain. */
  migasDe: string | null = null;
  medicion = false;
  /** Dirección y texto del botón fijo de contacto. */
  boton: { texto: string; url: string } | null = null;
  /** El rótulo de los comentarios que pinta el tema, y si el plugin lo cambia a H2. */
  rotulo: string | null = null;
  comentarios = false;
  /** La plantilla de título de un plugin de SEO: «[t] - [nombre]». El título de cada página solo lleva su tema. */
  titulos: { nombre: string; tipos: Record<string, string>; de: Record<string, string> } | null = null;
  private tituloDe = (path: string, t: string) => this.titulos?.tipos[this.titulos.de[path] ?? '']?.replace('[t]', t).replace('[nombre]', this.titulos.nombre) ?? t;
  constructor(public origen = 'https://ejemplo.test') {}

  pagina(path: string, trozos: (string | { tipo: string; html: string })[], extra: Partial<Pagina> = {}) {
    this.paginas.set(path, { id: this.paginas.size + 1, titulo: `Página ${path}`, descripcion: '', estado: 'publish', canonical: null, noindex: null, trozos: trozos.map((t) => (typeof t === 'string' ? { tipo: 'p', html: t } : t)), ...extra });
    // Lo que no es texto de la página se escribe con un tipo propio: así cabe también en un examen.json.
    const p = this.paginas.get(path)!;
    const saca = (tipo: string) => { const x = p.trozos.filter((t) => t.tipo === tipo).map((t) => t.html).join(''); p.trozos = p.trozos.filter((t) => t.tipo !== tipo); return x; };
    const [descripcion, corta, atributos, menu] = ['descripcion', 'corta', 'atributos', 'menu'].map(saca);
    if (path.startsWith('/categoria-producto/')) p.termino = { descripcion };
    if (path.startsWith('/producto/')) p.producto = { descripcion, corta, atributos, editor: 'clasico' };
    if (menu) this.menus = [{ id: 900, nombre: 'Principal', ubicaciones: ['primary'], elementos: [...menu.matchAll(/<a href="([^"]+)">(.*?)<\/a>/g)].map((m, i) => ({ id: 901 + i, texto: decodificar(m[2]), url: new URL(m[1], this.origen).href, padre: null })) }];
  }
  private menuHash = (m: MenuFalso) => h(JSON.stringify(m.elementos));
  html(path: string): string {
    const p = this.paginas.get(path)!;
    return `<html><head><title>${this.tituloDe(path, p.titulo)}</title><meta name="description" content="${p.descripcion}">${p.canonical ? `<link rel="canonical" href="${p.canonical}">` : ''}${p.noindex ? '<meta name="robots" content="noindex, follow">' : ''}${p.datos ? `<script type="application/ld+json" class="kijutech-datos">${JSON.stringify(p.datos)}</script>` : ''}${(p.idiomas ?? []).map((i) => `<link rel="alternate" hreflang="${i.codigo}" href="${i.url}" />`).join('')}</head><body>${this.menus.map((m) => `<nav>${m.elementos.map((e) => `<a href="${e.url}">${e.texto}</a>`).join('')}</nav>`).join('')}<main>${this.migas && path !== '/' && !p.termino && !p.producto ? `<nav class="kiju-migas"><a href="/">Inicio</a> › <span>${p.titulo}</span></nav>` : ''}${p.termino ? `<h1>${p.titulo}</h1><div class="term-description">${p.termino.descripcion}</div>` : ''}${p.producto ? `<h1>${p.titulo}</h1><div class="short">${p.producto.corta}</div><div>${p.producto.descripcion}</div>${p.producto.atributos ? `<table class="woocommerce-product-attributes shop_attributes">${p.producto.atributos}</table>` : ''}` : ''}${p.trozos.map((t) => `<${t.tipo}>${t.html}</${t.tipo}>`).join('')}</main>${this.rotulo && path !== '/' ? (this.comentarios ? `<h2 id="comments">${this.rotulo}</h2>` : `<h1 id="comments">${this.rotulo}</h1>`) : ''}${this.medicion ? '<script id="kijutech-medicion">x()</script>' : ''}${this.boton ? `<a class="kiju-boton-fijo" href="${this.boton.url}">${this.boton.texto}</a>` : ''}</body></html>`;
  }
  private porId = (id: unknown) => [...this.paginas.entries()].find(([, p]) => p.id === id);
  private segs = (p: Pagina) => p.trozos.map((t, i) => ({ ref: `c:${i}`, tipo: t.tipo, html: t.html, texto: decodificar(t.html.replace(/<[^>]+>/g, '')), hash: h(t.html), enlazable: t.tipo === 'p', editable: true }));
  private metaHash = (p: Pagina) => h(`${p.titulo}|${p.descripcion}|${p.canonical}|${p.noindex}`);

  fetcher: Fetcher = async (url) => {
    const u = new URL(url);
    const r = (status: number, body: string | null, location: string | null = null): FetchResult => ({ status, location, contentType: 'text/html', xRobots: null, body, bytes: 0, ms: 1 }) as FetchResult;
    u.searchParams.delete('kiju');
    const otra = this.fuera.get(u.toString());
    if (otra) {
      if (!otra.status) throw new Error('no contesta');
      return r(otra.status, null, otra.location ?? null);
    }
    if (this.guardadas.has(u.pathname) && !url.includes('?')) return r(404, 'No existe');
    const archivo = this.archivos.get(u.pathname);
    if (archivo) return r(200, archivo());
    const a = this.redir.get(u.pathname);
    if (a) return r(301, null, a);
    const p = this.paginas.get(u.pathname);
    if (!p || p.estado !== 'publish') return r(404, 'No existe');
    const x = this.pinta?.(u.pathname, this.html(u.pathname)) ?? { status: 200, html: this.html(u.pathname) };
    return r(x.status, x.html);
  };

  http: HttpFn = async (req) => {
    const ruta = new URL(req.url).searchParams.get('rest_route')!.replace('/kijutech/v2', '');
    const b = req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
    const mala = this.averia?.(ruta, b);
    if (mala) return mala;
    const r = this.responde(ruta, b);
    if (this.cortaTras?.(ruta)) throw new Error('se cortó la red');
    return { status: r.status, body: JSON.stringify(r.body) };
  };
  private responde(ruta: string, b: Record<string, unknown>): { status: number; body: unknown } {
    const error = (status: number, code: string) => ({ status, body: { code, message: code } });
    if (ruta === '/sitio') return { status: 200, body: { protocolo: 2, version: '2.0.0', wp: '6.9', php: '8.3', nombre: 'Ejemplo', url: this.origen, hora: 1, capacidades: this.capacidades, solo_lectura: false, entorno: { editores: ['gutenberg'] } } };
    if (ruta === '/resolver') return { status: 200, body: { resultados: (b.urls as string[]).map((url) => { const p = this.paginas.get(new URL(url).pathname); return { url, objeto: p ? { tipo: p.termino ? 'termino' : 'entrada', id: p.id, ...(this.titulos?.de[new URL(url).pathname] ? { subtipo: this.titulos.de[new URL(url).pathname] } : {}) } : null, estado: p?.estado, titulo: p?.titulo, editable: true }; }) } };
    if (ruta === '/contenidos') {
      const todas = [...this.paginas.entries()].filter(([, p]) => !p.termino).map(([path, p]) => ({ objeto: { tipo: 'entrada', id: p.id }, url: this.origen + path, titulo: p.titulo, estado: p.estado }));
      const n = Number(b.por_pagina);
      return { status: 200, body: { total: todas.length, contenidos: todas.slice((Number(b.pagina) - 1) * n, Number(b.pagina) * n) } };
    }
    if (ruta === '/estructura') return { status: 200, body: { menus: this.menus.map((m) => ({ objeto: m.bloques ? { tipo: 'entrada', id: m.id, subtipo: 'wp_navigation' } : { tipo: 'menu', id: m.id }, nombre: m.nombre, ubicaciones: m.ubicaciones, hash: this.menuHash(m), elementos: m.elementos.map((e, i) => ({ ...e, orden: i + 1, objeto: null })) })), plantillas: [], portada: null, migas: { pone: this.migasDe } } };
    if (ruta === '/ajustes') return { status: 200, body: { migas: { activo: this.migas, hash: h(`migas${this.migas}`) }, medicion: { activo: this.medicion, hash: h(`medicion${this.medicion}`) }, comentarios: { activo: this.comentarios, hash: h(`comentarios${this.comentarios}`) }, boton_fijo: { activo: Boolean(this.boton), hash: h(`boton${JSON.stringify(this.boton)}`) }, ...(this.titulos ? { titulos: { pone: 'yoast', nombre: this.titulos.nombre, tipos: Object.entries(this.titulos.tipos).map(([tipo, valor]) => ({ tipo, valor, con_nombre: valor.includes('[nombre]'), hash: h(valor) })) } } : {}) } };
    if (ruta === '/medios') {
      this.buscado = b.buscar;
      return { status: 200, body: { total: this.biblioteca.length, medios: this.biblioteca.map(({ id, ...m }) => ({ ...m, objeto: { tipo: 'medio', id } })) } };
    }
    if (ruta === '/leer') {
      const e = this.porId((b.objeto as { id: number }).id);
      if (!e) return error(404, 'kiju_no_objeto');
      const [path, p] = e;
      const segmentos = this.segs(p);
      const enlaces = segmentos.flatMap((s) => [...s.html.matchAll(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map((m, i) => ({ ref: `${s.ref}:a${i}`, url: m[1], texto: m[2], rel: /rel="([^"]*)"/.exec(m[0])?.[1] ?? null, hash: h(m[0]) })));
      return { status: 200, body: { objeto: b.objeto, url: this.origen + path, titulo: p.titulo, slug: path, campos_hash: h(path), estado: p.estado, editor: 'gutenberg', huella: h(this.html(path)), segmentos, imagenes: [], enlaces, meta: { titulo: p.titulo, descripcion: p.descripcion, canonical: p.canonical, noindex: p.noindex === true, fuente: 'yoast', hash: this.metaHash(p), guardado: { titulo: p.titulo, descripcion: p.descripcion, canonical: p.canonical, noindex: p.noindex } }, h1: null, datos_estructurados: p.datos ?? null, ...(p.termino ? { editable: false, motivo: 'termino_solo_meta', descripcion: p.termino.descripcion, hash_campos: h(p.titulo + p.termino.descripcion) } : { extras: { ...(this.capacidades.includes('contenido.terminos') ? { terminos: { category: this.clase() } } : {}), ...(this.conPortada || this.capacidades.includes('portada.poner') ? { portada: this.suPortada(p.id) } : {}), hreflang: { idiomas: p.idiomas ?? null, hash: h(JSON.stringify(p.idiomas ?? null)) }, ...(p.producto ? { producto: { descripcion: p.producto.descripcion, descripcion_corta: p.producto.corta, hash: h(p.producto.descripcion + p.producto.corta) } } : {}) } }), ...(p.producto ? { editor: p.producto.editor } : {}), ...(p.termino ? { segmentos: [], enlaces: [] } : {}) } };
    }
    if (ruta === '/operar') {
      const clave = String(b.clave);
      if (b.simular) {
        const n = this.cambios.length;
        const s = this.opera(b);
        if ('code' in s) return error(s.status, s.code);
        for (const c of this.cambios.slice(n).reverse()) c.repone();
        this.cambios.length = n;
        return { status: 200, body: { ok: true, simulado: true, repetido: false, cambios: s.cambios.map((c) => ({ id: 0, op: c.op, antes: c.antes, despues: c.despues })), errores: [] } };
      }
      // Como el plugin: la misma clave con otra petición no se admite.
      const pedido = JSON.stringify([b.objeto ?? null, b.ops]);
      if (this.claves.has(clave)) return this.pedidos.get(clave) === pedido ? { status: 200, body: { ...(this.claves.get(clave) as object), repetido: true } } : error(409, 'kiju_valor');
      const r = this.opera(b);
      if ('code' in r) return error(r.status, r.code);
      this.escrituras++;
      const body = { ok: true, simulado: false, repetido: false, cambios: r.cambios.map((c) => ({ id: c.id, op: c.op, antes: c.antes, despues: c.despues, ...(c.objeto ? { objeto: c.objeto } : {}) })), errores: [] };
      this.claves.set(clave, body);
      this.pedidos.set(clave, pedido);
      return { status: 200, body };
    }
    if (ruta === '/deshacer') {
      const c = this.cambios.find((x) => x.id === b.cambio);
      if (!c) return error(404, 'kiju_no_objeto');
      if (c.deshecho) return { status: 200, body: { ok: true, estado: 'ya_deshecho' } };
      c.deshecho = !this.divergen.has(c.op) && c.repone();
      return { status: 200, body: { ok: c.deshecho, estado: c.deshecho ? 'deshecho' : 'divergido' } };
    }
    if (ruta === '/comprobar') return { status: 200, body: { resultados: (b.cambios as number[]).map((id) => ({ id, estado: this.cambios.find((c) => c.id === id)?.deshecho ? 'deshecho' : 'vigente' })) } };
    return error(404, 'rest_no_route');
  }
  private suPortada(id: number) {
    const f = this.biblioteca.find((m) => m.id === this.portadas.get(id));
    return { imagen: f ? { id: f.id, url: f.url, alt: f.alt } : null, hash: h(`portada${f?.id ?? 0}`) };
  }
  private opera(b: Record<string, unknown>): { cambios: Guardado[] } | { status: number; code: string } {
    const p = b.objeto ? this.porId((b.objeto as { id: number }).id)?.[1] : null;
    const hechos: Guardado[] = [];
    let hashMenu: string | null = null;
    // Las referencias son las de antes de la petición, aunque una operación meta textos por medio.
    const orden = p ? [...p.trozos] : [];
    const apunta = (op: string, antes: unknown, despues: unknown, repone: () => boolean) => { const c = { id: this.cambios.length + 1, op, antes, despues, deshecho: false, repone }; this.cambios.push(c); hechos.push(c); };
    for (const o of b.ops as Record<string, string & number>[]) {
      if (o.op === 'copia.crear') {
        this.copias.push(this.cambios.length);
        apunta(o.op, null, null, () => true);
        continue;
      }
      if (o.op === 'redireccion.crear') {
        this.redir.set(o.desde, o.hasta);
        apunta(o.op, null, o.hasta, () => this.redir.delete(o.desde));
        continue;
      }
      if (o.op === 'contenido.crear') {
        const { titulo, bloques } = o as unknown as { titulo: string; bloques: { tipo: string; html?: string; items?: string[]; filas?: string[][] }[] };
        const path = `/${o.slug ?? `libre-${this.paginas.size}`}/`;
        this.categorias = (o.categorias as number[] | undefined) ?? [];
        if (this.paginas.has(path)) return { status: 400, code: 'kiju_valor' };
        const id = Math.max(0, ...[...this.paginas.values()].map((x) => x.id)) + 1;
        this.pagina(path, bloques.map((x) => ({ tipo: x.tipo, html: x.filas ? x.filas.flat().join(' ') : x.items ? x.items.map((i) => `<li>${i}</li>`).join('') : x.html! })), { id, titulo, estado: 'draft' });
        apunta(o.op, null, titulo, () => this.paginas.delete(path));
        hechos.at(-1)!.objeto = { tipo: 'entrada', id };
        continue;
      }
      if (o.op === 'migas.poner' || o.op === 'medicion.contactos' || o.op === 'comentarios.titulo') {
        const que = o.op === 'migas.poner' ? 'migas' : o.op === 'comentarios.titulo' ? 'comentarios' : 'medicion';
        const antes = this[que];
        if (o.hash !== h(`${que}${antes}`)) return { status: 409, code: 'kiju_cambiada' };
        this[que] = Boolean(o.activo);
        apunta(o.op, antes, o.activo, () => { this[que] = antes; return true; });
        continue;
      }
      if (o.op === 'seo.plantilla') {
        const { tipos } = this.titulos!;
        const k = String(o.tipo);
        const antes = tipos[k];
        if (o.hash !== h(antes)) return { status: 409, code: 'kiju_cambiada' };
        tipos[k] = antes.replace('[nombre]', String(o.marca));
        apunta(o.op, antes, tipos[k], () => { tipos[k] = antes; return true; });
        continue;
      }
      if (o.op === 'boton_fijo') {
        const antes = this.boton;
        if (o.hash !== h(`boton${JSON.stringify(antes)}`)) return { status: 409, code: 'kiju_cambiada' };
        this.boton = o.activo ? { texto: String(o.texto), url: String(o.url) } : null;
        apunta(o.op, antes, this.boton, () => { this.boton = antes; return true; });
        continue;
      }
      if (o.op === 'menu.anadir' || o.op === 'menu.editar') {
        const m = this.menus.find((x) => x.id === (b.objeto as { id: number }).id);
        if (!m) return { status: 404, code: 'kiju_no_objeto' };
        const anade = o.op === 'menu.anadir';
        // Todas las de una petición se miran contra el menú de antes; en uno clásico solo cabe un elemento nuevo por petición.
        if (o.hash !== (hashMenu ??= this.menuHash(m))) return { status: 409, code: 'kiju_cambiada' };
        if (anade && !m.bloques && hechos.some((c) => c.op === 'menu.anadir')) return { status: 400, code: 'kiju_valor' };
        if (anade) {
          const e = { id: m.bloques ? `x${this.cambios.length}` : 1000 + this.cambios.length, texto: o.texto, url: o.url, padre: o.padre ?? null };
          const tras = m.elementos.findIndex((x) => x.id === (o.despues_de ?? o.padre));
          m.elementos.splice(tras < 0 ? m.elementos.length : tras + 1, 0, e);
          apunta(o.op, null, e, () => { m.elementos = m.elementos.filter((x) => x.id !== e.id); return true; });
          continue;
        }
        const e = m.elementos.find((x) => x.id === o.elemento);
        if (!e) return { status: 400, code: 'kiju_valor' };
        const antes = { ...e };
        Object.assign(e, { ...(o.texto ? { texto: o.texto } : {}), ...(o.url ? { url: o.url } : {}) });
        apunta(o.op, antes, { ...e }, () => { Object.assign(e, antes); return true; });
        continue;
      }
      if (!p) return { status: 404, code: 'kiju_no_objeto' };
      if (o.op === 'hreflang') {
        const antes = p.idiomas ?? null;
        if (o.hash !== h(JSON.stringify(antes))) return { status: 409, code: 'kiju_cambiada' };
        p.idiomas = o.idiomas as unknown as Pagina['idiomas'];
        apunta(o.op, antes, o.idiomas, () => { p.idiomas = antes; return true; });
        continue;
      }
      if (o.op === 'termino.campos') {
        const x = p.termino;
        if (!x) return { status: 400, code: 'kiju_no_editable' };
        const antes = x.descripcion;
        if (o.hash !== h(p.titulo + antes)) return { status: 409, code: 'kiju_cambiada' };
        x.descripcion = o.descripcion;
        apunta(o.op, antes, o.descripcion, () => { x.descripcion = antes; return true; });
        continue;
      }
      if (o.op === 'producto.campos') {
        const x = p.producto;
        if (!x) return { status: 400, code: 'kiju_no_editable' };
        const antes = { ...x };
        if (o.hash !== h(antes.descripcion + antes.corta)) return { status: 409, code: 'kiju_cambiada' };
        Object.assign(x, { ...('descripcion' in o ? { descripcion: o.descripcion } : {}), ...('descripcion_corta' in o ? { corta: o.descripcion_corta } : {}) });
        apunta(o.op, antes, { ...x }, () => { Object.assign(x, antes); return true; });
        continue;
      }
      if (o.op === 'datos_estructurados') {
        const antes = p.datos;
        p.datos = o.jsonld;
        apunta(o.op, antes ?? null, o.jsonld, () => { p.datos = antes; return true; });
        continue;
      }
      if (o.op === 'contenido.terminos') {
        const antes = this.categorias;
        if (o.hash !== this.clase().hash) return { status: 409, code: 'kiju_cambiada' };
        this.categorias = o.terminos as unknown as number[];
        apunta(o.op, antes, o.terminos, () => { this.categorias = antes; return true; });
        continue;
      }
      if (o.op === 'portada.poner') {
        const antes = this.portadas.get(p.id);
        if (o.hash !== this.suPortada(p.id).hash) return { status: 409, code: 'kiju_cambiada' };
        if (!this.biblioteca.some((m) => m.id === Number(o.medio_id))) return { status: 422, code: 'kiju_valor' };
        this.portadas.set(p.id, Number(o.medio_id));
        apunta(o.op, antes ?? null, o.medio_id, () => { if (antes) this.portadas.set(p.id, antes); else this.portadas.delete(p.id); return true; });
        continue;
      }
      if (o.op === 'contenido.mudar') {
        const [vieja] = this.porId(p.id)!;
        if (o.hash !== h(vieja)) return { status: 409, code: 'kiju_cambiada' };
        const nueva = vieja.replace(/[^/]+\/$/, `${o.slug}/`);
        if (this.paginas.has(nueva)) return { status: 422, code: 'kiju_valor' };
        const pasa = (de: string, a: string) => { this.paginas.delete(de); this.paginas.set(a, p); };
        pasa(vieja, nueva);
        this.redir.set(vieja, this.origen + nueva);
        apunta(o.op, { slug: vieja, url: this.origen + vieja }, { slug: nueva, url: this.origen + nueva }, () => { if (this.paginas.has(vieja)) return false; this.redir.delete(vieja); pasa(nueva, vieja); return true; });
        continue;
      }
      if (o.op === 'contenido.campos') {
        if (o.hash !== h(this.porId(p.id)![0])) return { status: 409, code: 'kiju_cambiada' };
        const antes = p.titulo;
        p.titulo = o.titulo!;
        apunta(o.op, antes, o.titulo, () => { p.titulo = antes; return true; });
        continue;
      }
      if (o.op === 'contenido.estado') {
        const antes = p.estado;
        if (antes !== o.hash_estado) return { status: 409, code: 'kiju_cambiada' };
        p.estado = o.estado;
        apunta(o.op, antes, o.estado, () => { p.estado = antes; return true; });
        continue;
      }
      if (o.op === 'meta') {
        if (o.hash !== this.metaHash(p)) return { status: 409, code: 'kiju_cambiada' };
        const antes = { t: p.titulo, d: p.descripcion, c: p.canonical, n: p.noindex };
        if (o.titulo) p.titulo = o.titulo;
        if (o.descripcion) p.descripcion = o.descripcion;
        if ('canonical' in o) p.canonical = o.canonical;
        if ('noindex' in o) p.noindex = o.noindex as unknown as boolean | null;
        apunta(o.op, antes, null, () => { p.titulo = antes.t; p.descripcion = antes.d; p.canonical = antes.c; p.noindex = antes.n; return true; });
        continue;
      }
      const t = orden[Number(String(o.ref).split(':')[1])];
      if (o.op === 'enlace.editar') {
        // Si antes se ha quitado otro del mismo párrafo, la posición ya no vale: se busca por su contenido.
        const todos = t ? [...t.html.matchAll(/<a href="[^"]*"[^>]*>.*?<\/a>/g)].map((m) => m[0]) : [];
        const suyo = todos[Number(String(o.ref).split(':a')[1])];
        const viejo = suyo && h(suyo) === o.hash ? suyo : todos.find((x) => h(x) === o.hash);
        if (!viejo || h(viejo) !== o.hash) return { status: 409, code: 'kiju_cambiada' };
        const antes = t.html;
        t.html = antes.replace(viejo, () => {
          if (o.quitar) return viejo.replace(/^<a [^>]*>|<\/a>$/g, '');
          const x = 'rel' in o ? viejo.replace(/ rel="[^"]*"/, o.rel ? ` rel="${o.rel}"` : '') : viejo;
          return o.url ? x.replace(/href="[^"]*"/, () => `href="${o.url}"`) : x;
        });
        const despues = t.html;
        apunta(o.op, viejo, despues, () => { if (t.html !== despues) return false; t.html = antes; return true; });
        continue;
      }
      if (!t || h(t.html) !== o.hash) return { status: 409, code: 'kiju_cambiada' };
      if (o.op === 'texto.nivel') {
        const tipo = t.tipo;
        t.tipo = `h${o.nivel}`;
        apunta(o.op, tipo, t.tipo, () => { t.tipo = tipo; return true; });
        continue;
      }
      if (o.op === 'texto.insertar') {
        const nuevos = (o.bloques as unknown as { tipo: string; html?: string; items?: string[] }[]).map((x) => ({ tipo: x.tipo, html: x.items ? x.items.map((i) => `<li>${i}</li>`).join('') : x.html! }));
        p.trozos.splice(p.trozos.indexOf(t) + (o.posicion === 'antes' ? 0 : 1), 0, ...nuevos);
        apunta(o.op, null, nuevos.map((x) => x.html).join('\n'), () => { p.trozos = p.trozos.filter((x) => !nuevos.includes(x)); return true; });
        continue;
      }
      if (o.op === 'texto.borrar') {
        const i = p.trozos.indexOf(t);
        p.trozos.splice(i, 1);
        apunta(o.op, t.html, null, () => { p.trozos.splice(i, 0, t); return true; });
        continue;
      }
      const antes = t.html;
      if (o.op === 'texto.enlace') {
        const partes = t.html.split(o.ancla);
        if (partes.length <= o.n) return { status: 409, code: 'kiju_no_encontrado' };
        t.html = `${partes.slice(0, o.n).join(o.ancla)}<a href="${o.url}">${o.ancla}</a>${partes.slice(o.n).join(o.ancla)}`;
      } else if (o.op === 'texto.sustituir') t.html = o.html;
      else return { status: 400, code: 'kiju_sin_capacidad' };
      const despues = t.html;
      apunta(o.op, antes, despues, () => { if (t.html !== despues) return false; t.html = antes; return true; });
    }
    return { cambios: hechos };
  }
}
