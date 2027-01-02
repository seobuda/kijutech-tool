// Páginas de muestra publicadas sin terminar: el constructor trae una plantilla de ejemplo y nadie cambió los textos (visto en
// muynoni.com, 2 ene 2027: «Restaurant Finder» y nueve restaurantes inventados en «Los mejores centros de estética»).
import { extractMain, extractPage } from '@/lib/core/crawl-extract';

/** Lo que escriben los constructores de serie. Con texto propio al lado es un resto suelto: solo cuenta si no hay casi nada más. */
const DE_SERIE = /lorem ipsum dolor|your content goes here|edit or remove this text inline|add your heading text here|edit button to change this text|tu contenido va aquí|edita o elimina este texto/gi;
const RESTO = 40;
const IDIOMAS: Record<string, Set<string>> = {
  es: new Set('de la el los las en y que un una con para por del al es se su sus tu lo más como o te no'.split(' ')),
  ca: new Set('de la el els les en i que un una amb per del al és es seu seva la més com o et no a dels d l'.split(' '))
};
const MAX_PALABRAS = 200;
const llano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const raices = (s: string) => new Set((llano(s).match(/[a-z0-9]{4,}/g) ?? []).map((w) => w.slice(0, 5)));

/** Con letras de una web antigua («%ED») no se puede descifrar: se deja como está. */
function rutaDe(url: string): string | null {
  try {
    const r = new URL(url).pathname;
    try {
      return decodeURI(r);
    } catch {
      return r;
    }
  } catch {
    return null;
  }
}

/**
 * ¿Es una plantilla de ejemplo? Con texto de serie, sí. Sin él hacen falta las tres cosas a la vez: poco texto, nada escrito en
 * el idioma de la web y un H1 que no tiene que ver con su título ni con su dirección. Con una menos podría ser una página suya.
 */
export function esDeMuestra(html: string, url: string): boolean {
  const main = extractMain(html);
  if (main.words < 10 || main.words >= MAX_PALABRAS) return false;
  const ruta = rutaDe(url);
  // La portada nunca: su aviso acaba proponiendo retirarla.
  if (ruta === null || ruta === '/') return false;
  const sin = main.text.replace(DE_SERIE, ' ');
  const deSerie = sin !== main.text;
  if (deSerie && (sin.match(/\p{L}+/gu) ?? []).length < RESTO) return true;
  const p = extractPage(html, url);
  const comunes = IDIOMAS[(p.lang ?? '').slice(0, 2).toLowerCase()];
  const palabras = main.text.toLowerCase().match(/\p{L}+/gu) ?? [];
  // Una suelta no cuenta: la pone un nombre propio («Los Angeles»).
  const ajena = Boolean(comunes) && palabras.length >= 10 && palabras.filter((w) => comunes.has(w)).length <= Math.max(1, palabras.length * 0.03);
  if (deSerie || !ajena) return deSerie && ajena;
  const titulares = raices(p.h1.join(' '));
  // Un H1 como «Spa» no da para comparar.
  if (!titulares.size) return false;
  const suyas = raices(`${p.title ?? ''} ${ruta.replace(/[/_-]+/g, ' ')}`);
  return suyas.size > 0 && ![...titulares].some((r) => suyas.has(r));
}
