import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { locsFromSitemap, parseRobots } from '@/lib/core/robots';
import { abrir, filas, norm, PRIVADA, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx, Plan, Receta } from '@/lib/web/habilidades/tipos';
import { mismaUrl } from '@/lib/web/runs/rules';

const MAX_MAPAS = 20;
type Mapas = { url: string; paginas: string[] }[];
/** Por `sitio`, que es nuevo en cada tramo: nunca se comparte entre webs. */
const LEIDOS = new WeakMap<object, Promise<Mapas>>();
const oculta = (html: string, url: string) => /noindex|none/i.test(extractPage(html, url).robotsMeta ?? '');

/** Las páginas de cada mapa del sitio, leídas ahora y desde fuera. */
async function leerMapas(ctx: Ctx): Promise<Mapas> {
  const origen = new URL(ctx.origen).origin;
  const robots = await ctx.publica(`${origen}/robots.txt`);
  const dichos = robots ? parseRobots(robots, 'Googlebot').sitemaps : [];
  const cola = dichos.length ? dichos : [`${origen}/sitemap.xml`];
  const out: Mapas = [];
  const vistos = new Set<string>();
  while (cola.length && vistos.size < MAX_MAPAS) {
    const url = cola.shift()!;
    if (vistos.has(url) || !web(url) || new URL(url).origin !== origen) continue;
    vistos.add(url);
    const xml = await ctx.publica(url);
    if (!xml) continue;
    const { urls, sitemaps } = locsFromSitemap(xml);
    if (urls.length) out.push({ url, paginas: urls });
    cola.push(...sitemaps);
  }
  return out;
}

export const mapa_sitio: Receta = {
  key: 'mapa_sitio',
  area: 'tecnico',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Limpiar el mapa del sitio',
  necesita: ['meta'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Página que sobra en el mapa', datos: {} })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    if (!LEIDOS.has(ctx.sitio)) LEIDOS.set(ctx.sitio, leerMapas(ctx));
    const mapas = await LEIDOS.get(ctx.sitio)!;
    if (!mapas.length) return manual('Brain no ha podido abrir el mapa del sitio. Míralo en el plugin de SEO.');
    const suyos = mapas.filter((m) => m.paginas.some((u) => mismaUrl(u, e.url)));
    if (!suyos.length) return { tipo: 'ya', motivo: 'Ya no está en el mapa del sitio.' };
    const v = await ctx.estado(e.url);
    if (!v.status) return manual('Brain no ha podido abrir la página.');
    if (v.status !== 200) return manual(`Está en el mapa y da un error ${v.status}: recupérala o llévala a otra página.`);
    const lleva = !mismaUrl(v.finalUrl, e.url);
    // Carrito, pago, cuenta, gracias: no tienen que salir en Google. De cualquier otra, lo decide una persona.
    if (!PRIVADA.test(norm(ruta(e.url)))) {
      if (lleva) return manual(`Está en el mapa y lleva a ${ruta(v.finalUrl)}. Si ya no se usa, pásala a borrador.`);
      const html = await ctx.publica(e.url);
      if (!html) return manual('Brain no ha podido abrir la página.');
      if (!oculta(html, e.url)) return { tipo: 'ya', motivo: 'Se abre y puede salir en Google: está bien en el mapa.' };
      return manual('Está oculta a Google y a la vez en el mapa. Decide si debe salir: si es que sí, quítale el «noindex».');
    }
    if (!lleva) {
      const html = await ctx.publica(e.url);
      if (!html) return manual('Brain no ha podido abrir la página.');
      // Una página legal o de cuenta que hoy sí puede salir la dejó así alguien: aquí no se esconde nada que se vea.
      if (!oculta(html, e.url)) return { tipo: 'ya', motivo: 'Se abre y puede salir en Google: está bien en el mapa.' };
    }
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (p.meta.fuente === 'conector') return manual('La web no tiene plugin de SEO que lleve el mapa: lo hace WordPress y no deja quitar páginas.');
    if (p.meta.guardado?.noindex === true) return manual('El plugin de SEO ya la tiene oculta y sigue en el mapa. Vacía la caché en WordPress y vuelve a mirarlo.');
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'meta', hash: p.meta.hash, noindex: true }] }],
      vista: [{ etiqueta: 'En el mapa del sitio', antes: 'Aparece', despues: 'Fuera', contexto: lleva ? `${p.titulo}: lleva a ${ruta(v.finalUrl)}` : `${p.titulo}: ya estaba oculta a Google` }],
      espera: { pagina: e.url, tambien: suyos.map((m) => m.url) }
    };
  },
  comprobar: (p, espera, url) => {
    if (!(Array.isArray(espera.tambien) && espera.tambien.includes(url))) return p.html ? null : 'Brain no ha podido abrir la página para comprobarlo.';
    // Un mapa que se queda sin páginas deja de existir.
    if (p.status === 404 || p.status === 410) return null;
    if (!p.html) return 'Brain no ha podido abrir el mapa del sitio.';
    return locsFromSitemap(p.html).urls.some((u) => mismaUrl(u, String(espera.pagina))) ? 'la página sigue en el mapa. Vacía la caché en WordPress.' : null;
  }
};
