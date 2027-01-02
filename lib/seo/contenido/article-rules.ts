// SEO · Artículo completo redactado con IA desde el brief (27 nov 2026, petición de Enric). PURO: sin base de datos ni red;
// se prueba en tests/seo-articulo.test.ts.
// - La IA devuelve cabeceras (TÍTULO, META, SLUG) y el cuerpo en HTML tras una línea «---».
// - El HTML se limpia con LISTA BLANCA antes de guardarlo o enviarlo a WordPress: solo etiquetas de texto, sin ningún
//   atributo (ni enlaces: los pone la persona al revisar), sin scripts ni estilos.

/** Lo que se añade a las instrucciones del redactor en cada encargo (1 ene 2027). Va en el código: depende de cada web. */
export function notasRedactor(soloPublica: boolean, hayContacto = false): string {
  return [
    'Ajustes de este encargo. Mandan sobre lo anterior si chocan:',
    '- Responde a la pregunta principal en las dos o tres primeras frases.',
    '- Empieza cada apartado por su respuesta, en una o dos frases que se entiendan solas, sin leer el resto. Después, el detalle.',
    '- No empieces la META por «Descubre», «Conoce», «Explora» ni «Encuentra»: empieza por lo concreto del artículo.',
    '- [verificar: …] solo para un dato concreto del negocio sin el que la frase sería falsa. Si es un consejo general, escríbelo sin ese dato y sin marca.',
    '- En temas de salud, dinero o leyes: no des pautas personales y di cuándo acudir a un profesional.',
    ...(soloPublica ? ['- Esta web publica artículos: no vende ni presta servicios. No pidas contacto, presupuesto ni cita, ni en la META ni en el cierre. Termina con el siguiente paso práctico para quien lee.']
      : hayContacto
        ? ['- Si invitas a escribir, di «desde nuestra página de contacto», con esas palabras: el enlace se pone después. No des otra vía (teléfono, correo, WhatsApp) ni pongas [verificar: …] por eso.']
        : ['- No se sabe por dónde se contacta con esta web. No nombres ninguna vía ni pongas [verificar: …] por eso: termina con el siguiente paso práctico para quien lee.'])
  ].join('\n');
}

/** Lo que el encargo base pide para un negocio y en una revista sobra. Con las dos órdenes a la vez, ganaba la de vender. */
const DE_NEGOCIO: [string, string][] = [
  [' y (3) convierta al lector en contacto del negocio', ' y (3) resuelva su duda sin que tenga que buscar en otra web'],
  ['qué va a encontrar y por qué con este negocio; termina invitando a actuar', 'qué va a encontrar, sin invitar a contactar'],
  ['cuándo conviene contar con un profesional (el negocio)', 'cuándo conviene contar con un profesional, sin nombrar esta web'],
  ['Habla del negocio por su nombre y su zona cuando encaje. Termina con una llamada a contactar concreta.', 'No hables de esta web como si prestara servicios. Termina con el siguiente paso práctico para quien lee.']
];
export const encargoBase = (system: string, soloPublica: boolean): string => (soloPublica ? DE_NEGOCIO.reduce((s, [de, a]) => s.replace(de, a), system) : system);
/** Frases con las que una web que solo publica se hace pasar por un negocio. */
const VENDE = /(?<!\p{L})(escr[ií]benos|ll[aá]manos|cont[aá]cta(?:nos| con nosotros)|p[ií]denos|(?:pide|reserva|solicita) (?:tu |una )?(?:cita|presupuesto) con nosotros|nuestr[oa]s? (?:centro|cl[ií]nica|cabina|tienda|servicios?|tratamientos?))(?!\p{L})/giu;
export const frasesDeVenta = (text: string): string[] => [...new Set([...text.matchAll(VENDE)].map((m) => m[0].toLowerCase()))];

export type Article = { title: string; meta: string; slug: string; html: string; words: number };

const ALLOWED = new Set(['h2', 'h3', 'h4', 'p', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'br']);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|noscript|template|svg|math|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

const decode = (s: string) => s.replace(/&nbsp;/g, ' ');

/** Deja solo las etiquetas permitidas y SIN atributos. El texto de las etiquetas quitadas se conserva. */
export function sanitizeArticleHtml(html: string): string {
  let s = html.replace(/<!--[\s\S]*?-->/g, '').replace(DROP_WITH_CONTENT, '');
  // Cualquier etiqueta: se queda solo si está en la lista, y siempre sin atributos.
  s = s.replace(/<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, (_m, slash: string, tag: string) => {
    const t = tag.toLowerCase();
    if (t === 'h1') return slash ? '</h2>' : '<h2>'; // el título lo pone WordPress: no un segundo H1
    if (!ALLOWED.has(t)) return '';
    if (t === 'br') return slash ? '' : '<br>';
    return `<${slash}${t}>`;
  });
  // Restos de «<» sueltos que no forman una etiqueta permitida.
  s = s.replace(/<(?!\/?(h2|h3|h4|p|ul|ol|li|strong|em|b|i|blockquote|table|thead|tbody|tr|th|td|br)>)/gi, '&lt;');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70)
    .replace(/-+$/, '');
}

export function countWords(html: string): number {
  return decode(html.replace(/<[^>]+>/g, ' ')).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * Lee la respuesta de la IA. Devuelve null si falta el cuerpo o es demasiado corto (< 300 palabras): mejor fallar que
 * mandar a WordPress medio artículo.
 */
export function parseArticle(raw: string, fallbackTitle: string): Article | null {
  const text = raw.replace(/^```(?:html)?\s*|\s*```$/g, '').trim();
  const sep = text.search(/^\s*-{3,}\s*$/m);
  if (sep < 0) return null;
  const head = text.slice(0, sep);
  const body = text.slice(sep).replace(/^\s*-{3,}\s*$/m, '');
  const field = (name: RegExp) => head.match(name)?.[1]?.trim().replace(/^["«]|["»]$/g, '') ?? '';
  const title = (field(/^\s*T[IÍ]TULO\s*:\s*(.+)$/im) || fallbackTitle).slice(0, 120);
  const meta = field(/^\s*META(?:\s*DESCRIPCI[OÓ]N)?\s*:\s*(.+)$/im).slice(0, 170);
  const slug = slugify(field(/^\s*SLUG\s*:\s*(.+)$/im) || title);
  const html = sanitizeArticleHtml(body);
  const words = countWords(html);
  if (words < 300) return null;
  return { title, meta, slug, html, words };
}
