// La web de mentira, ampliada con lo que tocan estas habilidades: cabecera y pie, imágenes, iconos, secciones y plugins.
// Aquí el ensayo («simular») no escribe nada, como en el plugin de verdad.
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites, type WebSite } from '@/lib/db/schema';
import { decodificar } from '@/lib/web/runs/rules';
import { WebFalsa } from './web-runs-sim';

const h = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
type Trozo = { tipo: string; html: string };
type Caja = { trozos: Trozo[] };
type Op = Record<string, string> & { op: string; n?: number; seccion?: { titulo?: string; texto?: string; boton?: { texto: string; url: string }; elementos?: { titulo?: string; texto: string; autor?: string; origen?: string }[] } };
const MIAS = new Set(['texto.enlace', 'texto.sustituir', 'enlace.editar', 'imagen.alt', 'imagen.carga', 'imagen.optimizar', 'plugin.actualizar', 'seccion.insertar']);
const LINK = /<a [^>]*>.*?<\/a>/g;
const IMG = /<img [^>]*>/g;
const atr = (tag: string, k: string) => new RegExp(` ${k}="([^"]*)"`).exec(tag)?.[1] ?? null;
const pon = (tag: string, k: string, v: string | null) => { const sin = tag.replace(new RegExp(` ${k}="[^"]*"`), ''); return v === null ? sin : sin.replace(/^<(\w+)/, `<$1 ${k}="${v}"`); };

