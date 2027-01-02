// Módulo Web · qué le falta a una web, mirando las 20 áreas (31 dic 2026; docs/web/habilidades/PLAN.md). PURO: recibe el código
// de las páginas y lo que cuenta el plugin. Solo lo que SEO no mira ya (lib/seo/salud). Ante la duda, no avisa.
import { parse } from 'parse5';
import { CODIGO_FORM } from '@/lib/core/formulario-roto';
import type { Severity } from '@/lib/core/findings';
import type { FindingInput } from '@/lib/core/findings-rules';
import { extractPage } from '@/lib/core/crawl-extract';
import { flota, llamables, visiblesDe } from '@/lib/web/habilidades/comun/telefonos';
import { existencias, llevaAviso } from '@/lib/web/habilidades/tienda/agotados/estado';
import { idiomasSueltos, paresDeIdioma, sinTraducir, yaResponde, type Busqueda, type EnlaceIdioma, type FilaIdioma, type Mapa } from './sitio';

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
  { kind: 'web.articulo_sin_llamada', area: 'conversion', severity: 'aviso', title: 'Artículo con visitas que no invita a nada', explain: 'Llega gente desde Google, lee y se va. La primera forma de contactar está al final o no está.' },
  { kind: 'web.sin_llamada', area: 'conversion', severity: 'aviso', title: 'Página sin forma de contactar', explain: 'La página explica un servicio y no lleva a contactar. Quien se interesa no sabe qué hacer.' },
  { kind: 'web.boton_sin_nombre', area: 'accesibilidad', severity: 'info', title: 'Botones sin nombre', explain: 'Hay botones o enlaces que son solo un icono. Quien usa un lector de pantalla no sabe qué hacen.' },
  { kind: 'web.zoom_bloqueado', area: 'accesibilidad', severity: 'info', title: 'No deja ampliar en el móvil', explain: 'La página impide ampliar con los dedos. A quien ve mal le cuesta leerla.' },
  { kind: 'web.sin_textos_legales', area: 'accesibilidad', severity: 'aviso', title: 'Faltan enlaces legales', explain: 'La portada no enlaza la política de privacidad, y una web que recoge datos la necesita.' },
  { kind: 'web.sin_aviso_legal', area: 'accesibilidad', severity: 'aviso', title: 'Falta el aviso legal', explain: 'La web enlaza la privacidad, pero no un aviso legal con los datos de la empresa.' },
  { kind: 'web.medir_sin_permiso', area: 'medicion', severity: 'aviso', title: 'Mide sin pedir permiso', explain: 'Carga Google Analytics o Google Ads y no se ve ningún aviso de cookies. Puede cargarse desde Tag Manager: míralo.' },
  { kind: 'web.sin_medicion', area: 'medicion', severity: 'aviso', title: 'No se mide nada', explain: 'No se ve Google Analytics ni Tag Manager en la web. Sin medir, no se sabe cuántos contactos trae.' },
  { kind: 'web.imagen_principal_tarde', area: 'rendimiento', severity: 'aviso', title: 'La imagen principal carga tarde', explain: 'La primera imagen de la página espera a que se cargue lo demás. La página parece lenta al entrar.' },
  { kind: 'web.texto_de_relleno', area: 'contenido', severity: 'importante', title: 'Texto de relleno publicado', explain: 'Se ve texto de plantilla («Lorem ipsum», «Hello world»). Da mala imagen y Google lo lee.' },
  { kind: 'web.anio_antiguo', area: 'marca', severity: 'info', title: 'Año antiguo en el pie', explain: 'El pie lleva un año que ya pasó. Parece una web abandonada.' },
  { kind: 'web.menu_roto', area: 'estructura', severity: 'importante', title: 'El menú lleva a páginas que no existen', explain: 'Hay enlaces del menú que dan error o que se han movido. Se ven en todas las páginas.' },
  { kind: 'web.fuera_del_menu', area: 'estructura', severity: 'info', title: 'Servicio fuera del menú', explain: 'Casi todos los servicios están en el menú y alguno se ha quedado fuera. Cuesta encontrarlo.' },
  { kind: 'web.sin_migas', area: 'estructura', severity: 'info', title: 'Sin migas de pan', explain: 'En las páginas interiores no se ve en qué parte de la web se está. En una web grande ayuda a no perderse.' },
  { kind: 'web.contactos_sin_medir', area: 'medicion', severity: 'aviso', title: 'No se cuentan los contactos', explain: 'Hay Tag Manager, pero no cuenta llamadas, WhatsApp ni formularios. No se sabe qué páginas traen clientes.' },
  { kind: 'web.sin_boton_contacto', area: 'conversion', severity: 'info', title: 'Sin botón de contacto en el móvil', explain: 'El teléfono está en la web, pero en el móvil hay que buscarlo. Un botón siempre a la vista lo deja a un toque.' },
  { kind: 'web.categoria_sin_texto', area: 'tienda', severity: 'info', title: 'Categoría sin presentación', explain: 'La categoría de la tienda enseña productos y no dice qué son ni cómo elegir.' },
  { kind: 'web.producto_sin_texto', area: 'tienda', severity: 'aviso', title: 'Producto casi sin descripción', explain: 'La ficha del producto no explica lo que se vende. Quien duda se va, y Google no sabe de qué va.' },
  { kind: 'web.producto_repetido', area: 'tienda', severity: 'aviso', title: 'Producto o referencia repetida', explain: 'Dos fichas se llaman igual o llevan la misma referencia. Se hacen la competencia en Google y confunden los pedidos.' },
  { kind: 'web.medidas_no_cuadran', area: 'tienda', severity: 'aviso', title: 'Medidas que no cuadran', explain: 'El nombre del producto dice una medida y la ficha, otra. Acaba en una devolución.' },
  { kind: 'web.producto_incompleto', area: 'tienda', severity: 'aviso', title: 'Producto sin foto o que no se puede comprar', explain: 'Le falta la foto o el precio. Quien entra no lo compra.' },
  { kind: 'web.texto_copiado', area: 'tienda', severity: 'info', title: 'La misma descripción en varios productos', explain: 'Varios productos llevan el mismo texto. Google suele enseñar solo uno.' },
  { kind: 'web.productos_sin_codigo', area: 'tienda', severity: 'info', title: 'Productos sin marca ni código de barras', explain: 'Casi ningún producto dice su marca ni su código (EAN). Google los usa para reconocerlo y compararlo.' },
  { kind: 'web.precio_sin_iva', area: 'tienda', severity: 'importante', title: 'Google lee el precio sin IVA', explain: 'El cliente ve un precio y Google lee otro más bajo. Puede quitar el precio de los resultados.' },
  { kind: 'web.producto_dos_veces', area: 'tienda', severity: 'aviso', title: 'El mismo producto, dos veces para Google', explain: 'La ficha lleva dos veces los datos del producto. Google no sabe con cuáles quedarse.' },
  { kind: 'web.contacto_vacio', area: 'conversion', severity: 'importante', title: 'Página de contacto sin forma de contactar', explain: 'En la página de contacto no se ve formulario, correo ni teléfono. Quien quiere escribir no puede.' },
  { kind: 'web.formulario_roto', area: 'conversion', severity: 'importante', title: 'Formulario que no se ve', explain: 'En lugar del formulario se lee su código. Puede pasar con el plugin encendido. Nadie puede escribir desde ahí.' },
  { kind: 'web.mapa_roto', area: 'tecnico', severity: 'aviso', title: 'Parte del sitemap no se abre', explain: 'La web da a Google un sitemap con una parte que no existe. Lo que solo esté ahí tarda más en encontrarse.' },
  { kind: 'web.idiomas_sin_unir', area: 'idiomas', severity: 'aviso', title: 'Idiomas sin unir', explain: 'La web está en varios idiomas y no dice a Google qué página es la versión de cuál.' },
  { kind: 'web.sin_traducir', area: 'idiomas', severity: 'info', title: 'Páginas sin traducir', explain: 'Casi todas las páginas que venden están en todos los idiomas. A esta le falta alguno.' },
  { kind: 'web.pregunta_sin_respuesta', area: 'geo', severity: 'info', title: 'Pregunta sin respuesta clara', explain: 'La página sale en Google para una pregunta y no la responde al principio ni en un apartado.' },
  { kind: 'web.servicio_sin_datos', area: 'datos_estructurados', severity: 'info', title: 'Servicio sin datos para Google', explain: 'La página del servicio no lleva el código que dice a Google qué se ofrece y quién lo da.' },
  { kind: 'web.tienda_cerrada', area: 'tienda', severity: 'importante', title: 'La tienda sigue en «Próximamente»', explain: 'Quien entra ve un cartel y no puede comprar. Se abre en WooCommerce → Ajustes → Visibilidad del sitio.' },
  { kind: 'web.aviso_agotado_de_mas', area: 'tienda', severity: 'aviso', title: 'Dice agotado y ya se puede comprar', explain: 'Brain puso un aviso de agotado y vuelve a haber existencias. Quien entra puede irse sin comprar.' },
  { kind: 'web.agotado_en_google', area: 'tienda', severity: 'info', title: 'Producto agotado que sigue en Google', explain: 'La gente llega desde Google a un producto que no se puede comprar, y la página no propone otro.' },
  { kind: 'web.producto_sin_datos', area: 'datos_estructurados', severity: 'aviso', title: 'Producto sin datos para Google', explain: 'La ficha enseña un precio y no lleva el código que se lo dice a Google.' },
  { kind: 'web.wordpress_antiguo', area: 'mantenimiento', severity: 'aviso', title: 'WordPress sin actualizar', explain: 'Hay una versión nueva de WordPress. Las antiguas tienen fallos de seguridad conocidos.' },
  { kind: 'web.php_antiguo', area: 'mantenimiento', severity: 'aviso', title: 'PHP sin arreglos de seguridad', explain: 'La web funciona con una versión de PHP que ya no recibe arreglos. Algunos plugins dejan de actualizarse. Se cambia en el alojamiento, con una copia hecha.' },
  { kind: 'web.plugins_antiguos', area: 'mantenimiento', severity: 'aviso', title: 'Plugins sin actualizar', explain: 'Hay plugins con versión nueva. Es por donde entran casi todos los ataques a WordPress.' },
  { kind: 'web.plugin_con_fallo', area: 'mantenimiento', severity: 'importante', title: 'Plugin con un fallo de seguridad conocido', explain: 'La versión instalada tiene un fallo publicado. Quien ataca busca webs que aún la lleven, también con el plugin desactivado.' },
  { kind: 'web.sin_copias', area: 'mantenimiento', severity: 'info', title: 'Sin copias a la vista', explain: 'WordPress no tiene un plugin de copias. Puede que las haga el alojamiento: hay que confirmarlo.' },
  { kind: 'web.errores_a_la_vista', area: 'mantenimiento', severity: 'importante', title: 'Enseña errores a las visitas', explain: 'WordPress tiene encendidos los avisos de error y puede enseñarlos a cualquiera.' },
  { kind: 'web.tareas_atrasadas', area: 'mantenimiento', severity: 'info', title: 'Trabajos programados de WordPress atrasados', explain: 'WordPress no hace a tiempo sus trabajos programados. Fallan copias, correos y publicaciones programadas.' },
  { kind: 'web.correo_sin_configurar', area: 'mantenimiento', severity: 'aviso', title: 'Los formularios pueden no llegar', explain: 'La web tiene formularios y ningún plugin de correo. Muchos avisos acaban en correo no deseado.' },
  { kind: 'web.avisos_fallan', area: 'mantenimiento', severity: 'importante', title: 'Hay avisos de formularios que no salen', explain: 'Alguien ha rellenado un formulario y la web no ha podido mandar el aviso. Ese contacto puede haberse perdido.' },
  { kind: 'web.formulario_sin_destino', area: 'mantenimiento', severity: 'importante', title: 'Un formulario no avisa a nadie', explain: 'El formulario está hecho para mandar un correo y no dice a qué dirección.' },
  { kind: 'web.destino_no_recibe', area: 'mantenimiento', severity: 'importante', title: 'Un formulario avisa a un dominio que no recibe correo', explain: 'Ese dominio no acepta correo. Los avisos se pierden.' },
  { kind: 'web.correo_no_llega', area: 'mantenimiento', severity: 'importante', title: 'El correo de la web no llega', explain: 'Brain ha pedido dos correos de prueba a la web y no ha llegado ninguno. Los avisos de los formularios pueden perderse igual.' }
];

