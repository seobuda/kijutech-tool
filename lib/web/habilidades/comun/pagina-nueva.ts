import 'server-only';

// Módulo Web · escribir una página nueva y dejarla en borrador. Lo comparten las habilidades de página de servicio, de zona y
// de campaña: cada una pone sus condiciones y su encargo; aquí está lo que tienen igual.
import { and, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webRunItems, webRuns, webSites } from '@/lib/db/schema';
import { comoEnlace, esc, filas, filasTexto, norm, ruta, SIN_REPASAR, textoDe, trasRepaso, txt } from '@/lib/web/habilidades/comun';
import { deLaWeb, indicacion, type ConCoste, type Pieza, type QuienPide, type Repaso } from '@/lib/web/habilidades/ia';
import type { Ctx, Plan, Vista } from '@/lib/web/habilidades/tipos';
import { contenidos, leer, type Contenido, type Leido } from '@/lib/web/runs/protocolo';
import { contarPalabras, datosInventados, palabrasClave, parecidas, plano, promesasNuevas, raiz, soloVisibles, validarMeta } from '@/lib/web/runs/rules';

export type Encargo = { /** De qué va, tal como lo diría una persona. */ tema: string; busqueda: string | null; busquedas: string[]; /** Lo que pide quien la encarga. */ detalle: string; /** Un dato cierto que hay que contar. */ dato?: string | null };
export type Muestra = { url: string; pagina: Leido };
export type ParaEscribir = Encargo & { muestras: Muestra[]; destino: Destino; nota: string | null };
type Escribir = (q: QuienPide, e: ParaEscribir) => Promise<ConCoste<unknown>>;
type Repasar = (q: QuienPide, habilidad: string, encargo: string, pagina: Leido, piezas: Pieza[]) => Promise<ConCoste<Map<string, Repaso>>>;

/** Google castiga crear páginas en masa. Las de campaña no cuentan: no salen en Google. */
export const MAX_NUEVAS_MES = 4;
const CUENTAN = ['pagina_servicio', 'pagina_zona', 'traducir'];
/** Lo que llega en el encargo. No hay página todavía: la dirección va vacía y el tema es la clave. */
export const entradasNuevas = (v: unknown) => filas(v).flatMap((n) => {
  const tema = txt(n.tema, 160);
  return tema.length < 3 ? [] : [{ url: '', clave: `nueva:${slugDe(tema)}`, etiqueta: `Página nueva: ${tema}`, datos: { tema, busqueda: txt(n.busqueda, 200) || null, busquedas: (Array.isArray(n.busquedas) ? n.busquedas : []).map((b) => txt(b, 200)).filter(Boolean).slice(0, 20), detalle: txt(n.encargo, 4000), zona: txt(n.zona, 120) || null, dato: txt(n.dato, 2000) || null } }];
});
export const encargoDe = (d: Record<string, unknown>): Encargo => ({ tema: txt(d.tema, 160), busqueda: txt(d.busqueda, 200) || null, busquedas: (d.busquedas as string[] | undefined) ?? [], detalle: txt(d.detalle, 4000), dato: txt(d.dato, 2000) || null });

// --- Antes de gastar ----------------------------------------------------------------------------------------------------

/** Las páginas que Brain ha preparado o creado este mes en esa web, con su texto. Las canceladas y deshechas no cuentan. */
export async function nuevasEsteMes(ctx: Ctx, ahora = new Date()): Promise<string[]> {
  const rows = await db
    .select({ vista: sql<{ despues?: string }[] | null>`${webRunItems.payload} -> 'vista'` })
    .from(webRunItems)
    .innerJoin(webRuns, eq(webRuns.id, webRunItems.runId))
    .innerJoin(webSites, eq(webSites.id, webRuns.siteId))
    .where(and(eq(webRunItems.tenantId, ctx.q.tenantId), eq(webSites.connectorKeyId, ctx.sitio.keyId), inArray(webRuns.recipe, CUENTAN), notInArray(webRuns.status, ['cancelada', 'deshecha']), inArray(webRunItems.status, ['preparado', 'aplicando', 'comprobado', 'aceptado', 'falta']), gte(webRunItems.updatedAt, new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1)))));
  return rows.map((r) => (Array.isArray(r.vista) ? r.vista.map((v) => v.despues ?? '').join('\n') : ''));
}
export const TOPE_MES: Plan = { tipo: 'manual', motivo: `Este mes ya van ${MAX_NUEVAS_MES} páginas nuevas en esta web. Más de golpe puede perjudicar en Google: pídela el mes que viene.` };

