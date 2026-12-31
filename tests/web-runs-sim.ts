// Una web de WordPress de mentira que habla el protocolo 2 del conector, para probar el motor de trabajos sin red.
import { createHash } from 'node:crypto';
import type { FetchResult, Fetcher } from '@/lib/core/crawler';
import type { HttpFn } from '@/lib/web/http';
import { decodificar } from '@/lib/web/runs/rules';

type Pagina = { id: number; titulo: string; descripcion: string; estado: string; trozos: { tipo: string; html: string }[] };
type Guardado = { id: number; op: string; antes: unknown; despues: unknown; deshecho: boolean; repone: () => boolean };
const h = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);

export class WebFalsa {
  paginas = new Map<string, Pagina>();
  redir = new Map<string, string>();
  cambios: Guardado[] = [];
  claves = new Map<string, unknown>();
  escrituras = 0;
  /** Cuántos cambios había al hacer cada copia. */
  copias: number[] = [];
  capacidades = ['texto.enlace@gutenberg', 'texto.sustituir@gutenberg', 'texto.insertar@gutenberg', 'texto.nivel@gutenberg', 'enlace.editar', 'imagen.alt', 'meta', 'redireccion.crear', 'contenido.estado'];
  /** Averías que se quieran probar: se llama antes de cada petición al plugin. */
  averia: ((ruta: string, body: Record<string, unknown>) => { status: number; body: string } | null) | null = null;
  /** Después de escribir pero sin contestar: la red se corta con el trabajo hecho. */
  cortaTras: ((ruta: string) => boolean) | null = null;
  /** Lo que ve la gente, por si se quiere romper una página. */
  pinta: ((path: string, html: string) => { status: number; html: string }) | null = null;
  constructor(public origen = 'https://ejemplo.test') {}

  pagina(path: string, trozos: (string | { tipo: string; html: string })[], extra: Partial<Pagina> = {}) {
    this.paginas.set(path, { id: this.paginas.size + 1, titulo: `Página ${path}`, descripcion: '', estado: 'publish', trozos: trozos.map((t) => (typeof t === 'string' ? { tipo: 'p', html: t } : t)), ...extra });
  }
  html(path: string): string {
    const p = this.paginas.get(path)!;
    return `<html><head><title>${p.titulo}</title><meta name="description" content="${p.descripcion}"></head><body><main>${p.trozos.map((t) => `<${t.tipo}>${t.html}</${t.tipo}>`).join('')}</main></body></html>`;
  }
  private porId = (id: unknown) => [...this.paginas.entries()].find(([, p]) => p.id === id);
  private segs = (p: Pagina) => p.trozos.map((t, i) => ({ ref: `c:${i}`, tipo: t.tipo, html: t.html, texto: decodificar(t.html.replace(/<[^>]+>/g, '')), hash: h(t.html), enlazable: t.tipo === 'p', editable: true }));
  private metaHash = (p: Pagina) => h(`${p.titulo}|${p.descripcion}`);

