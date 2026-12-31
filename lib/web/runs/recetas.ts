import 'server-only';

// Módulo Web · recetas: qué sabe hacer Brain en una web (30 dic 2026; docs/web/DISENO-EJECUCIONES.md §5). Cada receta solo
// decide QUÉ cambiar en una página y CÓMO se ve que está bien. Aplicar, parar, repetir y deshacer es del motor, igual para
// todas. Para enseñarle un trabajo nuevo se añade aquí una entrada.
import { extractPage } from '@/lib/core/crawl-extract';
import type { HttpFn } from '@/lib/web/http';
import type { ConnectorSite } from '@/lib/web/connector';
import { leer, resolver, type Contenido, type Leido, type Objeto, type Op } from '@/lib/web/runs/protocolo';
import { soloVisibles, buscarAncla, datosInventados, decodificar, elegirDestino, mismaUrl, parecidas, montarFrase, palabrasClave, plano, promesasNuevas, validarEdiciones, validarMeta } from '@/lib/web/runs/rules';
import { describirImagenes, elegirSitio, escribirMeta, proponerMejoras, type QuienPide } from '@/lib/web/runs/ia';

export type Peticion = { objeto: Objeto | null; ops: Op[] };
/** Lo que ve la persona que revisa: qué había y qué hay. */
export type Vista = { etiqueta: string; antes: string | null; despues: string; /** Texto en el que resaltar `despues`. */ contexto?: string };
export type Plan =
  | { tipo: 'cambiar'; peticiones: Peticion[]; vista: Vista[]; dudoso?: string | null; espera: Record<string, unknown> }
  | { tipo: 'ya'; motivo: string }
  | { tipo: 'omitir' | 'manual'; motivo: string; /** Solo falta que una persona diga a qué página lleva. */ elige?: boolean };
export type Entrada = { url: string; clave: string; etiqueta: string; datos: Record<string, unknown> };
export type Ctx = { /** La página como la ve cualquiera, sin caché. Null: no se ha podido abrir. */ publica: (url: string) => Promise<string | null>; /** Cómo contesta una dirección, siguiendo redirecciones. 0: no se ha podido abrir. */ estado: (url: string) => Promise<{ status: number; finalUrl: string }>; /** Lo publicado en la web. Se pide una vez por tramo. */ publicadas: () => Promise<Contenido[]>; http: HttpFn; sitio: ConnectorSite; origen: string; q: QuienPide; gasto: (usd: number) => void; nota: string | null; conocido: string };
/** La página como la ve cualquiera, ya leída por el motor. */
export type Publica = { status: number; html: string | null; finalUrl: string };

export type Receta = {
  key: string;
  version: number;
  /** «Poner los enlaces»: el botón y los títulos. */
  accion: string;
  necesita: string[];
  /** Una persona lo aprueba viéndolo antes. Si no, lo revisa después. */
  antes: boolean;
  /** Se comprueba que la página sigue abriéndose (retirar y redirigir la quitan a propósito). */
  sigueViva: boolean;
  entradas: (input: Record<string, unknown>) => Entrada[];
  planificar: (ctx: Ctx, e: Entrada) => Promise<Plan>;
  /** Justo antes de publicar: entre que se enseña y se aprueba pueden pasar días. Null: sigue tocando. */
  sigueTocando?: (ctx: Ctx, url: string) => Promise<{ hecho: boolean; motivo: string } | null>;
  /** Null: se ve. Texto: qué falta. */
  comprobar: (p: Publica, espera: Record<string, unknown>, url: string) => string | null;
};

const txt = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const filas = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object') : []);
const web = (u: string) => /^https?:\/\//i.test(u);
const ruta = (u: string) => {
  try {
    return decodeURI(new URL(u).pathname) || '/';
  } catch {
    return u;
  }
};
const norm = (s: string | null | undefined) => plano(decodificar(s ?? '')).replace(/\s+/g, ' ').trim();

