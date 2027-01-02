import 'server-only';

// Módulo Web · poner un artículo en la web con el plugin de Brain (1 ene 2027; lib/core/entradas.ts). Crea el borrador, lo
// publica cuando una persona lo decide, mira cómo ha quedado y lo devuelve a borrador si se lo piden. Sin IA.
import { createHash, randomUUID } from 'node:crypto';
import { extractPage, sameSite } from '@/lib/core/crawl-extract';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { publicFetch, resolvesPublic } from '@/lib/core/net';
import { EntradaError, registerEntradasWeb, type EntradaEstado, type EntradasDonde, type EntradasPuede, type EntradasWeb, type FotoWeb } from '@/lib/core/entradas';
import type { WebSite } from '@/lib/db/schema';
import { articuloABloques } from '@/lib/web/articulo-bloques';
import type { ConnectorSite } from '@/lib/web/connector';
import { norm } from '@/lib/web/habilidades/comun';
import { sinHtml } from '@/lib/web/habilidades/comun/tienda';
import type { HttpFn } from '@/lib/web/http';
import { refrescar } from '@/lib/web/runs/entorno';
import { mirar, webLista } from '@/lib/web/runs/motor';
import { ConectorError, leer, llamar, operar, sabe, type Leido, type Objeto, type Op } from '@/lib/web/runs/protocolo';
import { capacidadesDe, webDeProyecto } from '@/lib/web/runs/register';
import { connection, connectorFor, getWebSettings, logOperation } from '@/lib/web/store';

/** Probada en real el 1 ene 2027 con Elementor (decoranwo.com) y con Divi (muynoni.com): crear, publicar, quitar y volver a publicar. */
export const FASE: 'probada' | 'en_prueba' = 'probada';
/** El nombre con el que se apaga en una web. */
export const CLAVE = 'articulo';
const NECESITA = ['contenido.crear', 'contenido.estado'];
const MAX_BLOQUES = 200;
const MAX_FOTOS = 6;
/** Con menos, se buscan más por lo que dice el texto: a uno de maceteros de exterior solo le salía una piscina. */
const POCAS = 3;
const CORTAS = new Set('para como con del las los una uno unos unas por que sus son mas muy sin sobre entre desde hasta ideas idea guia mejor mejores tipos consejos elegir'.split(' '));
type Medio = { objeto: Objeto; url: string; miniatura?: string; titulo?: string; ancho: number | null; alto: number | null; alt: string; usado_en: unknown[]; /** De 0 a 1, frente a la que más se parece. */ parecido?: number };
/** Con qué palabras se busca una foto del tema. */
export const palabrasDe = (tema: string, max = 10): string[] => [...new Set(tema.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !CORTAS.has(w)))].slice(0, max);
/** Como en el plugin, sin género ni número: «sillas» y «silla» son la misma. */
const raiz = (w: string) => (w.length > 3 ? w.replace(/(es|os|as|s|e|a|o)$/, '') : w).slice(0, 6);
const nombreDe = (url: string) => (url.split('/').pop() ?? '').replace(/\.\w+$/, '').replace(/[-_]+/g, ' ');
/** Cuánto puede quedarse por detrás de la que mejor encaja. */
const PARECIDO = 0.6;
/** Apaisadas y del tema; antes las que no salen en ninguna página y las que Google enseña en grande (1.200 px). El resto del orden es el de la web;
 *  si empatan, la que lleva la palabra que más repite el artículo: a uno de papel pintado le salía primero una barandilla «pintada». */