  fetcher: Fetcher = async (url) => {
    const u = new URL(url);
    const r = (status: number, body: string | null, location: string | null = null): FetchResult => ({ status, location, contentType: 'text/html', xRobots: null, body, bytes: 0, ms: 1 }) as FetchResult;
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
    if (ruta === '/resolver') return { status: 200, body: { resultados: (b.urls as string[]).map((url) => { const p = this.paginas.get(new URL(url).pathname); return { url, objeto: p ? { tipo: 'entrada', id: p.id } : null, estado: p?.estado, titulo: p?.titulo, editable: true }; }) } };
    if (ruta === '/contenidos') {
      const todas = [...this.paginas.entries()].map(([path, p]) => ({ objeto: { tipo: 'entrada', id: p.id }, url: this.origen + path, titulo: p.titulo, estado: p.estado }));
      const n = Number(b.por_pagina);
      return { status: 200, body: { total: todas.length, contenidos: todas.slice((Number(b.pagina) - 1) * n, Number(b.pagina) * n) } };
    }
    if (ruta === '/leer') {
      const e = this.porId((b.objeto as { id: number }).id);
      if (!e) return error(404, 'kiju_no_objeto');
      const [path, p] = e;
      const segmentos = this.segs(p);
      const enlaces = segmentos.flatMap((s) => [...s.html.matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g)].map((m, i) => ({ ref: `${s.ref}:a${i}`, url: m[1], texto: m[2], rel: /rel="([^"]*)"/.exec(m[0])?.[1] ?? null, hash: h(m[0]) })));
      return { status: 200, body: { objeto: b.objeto, url: this.origen + path, titulo: p.titulo, slug: path, estado: p.estado, editor: 'gutenberg', huella: h(this.html(path)), segmentos, imagenes: [], enlaces, meta: { titulo: p.titulo, descripcion: p.descripcion, canonical: null, noindex: false, fuente: 'yoast', hash: this.metaHash(p) }, h1: null } };
    }
    if (ruta === '/operar') {
      const clave = String(b.clave);
      if (this.claves.has(clave)) return { status: 200, body: { ...(this.claves.get(clave) as object), repetido: true } };
      const r = this.opera(b);
      if ('code' in r) return error(r.status, r.code);
      this.escrituras++;
      const body = { ok: true, simulado: false, repetido: false, cambios: r.cambios.map((c) => ({ id: c.id, op: c.op, antes: c.antes, despues: c.despues })), errores: [] };
      this.claves.set(clave, body);
      return { status: 200, body };
    }
    if (ruta === '/deshacer') {
      const c = this.cambios.find((x) => x.id === b.cambio);
      if (!c) return error(404, 'kiju_no_objeto');
      if (c.deshecho) return { status: 200, body: { ok: true, estado: 'ya_deshecho' } };
      c.deshecho = c.repone();
      return { status: 200, body: { ok: c.deshecho, estado: c.deshecho ? 'deshecho' : 'divergido' } };
    }
    if (ruta === '/comprobar') return { status: 200, body: { resultados: (b.cambios as number[]).map((id) => ({ id, estado: this.cambios.find((c) => c.id === id)?.deshecho ? 'deshecho' : 'vigente' })) } };
    return error(404, 'rest_no_route');
  }
  private opera(b: Record<string, unknown>): { cambios: Guardado[] } | { status: number; code: string } {
    const p = b.objeto ? this.porId((b.objeto as { id: number }).id)?.[1] : null;
    const hechos: Guardado[] = [];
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
      if (!p) return { status: 404, code: 'kiju_no_objeto' };
      if (o.op === 'contenido.estado') {
        const antes = p.estado;
        if (antes !== o.hash_estado) return { status: 409, code: 'kiju_cambiada' };
        p.estado = o.estado;
        apunta(o.op, antes, o.estado, () => { p.estado = antes; return true; });
        continue;
      }
      if (o.op === 'meta') {
        if (o.hash !== this.metaHash(p)) return { status: 409, code: 'kiju_cambiada' };
        const antes = { t: p.titulo, d: p.descripcion };
        if (o.titulo) p.titulo = o.titulo;
        if (o.descripcion) p.descripcion = o.descripcion;
        apunta(o.op, antes, null, () => { p.titulo = antes.t; p.descripcion = antes.d; return true; });
        continue;
      }
      const t = p.trozos[Number(String(o.ref).split(':')[1])];
      if (o.op === 'enlace.editar') {
        const viejo = t && [...t.html.matchAll(/<a href="[^"]+"[^>]*>.*?<\/a>/g)][Number(String(o.ref).split(':a')[1])]?.[0];
        if (!viejo || h(viejo) !== o.hash) return { status: 409, code: 'kiju_cambiada' };
        const antes = t.html;
        t.html = antes.replace(viejo, () => viejo.replace(/ rel="[^"]*"/, o.rel ? ` rel="${o.rel}"` : ''));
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