/** Encuentra la página en WordPress. */
async function abrir(ctx: Ctx, url: string): Promise<{ pagina: Leido } | { plan: Plan }> {
  const [r] = await resolver(ctx.http, ctx.sitio, [url]);
  if (!r?.objeto) return { plan: { tipo: 'manual', motivo: r?.motivo ? `WordPress no la reconoce como página editable (${r.motivo}).` : 'No la encuentro en WordPress: puede ser un listado o una página del tema.' } };
  if (r.estado && r.estado !== 'publish') return { plan: { tipo: 'omitir', motivo: 'La página ya no está publicada.' } };
  return { pagina: await leer(ctx.http, ctx.sitio, r.objeto) };
}
const NO_SE_TOCA: Record<string, string> = {
  editor_sin_soporte: 'Brain todavía no sabe cambiar los textos de esta página: está hecha con otro editor.',
  elementor_inactivo: 'La página es de Elementor y Elementor está desactivado en la web.',
  pagina_de_entradas: 'Es la página del blog: su contenido son los artículos.',
  termino_solo_meta: 'Es una categoría o una etiqueta: Brain solo cambia su título y su descripción.'
};
/** La página, si además se pueden tocar sus textos. Si no, se dice por qué sin gastar IA. */
async function abrirTextos(ctx: Ctx, url: string, yaEsta?: (p: Leido) => Plan | null): Promise<{ pagina: Leido; html: string | null } | { plan: Plan }> {
  const a = await abrir(ctx, url);
  if ('plan' in a) return a;
  const ya = yaEsta?.(a.pagina);
  if (ya) return { plan: ya };
  if (a.pagina.editable === false) return { plan: { tipo: 'manual', motivo: NO_SE_TOCA[a.pagina.motivo ?? ''] ?? 'Brain no puede cambiar los textos de esta página: hazlo en WordPress.' } };
  // Lo que está oculto en el maquetador no lo ve nadie: ni se mejora ni se le ponen enlaces.
  const html = await ctx.publica(url);
  return { pagina: { ...a.pagina, segmentos: soloVisibles(a.pagina.segmentos, html) }, html };
}
const textoDe = (p: Leido) => [p.titulo, p.h1, p.meta.titulo, p.meta.descripcion, ...p.segmentos.map((s) => s.texto)].filter(Boolean).join(' ');
/** Mismo dominio y https: el plugin no admite otra cosa. */
const comoEnlace = (ctx: Ctx, url: string) => {
  const u = new URL(url);
  return `${new URL(ctx.origen).origin}${u.pathname}${u.search}`;
};

