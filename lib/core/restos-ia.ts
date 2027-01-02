// Lo que queda publicado de una conversación con una IA (2 ene 2027): «¿Te lo preparo?» al final de un artículo, «el artículo del
// clúster» en una frase o enlaces propios con «utm_source=chatgpt.com». PURO. Solo frases que no diría una empresa a su cliente.
const llano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** La IA se ofrece a seguir, o habla de su propio texto. */
const CHARLA = [
  /^¿te (lo|la|los|las) (redacto|escribo|genero|adapto|reescribo)( ahora| tambien)?\?$/,
  /^(?!.*\b(tus?|sus?|vuestr[oa]s?|la web)\b)¿quieres que (te )?(lo |la )?(prepare|redacte|reescriba|adapte|genere|amplie|resuma|convierta|optimice) .*\b(texto|articulo|version|tono|titulos?|meta ?descripcion|seo|wordpress|html)\b.*\?$/,
  /\bcomo (un )?(modelo de lenguaje|modelo de ia|asistente de ia)\b.*\b(no puedo|no tengo)\b|\bas an ai language model\b/,
  /^(¡?(claro|por supuesto|perfecto)[!,.]? )?aqui tienes (el|la|un|una|tu) (articulo|texto|version|contenido|borrador|entrada|post)\b.*\b(optimizad[oa]|reescrit[oa]|corregid[oa]|mejorad[oa]|ampliad[oa]|para wordpress|para publicar)\b/
];
/** También lo pregunta un cocinero: solo cuenta detrás de una oferta de la IA. */
const PREPARO = /^¿te (lo|la|los|las) preparo( ahora| tambien)?\?$/;
/** Solo sobra si la sigue una de las de arriba: suelta, la podría decir una persona que trabaja sola. */
const ANTESALA = /^si (quieres|lo deseas|te interesa|prefieres)\b.*\b(puedo|te (lo |la )?(preparo|hago|redacto|escribo|paso|dejo))\b/;
/** Citas internas que se copian sin querer. */
const FICHAS = /\s*(?::?contentReference\[oaicite:\d+\](?:\{index=\d+\})?|【\d+[^】]{0,40}†[^】]{0,80}】|\bcite(?:turn\d+(?:search|view|news)\d+)+)/gi;
/** Cómo llama quien organiza los textos a un artículo. A quien lee no le dice nada. */
const JERGA = /\b((?:art[ií]culo|post|entrada|contenido|p[áa]gina)s?) (?:del|de este|de nuestro) cl[úu]ster\b/gi;
const RAPIDA = /(¿|&iquest;)(te l|quieres que)|modelo de lenguaje|modelo de ia|asistente de ia|language model|aqu(í|i|&iacute;) tienes|oaicite|†|citeturn|cl[úu]ster|cl&uacute;ster/i;

export const frases = (t: string): string[] => t.replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+(?=[¿¡"«\p{Lu}\d])/u).filter(Boolean);
/** Un artículo que explica qué es un clúster habla de ellos a propósito: ahí no se toca. */
const hablaDeClusters = (t: string) => (t.match(/cl[úu]ster/gi) ?? []).length > 1 || /\b(seo|pilar|posicionamiento|palabras? clave)\b/i.test(t);
const quitarFichas = (t: string, jerga: boolean) => { const x = t.replace(FICHAS, ''); return jerga ? x.replace(JERGA, '$1') : x; };
const esCharla = (f: string) => { const x = llano(f); return CHARLA.some((re) => re.test(x)); };

export type Limpio = { /** Todo el trozo sobra. */ borrar: boolean; /** Lo que hay que quitar, frase a frase. */ fuera: string[]; texto: string };
/** Trozos de texto seguidos, limpios. Null en los que están bien. */
export function limpiarTrozos(trozos: string[], /** La página entera, si los trozos son solo una parte. */ pagina = trozos.join(' ')): (Limpio | null)[] {
  const jerga = !hablaDeClusters(pagina);
  const todas = trozos.flatMap((t, i) => frases(t).map((f) => ({ i, f, fuera: esCharla(f) })));
  for (let k = todas.length - 2; k >= 0; k--) {
    if (!ANTESALA.test(llano(todas[k].f))) continue;
    if (PREPARO.test(llano(todas[k + 1].f))) todas[k + 1].fuera = true;
    if (todas[k + 1].fuera) todas[k].fuera = true;
  }
  return trozos.map((t, i) => {
    const suyas = todas.filter((x) => x.i === i);
    const fuera = suyas.filter((x) => x.fuera).map((x) => x.f);
    const texto = quitarFichas(suyas.filter((x) => !x.fuera).map((x) => x.f).join(' '), jerga).trim();
    return !fuera.length && texto === t.replace(/\s+/g, ' ').trim() ? null : { borrar: !texto, fuera, texto };
  });
}
/** La primera frase que delata una conversación con una IA. Null: no hay. */
export function restoDeIA(texto: string): string | null {
  const todas = frases(texto);
  const jerga = !hablaDeClusters(texto);
  const x = todas.find((f, k) => esCharla(f) || (k > 0 && PREPARO.test(llano(f)) && ANTESALA.test(llano(todas[k - 1]))) || quitarFichas(f, jerga) !== f);
  return x ? x.slice(0, 200) : null;
}
/** Barato: la mayoría de páginas no necesitan leerse otra vez. */
export const puedeLlevarRestos = (html: string): boolean => RAPIDA.test(html);

const DE_IA = /^(www\.)?(chatgpt\.com|chat\.openai\.com|openai(\.com)?|perplexity(\.ai)?|gemini\.google\.com|copilot\.microsoft\.com|claude\.ai)$/i;
/** La misma dirección sin la etiqueta que le puso la IA. Null: no la lleva. */
export function sinEtiquetaDeIA(url: string): string | null {
  const m = /^([^?#]*)\?([^#]*)(#.*)?$/.exec(url);
  if (!m) return null;
  const partes = m[2].replace(/&amp;|&#0?38;/g, '&').split('&');
  if (!partes.some((p) => { const [k, v] = p.split('='); return k.toLowerCase() === 'utm_source' && DE_IA.test(v ?? ''); })) return null;
  const quedan = partes.filter((p) => p && !/^utm_/i.test(p));
  return `${m[1]}${quedan.length ? `?${quedan.join('&')}` : ''}${m[3] ?? ''}`;
}
/** Enlaces a la propia web con esa etiqueta: Analytics cuenta la visita como si viniera de ChatGPT. */
export function propiosConEtiqueta(html: string, base: string): string[] {
  const casa = new URL(base).hostname.replace(/^www\./, '');
  return [...html.matchAll(/<a\b[^>]*?\shref=(["'])(.*?)\1/gi)].map((m) => m[2]).filter((u) => {
    if (!sinEtiquetaDeIA(u)) return false;
    try { return new URL(u, base).hostname.replace(/^www\./, '') === casa; } catch { return false; }
  });
}
