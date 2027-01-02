import 'server-only';

// Módulo Web · a dónde lleva un botón de contacto.
import { comoEnlace, pedidaEn } from '@/lib/web/habilidades/comun';
import { telefonosDe } from '@/lib/web/habilidades/comun/telefonos';
import { enlacesVistos } from '@/lib/web/habilidades/comun/vista';
import type { Ctx } from '@/lib/web/habilidades/tipos';
import { mismaUrl, plano } from '@/lib/web/runs/rules';

export type Destino = { url: string; que: string };
const CONTACTO = /^(contacto|contacta|contactar|contactanos|contacte|contact|contact-us|pide-cita|pedir-cita|presupuesto|pide-presupuesto|pedir-presupuesto|solicitar-presupuesto|solicita-presupuesto|demana-pressupost)$/;
const partes = (u: string) => { const [a, ...r] = plano(decodeURIComponent(new URL(u).pathname)).split('/').filter(Boolean); return /^[a-z]{2}$/.test(a ?? '') ? { idioma: a, resto: r } : { idioma: '', resto: a ? [a, ...r] : [] }; };
export const esContacto = (u: string) => { const { resto } = partes(u); return resto.length === 1 && CONTACTO.test(resto[0]); };
/** A dónde se invita a ir: lo que diga la persona, la página de contacto, el teléfono de la ficha o el WhatsApp que ya usa la web. */
export async function destinoDe(ctx: Ctx, url: string, html: string): Promise<Destino | null> {
  const nota = ctx.nota ?? '';
  const pedida = pedidaEn(nota, ctx.origen);
  const pide = plano(nota);
  const pagina = async (): Promise<Destino | null> => {
    const todas = await ctx.publicadas();
    const suya = pedida ? todas.filter((c) => mismaUrl(c.url, pedida)) : todas.filter((c) => esContacto(c.url) && partes(c.url).idioma === partes(url).idioma).sort((a, b) => Number(partes(b.url).resto[0].startsWith('contact')) - Number(partes(a.url).resto[0].startsWith('contact')));
    for (const c of suya.slice(0, 3)) if ((await ctx.estado(c.url)).status === 200) return { url: comoEnlace(ctx, c.url), que: `la página «${c.titulo}»` };
    return null;
  };
  const tel = async (): Promise<Destino | null> => { const [t] = telefonosDe(ctx.conocido); return t ? { url: `tel:+34${t}`, que: 'una llamada de teléfono' } : null; };
  // El número de WhatsApp no está en la ficha: vale el que ya usa la web.
  const whatsapp = async (): Promise<Destino | null> => { const l = enlacesVistos(html, url).find((x) => /^https:\/\/(wa\.me\/\+?\d{8,}|api\.whatsapp\.com\/send\/?\?(.*&)?phone=\d{8,})/i.test(x.clave)); return l ? { url: l.clave, que: 'un mensaje de WhatsApp' } : null; };
  if (pedida) return pagina();
  if (/whats/.test(pide)) return whatsapp();
  if (/\b(telefono|llamar|llamada|llame)\b/.test(pide)) return tel();
  return (await pagina()) ?? (await tel()) ?? whatsapp();
}
