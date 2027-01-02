import 'server-only';

import { abrirTextos, esc, filas, filasTexto, norm, SIN_REPASAR, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { escribirRespuesta, repasar } from '@/lib/web/runs/ia';
import type { Op } from '@/lib/web/runs/protocolo';
import { contarPalabras, datosInventados, promesasNuevas } from '@/lib/web/runs/rules';

const MIN = 40;
const MAX = 60;

export const respuesta: Receta = {
  key: 'respuesta',
  area: 'geo',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'medio',
  accion: 'Poner la respuesta arriba',
  necesita: ['texto.insertar'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Respuesta directa', datos: { busqueda: txt(p.busqueda, 200) || null } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const busqueda = txt(e.datos.busqueda, 200) || null;
    const parrafos = p.segmentos.filter((s) => s.tipo === 'p' && s.editable && s.texto.trim().length > 30);
    const [primero, ultimo] = [parrafos[0], parrafos.at(-1)];
    if (!primero) return { tipo: 'manual', motivo: 'Brain no encuentra en esta página un párrafo antes del que ponerla.' };
    const conocido = [textoDe(p), ctx.conocido, ctx.nota].filter(Boolean).join(' ');
    const limpia = (v: unknown) => txt(v, 1200).replace(/\s+/g, ' ');
    const malo = (t: string) => /[<>{}[\]]/.test(t) || datosInventados(t, conocido).length > 0 || promesasNuevas(t, conocido).length > 0;
    const cabe = (t: string) => contarPalabras(t) >= MIN && contarPalabras(t) <= MAX;
    // Una pregunta es real si alguien la ha buscado.
    const buscado = norm([busqueda, ctx.q.alrededor, ctx.nota].filter(Boolean).join(' · '));
    let pega = '';
    for (let intento = 0; intento < 2; intento++) {
      const ia = await escribirRespuesta(ctx.q, p, busqueda, [ctx.nota, pega && `La versión anterior no valía: ${pega}`].filter(Boolean).join('. ') || null);
      ctx.gasto(ia.usd);
      const v = (ia.valor ?? {}) as Record<string, unknown>;
      if (v.ya === true) return { tipo: 'omitir', motivo: 'La página ya responde en su primer párrafo.' };
      const faltan = filasTexto(v.faltan);
      const texto = limpia(v.respuesta);
      if (!texto && faltan.length) return { tipo: 'manual', elige: true, motivo: `Faltan datos para responder: ${faltan.join(', ')}.` };
      if (!cabe(texto)) { pega = `tenía ${contarPalabras(texto)} palabras y van de ${MIN} a ${MAX}`; continue; }
      if (malo(texto)) { pega = 'daba un dato o una promesa que no está en la página'; continue; }
      // Con un solo párrafo, las preguntas irían pegadas a la respuesta.
      const preguntas = ultimo === primero ? [] : filas(v.preguntas).slice(0, 4).map((x) => ({ pregunta: limpia(x.pregunta).slice(0, 200), respuesta: limpia(x.respuesta), de: norm(txt(x.de, 300)) }))
        .filter((x) => x.pregunta && x.de.length >= 6 && buscado.includes(x.de) && contarPalabras(x.respuesta) >= 8 && contarPalabras(x.respuesta) <= 80 && !malo(`${x.pregunta} ${x.respuesta}`) && !norm(textoDe(p)).includes(norm(x.pregunta)));
      const piezas = [{ id: 'respuesta', que: `Primer párrafo de la página, de ${MIN} a ${MAX} palabras: responde a «${busqueda ?? p.titulo}»`, texto }, ...preguntas.map((x, i) => ({ id: `p${i}`, que: `Respuesta a «${x.pregunta}», al final de la página`, texto: x.respuesta }))];
      const rep = await repasar(ctx.q, 'respuesta', `Añadir arriba una respuesta directa y preguntas al final. ${ctx.nota ?? ''}`.trim(), p, piezas);
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, piezas, (x, s) => !malo(s) && (x.id !== 'respuesta' || cabe(s)));
      const buena = t.quedan.find((x) => x.id === 'respuesta')?.texto;
      if (!buena) { pega = t.fuera[0] || 'no respondía'; continue; }
      const quedan = preguntas.flatMap((x, i) => { const r = t.quedan.find((y) => y.id === `p${i}`); return r ? [{ pregunta: x.pregunta, respuesta: r.texto }] : []; });
      const titulo = limpia(v.titulo_preguntas).slice(0, 60);
      const encabezado = titulo && !malo(titulo) ? titulo : 'Preguntas frecuentes';
      const ops: Op[] = [
        { op: 'texto.insertar', ref: primero.ref, hash: primero.hash, posicion: 'antes', bloques: [{ tipo: 'p', html: esc(buena) }] },
        ...(quedan.length ? [{ op: 'texto.insertar', ref: ultimo!.ref, hash: ultimo!.hash, posicion: 'despues', bloques: [{ tipo: 'h2', html: esc(encabezado) }, ...quedan.flatMap((x) => [{ tipo: 'h3', html: esc(x.pregunta) }, { tipo: 'p', html: esc(x.respuesta) }])] }] : [])
      ];
      return {
        tipo: 'cambiar',
        peticiones: [{ objeto: p.objeto, ops }],
        vista: [{ etiqueta: 'Respuesta, arriba del todo', antes: null, despues: buena }, ...(quedan.length ? [{ etiqueta: `${encabezado}, al final`, antes: null, despues: quedan.map((x) => `${x.pregunta}\n${x.respuesta}`).join('\n\n') }] : [])],
        dudoso: t.sinRepasar ? SIN_REPASAR : faltan.length ? `Faltan datos: ${faltan.join(', ')}.` : null,
        espera: { textos: [buena, ...quedan.map((x) => x.pregunta)].map((x) => x.slice(0, 80)) }
      };
    }
    return { tipo: 'manual', elige: true, motivo: `Brain no ha dado con una respuesta que valga (${pega}). Escribe qué contestarías tú y lo intenta otra vez.` };
  },
  comprobar: (p, espera) => {
    const visible = norm((p.html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));
    return (espera.textos as string[]).some((t) => !visible.includes(norm(t))) ? 'La respuesta no se ve en la página.' : null;
  }
};