export type PaginaWeb = { url: string; html: string; /** Página que vende: servicio, producto o portada. */ vende: boolean };
/** «destino» solo lo dicen los plugins 2.3 o posteriores. */
export type FormularioWeb = { plugin?: string; id?: string; nombre?: string; destino_oculto?: string | null; destino?: 'fijo' | 'dinamico' | 'vacio' | 'no_avisa'; paginas?: unknown[] };
export type Salud = { php?: string; wp?: { version?: string; disponible?: string | null }; plugins?: { archivo?: string; nombre: string; version: string; disponible?: string | null; activo?: boolean }[]; copias?: { plugin?: string | null }; correo?: { plugin_smtp?: string | null; /** Otro plugin ha cambiado el envío entero: no se puede observar. */ sustituido?: boolean; /** Solo correos de formularios. Null: no se cuentan. */ envios?: { bien_30: number; mal_30: number; ultimo_bien: string | null; ultimo_mal: string | null; clase: string | null } | null }; cookies?: { plugin?: string | null }; formularios?: FormularioWeb[]; depuracion_visible?: boolean; tareas_atrasadas?: number | boolean };

const TEL = /(?<![\d./-])(?:\+34[\s.-]?|0034[\s.-]?)?[679]\d{2}[\s.-]?(?:\d{3}[\s.-]?\d{3}|\d{2}[\s.-]?\d{2}[\s.-]?\d{2})(?![\d/-])/g;
const cifras = (s: string) => s.replace(/\D/g, '').replace(/^(0034|34)(?=\d{9}$)/, '');
const CONTACTA = /^(tel:|mailto:|https?:\/\/(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com))/i;
const PIDE = /\b(contact|presupuest|reserv|cita|pide|solicit|llam|escrib|comprar|carrito|cart|checkout|demo|prueba|appointment|pressupost|truca|demana)/;
const RELLENO = /lorem ipsum|dolor sit amet|hello world!|¡hola, mundo!|esto es una pagina de ejemplo|this is an example page|your content goes here|haz clic en el boton editar para cambiar este texto|edita o elimina este texto/;
/** La marca que pone WooCommerce cuando la web o la tienda no están abiertas al público. */
const CARTEL = /<meta\s[^>]*name=["']woo-coming-soon-page["']/i;
export const esCartel = (html: string): boolean => CARTEL.test(html);
const CMP = /cookiebot|cookieyes|complianz|cmplz|iubenda|onetrust|cookie-?law|cookie-?notice|borlabs|moove_gdpr|didomi|usercentrics|osano|klaro|consent['"]\s*,\s*['"]default|wp-consent|gdpr|tarteaucitron/i;
const MIDE = /googletagmanager\.com\/(gtag|gtm)|google-analytics\.com\/(analytics|ga)|gtag\(\s*['"]config|['"=]GTM-[A-Z0-9]{4,}\b|['"=]G-[A-Z0-9]{8,12}\b/;

/** Webs de cookies que se cargan desde Tag Manager: no salen en el código de la página. */
export const CMP_EN_GTM = /cookiebot|cookieyes|complianz|iubenda|onetrust|borlabs|didomi|usercentrics|osano|klaro|tarteaucitron|axeptio|cookiefirst|termly|consentmanager/i;
const ES_CONTACTO = /\/(contact[oae]?|contactar|contacta-?nos|contactanos|contacteu?-?nos|contact-us)\/?$/i;
export const esPaginaContacto = (u: string): boolean => URL.canParse(u) && ES_CONTACTO.test(new URL(u).pathname);
/** Cualquier señal de que se puede contactar, aunque el formulario se pinte después: ante la duda, sí. */
const HAY_CONTACTO = /mailto:|tel:|wa\.me|whatsapp|joinchat|tawk\.to|crisp\.chat|intercom|cf_?email|hsforms|hubspot|typeform|jotform|tally\.so|calendly|leadconnector|msgsndr|recaptcha/i;
const CLASE_FORM = /(^|[\s_-])(forms?|formulario|formulari|wpforms|wpcf7|gform|fluentform)([\s_-]|$)/i;
const DE_SERVICIO = /\/(servicios?|serveis?|services?)\/(?!(page|pagina|categor\w+|tag)(\/|$)|\d+\/?$)[^/]+/i;
const tipoDatos = (html: string, t: string): boolean => [...html.matchAll(/"@type"\s*:\s*(\[[^\]]*\]|"[^"]*")/g)].some((m) => new RegExp(`["/]${t}"`).test(m[1])) || new RegExp(`itemtype=["']https?://schema\\.org/${t}["']`, 'i').test(html);

export type Vista = { /** Cuenta todo, también la cabecera y el pie. */ algunaVia: boolean; codigoForm: string | null; palabras: number; /** Palabras que hay que pasar hasta la primera forma de contactar. 0: está en la cabecera o flota. Null: no hay. */ hastaContacto: number | null; precio: boolean; /** Párrafos y títulos del contenido, en orden. */ bloques: { tipo: string; texto: string }[]; telefonos: string[]; contacto: boolean; sinNombre: number; zoom: boolean; imagenTarde: string | null; relleno: string | null; mide: boolean; permiso: boolean; legal: boolean; privacidad: boolean; anio: number | null; formularios: number; articulo: boolean; migas: boolean; /** A dónde llevan la cabecera y el menú, y lo mismo con el pie. */ menu: string[]; marco: string[]; /** Palabras que presentan el producto o la categoría; null si no lo es. */ producto: number | null; categoria: number | null };
export function mirarPagina(html: string): Vista {
  const raiz = parse(html) as unknown as Nodo;
  const nodos = [...todos(raiz)];
  const body = nodos.find((n) => n.tagName === 'body') ?? raiz;
  const enlaces = nodos.filter((n) => n.tagName === 'a' && at(n, 'href') !== null);
  const pulsables = new Set(enlaces.filter((a) => /^tel:/i.test(at(a, 'href')!)).map((a) => cifras(at(a, 'href')!)));
  const visible = texto(body);
  const oculto = (n: Nodo) => dentroDe(n, (x) => at(x, 'aria-hidden') === 'true' || at(x, 'hidden') !== null || /display\s*:\s*none/i.test(at(x, 'style') ?? ''));
  const nombre = (n: Nodo) => Boolean(texto(n) || at(n, 'aria-label')?.trim() || at(n, 'aria-labelledby') || at(n, 'title')?.trim() || [...todos(n)].some((x) => (x.tagName === 'img' && at(x, 'alt')?.trim()) || (x.nodeName === 'title' && (x.childNodes ?? []).some((c) => c.value?.trim())) || at(x, 'aria-label')?.trim() || (x.tagName === 'input' && at(x, 'value')?.trim())));
  // La foto de un listado repite el enlace del título y el teclado se la salta: no le falta nombre a nadie.
  const conNombre = new Set(enlaces.filter((a) => !oculto(a) && nombre(a)).map((a) => at(a, 'href')));
  const repetido = (n: Nodo) => n.tagName === 'a' && at(n, 'tabindex') === '-1' && conNombre.has(at(n, 'href'));
  const cromo = (n: Nodo) => dentroDe(n, (x) => ['header', 'footer', 'nav'].includes(x.tagName ?? '') || ['banner', 'contentinfo', 'navigation'].includes(at(x, 'role') ?? ''));
  const conDatos = (n: Nodo) => !/search|buscar/i.test(`${at(n, 'role')} ${at(n, 'class')} ${at(n, 'action')}`) && [...todos(n)].some((x) => x.tagName === 'textarea' || (x.tagName === 'input' && ['email', 'tel'].includes(at(x, 'type') ?? '')));
  const formularios = nodos.filter((n) => n.tagName === 'form' && conDatos(n)).length;
  const lleva = (a: Nodo) => dentroDe(a, (x) => SUYA.test(at(x, 'class') ?? '')) || CONTACTA.test(at(a, 'href')!) || PIDE.test(plano(`${texto(a)} ${at(a, 'href')!.replace(/^https?:\/\/[^/]+/, '')}`));
  const grande = nodos.filter((n) => n.tagName === 'img' && !cromo(n) && !oculto(n) && !/logo|icon|avatar|emoji/i.test(`${at(n, 'class')} ${at(n, 'src')} ${at(n, 'alt')}`) && Number(at(n, 'width') ?? 0) >= 600)[0];
  const antes = grande ? texto(body).indexOf(at(grande, 'alt') ?? '\u0000') : -1;
  const pie = nodos.filter((n) => n.tagName === 'footer' || at(n, 'role') === 'contentinfo').map(texto).join(' ');
  const anios = [...pie.matchAll(/(?:©|copyright|\(c\))\D{0,40}((?:20\d\d\s*[-–]\s*)?20\d\d)/gi)].map((m) => Number(m[1].slice(-4)));
  const clase = at(body, 'class') ?? '';
  const sinCodigo = visible && CODIGO_FORM.test(visible) ? [...recorrer(body, (y) => FUERA.has(y.nodeName) || ['pre', 'code', 'textarea'].includes(y.tagName ?? ''))].map((x) => (x.nodeName === '#text' ? x.value ?? '' : '')).join(' ') : '';
  const palabras = (re: RegExp) => nodos.filter((n) => re.test(` ${at(n, 'class') ?? ''} ${at(n, 'id') ?? ''} `)).reduce((s, n) => s + texto(n).split(' ').filter(Boolean).length, 0);
  const lejos = (): number | null => {
    // «Contacto» en el menú no cuenta: en el móvil está escondido. Un teléfono o un botón de pedir cita en la cabecera, sí.
    const arriba = enlaces.some((a) => !oculto(a) && dentroDe(a, (x) => x.tagName === 'header' || at(x, 'role') === 'banner') && (/^(tel:|https?:\/\/(wa\.me|api\.whatsapp\.com))/i.test(at(a, 'href')!) || /\b(presupuest|cita|reserva|llama|pressupost)/.test(plano(texto(a)))));
    if (arriba || flota(html)) return 0;
    const sitios = nodos.filter((n) => !cromo(n) && !oculto(n) && ((n.tagName === 'a' && at(n, 'href') !== null && lleva(n)) || (n.tagName === 'button' && PIDE.test(plano(texto(n)))) || (n.tagName === 'form' && conDatos(n))));
    return sitios.length ? posicion(body, sitios[0]) : null;
  };
  const en = (tags: string[]) => enlaces.filter((a) => dentroDe(a, (x) => tags.includes(x.tagName ?? ''))).map((a) => at(a, 'href')!);
  return {
    algunaVia: HAY_CONTACTO.test(html) || /[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d[\d\s().-]{7,}\d/i.test(visible) || nodos.some((n) => (n.tagName === 'form' && !/search|buscar/i.test(`${at(n, 'role')} ${at(n, 'class')} ${at(n, 'action')}`)) || (n.tagName === 'iframe' && !/google\.[a-z.]+\/maps|maps\.google|openstreetmap/i.test(`${at(n, 'src')} ${at(n, 'data-src')}`)) || (n !== body && !/search|buscar/i.test(`${at(n, 'class')} ${at(n, 'id')}`) && CLASE_FORM.test(`${at(n, 'class') ?? ''} ${at(n, 'id') ?? ''}`))),
    codigoForm: CODIGO_FORM.exec(sinCodigo)?.[0].slice(0, 120) ?? null,
    palabras: visible.split(' ').filter(Boolean).length,
    precio: /\d\s*€|€\s*\d/.test(visible),
    bloques: nodos.filter((n) => /^(p|h[2-6])$/.test(n.tagName ?? '') && !cromo(n)).slice(0, 200).map((n) => ({ tipo: n.tagName!, texto: texto(n) })),
    migas: nodos.some((n) => /breadcrumb|\bmigas\b|kiju-migas/i.test(`${at(n, 'class')} ${at(n, 'id')} ${at(n, 'aria-label')}`) && n.tagName !== 'body') || /BreadcrumbList/.test(html),
    menu: en(['header', 'nav']).slice(0, 200), marco: en(['header', 'nav', 'footer']).slice(0, 300),
    producto: /\bsingle-product\b/.test(clase) ? palabras(/ (woocommerce-product-details__short-description|tab-description) /) : null,
    categoria: /\btax-product_cat\b/.test(clase) ? palabras(/ (term-description|page-description) /) : null,
    telefonos: [...new Set((visible.match(TEL) ?? []).map((t) => t.trim()))].filter((t) => !pulsables.has(cifras(t))),
    contacto: formularios > 0 || enlaces.some((a) => !cromo(a) && lleva(a)) || nodos.some((n) => n.tagName === 'button' && !cromo(n) && PIDE.test(plano(texto(n)))),
    hastaContacto: lejos(),
    sinNombre: nodos.filter((n) => (n.tagName === 'button' || (n.tagName === 'a' && at(n, 'href'))) && !oculto(n) && !nombre(n) && !repetido(n)).length,
    zoom: nodos.some((n) => n.tagName === 'meta' && plano(at(n, 'name') ?? '') === 'viewport' && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0*)?\b/i.test(at(n, 'content') ?? '')),
    // Solo la primera imagen grande del contenido, y si lo de delante es corto: más abajo, cargar tarde está bien.
    imagenTarde: grande && at(grande, 'loading') === 'lazy' && posicion(body, grande) < 120 && antes <= 0 ? at(grande, 'src') : null,
    relleno: RELLENO.exec(plano(visible))?.[0] ?? null,
    mide: MIDE.test(html), permiso: CMP.test(html),
    legal: enlaces.some((a) => /\blegal|terminos|condicion(e)?s|termes\b/.test(plano(`${texto(a)} ${at(a, 'href')}`))),
    privacidad: enlaces.some((a) => /privacidad|privacitat|privacy|proteccion de datos|proteccio de dades/.test(plano(`${texto(a)} ${at(a, 'href')}`))),
    anio: anios.length ? Math.max(...anios) : null,
    formularios,
    // Un artículo o un listado del blog no tiene que vender.
    articulo: /\b(single-post|archive|category|blog|tag|author|search)\b/.test(at(body, 'class') ?? '') || nodos.some((n) => n.tagName === 'meta' && at(n, 'property') === 'og:type' && at(n, 'content') === 'article' && nodos.some((m) => m.tagName === 'meta' && at(m, 'property') === 'article:published_time'))
  };
}
/** La llamada que puso Brain invita a algo, diga lo que diga su botón. */
export const SUYA = /\bkiju-seccion-llamada\b/;
/** Un texto largo en el que hay que leer casi todo para encontrar cómo contactar. */
export const LEJOS = 500;
export const tardaEnInvitar = (v: Vista): boolean => v.bloques.reduce((n, b) => n + b.texto.split(' ').filter(Boolean).length, 0) >= LEJOS && (v.hastaContacto === null || v.hastaContacto >= LEJOS);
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
/** Lo que hace falta saber además de las páginas. `contactos`: si Tag Manager los cuenta; null, no se sabe. */
export type Ademas = { filas?: FilaIdioma[]; venden?: string[]; contactos?: boolean | null; /** Si las cookies se piden desde Tag Manager; null, no se sabe si se piden en algún sitio. */ permiso?: boolean | null; mapa?: Mapa | null; enlaces?: EnlaceIdioma[]; /** Las páginas con las que se decide si la web es un blog. Sin ellas, todas. */ muestra?: Set<string>; /** Los artículos que más clics traen, y los que ya tenían ese aviso. */ visitados?: Map<string, number | null>; /** Lo que se busca en Google y la página en que sale. Null: sin Search Console. */ preguntas?: Busqueda[] | null; /** Si cada dominio al que avisan los formularios recibe correo. Null: no se ha podido saber. */ destinos?: Map<string, boolean | null>; /** La última prueba de correo de esta web llegó. */ correoLlega?: boolean };
/** Se saben sin abrir esa dirección: salen del último repaso o de los mapas. */
export const SIN_ABRIR = ['web.sin_traducir', 'web.mapa_roto'];
/** De qué no se puede decir nada, aunque no salga. */
export const aCiegas = (m: Ademas): string[] => [...(m.destinos && ![...m.destinos.values()].includes(null) ? [] : ['web.destino_no_recibe']), ...(m.filas?.length ? [] : ['web.menu_roto', 'web.fuera_del_menu', 'web.sin_migas', 'web.idiomas_sin_unir', 'web.sin_traducir']), ...(typeof m.contactos === 'boolean' ? [] : ['web.contactos_sin_medir']), ...(m.permiso === null ? ['web.medir_sin_permiso'] : []), ...(m.mapa && !m.mapa.dudoso ? [] : ['web.mapa_roto']), ...(typeof m.mapa?.hreflang === 'boolean' ? [] : ['web.idiomas_sin_unir']), ...(m.preguntas ? [] : ['web.pregunta_sin_respuesta'])];
const PULSA = /^gtm\.(linkClick|click|formSubmit)$/;
/** Si alguna etiqueta salta al pulsar o al enviar. Una que solo sigue un enlace concreto (su id, su texto o su dirección «es igual a…») no cuenta los contactos. */
function pulsaciones(js: string): boolean {
  if (!/"arg1":"gtm\.(linkClick|click|formSubmit)"/.test(js)) return false;
  try {
    const de = (k: string, fin: string) => JSON.parse(new RegExp(`"${k}":(\\[[\\s\\S]*?\\])${fin}`).exec(js)![1]) as unknown[];
    const condiciones = de('predicates', ',\\s*"rules"') as { function?: string; arg0?: unknown; arg1?: unknown }[];
    const variables = de('macros', ',\\s*"tags"') as { vtp_name?: unknown }[];
    const delEnlace = (x: { arg0?: unknown }) => /^gtm\.element(Id|Text|Url|Classes)?$/.test(String(variables[Number((x?.arg0 as unknown[])?.[1])]?.vtp_name));
    const reglas = de('rules', '\\s*\\}') as [string, ...number[]][][];
    const saltan = reglas.map((r) => (r.find((x) => x[0] === 'if') ?? []).slice(1).map((n) => condiciones[Number(n)])).filter((c) => c.some((x) => PULSA.test(String(x?.arg1))));
    return !saltan.length || saltan.some((c) => !c.some((x) => x?.function === '_eq' && delEnlace(x)));
  } catch {
    // Sin entender las reglas no se acusa a nadie.
    return true;
  }
}
/** Si un contenedor de Tag Manager cuenta pulsaciones o formularios. Null: no se entiende el archivo. */
export function cuentaContactos(js: string): boolean | null {
  if (!/"arg1":"gtm\./.test(js)) return null;
  return pulsaciones(js) || /"arg1":"[^"]*(tel:|whats|wa\.me|mailto|lead|contact|form|llamad|telefono|phone|call)[^"]*"/i.test(js);
}
const limpia = (u: string, casa: string): string | null => { try { const x = new URL(u, casa); return /^https?:$/.test(x.protocol) && x.host.replace(/^www\./, '') === new URL(casa).host.replace(/^www\./, '') && !x.search ? x.pathname.replace(/\/$/, '') || '/' : null; } catch { return null; } };
function delMenu(casa: string, v: Vista, m: Ademas): FindingInput[] {
  const out: FindingInput[] = [];
  // Un teléfono, otra web o una dirección con «?» no son páginas de aquí: no se comparan.
  const suyas = (us: string[]) => new Set(us.flatMap((u) => limpia(u, casa) ?? []));
  const [menu, marco] = [suyas(v.menu), suyas(v.marco)];
  const esta = (que: Set<string>, u: string) => { const p = limpia(u, casa); return p !== null && p !== '/' && que.has(p); };
  const de = (s: (n: number) => boolean) => (m.filas ?? []).filter((f) => s(f.statusCode ?? 0) && esta(menu, f.url)).map((f) => f.url).slice(0, 20);
  const [rotas, movidas] = [de((n) => n === 404 || n === 410), de((n) => n === 301 || n === 308)];
  if (rotas.length || movidas.length) out.push(h('web.menu_roto', null, { rotas, movidas }, rotas.length + movidas.length));
  // Solo si lo normal en esa web es que estén: con decenas de servicios, el menú no puede llevarlos todos.
  const fuera = (m.venden ?? []).filter((u) => !esta(marco, u));
  const dentro = (m.venden?.length ?? 0) - fuera.length;
  if (fuera.length && fuera.length <= 2 && dentro >= 4) out.push(h('web.fuera_del_menu', null, { paginas: fuera }, fuera.length));
  return out;
}

/** Cómo está un producto que se agotó. `no_se`: la página no lo deja claro, y no se abre ni se cierra nada. */
export function productoAgotado({ url, html }: PaginaWeb): 'aviso_de_mas' | 'sin_alternativa' | 'bien' | 'no_se' {
  const [estado, aviso] = [existencias(html, url), llevaAviso(html)];
  if (!estado) return 'no_se';
  if (estado === 'hay') return aviso ? 'aviso_de_mas' : 'bien';
  // Un listado también enseña productos agotados. Y si ya no sale en Google, no hace falta.
  return aviso || mirarPagina(html).producto === null || /noindex/i.test(extractPage(html, url).robotsMeta ?? '') ? 'bien' : 'sin_alternativa';
}

/** El mapa y los idiomas: de toda la web. */
function delSitio(casa: string, m: Ademas): FindingInput[] {
  const out: FindingInput[] = [];
  // Si no se abre ninguno, ya lo dice el repaso de SEO.
  if (m.mapa?.vale) for (const u of m.mapa.caidos) out.push(h('web.mapa_roto', u));
  const filas = m.filas ?? [];
  for (const f of sinTraducir(filas, casa, m.venden ?? [])?.abren ?? []) out.push(h('web.sin_traducir', f.url, { faltan: f.faltan }));
  const sueltos = m.mapa?.hreflang === false ? idiomasSueltos(filas, casa) : [];
  if (sueltos.length) out.push(h('web.idiomas_sin_unir', null, { idiomas: sueltos, grupos: paresDeIdioma(filas, m.enlaces ?? [], sueltos) }, sueltos.length));
  return out;
}

export const dominiosDe = (oculto: string | null | undefined): string[] => [...new Set([...(oculto ?? '').matchAll(/@([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase()))];
/** ¿Fallan de verdad? Un visitante que escribe mal su correo también da un error suelto: eso no cuenta. */
export function avisosFallan(e: NonNullable<NonNullable<Salud['correo']>['envios']>): boolean {
  if (!e.mal_30 || !e.ultimo_mal) return false;
  if (e.clase === 'direccion' && e.mal_30 < 3) return false;
  const loUltimo = !e.ultimo_bien || Date.parse(e.ultimo_mal) > Date.parse(e.ultimo_bien);
  return loUltimo || (e.mal_30 >= 3 && e.mal_30 / (e.mal_30 + e.bien_30) >= 0.2);
}
/** Que pasen 30 días sin que nadie escriba no arregla nada: hace falta un aviso que haya salido después del último fallo. */
const avisosResueltos = (e: NonNullable<Salud['correo']>['envios']): boolean => Boolean(e && (!e.ultimo_mal || avisosFallan(e) || (e.ultimo_bien && Date.parse(e.ultimo_bien) > Date.parse(e.ultimo_mal))));
function delCorreo(salud: Salud, mas: Ademas): FindingInput[] {
  const out: FindingInput[] = [];
  const forms = salud.formularios ?? [];
  // Si la prueba llega, o el envío lo lleva otro plugin, no hay de qué sospechar.
  if (forms.length && salud.correo && !salud.correo.plugin_smtp && !salud.correo.sustituido && !mas.correoLlega) out.push(h('web.correo_sin_configurar', null));
  const e = salud.correo?.envios;
  if (e && avisosFallan(e)) out.push(h('web.avisos_fallan', null, { clase: e.clase, bien: e.bien_30, ultimo: e.ultimo_mal }, e.mal_30));
  const suyo = (kind: string, f: FormularioWeb, de: string, ev: Record<string, unknown>) => out.push({ ...h(kind, null, { formulario: f.nombre, plugin: f.plugin, ...ev }), dedupeKey: `${kind}:${de}`.slice(0, 500) });
  for (const f of forms) {
    // Uno que no está en ninguna página no lo rellena nadie.
    if (f.destino === 'vacio' && f.paginas?.length) suyo('web.formulario_sin_destino', f, `${f.plugin}:${f.id}`, {});
    for (const d of dominiosDe(f.destino_oculto)) if (mas.destinos?.get(d) === false && f.destino !== 'no_avisa') suyo('web.destino_no_recibe', f, `${f.plugin}:${f.id}:${d}`, { dominio: d });
  }
  return out;
}

export function diagnosticar(paginas: PaginaWeb[], salud: Salud | null, hoy: Date, mas: Ademas = {}): FindingInput[] {
  const out: FindingInput[] = [];
  if (!paginas.length && !salud) return out;
  // El cartel de WooCommerce tapa la página de verdad: lo que se viera en él no es un fallo suyo.
  const cerradas = paginas.filter((p) => esCartel(p.html));
  // Con la dirección de una de ellas: la próxima vez se vuelve a abrir esa, y solo así se sabe si ya está abierta.
  if (cerradas.length) out.push(h('web.tienda_cerrada', cerradas[0].url));
  const vistas = paginas.filter((p) => !cerradas.includes(p)).map((p) => ({ ...p, v: mirarPagina(p.html) }));
  // Se cuenta con las páginas de siempre: las del turno y las añadidas por sus visitas cambian cada semana.
  const muestra = vistas.filter((x, i) => !i || !mas.muestra || mas.muestra.has(x.url));
  // Lo que se repite en todas sale de la cabecera o el pie: es un solo arreglo, en la plantilla.
  const deTodas = new Set<string>();
  if (muestra.length >= 3) for (const t of muestra[0].v.telefonos) if (muestra.every((x) => x.v.telefonos.some((y) => cifras(y) === cifras(t)))) deTodas.add(cifras(t));
  if (deTodas.size) out.push(h('web.telefono_sin_enlace', null, { telefonos: vistas[0].v.telefonos.filter((t) => deTodas.has(cifras(t))), plantilla: true }));
  // Una web hecha de artículos no tiene servicios que contratar: tampoco se le pide a su portada.
  const esBlog = muestra.filter((x) => x.v.articulo).length * 2 >= muestra.length;
  for (const { url, vende, html, v } of vistas) {
    if (v.codigoForm && !v.articulo) out.push(h('web.formulario_roto', url, { codigo: v.codigoForm }));
    // Con cuatro palabras, la página se pinta después y no se sabe.
    else if (esPaginaContacto(url) && !v.algunaVia && v.palabras >= 20) out.push(h('web.contacto_vacio', url));
    if (DE_SERVICIO.test(new URL(url).pathname) && !v.articulo && v.producto === null && !tipoDatos(html, 'Service') && !tipoDatos(html, 'Product')) out.push(h('web.servicio_sin_datos', url));
    if (v.producto !== null && v.precio && !tipoDatos(html, 'Product(Group)?')) out.push(h('web.producto_sin_datos', url));
    const q = (mas.preguntas ?? []).find((x) => x.url === url);
    if (q && v.producto === null && v.categoria === null && v.bloques.filter((b) => b.tipo === 'p' && b.texto.split(' ').length >= 15).length >= 3 && !yaResponde(v.bloques, q.busqueda)) out.push({ ...h('web.pregunta_sin_respuesta', url, { impresiones: q.impresiones, posicion: q.posicion }), query: q.busqueda.slice(0, 200) });
    const tel = v.telefonos.filter((t) => !deTodas.has(cifras(t)));
    if (tel.length) out.push(h('web.telefono_sin_enlace', url, { telefonos: tel.slice(0, 5) }));
    if (vende && !esBlog && !v.articulo && !v.contacto && !v.codigoForm) out.push(h('web.sin_llamada', url));
    if (mas.visitados?.has(url) && !esBlog && v.articulo && !v.codigoForm && tardaEnInvitar(v)) out.push(h('web.articulo_sin_llamada', url, { clics: mas.visitados.get(url) }, mas.visitados.get(url)));
    if (v.imagenTarde) out.push(h('web.imagen_principal_tarde', url, { imagen: v.imagenTarde }));
    if (v.producto !== null && v.producto < 40) out.push(h('web.producto_sin_texto', url, {}, v.producto));
    if (v.categoria !== null && v.categoria < 20) out.push(h('web.categoria_sin_texto', url, {}, v.categoria));
    if (v.relleno) out.push(h('web.texto_de_relleno', url, { texto: v.relleno }));
  }
  const portada = cerradas.includes(paginas[0]) ? undefined : vistas[0]?.v;
  if (portada) {
    const nombres = Math.min(...muestra.map((x) => x.v.sinNombre));
    if (muestra.length >= 3 && nombres > 0) out.push(h('web.boton_sin_nombre', null, { plantilla: true }, nombres));
    for (const { url, v } of vistas) if (v.sinNombre > (muestra.length >= 3 ? nombres : 0)) out.push(h('web.boton_sin_nombre', url, {}, v.sinNombre - (muestra.length >= 3 ? nombres : 0)));
    if (portada.zoom) out.push(h('web.zoom_bloqueado', null));
    if (!portada.privacidad && muestra.every((x) => !x.v.privacidad)) out.push(h('web.sin_textos_legales', null));
    else if (muestra.every((x) => !x.v.legal)) out.push(h('web.sin_aviso_legal', null));
    if (muestra.every((x) => !x.v.mide)) out.push(h('web.sin_medicion', null));
    else if (muestra.every((x) => !x.v.permiso) && !salud?.cookies?.plugin && mas.permiso !== true && mas.permiso !== null) out.push(h('web.medir_sin_permiso', null));
    out.push(...delMenu(vistas[0].url, portada, mas), ...delSitio(vistas[0].url, mas));
    // Con pocas páginas nadie se pierde.
    const interiores = muestra.slice(1).filter((x) => !x.v.articulo);
    if ((mas.filas ?? []).filter((f) => f.statusCode === 200).length >= 15 && interiores.length >= 3 && muestra.every((x) => !x.v.migas)) out.push(h('web.sin_migas', null, { pagina: interiores[0].url }));
    if (mas.contactos === false) out.push(h('web.contactos_sin_medir', null));
    // Solo donde el teléfono es la forma de contactar: sale en media web o más. Una tienda o un blog no lo necesitan.
    const suyos = muestra.map((x) => new Set([...llamables(x.html), ...visiblesDe(x.html)]));
    const numero = [...new Set(suyos.flatMap((s) => [...s]))].find((t) => suyos.filter((s) => s.has(t)).length * 2 >= muestra.length);
    if (numero && muestra.length >= 3 && !esBlog && muestra.every((x) => x.v.producto === null && x.v.categoria === null && !flota(x.html))) out.push(h('web.sin_boton_contacto', null, { telefono: numero }));
    // En enero aún es normal ver el año anterior.
    if (portada.anio && portada.anio < hoy.getUTCFullYear() - (hoy.getUTCMonth() === 0 ? 1 : 0)) out.push(h('web.anio_antiguo', null, { anio: portada.anio }));
  }
  if (salud) {
    if (salud.wp?.disponible) out.push(h('web.wordpress_antiguo', null, { tiene: salud.wp.version, hay: salud.wp.disponible }));
    const php = phpSinArreglos(salud.php, hoy);
    if (php) out.push(h('web.php_antiguo', null, { ...php, detalle: `Lleva PHP ${php.tiene}, sin arreglos desde el ${php.desde.split('-').reverse().join('/')}` }));
    const viejos = (salud.plugins ?? []).filter((p) => p.activo !== false && p.disponible);
    if (viejos.length) out.push(h('web.plugins_antiguos', null, { plugins: viejos.slice(0, 30).map((p) => ({ archivo: p.archivo, nombre: p.nombre, tiene: p.version, hay: p.disponible })) }, viejos.length));
    if (salud.copias && !salud.copias.plugin) out.push(h('web.sin_copias', null));
    if (salud.depuracion_visible) out.push(h('web.errores_a_la_vista', null));
    if (Number(salud.tareas_atrasadas) > 5) out.push(h('web.tareas_atrasadas', null, {}, Number(salud.tareas_atrasadas)));
    out.push(...delCorreo(salud, mas));
  }
  return out;
}
/** Último día con arreglos de seguridad de cada PHP (php.net, leído el 2 ene 2027). La 8.2 ya no sale entre las que tienen soporte. */
const FIN_PHP: Record<string, string> = { '7.0': '2019-01-10', '7.1': '2019-12-01', '7.2': '2020-11-30', '7.3': '2021-12-06', '7.4': '2022-11-28', '8.0': '2023-11-26', '8.1': '2025-12-31', '8.2': '2026-12-31', '8.3': '2027-12-31', '8.4': '2028-12-31', '8.5': '2029-12-31' };
/** Con 90 días de margen: cambiar de PHP hay que prepararlo. Una versión que no está en la lista no se juzga. */
export function phpSinArreglos(version: string | undefined, hoy: Date): { tiene: string; desde: string } | null {
  const rama = /^(\d+\.\d+)/.exec(version ?? '')?.[1] ?? '';
  const fin = rama.startsWith('5.') ? '2018-12-31' : FIN_PHP[rama];
  return fin && hoy.getTime() - Date.parse(fin) > 90 * 86_400_000 ? { tiene: rama, desde: fin } : null;
}
/** Los tipos que esta pasada ha podido mirar: solo esos se dan por resueltos si ya no salen. */
const DE_SALUD: Record<string, (s: Salud) => boolean> = {
  'web.php_antiguo': (s) => Boolean(s.php), 'web.wordpress_antiguo': (s) => Boolean(s.wp), 'web.plugins_antiguos': (s) => Array.isArray(s.plugins), 'web.plugin_con_fallo': (s) => Array.isArray(s.plugins), 'web.sin_copias': (s) => Boolean(s.copias),
  'web.errores_a_la_vista': (s) => s.depuracion_visible !== undefined, 'web.tareas_atrasadas': (s) => s.tareas_atrasadas !== undefined, 'web.correo_sin_configurar': (s) => Boolean(s.formularios && s.correo),
  'web.avisos_fallan': (s) => avisosResueltos(s.correo?.envios), 'web.formulario_sin_destino': (s) => Boolean(s.formularios?.every((f) => f.destino)), 'web.destino_no_recibe': (s) => Boolean(s.formularios)
};
/** Salen de lo que cuenta el plugin, no de abrir páginas. */
export const DEL_PLUGIN: ReadonlySet<string> = new Set(Object.keys(DE_SALUD));
export const mirados = (hayPaginas: boolean, salud: Salud | null): string[] => TIPOS.filter((t) => (t.area === 'mantenimiento' ? Boolean(salud && DE_SALUD[t.kind]?.(salud)) : hayPaginas)).map((t) => t.kind);
