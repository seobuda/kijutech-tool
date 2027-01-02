import 'server-only';

import { esDeMuestra } from '@/lib/core/muestra';
import { abrirTextos, esc, filas, filasTexto, norm, SIN_REPASAR, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { proponerMejoras, repasar } from '@/lib/web/runs/ia';
import type { Op } from '@/lib/web/runs/protocolo';
import { decodificar, validarEdiciones } from '@/lib/web/runs/rules';

export const mejorar: Receta = {
  key: 'mejorar',
  area: 'contenido',
  version: 2,
  fase: 'probada',
  piensa: 'alto',
  accion: 'Mejorar los textos',
  necesita: ['texto.sustituir', 'texto.insertar'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Textos de la página', datos: { encargo: txt(p.encargo, 4000), busqueda: txt(p.busqueda, 200) || null } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (!p.segmentos.some((s) => s.editable)) return { tipo: 'manual', motivo: 'Brain no encuentra textos que pueda cambiar en esta página.' };
    const html = await ctx.publica(e.url);
    if (html && esDeMuestra(html, e.url)) return { tipo: 'manual', motivo: 'Es una plantilla de muestra sin terminar. Retocarla a trozos la dejaría a medias: hay que escribirla entera o retirarla.' };
    const ia = await proponerMejoras(ctx.q, p, txt(e.datos.encargo, 4000) || 'Mejorar la página para la búsqueda principal.', e.datos.busqueda as string | null, ctx.nota);
    ctx.gasto(ia.usd);
    // Lo que diga la persona que revisa también es un dato bueno.
    const v = validarEdiciones(ia.valor, p, `${textoDe(p)} ${ctx.conocido} ${ctx.nota ?? ''}`);
    const faltan = filasTexto((ia.valor as { faltan?: unknown } | null)?.faltan);
    if (!v.buenas.length) return { tipo: 'manual', motivo: faltan.length ? `Faltan datos para escribirlo: ${faltan.join(', ')}.` : 'Brain no ha encontrado un cambio que mejore la página con seguridad.' };
    const seg = new Map(p.segmentos.map((s) => [s.ref, s]));
    // Se repasa todo junto: así se ve si dos cambios dicen lo mismo. Una sección con un fallo se cae entera.
    const textoDeEdicion = (b: (typeof v.buenas)[number]) => (b.accion === 'sustituir' ? decodificar(b.html!) : b.bloques!.map((x) => x.texto ?? x.items!.join('; ')).join('\n'));
    const piezas = v.buenas.map((b) => ({ id: b.ref, que: b.accion === 'sustituir' ? 'Texto que sustituye al anterior' : `Sección nueva detrás de: ${seg.get(b.ref)!.texto.slice(0, 200)}`, antes: b.accion === 'sustituir' ? seg.get(b.ref)!.texto : null, texto: textoDeEdicion(b) }));
    const rep = await repasar(ctx.q, 'mejorar', `${txt(e.datos.encargo, 2000)} ${ctx.nota ?? ''}`.trim() || 'Mejorar la página.', p, piezas);
    ctx.gasto(rep.usd);
    const conocido = `${textoDe(p)} ${ctx.conocido} ${ctx.nota ?? ''}`;
    const uno = (ref: string, texto: string) => validarEdiciones({ cambios: [{ ref, accion: 'sustituir', texto, motivo: v.buenas.find((b) => b.ref === ref)?.motivo }] }, p, conocido).buenas[0];
    const t = trasRepaso(rep.valor, piezas, (x, texto) => v.buenas.find((b) => b.ref === x.id)?.accion === 'sustituir' && Boolean(uno(x.id, texto)));
    const corregidas = new Map(t.quedan.map((x) => [x.id, x]));
    v.buenas = v.buenas.flatMap((b) => { const x = corregidas.get(b.ref); return !x ? [] : x.corregida ? [uno(b.ref, x.texto)] : [b]; });
    if (!v.buenas.length) return { tipo: 'manual', motivo: `Brain escribió cambios, pero al repasarlos no valían${t.fuera[0] ? ` (${t.fuera[0]})` : ''}.` };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: v.buenas.map((b): Op => (b.accion === 'sustituir' ? { op: 'texto.sustituir', ref: b.ref, hash: seg.get(b.ref)!.hash, html: b.html } : { op: 'texto.insertar', ref: b.ref, hash: seg.get(b.ref)!.hash, posicion: 'despues', bloques: b.bloques!.map((x) => (x.items ? { tipo: x.tipo, items: x.items.map(esc) } : { tipo: x.tipo, html: esc(x.texto!) })) })) }],
      vista: v.buenas.map((b) => (b.accion === 'sustituir' ? { etiqueta: b.motivo || 'Texto reescrito', antes: seg.get(b.ref)!.texto, despues: decodificar(b.html!) } : { etiqueta: b.motivo || 'Sección nueva', antes: null, despues: b.bloques!.map((x) => x.texto ?? x.items!.map((y) => `• ${y}`).join('\n')).join('\n') })),
      dudoso: t.sinRepasar ? SIN_REPASAR : faltan.length ? `Faltan datos: ${faltan.join(', ')}.` : null,
      espera: { textos: v.buenas.map((b) => (b.accion === 'sustituir' ? decodificar(b.html!) : b.bloques![0].texto ?? b.bloques![0].items![0]).slice(0, 80)) }
    };
  },
  comprobar: (p, espera) => {
    const visible = norm((p.html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));
    const faltan = (espera.textos as string[]).filter((t) => !visible.includes(norm(t)));
    return faltan.length ? `${faltan.length === 1 ? 'Un texto nuevo no se ve' : `${faltan.length} textos nuevos no se ven`} en la página.` : null;
  }
};
