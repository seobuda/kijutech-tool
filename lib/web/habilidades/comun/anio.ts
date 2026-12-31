// Módulo Web · el año junto a © en un trozo de código, sin tocar nada más. PURO.
const HUECO = '(?:<[^>]*>|&[a-z]+;|&#x?[0-9a-f]+;|[^\\d<&])';
const ESPACIO = '(?:\\s|&nbsp;|&#160;|<[^>]*>)*';
const RE = new RegExp(`((?:©|&copy;|&#0*169;|&#x0*a9;|\\bcopyright\\b|\\(c\\))${HUECO}{0,60}?)((?:19|20)\\d\\d)(?:(${ESPACIO}(?:[-–—]|&[nm]dash;|&#821[12];|&#x201[34];)${ESPACIO})((?:19|20)\\d\\d))?(?!\\d)`, 'gi');
/** Con un año suelto del siglo pasado o un «desde», es cuándo empezó la empresa: no se toca. */
const FUNDACION = /\b(desde|since|des de|des del|fundad[ao]|est\.)\s*$/i;
export const anioActual = (hoy = new Date()) => Number(new Intl.DateTimeFormat('en', { timeZone: 'Europe/Madrid', year: 'numeric' }).format(hoy));
export const ponerAnio = (html: string, anio: number): string => html.replace(RE, (todo: string, antes: string, a: string, raya: string | undefined, b: string | undefined, en: number) => {
  if (b) return Number(b) < anio && Number(b) >= Number(a) ? `${antes}${a}${raya}${anio}` : todo;
  if (Number(a) < 2000 || Number(a) >= anio || FUNDACION.test(antes.replace(/<[^>]*>|&nbsp;/g, ' ')) || /^\s*[-–—/]\s*\d/.test(html.slice(en + todo.length))) return todo;
  return `${antes}${anio}`;
});
