import 'server-only';

import { abrirTextos, filas, filasTexto, norm, SIN_REPASAR, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { alFinal, elementosDe, frasesCortas, linea, porque, sinRespaldo, SIN_SITIO, ultimoTexto, type Elemento } from '@/lib/web/habilidades/comun/propuestas';
import { seLee } from '@/lib/web/habilidades/comun/vista';
import { deLaWeb } from '@/lib/web/habilidades/ia';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { ordenarFichas, repasar } from '@/lib/web/runs/ia';

const TIPO = {
  equipo: { etiqueta: 'Sección del equipo', falta: 'Escribe el nombre de cada persona y a qué se dedica.', confirma: 'Confirma que estas personas aceptan salir en la web.' },
  casos: { etiqueta: 'Trabajos hechos', falta: 'Escribe uno o varios trabajos: qué era, dónde y qué se hizo.', confirma: 'Confirma que esos clientes aceptan que se cuente su trabajo.' }
};
const junta = (x: Elemento) => `${x.titulo}\n${x.texto}`;
function pegaDe(x: Elemento, datos: string, equipo: boolean): string | null {
  const s = `${x.titulo} ${x.texto}`;
  if (!x.titulo || !x.texto || x.titulo.length > 80 || x.texto.length > 320 || /[<>[\]]|\S@\S/.test(s) || !/[.!?]$/.test(x.texto) || !frasesCortas(x.texto)) return 'formato';
  if (equipo && !norm(datos).includes(norm(x.titulo))) return `ese nombre no consta: ${x.titulo}`;
  const no = sinRespaldo(`${x.titulo}. ${x.texto}`, datos);
  return no && `no consta: ${no}`;
}

export const equipo_casos: Receta = {
  key: 'equipo_casos',
  area: 'marca',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'medio',
  accion: 'Enseñar el equipo o los trabajos',
  necesita: ['seccion.insertar'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => {
    const tipo = i.tipo === 'casos' ? 'casos' : i.tipo === 'equipo' ? 'equipo' : null;
    return tipo ? filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: TIPO[tipo].etiqueta, datos: { tipo, datos: txt(i.datos, 6000) } })) : [];
  },
  planificar: async (ctx, e) => {
    const tipo = e.datos.tipo === 'casos' ? 'casos' : 'equipo';
    const datos = txt(e.datos.datos, 6000);
    // Solo vale lo que ha contado una persona: ni la página ni la ficha dicen quién trabaja allí hoy.
    const sabe = [datos, ctx.nota].filter(Boolean).join('\n');
    if (sabe.length < 8) return { tipo: 'manual', elige: true, motivo: TIPO[tipo].falta };
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const { pagina: p, html } = a;
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver qué enseña ya.' };
    const tras = ultimoTexto(p);
    if (!tras) return { tipo: 'manual', motivo: SIN_SITIO };
    let pegas: string[] = [];
    for (let intento = 0; intento < 2; intento++) {
      const ia = await ordenarFichas(ctx.q, p, tipo, datos, [ctx.nota, pegas.length ? `La versión anterior no valía: ${pegas.join('; ')}` : ''].filter(Boolean).join('. ') || null);
      ctx.gasto(ia.usd);
      const v = (ia.valor ?? {}) as Record<string, unknown>;
      const faltan = filasTexto(v.faltan);
      const titulo = linea(v.titulo).replace(/\.$/, '');
      const todos = elementosDe(v.elementos).slice(0, 8);
      if (!todos.length && faltan.length) return { tipo: 'manual', elige: true, motivo: `Falta saber: ${faltan.join(', ')}.` };
      pegas = todos.flatMap((x) => pegaDe(x, sabe, tipo === 'equipo') ?? []);
      if (!titulo || titulo.length > 60 || /[<>[\]]/.test(titulo) || sinRespaldo(titulo, sabe)) pegas.unshift('título de la sección');
      // Una tarjeta mala tumba el intento: publicar a medio equipo es peor que pedir ayuda.
      if (!todos.length || pegas.length) continue;
      const nuevos = todos.filter((x) => !seLee(html, x.titulo) || !seLee(html, x.texto));
      if (!nuevos.length) return { tipo: 'ya', motivo: 'La página ya lo enseña.' };
      const piezas = nuevos.map((x, i) => ({ id: `t${i}`, que: `Tarjeta de la sección «${titulo}»: título y texto en dos líneas`, texto: junta(x) }));
      const rep = await repasar(ctx.q, 'equipo_casos', `Añadir a la página una sección con ${tipo === 'equipo' ? 'el equipo' : 'trabajos hechos'}. Lo que sigue lo ha contado una persona y es cierto, aunque la página no lo diga:\n${deLaWeb(sabe.slice(0, 2500))}`, p, piezas);
      ctx.gasto(rep.usd);
      const parte = (s: string): Elemento => { const [t, ...r] = s.split('\n'); return { titulo: linea(t), texto: linea(r.join(' ')) }; };
      const t = trasRepaso(rep.valor, piezas, (_, s) => !pegaDe(parte(s), sabe, tipo === 'equipo'));
      pegas = t.fuera;
      if (pegas.length) continue;
      const elementos = t.quedan.map((x) => parte(x.texto));
      return {
        tipo: 'cambiar',
        peticiones: [alFinal(p, tras, { tipo: 'tarjetas', titulo, elementos })],
        vista: [{ etiqueta: 'Título de la sección', antes: null, despues: titulo }, ...elementos.map((x) => ({ etiqueta: tipo === 'equipo' ? 'Persona' : 'Trabajo', antes: null, despues: `${x.titulo}\n${x.texto}` }))],
        dudoso: [faltan.length ? `Se ha quedado fuera algo: ${faltan.join(', ')}.` : '', t.sinRepasar ? SIN_REPASAR : '', TIPO[tipo].confirma].filter(Boolean).join(' '),
        espera: { textos: [titulo, ...elementos.flatMap((x) => [x.titulo, x.texto])] }
      };
    }
    return { tipo: 'manual', elige: true, motivo: `Brain no ha podido ordenarlo sin añadir nada${porque(pegas)}. Escríbelo con más detalle.` };
  },
  sigueTocando: async (ctx, url, espera) => {
    const html = await ctx.publica(url);
    return html !== null && (espera.textos as string[]).every((t) => seLee(html, t)) ? { hecho: true, motivo: 'La página ya lo enseña.' } : null;
  },
  comprobar: (p, espera) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    return (espera.textos as string[]).every((t) => seLee(p.html!, t)) ? null : 'La sección no se ve entera en la página.';
  }
};
