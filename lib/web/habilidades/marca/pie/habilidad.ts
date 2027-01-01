import 'server-only';

import { anioActual, ponerAnio } from '@/lib/web/habilidades/comun/anio';
import { plantillas, PLUGIN_ANTIGUO, portadaDe, simular } from '@/lib/web/habilidades/comun/plantillas';
import type { Receta, Vista } from '@/lib/web/habilidades/tipos';
import { mirarPagina } from '@/lib/web/diagnostico/reglas';
import { decodificar } from '@/lib/web/runs/rules';

const leido = (html: string) => decodificar(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const YA = 'El año del pie ya está al día.';
export const pie: Receta = {
  key: 'pie',
  area: 'marca',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner al día el año del pie',
  necesita: ['texto.sustituir'],
  antes: true, aspecto: true,
  alcance: 'web',
  sigueViva: true,
  entradas: (i) => {
    const url = portadaDe(i);
    return url ? [{ url, clave: 'pie', etiqueta: 'Año del pie', datos: {} }] : [];
  },
  planificar: async (ctx, e) => {
    const html = await ctx.publica(e.url);
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la portada para ver el pie.' };
    const anio = anioActual();
    const hay = mirarPagina(html).anio;
    if (hay === null) return { tipo: 'omitir', motivo: 'En el pie no se ve ningún año junto a ©.' };
    if (hay >= anio) return { tipo: 'ya', motivo: YA };
    const ps = await plantillas(ctx, ['pie']);
    if (!ps) return { tipo: 'manual', motivo: PLUGIN_ANTIGUO };
    const peticiones = [];
    const vista: Vista[] = [];
    for (const p of ps) {
      const cambian = p.segmentos.filter((s) => s.editable).map((s) => ({ s, html: ponerAnio(s.html, anio) })).filter((x) => x.html !== x.s.html);
      const ops = cambian.map((x) => ({ op: 'texto.sustituir', ref: x.s.ref, hash: x.s.hash, html: x.html }));
      if (!ops.length || 'no' in (await simular(ctx, p.objeto, ops))) continue;
      peticiones.push({ objeto: p.objeto, ops });
      vista.push(...cambian.map((x) => ({ etiqueta: 'Pie de la web', antes: leido(x.s.html), despues: leido(x.html) })));
    }
    if (!peticiones.length) return { tipo: 'manual', motivo: `El año ${hay} lo pone el tema o no está claro: cámbialo en los ajustes del tema.` };
    return { tipo: 'cambiar', peticiones, vista, espera: { anio } };
  },
  sigueTocando: async (ctx, url) => {
    const html = await ctx.publica(url);
    return html !== null && (mirarPagina(html).anio ?? 0) >= anioActual() ? { hecho: true, motivo: YA } : null;
  },
  comprobar: (p, espera) => (!p.html ? 'Brain no ha podido abrir la portada para comprobarlo.' : (mirarPagina(p.html).anio ?? 0) >= Number(espera.anio) ? null : 'El año nuevo no se ve en el pie.')
};
