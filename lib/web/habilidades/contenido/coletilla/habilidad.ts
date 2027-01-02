import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { filas, norm, txt, web } from '@/lib/web/habilidades/comun';
import type { Ctx, Peticion, Plan, Receta, Vista } from '@/lib/web/habilidades/tipos';
import { leer, llamar, resolver } from '@/lib/web/runs/protocolo';

type Titulos = { pone: string | null; nombre: string; tipos: { tipo: string; valor: string; con_nombre: boolean; hash: string }[] };
/** Las que se miran para saber de qué tipos de contenido son. */
const MUESTRA = 40;
const TIPO: Record<string, string> = { post: 'las entradas', page: 'las páginas', product: 'los productos' };
const seguido = (s: string) => s.replace(/\s+/g, ' ').trim();
const tipoDe = (o: { tipo: string; subtipo?: string | null }) => (o.tipo === 'termino' ? `tax:${o.subtipo}` : (o.subtipo ?? ''));
const tituloDe = (html: string, url: string) => seguido(extractPage(html, url).title ?? '');

/** Páginas sueltas que se rematan de una vez. */
const SUELTAS = 10;
/**
 * La plantilla ya está bien, pero alguna página tiene su propio título en el plugin de SEO, con el nombre largo escrito. A esas no
 * les llega la plantilla: se les cambia el suyo.
 */
const legible = (r: string) => { try { return decodeURI(r); } catch { return r; } };
async function rematar(ctx: Ctx, pages: string[], nombre: string, marca: string, conNombre: Set<string>): Promise<Plan | null> {
  const largas: { url: string; antes: string }[] = [];
  for (const url of pages) {
    if (new URL(url).pathname === '/') continue; // El de la portada es el que más pesa: lo decide una persona.
    const antes = tituloDe((await ctx.publica(url)) ?? '', url);
    if (antes.endsWith(nombre) && antes !== nombre) largas.push({ url, antes });
  }
  if (!largas.length) return null;
  const objetos = new Map((await resolver(ctx.http, ctx.sitio, largas.map((l) => l.url))).flatMap((r) => (r.objeto ? [[r.url, r.objeto] as const] : [])));
  const todas = largas.filter((l) => { const o = objetos.get(l.url); return o && !conNombre.has(tipoDe(o)); });
  const suyas = todas.slice(0, SUELTAS);
  if (!suyas.length) return { tipo: 'manual', motivo: 'Esta página ya está, pero otras siguen largas: vuelve a auditar la web y pídelo otra vez.' };
  const peticiones: Peticion[] = [];
  const vista: Vista[] = [];
  const titulos: Record<string, string> = {};
  for (const l of suyas) {
    const p = await leer(ctx.http, ctx.sitio, objetos.get(l.url)!);
    const despues = `${l.antes.slice(0, -nombre.length)}${marca}`;
    peticiones.push({ objeto: p.objeto, ops: [{ op: 'meta', hash: p.meta.hash, titulo: despues }] });
    vista.push({ etiqueta: legible(new URL(l.url).pathname), antes: l.antes, despues });
    titulos[l.url] = despues;
  }
  vista[0] = { ...vista[0], contexto: `La plantilla ya está bien. ${suyas.length === 1 ? 'Esta página tiene su propio título, y Brain cambia ese.' : 'Estas páginas tienen su propio título, y Brain cambia cada uno.'}${todas.length > suyas.length ? ` ${todas.length - suyas.length === 1 ? 'Queda 1' : `Quedan ${todas.length - suyas.length}`} para otra vez: vuelve a pedirlo después.` : ''}` };
  return { tipo: 'cambiar', peticiones, vista, espera: { titulos, tambien: suyas.map((s) => s.url) } };
}

export const coletilla: Receta = {
  key: 'coletilla',
  area: 'contenido',
  version: 1,
  fase: 'probada',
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
    const remate = () => rematar(ctx, e.datos.pages as string[], nombre, marca, new Set(t.tipos.filter((x) => x.con_nombre || seguido(x.valor).includes(nombre)).map((x) => x.tipo)));
    if (!antes.endsWith(nombre) && antes.endsWith(marca)) {
      return (await remate()) ?? { tipo: 'ya', motivo: 'El título ya acaba en la marca corta.' };
    }
    if (!antes.endsWith(nombre)) return { tipo: 'manual', motivo: 'El final de este título no sale del nombre de la web: míralo en el plugin de SEO.' };
    const suyo = new Map((await resolver(ctx.http, ctx.sitio, e.datos.pages as string[])).flatMap((r) => (r.objeto ? [[r.url, tipoDe(r.objeto)] as const] : [])));
    // Una portada hecha con una página usa la plantilla de las páginas: acortarla le quitaría palabras al título que más pesa.
    const portada = tituloDe((await ctx.publica(`${ctx.origen}/`)) ?? '', ctx.origen);
    const conPortada = !portada || (portada !== nombre && portada.endsWith(nombre));
    if (conPortada && suyo.get(e.url) === 'page') return { tipo: 'manual', motivo: 'La portada usa la misma plantilla y también se acortaría: dale antes su propio título en el plugin de SEO.' };
    const tipos = t.tipos.filter((x) => x.con_nombre && [...suyo.values()].includes(x.tipo) && !(conPortada && x.tipo === 'page'));
    // Con el nombre tecleado en la plantilla, sigue mal para todas: no se va página a página.
    if (!tipos.length && !t.tipos.some((x) => [...suyo.values()].includes(x.tipo) && seguido(x.valor).includes(nombre))) {
      const r = await remate();
      if (r) return r;
    }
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
  comprobar: (p, espera, url) => {
    const debe = espera.titulos ? (espera.titulos as Record<string, string>)[url] : String(espera.titulo);
    return debe === undefined || norm(tituloDe(p.html ?? '', p.finalUrl)) === norm(debe) ? null : 'El título corto no se ve en la página.';
  }
};
