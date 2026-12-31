import 'server-only';

import { abrirTextos, corto, filas, txt, web } from '@/lib/web/habilidades/comun';
import { admitidos, plantillas, PLUGIN_ANTIGUO, portadaDe } from '@/lib/web/habilidades/comun/plantillas';
import { cifras, escritos, telefonosDe } from '@/lib/web/habilidades/comun/telefonos';
import { enlacesVistos, soloCuerpo } from '@/lib/web/habilidades/comun/vista';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { mirarPagina } from '@/lib/web/diagnostico/reglas';
import type { Leido } from '@/lib/web/runs/protocolo';

const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => txt(x, 30)).filter(Boolean) : []);
export const telefono: Receta = {
  key: 'telefono',
  area: 'conversion',
  version: 1,
  fase: 'en_prueba',
  estreno: true,
  piensa: 'codigo',
  accion: 'Hacer pulsables los teléfonos',
  necesita: ['texto.enlace'],
  antes: false,
  sigueViva: true,
  entradas: (i) => {
    const portada = i.plantilla ? portadaDe(i) : null;
    return [
      ...(portada ? [{ url: portada, clave: 'plantilla', etiqueta: 'Teléfono de la cabecera y el pie', datos: { plantilla: true, telefonos: lista((i.plantilla as { telefonos?: unknown }).telefonos) } }] : []),
      ...filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Teléfono', datos: { telefonos: lista(p.telefonos), conPlantilla: Boolean(portada) } }))
    ];
  },
  planificar: async (ctx, e) => {
    let sitios: Leido[];
    let html: string | null;
    if (e.datos.plantilla === true) {
      const ps = await plantillas(ctx, ['cabecera', 'pie', 'lateral', 'otra']);
      if (!ps) return { tipo: 'manual', motivo: PLUGIN_ANTIGUO };
      sitios = ps;
      html = await ctx.publica(e.url);
    } else {
      const a = await abrirTextos(ctx, e.url);
      if ('plan' in a) return a.plan;
      sitios = [a.pagina];
      html = a.html;
    }
    if (html === null) return { tipo: 'manual', motivo: 'Brain no ha podido abrir la página para ver sus teléfonos.' };
    const pedidos = new Set((e.datos.telefonos as string[]).map(cifras));
    const faltan = [...new Set(mirarPagina(html).telefonos.map(cifras))].filter((t) => !pedidos.size || pedidos.has(t));
    if (!faltan.length) return { tipo: 'ya', motivo: 'El teléfono ya se puede pulsar para llamar.' };
    const ficha = telefonosDe(`${ctx.conocido} ${ctx.nota ?? ''}`);
    const suyos = faltan.filter((t) => !ficha.size || ficha.has(t));
    if (!suyos.length) return { tipo: 'manual', motivo: `El ${faltan[0]} no está en la ficha del cliente: confirma de quién es.` };
    const peticiones = [];
    const puestos: { ancla: string; tel: string }[] = [];
    const otros = new Set<string>();
    for (const p of sitios) {
      const hay = p.segmentos.filter((s) => s.editable).map((s) => ({ s, x: escritos(s.html) }));
      hay.forEach(({ x }) => x.otros.forEach((t) => otros.add(t)));
      const ops = await admitidos(ctx, p.objeto, hay.filter(({ s }) => s.enlazable).flatMap(({ s, x }) => x.telefonos.filter((t) => suyos.includes(t.tel)).map((t) => ({ op: 'texto.enlace', ref: s.ref, hash: s.hash, ancla: t.ancla, n: t.n, url: `tel:+34${t.tel}` }))));
      if (!ops.length) continue;
      peticiones.push({ objeto: p.objeto, ops });
      puestos.push(...ops.map((o) => ({ ancla: String(o.ancla), tel: cifras(String(o.url)) })));
    }
    const hechos = [...new Set(puestos.map((x) => x.tel))];
    const quedan = faltan.filter((t) => !hechos.includes(t));
    if (!peticiones.length) return quedan.every((t) => otros.has(t)) ? { tipo: 'omitir', motivo: 'Ese número parece una referencia, no un teléfono.' } : e.datos.conPlantilla && !mirarPagina(soloCuerpo(html)).telefonos.some((t) => quedan.includes(cifras(t))) ? { tipo: 'omitir', motivo: 'El teléfono está en la cabecera o el pie: se arregla allí, en este mismo trabajo.' } : { tipo: 'manual', motivo: 'El teléfono está en un título, en una imagen o lo pone el tema: enlázalo en WordPress.' };
    return {
      tipo: 'cambiar',
      peticiones,
      vista: puestos.map((x) => ({ etiqueta: 'Teléfono', antes: null, despues: x.ancla, contexto: `Al pulsarlo llama al +34 ${x.tel}` })),
      dudoso: quedan.length ? `Sin enlazar: ${corto(quedan.join(', '))}. No es de la ficha o no se puede cambiar desde aquí.` : null,
      espera: { telefonos: hechos }
    };
  },
  comprobar: (p, espera, url) => {
    if (!p.html) return 'Brain no ha podido abrir la página para comprobarlo.';
    const llaman = new Set(enlacesVistos(p.html, url).filter((l) => /^tel:/i.test(l.href)).map((l) => cifras(l.href)));
    return (espera.telefonos as string[]).every((t) => llaman.has(t)) ? null : 'El teléfono sigue sin poder pulsarse en la página.';
  }
};
