import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { comoEnlace, filas, mismoDominio, norm, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta, Vista } from '@/lib/web/habilidades/tipos';
import { ordenarMenu } from '@/lib/web/runs/ia';
import { llamar, type Objeto, type Op } from '@/lib/web/runs/protocolo';
import { datosInventados, mismaUrl, palabrasClave, promesasNuevas, raiz } from '@/lib/web/runs/rules';

/** Arriba, contando lo que ya hay. */
const MAX_ARRIBA = 7;
const MAX_NUEVAS = 2;
type Elemento = { id: string | number; texto: string; url: string; padre: string | number | null; editable?: boolean };
type Menu = { objeto: Objeto; nombre: string; ubicaciones?: string[]; hash: string; elementos: Elemento[] };

/** WordPress marca cada elemento de un menú con su número: dice qué menús se ven, y si es antes del pie. Null: no se puede saber. */
function pintados(menus: Menu[], html: string | null): Menu[] | null {
  if (!html || !menus.length || menus.some((m) => m.elementos.some((x) => !/^\d+$/.test(String(x.id))))) return null;
  // Hay temas que quitan esos números. El menú de Elementor (e-n-menu) nunca los lleva.
  if (!/\bmenu-item-\d/.test(html)) return /\be-n-menu\b/.test(html) ? [] : null;
  const pie = html.lastIndexOf('<footer');
  const donde = (x: Elemento) => html.search(new RegExp(`\\bmenu-item-${x.id}(?![\\w-])`));
  return menus.filter((m) => {
    const sitios = m.elementos.map(donde).filter((i) => i >= 0);
    return sitios.length * 2 >= m.elementos.length && (pie < 0 || Math.min(...sitios) < pie);
  });
}
/** El de la cabecera. Si no está claro cuál es, lo dice una persona. */
export function principal(menus: Menu[], html: string | null = null): Menu | null {
  const llenos = menus.filter((m) => m.elementos.length);
  const con = pintados(llenos, html) ?? llenos;
  const suyos = con.filter((m) => m.ubicaciones?.some((u) => /primary|main|header|principal|cabecera/i.test(u) && !/foot|mobile|movil|top|secondary|pie/i.test(u)));
  return suyos.length === 1 ? suyos[0] : con.length === 1 && !suyos.length ? con[0] : null;
}
const comparten = (a: string, b: string) => { const x = new Set(palabrasClave(b).map(raiz)); return palabrasClave(a).some((w) => x.has(raiz(w))); };