export const slugDe = (s: string) => plano(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
/** ¿Ya hay una página o un borrador sobre lo mismo? */
export function yaExiste(ctx: Ctx, tema: string, todas: Contenido[]): Plan | null {
  // «Baños en Reus | Reformas» también es la página de «baños en Reus»: la que lleva todas las palabras del tema.
  const suyas = [...new Set(palabrasClave(tema).map(raiz))];
  if (!suyas.length) return null;
  const todasLas = (c: { url: string; titulo: string }) => [c.titulo, ruta(c.url).split('/').filter(Boolean).at(-1) ?? ''].some((t) => { const w = new Set(palabrasClave(t).map(raiz)); return suyas.every((x) => w.has(x)); });
  const x = parecidas(`${new URL(ctx.origen).origin}/${slugDe(tema)}/`, tema, todas).find((c) => c.nota === 1 || todasLas(c));
  if (!x) return null;
  return todas.find((c) => c.url === x.url)?.estado === 'publish' ? { tipo: 'omitir', motivo: `Ya hay una página sobre esto: ${ruta(x.url)}. Mejor mejorar esa.` } : { tipo: 'omitir', motivo: `Ya hay un borrador sobre esto: «${x.titulo}». Publícalo o bórralo en WordPress.` };
}

const NO_MUESTRA = /\/(contact|contacte|aviso|legal|privac|politica|cookies|blog|noticias|carrito|cart|checkout|cuenta|gracias|quienes|sobre-|nosotros|equipo|tienda|shop)/i;
/** Dos o tres páginas de servicio de la misma web: de ellas salen el tono, la estructura y los datos que ya se cuentan. */
export async function muestrasDe(ctx: Ctx, tema: string, publicadas: Contenido[]): Promise<Muestra[]> {
  const suyas = new Set(palabrasClave(tema).map(raiz));
  const negocio = new Set(palabrasClave(ctx.conocido).map(raiz));
  const orden = publicadas
    .filter((c) => ruta(c.url) !== '/' && !NO_MUESTRA.test(ruta(c.url)) && (!c.objeto.subtipo || c.objeto.subtipo === 'page'))
    .map((c) => { const w = [...new Set(palabrasClave(c.titulo).map(raiz))]; return { c, n: w.filter((x) => suyas.has(x)).length * 2 + w.filter((x) => negocio.has(x)).length }; })
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 6);
  const out: Muestra[] = [];
  for (const { c } of orden) {
    if (out.length === 3) break;
    const p = await leer(ctx.http, ctx.sitio, c.objeto);
    const pagina = { ...p, segmentos: soloVisibles(p.segmentos, await ctx.publica(c.url)) };
    if (contarPalabras(textoDe(pagina)) >= 60) out.push({ url: c.url, pagina });
  }
  return out;
}

