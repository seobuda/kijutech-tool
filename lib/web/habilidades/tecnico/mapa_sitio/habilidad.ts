import 'server-only';

import { locsFromSitemap, parseRobots } from '@/lib/core/robots';
import { esDeTramite, sePuedeOcultar } from '@/lib/core/tramite';
import { abrir, filas, ocultaEnGoogle, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx, Plan, Receta } from '@/lib/web/habilidades/tipos';
import { mismaUrl } from '@/lib/web/runs/rules';

const MAX_MAPAS = 20;
/** Las únicas que Brain saca por su cuenta: nunca tienen que salir en Google. Todo lo demás lo decide una persona. */
const DE_COMPRA = /^\/(?:[a-z]{2}\/)?(?:(?:tienda|shop|botiga)\/)?(?:carrito|cistella|cart|checkout|finalizar-compra|finalitzar-compra|pago|mi-cuenta|el-meu-compte|my-account|login|acceder|gracias|gracies|thank-you|gracias-por-[a-z0-9-]+|gracies-per-[a-z0-9-]+)\/?$/;
const esDeServicio = (url: string) => DE_COMPRA.test(ruta(url).toLowerCase()) || esDeTramite(url);
type Mapas = { leidos: { url: string; paginas: string[] }[]; /** Alguno no se ha podido leer: no se puede decir que una página no esté. */ incompleto: boolean };
/** Por `sitio`, que es nuevo en cada tramo: nunca se comparte entre webs. */
const LEIDOS = new WeakMap<object, Promise<Mapas>>();

/** Las páginas de cada mapa del sitio, leídas ahora y desde fuera. */
async function leerMapas(ctx: Ctx): Promise<Mapas> {
  const origen = new URL(ctx.origen).origin;
  const robots = await ctx.publica(`${origen}/robots.txt`);
  const dichos = robots ? parseRobots(robots, 'Googlebot').sitemaps : [];
  const cola = dichos.length ? dichos : [`${origen}/sitemap.xml`];
  const out: Mapas = { leidos: [], incompleto: false };
  const vistos = new Set<string>();
  while (cola.length && vistos.size < MAX_MAPAS) {
    const url = cola.shift()!;
    if (vistos.has(url)) continue;
    if (!web(url) || new URL(url).origin !== origen) { out.incompleto = true; continue; }
    vistos.add(url);
    const xml = await ctx.publica(url);
    if (!xml) { out.incompleto = true; continue; }
    const { urls, sitemaps } = locsFromSitemap(xml);
    if (urls.length) out.leidos.push({ url, paginas: urls });
    cola.push(...sitemaps);
  }
  if (cola.some((u) => !vistos.has(u))) out.incompleto = true;
  return out;
}

