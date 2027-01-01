import 'server-only';

import { abrirTextos, filas, txt, web } from '@/lib/web/habilidades/comun';
import { admitidos, plantillas, PLUGIN_ANTIGUO, portadaDe } from '@/lib/web/habilidades/comun/plantillas';
import { cambiarNumero, cuantas, nueve } from '@/lib/web/habilidades/marca/contacto/numero';
import type { Peticion, Receta, Vista } from '@/lib/web/habilidades/tipos';
import type { Leido } from '@/lib/web/runs/protocolo';
import { decodificar } from '@/lib/web/runs/rules';

const leido = (html: string) => decodificar(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
/** Los trozos de texto que lo llevan, enteros; y los botones, que no son texto. */
function cambiosEn(p: Leido, viejo: string, nuevo: string) {
  const textos = p.segmentos.filter((s) => s.editable).flatMap((s) => { const c = cambiarNumero(s.html, viejo, nuevo); return c.veces ? [{ s, ...c }] : []; });
  const yaVan = new Set(textos.map((t) => t.s.ref));
  const botones = p.enlaces.flatMap((l) => {
    if ([...yaVan].some((r) => l.ref === r || l.ref.startsWith(`${r}:`))) return [];
    const c = cambiarNumero(`<a href="${l.url.replace(/"/g, '%22')}">`, viejo, nuevo);
    return c.veces ? [{ l, url: /href="([^"]*)"/.exec(c.html)![1] }] : [];
  });
  return [
    ...textos.map((t) => ({ op: { op: 'texto.sustituir', ref: t.s.ref, hash: t.s.hash, html: t.html }, vista: { etiqueta: 'Teléfono', antes: leido(t.s.html), despues: leido(t.html) } as Vista })),
    ...botones.map((b) => ({ op: { op: 'enlace.editar', ref: b.l.ref, hash: b.l.hash, url: b.url }, vista: { etiqueta: `Botón «${b.l.texto.trim() || 'sin texto'}»`, antes: b.l.url, despues: b.url } as Vista }))
  ];
}

export const contacto: Receta = {
  key: 'contacto',
  area: 'marca',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Poner el teléfono bueno',
  necesita: ['texto.sustituir', 'enlace.editar'],
  antes: true, aspecto: true,
  alcance: 'web',
  sigueViva: true,
  entradas: (i) => {
    const [viejo, nuevo, portada] = [nueve(i.viejo), nueve(i.nuevo), portadaDe(i)];
    if (!viejo || !nuevo || viejo === nuevo || !portada) return [];
    const urls = [...new Set(filas(i.pages).map((p) => txt(p.url)).filter(web))];
    // Primero lo común: así, al llegar a cada página, solo queda lo suyo.
    return [{ url: portada, clave: 'plantilla', etiqueta: 'Teléfono de la cabecera y el pie', datos: { viejo, nuevo, plantilla: true } }, ...urls.map((url) => ({ url, clave: url, etiqueta: 'Teléfono de la página', datos: { viejo, nuevo } }))];
  },
  planificar: async (ctx, e) => {
    const [viejo, nuevo] = [String(e.datos.viejo), String(e.datos.nuevo)];
    const html = await ctx.publica(e.url);
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus teléfonos.' };
    const hay = cuantas(html, viejo);
    if (!hay) return { tipo: 'omitir', motivo: `Aquí no sale el ${viejo}.` };
    const comun = e.datos.plantilla === true;
    let sitios: Leido[];
    if (comun) {
      const ps = await plantillas(ctx, ['cabecera', 'pie', 'lateral', 'otra']);
      if (!ps) return { tipo: 'manual', motivo: PLUGIN_ANTIGUO };
      sitios = ps;
    } else {
      const a = await abrirTextos(ctx, e.url);
      if ('plan' in a) return a.plan;
      sitios = [a.pagina];
    }
    const peticiones: Peticion[] = [];
    const vista: Vista[] = [];
    for (const p of sitios) {
      const cs = cambiosEn(p, viejo, nuevo);
      const ops = await admitidos(ctx, p.objeto, cs.map((c) => c.op));
      if (!ops.length) continue;
      peticiones.push({ objeto: p.objeto, ops });
      vista.push(...cs.filter((c) => ops.includes(c.op)).map((c) => c.vista));
    }
    if (!peticiones.length) return comun ? { tipo: 'manual', motivo: `Si el ${viejo} sale en la cabecera o el pie, lo pone el tema: cámbialo en sus ajustes.` } : { tipo: 'omitir', motivo: 'En los textos de esta página no está: sale en la cabecera, el pie o el tema.' };
    return { tipo: 'cambiar', peticiones, vista, dudoso: `Confirma que el ${viejo} ya no se usa: podría ser un número para medir llamadas.`, espera: { viejo, nuevo, antes: hay } };
  },
  comprobar: (p, espera) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    if (!cuantas(p.html, String(espera.nuevo))) return 'El teléfono nuevo no se ve en la página.';
    return cuantas(p.html, String(espera.viejo)) < Number(espera.antes) ? null : 'El teléfono antiguo sigue saliendo igual que antes.';
  }
};
