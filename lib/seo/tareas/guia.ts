// SEO · la explicación de una tarea para quien empieza (29 dic 2026; docs/tareas/ESPECIFICACION-TAREAS.md §3). PURO: sin base de datos
// ni IA, vale en cliente y servidor. Junta la ficha de su técnica (guia-fichas.ts) con los datos del caso. Nunca promete cifras.
// rules.ts importa este archivo: aquí no se importa rules.ts ni las recetas del plan.
import type { GuiaTarea, TipoTarea } from '@/components/tareas/tipos';
import { CASOS, CIMIENTOS, FICHAS, PASO_EN_PAGINA, TIPO_TECNICA, type Ficha } from '@/lib/seo/tareas/guia-fichas';

export type EntradaGuia = {
  origin: string;
  technique: string | null;
  dedupeKey: string;
  title: string;
  why: string;
  gain: string;
  steps: string[];
  doneWhen: string;
  evidence: { text: string; confirmed: boolean }[];
  confidence: string;
  puntos: { url: string | null }[];
  destino: { url: string; titulo: string | null } | null;
  purpose: { bet: string; goal: string } | null;
};

// --- Tipo --------------------------------------------------------------------------------------------------------------
const TIPO_ORIGEN: Record<string, TipoTarea> = { enlaces: 'enlaces', articulo: 'contenido', solape: 'contenido', hallazgo: 'error', novedad: 'otro', ensayo: 'otro' };
const tiene = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export function tipoDe(origin: string, technique?: string | null): TipoTarea {
  if (origin !== 'plan') return tiene(TIPO_ORIGEN, origin) ? TIPO_ORIGEN[origin] : 'otro';
  return technique && tiene(TIPO_TECNICA, technique) ? TIPO_TECNICA[technique] : 'otro';
}
/**
 * Técnicas del plan de ese tipo, para filtrar. Ojo con «otro»: aquí solo van las conocidas; una técnica nula o desconocida también
 * es «otro», así que en SQL se filtra como «ninguna de los demás tipos».
 */
export function tecnicasDe(tipo: TipoTarea): string[] {
  return Object.keys(TIPO_TECNICA).filter((t) => TIPO_TECNICA[t] === tipo);
}
/** Orígenes que no son del plan y son de ese tipo. */
export function origenesDe(tipo: TipoTarea): string[] {
  return Object.keys(TIPO_ORIGEN).filter((o) => TIPO_ORIGEN[o] === tipo);
}

// --- Títulos -----------------------------------------------------------------------------------------------------------
const MAX_TITULO = 300;
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const decodifica = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** «Cómo elegir una escalera | Marca» → «Cómo elegir una escalera». Solo quita el último trozo. Nulo si no queda nada. */
export function tituloLimpio(titulo: string | null): string | null {
  const t = (titulo ?? '').replace(/\s+/g, ' ').trim();
  return t.replace(/^(.*\S)\s[|\-\u2013\u2014·]\s[^|]+$/u, '$1').trim() || null;
}

