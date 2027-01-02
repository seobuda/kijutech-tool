import 'server-only';

import { abrirTextos, filas, filasTexto, norm, SIN_REPASAR, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { alFinal, elegidaEn, elementosDe, frasesCortas, linea, otrasDe, porque, sinRespaldo, SIN_SITIO, ultimoTexto, type Elemento } from '@/lib/web/habilidades/comun/propuestas';
import { seLee } from '@/lib/web/habilidades/comun/vista';
import { deLaWeb } from '@/lib/web/habilidades/ia';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { escribirSeccion, repasar } from '@/lib/web/runs/ia';

type Opcion = { tipo: string; titulo: string; texto: string; elementos: Elemento[] };
const NOMBRE: Record<string, string> = { tarjetas: 'Tarjetas', pasos: 'Pasos', preguntas: 'Preguntas' };
// Se elige entera, con un clic: la sección viaja en una línea y se vuelve a montar desde ella.
const junta = (o: Opcion) => [NOMBRE[o.tipo], o.titulo, ...(o.texto ? [o.texto] : []), ...o.elementos.map((e) => `${e.titulo}${o.tipo === 'preguntas' ? '' : ':'} ${e.texto}`)].join(' · ');
function separa(s: string): Opcion | null {
  const [nombre, titulo, ...resto] = s.split(' · ');
  const tipo = Object.keys(NOMBRE).find((k) => NOMBRE[k] === nombre);
  if (!tipo || !titulo) return null;
  const trozos = resto.map((x) => (tipo === 'preguntas' ? /^([^?]+\?) (.+)$/ : /^([^:]+): (.+)$/).exec(x));
  const texto = resto.length && !trozos[0] ? resto[0] : '';
  return { tipo, titulo, texto, elementos: trozos.slice(texto ? 1 : 0).map((m) => ({ titulo: m?.[1] ?? '', texto: m?.[2] ?? '' })) };
}
/** Con «Título exacto: » delante no puede pasar de 500. */
const CABE = 480;
function malaForma(o: Opcion): string | null {
  const s = Object.hasOwn(NOMBRE, o.tipo) ? junta(o) : '';
  if (!s || /[<>|[\]]/.test(s) || JSON.stringify(separa(s)) !== JSON.stringify(o) || o.elementos.some((e) => !e.titulo || !e.texto)) return 'formato';
  if (o.elementos.length < 2 || o.elementos.length > 4) return 'tiene que llevar de 2 a 4 apartados';
  if (s.length > CABE || o.titulo.length > 60 || o.elementos.some((e) => e.titulo.length > 60)) return 'demasiado larga';
  return [o.texto, ...o.elementos.map((e) => e.texto)].every((x) => !x || (/[.!?]$/.test(x) && frasesCortas(x))) ? null : 'frases demasiado largas o sin terminar';
}
const pegaDe = (o: Opcion, conocido: string): string | null => {
  const f = malaForma(o);
  const x = f ? null : sinRespaldo([o.titulo, o.texto, ...o.elementos.flatMap((e) => [e.titulo, e.texto])].join('. '), conocido);
  return f ?? (x ? `no consta: ${x}` : null);
};

export const seccion: Receta = {
  key: 'seccion',
  area: 'diseno',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'medio',
  accion: 'Añadir una sección',
  necesita: ['seccion.insertar'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Sección nueva', datos: { encargo: txt(p.encargo, 2000) } })),
  planificar: async (ctx, e) => {
    const encargo = txt(e.datos.encargo, 2000);
    if (!encargo && !ctx.nota) return { tipo: 'manual', elige: true, motivo: 'Falta decir qué tiene que contar la sección.' };
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const { pagina: p, html } = a;
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver qué cuenta ya.' };
    const tras = ultimoTexto(p);
    if (!tras) return { tipo: 'manual', motivo: SIN_SITIO };
    const pon = (o: Opcion, otras: Opcion[], dudoso: string | null) => ({
      tipo: 'cambiar' as const,
      peticiones: [alFinal(p, tras, o)],
      vista: [{ etiqueta: 'Sección nueva', antes: null, despues: junta(o), contexto: 'Al final de la página, con el estilo de la web. Va así: tipo · título · entrada · apartados.', ...(otras.length ? { otras: otras.map(junta) } : {}) }],
      dudoso,
      espera: { textos: [o.titulo, ...o.elementos.flatMap((x) => [x.titulo, x.texto])] }
    });
    // Ya pasó por todas las comprobaciones y la ha elegido una persona: aquí solo se mira que haya llegado entera.
    const elegida = elegidaEn(ctx.nota);
    if (elegida) {
      const o = separa(elegida);
      if (!o || malaForma(o)) return { tipo: 'manual', motivo: 'Esa opción no ha llegado entera: pide otra cosa.' };
      return pon(o, otrasDe(ctx.nota!).flatMap((x) => { const y = separa(x); return y && x !== elegida && !malaForma(y) ? [y] : []; }), null);
    }
    // Lo que diga quien revisa es un dato bueno. El encargo no: puede traer cifras de un análisis.
    const conocido = [textoDe(p), ctx.conocido, ctx.nota].filter(Boolean).join(' ');
    let pegas: string[] = [];
    for (let intento = 0; intento < 2; intento++) {
      const ia = await escribirSeccion(ctx.q, p, encargo, [ctx.nota, pegas.length ? `La versión anterior no valía: ${pegas.join('; ')}` : ''].filter(Boolean).join('. ') || null);
      ctx.gasto(ia.usd);
      const v = (ia.valor ?? {}) as Record<string, unknown>;
      if (v.sobra === true) return { tipo: 'omitir', motivo: 'La página ya cuenta eso.' };
      const todas = filas(v.opciones).slice(0, 3).map((x): Opcion => ({ tipo: linea(x.tipo), titulo: linea(x.titulo).replace(/\.$/, ''), texto: linea(x.texto), elementos: elementosDe(x.elementos) }));
      const faltan = filasTexto(v.faltan);
      if (!todas.length && faltan.length) return { tipo: 'manual', elige: true, motivo: `Faltan datos para escribirla: ${faltan.join(', ')}.` };
      const vistas = todas.map((o) => ({ o, pega: pegaDe(o, conocido) ?? (seLee(html, o.titulo) ? 'ese título ya está en la página' : null) }));
      pegas = vistas.flatMap((x) => x.pega ?? []);
      const buenas = vistas.filter((x, i) => !x.pega && vistas.findIndex((y) => !y.pega && norm(junta(y.o)) === norm(junta(x.o))) === i).map((x, i) => ({ id: `o${i + 1}`, que: 'Sección: tipo · título · entrada · apartados', texto: junta(x.o) }));
      if (!buenas.length) continue;
      const rep = await repasar(ctx.q, 'seccion', `Añadir una sección al final de la página. Son versiones distintas y se publicará solo una. Si corriges, conserva los «·» y los dos puntos.\nLo que se pidió:\n${deLaWeb(encargo.slice(0, 1500))}\n${ctx.nota ?? ''}`.trim(), p, buenas);
      ctx.gasto(rep.usd);
      const t = trasRepaso(rep.valor, buenas, (_, s) => { const o = separa(linea(s)); return Boolean(o && !pegaDe(o, conocido)); });
      pegas = t.fuera;
      const [o, ...otras] = t.quedan.map((x) => separa(linea(x.texto))!);
      if (o) return pon(o, otras, t.sinRepasar ? SIN_REPASAR : null);
    }
    return { tipo: 'manual', elige: true, motivo: `Brain no ha dado con una sección que valga${porque(pegas)}. Escribe qué tiene que contar y lo intenta otra vez.` };
  },
  sigueTocando: async (ctx, url, espera) => {
    const html = await ctx.publica(url);
    return html !== null && (espera.textos as string[]).every((t) => seLee(html, t)) ? { hecho: true, motivo: 'La sección ya está en la página.' } : null;
  },
  comprobar: (p, espera) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    return (espera.textos as string[]).every((t) => seLee(p.html!, t)) ? null : 'La sección nueva no se ve entera en la página.';
  }
};