const enlaces: Receta = {
  key: 'enlaces',
  version: 1,
  accion: 'Poner los enlaces',
  necesita: ['texto.enlace', 'texto.sustituir'],
  antes: false,
  sigueViva: true,
  entradas: (i) => {
    const to = txt(i.to);
    const vistas = new Map<string, number>();
    return filas(i.links).filter((l) => web(txt(l.url)) && txt(l.anchor)).map((l) => {
      const url = txt(l.url);
      const n = (vistas.get(url) ?? 0) + 1;
      vistas.set(url, n);
      return { url, clave: `${url}${n > 1 ? `#${n}` : ''}`, etiqueta: `Enlace hacia ${ruta(to)}`, datos: { to, anchor: txt(l.anchor, 200) } };
    });
  },
  planificar: async (ctx, e) => {
    const to = txt(e.datos.to);
    const anchor = txt(e.datos.anchor);
    if (mismaUrl(e.url, to)) return { tipo: 'omitir', motivo: 'La página se enlazaría a sí misma.' };
    const a = await abrirTextos(ctx, e.url, (x) => (x.enlaces.some((l) => mismaUrl(l.url, to, x.url) && !/\bnofollow\b/i.test(l.rel ?? '')) ? { tipo: 'ya', motivo: 'El enlace ya estaba puesto.' } : null));
    if ('plan' in a) return a.plan;
    const p = a.pagina;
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
    const ia = await elegirSitio(ctx.q, p, destino, anchor, ctx.nota);
    ctx.gasto(ia.usd);
    const seg = ia.valor && p.segmentos.find((s) => s.ref === ia.valor!.ref);
    if (!ia.valor || !seg || !seg.editable) return { tipo: 'manual', motivo: 'Ese texto no está en la página y no hay ningún párrafo donde el enlace encaje.' };
    if (!ia.valor.frase) {
      const l = buscarAncla([seg], ia.valor.ancla);
      const afin = new Set([...palabrasClave(anchor), ...palabrasClave(destino.titulo)].map((w) => w.slice(0, 5)));
      if (l && palabrasClave(l.ancla).some((w) => afin.has(w.slice(0, 5))) && l.ancla.split(/\s+/).length <= 9) return poner(l, 'El texto propuesto no estaba: se han usado otras palabras de la página.');
      return { tipo: 'manual', motivo: 'Ese texto no está en la página y no hay unas palabras parecidas.' };
    }
    const f = montarFrase(seg, { ref: seg.ref, frase: ia.valor.frase, ancla: ia.valor.ancla }, url, `${textoDe(p)} ${destino.titulo}`);
    if (!f || !seg.enlazable) return { tipo: 'manual', motivo: 'Brain no ha encontrado una frase que encaje bien.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'texto.sustituir', ref: seg.ref, hash: seg.hash, html: f.html }] }],
      vista: [{ etiqueta: 'Frase nueva', antes: null, despues: f.frase, contexto: `${seg.texto.replace(/\s+/g, ' ').slice(-160)} ${f.frase}` }],
      dudoso: 'Brain ha escrito una frase nueva para el enlace.',
      espera: { to, ancla: ia.valor.ancla }
    };
  },
  comprobar: (p, espera, url) => {
    const page = extractPage(p.html ?? '', p.finalUrl);
    const suyos = page.links.filter((l) => mismaUrl(l.url, String(espera.to), url));
    if (!suyos.length) return 'El enlace no se ve en la página.';
    return suyos.some((l) => !l.nofollow) ? null : 'El enlace lleva «nofollow».';
  }
};

const meta: Receta = {
  key: 'meta',
  version: 1,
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
    const conocido = `${textoDe(p)} ${ctx.conocido} ${pide.busqueda ?? ''}`;
    let pegas: string[] = [];
    for (let intento = 0; intento < 2; intento++) {
      const ia = await escribirMeta(ctx.q, p, { ...pide, nota: [pide.nota, pegas.length ? `La versión anterior no valía: ${pegas.join('; ')}` : ''].filter(Boolean).join('. ') || null });
      ctx.gasto(ia.usd);
      const v = validarMeta(ia.valor ?? {}, conocido);
      pegas = v.pegas;
      if ((pide.titulo && !v.titulo) || (pide.descripcion && !v.descripcion)) continue;
      const op: Op = { op: 'meta', hash: p.meta.hash, ...(v.titulo ? { titulo: v.titulo } : {}), ...(v.descripcion ? { descripcion: v.descripcion } : {}) };
      return {
        tipo: 'cambiar',
        peticiones: [{ objeto: p.objeto, ops: [op] }],
        vista: [
          ...(v.titulo ? [{ etiqueta: 'Título', antes: p.meta.titulo ?? p.titulo, despues: v.titulo }] : []),
          ...(v.descripcion ? [{ etiqueta: 'Descripción', antes: p.meta.descripcion, despues: v.descripcion }] : [])
        ],
        dudoso: ruta(e.url) === '/' ? 'Es la portada: míralo con calma.' : null,
        espera: { titulo: v.titulo, descripcion: v.descripcion }
      };
    }
    return { tipo: 'manual', motivo: `Brain no ha dado con un texto que valga${pegas[0] ? ` (${pegas[0]})` : ''}.` };
  },
  comprobar: (p, espera) => {
    const page = extractPage(p.html ?? '', p.finalUrl);
    if (espera.titulo && !norm(page.title).includes(norm(String(espera.titulo)))) return 'El título nuevo no se ve en la página.';
    if (espera.descripcion && norm(page.metaDescription) !== norm(String(espera.descripcion))) return 'La descripción nueva no se ve en la página.';
    return null;
  }
};

