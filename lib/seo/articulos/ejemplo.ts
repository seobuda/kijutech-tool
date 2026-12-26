// SEO v2 · texto inventado para la cuenta DEMO (26 dic 2026). PURO: sin IA ni red. Solo se usa con demoMode === 'demo'.
import { countWords, sanitizeArticleHtml, slugify, type Article } from '@/lib/seo/contenido/article-rules';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function demoBriefData(keyword: string, target: string | null): Record<string, unknown> {
  const k = keyword.toLowerCase();
  return {
    query: keyword,
    related: [`${k} precio`, `${k} opiniones`, `mejor ${k}`],
    intent: 'informacional',
    pageType: 'artículo',
    volume: 320,
    words: 700,
    subtopics: [`Qué hay que saber sobre ${k}`, 'Cómo se hace paso a paso', 'Cuánto cuesta y de qué depende', 'Errores que conviene evitar'].map((label) => ({ label, sites: 3 })),
    questions: ['¿Cuánto tiempo hace falta?', '¿Cada cuánto conviene revisarlo?'],
    references: [],
    readable: 3,
    client: {},
    target,
    links: [],
    score: null,
    simulated: true,
    builtAt: new Date().toISOString()
  };
}

/** Artículo de ejemplo a partir del brief: coherente, sin datos del cliente que no estén confirmados. */
export function demoArticle(keyword: string, d: { subtopics?: { label: string }[]; questions?: string[] }): Article {
  const k = keyword.toLowerCase();
  const heads = (d.subtopics ?? []).map((s) => s.label).slice(0, 5);
  while (heads.length < 4) heads.push(['Por dónde empezar', 'Cómo se hace paso a paso', 'De qué depende el precio', 'Errores que conviene evitar'][heads.length]);
  const body = heads
    .map(
      (h, i) => `<h2>${h}</h2>
<p>Cuando alguien busca ${k}, lo primero es entender su caso. No todas las personas parten del mismo punto, y por eso la respuesta corta casi siempre necesita un matiz. En este apartado repasamos lo que cambia de una situación a otra y qué conviene preguntar antes de decidir.</p>
<p>${['Lo habitual es empezar por una revisión tranquila. Con esa información se descartan las opciones que no encajan y se comparan las demás con calma.', 'El proceso se reparte en pocos pasos. Cada uno tiene un objetivo claro, y no se pasa al siguiente hasta comprobar que el anterior ha quedado bien.', 'El precio depende del tiempo, de los materiales y del seguimiento posterior. Por eso un presupuesto cerrado sin ver el caso suele quedarse corto.', 'El error más común es dejarlo para más adelante. Un pequeño control a tiempo evita la mayoría de los problemas y sale mucho más barato.', 'También conviene pedir las indicaciones por escrito. Así es más fácil seguirlas en casa y resolver las dudas que surgen después.'][i % 5]}</p>
<ul><li>Apunta tus dudas antes de la primera visita.</li><li>Pregunta qué incluye el servicio y qué no.</li><li>Pide que te expliquen los pasos con un ejemplo.</li></ul>`
    )
    .join('\n');
  const faq = (d.questions ?? []).slice(0, 3).map((q) => `<h3>${q}</h3>\n<p>Depende de cada caso, aunque hay una pauta sencilla: revisarlo con un profesional y seguir el calendario que se acuerde desde el principio.</p>`);
  const html = sanitizeArticleHtml(`<p>Esta guía explica ${k} con palabras sencillas: qué es, cómo se hace y en qué fijarse antes de decidir. Está pensada para quien empieza a informarse y quiere una respuesta clara.</p>\n${body}${faq.length ? `\n<h2>Preguntas frecuentes</h2>\n${faq.join('\n')}` : ''}`);
  const title = `${cap(k)}: guía clara para decidir`.slice(0, 120);
  return { title, meta: `Todo lo que conviene saber sobre ${k}, explicado paso a paso.`.slice(0, 170), slug: slugify(k), html, words: countWords(html) };
}
/** Borrador que no existe: dominio reservado para ejemplos, para que nadie lo confunda con una web real. */
export function demoDraft(briefId: string): { postId: number; editUrl: string } {
  const postId = (parseInt(briefId.replace(/-/g, '').slice(0, 7), 16) % 90_000) + 1000;
  return { postId, editUrl: `https://wordpress-demo.example/wp-admin/post.php?post=${postId}&action=edit` };
}
