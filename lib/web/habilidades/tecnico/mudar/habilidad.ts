import 'server-only';

import { extractPage } from '@/lib/core/crawl-extract';
import { abrir, abrirTextos, comoEnlace, direccion, filas, listaWeb, mismoDominio, ruta, txt, web } from '@/lib/web/habilidades/comun';
import type { Peticion, Plan, Receta, Vista } from '@/lib/web/habilidades/tipos';
import { resolver } from '@/lib/web/runs/protocolo';
import { mismaUrl } from '@/lib/web/runs/rules';

/** Más páginas que estas no se abren: a las demás les basta la redirección. */
const MAX_DESDE = 20;
/** La medición de contactos y los anuncios suelen reconocerlas por su dirección. */
const GRACIAS = /gracias|gracies|thank/i;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Con «?color=rojo» o «#precio» detrás sigue siendo la misma página. */
const lleva = (enlace: string, a: string) => mismaUrl(enlace.replace(/[?#].*$/, ''), a);
const enlacesA = (html: string, pagina: string, vieja: string) => extractPage(html, pagina).links.filter((l) => lleva(l.url, vieja)).length;
/** La misma dirección con otro final. */
export const conOtroFinal = (url: string, slug: string): string => {
  const u = new URL(url);
  const barra = u.pathname.endsWith('/') ? '/' : '';
  return `${u.origin}${u.pathname.replace(/\/+$/, '').replace(/[^/]+$/, '')}${slug}${barra}`;
};

export const mudar: Receta = {
  key: 'mudar',
  area: 'tecnico',
  version: 1,
  fase: 'en_prueba',
  piensa: 'codigo',
  accion: 'Cambiar la dirección',
  necesita: ['contenido.mudar', 'redireccion.crear'],
  antes: true,
  sigueViva: false,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url)) && txt(p.slug)).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Dirección nueva', datos: { slug: txt(p.slug, 200), desde: listaWeb(p.desde) } })),
  planificar: async (ctx, e) => {
    const manual = (motivo: string): Plan => ({ tipo: 'manual', motivo });
    const slug = String(e.datos.slug);
    const u = new URL(e.url);
    if (!SLUG.test(slug)) return manual('La dirección nueva solo puede llevar minúsculas sin tildes, números y guiones.');
    if (ruta(e.url) === '/') return manual('La dirección de la portada no se cambia.');
    if (u.search || /\.[a-z0-9]{2,5}$/i.test(u.pathname)) return manual('Esa dirección lleva parámetros o una extensión: cámbiala a mano en WordPress.');
    if (GRACIAS.test(u.pathname)) return manual('Parece una página de gracias: la medición de contactos puede depender de su dirección. Mejor déjala como está.');
    const a = await abrir(ctx, e.url);
    if ('plan' in a) return a.plan;
    const p = a.pagina;
    const nueva = conOtroFinal(p.url, slug);
    if (mismaUrl(p.url, nueva)) return { tipo: 'ya', motivo: 'Ya tiene esa dirección.' };
    if (!p.campos_hash) return manual('El plugin de esta web está sin actualizar.');
    const v = await ctx.estado(e.url);
    if (v.status !== 200 || !mismaUrl(v.finalUrl, p.url)) return manual('Su dirección de ahora no se abre bien: hay que arreglar eso antes.');
    const [otra] = await resolver(ctx.http, ctx.sitio, [nueva]);
    const n = await ctx.estado(nueva);
    if (otra?.objeto || (n.status === 200 && mismaUrl(n.finalUrl, nueva))) return manual(`${ruta(nueva)} ya la usa otra página. Pide otra en Contenidos → Páginas.`);

    const peticiones: Peticion[] = [{ objeto: p.objeto, ops: [{ op: 'contenido.mudar', slug, hash: p.campos_hash }] }];
    const vista: Vista[] = [{ etiqueta: 'Dirección nueva', antes: ruta(p.url), despues: ruta(nueva), contexto: p.titulo }, { etiqueta: 'La dirección antigua', antes: null, despues: 'Seguirá funcionando: lleva sola a la nueva.' }];
    const quedan: Record<string, number> = {};
    const aparte: string[] = [];
    const desde = (e.datos.desde as string[]).filter((x) => mismoDominio(x, p.url));
    for (const url of desde.slice(0, MAX_DESDE)) {
      const b = await abrirTextos(ctx, url);
      if ('plan' in b || b.html === null) { aparte.push(ruta(url)); continue; }
      if (peticiones.some((x) => x.ops[0].op === 'enlace.editar' && x.objeto?.tipo === b.pagina.objeto.tipo && x.objeto.id === b.pagina.objeto.id)) continue;
      const suyos = b.pagina.enlaces.filter((l) => { const x = direccion(l.url, b.pagina.url); return x && lleva(x, p.url); }).slice(0, 50);
      const hay = enlacesA(b.html, url, p.url);
      if (!suyos.length) { if (hay) aparte.push(ruta(url)); continue; }
      if (!mismaUrl(url, p.url)) quedan[url] = Math.max(0, hay - suyos.length);
      peticiones.push({ objeto: b.pagina.objeto, busca: true, ops: suyos.map((l) => { const x = new URL(l.url, b.pagina.url); return { op: 'enlace.editar', ref: l.ref, hash: l.hash, url: `${comoEnlace(ctx, nueva)}${x.search}${x.hash}` }; }) });
      vista.push({ etiqueta: `Enlaces corregidos en ${ruta(url)}`, url, antes: null, despues: suyos.map((l) => l.texto.trim() || 'Enlace sin texto (imagen o icono)').join(' · ') });
    }
    const canon = p.meta.guardado?.canonical;
    const sinTocar = aparte.length + Math.max(0, desde.length - MAX_DESDE);
    const avisos = [
      canon && mismaUrl(canon, p.url) && 'La página tiene puesta a mano su dirección principal (canonical): cámbiala después en WordPress, en su plugin de SEO.',
      sinTocar && `${sinTocar === 1 ? 'Una página seguirá' : `${sinTocar} páginas seguirán`} enlazando a la antigua. La redirección lo cubre.`
    ].filter(Boolean);
    return { tipo: 'cambiar', peticiones, vista, dudoso: avisos.join(' ') || null, espera: { muda: { de: p.url, a: nueva }, quedan, tambien: [nueva, ...Object.keys(quedan)] } };
  },
  sigueTocando: async (ctx, url, espera) => {
    const { a } = espera.muda as { a: string };
    const { status, finalUrl } = await ctx.estado(url);
    if (status === 200 && mismaUrl(finalUrl, a)) return { hecho: true, motivo: 'Ya lleva a la dirección nueva: no hacía falta tocarla.' };
    if (status === 200 && mismaUrl(finalUrl, url)) return null;
    return { hecho: false, motivo: 'La página ha cambiado desde que se preparó. No se ha tocado nada.' };
  },
  comprobar: (p, espera, url) => {
    const { de, a } = espera.muda as { de: string; a: string };
    if (mismaUrl(url, de)) return p.status === 200 && mismaUrl(p.finalUrl, a) ? null : 'La dirección antigua todavía no lleva a la nueva.';
    if (mismaUrl(url, a)) return p.status === 200 && mismaUrl(p.finalUrl, a) ? null : 'La dirección nueva no se abre.';
    if (p.status !== 200 || !p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    return enlacesA(p.html, url, de) > ((espera.quedan as Record<string, number>)[url] ?? 0) ? 'Un enlace sigue llevando a la dirección antigua.' : null;
  }
};