export function fotosDe(todas: Medio[], texto?: { tema: string[]; otras: string[] }, orden: string[] = []): FotoWeb[] {
  // De las que solo repite el texto hacen falta dos: por «barra» sola salía una barra de labios.
  const una = new Set(texto?.tema.map(raiz));
  const dos = new Set(texto?.otras.map(raiz));
  const suyas = (m: Medio) => new Set(palabrasDe(`${m.titulo ?? ''} ${m.alt} ${nombreDe(m.url)}`, 60).map(raiz));
  const repite = orden.map(raiz);
  const puesto = (m: Medio) => { const t = suyas(m); const n = repite.findIndex((r) => t.has(r)); return n < 0 ? repite.length : n; };
  const medios = texto ? todas.filter((m) => { const t = suyas(m); return [...una].some((r) => t.has(r)) || [...dos].filter((r) => t.has(r)).length >= 2; }) : todas;
  const tope = Math.max(...medios.map((m) => m.parecido ?? 1), 0);
  return medios
    .filter((m) => m.ancho && m.alto && m.ancho >= m.alto * 1.2 && /^https?:\/\//.test(m.url) && (m.parecido ?? 1) >= PARECIDO * tope)
    .map((m, i) => ({ m, i, p: puesto(m), n: (m.usado_en.length ? 2 : 0) + (m.ancho! < 1200 ? 1 : 0) }))
    .sort((a, b) => a.n - b.n || (b.m.parecido ?? 1) - (a.m.parecido ?? 1) || a.p - b.p || a.i - b.i)
    .slice(0, MAX_FOTOS)
    .map(({ m }) => ({ id: m.objeto.id, url: m.url, miniatura: m.miniatura || m.url, alt: m.alt || m.titulo || nombreDe(m.url), usos: m.usado_en.length }));
}
type Deps = { http?: HttpFn; fetcher?: Fetcher; espera?: number; /** Lo que WordPress enseña a cualquiera en su API. Null: no contesta o está cerrada. */ publico?: (url: string) => Promise<unknown> };
type Abierta = { site: WebSite; http: HttpFn; sitio: ConnectorSite };

const objetoDe = (id: number): Objeto => ({ tipo: 'entrada', id, subtipo: 'post' });
const resumen = (...x: unknown[]) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32);
/** WordPress cambia las comillas, los puntos suspensivos y los guiones al pintar. */
const igualable = (s: string | null | undefined) => norm(s).replace(/[«»"“”„'‘’`´]/g, '').replace(/…/g, '...').replace(/[–—]|--+/g, '-').replace(/\s+/g, ' ');
/** Una dirección mal escrita no impide crear el borrador. */
const legible = (ruta: string) => {
  try {
    return decodeURI(ruta);
  } catch {
    return '';
  }
};
const publico = async (url: string): Promise<unknown> => {
  if (!(await resolvesPublic(url))) return null;
  const r = await publicFetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  return r.ok ? r.json() : null;
};
/** La categoría que más se repite entre los artículos a los que enlaza este; si empatan, la del primero. */
export function categoriaDe(slugs: string[], posts: unknown): number | null {
  const suyas = (Array.isArray(posts) ? posts : []).flatMap((p: { slug?: unknown; categories?: unknown }) => {
    const i = slugs.indexOf(String(p?.slug ?? ''));
    return i < 0 || !Array.isArray(p.categories) ? [] : p.categories.filter((c): c is number => Number.isInteger(c)).map((c) => ({ c, i }));
  });
  const veces = (c: number) => suyas.filter((x) => x.c === c).length;
  return suyas.sort((a, b) => veces(b.c) - veces(a.c) || a.i - b.i)[0]?.c ?? null;
}
const estadoDe = (e: string): EntradaEstado['estado'] => (e === 'publish' ? 'publicada' : e === 'draft' || e === 'pending' ? 'borrador' : 'otro');

export function entradas(deps: Deps = {}): EntradasWeb {
  async function abrir(tenantId: string, d: EntradasDonde, actuar: boolean): Promise<Abierta | Exclude<EntradasPuede, { ok: true }>> {
    const no = (message: string, parada = false) => ({ ok: false as const, parada, message });
    const s = await getWebSettings(tenantId);
    if (!s.enabled || s.mode !== 'real') return no('Los trabajos en webs están apagados.');
    let site = await webDeProyecto(tenantId, d.projectId, d.webUrl);
    if (!site || !site.connectorSecret || !site.checkedAt) return no('Conecta la web para que lo haga Brain.');
    if (FASE === 'en_prueba' && !site.testSite) return no('Brain todavía está aprendiendo a hacer esto: de momento, a mano.');
    if (site.clientId && d.clientId && site.clientId !== d.clientId) return no('Esa web está asignada a otro cliente en Webs.', true);
    const pega = await webLista(tenantId, site, CLAVE);
    if (pega) return no(pega, true);
    const c = await connection(tenantId);
    const http = deps.http ?? c.http;
    if (actuar && !sabe(capacidadesDe(site), NECESITA)) site = await refrescar(tenantId, site, deps.http);
    if (!sabe(capacidadesDe(site), NECESITA)) return no('El plugin de esa web no puede crear ni publicar entradas. Míralo en WordPress, en Ajustes → Kijutech.', true);
    const sitio = connectorFor(site);
    return sitio ? { site, http, sitio } : no('La web no está conectada.', true);
  }
  /** Lo que falla en la web se dice con palabras; lo demás sigue siendo un error nuestro. */
  async function en<T>(tenantId: string, d: EntradasDonde, fn: (a: Abierta) => Promise<T>): Promise<T> {
    const a = await abrir(tenantId, d, true);
    if ('ok' in a) throw new EntradaError(a.message);
    try {
      return await fn(a);
    } catch (e) {
      if (e instanceof ConectorError) throw new EntradaError(e.message);
      throw e;
    }
  }
  const lee = async (a: Abierta, id: number): Promise<Leido | null> => {
    try {
      return await leer(a.http, a.sitio, objetoDe(id));
    } catch (e) {
      if (e instanceof ConectorError && e.code === 'kiju_no_objeto') return null;
      throw e;
    }
  };
  const mira: EntradasWeb['mirar'] = async (url, titulo) => {
    let pega = '';
    // Algunas webs tardan unos segundos en enseñar lo recién publicado.
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, deps.espera ?? 4_000));
      const r = await mirar(deps.fetcher ?? safeFetcher, url, true).catch(() => null);
      if (!r?.status) pega = 'La página no responde.';
      else if (r.status !== 200 || !r.html) pega = `La página no se abre (error ${r.status}).`;
      else {
        const p = extractPage(r.html, url);
        if (/noindex|\bnone\b/.test(p.robotsMeta ?? '')) return 'La página lleva una orden para no salir en Google («noindex»). Quítala en WordPress.';
        if (titulo && ![p.title, ...p.h1].some((x) => igualable(x).includes(igualable(titulo)))) pega = 'La página se abre, pero no enseña el título del artículo.';
        else return null;
      }
    }
    return pega;
  };
  /** Sin categoría no pasa nada: WordPress pone la suya. */
  const categoria = async (a: Abierta, html: string): Promise<number | null> => {
    const suyos = extractPage(html, `${a.sitio.origin}/`).links.filter((l) => sameSite(l.url, a.sitio.origin));
    const slugs = [...new Set(suyos.map((l) => legible(new URL(l.url).pathname).split('/').filter(Boolean).pop() ?? '').filter((x) => /^[\p{L}\p{N}_-]+$/u.test(x)))].slice(0, 10);
    if (!slugs.length) return null;
    const posts = await (deps.publico ?? publico)(`${a.sitio.origin}/wp-json/wp/v2/posts?per_page=20&_fields=slug,categories&slug=${slugs.map(encodeURIComponent).join(',')}`).catch(() => null);
    return categoriaDe(slugs, posts);
  };
  /** La página dice que admite algo que no consta: el plugin se acaba de actualizar, o ese grupo está apagado. Se le pregunta. */
  const preguntando = new Map<string, ReturnType<typeof refrescar>>();
  const sabeAhora = async (tenantId: string, a: Abierta, op: string): Promise<boolean> => {
    if (sabe(capacidadesDe(a.site), [op])) return true;
    const visto = Date.parse(String(a.site.env?.vistoAt ?? ''));
    // Si se le preguntó hace nada, ya ha contestado que no.
    if (visto > Date.now() - 60_000) return false;
    // La portada y la categoría se miran a la vez: una sola pregunta para las dos.
    const r = preguntando.get(a.site.id) ?? refrescar(tenantId, a.site, deps.http).finally(() => preguntando.delete(a.site.id));
    preguntando.set(a.site.id, r);
    return sabe(capacidadesDe(await r), [op]);
  };
  const cambiaEstado = (a: Abierta, p: Leido, id: number, estado: 'publish' | 'draft', antes: Op[] = []) =>
    // Clave nueva cada vez: quien evita repetirlo es el estado leído, que el plugin vuelve a comprobar.
    operar(a.http, a.sitio, `articulo-${estado}-${resumen(id, p.huella, randomUUID())}`, objetoDe(id), [...antes, { op: 'contenido.estado', estado, hash_estado: p.estado }]);

  return {
    mirar: mira,
    puede: async (tenantId, d) => {
      const a = await abrir(tenantId, d, false);
      return 'ok' in a ? a : { ok: true };
    },
    crear: (tenantId, d, e, by) =>
      en(tenantId, d, async (a) => {
        const bloques = articuloABloques(e.html, sabe(capacidadesDe(a.site), ['bloque.tabla']));
        if (!bloques.length) throw new EntradaError('El artículo no tiene texto.');
        if (bloques.length > MAX_BLOQUES) throw new EntradaError(`El artículo es demasiado largo para crearlo de una vez (${bloques.length} párrafos y títulos). Créalo a mano en WordPress.`);
        // Sin extracto: muchos temas lo escriben como descripción para Google, además de la del plugin de SEO, y saldría dos veces.
        const cat = await categoria(a, e.html);
        const opsDe = (slug: string | null): Op[] => [{ op: 'contenido.crear', subtipo: 'post', titulo: e.titulo, ...(slug ? { slug } : {}), ...(cat ? { categorias: [cat] } : {}), bloques }];
        let ops = opsDe(e.slug);
        // La clave es la de lo que se envía: un corte no crea dos borradores, y un texto corregido es otra petición.
        const crea = () => operar(a.http, a.sitio, `articulo-${resumen(e.ref, ops)}`, null, ops);
        let r = await crea().catch((x) => {
          // Esa dirección ya la usa otra entrada (un borrador anterior, por ejemplo): que WordPress ponga una libre.
          if (!e.slug || !(x instanceof ConectorError) || x.code !== 'kiju_valor') throw x;
          ops = opsDe(null);
          return crea();
        });
        let id = r.objeto?.id ?? r.cambios[0]?.objeto?.id;
        let p = id ? await lee(a, id) : null;
        // Ese borrador ya se hizo y alguien lo borró: se crea otro.
        if (!p && r.repetido) {
          r = await operar(a.http, a.sitio, `articulo-${resumen(e.ref, ops, randomUUID())}`, null, ops);
          id = r.objeto?.id ?? r.cambios[0]?.objeto?.id;
          p = id ? await lee(a, id) : null;
        }
        if (!p || !id) throw new EntradaError('WordPress no ha dicho qué entrada ha creado. Mira en sus borradores antes de repetirlo.');
        if (e.descripcion && p.meta.descripcion !== e.descripcion && estadoDe(p.estado) === 'borrador') {
          const meta: Op = { op: 'meta', hash: p.meta.hash, descripcion: e.descripcion };
          // Sin plugin de SEO en la web no hay dónde ponerla: el borrador vale igual.
          await operar(a.http, a.sitio, `articulo-meta-${resumen(id, meta)}`, objetoDe(id), [meta]).catch((x) => console.error('[web] descripción del artículo:', x instanceof Error ? x.message : x));
          p = (await lee(a, id)) ?? p;
        }
        await logOperation(tenantId, a.site.id, { kind: 'articulo', status: 'ok', summary: `Borrador creado: ${e.titulo}`.slice(0, 300), detail: { id }, by });
        return { id, editUrl: `https://${a.site.domain}/wp-admin/post.php?post=${id}&action=edit`, huella: p.huella };
      }),
    estado: (tenantId, d, id) =>
      en(tenantId, d, async (a) => {
        const p = await lee(a, id);
        return p ? { estado: estadoDe(p.estado), url: p.estado === 'publish' && sameSite(p.url, a.sitio.origin) ? p.url : null, huella: p.huella, titulo: p.titulo, texto: [p.titulo, p.meta?.descripcion ?? '', ...p.segmentos.map((s) => s.texto)].join('\n') } : { estado: 'borrada', url: null, huella: null, titulo: null, texto: '' };
      }),
    portadas: (tenantId, d, id, temas) =>
      en(tenantId, d, async (a) => {
        const suya = (await lee(a, id))?.extras?.portada;
        if (!suya || !(await sabeAhora(tenantId, a, 'portada.poner'))) return null;
        // Sin biblioteca se publica igual: la portada no para un artículo.
        const fotos = async (buscar: string[], texto?: { tema: string[]; otras: string[] }) => {
          if (!buscar.length) return [];
          const r = await llamar<{ medios: Medio[] }>(a.http, a.sitio, '/medios', { buscar, para: 'portada', minimo_ancho: 800, por_pagina: 40 }).catch((x) => { console.error('[web] fotos para la portada:', x instanceof Error ? x.message : x); return null; });
          return r && fotosDe(r.medios ?? [], texto, temas.orden);
        };
        let candidatas: FotoWeb[] | null = [];
        if (!suya.imagen) {
          candidatas = await fotos(palabrasDe(temas.busqueda));
          if (candidatas && candidatas.length < POCAS) {
            const texto = { tema: temas.tema ?? [], otras: temas.otras ?? [] };
            const mas = await fotos([...texto.tema, ...texto.otras].slice(0, 10), texto);
            // Con ninguna y sin poder leer las demás, no se sabe si hay.
            if (mas) candidatas = [...candidatas, ...mas.filter((m) => !candidatas!.some((c) => c.id === m.id))].slice(0, MAX_FOTOS);
            else if (!candidatas.length) candidatas = null;
          }
        }
        return { actual: suya.imagen ? { url: suya.imagen.url, alt: suya.imagen.alt } : null, hash: suya.hash, candidatas };
      }),
    categorias: (tenantId, d, id) =>
      en(tenantId, d, async (a) => {
        const suyas = (await lee(a, id))?.extras?.terminos?.category;
        if (!suyas || !(await sabeAhora(tenantId, a, 'contenido.terminos'))) return null;
        const pide = (q: string) => (deps.publico ?? publico)(`${a.sitio.origin}/wp-json/wp/v2/categories?per_page=100&_fields=id,name&${q}`).catch(() => null);
        const de = (r: unknown) => (Array.isArray(r) ? r : []).flatMap((c: { id?: unknown; name?: unknown }) => (Number.isInteger(c?.id) && typeof c.name === 'string' ? [{ id: Number(c.id), nombre: sinHtml(c.name).slice(0, 80) }] : []));
        const opciones = de(await pide('orderby=count&order=desc'));
        // En una web con más de cien, la suya puede no estar entre las más usadas.
        const faltan = suyas.terminos.filter((t) => !opciones.some((o) => o.id === t));
        if (opciones.length && faltan.length) opciones.push(...de(await pide(`include=${faltan.join(',')}`)));
        // Si falta el nombre de la suya no se sabe qué se está cambiando.
        return suyas.terminos.every((t) => opciones.some((o) => o.id === t)) && opciones.length > 1 ? { actuales: suyas.terminos, hash: suyas.hash, opciones } : null;
      }),
    publicar: (tenantId, d, id, huella, by, { portada, categoria: cat } = {}) =>
      en(tenantId, d, async (a) => {
        let p = await lee(a, id);
        if (!p) throw new EntradaError('El borrador ya no está en WordPress.');
        // Si ya está publicada (un corte, o lo hizo alguien en WordPress), solo falta mirarla.
        if (p.estado !== 'publish') {
          if (estadoDe(p.estado) !== 'borrador') throw new EntradaError('En WordPress está programada o es privada: decídelo allí.');
          if (p.huella !== huella) throw new EntradaError('Alguien acaba de cambiar el borrador en WordPress. Míralo y vuelve a publicar.');
          if (portada && p.extras?.portada?.hash !== portada.hash) throw new EntradaError('Alguien acaba de cambiar la portada en WordPress. Mírala y vuelve a publicar.');
          if (cat && p.extras?.terminos?.category?.hash !== cat.hash) throw new EntradaError('Alguien acaba de cambiar la categoría en WordPress. Mírala y vuelve a publicar.');
          await cambiaEstado(a, p, id, 'publish', [
            ...(cat?.poner ? [{ op: 'contenido.terminos', taxonomia: 'category', terminos: [cat.poner], hash: cat.hash }] : []),
            ...(portada?.poner ? [{ op: 'portada.poner', medio_id: portada.poner, hash: portada.hash }] : [])
          ]);
          p = (await lee(a, id)) ?? p;
          await logOperation(tenantId, a.site.id, { kind: 'articulo', status: 'ok', summary: `Artículo publicado: ${p.titulo}`.slice(0, 300), detail: { id, url: p.url }, by });
        }
        if (p.estado !== 'publish' || !sameSite(p.url, a.sitio.origin)) throw new EntradaError('WordPress no lo ha publicado. Míralo allí.');
        return { url: p.url, pega: await mira(p.url, p.titulo) };
      }),
    ponerPortada: (tenantId, d, id, portada, by) =>
      en(tenantId, d, async (a) => {
        const p = await lee(a, id);
        if (p?.estado !== 'publish') throw new EntradaError('Ese artículo ya no está publicado.');
        if (p.extras?.portada?.hash !== portada.hash) throw new EntradaError('Alguien acaba de cambiar la portada en WordPress. Mírala allí.');
        await operar(a.http, a.sitio, `articulo-portada-${resumen(id, portada.hash, randomUUID())}`, objetoDe(id), [{ op: 'portada.poner', medio_id: portada.poner, hash: portada.hash }]);
        await logOperation(tenantId, a.site.id, { kind: 'articulo', status: 'ok', summary: `Portada puesta: ${p.titulo}`.slice(0, 300), detail: { id, url: p.url, medio: portada.poner }, by });
      }),
    retirar: (tenantId, d, id, by) =>
      en(tenantId, d, async (a) => {
        const p = await lee(a, id);
        if (p?.estado !== 'publish') return;
        await cambiaEstado(a, p, id, 'draft');
        await logOperation(tenantId, a.site.id, { kind: 'articulo', status: 'ok', summary: `Artículo devuelto a borrador: ${p.titulo}`.slice(0, 300), detail: { id, url: p.url }, by });
      })
  };
}
export const registerWebEntradas = (): void => registerEntradasWeb(entradas());
