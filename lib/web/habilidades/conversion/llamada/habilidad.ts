import 'server-only';

import { abrirTextos, anclaVacia, comoEnlace, filas, norm, pedidaEn, SIN_REPASAR, textoDe, trasRepaso, txt, web } from '@/lib/web/habilidades/comun';
import { elegidaEn, otrasDe, porque, prisasNuevas, SIN_SITIO } from '@/lib/web/habilidades/comun/propuestas';
import { telefonosDe } from '@/lib/web/habilidades/comun/telefonos';
import { claveEnlace, enlacesVistos, seLee, vaAntes } from '@/lib/web/habilidades/comun/vista';
import type { Ctx, Receta } from '@/lib/web/habilidades/tipos';
import { LEJOS, mirarPagina, SUYA, tardaEnInvitar } from '@/lib/web/diagnostico/reglas';
import { escribirLlamada, repasar } from '@/lib/web/runs/ia';
import type { Leido, Segmento } from '@/lib/web/runs/protocolo';
import { contarPalabras, datosInventados, mismaUrl, plano, promesasNuevas } from '@/lib/web/runs/rules';

type Opcion = { titulo: string; frase: string; boton: string };
type Destino = { url: string; que: string };
// Se elige entera, con un clic: título, frase y botón viajan en una línea.
const junta = (o: Opcion) => `${o.titulo} · ${o.frase} · ${o.boton}`;
const separa = (s: string): Opcion | null => { const [titulo, frase, boton, mas] = s.split(' · ').map((x) => x.trim()); return titulo && frase && boton && !mas ? { titulo, frase, boton } : null; };

export function vale(o: Opcion, conocido: string): string | null {
  const todo = `${o.titulo} ${o.frase} ${o.boton}`;
  if (!o.titulo || !o.frase || !o.boton || /[<>·|]/.test(todo)) return 'formato';
  if (o.titulo.length > 60 || o.frase.length > 150 || contarPalabras(o.frase) > 24 || o.boton.length > 30 || contarPalabras(o.boton) > 5) return 'demasiado largo';
  if (!/[.!?]$/.test(o.frase) || anclaVacia(o.boton)) return 'frase sin terminar o botón que no dice nada';
  const mal = [...datosInventados(todo, conocido), ...promesasNuevas(todo, conocido), ...prisasNuevas(todo, conocido)];
  return mal.length ? `no está en la web: ${mal[0]}` : null;
}

const CONTACTO = /^(contacto|contacta|contactar|contactanos|contacte|contact|contact-us|pide-cita|pedir-cita|presupuesto|pide-presupuesto|pedir-presupuesto|solicitar-presupuesto|solicita-presupuesto|demana-pressupost)$/;
const partes = (u: string) => { const [a, ...r] = plano(decodeURIComponent(new URL(u).pathname)).split('/').filter(Boolean); return /^[a-z]{2}$/.test(a ?? '') ? { idioma: a, resto: r } : { idioma: '', resto: a ? [a, ...r] : [] }; };
const esContacto = (u: string) => { const { resto } = partes(u); return resto.length === 1 && CONTACTO.test(resto[0]); };
async function destinoDe(ctx: Ctx, url: string, html: string): Promise<Destino | null> {
  const nota = ctx.nota ?? '';
  const pedida = pedidaEn(nota, ctx.origen);
  const pide = plano(nota);
  const pagina = async (): Promise<Destino | null> => {
    const todas = await ctx.publicadas();
    const suya = pedida ? todas.filter((c) => mismaUrl(c.url, pedida)) : todas.filter((c) => esContacto(c.url) && partes(c.url).idioma === partes(url).idioma).sort((a, b) => Number(partes(b.url).resto[0].startsWith('contact')) - Number(partes(a.url).resto[0].startsWith('contact')));
    for (const c of suya.slice(0, 3)) if ((await ctx.estado(c.url)).status === 200) return { url: comoEnlace(ctx, c.url), que: `la página «${c.titulo}»` };
    return null;
  };
  const tel = async (): Promise<Destino | null> => { const [t] = telefonosDe(ctx.conocido); return t ? { url: `tel:+34${t}`, que: 'una llamada de teléfono' } : null; };
  // El número de WhatsApp no está en la ficha: vale el que ya usa la web.
  const whatsapp = async (): Promise<Destino | null> => { const l = enlacesVistos(html, url).find((x) => /^https:\/\/(wa\.me\/\+?\d{8,}|api\.whatsapp\.com\/send\/?\?(.*&)?phone=\d{8,})/i.test(x.clave)); return l ? { url: l.clave, que: 'un mensaje de WhatsApp' } : null; };
  if (pedida) return pagina();
  if (/whats/.test(pide)) return whatsapp();
  if (/\b(telefono|llamar|llamada|llame)\b/.test(pide)) return tel();
  return (await pagina()) ?? (await tel()) ?? whatsapp();
}

