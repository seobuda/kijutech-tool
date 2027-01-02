import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { filas, norm, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { llamar, resolver } from '@/lib/web/runs/protocolo';

type Titulos = { pone: string | null; nombre: string; tipos: { tipo: string; valor: string; con_nombre: boolean; hash: string }[] };
/** Las que se miran para saber de qué tipos de contenido son. */
const MUESTRA = 40;
const TIPO: Record<string, string> = { post: 'las entradas', page: 'las páginas', product: 'los productos' };
const seguido = (s: string) => s.replace(/\s+/g, ' ').trim();
const tituloDe = (html: string, url: string) => seguido(extractPage(html, url).title ?? '');

export const coletilla: Receta = {
  key: 'coletilla',
  area: 'contenido',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Acortar la coletilla de los títulos',
  necesita: ['seo.plantilla'],
  antes: true,
  alcance: 'web',
  sigueViva: true,
  entradas: (i) => {
    const pages = filas(i.pages).map((p) => txt(p.url)).filter(web).slice(0, MUESTRA);
    return pages.length && txt(i.marca) ? [{ url: pages[0], clave: 'coletilla', etiqueta: 'Coletilla de los títulos', datos: { marca: txt(i.marca, 30), pages } }] : [];
  },
  planificar: async (ctx, e) => {
    const { titulos: t } = await llamar<{ titulos?: Titulos }>(ctx.http, ctx.sitio, '/ajustes', {});
    if (!t?.pone) return { tipo: 'manual', motivo: 'Brain no puede cambiar la plantilla de los títulos en esta web: hazlo en el plugin de SEO.' };
    const marca = String(e.datos.marca);
    const nombre = seguido(t.nombre);
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página de ejemplo: mira si la web funciona y vuelve a pedirlo.' };
    const antes = tituloDe(html, e.url);
    if (nombre === marca || !nombre.endsWith(marca)) return { tipo: 'manual', motivo: `«${marca}» no es el final del nombre de la web: acorta tú los títulos en el plugin de SEO.` };
    if (!antes.endsWith(nombre) && antes.endsWith(marca)) {
      for (const u of (e.datos.pages as string[]).slice(1, 6)) {
        if (tituloDe((await ctx.publica(u)) ?? '', u).endsWith(nombre)) return { tipo: 'manual', motivo: 'Esta página ya está, pero otras siguen largas: vuelve a auditar la web y pídelo otra vez.' };
      }
      return { tipo: 'ya', motivo: 'El título ya acaba en la marca corta.' };
    }
    if (!antes.endsWith(nombre)) return { tipo: 'manual', motivo: 'El final de este título no sale del nombre de la web: míralo en el plugin de SEO.' };
    const suyo = new Map((await resolver(ctx.http, ctx.sitio, e.datos.pages as string[])).flatMap((r) => (r.objeto ? [[r.url, r.objeto.tipo === 'termino' ? `tax:${r.objeto.subtipo}` : (r.objeto.subtipo ?? '')] as const] : [])));
    // Una portada hecha con una página usa la plantilla de las páginas: acortarla le quitaría palabras al título que más pesa.
    const portada = tituloDe((await ctx.publica(`${ctx.origen}/`)) ?? '', ctx.origen);
    const conPortada = !portada || (portada !== nombre && portada.endsWith(nombre));
    if (conPortada && suyo.get(e.url) === 'page') return { tipo: 'manual', motivo: 'La portada usa la misma plantilla y también se acortaría: dale antes su propio título en el plugin de SEO.' };
    const tipos = t.tipos.filter((x) => x.con_nombre && [...suyo.values()].includes(x.tipo) && !(conPortada && x.tipo === 'page'));
    if (!tipos.some((x) => x.tipo === suyo.get(e.url))) return { tipo: 'manual', motivo: 'La plantilla de estos títulos está cambiada a mano: míralo en el plugin de SEO.' };
    const despues = `${antes.slice(0, -nombre.length)}${marca}`;
    const cuales = tipos.map((x) => TIPO[x.tipo] ?? `el contenido de tipo «${x.tipo.replace('tax:', '')}»`);
    const fuera = conPortada && [...suyo.values()].includes('page') ? ' Las páginas no cambian: la portada usa su misma plantilla.' : '';
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: tipos.map((x) => ({ op: 'seo.plantilla', tipo: x.tipo, hash: x.hash, marca })) }],
      vista: [{ etiqueta: 'Un ejemplo', antes, despues, contexto: `Cambia igual en ${new Intl.ListFormat('es').format(cuales)}, también en lo que se publique después. Los títulos escritos a mano no cambian.${fuera}` }],
      espera: { titulo: despues }
    };
  },
  comprobar: (p, espera) => (norm(tituloDe(p.html ?? '', p.finalUrl)) === norm(String(espera.titulo)) ? null : 'El título corto no se ve en la página.')
};