const encabezados: Receta = {
  key: 'encabezados',
  version: 1,
  accion: 'Ordenar los encabezados',
  necesita: ['texto.nivel'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Un solo H1', datos: {} })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const h1 = p.segmentos.filter((s) => s.tipo === 'h1');
    // Lo que manda es la página pública: el tema puede pintar el título como H1 y WordPress no lo dice.
    const html = a.html;
    const vistos = html === null ? null : extractPage(html, e.url).h1.map((x) => x.trim()).filter(Boolean);
    const quedan = h1.map((s) => norm(s.texto));
    const ajenos = (vistos ?? (p.h1 ? [p.h1] : [])).filter((x) => {
      const i = quedan.indexOf(norm(x));
      if (i >= 0) quedan.splice(i, 1);
      return i < 0;
    });
    if (vistos?.length === 1) return { tipo: 'ya', motivo: 'La página ya tiene un solo H1.' };
    if (!h1.length && !ajenos.length) return { tipo: 'manual', motivo: 'La página no tiene H1 y Brain no puede decidir dónde va.' };
    // Solo se bajan todos los del contenido si el de fuera es de verdad el título de la página, no un «0 comentarios».
    const titulo = ajenos.find((x) => [p.titulo, p.h1].some((t) => t && norm(t) === norm(x)));
    const extra = ajenos.find((x) => x !== titulo);
    if (extra) return { tipo: 'manual', motivo: `El H1 «${extra.length > 60 ? `${extra.slice(0, 60)}…` : extra}» no está en el contenido: suele ponerlo la plantilla del tema.` };
    const sobran = (titulo ? h1 : h1.slice(1)).filter((s) => s.editable);
    if (!sobran.length) return { tipo: 'manual', motivo: 'Brain no puede cambiar el H1 que sobra: cámbialo en WordPress.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: sobran.map((s) => ({ op: 'texto.nivel', ref: s.ref, hash: s.hash, nivel: 2 })) }],
      vista: sobran.map((s) => ({ etiqueta: 'De H1 a H2', antes: null, despues: s.texto.slice(0, 200) })),
      espera: {}
    };
  },
  comprobar: (p) => {
    const n = extractPage(p.html ?? '', p.finalUrl).h1.filter((h) => h.trim()).length;
    return n === 1 ? null : `La página tiene ${n} H1.`;
  }
};

