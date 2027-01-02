import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { esDeMuestra } from '@/lib/core/muestra';
import { abrirTextos, comoEnlace, filas, ruta, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { deLaWeb } from '@/lib/web/habilidades/ia';
import type { Plan, Receta } from '@/lib/web/habilidades/tipos';
import { elegirSitio, repasar } from '@/lib/web/runs/ia';
import { resolver } from '@/lib/web/runs/protocolo';
import { buscarAncla, cola, mismaUrl, montarFrase, palabrasClave, raiz } from '@/lib/web/runs/rules';

export const enlaces: Receta = {
  key: 'enlaces',
  area: 'enlaces_internos',
  version: 2,
  fase: 'probada',
  piensa: 'medio',
  accion: 'Poner los enlaces',
  necesita: ['texto.enlace', 'texto.sustituir'],
  antes: false,
  sigueViva: true,
  entradas: (i) => {
    const to = txt(i.to);
    const vistas = new Map<string, number>();
    return filas(i.links).filter((l) => web(txt(l.url)) && txt(l.anchor)).map((l) => {
      const url = txt(l.url);
      // Un encargo de reforzar varias páginas trae un destino por enlace.
      const suyo = txt(l.to) || to;
      const n = (vistas.get(url) ?? 0) + 1;
      vistas.set(url, n);
      return { url, clave: `${url}${n > 1 ? `#${n}` : ''}`, etiqueta: `Enlace hacia ${ruta(suyo)}`, datos: { to: suyo, anchor: txt(l.anchor, 200) } };
    });
  },
  planificar: async (ctx, e) => {
    const to = txt(e.datos.to);
    const anchor = txt(e.datos.anchor);
    if (mismaUrl(e.url, to)) return { tipo: 'omitir', motivo: 'La página se enlazaría a sí misma.' };
    const a = await abrirTextos(ctx, e.url, (x) => (x.enlaces.some((l) => mismaUrl(l.url, to, x.url) && !/\bnofollow\b/i.test(l.rel ?? '')) ? { tipo: 'ya', motivo: 'El enlace ya estaba puesto.' } : null));
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const alli = await ctx.publica(to);
    if (alli && esDeMuestra(alli, to)) return { tipo: 'manual', motivo: 'La página de destino tiene textos de muestra sin cambiar: termínala o retírala antes de enlazarla.' };
    const url = comoEnlace(ctx, to);
    const directo = buscarAncla(p.segmentos, anchor);
    const poner = (l: NonNullable<ReturnType<typeof buscarAncla>>, dudoso: string | null): Plan => ({
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'texto.enlace', ref: l.ref, hash: l.hash, ancla: l.ancla, n: l.n, url }] }],
      vista: [{ etiqueta: 'Enlace', antes: null, despues: l.ancla, contexto: l.contexto }],
      dudoso,
      espera: { to, ancla: l.ancla }
    });
    if (directo && !ctx.nota) return poner(directo, null);
    const [d] = await resolver(ctx.http, ctx.sitio, [to]);
    const destino = { titulo: d?.titulo || ruta(to), url: to };
    const SIN_PALABRAS: Plan = { tipo: 'manual', motivo: 'Ese texto no está en la página y no hay unas palabras parecidas.' };
    const NO_ENCAJA: Plan = { tipo: 'manual', motivo: 'Brain no ha encontrado una frase que encaje bien.' };
    const intento = async (aviso: string | null): Promise<Plan> => {
      const ia = await elegirSitio(ctx.q, p, destino, anchor, [ctx.nota, aviso].filter(Boolean).join('\n') || null);
      ctx.gasto(ia.usd);
      const seg = ia.valor && p.segmentos.find((s) => s.ref === ia.valor!.ref);
      if (!ia.valor || !seg || !seg.editable) return { tipo: 'manual', motivo: 'Ese texto no está en la página y no hay ningún párrafo donde el enlace encaje.' };
      if (!ia.valor.frase) {
        const l = buscarAncla([seg], ia.valor.ancla);
        const afin = new Set([...palabrasClave(anchor), ...palabrasClave(destino.titulo)].map(raiz));
        if (l && palabrasClave(l.ancla).some((w) => afin.has(raiz(w))) && l.ancla.split(/\s+/).length <= 9) return poner(l, 'El texto propuesto no estaba: se han usado otras palabras de la página.');
        return SIN_PALABRAS;
      }
      const f = montarFrase(seg, { ref: seg.ref, frase: ia.valor.frase, ancla: ia.valor.ancla }, url, `${textoDe(p)} ${destino.titulo}`);
      if (!f || !seg.enlazable) return NO_ENCAJA;
      // Corregirla movería el enlace de sitio: la frase vale entera o no se pone.
      const piezas = [{ id: 'frase', que: `Frase nueva, con un enlace a «${destino.titulo}», detrás de: ${seg.texto.replace(/\s+/g, ' ').slice(-300)}`, texto: f.frase }];
      const rep = await repasar(ctx.q, 'enlaces', `Enlazar hacia la página de destino con una frase que encaje.\n${deLaWeb(`Destino: ${destino.titulo}`)}\n${ctx.nota ?? ''}`.trim(), p, piezas);
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, piezas, () => false);
      if (!t.quedan.length) return NO_ENCAJA;
      // Se publica sin enseñarla antes: una frase que nadie ha repasado no sale.
      if (t.sinRepasar) return { tipo: 'manual', motivo: 'Brain ha escrito una frase, pero no ha podido repasarla. Vuelve a pedirlo más tarde.' };
      return {
        tipo: 'cambiar',
        peticiones: [{ objeto: p.objeto, ops: [{ op: 'texto.sustituir', ref: seg.ref, hash: seg.hash, html: f.html }] }],
        vista: [{ etiqueta: 'Frase nueva', antes: null, despues: f.frase, contexto: `${cola(seg.texto.replace(/\s+/g, ' ').trim(), 160)} ${f.frase}` }],
        dudoso: 'Brain ha escrito una frase nueva para el enlace.',
        espera: { to, ancla: ia.valor.ancla }
      };
    };
    const primero = await intento(null);
    // Una segunda vez, sabiendo qué falló. Si tampoco, lo hace una persona.
    if (primero === SIN_PALABRAS) return intento('Las palabras elegidas antes no describen la página de destino. Escribe una frase nueva.');
    if (primero === NO_ENCAJA) return intento('La frase anterior no encajaba. Elige otro párrafo más relacionado y escribe una frase más sencilla, sin datos que no estén en la página.');
    return primero;
  },
  comprobar: (p, espera, url) => {
    const page = extractPage(p.html ?? '', p.finalUrl);
    const suyos = page.links.filter((l) => mismaUrl(l.url, String(espera.to), url));
    if (!suyos.length) return 'El enlace no se ve en la página.';
    return suyos.some((l) => !l.nofollow) ? null : 'El enlace lleva «nofollow».';
  }
};
