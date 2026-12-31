// Módulo Web · qué le falta a una web, mirando las 20 áreas (31 dic 2026; docs/web/habilidades/PLAN.md). PURO: recibe el código
// de las páginas y lo que cuenta el plugin. Solo lo que SEO no mira ya (lib/seo/salud). Ante la duda, no avisa.
import { parse } from 'parse5';
import type { Severity } from '@/lib/core/findings';
import type { FindingInput } from '@/lib/core/findings-rules';

type Nodo = { nodeName: string; tagName?: string; value?: string; attrs?: { name: string; value: string }[]; childNodes?: Nodo[]; parentNode?: Nodo };
const at = (n: Nodo, k: string): string | null => n.attrs?.find((a) => a.name === k)?.value ?? null;
const FUERA = new Set(['script', 'style', 'noscript', 'template', 'svg']);
/** En el orden de la página y sin recursión: hay maquetadores que anidan miles de cajas. */
function* recorrer(n: Nodo, fuera: (x: Nodo) => boolean): Generator<Nodo> {
  const pila = [n];
  while (pila.length) {
    const x = pila.pop()!;
    if (fuera(x)) continue;
    yield x;
    for (let i = (x.childNodes?.length ?? 0) - 1; i >= 0; i--) pila.push(x.childNodes![i]);
  }
}
const todos = (n: Nodo) => recorrer(n, (x) => x.nodeName === 'template');
function texto(n: Nodo): string {
  let s = '';
  for (const x of recorrer(n, (y) => FUERA.has(y.nodeName))) if (x.nodeName === '#text') s += ` ${x.value ?? ''}`;
  return s.replace(/\s+/g, ' ').trim();
}
const dentroDe = (n: Nodo, f: (x: Nodo) => boolean): boolean => { for (let p: Nodo | undefined = n; p; p = p.parentNode) if (f(p)) return true; return false; };
const plano = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export type TipoWeb = { kind: string; area: string; severity: Severity; title: string; explain: string };
/** Todo lo que sabe ver este diagnóstico. La técnica de cada uno, en lib/seo/plan/rules.ts. */
export const TIPOS: TipoWeb[] = [
  { kind: 'web.telefono_sin_enlace', area: 'conversion', severity: 'aviso', title: 'Teléfono que no se puede pulsar', explain: 'El teléfono está escrito, pero en el móvil no llama al tocarlo. Se pierden llamadas.' },
  { kind: 'web.sin_llamada', area: 'conversion', severity: 'aviso', title: 'Página sin forma de contactar', explain: 'La página explica un servicio y no lleva a contactar. Quien se interesa no sabe qué hacer.' },
  { kind: 'web.boton_sin_nombre', area: 'accesibilidad', severity: 'info', title: 'Botones sin nombre', explain: 'Hay botones o enlaces que son solo un icono. Quien usa un lector de pantalla no sabe qué hacen.' },
  { kind: 'web.zoom_bloqueado', area: 'accesibilidad', severity: 'info', title: 'No deja ampliar en el móvil', explain: 'La página impide ampliar con los dedos. A quien ve mal le cuesta leerla.' },
  { kind: 'web.sin_textos_legales', area: 'accesibilidad', severity: 'aviso', title: 'Faltan enlaces legales', explain: 'La portada no enlaza la política de privacidad, y una web que recoge datos la necesita.' },
  { kind: 'web.medir_sin_permiso', area: 'medicion', severity: 'aviso', title: 'Mide sin pedir permiso', explain: 'Carga Google Analytics o Google Ads y no se ve ningún aviso de cookies ni modo de consentimiento.' },
  { kind: 'web.sin_medicion', area: 'medicion', severity: 'aviso', title: 'No se mide nada', explain: 'No se ve Google Analytics ni Tag Manager en la web. Sin medir, no se sabe cuántos contactos trae.' },
  { kind: 'web.imagen_principal_tarde', area: 'rendimiento', severity: 'aviso', title: 'La imagen principal carga tarde', explain: 'La primera imagen de la página espera a que se cargue lo demás. La página parece lenta al entrar.' },
  { kind: 'web.texto_de_relleno', area: 'contenido', severity: 'importante', title: 'Texto de relleno publicado', explain: 'Se ve texto de plantilla («Lorem ipsum», «Hello world»). Da mala imagen y Google lo lee.' },
  { kind: 'web.anio_antiguo', area: 'marca', severity: 'info', title: 'Año antiguo en el pie', explain: 'El pie lleva un año que ya pasó. Parece una web abandonada.' },
  { kind: 'web.wordpress_antiguo', area: 'mantenimiento', severity: 'aviso', title: 'WordPress sin actualizar', explain: 'Hay una versión nueva de WordPress. Las antiguas tienen fallos de seguridad conocidos.' },
  { kind: 'web.plugins_antiguos', area: 'mantenimiento', severity: 'aviso', title: 'Plugins sin actualizar', explain: 'Hay plugins con versión nueva. Es por donde entran casi todos los ataques a WordPress.' },
  { kind: 'web.sin_copias', area: 'mantenimiento', severity: 'info', title: 'Sin copias a la vista', explain: 'WordPress no tiene un plugin de copias. Puede que las haga el alojamiento: hay que confirmarlo.' },
  { kind: 'web.errores_a_la_vista', area: 'mantenimiento', severity: 'importante', title: 'Enseña errores a las visitas', explain: 'La web está en modo de pruebas y puede enseñar errores internos a cualquiera.' },
  { kind: 'web.tareas_atrasadas', area: 'mantenimiento', severity: 'info', title: 'Tareas de WordPress atrasadas', explain: 'WordPress no está ejecutando sus tareas a tiempo. Fallan copias, correos y publicaciones programadas.' },
  { kind: 'web.correo_sin_configurar', area: 'mantenimiento', severity: 'aviso', title: 'Los formularios pueden no llegar', explain: 'La web tiene formularios y ningún plugin de correo. Muchos avisos acaban en correo no deseado.' }
];