const alt: Receta = {
  key: 'alt',
  version: 1,
  accion: 'Describir las imágenes',
  necesita: ['imagen.alt'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Texto de las imágenes', datos: {} })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const sin = p.imagenes.filter((x) => !x.alt.trim());
    // La IA solo mira imágenes públicas de la propia web, en un formato que entiende.
    const ver = sin.flatMap((x) => {
      try {
        const u = new URL(x.src, p.url);
        return u.protocol === 'https:' && u.hostname.replace(/^www\./, '') === new URL(ctx.origen).hostname.replace(/^www\./, '') && /\.(jpe?g|png|webp|gif)$/i.test(u.pathname) ? [{ x, u: u.toString() }] : [];
      } catch {
        return [];
      }
    }).slice(0, 12);
    if (!sin.length) return { tipo: 'manual', motivo: 'Las imágenes sin texto no están en el contenido: las pone el tema.' };
    if (!ver.length) return { tipo: 'manual', motivo: 'Brain no puede abrir esas imágenes para describirlas.' };
    const ia = await describirImagenes(ctx.q, p, ver.map((v) => v.u));
    ctx.gasto(ia.usd);
    if (!ia.valor) return { tipo: 'manual', motivo: 'Brain no ha podido describir las imágenes.' };
    // Una imagen puede llevar escrito un teléfono o una promesa: lo que la web no dice no se publica.
    const sabido = `${textoDe(p)} ${ctx.conocido}`;
    const buenas = ver.map((v, i) => ({ ...v, alt: ia.valor![i] })).filter((v) => v.alt.length >= 4 && v.alt.length <= 160 && !/[<>"]/.test(v.alt) && !datosInventados(v.alt, sabido).length && !promesasNuevas(v.alt, sabido).length);
    if (!buenas.length) return { tipo: 'omitir', motivo: 'Son adornos sin información: no necesitan texto.' };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: buenas.map((b) => ({ op: 'imagen.alt', ref: b.x.ref, hash: b.x.hash, alt: b.alt })) }],
      vista: buenas.map((b) => ({ etiqueta: decodeURIComponent(b.u.split('/').pop() ?? 'Imagen').slice(0, 80), antes: null, despues: b.alt })),
      dudoso: sin.length > buenas.length ? `Quedan ${sin.length - buenas.length} sin texto: son adornos o no se pueden abrir.` : null,
      espera: { alts: buenas.map((b) => b.alt) }
    };
  },
  comprobar: (p, espera) => {
    const html = norm(p.html);
    const faltan = (espera.alts as string[]).filter((x) => !html.includes(norm(x)));
    return faltan.length ? `${faltan.length} de los textos no se ven en la página.` : null;
  }
};

const redirigir: Receta = {
  key: 'redirigir',
  version: 1,
  accion: 'Redirigir las páginas',
  necesita: ['redireccion.crear', 'contenido.estado'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pairs).filter((p) => web(txt(p.from)) && web(txt(p.to))).map((p) => ({ url: txt(p.from), clave: txt(p.from), etiqueta: `Llevar a ${ruta(txt(p.to))}`, datos: { to: txt(p.to) } })),
  planificar: async (ctx, e) => {
    const to = txt(e.datos.to);
    if (ruta(e.url) === '/') return { tipo: 'omitir', motivo: 'La portada no se redirige.' };
    if (mismaUrl(e.url, to)) return { tipo: 'omitir', motivo: 'Llevaría a la misma página.' };
    const [de, a] = await resolver(ctx.http, ctx.sitio, [e.url, to]);
    if (!a?.objeto || (a.estado && a.estado !== 'publish')) return { tipo: 'manual', motivo: 'La página de destino no está publicada en WordPress.' };
    const viva = de?.objeto && de.estado === 'publish';
    return {
      tipo: 'cambiar',
      // Primero la redirección: así la dirección nunca se queda sin respuesta.
      peticiones: [{ objeto: null, ops: [{ op: 'redireccion.crear', desde: new URL(e.url).pathname, hasta: comoEnlace(ctx, to), codigo: 301 }] }, ...(viva ? [{ objeto: de.objeto, ops: [{ op: 'contenido.estado', hash_estado: 'publish', estado: 'draft' }] }] : [])],
      vista: [{ etiqueta: 'Redirección', antes: ruta(e.url), despues: ruta(to), ...(de?.titulo ? { contexto: de.titulo } : {}) }],
      espera: { to }
    };
  },
  comprobar: (p, espera) => (p.status < 400 && mismaUrl(p.finalUrl, String(espera.to)) ? null : 'La dirección antigua todavía no lleva a la nueva.')
};