export type Destino = { url: string; texto: string };
const TELEFONO = /(?<!\d)(?:(?:\+|00)34[ .-]?)?[6789]\d{2}(?:[ .-]?\d){6}(?!\d)/;
/** A dónde va el botón: una página de contacto que ya existe o, si no hay, el teléfono de la ficha. Lo que diga quien revisa, primero. */
export function destinoDe(ctx: Ctx, publicadas: Contenido[]): Destino | null {
  const camino = (ctx.nota ?? '').match(/(https?:\/\/\S+|\/[\w-][\w/-]*)/)?.[1]?.replace(/[.,;)]+$/, '');
  const pedida = camino && publicadas.find((c) => ruta(c.url).replace(/\/+$/, '') === (/^http/.test(camino) ? ruta(camino) : camino).replace(/\/+$/, ''));
  const contacto = pedida || publicadas.find((c) => /\/(contact|presupuesto|pide-cita|pedir-cita|cita-previa|reserva)[^/]*\/?$/i.test(ruta(c.url)));
  if (contacto) return { url: comoEnlace(ctx, contacto.url), texto: ruta(contacto.url) };
  const tel = ((ctx.nota ?? '').match(TELEFONO) ?? ctx.conocido.match(TELEFONO))?.[0];
  if (!tel) return null;
  const n = tel.replace(/\D/g, '').slice(-9);
  return { url: `tel:+34${n}`, texto: `Teléfono ${tel.trim()}` };
}

// --- Lo que se le enseña a la IA -----------------------------------------------------------------------------------------

/** Las búsquedas son de Google y los títulos, de la web: van marcados como dato de fuera. Lo que pide una persona, no. */
export const datosPagina = (e: ParaEscribir) => [
  deLaWeb([
    `Página que hay que escribir: ${e.tema}`, e.busqueda && `Búsqueda principal: ${e.busqueda}`, e.busquedas.length && `Búsquedas reales de Google sobre esto:\n${e.busquedas.map((b) => `- ${b}`).join('\n')}`,
    e.dato && `Dato cierto que tiene que contar la página: ${e.dato.slice(0, 2000)}`, `El botón llevará a: ${e.destino.texto}`
  ].filter(Boolean).join('\n')),
  e.detalle && `Por qué hace falta, según el análisis:\n${deLaWeb(e.detalle.slice(0, 3000))}`, indicacion(e.nota).trim(),
  ...e.muestras.map((m, i) => `Página de muestra ${i + 1}:\n${deLaWeb(`${m.pagina.titulo} (${m.url})\n${m.pagina.segmentos.filter((s) => s.texto.trim()).map((s) => `(${s.tipo}) ${s.texto.replace(/\s+/g, ' ')}`).join('\n').slice(0, 12_000)}`)}`)
].filter(Boolean).join('\n\n');

// --- Lo que se comprueba con código ---------------------------------------------------------------------------------------

type Seccion = { titulo: string; parrafos: string[]; lista: string[] };
type Pregunta = { pregunta: string; respuesta: string };
export type Escrita = { titulo: string; slug: string; entradilla: string; secciones: Seccion[]; tituloPreguntas: string; preguntas: Pregunta[]; accion: { frase: string; boton: string }; google: { titulo: string | null; descripcion: string | null }; faltan: string[] };
const linea = (v: unknown, max: number) => txt(v, max + 1).replace(/\s+/g, ' ');
const lineas = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => linea(x, max)).filter(Boolean).slice(0, n) : []);
const cuerpo = (s: Seccion) => [...s.parrafos, ...s.lista.map((x) => `• ${x}`)].join('\n');
const deCuerpo = (titulo: string, t: string): Seccion => { const l = t.split('\n').map((x) => x.trim()).filter(Boolean); return { titulo, parrafos: l.filter((x) => !x.startsWith('•')), lista: l.filter((x) => x.startsWith('•')).map((x) => x.replace(/^•\s*/, '')) }; };
const PRECIO = /\d[\d.,]*\s*(?:€|euros?\b)/gi;
/**
 * Lo que no se puede publicar. Los precios de las páginas de muestra son de otro servicio: solo valen los de la ficha o los
 * que diga una persona.
 */
