import 'server-only';

import { abrirTextos, filas, txt, web } from '@/lib/web/habilidades/comun';
import { destinoDe } from '@/lib/web/habilidades/comun/destino';
import { telefonosDe } from '@/lib/web/habilidades/comun/telefonos';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { botonesMuertos } from '@/lib/core/botones';
import { decodificar, mismaUrl, plano } from '@/lib/web/runs/rules';

const clave = (href: string, texto: string) => `${href.trim()}|${plano(decodificar(texto)).replace(/\s+/g, ' ').trim()}`;
/** Con otra cosa escrita en el botón («Ver precios») no se adivina: lo dice una persona. */
const DE_CONTACTO = /\b(contact|informacion|informa|presupuest|reserv|cita|apunt|pide|solicit|llam|escrib|inscri|matricul|prueba|pressupost|truca|demana)/;
const YA = 'Todos los botones de la página llevan a algún sitio.';
export const botones: Receta = {
  key: 'botones',
  area: 'conversion',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Arreglar los botones que no llevan a nada',
  necesita: ['enlace.editar'],
  antes: true,
  sigueViva: true,
  entradas: (i) => filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Botones que no llevan a nada', datos: {} })),
  planificar: async (ctx, e) => {
    const a = await abrirTextos(ctx, e.url);
    if ('plan' in a) return a.plan;
    const { pagina: p, html } = a;
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página: mira si la web funciona y vuelve a pedirlo.' };
    const malos = new Map(botonesMuertos(html).map((b) => [clave(b.href, b.texto), b]));
    if (!malos.size) return { tipo: 'ya', motivo: YA };
    const suyos = p.enlaces.flatMap((l) => { const b = malos.get(clave(l.url, l.texto)); return b ? [{ l, b }] : []; }).slice(0, 20);
    const nombre = (x: { texto: string }) => `«${x.texto.slice(0, 40)}»`;
    if (!suyos.length) return { tipo: 'manual', motivo: `El botón ${nombre([...malos.values()][0])} está en el menú, el pie, una plantilla o un módulo sin dirección. Cámbialo en WordPress.` };
    // Si Brain preguntó por un botón, la respuesta es para ese. Si no preguntó nada, la persona está corrigiendo todos.
    const corrige = Boolean(ctx.nota && ctx.previa?.urls && !ctx.previa.pregunta);
    const contacto = await destinoDe({ ...ctx, nota: null }, e.url, html);
    const pedido = ctx.nota ? await destinoDe(ctx, e.url, html) : null;
    const [numero] = telefonosDe(`${ctx.nota ?? ''} ${ctx.conocido}`);
    const van = suyos.map(({ l, b }) => {
      if (b.bueno) return { l, b, url: b.bueno, que: 'al apartado de esta página' };
      if (/^tel:/i.test(b.href)) return { l, b, url: numero ? `tel:+34${numero}` : null, que: 'una llamada de teléfono' };
      // En la propia página de contacto, el botón se recargaría a sí mismo.
      const a = DE_CONTACTO.test(plano(b.texto)) ? (corrige ? pedido ?? contacto : contacto ?? pedido) : pedido;
      const vale = a && (/^(tel:|https:\/\/(wa\.me|api\.whats))/.test(a.url) || !mismaUrl(new URL(a.url, ctx.origen).toString(), e.url));
      return { l, b, url: vale ? a.url : null, que: a?.que ?? '' };
    });
    const [bien, falta] = [van.filter((x) => x.url), van.filter((x) => !x.url)];
    const pide = falta[0] ? `El botón ${nombre(falta[0].b)} no lleva a nada. Escribe ${/^tel:/i.test(falta[0].b.href) ? 'a qué teléfono debe llamar' : 'a qué página debe llevar'}.` : null;
    if (!bien.length) return { tipo: 'manual', elige: true, motivo: pide! };
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: p.objeto, ops: bien.map((x) => ({ op: 'enlace.editar', ref: x.l.ref, hash: x.l.hash, url: x.url! })) }],
      vista: bien.map((x) => ({ etiqueta: `Botón ${nombre(x.b)}`, antes: x.b.href ? `${x.b.href}: no existe` : 'No lleva a ningún sitio', despues: x.url!, contexto: `Ahora lleva ${/^al /.test(x.que) ? '' : 'a '}${x.que}` })),
      dudoso: pide,
      espera: { quedan: malos.size - new Set(bien.map((x) => clave(x.b.href, x.b.texto))).size, urls: [...new Set(bien.map((x) => x.url!))], pregunta: Boolean(pide) }
    };
  },
  sigueTocando: async (ctx, url) => { const html = await ctx.publica(url); return html !== null && !botonesMuertos(html).length ? { hecho: true, motivo: YA } : null; },
  comprobar: (p, espera) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    return new Set(botonesMuertos(p.html).map((b) => clave(b.href, b.texto))).size > Number(espera.quedan) ? 'Un botón sigue sin llevar a ningún sitio. Vacía la caché en WordPress.' : null;
  }
};