/** Los enlaces con «nofollow» hacia unas páginas, tal como los ve la gente. */
const conNofollow = (html: string, url: string, hacia: string[]) => extractPage(html, url).links.filter((l) => l.nofollow && hacia.some((t) => mismaUrl(l.url, t, url))).length;
const nofollow: Receta = {
  key: 'nofollow',
  version: 1,
  accion: 'Quitar el «nofollow»',
  necesita: ['enlace.editar'],
  antes: false,
  sigueViva: true,
  entradas: (i) => filas(i.pages).map((p) => ({ url: txt(p.url), to: Array.isArray(p.to) ? p.to.map((x) => txt(x)).filter(web) : [] })).filter((p) => web(p.url) && p.to.length).map((p) => ({ url: p.url, clave: p.url, etiqueta: 'Enlaces con «nofollow»', datos: { to: p.to } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const hacia = e.datos.to as string[];
    const suyos = p.enlaces.filter((l) => /\bnofollow\b/i.test(l.rel ?? '') && hacia.some((t) => mismaUrl(l.url, t, p.url))).slice(0, 50);
    const vistos = a.html === null ? null : conNofollow(a.html, e.url, hacia);
    if (vistos === 0) return { tipo: 'ya', motivo: 'Esos enlaces ya no llevan «nofollow».' };
    if (!suyos.length) return { tipo: 'manual', motivo: vistos === null ? 'Brain no ha podido abrir la página para ver sus enlaces.' : 'El «nofollow» no está en el contenido: lo pone el menú, el pie, el tema o un plugin.' };
    const quedan = Math.max(0, (vistos ?? 0) - suyos.length);
    return {
      tipo: 'cambiar',
      // Lo demás que lleve el rel («noopener», «sponsored») se queda.
      peticiones: [{ objeto: p.objeto, ops: suyos.map((l) => ({ op: 'enlace.editar', ref: l.ref, hash: l.hash, rel: l.rel!.toLowerCase().split(/\s+/).filter((x) => x && x !== 'nofollow').join(' ') })) }],
      vista: suyos.map((l) => ({ etiqueta: 'Enlace sin «nofollow»', antes: null, despues: l.texto || 'Enlace sin texto', contexto: `Lleva a ${ruta(new URL(l.url, p.url).toString())}` })),
      dudoso: quedan ? `${quedan === 1 ? 'Queda un enlace' : `Quedan ${quedan} enlaces`} con «nofollow» fuera del contenido: en el menú, el pie o el tema.` : null,
      espera: { to: hacia, quedan }
    };
  },
  comprobar: (p, espera, url) => (!p.html ? 'Brain no ha podido abrir la página para comprobarlo.' : conNofollow(p.html, url, espera.to as string[]) > Number(espera.quedan) ? 'El enlace sigue saliendo con «nofollow».' : null)
};

/** La dirección de la misma web que alguien ha escrito en su indicación. */
const pedidaEn = (nota: string, origen: string): string | null => {
  const x = /https?:\/\/[^\s<>"«»]+|(?<![^\s(«"])\/[^\s<>"«»]+/i.exec(nota)?.[0].replace(/[.,;:)]+$/, '');
  try {
    const u = x ? new URL(x, origen) : null;
    return u && u.origin === new URL(origen).origin ? u.toString() : null;
  } catch {
    return null;
  }
};
/** Direcciones que dan 404. Solo se redirigen si hay una página publicada claramente parecida. Sin IA. */
const rotas: Receta = {
  key: 'rotas',
  version: 1,
  accion: 'Redirigir las direcciones rotas',
  necesita: ['redireccion.crear'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Dirección que no existe', datos: {} })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    const u = new URL(e.url);
    if (ruta(e.url) === '/') return manual('La portada no se redirige.');
    if (u.search || /\.(?!html?$|php$)[a-z0-9]{2,5}$/i.test(u.pathname)) return manual('Es un archivo o una dirección con parámetros: hay que mirarla a mano.');
    const v = await ctx.estado(e.url);
    if (!v.status) return manual('Brain no ha podido abrir la dirección para comprobarla.');
    if (v.status < 300) return ruta(v.finalUrl) === '/' ? manual('Ahora lleva a la portada: es mejor llevarla a una página parecida.') : { tipo: 'ya', motivo: 'La dirección ya no da error.' };
    if (v.status !== 404) return manual(v.status < 400 ? 'Sus redirecciones no llegan a ninguna página: hay que arreglarlas a mano.' : `Contesta con un error ${v.status}, no con un 404: hay que mirarlo a mano.`);
    if (!mismaUrl(v.finalUrl, e.url)) return manual('Ya tiene una redirección, pero lleva a una página que no existe: cámbiala en WordPress.');
    const [de] = await resolver(ctx.http, ctx.sitio, [e.url]);
    if (de?.objeto && de.estado === 'publish') return manual('WordPress la tiene publicada, pero no se abre: hay que ver por qué.');
    // Si quien revisa escribe otra dirección de la misma web, manda la suya.
    const pedida = ctx.nota ? pedidaEn(ctx.nota, ctx.origen) : null;
    const falta = (motivo: string): Plan => ({ tipo: 'manual', motivo, elige: true });
    if (ctx.nota && !pedida) return falta('Tiene que ser una página de esta web: escribe su dirección.');
    const d = pedida ? { url: pedida, titulo: '', exacta: true } : elegirDestino(e.url, de?.titulo ?? null, await ctx.publicadas());
    if (d === 'ninguna') return falta('Ninguna página publicada se parece lo bastante: elige tú a cuál llevarla.');
    if (d === 'varias') return falta(`Se parecen varias: ${parecidas(e.url, de?.titulo ?? null, await ctx.publicadas()).slice(0, 2).map((x) => ruta(x.url)).join(' y ')}. Elige tú.`);
    const a = await ctx.estado(d.url);
    if (a.status !== 200 || !mismaUrl(a.finalUrl, d.url)) return falta(pedida ? 'La página que has escrito no se abre bien.' : 'La página más parecida no se abre bien: elige tú a cuál llevarla.');
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: [{ op: 'redireccion.crear', desde: u.pathname, hasta: comoEnlace(ctx, d.url), codigo: 301 }] }],
      vista: [{ etiqueta: 'Redirección', antes: ruta(e.url), despues: ruta(d.url), ...(d.titulo ? { contexto: d.titulo } : {}) }],
      dudoso: de?.objeto ? 'WordPress la guarda sin publicar: quizá sea mejor volver a publicarla.' : d.exacta ? null : 'Se parecen, pero no son iguales: mira si tratan de lo mismo.',
      espera: { to: d.url }
    };
  },
  sigueTocando: async (ctx, url) => {
    const { status } = await ctx.estado(url);
    if (status === 404) return null;
    if (status >= 200 && status < 400) return { hecho: true, motivo: 'Ya no da error: no hacía falta redirigirla.' };
    return { hecho: false, motivo: 'Brain no ha podido comprobar la dirección: la web no responde bien.' };
  },
  comprobar: redirigir.comprobar
};