const YA = 'La página ya lleva a contactar.';
/** ¿Lo resuelve ya? En un artículo no basta con que esté: tiene que verse antes de acabarlo. */
const yaInvita = (html: string, medio: boolean): boolean => { const v = mirarPagina(html); return v.contacto && !(medio && tardaEnInvitar(v)); };
const PUESTA = 'Brain ya puso una llamada en esta página.';
/** Título, fecha y pies de foto también cuentan al leer, y no están en los textos que se editan. */
const MARGEN = 100;
/** Un texto de la primera parte tras el que empieza otro apartado: así no parte una explicación. Nunca tan abajo que siga quedando lejos. */
export function aMitad(segmentos: Segmento[]): Segmento | null {
  const largo = (s: Segmento) => contarPalabras(s.texto);
  const total = segmentos.reduce((n, s) => n + largo(s), 0);
  let van = 0;
  const sitios: { s: Segmento; lejos: number }[] = [];
  segmentos.forEach((s, i) => {
    van += largo(s);
    if (s.editable && !/^h[1-6]$/.test(s.tipo) && /^h[23]$/.test(segmentos[i + 1]?.tipo ?? '') && van >= 150 && van <= Math.min(total * 0.7, LEJOS - MARGEN)) sitios.push({ s, lejos: Math.abs(van - Math.min(total * 0.4, LEJOS - MARGEN)) });
  });
  return sitios.sort((a, b) => a.lejos - b.lejos)[0]?.s ?? null;
}
export const llamada: Receta = {
  key: 'llamada',
  area: 'conversion',
  version: 3,
  fase: 'probada',
  estreno: true,
  piensa: 'medio',
  accion: 'Añadir una llamada a la acción',
  necesita: ['seccion.insertar'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Llamada a la acción', datos: p.medio === true ? { medio: true } : {} })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const { pagina: p, html } = a;
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver si ya invita a contactar.' };
    const medio = e.datos.medio === true;
    if (yaInvita(html, medio)) return { tipo: 'ya', motivo: YA };
    // Aunque quede más abajo de lo que gustaría: dos llamadas de Brain en la misma página, nunca.
    if (SUYA.test(html)) return { tipo: 'ya', motivo: PUESTA };
    if (esContacto(e.url)) return { tipo: 'omitir', motivo: 'Es la página de contacto: no la necesita.' };
    const ultimo = medio ? aMitad(p.segmentos) : p.segmentos.filter((s) => s.editable).at(-1);
    if (!ultimo) return { tipo: 'manual', motivo: medio ? 'El principio del artículo no tiene apartados, y Brain no quiere partir una explicación. Ponla tú donde encaje.' : SIN_SITIO };
    // Al elegir otra opción, la indicación es su texto («Llamar ahora»), no un destino: se queda el que había.
    const elegida = elegidaEn(ctx.nota);
    const era = ctx.previa;
    const destino = elegida ? (era?.destino && era.que ? { url: String(era.destino), que: String(era.que) } : await destinoDe({ ...ctx, nota: null }, e.url, html)) : await destinoDe(ctx, e.url, html);
    if (!destino || (!/^(tel:|https:\/\/(wa\.me|api\.whatsapp))/.test(destino.url) && mismaUrl(destino.url, e.url))) return { tipo: 'manual', elige: true, motivo: 'Brain no encuentra a dónde llevarla: ni página de contacto, ni teléfono en la ficha, ni WhatsApp. Escribe una dirección de la web.' };
    const conocido = `${textoDe(p)} ${ctx.conocido} ${ctx.contesta ?? ''}`;
    const pon = (o: Opcion, otras: Opcion[], dudoso: string | null) => ({
      tipo: 'cambiar' as const,
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'seccion.insertar', ref: ultimo.ref, hash: ultimo.hash, posicion: 'despues', seccion: { tipo: 'llamada', titulo: o.titulo, texto: o.frase, boton: { texto: o.boton, url: destino.url }, fondo: 'marca' } }] }],
      vista: [{ etiqueta: 'Llamada: título · frase · botón', antes: null, despues: junta(o), contexto: `${medio ? `A mitad del artículo, después de «${ultimo.texto.slice(0, 60).trim()}…».` : 'Al final de la página.'} El botón lleva a ${destino.que}.`, ...(otras.length ? { otras: otras.map(junta) } : {}) }],
      dudoso,
      espera: { titulo: o.titulo, boton: o.boton, destino: destino.url, que: destino.que, ...(medio ? { medio, antesDe: p.segmentos[p.segmentos.indexOf(ultimo) + 1].texto } : {}) }
    });
    // Quien revisa ha elegido otra de las propuestas: se pone tal cual, sin volver a escribir.
    if (elegida) {
      const o = separa(elegida);
      const pega = o ? vale(o, conocido) : 'formato';
      return o && !pega ? pon(o, otrasDe(ctx.nota!).flatMap((x) => { const y = separa(x); return y && junta(y) !== junta(o) && !vale(y, conocido) ? [y] : []; }), null) : { tipo: 'manual', motivo: `Esa opción no vale${porque([pega!])}.` };
    }
    let pegas: string[] = [];
    for (let intento = 0; intento < 2; intento++) {
      const ia = await escribirLlamada(ctx.q, p, { destino: destino.que, ...(medio ? { donde: 'la mitad de este artículo. Quien lee aún no ha terminado: enlaza con lo que acaba de leer, sin cortar' } : {}), nota: [ctx.nota, pegas.length ? `La versión anterior no valía: ${pegas.join('; ')}` : ''].filter(Boolean).join('. ') || null });
      ctx.gasto(ia.usd);
      const todas = (ia.valor ?? []).map((o) => ({ o, pega: vale(o, conocido) }));
      pegas = todas.flatMap((x) => (x.pega ? [x.pega] : []));
      const buenas = todas.filter((x, i) => !x.pega && todas.findIndex((y) => !y.pega && norm(y.o.titulo) === norm(x.o.titulo)) === i).map((x, i) => ({ id: `o${i + 1}`, que: 'Llamada a la acción: título · frase · botón', texto: junta(x.o), o: x.o }));
      if (!buenas.length) continue;
      const rep = await repasar(ctx.q, 'llamada', `Escribir varias llamadas a la acción para ${medio ? 'la mitad de este artículo' : 'el final de esta página'}. El botón lleva a ${destino.que}. Se publicará solo una. ${ctx.nota ?? ''}`.trim(), p, buenas.map(({ id, que, texto }) => ({ id, que, texto })));
      ctx.gasto(rep.usd);
      // Una corrección puede romper las tres partes: si no vale tal cual, se descarta.
      const t = trasRepaso(rep.valor, buenas, () => false);
      pegas = t.fuera;
      if (!t.quedan.length) continue;
      const [o, ...otras] = t.quedan.map((x) => x.o);
      return pon(o, otras, t.sinRepasar ? SIN_REPASAR : null);
    }
    return { tipo: 'manual', elige: true, motivo: `Brain no ha dado con una llamada que valga${porque(pegas)}. Escribe a qué hay que invitar y lo intenta otra vez.` };
  },
  sigueTocando: async (ctx, url, espera) => {
    const html = await ctx.publica(url);
    if (html === null) return null;
    return SUYA.test(html) ? { hecho: true, motivo: PUESTA } : yaInvita(html, espera?.medio === true) ? { hecho: true, motivo: YA } : null;
  },
  comprobar: (p, espera, url) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    if (!seLee(p.html, String(espera.titulo))) return 'La llamada nueva no se ve en la página.';
    if (espera.medio && !vaAntes(p.html, String(espera.titulo), String(espera.antesDe))) return 'La llamada no ha quedado a mitad del artículo.';
    return enlacesVistos(p.html, url).some((l) => norm(l.texto) === norm(String(espera.boton)) && l.clave === claveEnlace(String(espera.destino), url)) ? null : 'El botón de la llamada no lleva a donde debe.';
  }
};
