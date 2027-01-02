// Artículos que se han quedado en un año pasado: «Tendencias de cocinas 2024» (2 ene 2027). PURO.
const llano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Temas que se siguen buscando cada año. */
const SIGUE = /\b(tendenci(a|e)s?|ideas|idees|guia|mejores?|millors?|top|precios?|preus?|cuanto cuesta|quant costa|disenos?|dissenys?|novedades|estilos?|colores|colors|moda|consejos|consells|trucos|claves|ultimo en|se llevan?)\b/;
/** Pasó ese año (una feria, un premio) o cambia cada año (ayudas, impuestos): sin el año parecería vigente. */
const PASO = /\b(celebr\w*|aniversari\w*|gracias|feria|fira|evento|premios?|edicion|revista|nuev[oa] proyecto|proyecto de|resumen|balance|memoria|calendario|horarios?|convocatoria|sorteo|navidad|mas vendid\w+|historia|ley(es)?|normativas?|decreto|renta|ayud(a|es)s?|subvencion(s|es)?|fiscal(es)?|impuestos?|impostos|irpf|iva|convenio|salari\w*|plazos?|tarifas?|becas?|requisitos)\b/;
const ANIO = /(?<![\d.,/-])20[12]\d(?![\d/-]|[.,]\d)/g;

export const aniosPasados = (t: string, hoy: Date): string[] => [...new Set((t.match(ANIO) ?? []).filter((a) => Number(a) < hoy.getUTCFullYear()))];
/** El año en el que se ha quedado el título. Null: no lleva, o es de algo que pasó entonces. */
export function tituloPasado(titulo: string, hoy: Date): string | null {
  const t = llano(titulo);
  const [anio] = aniosPasados(titulo, hoy).sort().reverse();
  // «De 2019 a 2027» o «en 2027» ya lo han puesto al día.
  if (!anio || new RegExp(`\\b${hoy.getUTCFullYear()}\\b`).test(t)) return null;
  return SIGUE.test(t) && !PASO.test(t) ? anio : null;
}