const retirar: Receta = {
  key: 'retirar',
  version: 1,
  accion: 'Retirar las páginas',
  necesita: ['contenido.estado'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Pasar a borrador', datos: {} })),
  planificar: async (ctx, e) => {
    if (ruta(e.url) === '/') return { tipo: 'omitir', motivo: 'La portada no se retira.' };
    const [r] = await resolver(ctx.http, ctx.sitio, [e.url]);
    if (!r?.objeto) return { tipo: 'manual', motivo: 'No la encuentro en WordPress: puede ser un listado o una página del tema.' };
    if (r.estado !== 'publish') return { tipo: 'ya', motivo: 'Ya no estaba publicada.' };
    return { tipo: 'cambiar', peticiones: [{ objeto: r.objeto, ops: [{ op: 'contenido.estado', hash_estado: 'publish', estado: 'draft' }] }], vista: [{ etiqueta: 'Se retira', antes: r.titulo ?? ruta(e.url), despues: 'Pasa a borrador. No se borra.' }], espera: {} };
  },
  comprobar: (p) => (p.status === 404 || p.status === 410 ? null : 'La página todavía se abre.')
};

const mejorar: Receta = {
  key: 'mejorar',
  version: 1,
  accion: 'Mejorar los textos',
  necesita: ['texto.sustituir', 'texto.insertar'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Textos de la página', datos: { encargo: txt(p.encargo, 4000), busqueda: txt(p.busqueda, 200) || null } })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    if (!p.segmentos.some((s) => s.editable)) return { tipo: 'manual', motivo: 'Brain no encuentra textos que pueda cambiar en esta página.' };
    const ia = await proponerMejoras(ctx.q, p, txt(e.datos.encargo, 4000) || 'Mejorar la página para la búsqueda principal.', e.datos.busqueda as string | null, ctx.nota);
    ctx.gasto(ia.usd);
    // Lo que diga la persona que revisa también es un dato bueno.
    const v = validarEdiciones(ia.valor, p, `${textoDe(p)} ${ctx.conocido} ${ctx.nota ?? ''}`);
    const faltan = filasTexto((ia.valor as { faltan?: unknown } | null)?.faltan);
    if (!v.buenas.length) return { tipo: 'manual', motivo: faltan.length ? `Faltan datos para escribirlo: ${faltan.join(', ')}.` : 'Brain no ha encontrado un cambio que mejore la página con seguridad.' };
    const seg = new Map(p.segmentos.map((s) => [s.ref, s]));
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: v.buenas.map((b): Op => (b.accion === 'sustituir' ? { op: 'texto.sustituir', ref: b.ref, hash: seg.get(b.ref)!.hash, html: b.html } : { op: 'texto.insertar', ref: b.ref, hash: seg.get(b.ref)!.hash, posicion: 'despues', bloques: b.bloques!.map((x) => (x.items ? { tipo: x.tipo, items: x.items.map(esc) } : { tipo: x.tipo, html: esc(x.texto!) })) })) }],
      vista: v.buenas.map((b) => (b.accion === 'sustituir' ? { etiqueta: b.motivo || 'Texto reescrito', antes: seg.get(b.ref)!.texto, despues: decodificar(b.html!) } : { etiqueta: b.motivo || 'Sección nueva', antes: null, despues: b.bloques!.map((x) => x.texto ?? x.items!.map((y) => `• ${y}`).join('\n')).join('\n') })),
      dudoso: faltan.length ? `Faltan datos: ${faltan.join(', ')}.` : null,
      espera: { textos: v.buenas.map((b) => (b.accion === 'sustituir' ? decodificar(b.html!) : b.bloques![0].texto ?? b.bloques![0].items![0]).slice(0, 80)) }
    };
  },
  comprobar: (p, espera) => {
    const visible = norm((p.html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));
    const faltan = (espera.textos as string[]).filter((t) => !visible.includes(norm(t)));
    return faltan.length ? `${faltan.length === 1 ? 'Un texto nuevo no se ve' : `${faltan.length} textos nuevos no se ven`} en la página.` : null;
  }
};
/** Un dato que falta, para leer de un vistazo: sin aclaraciones, sin punto final y sin cortar palabras. */
const corto = (s: string) => {
  const x = s.replace(/\s*[(:;].*$/s, '').replace(/[.\s]+$/, '');
  return x.length <= 45 ? x : `${x.slice(0, 45).replace(/\s+\S*$/, '')}…`;
};
const filasTexto = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => corto(txt(x, 400))).filter(Boolean).slice(0, 3) : []);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const RECETAS: Record<string, Receta> = Object.fromEntries([enlaces, nofollow, meta, encabezados, alt, redirigir, rotas, retirar, mejorar].map((r) => [r.key, r]));
