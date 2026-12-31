// Módulo Web · qué reseñas se enseñan en una página. PURO. Se copian tal cual: solo se quitan frases enteras de las largas.
import { linea } from '@/lib/web/habilidades/comun/propuestas';
import { contarPalabras, palabrasClave, plano, raiz } from '@/lib/web/runs/rules';

export type Resena = { autor: string; texto: string; nota: number; fecha: string; url: string | null };
export const MIN = 20;
export const MAX = 60;
const CUANTAS = 3;
/** Quitar una frase así cambiaría lo que dijo la persona. */
const PEGAS = /(?<!\p{L})(pero|aunque|sin embargo|no obstante|l[aá]stima|pegas?|salvo|excepto|mal[oa]?s?|peor|quejas?|per[oò]|encara que|tot i que|ll[aà]stima|but|however|although|except)(?!\p{L})/iu;
/** No se parte detrás de una abreviatura: «el Sr. López». */
const frases = (s: string) => s.split(/(?<=\p{L}{4}[.!?…]+)\s+(?=[\p{Lu}¡¿])/u);
const temas = (s: string) => new Set(palabrasClave(s).map(raiz));
const comunes = (s: string, tema: Set<string>) => [...temas(s)].filter((x) => tema.has(x)).length;

export function recortar(texto: string, tema: Set<string>): string | null {
  const n = contarPalabras(texto);
  if (n <= MAX) return n >= MIN ? texto : null;
  const fs = frases(texto);
  let mejor: { s: string; nota: number; largo: number } | null = null;
  for (let i = 0; i < fs.length; i++) for (let j = i; j < fs.length; j++) {
    const s = fs.slice(i, j + 1).join(' ');
    const largo = contarPalabras(s);
    if (largo > MAX) break;
    if (largo < MIN || PEGAS.test([...fs.slice(0, i), ...fs.slice(j + 1)].join(' '))) continue;
    const nota = comunes(s, tema);
    if (!mejor || nota > mejor.nota || (nota === mejor.nota && largo > mejor.largo)) mejor = { s: `${i ? '… ' : ''}${s}${j < fs.length - 1 ? ' …' : ''}`, nota, largo };
  }
  return mejor?.s ?? null;
}

/** Las filas que llegan completas. Con un enlace, un correo o un teléfono dentro no se publica. */
export function leerResenas(v: unknown): Resena[] {
  const vistas = new Set<string>();
  return (Array.isArray(v) ? (v as (Record<string, unknown> | null)[]) : []).slice(0, 300).flatMap((x) => {
    const r = { autor: linea(x?.autor), texto: linea(x?.texto), nota: Number(x?.nota), fecha: linea(x?.fecha), url: linea(x?.url) || null };
    const dia = Date.parse(r.fecha);
    const clave = plano(r.texto);
    if (!r.autor || r.autor.length > 100 || !(r.nota >= 4 && r.nota <= 5) || !(dia <= Date.now()) || vistas.has(clave) || /https?:|www\.|\S@\S|\d(?:[ .-]?\d){8}/i.test(r.texto)) return [];
    vistas.add(clave);
    return [r];
  });
}

/** Las mejores para ese tema, una por persona. */
export function elegir(rs: Resena[], tema: string, portada: boolean): Resena[] {
  const t = temas(tema);
  const autores = new Set<string>();
  return rs.flatMap((r) => { const texto = recortar(r.texto, t); return texto ? [{ ...r, texto, puntos: comunes(texto, t) }] : []; })
    .filter((r) => portada || r.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos || b.nota - a.nota || Date.parse(b.fecha) - Date.parse(a.fecha))
    .filter((r) => !autores.has(plano(r.autor)) && autores.add(plano(r.autor)))
    .slice(0, CUANTAS)
    .map(({ puntos: _puntos, ...r }) => r);
}
