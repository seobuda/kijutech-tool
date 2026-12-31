import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, filas, norm, ruta, textoDe, txt, web } from '@/lib/web/habilidades/comun';
import type { Plan, Receta } from '@/lib/web/habilidades/tipos';
import { mismaUrl } from '@/lib/web/runs/rules';

/** Palabras sueltas de la dirección. Ante la duda, decide una persona: abrir a Google lo que no toca no se arregla en un día. */
const PRIVADA = /(^|[/_-])(gracias|gracies|thanks?|thankyou|carrito|cistella|cart|checkout|pago|pagament|pedidos?|order|orders|cuenta|compte|account|login|acceder|register|intranet|privacidad|privacitat|privacy|cookies?|galetes|condiciones|condicions|terminos|terms|resultados|resultats|buscar|buscador|search|busqueda|pruebas?|proves|tests?|testing|demo|staging|borrador|draft|ejemplo|sample|hola-mundo|hello-world|lorem)([/_.-]|$)|(^|\/)([a-z]+-)?legal\/?$|\/(wp-|page\/|author\/|tag\/|feed)/;
const TITULO_PRIVADO = /\b(gracias|gracies|thank you|carrito|finalizar compra|mi cuenta|aviso legal|politica de|terminos y|condiciones (de|generales)|resultados de|pagina de (prueba|ejemplo)|prueba|test|lorem)\b/;
const SERVICIO = 'Parece una página de compra, de cuenta, legal o de pruebas: Brain no la abre a Google.';
const MIN_PALABRAS = 80;
const oculta = (html: string, url: string) => /noindex|none/i.test(extractPage(html, url).robotsMeta ?? '');

export const indexacion: Receta = {
  key: 'indexacion',
  area: 'tecnico',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Dejar que salgan en Google',
  necesita: ['meta'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Página oculta a Google', datos: {} })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    if (PRIVADA.test(norm(ruta(e.url))) || new URL(e.url).search) return { tipo: 'omitir', motivo: SERVICIO };
    const v = await ctx.estado(e.url);
    if (!v.status) return manual('Brain no ha podido abrir la página.');
    if (v.status >= 300 && v.status < 400) return manual('Su redirección da vueltas y no llega a ninguna página.');
    if (v.status !== 200) return manual(`Da un error ${v.status}: decide si se recupera o se lleva a otra página.`);
    if (!mismaUrl(v.finalUrl, e.url)) return { tipo: 'ya', motivo: `Ahora lleva a ${ruta(v.finalUrl)}.` };
    const html = await ctx.publica(e.url);
    if (!html) return manual('Brain no ha podido abrir la página.');
    if (/post-password-form/i.test(html)) return { tipo: 'omitir', motivo: 'Pide contraseña: está oculta a propósito.' };
    if (!oculta(html, e.url)) return manual('Se abre y no lleva «noindex». Le pueden faltar enlaces desde otras páginas.');
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const texto = norm(textoDe(p));
    if (TITULO_PRIVADO.test(norm(`${p.titulo} ${p.h1 ?? ''}`)) || texto.includes('lorem ipsum') || /\b(gracias|gracies) por (contactar|escribir|tu|su|el|la|confiar)/.test(texto.slice(0, 300))) return { tipo: 'omitir', motivo: SERVICIO };
    // Lo que no está puesto en la propia página (toda la web, un tipo de página, el tema) es una decisión más grande.
    if (p.meta.guardado?.noindex !== true) return manual('El «noindex» no está en esta página: lo pone un ajuste general, el tema u otro plugin. Míralo en Ajustes → Lectura y en el plugin de SEO.');
    const palabras = extractPage(html, e.url).wordCount;
    if (palabras < MIN_PALABRAS) return manual('Está casi vacía: complétala antes de enseñarla en Google.');
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: [{ op: 'meta', hash: p.meta.hash, noindex: false }] }],
      vista: [{ etiqueta: 'En Google', antes: 'Oculta', despues: 'Puede salir', contexto: `${p.titulo}: ${palabras} palabras` }],
      dudoso: 'Alguien la ocultó. Confirma que no fue a propósito.',
      espera: {}
    };
  },
  comprobar: (p) => (!p.html ? 'Brain no ha podido abrir la página para comprobarlo.' : oculta(p.html, p.finalUrl) ? 'La página sigue oculta a Google.' : null)
};
