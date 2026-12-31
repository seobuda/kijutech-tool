import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, comoEnlace, filas, mismoDominio, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Peticion, Receta } from '@/lib/web/habilidades/tipos';
import { mismaUrl } from '@/lib/web/runs/rules';

type Version = { codigo: string; url: string };
const CODIGO = /^(x-default|[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?)$/;
/** «ES-es» → «es-ES»; «en_US» → «en-US». */
const codigo = (v: unknown) => txt(v, 20).replace(/_/g, '-').split('-').map((x, i) => (i === 0 ? x.toLowerCase() : x.length === 4 ? x[0].toUpperCase() + x.slice(1).toLowerCase() : x.toUpperCase())).join('-').replace(/^x-DEFAULT$/, 'x-default');
const leeVersiones = (v: unknown): Version[] => filas(v).map((x) => ({ codigo: codigo(x.codigo), url: txt(x.url) })).filter((x) => web(x.url));
const igual = (a: Version[], b: Version[]) => a.length === b.length && a.every((x) => b.some((y) => x.codigo.toLowerCase() === y.codigo.toLowerCase() && mismaUrl(x.url, y.url)));
const puestas = (html: string, url: string): Version[] => extractPage(html, url).hreflang.map((x) => ({ codigo: x.lang, url: x.url }));

export const hreflang: Receta = {
  key: 'hreflang',
  area: 'idiomas',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Unir las versiones en cada idioma',
  necesita: ['hreflang'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.grupos).map((g) => leeVersiones(g.idiomas)).filter((v) => v.length > 1).map((v) => ({ url: v[0].url, clave: v[0].url, etiqueta: 'Versiones en otros idiomas', datos: { idiomas: v } })),
  planificar: async (ctx, e) => {
    const pedidas = leeVersiones(e.datos.idiomas);
    const raro = pedidas.find((v) => !CODIGO.test(v.codigo));
    if (raro) return { tipo: 'manual', motivo: `«${raro.codigo}» no es un código de idioma válido.` };
    if (new Set(pedidas.map((v) => v.codigo)).size !== pedidas.length) return { tipo: 'manual', motivo: 'Hay dos páginas para el mismo idioma: hay que decidir cuál es la buena.' };
    if (pedidas.some((v) => !mismoDominio(v.url, ctx.origen))) return { tipo: 'manual', motivo: 'Hay una versión en otra web: Brain no puede ponerlo allí y tiene que estar en las dos.' };
    const idiomas = pedidas.map((v) => ({ codigo: v.codigo, url: comoEnlace(ctx, v.url) }));
    // «x-default» suele ser una de las otras: esa página se toca una sola vez.
    const paginas = idiomas.map((v) => v.url).filter((u, i, t) => t.findIndex((x) => mismaUrl(x, u)) === i);
    if (paginas.length < 2 || paginas.length < idiomas.filter((v) => v.codigo !== 'x-default').length) return { tipo: 'manual', motivo: 'Dos idiomas llevan a la misma página: falta la traducción.' };
    if (paginas.length > 20) return { tipo: 'manual', motivo: 'Son demasiadas versiones para unirlas de una vez.' };
    const peticiones: Peticion[] = [];
    for (const url of paginas) {
      const a = await abrir(ctx, url);
      if ('plan' in a) return a.plan.tipo === 'cambiar' ? a.plan : { tipo: 'manual', motivo: `${ruta(url)}: ${a.plan.motivo}` };
      const p = a.pagina;
      const suyos = p.extras?.hreflang;
      if (!suyos) return { tipo: 'manual', motivo: 'El plugin de esa web todavía no sabe unir idiomas.' };
      const html = await ctx.publica(url);
      if (!html) return { tipo: 'manual', motivo: `${ruta(url)} no se abre.` };
      if (p.meta.noindex) return { tipo: 'manual', motivo: `${ruta(url)} está oculta a Google.` };
      if (p.meta.canonical && !mismaUrl(p.meta.canonical, url, url)) return { tipo: 'manual', motivo: `${ruta(url)} dice a Google que la buena es otra página.` };
      const hay = puestas(html, url);
      if (hay.length && !igual(hay, suyos.idiomas ?? [])) return igual(hay, idiomas) ? { tipo: 'ya', motivo: 'Otro plugin ya une estas versiones.' } : { tipo: 'manual', motivo: 'Los idiomas ya los pone otro plugin: corrígelo en sus ajustes.' };
      if (!igual(suyos.idiomas ?? [], idiomas)) peticiones.push({ objeto: p.objeto, ops: [{ op: 'hreflang', hash: suyos.hash, idiomas }] });
    }
    if (!peticiones.length) return { tipo: 'ya', motivo: 'Las versiones ya estaban unidas.' };
    return { tipo: 'cambiar', peticiones, vista: [{ etiqueta: 'La misma página en cada idioma', antes: null, despues: idiomas.map((v) => `${v.codigo}: ${ruta(v.url)}`).join('\n') }], espera: { idiomas, tambien: paginas.slice(1) } };
  },
  comprobar: (p, espera, url) => (igual(puestas(p.html ?? '', url), espera.idiomas as Version[]) ? null : 'La página no señala todas sus versiones.')
};