export type PaginaWeb = { url: string; html: string; /** Página que vende: servicio, producto o portada. */ vende: boolean };
export type Salud = { wp?: { version?: string; disponible?: string | null }; plugins?: { archivo?: string; nombre: string; version: string; disponible?: string | null; activo?: boolean }[]; copias?: { plugin?: string | null }; correo?: { plugin_smtp?: string | null }; formularios?: unknown[]; depuracion_visible?: boolean; tareas_atrasadas?: number | boolean };

const TEL = /(?<![\d./-])(?:\+34[\s.-]?|0034[\s.-]?)?[679]\d{2}[\s.-]?(?:\d{3}[\s.-]?\d{3}|\d{2}[\s.-]?\d{2}[\s.-]?\d{2})(?![\d/-])/g;
const cifras = (s: string) => s.replace(/\D/g, '').replace(/^(0034|34)(?=\d{9}$)/, '');
const CONTACTA = /^(tel:|mailto:|https?:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com))/i;
const PIDE = /\b(contact|presupuest|reserv|cita|pide|solicit|llam|escrib|comprar|carrito|cart|checkout|demo|prueba|appointment|pressupost|truca|demana)/;
const RELLENO = /lorem ipsum|dolor sit amet|hello world!|¡hola, mundo!|esto es una pagina de ejemplo|this is an example page|your content goes here|haz clic en el boton editar para cambiar este texto|edita o elimina este texto/;
const CMP = /cookiebot|cookieyes|complianz|cmplz|iubenda|onetrust|cookie-?law|cookie-?notice|borlabs|moove_gdpr|didomi|usercentrics|osano|klaro|consent['"]\s*,\s*['"]default|wp-consent|gdpr|tarteaucitron/i;
const MIDE = /googletagmanager\.com\/(gtag|gtm)|google-analytics\.com\/(analytics|ga)|gtag\(\s*['"]config|['"=]GTM-[A-Z0-9]{4,}\b|['"=]G-[A-Z0-9]{8,12}\b/;

export type Vista = { telefonos: string[]; contacto: boolean; sinNombre: number; zoom: boolean; imagenTarde: string | null; relleno: string | null; mide: boolean; permiso: boolean; privacidad: boolean; anio: number | null; formularios: number; articulo: boolean };
export function mirarPagina(html: string): Vista {
  const raiz = parse(html) as unknown as Nodo;
  const nodos = [...todos(raiz)];
  const body = nodos.find((n) => n.tagName === 'body') ?? raiz;
  const enlaces = nodos.filter((n) => n.tagName === 'a' && at(n, 'href') !== null);
  const pulsables = new Set(enlaces.filter((a) => /^tel:/i.test(at(a, 'href')!)).map((a) => cifras(at(a, 'href')!)));
  const visible = texto(body);
  const oculto = (n: Nodo) => dentroDe(n, (x) => at(x, 'aria-hidden') === 'true' || at(x, 'hidden') !== null || /display\s*:\s*none/i.test(at(x, 'style') ?? ''));
  const nombre = (n: Nodo) => Boolean(texto(n) || at(n, 'aria-label')?.trim() || at(n, 'aria-labelledby') || at(n, 'title')?.trim() || [...todos(n)].some((x) => (x.tagName === 'img' && at(x, 'alt')?.trim()) || (x.nodeName === 'title' && (x.childNodes ?? []).some((c) => c.value?.trim())) || at(x, 'aria-label')?.trim() || (x.tagName === 'input' && at(x, 'value')?.trim())));
  const cromo = (n: Nodo) => dentroDe(n, (x) => ['header', 'footer', 'nav'].includes(x.tagName ?? '') || ['banner', 'contentinfo', 'navigation'].includes(at(x, 'role') ?? ''));
  const formularios = nodos.filter((n) => n.tagName === 'form' && !/search|buscar/i.test(`${at(n, 'role')} ${at(n, 'class')} ${at(n, 'action')}`) && [...todos(n)].some((x) => x.tagName === 'textarea' || (x.tagName === 'input' && ['email', 'tel'].includes(at(x, 'type') ?? '')))).length;
  const lleva = (a: Nodo) => CONTACTA.test(at(a, 'href')!) || PIDE.test(plano(`${texto(a)} ${at(a, 'href')!.replace(/^https?:\/\/[^/]+/, '')}`));
  const grande = nodos.filter((n) => n.tagName === 'img' && !cromo(n) && !oculto(n) && !/logo|icon|avatar|emoji/i.test(`${at(n, 'class')} ${at(n, 'src')} ${at(n, 'alt')}`) && Number(at(n, 'width') ?? 0) >= 600)[0];
  const antes = grande ? texto(body).indexOf(at(grande, 'alt') ?? '\u0000') : -1;
  const pie = nodos.filter((n) => n.tagName === 'footer' || at(n, 'role') === 'contentinfo').map(texto).join(' ');
  const anios = [...pie.matchAll(/(?:©|copyright|\(c\))\D{0,40}((?:20\d\d\s*[-–]\s*)?20\d\d)/gi)].map((m) => Number(m[1].slice(-4)));
  return {
    telefonos: [...new Set((visible.match(TEL) ?? []).map((t) => t.trim()))].filter((t) => !pulsables.has(cifras(t))),
    contacto: formularios > 0 || enlaces.some((a) => !cromo(a) && lleva(a)) || nodos.some((n) => n.tagName === 'button' && !cromo(n) && PIDE.test(plano(texto(n)))),
    sinNombre: nodos.filter((n) => (n.tagName === 'button' || (n.tagName === 'a' && at(n, 'href'))) && !oculto(n) && !nombre(n)).length,
    zoom: nodos.some((n) => n.tagName === 'meta' && plano(at(n, 'name') ?? '') === 'viewport' && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0*)?\b/i.test(at(n, 'content') ?? '')),
    // Solo la primera imagen grande del contenido, y si lo de delante es corto: más abajo, cargar tarde está bien.
    imagenTarde: grande && at(grande, 'loading') === 'lazy' && posicion(body, grande) < 120 && antes <= 0 ? at(grande, 'src') : null,
    relleno: RELLENO.exec(plano(visible))?.[0] ?? null,
    mide: MIDE.test(html), permiso: CMP.test(html),
    privacidad: enlaces.some((a) => /privacidad|privacitat|privacy|proteccion de datos|proteccio de dades/.test(plano(`${texto(a)} ${at(a, 'href')}`))),
    anio: anios.length ? Math.max(...anios) : null,
    formularios,
    // Un artículo o un listado del blog no tiene que vender.
    articulo: /\b(single-post|archive|category|blog|tag|author|search)\b/.test(at(body, 'class') ?? '') || nodos.some((n) => n.tagName === 'meta' && at(n, 'property') === 'og:type' && at(n, 'content') === 'article' && nodos.some((m) => m.tagName === 'meta' && at(m, 'property') === 'article:published_time'))
  };
}
/** Palabras que se leen en el contenido antes de llegar a ese elemento, sin contar cabecera ni menú. */
function posicion(body: Nodo, hasta: Nodo): number {
  let palabras = 0;
  for (const n of recorrer(body, (x) => x !== hasta && (FUERA.has(x.nodeName) || ['header', 'nav', 'footer'].includes(x.tagName ?? '')))) {
    if (n === hasta) return palabras;
    if (n.nodeName === '#text') palabras += (n.value ?? '').split(/\s+/).filter(Boolean).length;
  }
  return Infinity;
}

const h = (kind: string, url: string | null, evidence: Record<string, unknown> = {}, value: number | null = null): FindingInput => ({ kind, dedupeKey: `${kind}:${url ?? ''}`.slice(0, 500), url, value, evidence });
export function diagnosticar(paginas: PaginaWeb[], salud: Salud | null, hoy: Date): FindingInput[] {
  const out: FindingInput[] = [];
  if (!paginas.length && !salud) return out;
  const vistas = paginas.map((p) => ({ ...p, v: mirarPagina(p.html) }));
  // Lo que se repite en todas sale de la cabecera o el pie: es un solo arreglo, en la plantilla.
  const deTodas = new Set<string>();
  if (vistas.length >= 3) for (const t of vistas[0].v.telefonos) if (vistas.every((x) => x.v.telefonos.some((y) => cifras(y) === cifras(t)))) deTodas.add(cifras(t));
  if (deTodas.size) out.push(h('web.telefono_sin_enlace', null, { telefonos: vistas[0].v.telefonos.filter((t) => deTodas.has(cifras(t))), plantilla: true }));
  // Una web hecha de artículos no tiene servicios que contratar: tampoco se le pide a su portada.
  const esBlog = vistas.filter((x) => x.v.articulo).length * 2 >= vistas.length;
  for (const { url, vende, v } of vistas) {
    const tel = v.telefonos.filter((t) => !deTodas.has(cifras(t)));
    if (tel.length) out.push(h('web.telefono_sin_enlace', url, { telefonos: tel.slice(0, 5) }));
    if (vende && !esBlog && !v.articulo && !v.contacto) out.push(h('web.sin_llamada', url));
    if (v.imagenTarde) out.push(h('web.imagen_principal_tarde', url, { imagen: v.imagenTarde }));
    if (v.relleno) out.push(h('web.texto_de_relleno', url, { texto: v.relleno }));
  }
  const portada = vistas[0]?.v;
  if (portada) {
    const nombres = Math.min(...vistas.map((x) => x.v.sinNombre));
    if (vistas.length >= 3 && nombres > 0) out.push(h('web.boton_sin_nombre', null, { plantilla: true }, nombres));
    for (const { url, v } of vistas) if (v.sinNombre > (vistas.length >= 3 ? nombres : 0)) out.push(h('web.boton_sin_nombre', url, {}, v.sinNombre - (vistas.length >= 3 ? nombres : 0)));
    if (portada.zoom) out.push(h('web.zoom_bloqueado', null));
    if (!portada.privacidad && vistas.every((x) => !x.v.privacidad)) out.push(h('web.sin_textos_legales', null));
    if (vistas.every((x) => !x.v.mide)) out.push(h('web.sin_medicion', null));
    else if (vistas.every((x) => !x.v.permiso)) out.push(h('web.medir_sin_permiso', null));
    // En enero aún es normal ver el año anterior.
    if (portada.anio && portada.anio < hoy.getUTCFullYear() - (hoy.getUTCMonth() === 0 ? 1 : 0)) out.push(h('web.anio_antiguo', null, { anio: portada.anio }));
  }
  if (salud) {
    if (salud.wp?.disponible) out.push(h('web.wordpress_antiguo', null, { tiene: salud.wp.version, hay: salud.wp.disponible }));
    const viejos = (salud.plugins ?? []).filter((p) => p.activo !== false && p.disponible);
    if (viejos.length) out.push(h('web.plugins_antiguos', null, { plugins: viejos.slice(0, 30).map((p) => ({ archivo: p.archivo, nombre: p.nombre, tiene: p.version, hay: p.disponible })) }, viejos.length));
    if (salud.copias && !salud.copias.plugin) out.push(h('web.sin_copias', null));
    if (salud.depuracion_visible) out.push(h('web.errores_a_la_vista', null));
    if (Number(salud.tareas_atrasadas) > 5) out.push(h('web.tareas_atrasadas', null, {}, Number(salud.tareas_atrasadas)));
    if (salud.formularios?.length && salud.correo && !salud.correo.plugin_smtp) out.push(h('web.correo_sin_configurar', null));
  }
  return out;
}
/** Los tipos que esta pasada ha podido mirar: solo esos se dan por resueltos si ya no salen. */
const DE_SALUD: Record<string, (s: Salud) => boolean> = {
  'web.wordpress_antiguo': (s) => Boolean(s.wp), 'web.plugins_antiguos': (s) => Array.isArray(s.plugins), 'web.sin_copias': (s) => Boolean(s.copias),
  'web.errores_a_la_vista': (s) => s.depuracion_visible !== undefined, 'web.tareas_atrasadas': (s) => s.tareas_atrasadas !== undefined, 'web.correo_sin_configurar': (s) => Boolean(s.formularios && s.correo)
};
export const mirados = (hayPaginas: boolean, salud: Salud | null): string[] => TIPOS.filter((t) => (t.area === 'mantenimiento' ? Boolean(salud && DE_SALUD[t.kind]?.(salud)) : hayPaginas)).map((t) => t.kind);