function malo(texto: string, conocido: string, propio: string): string | null {
  if (/[<>{}[\]]/.test(texto)) return 'lleva caracteres raros';
  const mal = [...datosInventados(texto, conocido), ...promesasNuevas(texto, conocido), ...(texto.match(PRECIO) ?? []).filter((x) => datosInventados(x, propio).length)];
  return mal.length ? `«${mal[0]}» no lo sabe nadie` : null;
}
/** Null si no queda una página que se sostenga; `pegas` dice por qué, para el segundo intento. */
export function validarPagina(crudo: unknown, e: Encargo, conocido: string, propio: string, muestras: Muestra[]): { pagina: Escrita | null; pegas: string[]; no: string | null } {
  const v = (crudo ?? {}) as Record<string, unknown>;
  const no = linea(v.no, 200);
  if (no) return { pagina: null, pegas: [], no };
  const pegas: string[] = [];
  const vale = (que: string, t: string) => { const m = malo(t, conocido, propio); if (m) pegas.push(`${que}: ${m}`); return !m; };
  const titulo = linea(v.titulo, 100);
  if (titulo.length < 8 || titulo.length > 100 || !vale('Título', titulo)) pegas.push('falta un título que valga');
  const entradilla = linea(v.entradilla, 900);
  if (contarPalabras(entradilla) < 15 || contarPalabras(entradilla) > 110 || !vale('Principio', entradilla)) pegas.push('falta un principio que valga');
  const secciones = (Array.isArray(v.secciones) ? (v.secciones as Record<string, unknown>[]) : []).slice(0, 8)
    .map((s) => ({ titulo: linea(s?.titulo, 120), parrafos: lineas(s?.parrafos, 5, 1500), lista: lineas(s?.lista, 12, 300) }))
    .filter((s) => s.titulo && (s.parrafos.length || s.lista.length) && vale(s.titulo, `${s.titulo} ${cuerpo(s)}`));
  // Una pregunta es real si sale de una búsqueda o de otra página de la web, no si lo parece.
  const fuentes = norm([e.busqueda, ...e.busquedas, ...muestras.map((m) => textoDe(m.pagina))].filter(Boolean).join(' · '));
  const preguntas = (Array.isArray(v.preguntas) ? (v.preguntas as Record<string, unknown>[]) : []).slice(0, 6)
    .map((p) => ({ pregunta: linea(p?.pregunta, 200), respuesta: linea(p?.respuesta, 900), de: norm(linea(p?.de, 300)) }))
    .filter((p) => p.pregunta && contarPalabras(p.respuesta) >= 5 && p.de.length >= 6 && fuentes.includes(p.de) && vale(p.pregunta, `${p.pregunta} ${p.respuesta}`))
    .map(({ pregunta, respuesta }) => ({ pregunta, respuesta }));
  const a = (v.accion ?? {}) as Record<string, unknown>;
  const accion = { frase: linea(a.frase, 220), boton: linea(a.boton, 60) };
  if (!accion.boton || contarPalabras(accion.boton) > 7 || !vale('Botón', `${accion.frase} ${accion.boton}`)) pegas.push('falta una llamada a la acción que valga');
  const g = (v.google ?? {}) as { titulo?: string; descripcion?: string };
  const google = validarMeta(g, conocido);
  pegas.push(...google.pegas);
  const palabras = contarPalabras([entradilla, ...secciones.map(cuerpo)].join(' '));
  if (secciones.length < 2 || palabras < 120) pegas.push('queda demasiado corta sin lo que no vale');
  const mal = pegas.some((p) => /^(falta un|queda demasiado)/.test(p));
  return { pegas, no: null, pagina: mal ? null : { titulo, slug: slugDe(linea(v.slug, 80) || titulo) || slugDe(titulo), entradilla, secciones, tituloPreguntas: linea(v.titulo_preguntas, 60) || 'Preguntas frecuentes', preguntas, accion, google: { titulo: google.titulo, descripcion: google.descripcion }, faltan: filasTexto(v.faltan) } };
}
export const textoPagina = (p: Escrita) => [p.entradilla, ...p.secciones.map(cuerpo), ...p.preguntas.map((x) => x.respuesta)].join('\n');

