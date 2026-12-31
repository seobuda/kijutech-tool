import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, filas, txt, web } from '@/lib/web/habilidades/comun';
import { linea } from '@/lib/web/habilidades/comun/propuestas';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { decodificar } from '@/lib/web/runs/rules';

const CAMPOS = [['titulo', 'Título'], ['descripcion', 'Descripción']] as const;
const limpio = (v: unknown) => decodificar(linea(v)).replace(/\s+/g, ' ').trim();
/** El registro corta a 500: algo así de largo puede estar incompleto. */
const entero = (v: unknown) => { const s = limpio(v); return s.length < 490 && !/[<>]/.test(s) ? s : ''; };
const textos = (v: unknown) => { const x = (v ?? {}) as Record<string, unknown>; return { titulo: entero(x.titulo), descripcion: entero(x.descripcion) }; };
const publicos = (html: string, url: string) => { const x = extractPage(html, url); return { titulo: limpio(x.title), descripcion: limpio(x.metaDescription), oculta: /noindex|none/i.test(x.robotsMeta ?? '') }; };

export const recuperar: Receta = {
  key: 'recuperar',
  area: 'tecnico',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Devolver el título de antes',
  necesita: ['meta'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Título y descripción de antes', datos: { antes: p.antes ?? null, ahora: p.ahora ?? null } })),
  planificar: async (ctx, e) => {
    const antes = textos(e.datos.antes);
    if (!antes.titulo && !antes.descripcion) return { tipo: 'manual', motivo: 'No consta qué título ni qué descripción tenía antes: escríbelos tú en el plugin de SEO.' };
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const html = await ctx.publica(e.url);
    if (html === null) return { tipo: 'manual', motivo: 'La página no se abre: eso va antes que su título.' };
    const hay = publicos(html, e.url);
    if (hay.oculta) return { tipo: 'manual', motivo: 'La página está oculta a Google: eso va antes que su título.' };
    const dejo = (e.datos.ahora ?? {}) as Record<string, unknown>;
    const faltan = CAMPOS.filter(([k]) => antes[k] && antes[k] !== hay[k]);
    if (!faltan.length) return { tipo: 'ya', motivo: 'Ya tiene el título y la descripción de antes.' };
    // Si lo de hoy no es lo que dejó aquel cambio, alguien lo ha tocado después y sabrá por qué.
    const van = faltan.filter(([k]) => typeof dejo[k] !== 'string' || limpio(dejo[k]) === hay[k]);
    if (!van.length) return { tipo: 'omitir', motivo: 'Alguien ha vuelto a cambiarlo después: no se toca.' };
    const pone = Object.fromEntries(van.map(([k]) => [k, antes[k]]));
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: a.pagina.objeto, ops: [{ op: 'meta', hash: a.pagina.meta.hash, ...pone }] }],
      vista: van.map(([k, etiqueta]) => ({ etiqueta, antes: hay[k] || null, despues: antes[k] })),
      dudoso: 'Confirma que nadie lo cambió a propósito y que lo de antes sigue siendo cierto.',
      espera: pone
    };
  },
  comprobar: (p, espera) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    const hay = publicos(p.html, p.finalUrl);
    if (espera.titulo && !hay.titulo.includes(String(espera.titulo))) return 'El título de antes no se ve en la página.';
    return espera.descripcion && hay.descripcion !== espera.descripcion ? 'La descripción de antes no se ve en la página.' : null;
  }
};
