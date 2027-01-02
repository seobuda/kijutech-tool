import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, filas, norm, ruta, SIN_REPASAR, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { deLaWeb } from '@/lib/web/habilidades/ia';
import type { Plan, Receta } from '@/lib/web/habilidades/tipos';
import { escribirMeta, repasar } from '@/lib/web/runs/ia';
import type { Op } from '@/lib/web/runs/protocolo';
import { arranqueVisto, validarMeta } from '@/lib/web/runs/rules';

/** Las propuestas que no se eligieron. Van en JSON: un título puede llevar «|» para separar la marca. */
function otrosDe(resto: string | undefined): string[] {
  try {
    const v: unknown = JSON.parse(resto ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const meta: Receta = {
  key: 'meta',
  area: 'contenido',
  version: 3,
  fase: 'probada',
  piensa: 'medio',
  accion: 'Escribir títulos y descripciones',
  necesita: ['meta'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: p.titulo && p.descripcion ? 'Título y descripción' : p.titulo ? 'Título' : 'Descripción', datos: { titulo: p.titulo === true, descripcion: p.descripcion === true, busqueda: txt(p.busqueda, 200) || null, motivo: txt(p.motivo, 300) || null } })),
  planificar: async (ctx, e) => {
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const pide = { titulo: e.datos.titulo === true, descripcion: e.datos.descripcion === true, busqueda: e.datos.busqueda as string | null, nota: [e.datos.motivo, ctx.nota].filter(Boolean).join('. ') || null };
    // Quien revisa ha elegido otra de las propuestas: se pone tal cual, sin volver a escribir.
    const [, elegido, suDescripcion, resto] = /^Título exacto: (.+?)(?: \|\| Descripción exacta: (.+?))?(?: \|\| Otros: (.+))?$/.exec(ctx.nota ?? '') ?? [];
    // Lo que escribe quien revisa es un dato bueno. Un título elegido no: se daría la razón a sí mismo.
    const conocido = `${textoDe(p)} ${ctx.conocido} ${pide.busqueda ?? ''} ${elegido ? '' : (ctx.nota ?? '')}`;
    if (elegido && pide.titulo) {
      const v = validarMeta({ titulo: elegido, descripcion: pide.descripcion ? suDescripcion : null }, conocido);
      if (!v.titulo) return { tipo: 'manual', motivo: `Ese título no vale (${v.pegas[0] ?? 'revisa el largo'}).` };
      if (pide.descripcion && suDescripcion && !v.descripcion) return { tipo: 'manual', motivo: 'La página ha cambiado y la descripción que había ya no vale.' };
      const otras = otrosDe(resto).filter((x) => x !== v.titulo && validarMeta({ titulo: x }, conocido).titulo).slice(0, 3);
      return {
        tipo: 'cambiar',
        peticiones: [{ objeto: p.objeto, ops: [{ op: 'meta', hash: p.meta.hash, titulo: v.titulo, ...(v.descripcion ? { descripcion: v.descripcion } : {}) }] }],
        vista: [{ etiqueta: 'Título', antes: p.meta.titulo ?? p.titulo, despues: v.titulo, ...(otras.length ? { otras } : {}) }, ...(v.descripcion ? [{ etiqueta: 'Descripción', antes: p.meta.descripcion, despues: v.descripcion }] : [])],
        espera: { titulo: v.titulo, descripcion: v.descripcion }
      };
    }
    const descripciones = (ctx.hermanas ?? []).flatMap((x) => (typeof x.descripcion === 'string' ? [x.descripcion] : []));
    let pegas: string[] = [];
    /** Vale, pero empieza como tantas: se usa si el segundo intento no da nada mejor. */
    let reserva: Plan | null = null;
    for (let intento = 0; intento < 2; intento++) {
      const ia = await escribirMeta(ctx.q, p, { ...pide, nota: [pide.nota, pegas.length ? `La versión anterior no valía: ${pegas.join('; ')}` : ''].filter(Boolean).join('. ') || null });
      ctx.gasto(ia.usd);
      const v = validarMeta(ia.valor ?? {}, conocido);
      pegas = v.pegas;
      if ((pide.titulo && !v.titulo) || (pide.descripcion && !v.descripcion)) continue;
      const piezas = [...(v.titulo ? [{ id: 'titulo', que: 'Título para Google, de 35 a 58 caracteres', antes: p.meta.titulo ?? p.titulo, texto: v.titulo }] : []), ...(v.descripcion ? [{ id: 'descripcion', que: 'Descripción para Google, de 120 a 150 caracteres', antes: p.meta.descripcion, texto: v.descripcion }] : [])];
      const rep = await repasar(ctx.q, 'meta', `Escribir ${piezas.map((x) => x.que).join(' y ')}.${pide.busqueda ? `\n${deLaWeb(`Búsqueda principal: ${pide.busqueda}`)}\n` : ''} ${pide.nota ?? ''}`.trim(), p, piezas);
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, piezas, (x, texto) => Boolean(validarMeta({ [x.id]: texto }, conocido)[x.id as 'titulo' | 'descripcion']));
      pegas = t.fuera;
      if (t.fuera.length) continue;
      const de = (id: string) => t.quedan.find((x) => x.id === id)?.texto ?? null;
      v.titulo = de('titulo');
      v.descripcion = de('descripcion');
      const otras = (ia.valor?.otros ?? []).filter((x) => x !== v.titulo && validarMeta({ titulo: x }, conocido).titulo);
      const op: Op = { op: 'meta', hash: p.meta.hash, ...(v.titulo ? { titulo: v.titulo } : {}), ...(v.descripcion ? { descripcion: v.descripcion } : {}) };
      const plan: Plan = {
        tipo: 'cambiar',
        peticiones: [{ objeto: p.objeto, ops: [op] }],
        vista: [
          ...(v.titulo ? [{ etiqueta: 'Título', antes: p.meta.titulo ?? p.titulo, despues: v.titulo, ...(otras.length ? { otras } : {}) }] : []),
          ...(v.descripcion ? [{ etiqueta: 'Descripción', antes: p.meta.descripcion, despues: v.descripcion }] : [])
        ],
        dudoso: t.sinRepasar ? SIN_REPASAR : ruta(e.url) === '/' ? 'Es la portada: míralo con calma.' : null,
        espera: { titulo: v.titulo, descripcion: v.descripcion }
      };
      const visto = v.descripcion ? arranqueVisto(v.descripcion, descripciones) : null;
      if (!visto) return plan;
      reserva = plan;
      pegas = [visto];
    }
    return reserva ?? { tipo: 'manual', elige: true, motivo: `Brain no ha dado con un texto que valga${pegas[0] ? ` (${pegas[0]})` : ''}. Escribe qué hay que destacar y lo intenta otra vez.` };
  },
  comprobar: (p, espera) => {
    const page = extractPage(p.html ?? '', p.finalUrl);
    if (espera.titulo && !norm(page.title).includes(norm(String(espera.titulo)))) return 'El título nuevo no se ve en la página.';
    if (espera.descripcion && norm(page.metaDescription) !== norm(String(espera.descripcion))) return 'La descripción nueva no se ve en la página.';
    return null;
  }
};