export const menu: Receta = {
  key: 'menu',
  area: 'estructura',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'medio',
  accion: 'Arreglar el menú',
  necesita: ['menu.anadir', 'menu.editar'],
  antes: true, aspecto: true,
  alcance: 'web',
  sigueViva: true,
  // La portada: allí se comprueba. Una sola entrada, porque el menú es uno.
  entradas: (i) => (web(txt(i.url)) ? [{ url: txt(i.url), clave: 'menu', etiqueta: 'Menú principal', datos: { paginas: filas(i.paginas).map((p) => txt(p.url)).filter(web) } }] : []),
  planificar: async (ctx, e) => {
    const { menus } = await llamar<{ menus?: Menu[] }>(ctx.http, ctx.sitio, '/estructura', {});
    const portada = await ctx.publica(e.url);
    const llenos = (menus ?? []).filter((x) => x.elementos.length);
    const m = principal(llenos, portada);
    if (!m) return { tipo: 'manual', motivo: (pintados(llenos, portada) ?? llenos).length ? 'Hay varios menús y Brain no sabe cuál es el principal: arréglalo en Apariencia → Menús.' : 'Brain no encuentra el menú: puede estar hecho con el maquetador. Arréglalo allí.' };
    const propios = m.elementos.filter((x) => web(x.url) && mismoDominio(x.url, ctx.origen) && !x.url.includes('#'));
    const ops: Op[] = [];
    const vista: Vista[] = [];
    const notas: string[] = [];
    const rotos: Elemento[] = [];
    const enlaces: string[] = [];
    let malas = 0;
    const destinos = new Map<Elemento, string>();
    const cambia = (x: Elemento, a: string) => {
      const url = comoEnlace(ctx, a);
      ops.push({ op: 'menu.editar', hash: m.hash, elemento: x.id, url });
      vista.push({ etiqueta: `«${x.texto}» lleva a`, antes: ruta(x.url), despues: ruta(url) });
      enlaces.push(url);
    };
    for (const x of propios.slice(0, 60)) {
      const { status, finalUrl } = await ctx.estado(x.url);
      if (status === 404 || status === 410) { rotos.push(x); continue; }
      if (status !== 200) continue;
      destinos.set(x, finalUrl);
      if (mismaUrl(finalUrl, x.url) || x.editable === false || !mismoDominio(finalUrl, ctx.origen)) continue;
      // Acabar en la portada o en el acceso suele ser que la página ya no está, no que se haya movido.
      if (mismaUrl(finalUrl, ctx.origen) || /\/wp-login\.php|\/wp-admin/i.test(finalUrl)) notas.push(`«${x.texto}» acaba en otra parte de la web`);
      else cambia(x, finalUrl);
    }
    const publicadas = await ctx.publicadas();
    const esta = (url: string) => m.elementos.some((x) => mismaUrl(x.url, url, ctx.origen)) || [...destinos.values()].some((u) => mismaUrl(u, url));
    const nuevas = (e.datos.paginas as string[]).flatMap((u) => publicadas.filter((p) => mismaUrl(p.url, u))).filter((p, i, t) => t.indexOf(p) === i && !esta(p.url) && !mismaUrl(p.url, ctx.origen)).slice(0, 10);
    if (nuevas.length || rotos.length) {
      const arriba = m.elementos.filter((x) => x.padre === null).length;
      const ids = new Map(m.elementos.map((x, i) => [`m${i + 1}`, x]));
      const idDe = (id: Elemento['id'] | null) => [...ids].find(([, x]) => x.id === id)?.[0] ?? null;
      const candidatas = rotos.length ? publicadas.filter((p) => !mismaUrl(p.url, ctx.origen)).slice(0, 200) : [];
      const r = await ordenarMenu(ctx.q, {
        menu: [...ids].map(([id, x]) => ({ id, texto: x.texto, dentro: idDe(x.padre), ruta: ruta(x.url) })),
        nuevas: nuevas.map((p, i) => ({ id: `p${i + 1}`, titulo: p.titulo, ruta: ruta(p.url) })),
        rotos: rotos.map((x) => idDe(x.id)!),
        paginas: candidatas.map((p, i) => ({ id: `w${i + 1}`, titulo: p.titulo, ruta: ruta(p.url) })),
        cuantas: MAX_NUEVAS, cabeArriba: arriba < MAX_ARRIBA
      }, ctx.nota);
      ctx.gasto(r.usd);
      if (!r.valor) notas.push('Brain no ha sabido dónde poner las páginas que faltan');
      const v = (r.valor ?? {}) as Record<string, unknown>;
      malas = filas(v.anadir).length;
      const num = (x: unknown, letra: string) => (new RegExp(`^${letra}\\d+$`).test(txt(x, 10)) ? Number(txt(x, 10).slice(1)) - 1 : -1);
      for (const x of rotos) {
        const dicho = filas(v.arreglos).find((a) => ids.get(txt(a.elemento, 10)) === x);
        const p = candidatas[num(dicho?.pagina, 'w')];
        // Tienen que hablar de lo mismo: «Bodas» no acaba en «Contacto» porque lo diga la IA.
        if (p && x.editable !== false && comparten(x.texto, `${p.titulo} ${ruta(p.url)}`)) cambia(x, p.url);
        else notas.push(`«${x.texto}» lleva a una página que no existe`);
      }
      const usados = new Set(m.elementos.map((x) => norm(x.texto)));
      const sitios = new Set<unknown>();
      let nuevasArriba = 0;
      for (const a of filas(v.anadir).slice(0, MAX_NUEVAS)) {
        const p = nuevas[num(a.pagina, 'p')];
        const texto = txt(a.texto, 200).replace(/\s+/g, ' ');
        const dentro = a.dentro == null ? null : ids.get(txt(a.dentro, 10));
        const tras = a.despues_de == null ? null : ids.get(txt(a.despues_de, 10));
        if (!p || !texto || texto.length > 30 || /[<>{}[\]]/.test(texto) || usados.has(norm(texto)) || enlaces.some((u) => mismaUrl(u, p.url))) continue;
        if (!comparten(texto, `${p.titulo} ${ruta(p.url)}`) || datosInventados(texto, p.titulo).length || promesasNuevas(texto, p.titulo).length) continue;
        // Solo dos niveles: un tercero no se abre bien en el móvil.
        if (dentro === undefined || (dentro && (dentro.padre !== null || dentro.editable === false))) continue;
        if (!dentro && arriba + nuevasArriba >= MAX_ARRIBA) continue;
        const detras = tras && tras.padre === (dentro?.id ?? null) ? tras : null;
        const sitio = detras?.id ?? dentro?.id ?? null;
        // Al meter una, un menú clásico cambia entero y la segunda ya no vale. En uno de bloques caben si van en sitios distintos.
        if (sitios.size && (m.objeto.tipo === 'menu' || sitios.has(sitio))) { notas.push(`«${texto}» también cabe: pídelo en otro trabajo`); continue; }
        sitios.add(sitio);
        usados.add(norm(texto));
        if (!dentro) nuevasArriba++;
        const url = comoEnlace(ctx, p.url);
        ops.push({ op: 'menu.anadir', hash: m.hash, texto, url, ...(dentro ? { padre: dentro.id } : {}), ...(detras ? { despues_de: detras.id } : {}) });
        vista.push({ etiqueta: dentro ? `Nuevo, dentro de «${dentro.texto}»` : 'Nuevo en el menú', antes: null, despues: `${texto} (${ruta(url)})` });
        enlaces.push(url);
      }
    }
    const aviso = notas.length ? `${notas.join('. ')}.` : null;
    if (!ops.length && malas && !aviso) return { tipo: 'manual', motivo: 'Brain no ha encontrado un buen sitio en el menú para esas páginas.' };
    if (!ops.length) return aviso ? { tipo: 'manual', motivo: aviso } : { tipo: 'ya', motivo: nuevas.length ? 'El menú está bien: ninguna de esas páginas hace falta arriba.' : 'El menú ya lleva a esas páginas y todo se abre.' };
    return { tipo: 'cambiar', peticiones: [{ objeto: m.objeto, ops }], vista, dudoso: aviso, espera: { enlaces } };
  },
  comprobar: (p, espera, url) => {
    const hay = extractPage(p.html ?? '', url).links.map((l) => l.url);
    const falta = (espera.enlaces as string[]).find((u) => !hay.some((x) => mismaUrl(x, u)));
    return falta ? `El menú de la portada no enlaza a ${ruta(falta)}.` : null;
  }
};
