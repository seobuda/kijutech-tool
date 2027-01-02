import 'server-only';

import { filas, txt, web } from '@/lib/web/habilidades/comun';
import { simular } from '@/lib/web/habilidades/comun/plantillas';
import type { Ctx, Receta, Vista } from '@/lib/web/habilidades/tipos';
import { llamar, type Objeto } from '@/lib/web/runs/protocolo';
import { mismaUrl } from '@/lib/web/runs/rules';

/** Desde cuánto se mira: por debajo se nota poco. */
const DESDE_KB = 200;
const POR_PAGINA = 10;
type Medio = { objeto: Objeto; url: string; kb: number; hash: string; usado_en: { url: string }[] };
async function pesados(ctx: Ctx, vale: (m: Medio) => boolean, minimo_kb: number, tope: number): Promise<Medio[]> {
  const out: Medio[] = [];
  for (let pagina = 1; pagina <= 20 && out.length < tope; pagina++) {
    const r = await llamar<{ total: number; medios: Medio[] }>(ctx.http, ctx.sitio, '/medios', { pagina, por_pagina: 100, minimo_kb });
    out.push(...r.medios.filter(vale));
    if (pagina * 100 >= r.total) break;
  }
  return out.sort((a, b) => b.kb - a.kb).slice(0, tope);
}
const nombre = (u: string) => decodeURIComponent(u.split(/[?#]/)[0].split('/').pop() ?? u);
const kbDe = (v: unknown): number | null => { const n = Number((v as { kb?: unknown } | null)?.kb); return Number.isFinite(n) && n > 0 ? n : null; };
export const imagenes: Receta = {
  key: 'imagenes',
  area: 'rendimiento',
  version: 1,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Aligerar las imágenes',
  necesita: ['imagen.optimizar'],
  antes: false, aspecto: true,
  sigueViva: false,
  entradas: (i) => [
    ...filas(i.medios).filter((m) => web(txt(m.url)) && Number(m.id) > 0).map((m) => ({ url: txt(m.url), clave: `medio:${Number(m.id)}`, etiqueta: 'Imagen', datos: { id: Number(m.id) } })),
    ...filas(i.pages).filter((p) => web(txt(p.url))).map((p) => ({ url: txt(p.url), clave: txt(p.url), etiqueta: 'Imágenes de la página', datos: {} })).map((p, n, t) => ({ ...p, datos: { antes: t.slice(0, n).map((x) => x.url) } }))
  ],
  planificar: async (ctx, e) => {
    const id = e.datos.id as number | undefined;
    // Una imagen que sale en varias páginas se aligera una sola vez, con la primera.
    const antes = (e.datos.antes ?? []) as string[];
    let conOtra = 0;
    const suya = (m: Medio) => { const en = m.usado_en.some((u) => mismaUrl(u.url, e.url)); const otra = en && m.usado_en.some((u) => antes.some((a) => mismaUrl(a, u.url))); if (otra) conOtra++; return en && !otra; };
    const medios = await pesados(ctx, id ? (m) => Number(m.objeto.id) === id : suya, id ? 1 : DESDE_KB, id ? 1 : POR_PAGINA);
    if (!medios.length) return id ? { tipo: 'omitir', motivo: 'Esa imagen ya no está en la biblioteca.' } : conOtra ? { tipo: 'omitir', motivo: 'Sus imágenes salen también en otra página de este trabajo: se miran allí.' } : { tipo: 'ya', motivo: 'Esta página no tiene imágenes pesadas de la biblioteca.' };
    const peticiones = [];
    const vista: Vista[] = [];
    let noDeja = 0;
    for (const m of medios) {
      // Va sola en su petición. El ensayo ya la recomprime: así se sabe cuánto ahorra antes de tocarla.
      const ops = [{ op: 'imagen.optimizar', hash: m.hash, max_ancho: 1920, calidad: 80 }];
      const r = await simular(ctx, m.objeto, ops);
      if ('no' in r) { if (r.no !== 'kiju_valor') noDeja++; continue; }
      const c = r.hecho.cambios[0];
      const [antes, despues] = [kbDe(c?.antes) ?? m.kb, kbDe(c?.despues)];
      if (despues !== null && despues >= antes) continue;
      peticiones.push({ objeto: m.objeto, ops });
      vista.push({ etiqueta: nombre(m.url), antes: `${Math.round(antes)} KB`, despues: despues === null ? 'Más ligera' : `${Math.round(despues)} KB`, ...(Number((c?.antes as { archivos?: unknown } | null)?.archivos) > 1 ? { contexto: 'Suma de todas las copias que guarda WordPress: la página solo carga una.' } : {}) });
    }
    if (!peticiones.length) return noDeja ? { tipo: 'manual', motivo: 'El servidor no puede aligerarla sin estropearla: es animada, está girada o tiene un color especial.' } : { tipo: 'ya', motivo: 'Ya pesa lo que tiene que pesar.' };
    return { tipo: 'cambiar', peticiones, vista, dudoso: noDeja ? `${noDeja === 1 ? 'Una imagen no se puede' : `${noDeja} imágenes no se pueden`} aligerar desde aquí.` : null, espera: {} };
  },
  // Que pese menos lo asegura el plugin: si no ahorra al menos un 10 %, devuelve error y no la cambia.
  comprobar: (p) => (p.status === 200 ? null : 'Brain no ha podido abrirla después de aligerarla.')
};