export class WebFalsaC extends WebFalsa {
  plantillas: (Caja & { id: string; zona: string; estado?: string; editable?: boolean })[] = [];
  medios: { id: number; url: string; kb: number; ahorra: number; usado: string[]; fija?: boolean }[] = [];
  plugins: { archivo: string; nombre: string; version: string; disponible: string | null; bloqueado?: boolean }[] = [];
  /** Fotos de la biblioteca. En la página se pinta su texto de ahora: `<img data-foto="7">`. */
  fotos: { id: number; src: string; alt: string }[] = [];
  /** Lo que pone el tema dentro del contenido de cada página. */
  deTema: Record<string, string> = {};
  lang = 'es';
  /** Lo que pone el tema: no sale en ninguna plantilla. */
  tema = '';
  constructor() {
    super();
    this.capacidades = [...this.capacidades, 'copia.crear', 'imagen.carga', 'imagen.optimizar', 'plugin.actualizar', 'seccion.insertar@gutenberg'];
    const [http, fetcher] = [this.http, this.fetcher];
    this.fetcher = async (u) => (this.medios.some((m) => m.url === u.replace(/[?&]kiju=.*$/, '')) ? { ...(await fetcher(`${this.origen}/`)), status: 200, body: null, location: null, contentType: 'image/jpeg' } : fetcher(u));
    this.http = async (req) => {
      const ruta = new URL(req.url).searchParams.get('rest_route')!.replace('/kijutech/v2', '');
      const b = req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
      const mia = this.averia?.(ruta, b) ? null : this.mia(ruta, b);
      if (mia) return { status: mia.status, body: JSON.stringify(mia.body) };
      const r = await http(req);
      if (ruta !== '/leer' || r.status !== 200) return r;
      const caja = this.caja(b.objeto)!;
      return { ...r, body: JSON.stringify({ ...JSON.parse(r.body), ...this.partes(caja) }) };
    };
  }
  html(path: string): string {
    const de = (z: string) => this.plantillas.filter((p) => p.zona === z && p.estado !== 'draft').map((p) => pinta(p.trozos)).join('');
    return super.html(path).replace('<html>', `<html lang="${this.lang}">`).replace('<body>', `<body><header>${de('cabecera')}</header>${this.deTema[path] ?? ''}`).replace('</body>', `<footer>${de('pie')}${this.tema}</footer></body>`).replace(/<img data-foto="(\d+)"/g, (_m, id) => { const f = this.fotos.find((x) => x.id === Number(id))!; return `<img width="800" class="wp-image-${id}" src="${f.src}" alt="${f.alt}"`; });
  }
  private caja(o: unknown): Caja | undefined {
    const { tipo, id } = o as { tipo: string; id: unknown };
    return tipo === 'plantilla' ? this.plantillas.find((p) => p.id === id) : [...this.paginas.values()].find((p) => p.id === id);
  }
  private partes({ trozos }: Caja) {
    const segmentos = trozos.map((t, i) => ({ ref: `c:${i}`, tipo: t.tipo, html: t.html, texto: decodificar(t.html.replace(/<[^>]+>/g, '')), hash: h(t.html), enlazable: t.tipo === 'p', editable: true }));
    return {
      segmentos,
      enlaces: segmentos.flatMap((s) => [...s.html.matchAll(LINK)].map(([m], i) => ({ ref: `${s.ref}:a${i}`, url: atr(m, 'href'), texto: m.replace(/<[^>]*>/g, ''), rel: atr(m, 'rel'), hash: h(m) }))),
      imagenes: segmentos.flatMap((s) => [...s.html.matchAll(IMG)].map(([m], i) => ({ ref: `${s.ref}:i${i}`, src: atr(m, 'src'), alt: atr(m, 'alt') ?? '', medio_id: null, hash: h(m) })))
    };
  }
  private mia(ruta: string, b: Record<string, unknown>): { status: number; body: unknown } | null {
    if (ruta === '/estructura') return { status: 200, body: { menus: [], plantillas: this.plantillas.map((p) => ({ objeto: { tipo: 'plantilla', id: p.id }, nombre: p.id, zona: p.zona, editable: p.editable !== false, motivo: null })) } };
    if (ruta === '/salud') return { status: 200, body: { php: '8.2.30', plugins: this.plugins } };
    if (ruta === '/medios') { const m = this.medios.filter((x) => x.kb >= Number(b.minimo_kb ?? 0)); const n = Number(b.por_pagina); return { status: 200, body: { total: m.length, medios: m.slice((Number(b.pagina) - 1) * n, Number(b.pagina) * n).map((x) => ({ objeto: { tipo: 'medio', id: x.id }, url: x.url, kb: x.kb, hash: h(`${x.id}|${x.kb}`), usado_en: x.usado.map((p) => ({ url: this.origen + p })) })) } }; }
    if (ruta === '/leer' && (b.objeto as { tipo: string }).tipo === 'plantilla') {
      const p = this.plantillas.find((x) => x.id === (b.objeto as { id: string }).id)!;
      return { status: 200, body: { objeto: b.objeto, url: `${this.origen}/`, titulo: p.id, estado: p.estado ?? 'publish', editor: 'gutenberg', meta: null, ...this.partes(p) } };
    }
    const foto = (b.objeto as { tipo?: string } | undefined)?.tipo === 'medio' ? this.fotos.find((x) => x.id === (b.objeto as { id: number }).id) : undefined;
    if (ruta === '/leer' && foto) return { status: 200, body: { objeto: b.objeto, url: foto.src, titulo: 'foto', segmentos: [], enlaces: [], meta: null, imagenes: [{ ref: 'c:img0', src: foto.src, alt: foto.alt, medio_id: foto.id, hash: h(foto.src + foto.alt) }] } };
    const ops = b.ops as Op[] | undefined;
    if (ruta !== '/operar' || !ops!.every((o) => MIAS.has(o.op))) return null;
    const clave = String(b.clave);
    if (!b.simular && this.claves.has(clave)) return { status: 200, body: { ...(this.claves.get(clave) as object), repetido: true } };
    const hace: { op: string; antes: unknown; despues: unknown; va: () => void; repone: () => boolean }[] = [];
    const caja = b.objeto && (b.objeto as { tipo: string }).tipo !== 'medio' ? this.caja(b.objeto) : null;
    const nuevos = new Map<Trozo, { ini: number; fin: number; por: string }[]>();
    const no = (status: number, code: string) => ({ status, body: { code, message: code } });
    for (const o of ops!) {
      if (o.op === 'plugin.actualizar') {
        const p = this.plugins.find((x) => x.archivo === o.archivo);
        if (!p) return no(404, 'kiju_no_objeto');
        if (p.version !== o.version_actual) return no(409, 'kiju_cambiada');
        if (p.bloqueado || !p.disponible) return no(400, 'kiju_no_editable');
        const [antes, hay] = [p.version, p.disponible];
        hace.push({ op: o.op, antes, despues: hay, va: () => { p.version = hay; p.disponible = null; }, repone: () => { p.version = antes; p.disponible = hay; return true; } });
        continue;
      }
      if (o.op === 'imagen.optimizar') {
        const m = this.medios.find((x) => x.id === (b.objeto as { id: number }).id);
        if (!m) return no(404, 'kiju_no_objeto');
        if (h(`${m.id}|${m.kb}`) !== o.hash) return no(409, 'kiju_cambiada');
        if (m.fija) return no(400, 'kiju_no_editable');
        if (m.ahorra < 0.1) return no(400, 'kiju_valor');
        const [kb, queda, ahorra] = [m.kb, Math.round(m.kb * (1 - m.ahorra)), m.ahorra];
        hace.push({ op: o.op, antes: { kb }, despues: { kb: queda }, va: () => { m.kb = queda; m.ahorra = 0; }, repone: () => { m.kb = kb; m.ahorra = ahorra; return true; } });
        continue;
      }
      if (o.op === 'imagen.alt' && foto) {
        if (h(foto.src + foto.alt) !== o.hash) return no(409, 'kiju_cambiada');
        const antes = foto.alt;
        hace.push({ op: o.op, antes, despues: o.alt, va: () => { foto.alt = o.alt; }, repone: () => { foto.alt = antes; return true; } });
        continue;
      }
      const t = caja?.trozos[Number(o.ref.split(':')[1])];
      if (!caja || !t) return no(409, 'kiju_cambiada');
      if (o.op === 'seccion.insertar') {
        if (h(t.html) !== o.hash) return no(409, 'kiju_cambiada');
        const s = o.seccion!;
        const cta = { tipo: 'section', html: `<h2>${s.titulo ?? ''}</h2><p>${s.texto ?? ''}</p>${(s.elementos ?? []).map((x) => (x.titulo ? `<h3>${x.titulo}</h3>` : '') + `<p>${x.texto}</p>` + (x.autor ? `<cite>${x.autor}, ${x.origen}</cite>` : '')).join('')}${s.boton ? `<a href="${s.boton.url}">${s.boton.texto}</a>` : ''}` };
        hace.push({ op: o.op, antes: null, despues: cta.html, va: () => { caja.trozos.splice(caja.trozos.indexOf(t) + 1, 0, cta); }, repone: () => { caja.trozos = caja.trozos.filter((x) => x !== cta); return true; } });
        continue;
      }
      const cambia = (ini: number, viejo: string, por: string) => nuevos.set(t, [...(nuevos.get(t) ?? []), { ini, fin: ini + viejo.length, por }]);
      const [re, sub] = o.op === 'imagen.carga' || o.op === 'imagen.alt' ? [IMG, ':i'] : [LINK, ':a'];
      if (o.op === 'imagen.carga' || o.op === 'imagen.alt' || o.op === 'enlace.editar') {
        const m = [...t.html.matchAll(re)][Number(o.ref.split(sub)[1])];
        if (!m || h(m[0]) !== o.hash) return no(409, 'kiju_cambiada');
        if (m[0].includes('data-divi')) return no(400, 'kiju_sin_capacidad');
        cambia(m.index, m[0], o.op === 'imagen.alt' ? pon(m[0], 'alt', o.alt) : o.op === 'imagen.carga' ? pon(pon(m[0], 'loading', o.carga === 'normal' ? 'eager' : 'lazy'), 'fetchpriority', o.prioridad ? 'high' : null) : o.url ? pon(m[0], 'href', o.url) : o.aria !== undefined ? pon(m[0], 'aria-label', o.aria) : pon(m[0], 'rel', o.rel || null));
        continue;
      }
      if (h(t.html) !== o.hash) return no(409, 'kiju_cambiada');
      if (o.op === 'texto.sustituir') { cambia(0, t.html, o.html); continue; }
      // Cuenta las apariciones fuera de los enlaces, como el plugin.
      let [quedan, en, enlace, hecho] = [o.n ?? 1, 0, 0, false];
      for (const x of t.html.split(/(<[^>]*>)/)) {
        if (/^<a[\s>]/.test(x)) enlace++;
        else if (x === '</a>') enlace--;
        else if (x[0] !== '<' && !enlace) for (let i = x.indexOf(o.ancla); i >= 0; i = x.indexOf(o.ancla, i + o.ancla.length)) if (--quedan === 0) { cambia(en + i, o.ancla, `<a href="${o.url}">${o.ancla}</a>`); hecho = true; }
        en += x.length;
      }
      if (!hecho) return no(409, 'kiju_no_encontrado');
    }
    for (const [t, rs] of nuevos) {
      const antes = t.html;
      const despues = [...rs].sort((a, c) => c.ini - a.ini).reduce((s, r) => s.slice(0, r.ini) + r.por + s.slice(r.fin), antes);
      hace.push({ op: ops![0].op, antes, despues, va: () => { t.html = despues; }, repone: () => { if (t.html !== despues) return false; t.html = antes; return true; } });
    }
    if (b.simular) return { status: 200, body: { ok: true, simulado: true, repetido: false, cambios: hace.map((x) => ({ id: null, op: x.op, antes: x.antes, despues: x.despues })), errores: [] } };
    const cambios = hace.map((x) => { x.va(); const c = { id: this.cambios.length + 1, op: x.op, antes: x.antes, despues: x.despues, deshecho: false, repone: x.repone }; this.cambios.push(c); return { id: c.id, op: c.op, antes: c.antes, despues: c.despues }; });
    this.escrituras++;
    const body = { ok: true, simulado: false, repetido: false, cambios, errores: [] };
    this.claves.set(clave, body);
    return { status: 200, body };
  }
}
const pinta = (ts: Trozo[]) => ts.map((t) => `<${t.tipo}>${t.html}</${t.tipo}>`).join('');

/** El banco de siempre, con esta web. */
export async function otraWebC(b: { otraWeb: () => Promise<void>; web: WebFalsa; site: WebSite }, sabe?: string[]): Promise<WebFalsaC> {
  await b.otraWeb();
  const w = new WebFalsaC();
  b.web = w;
  await db.update(webSites).set({ env: { capacidades: sabe ?? w.capacidades } }).where(eq(webSites.id, b.site.id));
  return w;
}