/** Cuánto del primer texto está ya en el segundo, de 0 a 1, sin contar las palabras de `tapar` (los nombres de las zonas). */
export function repetido(a: string, b: string, tapar: string[] = []): number {
  const fuera = new Set(tapar.flatMap((t) => plano(t).split(/[^\p{L}\p{N}]+/u)));
  const trozos = (s: string) => { const w = plano(s).split(/[^\p{L}\p{N}]+/u).filter((x) => x && !fuera.has(x)); return new Set(w.slice(0, -4).map((_, i) => w.slice(i, i + 5).join(' '))); };
  const [x, y] = [trozos(a), trozos(b)];
  return x.size ? [...x].filter((t) => y.has(t)).length / x.size : 0;
}

// --- Escribirla ----------------------------------------------------------------------------------------------------------

export type Opciones = {
  habilidad: string; encargo: Encargo; escribir: Escribir; repasar: Repasar;
  publicadas: Contenido[]; muestras: Muestra[];
  /** Con qué no puede coincidir y cuánto se admite. */
  comparar?: { textos: string[]; tapar: string[]; max: number };
  /** Null: vale. Texto: qué falla, para el segundo intento. */
  exige?: (p: Escrita) => string | null;
  noindex?: boolean; vistas?: Vista[];
  /** Lo que ha dicho una persona o la ficha, si en el dato hay además textos de la web. */
  propio?: string | null;
};
export async function escribirPagina(ctx: Ctx, o: Opciones): Promise<Plan> {
  const destino = destinoDe(ctx, o.publicadas);
  if (!destino) return { tipo: 'manual', elige: true, motivo: 'Falta a dónde llevar a quien se interese: di la página de contacto o el teléfono.' };
  if (!ctx.conocido && !o.muestras.length) return { tipo: 'manual', motivo: 'Brain sabe muy poco de este negocio: completa la ficha del cliente.' };
  // Lo leído en la web no es palabra del cliente: un precio de otra página no vale para esta.
  const propio = [ctx.conocido, o.propio === undefined ? o.encargo.dato : o.propio, ctx.nota].filter(Boolean).join(' ');
  const conocido = [propio, o.encargo.dato, o.encargo.tema, ...o.muestras.map((m) => textoDe(m.pagina))].join(' ');
  let pegas: string[] = [];
  for (let intento = 0; intento < 2; intento++) {
    const nota = [ctx.nota, pegas.length ? `La versión anterior no valía: ${pegas.slice(0, 4).join('; ')}` : ''].filter(Boolean).join('. ') || null;
    const ia = await o.escribir(ctx.q, { ...o.encargo, muestras: o.muestras, destino, nota });
    ctx.gasto(ia.usd);
    const v = validarPagina(ia.valor, o.encargo, conocido, propio, o.muestras);
    if (v.no) return { tipo: 'manual', elige: true, motivo: `Brain no la ha escrito: ${v.no.replace(/[.\s]+$/, '')}.` };
    pegas = v.pegas;
    if (!v.pagina) continue;
    let p = v.pagina;
    const pega = (x: Escrita) => (o.comparar?.textos.some((t) => repetido(textoPagina(x), t, o.comparar!.tapar) > o.comparar!.max) ? 'se parece demasiado a otra página de la web' : (o.exige?.(x) ?? null));
    const mal = pega(p);
    if (mal) { pegas = [mal]; continue; }
    // La segunda pasada ve lo mismo que sabía quien la escribió, y nada de cómo lo hizo.
    const muestra = o.muestras[0]?.pagina;
    const base = { ...(muestra ?? {}), titulo: p.titulo, url: 'página nueva', segmentos: o.muestras.flatMap((m, i) => m.pagina.segmentos.map((s) => ({ ...s, ref: `muestra${i + 1}:${s.ref}` }))) } as Leido;
    const piezas = [
      { id: 'principio', que: 'Primer párrafo de la página nueva', texto: p.entradilla },
      ...p.secciones.map((s, i) => ({ id: `s${i}`, que: `Sección «${s.titulo}» de la página nueva. Las líneas con • son una lista`, texto: cuerpo(s) })),
      ...p.preguntas.map((x, i) => ({ id: `p${i}`, que: `Respuesta a «${x.pregunta}»`, texto: x.respuesta })),
      ...(p.google.titulo ? [{ id: 'gt', que: 'Título para Google, de 35 a 58 caracteres', texto: p.google.titulo }] : []),
      ...(p.google.descripcion ? [{ id: 'gd', que: 'Descripción para Google, de 120 a 150 caracteres', texto: p.google.descripcion }] : [])
    ];
    const rep = await o.repasar(ctx.q, o.habilidad, `Escribir una página nueva. Las páginas de abajo son otras de la misma web: sirven para el tono y los datos.\n${deLaWeb(`Tema: ${o.encargo.tema}${o.encargo.dato ? `\nDato cierto: ${o.encargo.dato.slice(0, 1500)}` : ''}`)}\n${ctx.nota ?? ''}`.trim(), base, piezas);
    ctx.gasto(rep.usd);
    const t = trasRepaso(rep.valor, piezas, (x, texto) => (x.id === 'gt' ? Boolean(validarMeta({ titulo: texto }, conocido).titulo) : x.id === 'gd' ? Boolean(validarMeta({ descripcion: texto }, conocido).descripcion) : !malo(texto, conocido, propio)));
    const de = (id: string) => t.quedan.find((x) => x.id === id)?.texto ?? null;
    p = {
      ...p, entradilla: de('principio') ?? '', secciones: p.secciones.flatMap((s, i) => { const x = de(`s${i}`); return x ? [deCuerpo(s.titulo, x)] : []; }),
      preguntas: p.preguntas.flatMap((x, i) => { const r = de(`p${i}`); return r ? [{ ...x, respuesta: r }] : []; }), google: { titulo: de('gt'), descripcion: de('gd') }
    };
    const despues = !p.entradilla || p.secciones.length < 2 ? t.fuera[0] || 'al repasarla se quedaba en nada' : pega(p);
    if (despues) { pegas = [despues]; continue; }
    return plan(ctx, o, p, destino, t.sinRepasar);
  }
  return { tipo: 'manual', elige: true, motivo: `Brain no ha dado con una página que valga${pegas[0] ? ` (${pegas[0]})` : ''}. Escribe algo concreto que deba contar y lo intenta otra vez.` };
}

