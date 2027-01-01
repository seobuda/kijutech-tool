import 'server-only';

import { txt, web } from '@/lib/web/habilidades/comun';
import { cifras, flota, llamables, telefonosDe, visiblesDe, whatsappDe } from '@/lib/web/habilidades/comun/telefonos';
import { enlacesVistos } from '@/lib/web/habilidades/comun/vista';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { esPaginaContacto } from '@/lib/web/diagnostico/reglas';
import { llamar } from '@/lib/web/runs/protocolo';

const numerosDe = (html: string) => [...new Set([...llamables(html), ...visiblesDe(html)])];
const ESPANOL = /^[6789]\d{8}$/;
/** Lo que muchas webs ya tienen en esa esquina. */
const ESQUINA = /et_pb_scroll_top|(?:scroll|back|go)-?(?:to-?)?top|recaptcha\/(?:api|enterprise)\.js\?[^"']*render=(?!explicit)/i;

export const boton_contacto: Receta = {
  key: 'boton_contacto',
  area: 'conversion',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner el botón de contacto',
  necesita: ['boton_fijo'],
  antes: true, aspecto: true,
  alcance: 'web',
  sigueViva: true,
  siNoSeVe: 'quitar',
  entradas: (i) => (web(txt(i.url)) ? [{ url: txt(i.url), clave: 'boton_contacto', etiqueta: 'Botón de contacto', datos: { telefono: cifras(txt(i.telefono, 30)), whatsapp: cifras(txt(i.whatsapp, 30)) } }] : []),
  planificar: async (ctx, e) => {
    const { boton_fijo: hay } = await llamar<{ boton_fijo?: { activo: boolean; hash: string } }>(ctx.http, ctx.sitio, '/ajustes', {});
    if (!hay) return { tipo: 'manual', motivo: 'El plugin de esa web todavía no sabe poner el botón.' };
    if (hay.activo) return { tipo: 'ya', motivo: 'El botón de contacto ya estaba puesto.' };
    const html = await ctx.publica(e.url);
    if (!html) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página.' };
    if (flota(html)) return { tipo: 'ya', motivo: 'La web ya tiene un botón o un chat flotando.' };
    const pedido = { telefono: String(e.datos.telefono ?? ''), whatsapp: String(e.datos.whatsapp ?? '') };
    if ((pedido.telefono && !ESPANOL.test(pedido.telefono)) || (pedido.whatsapp && !ESPANOL.test(pedido.whatsapp))) return { tipo: 'manual', motivo: 'Ese número no es un teléfono de España.' };
    const ficha = telefonosDe(`${ctx.conocido} ${ctx.nota ?? ''}`);
    const leidas = [html];
    let enWeb = numerosDe(html);
    // Con ficha, tiene que ser el suyo. Sin ella, solo si no hay duda.
    const suyo = (xs: string[]) => xs.find((t) => ficha.has(t)) ?? (!ficha.size && xs.length === 1 ? xs[0] : null);
    const enPortada = enWeb.length ? null : suyo(whatsappDe(html));
    // Muchas webs solo lo ponen en la página de contacto.
    const contacto = enWeb.length || enPortada || pedido.telefono || pedido.whatsapp ? null : (await ctx.publicadas()).find((p) => esPaginaContacto(p.url));
    if (contacto) { leidas.push((await ctx.publica(contacto.url)) ?? ''); enWeb = numerosDe(leidas[1]); }
    const telefono = pedido.whatsapp ? null : pedido.telefono || suyo(enWeb);
    const whatsapp = pedido.whatsapp || (telefono || enWeb.length ? null : (enPortada ?? suyo(whatsappDe(leidas.join(' ')))));
    const n = telefono ?? whatsapp;
    if (!n) return { tipo: 'manual', motivo: enWeb.length ? 'No está claro a qué teléfono tiene que llamar: ponlo en la ficha del cliente.' : `${contacto ? 'Ni en la portada ni en la página de contacto se ve' : 'En la portada no se ve'} un teléfono o un WhatsApp: pon primero el del negocio.` };
    const url = telefono ? `tel:+34${n}` : `https://wa.me/34${n}`;
    const texto = telefono ? 'Llamar' : 'WhatsApp';
    return {
      tipo: 'cambiar',
      peticiones: [{ objeto: null, ops: [{ op: 'boton_fijo', hash: hay.hash, activo: true, texto, url, ambito: 'movil' }] }],
      vista: [{ etiqueta: 'En el móvil, abajo a la derecha', antes: null, despues: texto, alPie: true, contexto: `Al pulsarlo ${telefono ? 'llama al' : 'abre WhatsApp con el'} +34 ${n.replace(/(\d{3})(?=\d)/g, '$1 ')}` }],
      dudoso: ESQUINA.test(html) ? 'La web ya puede tener algo en esa esquina, como la flecha de subir. Mira en el móvil que no se tapen.' : null,
      espera: { url }
    };
  },
  comprobar: (p, espera, url) => {
    const suyo = /<a\b[^>]*\bclass="[^"]*\bkiju-boton-fijo\b[^>]*>/i.exec(p.html ?? '')?.[0];
    return suyo && enlacesVistos(`${suyo}x</a>`, url).some((l) => l.href === espera.url) ? null : 'El botón de contacto no sale en la página.';
  }
};
