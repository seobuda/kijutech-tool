import 'server-only';

import { abrirTextos, filas, ruta, txt, web } from '@/lib/web/habilidades/comun';
import { alFinal, SIN_SITIO, ultimoTexto } from '@/lib/web/habilidades/comun/propuestas';
import { seLee } from '@/lib/web/habilidades/comun/vista';
import { elegir, leerResenas, type Resena } from '@/lib/web/habilidades/resenas/bloque/elegir';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { plano } from '@/lib/web/runs/rules';

/** Con una selección hay que decir que lo es. En otro idioma va sin título: no se adivina. */
const TITULOS: Record<string, { titulo: string; texto: string }> = {
  es: { titulo: 'Lo que dicen nuestros clientes', texto: 'Una selección de las reseñas que nos han dejado.' },
  ca: { titulo: 'El que diuen els nostres clients', texto: 'Una selecció de les ressenyes que ens han deixat.' },
  en: { titulo: 'What our clients say', texto: 'A selection of the reviews we have received.' }
};
function origen(r: Resena, idioma: string): string {
  const fecha = new Intl.DateTimeFormat(Object.hasOwn(TITULOS, idioma) ? idioma : 'es', { month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' }).format(new Date(r.fecha));
  const host = r.url && URL.canParse(r.url) ? new URL(r.url).hostname.replace(/^www\./, '') : '';
  const sitio = /(^|\.)(google\.[a-z.]+|goo\.gl|g\.page)$/.test(host) ? 'Google' : host;
  return [sitio, fecha].filter(Boolean).join(', ').slice(0, 100);
}
/** Lo único que se puede pedir sin cambiar lo que dijo nadie: a quién se pone o a quién se quita. */
function segunNota(rs: Resena[], nota: string | null): { rs: Resena[]; entendida: boolean } {
  if (!nota) return { rs, entendida: true };
  const dicha = ` ${plano(nota).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const nombradas = new Set(rs.filter((r) => dicha.includes(` ${plano(r.autor).split(/[^\p{L}\p{N}]+/u)[0]} `)));
  if (!nombradas.size) return { rs, entendida: false };
  return { rs: rs.filter((r) => nombradas.has(r) !== /\b(quita|quitar|sin|no|menos|fuera)\b/.test(dicha)), entendida: true };
}

export const bloque: Receta = {
  key: 'bloque',
  area: 'resenas',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner reseñas reales',
  necesita: ['seccion.insertar'],
  antes: true, aspecto: true,
  sigueViva: true,
  entradas: (i) => {
    const resenas = leerResenas(i.resenas);
    return filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Reseñas de clientes', datos: { resenas } }));
  },
  planificar: async (ctx, e) => {
    const todas = leerResenas(e.datos.resenas);
    if (!todas.length) return { tipo: 'omitir', motivo: 'No hay reseñas de 4 o 5 estrellas con nombre y fecha.' };
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const { pagina: p, html } = a;
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver si ya tiene reseñas.' };
    const tras = ultimoTexto(p);
    if (!tras) return { tipo: 'manual', motivo: SIN_SITIO };
    const { rs, entendida } = segunNota(todas, ctx.nota);
    const candidatas = elegir(rs, `${p.h1 ?? ''} ${p.titulo.split(/ [|–—-] /)[0]}`, ruta(e.url) === '/');
    if (!candidatas.length) return { tipo: 'omitir', motivo: 'Ninguna reseña que valga habla del tema de esta página.' };
    if (candidatas.some((r) => seLee(html, r.texto))) return { tipo: 'ya', motivo: 'La página ya enseña esas reseñas.' };
    const idioma = /<html[^>]*\slang=["']?([a-z]{2})/i.exec(html)?.[1].toLowerCase() ?? 'es';
    const elementos = candidatas.map((r) => ({ texto: r.texto, autor: r.autor, origen: origen(r, idioma) }));
    return {
      tipo: 'cambiar',
      peticiones: [alFinal(p, tras, { tipo: 'resenas', ...(Object.hasOwn(TITULOS, idioma) ? TITULOS[idioma] : {}), elementos })],
      vista: [...(Object.hasOwn(TITULOS, idioma) ? [{ etiqueta: 'Título de la sección', antes: null, despues: `${TITULOS[idioma].titulo}\n${TITULOS[idioma].texto}` }] : []), ...candidatas.map((r, i) => ({ etiqueta: `Reseña de ${r.autor}`, antes: null, despues: r.texto, contexto: `${r.nota} estrellas. ${elementos[i].origen}.${r.texto.includes('…') && !todas.some((x) => x.texto === r.texto) ? ' Recortada por frases enteras.' : ''}` }))],
      dudoso: entendida ? null : 'Brain solo puede poner o quitar reseñas si le dices el nombre de quien la escribió.',
      espera: { textos: elementos.flatMap((x) => [x.texto, x.autor]) }
    };
  },
  sigueTocando: async (ctx, url, espera) => {
    const html = await ctx.publica(url);
    return html !== null && (espera.textos as string[]).every((t) => seLee(html, t)) ? { hecho: true, motivo: 'La página ya enseña esas reseñas.' } : null;
  },
  comprobar: (p, espera) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    return (espera.textos as string[]).every((t) => seLee(p.html!, t)) ? null : 'Alguna reseña no se ve entera en la página.';
  }
};
