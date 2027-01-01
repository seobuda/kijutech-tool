import 'server-only';

// Módulo Web · poner un artículo en la web con el plugin de Brain (1 ene 2027; lib/core/entradas.ts). Crea el borrador, lo
// publica cuando una persona lo decide, mira cómo ha quedado y lo devuelve a borrador si se lo piden. Sin IA.
import { createHash, randomUUID } from 'node:crypto';
import { extractPage, sameSite } from '@/lib/core/crawl-extract';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { EntradaError, registerEntradasWeb, type EntradaEstado, type EntradasDonde, type EntradasPuede, type EntradasWeb } from '@/lib/core/entradas';
import type { WebSite } from '@/lib/db/schema';
import { articuloABloques } from '@/lib/web/articulo-bloques';
import type { ConnectorSite } from '@/lib/web/connector';
import { norm } from '@/lib/web/habilidades/comun';
import type { HttpFn } from '@/lib/web/http';
import { refrescar } from '@/lib/web/runs/entorno';
import { mirar, webLista } from '@/lib/web/runs/motor';
import { ConectorError, leer, operar, sabe, type Leido, type Objeto, type Op } from '@/lib/web/runs/protocolo';
import { capacidadesDe, webDeProyecto } from '@/lib/web/runs/register';
import { connection, connectorFor, getWebSettings, logOperation } from '@/lib/web/store';

/** Como las demás habilidades: hasta que pase su prueba real, solo en las webs de prueba. */
export const FASE: 'probada' | 'en_prueba' = 'en_prueba';
/** El nombre con el que se apaga en una web. */
export const CLAVE = 'articulo';
const NECESITA = ['contenido.crear', 'contenido.estado'];
const MAX_BLOQUES = 200;
type Deps = { http?: HttpFn; fetcher?: Fetcher; espera?: number };
type Abierta = { site: WebSite; http: HttpFn; sitio: ConnectorSite };

const objetoDe = (id: number): Objeto => ({ tipo: 'entrada', id, subtipo: 'post' });
const resumen = (...x: unknown[]) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32);
/** WordPress cambia las comillas, los puntos suspensivos y los guiones al pintar. */
const igualable = (s: string | null | undefined) => norm(s).replace(/[«»"“”„'‘’`´]/g, '').replace(/…/g, '...').replace(/[–—]|--+/g, '-').replace(/\s+/g, ' ');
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
  const cambiaEstado = (a: Abierta, p: Leido, id: number, estado: 'publish' | 'draft') =>
    // Clave nueva cada vez: quien evita repetirlo es el estado leído, que el plugin vuelve a comprobar.
    operar(a.http, a.sitio, `articulo-${estado}-${resumen(id, p.huella, randomUUID())}`, objetoDe(id), [{ op: 'contenido.estado', estado, hash_estado: p.estado }]);

  return {
    mirar: mira,
    puede: async (tenantId, d) => {
      const a = await abrir(tenantId, d, false);
      return 'ok' in a ? a : { ok: true };
    },
    crear: (tenantId, d, e, by) =>
      en(tenantId, d, async (a) => {
        const bloques = articuloABloques(e.html);
        if (!bloques.length) throw new EntradaError('El artículo no tiene texto.');
        if (bloques.length > MAX_BLOQUES) throw new EntradaError(`El artículo es demasiado largo para crearlo de una vez (${bloques.length} párrafos y títulos). Créalo a mano en WordPress.`);
        const opsDe = (slug: string | null): Op[] => [{ op: 'contenido.crear', subtipo: 'post', titulo: e.titulo, ...(slug ? { slug } : {}), ...(e.descripcion ? { extracto: e.descripcion } : {}), bloques }];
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
        return p ? { estado: estadoDe(p.estado), url: p.estado === 'publish' && sameSite(p.url, a.sitio.origin) ? p.url : null, huella: p.huella, titulo: p.titulo } : { estado: 'borrada', url: null, huella: null, titulo: null };
      }),
    publicar: (tenantId, d, id, huella, by) =>
      en(tenantId, d, async (a) => {
        let p = await lee(a, id);
        if (!p) throw new EntradaError('El borrador ya no está en WordPress.');
        // Si ya está publicada (un corte, o lo hizo alguien en WordPress), solo falta mirarla.
        if (p.estado !== 'publish') {
          if (estadoDe(p.estado) !== 'borrador') throw new EntradaError('En WordPress está programada o es privada: decídelo allí.');
          if (p.huella !== huella) throw new EntradaError('Alguien acaba de cambiar el borrador en WordPress. Míralo y vuelve a publicar.');
          await cambiaEstado(a, p, id, 'publish');
          p = (await lee(a, id)) ?? p;
          await logOperation(tenantId, a.site.id, { kind: 'articulo', status: 'ok', summary: `Artículo publicado: ${p.titulo}`.slice(0, 300), detail: { id, url: p.url }, by });
        }
        if (p.estado !== 'publish' || !sameSite(p.url, a.sitio.origin)) throw new EntradaError('WordPress no lo ha publicado. Míralo allí.');
        return { url: p.url, pega: await mira(p.url, p.titulo) };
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