function ruta(url: string): string | null {
  try {
    return new URL(url).pathname;
  } catch {
    return url.startsWith('/') ? url.split(/[?#]/)[0] : null;
  }
}
/** El nombre de una página entre comillas, o «la portada». */
function nombrePagina(url: string, titulo: string | null, max = 200): string {
  const p = ruta(url);
  if (p !== null && p.replace(/\/+$/, '') === '') return 'la portada';
  const ultima = decodifica((p ?? url).split('/').filter(Boolean).at(-1) ?? url).replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').trim();
  // Unas comillas dentro de otras se cambian para que no se crucen.
  const nombre = (tituloLimpio(titulo) ?? mayuscula(ultima || url)).replace(/[«»]/g, '"');
  return `«${nombre.length > max ? `${nombre.slice(0, max - 1).trimEnd()}…` : nombre}»`;
}

export function tituloEnlaces(n: number, destino: { url: string; titulo: string | null }): string {
  return `Añadir ${n === 1 ? 'un enlace interno' : `${n} enlaces internos`} hacia ${nombrePagina(destino.url, destino.titulo)}`.slice(0, MAX_TITULO);
}

/** Título cuando la propuesta es de una sola página. */
const TITULO_UNA: Record<string, (p: string) => string> = {
  error_servidor_corregido: (p) => `Arreglar ${p}, que da error`,
  redireccion_corregida: (p) => `Corregir las redirecciones de ${p}`,
  sitemap_corregido: (p) => `Corregir ${p} en el sitemap`,
  canonical_corregido: (p) => `Corregir el canonical de ${p}`,
  titulo_reescrito: (p) => `Reescribir el título de ${p}`,
  meta_descripcion: (p) => `Escribir la meta descripción de ${p}`,
  encabezados: (p) => `Ordenar el título principal (H1) de ${p}`,
  idiomas_corregidos: (p) => `Corregir idiomas mal unidos en ${p}`,
  adaptar_movil: (p) => `Adaptar ${p} al móvil`,
  imagenes_optimizadas: (p) => `Optimizar las imágenes de ${p}`,
  enlaces_externos_corregidos: (p) => `Arreglar los enlaces rotos hacia otras webs de ${p}`,
  contenido_actualizado: (p) => `Actualizar ${p}, que pierde visitas`,
  unificar_o_diferenciar: (p) => `Unir o diferenciar ${p} y otra página parecida`,
  corregir_soft_404: (p) => `Corregir ${p}, que está vacía y parece buena`,
  recuperar_pagina: (p) => `Recuperar ${p}, que pierde clics`,
  contenido_ampliado: (p) => `Ampliar el contenido de ${p}`,
  restos_ia: (p) => `Quitar los restos de la IA de ${p}`,
  contenido_duplicado: (p) => `Quitar el contenido duplicado de ${p}`,
  imagenes_alt: (p) => `Poner el texto alternativo a las imágenes de ${p}`,
  enlazado_interno: (p) => `Enlazar ${p} desde otras páginas`,
  schema_servicio: (p) => `Poner los datos del servicio en ${p}`,
  schema_producto: (p) => `Poner los datos del producto en ${p}`,
  respuesta_directa: (p) => `Poner la respuesta al principio de ${p}`,
  schema_limpieza: (p) => `Quitar datos estructurados que no aportan en ${p}`,
  canibalizacion_resuelta: (p) => `Evitar que otras páginas compitan con ${p}`,
  reforzar_pagina_tema: (p) => `Reforzar ${p} como página principal de su tema`,
  optimizar_al_alcance: (p) => `Mejorar ${p}, que ya está cerca del top 3`,
  indexacion_corregida: (p) => `Revisar si ${p} puede y debe salir en Google`,
  retirar_pagina: (p) => `Retirar ${p}, que no aporta`,
  redirigir_pagina: (p) => `Redirigir ${p} a su equivalente`,
  telefono_pulsable: (p) => `Poner el teléfono pulsable en ${p}`,
  anio_quitado: (p) => `Quitar un año ya pasado de ${p}`,
  botones_arreglados: (p) => `Arreglar los botones que no llevan a nada en ${p}`,
  paginas_ocultas: (p) => `Ocultar a Google ${p}`,
  llamada_accion: (p) => `Añadir una llamada a la acción en ${p}`,
  accesibilidad_web: (p) => `Quitar barreras de accesibilidad en ${p}`,
  categoria_presentada: (p) => `Presentar la categoría ${p}`,
  producto_agotado: (p) => `Poner al día el producto agotado ${p}`,
  producto_descrito: (p) => `Describir el producto ${p}`,
  datos_tienda: (p) => `Revisar los datos del producto ${p}`,
  formulario_arreglado: (p) => `Arreglar el formulario o el contacto de ${p}`,
  paginas_traducidas: (p) => `Traducir ${p} al idioma que le falta`,
  imagen_principal: (p) => `Cargar antes la imagen principal de ${p}`
};
/** El título general de una receta cuando es de una sola página (o no dice cuántas). */
const GENERICO = /(^|\s)1 (página|redirección)(\s|$)|(^|\s)una página(\s|$)|(^|\s)dos páginas(\s|$)|la página de un tema|\(1 URL\)|^Corregir las páginas vacías que parecen buenas$/i;

export function tituloPlan(technique: string, title: string, urls: string[], tituloDe: (url: string) => string | null): string {
  if (urls.length !== 1) return title;
  const nombre = nombrePagina(urls[0], tituloDe(urls[0]));
  // Los de la estrategia llevan la ruta escrita: «Reforzar /escaleras/ para «escaleras»».
  const cruda = urls[0].replace(/^https?:\/\/[^/]+/i, '') || '/';
  for (const r of new Set([cruda, decodifica(cruda)])) {
    const palabras = title.split(' ');
    const n = r.split(' ').length;
    const i = palabras.findIndex((_, k) => palabras.slice(k, k + n).join(' ') === r);
    if (i >= 0) return [...palabras.slice(0, i), nombre, ...palabras.slice(i + n)].join(' ').slice(0, MAX_TITULO);
  }
  if (tiene(TITULO_UNA, technique) && GENERICO.test(title)) return TITULO_UNA[technique](nombre).slice(0, MAX_TITULO);
  return title;
}

// --- Explicación ---------------------------------------------------------------------------------------------------------
export const cuentaPalabras = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const MAX_QUE = 45;
const MAX_GANA = 28;
const POR_DEFECTO = /^Al marcarla hecha, Brain lo mira/;

/** Frases que cabe añadir sin pasarse; la primera va siempre. */
const juntar = (partes: (string | null | undefined)[], max: number): string => {
  let out = '';
  for (const p of partes) {
    const s = p?.trim();
    if (!s) continue;
    const next = out ? `${out} ${s}` : s;
    if (!out || cuentaPalabras(next) <= max) out = next;
  }
  return out;
};
const punto = (s: string) => {
  const t = s.trim();
  return !t || /[.!?…:]$/.test(t) ? t : `${t}.`;
};

/** Lo concreto que planTask (rules.ts) deja escrito en el porqué. `resto`: lo que no es una frase hecha. */
function datosDe(t: EntradaGuia) {
  const textos = [t.why, ...t.evidence.map((e) => e.text)].join(' ');
  const impresiones = textos.match(/(\d[\d.,]*) impresiones/)?.[1] ?? null;
  const escritas = t.why.match(/Afecta a (?:(una) página|(\d[\d.,]*) páginas)/);
  const paginas = escritas ? (escritas[1] ? '1' : escritas[2]) : t.puntos.length ? String(t.puntos.length) : null;
  const gravedad = /^Es grave/.test(t.why) ? 'grave' : /^Es importante/.test(t.why) ? 'importante' : null;
  const resto = t.why
    .replace(/Es grave: afecta a que Google vea o use la web\.|Es importante para que Google entienda la web\.|Sale de la revisión de la web\.|Toca un servicio que el cliente quiere vender\./g, '')
    .replace(/(?:Afecta a (?:una página|\d[\d.,]* páginas)|Son páginas)(?:,? con \d[\d.,]* impresiones en 90 días)?\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { impresiones, paginas, gravedad, resto, servicio: t.why.includes('Toca un servicio que el cliente quiere vender'), clics: t.gain.match(/^Unos (\d[\d.,]*) clics más/)?.[1] ?? null };
}
type Datos = ReturnType<typeof datosDe>;

/** «Es grave y afecta a 12 páginas, con 3.400 apariciones en Google en 90 días.» */
function fraseCaso(d: Datos, sinPaginas = false): string {
  const partes = [d.gravedad ? `es ${d.gravedad}` : '', d.paginas && !sinPaginas ? `afecta a ${d.paginas === '1' ? 'una página' : `${d.paginas} páginas`}` : ''].filter(Boolean).join(' y ');
  const veces = d.impresiones ? `${d.impresiones} apariciones en Google en 90 días` : '';
  if (!partes) return veces ? `Suma ${veces}.` : '';
  return mayuscula(`${partes}${!veces ? '' : d.paginas && !sinPaginas ? `, con ${veces}` : `: suma ${veces}`}.`);
}

const esEnlaces = (t: EntradaGuia) => t.origin === 'enlaces' || (t.origin === 'plan' && t.technique === 'enlazado_interno' && (Boolean(t.destino) || t.steps.some((s) => /^En \S+, enlaza hacia /.test(s))));

/** La ficha que le toca. Nulo: no hay una propia y la explicación sale de los datos de la tarea. */
function fichaDe(t: EntradaGuia): Ficha | null {
  if (esEnlaces(t)) return CASOS.enlaces;
  if (t.origin === 'articulo') return t.dedupeKey.endsWith(':borrador') ? (t.steps[0] === PASO_EN_PAGINA ? CASOS.articuloEnPagina : CASOS.articuloBorrador) : CASOS.articuloControl;
  if (t.origin === 'solape') return t.dedupeKey.endsWith(':unir') ? CASOS.solapeUnir : CASOS.solapeDiferenciar;
  if (t.origin === 'novedad') return CASOS.novedad;
  if (t.origin === 'ensayo') return CASOS.ensayo;
  if (t.origin !== 'plan' || !t.technique) return null;
  // Los cimientos comparten técnica con otros trabajos: se reconocen por su título.
  if (tiene(CIMIENTOS, t.title) && (t.technique === 'otra' || t.technique === 'web_cambio')) return CIMIENTOS[t.title];
  if (t.technique === 'campana_resenas' && t.title.startsWith('Reseñas de Google:')) return /entregar/i.test(t.title) ? CASOS.resenasEntrega : CASOS.resenasRecordatorio;
  // Un cambio en la web que no va de contactar trae sus propios pasos.
  if (t.technique === 'web_cambio' && t.steps.length && !/contact|teléfono|formulario|llamada a la acción/i.test([t.title, ...t.steps].join(' '))) return null;
  return tiene(FICHAS, t.technique) ? FICHAS[t.technique] : null;
}

function certezaDe(t: EntradaGuia, d: Datos): GuiaTarea['certeza'] {
  const nivel = t.confidence === 'confirmado' ? 'Alta' : t.confidence === 'probable' ? 'Media' : 'Baja';
  const di = (texto: string): GuiaTarea['certeza'] => ({ nivel, texto });
  if (t.origin === 'novedad') return di('Es una noticia. Todavía no sabemos si afecta a esta web: es lo que vas a mirar.');
  if (t.origin === 'ensayo') return di('Es una prueba. No sabemos si funcionará hasta comparar las páginas de prueba con las de control.');
  if (t.origin === 'articulo') return di('El artículo está listo para este paso. Cuántas visitas traerá no se puede saber todavía.');
  if (t.origin === 'solape') return di(nivel === 'Alta' ? 'Search Console enseña que las dos salen en las mismas búsquedas. Cuánto mejorará no se sabe.' : 'Las dos páginas se parecen mucho, pero no hay datos de Search Console que confirmen que compiten.');
  if (esEnlaces(t)) {
    if (d.impresiones) return di('Brain ha visto que faltan los enlaces y hay datos de Search Console. Cuánto ayudarán no se sabe.');
    return di('Brain ha visto que faltan los enlaces. Esta tarea no trae datos de Google, así que no se sabe cuánto ayudarán.');
  }
  if (t.origin === 'plan' && t.technique === 'campana_resenas') return di('Las reseñas ayudan a elegir y cuentan en el mapa. Cuántas llegarán no se sabe: depende del cliente.');
  if (d.clics) return di(`${d.impresiones ? 'Hay datos de Search Console. ' : ''}Brain calcula unos ${d.clics} clics más al mes si sale bien. Es una estimación, no una promesa.`);
  if (d.impresiones) return di('Hay datos de Search Console sobre cuánto se ve en Google. El efecto del cambio no se sabe hasta medirlo.');
  if (nivel === 'Alta') return di('El problema se ha visto al revisar la web. No hay datos de Search Console, así que no sabemos a cuánta gente afecta.');
  if (nivel === 'Media') return di('Sabemos qué hay que hacer. Esta tarea no trae datos de Search Console, así que no sabemos a cuánta gente afecta.');
  return di('Todavía no está confirmado. Compruébalo antes de cambiar nada.');
}

function queDe(t: EntradaGuia, f: Ficha | null, d: Datos): string {
  const apuesta = t.purpose?.bet ? `Forma parte de «${t.purpose.bet}».` : null;
  if (f === CASOS.enlaces) {
    const n = t.puntos.length || t.steps.length;
    const base = n === 1
      ? 'Hay una página de la web que podría enlazar a esta y no lo hace. Sin ese enlace, a Google y a los lectores les cuesta encontrarla y ver que es importante.'
      : `Hay ${n ? `${n} ` : ''}páginas de la web que podrían enlazar a esta y no lo hacen. Sin esos enlaces, a Google y a los lectores les cuesta encontrarla y ver que es importante.`;
    return juntar([base, d.impresiones ? `Suma ${d.impresiones} apariciones en Google en 90 días.` : null, apuesta], MAX_QUE);
  }
  // En estos, el porqué es del caso y va siempre entero.
  if (f && (t.origin === 'novedad' || t.origin === 'ensayo' || t.origin === 'solape')) return `${f.que} ${punto(t.why)}`.trim();
  if (f && t.origin === 'articulo') return cuentaPalabras(`${f.que} ${t.why}`) <= MAX_QUE ? `${f.que} ${punto(t.why)}`.trim() : punto(t.why);
  if (f === CASOS.resenasEntrega || f === CASOS.resenasRecordatorio) return f.que;
  // Con una sola página, el texto ya habla de ella.
  const una = d.paginas === '1' ? f?.queUna : undefined;
  const que = una ?? f?.que;
  const caso = fraseCaso(d, Boolean(una) && !d.resto);
  const servicio = d.servicio ? 'Toca un servicio prioritario del cliente.' : null;
  // Un porqué escrito para este caso manda sobre la plantilla. Si ya lo explica, las dos juntas dirían lo mismo dos veces.
  if (d.resto) return juntar([punto(d.resto), caso, servicio, cuentaPalabras(d.resto) < 10 ? que : null, apuesta], MAX_QUE);
  if (f) return juntar([que, caso, servicio, apuesta], MAX_QUE);
  return juntar([apuesta ?? 'Es un trabajo del plan de mejora de la web.', caso, servicio], MAX_QUE);
}

function ganaDe(t: EntradaGuia, f: Ficha | null): string {
  if (t.origin === 'articulo' && f) {
    // La búsqueda del artículo viene en lo que se gana: «Salir en Google cuando buscan «…».»
    const kw = t.gain.match(/«(.+)»/)?.[1];
    const propio = kw ? (/^Recuperar/.test(t.gain) ? `Opciones de recuperar visitas de «${kw}». Suele tardar semanas y no es seguro.` : `Opciones de salir en Google cuando busquen «${kw}». Un artículo nuevo suele tardar meses.`) : null;
    return propio && cuentaPalabras(propio) <= MAX_GANA ? propio : f.gana;
  }
  if (f) return f.gana;
  // Las frases hechas del plan prometen una mejora: aquí no se promete.
  return !t.gain.trim() || /^(Unos|Deberían|Quita un freno)/.test(t.gain) ? 'Un freno menos para la web. El resultado se mira después y no se puede prometer.' : punto(t.gain);
}

function destinoDe(t: EntradaGuia): string | null {
  if (t.destino) return t.destino.url;
  if (esEnlaces(t)) return null;
  if (t.origin === 'novedad') return t.evidence.find((e) => /^https?:\/\/\S+$/.test(e.text))?.text ?? null;
  return t.puntos.length === 1 ? t.puntos[0].url : null;
}

export function guiaDe(t: EntradaGuia): GuiaTarea {
  const f = fichaDe(t);
  const d = datosDe(t);
  return {
    para: f?.para ?? 'Para avanzar en el trabajo acordado con este cliente.',
    que: queDe(t, f, d),
    gana: ganaDe(t, f),
    certeza: certezaDe(t, d),
    concepto: f ? { pregunta: f.concepto[0], respuesta: f.concepto[1] } : null,
    pasos: f?.pasos.length ? f.pasos : t.steps.map(punto).filter(Boolean),
    destino: destinoDe(t),
    // En el plan, «doneWhen» habla de cómo se medirá, no de cómo saber que está bien.
    bien: f?.bien ?? (t.origin === 'plan' || !t.doneWhen.trim() || POR_DEFECTO.test(t.doneWhen) ? 'Todos los pasos están hechos y el resultado, apuntado en la tarea.' : punto(t.doneWhen)),
    error: f?.error ?? null
  };
}