export const mapa_sitio: Receta = {
  key: 'mapa_sitio',
  area: 'tecnico',
  version: 2,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Limpiar el mapa del sitio',
  necesita: ['meta'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Página que sobra en el mapa', datos: {} })),
  planificar: async (ctx, e) => {
    const NO_ABRE = 'Brain no ha podido abrir la página: mira si la web funciona y vuelve a pedirlo.';
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    if (!LEIDOS.has(ctx.sitio)) LEIDOS.set(ctx.sitio, leerMapas(ctx));
    const mapas = await LEIDOS.get(ctx.sitio)!;
    if (!mapas.leidos.length) return manual('Brain no ha podido abrir el mapa del sitio. Míralo en el plugin de SEO.');
    const suyos = mapas.leidos.filter((m) => m.paginas.some((u) => mismaUrl(u, e.url)));
    if (!suyos.length && mapas.incompleto) return manual('Brain no ha podido leer el mapa del sitio entero y no sabe si sigue en él. Míralo en el plugin de SEO.');
    if (!suyos.length) return { tipo: 'ya', motivo: 'Ya no está en el mapa del sitio.' };
    const v = await ctx.estado(e.url);
    if (!v.status) return manual(NO_ABRE);
    if (v.status !== 200) return manual(`Está en el mapa y da un error ${v.status}: recupérala o llévala a otra página.`);
    const lleva = !mismaUrl(v.finalUrl, e.url);
    const portada = await ctx.publica(`${new URL(ctx.origen).origin}/`);
    if (!portada) return manual('Brain no ha podido abrir la portada: mira si la web funciona y vuelve a pedirlo.');
    // Con la web entera oculta, marcar una página la dejaría oculta también cuando se abra la web.
    if (ocultaEnGoogle(portada, ctx.origen)) return manual('La web entera está oculta a Google: primero hay que decidir si se abre.');
    if (!esDeServicio(e.url)) {
      if (lleva) return manual(`Está en el mapa y lleva a ${ruta(v.finalUrl)}. Si ya no se usa, pásala a borrador.`);
      const html = await ctx.publica(e.url);
      if (!html) return manual(NO_ABRE);
      if (!ocultaEnGoogle(html, e.url)) return { tipo: 'ya', motivo: 'Se abre y puede salir en Google: está bien en el mapa.' };
      return manual('Está oculta a Google y a la vez en el mapa. Si debe salir, quítale el «noindex». Si no, sácala del mapa en el plugin de SEO.');
    }
    // El pago vacío lleva al carrito. Si lleva a cualquier otro sitio, no es lo de siempre.
    if (lleva && !esDeServicio(v.finalUrl)) return manual(`Está en el mapa y lleva a ${ruta(v.finalUrl)}. Mira si es lo que debe hacer.`);
    let visible = false;
    if (!lleva) {
      const html = await ctx.publica(e.url);
      if (!html) return manual(NO_ABRE);
      // Que un «gracias» o un pedido se vean en Google no lo ha decidido nadie: es como nacen. Lo demás se deja como está.
      visible = !ocultaEnGoogle(html, e.url);
      if (visible && !sePuedeOcultar(e.url)) return { tipo: 'ya', motivo: 'Se abre y puede salir en Google: está bien en el mapa.' };
    }
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (p.meta.fuente === 'conector') return manual('El mapa lo hace WordPress solo y no deja quitar páginas. Para hacerlo, instala un plugin de SEO.');
    if (p.meta.guardado?.noindex === true) return manual('El plugin de SEO ya la tiene oculta y sigue en el mapa. Vacía la caché en WordPress y vuelve a mirarlo.');
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'meta', hash: p.meta.hash, noindex: true }] }],
      vista: [visible ? { etiqueta: 'En Google', antes: 'Puede salir', despues: 'Oculta, y fuera del mapa del sitio', contexto: `${p.titulo}: a esta página solo se llega después de enviar o comprar algo` } : { etiqueta: 'En el mapa del sitio', antes: 'Aparece', despues: 'Fuera', contexto: lleva ? `${p.titulo}: lleva a ${ruta(v.finalUrl)}` : `${p.titulo}: ya estaba oculta a Google` }],
      espera: { pagina: e.url, oculta: visible, tambien: suyos.map((m) => m.url) }
    };
  },
  comprobar: (p, espera, url) => {
    if (!(Array.isArray(espera.tambien) && espera.tambien.includes(url))) return !p.html ? 'Brain no ha podido abrir la página para comprobarlo.' : espera.oculta && !ocultaEnGoogle(p.html, url) ? 'La página sigue visible para Google. Vacía la caché en WordPress.' : null;
    // Un mapa que se queda sin páginas deja de existir.
    if (p.status === 404 || p.status === 410) return null;
    if (!p.html) return 'Brain no ha podido abrir el mapa del sitio.';
    return locsFromSitemap(p.html).urls.some((u) => mismaUrl(u, String(espera.pagina))) ? 'La página sigue en el mapa. Vacía la caché en WordPress.' : null;
  }
};
