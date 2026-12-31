// Módulo Web · lo que comparten las habilidades que escriben una sección: ponerla al final, que nada sea inventado y que una
// persona elija entre varias. Lo elegido vuelve entero en la indicación («Título exacto: …»), que se corta a 500 letras.
import { esc } from '@/lib/web/habilidades/comun';
import type { Peticion } from '@/lib/web/habilidades/tipos';
import type { Leido, Segmento } from '@/lib/web/runs/protocolo';
import { datosInventados, plano, promesasNuevas } from '@/lib/web/runs/rules';

export const elegidaEn = (nota: string | null): string | null => /^Título exacto: (.+?)(?: \|\| .*)?$/s.exec(nota ?? '')?.[1] ?? null;
/** Las opciones que siguen ahí. La indicación se corta si es larga: valen las que llegan enteras. */
export const otrasDe = (nota: string): string[] => [...(/ \|\| Otros: (.+)$/s.exec(nota)?.[1] ?? '').matchAll(/"(?:[^"\\]|\\.)*"/g)].map((m) => JSON.parse(m[0]) as string);

/** Prisas, plazos y ofertas que nadie ha dicho. */
const PRISAS = /(?<!\p{L})(hoy mismo|ya mismo|avui mateix|inmediat\p{L}*|immediat\p{L}*|al momento|al instante|en (?:\d+|pocos|pocas|unos|unas|menos de \S+) (?:minutos|horas|días)|24 ?h(?:oras)?|sin coste\p{L}*|sense cost\p{L}*|sense compromís|descuent\p{L}*|descompte\p{L}*|ofertas?|últim[oa]s \p{L}+|plazas limitadas|solo hoy|gratu[iï]\p{L}*|free|guarante\p{L}*)(?!\p{L})/giu;
export const prisasNuevas = (texto: string, conocido: string): string[] => (texto.match(PRISAS) ?? []).filter((x) => !plano(conocido).includes(plano(x)));
/** Cifras escritas con letras: «veinte años», «cientos de clientes». */
const CUANTOS = /(?<!\p{L})(?:(?:dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|quince|veinte|vint|treinta|trenta|cuarenta|quaranta|cincuenta|cinquanta|cien|cent|cientos|centenares|centenars|miles|milers|decenas|desenes|docenas|dotzenes|muchos|molts|más)(?: de)? (?:años|anys|clientes|clients|proyectos|projectes|obras|obres|trabajos|treballs|premios|premis|opiniones|reseñas)|décadas?|dècad\p{L}*)(?!\p{L})/giu;
/** Nombres propios a mitad de frase que no salen en lo que ya se sabe: un cliente, una marca o un pueblo de más. */
const nombresNuevos = (texto: string, sabe: string) => (texto.match(/(?<=[\p{Ll}\p{N},;)] )\p{Lu}\p{L}+/gu) ?? []).filter((x) => !sabe.includes(plano(x)));
/** Lo primero que no consta en ninguna parte, o null. */
export function sinRespaldo(texto: string, conocido: string): string | null {
  const sabe = plano(conocido);
  return [...datosInventados(texto, conocido), ...promesasNuevas(texto, conocido), ...prisasNuevas(texto, conocido), ...(texto.match(CUANTOS) ?? []).filter((x) => !sabe.includes(plano(x))), ...nombresNuevos(texto, sabe)][0] ?? null;
}

/** Las pegas son para que la IA corrija; a la persona se le dicen con sus palabras. */
const LLANO: Record<string, string> = { formato: 'no ha salido con la forma pedida', 'demasiado larga': 'es demasiado larga', 'título de la sección': 'el título no vale' };
export const porque = (pegas: string[]): string => (pegas[0] ? ` (${LLANO[pegas[0]] ?? pegas[0]})` : '');

export type Elemento = { titulo: string; texto: string };
export const linea = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
export const elementosDe = (v: unknown): Elemento[] => (Array.isArray(v) ? v.map((x: Record<string, unknown> | null) => ({ titulo: linea(x?.titulo).replace(/[.:]$/, ''), texto: linea(x?.texto) })) : []);
/** Ninguna frase de 25 palabras o más. */
export const frasesCortas = (s: string): boolean => s.split(/(?<=[.!?…])\s+/).every((f) => f.split(' ').length < 25);

export const ultimoTexto = (p: Leido): Segmento | undefined => p.segmentos.filter((s) => s.editable).at(-1);
export const SIN_SITIO = 'La página no tiene un texto junto al que ponerla: ponla a mano en WordPress.';
/** La sección, detrás del último texto. El plugin espera los textos en HTML y los títulos y nombres tal cual. */
export const alFinal = (p: Leido, tras: Segmento, s: { tipo: string; titulo?: string; texto?: string; fondo?: string; elementos: ({ texto: string } & Record<string, unknown>)[] }): Peticion => ({
  objeto: p.objeto,
  ops: [{ op: 'seccion.insertar', ref: tras.ref, hash: tras.hash, posicion: 'despues', seccion: { tipo: s.tipo, ...(s.titulo ? { titulo: s.titulo } : {}), ...(s.texto ? { texto: esc(s.texto) } : {}), elementos: s.elementos.map((e) => ({ ...e, texto: esc(e.texto) })), fondo: s.fondo ?? 'claro' } }]
});