function plan(ctx: Ctx, o: Opciones, p: Escrita, destino: Destino, sinRepasar: boolean): Plan {
  const boton = { tipo: 'p', html: `${p.accion.frase ? `${esc(p.accion.frase)} ` : ''}<a href="${esc(destino.url)}">${esc(p.accion.boton)}</a>` };
  const bloques = [
    { tipo: 'p', html: esc(p.entradilla) }, boton,
    ...p.secciones.flatMap((s) => [{ tipo: 'h2', html: esc(s.titulo) }, ...s.parrafos.map((x) => ({ tipo: 'p', html: esc(x) })), ...(s.lista.length ? [{ tipo: 'ul', items: s.lista.map(esc) }] : [])]),
    ...(p.preguntas.length ? [{ tipo: 'h2', html: esc(p.tituloPreguntas) }, ...p.preguntas.flatMap((x) => [{ tipo: 'h3', html: esc(x.pregunta) }, { tipo: 'p', html: esc(x.respuesta) }])] : []),
    boton
  ];
  const google = { ...(p.google.titulo ? { titulo: p.google.titulo } : {}), ...(p.google.descripcion ? { descripcion: p.google.descripcion } : {}), ...(o.noindex ? { noindex: true } : {}) };
  // Si las demás cuelgan de una misma página, esta también.
  const carpetas = new Set(o.muestras.map((m) => ruta(m.url).replace(/[^/]+\/?$/, '')));
  const padre = !o.noindex && o.muestras.length > 1 && carpetas.size === 1 ? o.publicadas.find((c) => ruta(c.url) !== '/' && ruta(c.url).replace(/\/*$/, '/') === [...carpetas][0]) : undefined;
  const m = o.muestras.find((x) => x.pagina.editable !== false)?.pagina.editor;
  const editor = m && /^(gutenberg|clasico|divi4|elementor)$/.test(m) ? m : null;
  return {
    tipo: 'cambiar',
    peticiones: [
      { objeto: null, ops: [{ op: 'contenido.crear', subtipo: 'page', titulo: p.titulo, slug: p.slug, bloques, ...(padre ? { padre: padre.objeto.id } : {}), ...(editor ? { editor } : {}) }] },
      ...(Object.keys(google).length ? [{ objeto: null, nuevo: true as const, ops: [{ op: 'meta', ...google }] }] : [])
    ],
    vista: [
      { etiqueta: 'Se crea en borrador', antes: null, despues: `${p.titulo}\nNadie la ve hasta que la publiques en WordPress.` },
      { etiqueta: 'Dirección', antes: null, despues: `${padre ? ruta(padre.url).replace(/\/*$/, '/') : '/'}${p.slug}/` },
      { etiqueta: 'Principio', antes: null, despues: p.entradilla },
      ...p.secciones.map((s) => ({ etiqueta: s.titulo, antes: null, despues: cuerpo(s) })),
      ...(p.preguntas.length ? [{ etiqueta: p.tituloPreguntas, antes: null, despues: p.preguntas.map((x) => `${x.pregunta}\n${x.respuesta}`).join('\n\n') }] : []),
      { etiqueta: 'Botón, arriba y abajo', antes: null, despues: [p.accion.frase, `${p.accion.boton} → ${destino.texto}`].filter(Boolean).join('\n') },
      ...(p.google.titulo ? [{ etiqueta: 'Título en Google', antes: null, despues: p.google.titulo }] : []),
      ...(p.google.descripcion ? [{ etiqueta: 'Descripción en Google', antes: null, despues: p.google.descripcion }] : []),
      ...(o.vistas ?? [])
    ],
    dudoso: sinRepasar ? SIN_REPASAR : p.faltan.length ? `Faltan datos: ${p.faltan.join(', ')}.` : null,
    espera: { titulo: p.titulo, textos: [p.entradilla, ...p.secciones.map((s) => s.titulo), p.accion.boton].map((x) => x.slice(0, 80)), google }
  };
}

/** El borrador, leído en WordPress. */
export function borradorBien(p: Leido, espera: Record<string, unknown>): string | null {
  if (p.estado !== 'draft') return 'La página nueva no ha quedado en borrador: míralo ya en WordPress.';
  const todo = norm(p.segmentos.map((s) => s.texto).join(' '));
  if ((espera.textos as string[]).some((t) => !todo.includes(norm(t)))) return 'Al borrador le faltan textos.';
  const g = espera.google as { titulo?: string; descripcion?: string; noindex?: boolean };
  if (![espera.titulo, g.titulo].some((t) => norm(p.titulo) === norm(String(t ?? '')))) return 'El borrador no tiene el título que se pidió.';
  if (g.noindex && !p.meta.noindex) return 'El borrador saldría en Google al publicarlo, y no debe.';
  return (g.titulo && norm(p.meta.titulo) !== norm(g.titulo)) || (g.descripcion && norm(p.meta.descripcion) !== norm(g.descripcion)) ? 'El título o la descripción de Google no se han guardado en el borrador.' : null;
}
/** Sin página pública no hay nada que mirar desde fuera: lo comprueba `borrador`. */
export const SIN_PAGINA = () => 'Es un borrador: se comprueba en WordPress.';
export const todoLoQueHay = (ctx: Ctx) => contenidos(ctx.http, ctx.sitio);
