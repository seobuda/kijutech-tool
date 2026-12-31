import 'server-only';

import { deLaWeb, indicacion, instruccion, paginaEntera, pedir, type ConCoste, type QuienPide } from '@/lib/web/habilidades/ia';
import type { Leido } from '@/lib/web/runs/protocolo';

/** Título y descripción para Google. */
export async function escribirMeta(q: QuienPide, pagina: Leido, pide: { titulo: boolean; descripcion: boolean; busqueda?: string | null; marca?: string | null; nota?: string | null }): Promise<ConCoste<{ titulo?: string; descripcion?: string; otros?: string[] }>> {
  const r = await pedir(q, {
    habilidad: 'meta',
    esfuerzo: 'medium',
    tarea: instruccion('meta', { pedido: [pide.titulo && 'el título', pide.descripcion && 'la descripción'].filter(Boolean).join(' y '), respuesta: [pide.titulo && '"titulo":"…","otros":["…","…"]', pide.descripcion && '"descripcion":"…"'].filter(Boolean).join(',') }),
    datos: `${deLaWeb(`Dirección: ${pagina.url}\nTítulo actual: ${pagina.meta.titulo ?? pagina.titulo}\nDescripción actual: ${pagina.meta.descripcion ?? '(ninguna)'}\nEncabezado: ${pagina.h1 ?? pagina.titulo}${pide.busqueda ? `\nBúsqueda principal: ${pide.busqueda}` : ''}${pide.marca ? `\nMarca: ${pide.marca}` : ''}\n\n${paginaEntera(pagina)}`)}${indicacion(pide.nota)}`
  });
  const v = (r.valor ?? {}) as { titulo?: unknown; descripcion?: unknown; otros?: unknown };
  return { usd: r.usd, valor: { ...(pide.titulo && typeof v.titulo === 'string' ? { titulo: v.titulo, otros: Array.isArray(v.otros) ? v.otros.filter((x): x is string => typeof x === 'string').slice(0, 2) : [] } : {}), ...(pide.descripcion && typeof v.descripcion === 'string' ? { descripcion: v.descripcion } : {}) } };
}
