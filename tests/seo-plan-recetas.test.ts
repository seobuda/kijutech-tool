// Cada técnica a la que apunta un tipo de hallazgo tiene receta en el plan (si no, el plan fallaría al agrupar).
import { describe, expect, it } from 'vitest';
import { BATCH, buildPlan, KIND_TECHNIQUE, MIN_PLANTILLA, NO_PROPOSAL, techniqueRecipe } from '@/lib/seo/plan/rules';
import { auditCrawl } from '@/lib/seo/salud/audit-rules';
import { stepsOf } from '@/lib/seo/tareas/rules';

describe('recetas del plan', () => {
  it('ninguna técnica sin receta', () => {
    for (const [kind, tech] of Object.entries(KIND_TECHNIQUE)) {
      expect(techniqueRecipe(tech), `${kind} → ${tech}`).toBeTruthy();
      const drafts = buildPlan([{ id: `f-${kind}`, kind, severity: 'aviso', url: 'https://w.es/x', query: null, value: null, evidence: {} }] as never, new Map(), null);
      if (NO_PROPOSAL.has(kind)) expect(drafts, kind).toEqual([]);
      else expect(drafts.length, `${kind} → ${tech}`).toBeGreaterThan(0);
    }
  });
  it('cerrar la web solo a los que entrenan modelos no es un trabajo', () => {
    const plan = (severity: 'info' | 'aviso') => buildPlan([{ id: 'a', kind: 'seo.ai_crawlers_blocked', severity, url: 'https://w.es/robots.txt' }], new Map(), null).map((d) => d.technique);
    expect([plan('info'), plan('aviso')]).toEqual([[], ['robots_corregido']]);
  });
  it('las redirecciones se cuentan como redirecciones: las páginas que hay que tocar son otras', () => {
    const titulo = (n: number) => buildPlan(Array.from({ length: n }, (_, i) => ({ id: `${i}`, kind: 'seo.link_to_redirect', severity: 'info' as const, url: `https://w.es/vieja-${i}` })), new Map(), null)[0].title;
    expect([titulo(1), titulo(3)]).toEqual(['Corregir 1 redirección', 'Corregir 3 redirecciones']);
  });
  // Las reseñas dependen del cliente: van por su programa, no por el plan (Enric, 26 dic 2026). Otra excepción se decide aquí.
  it('solo los avisos de reseñas se quedan sin propuesta', () => {
    expect([...NO_PROPOSAL].sort()).toEqual(['seo.reviews_behind', 'seo.reviews_stalled']);
  });
});

describe('páginas que no deben posicionar', () => {
  const W = 'https://w.es';
  const f = (kind: string, path: string) => ({ id: `${kind}:${path}`, kind, severity: 'aviso' as const, url: `${W}${path}` });
  const tecnicas = (kind: string, path: string) => buildPlan([f(kind, path)], new Map(), null).map((d) => d.technique);
  const TEXTOS = ['seo.thin_content', 'seo.title_missing', 'seo.meta_description_missing', 'seo.h1_missing'];

  it('ni contenido, ni título, ni descripción, ni H1', () => {
    const fuera = ['/checkout', '/order-failed', '/order-confirmation/', '/gracias-por-contactarnos', '/carrito/', '/es/carrito', '/mi-cuenta/pedidos', '/aviso-legal', '/politica-de-privacidad/', '/pol%C3%ADtica-de-cookies', '/politica-privacidad', '/terminos-y-condiciones'];
    for (const p of fuera) for (const k of TEXTOS) expect(tecnicas(k, p), `${k} ${p}`).toEqual([]);
    // Un error en ellas sí se arregla.
    expect(tecnicas('seo.http_5xx', '/checkout')).toEqual(['error_servidor_corregido']);
  });
  it('contacto lleva título y descripción, pero no se le pide más texto', () => {
    expect(TEXTOS.map((k) => tecnicas(k, '/contacto/'))).toEqual([[], ['titulo_reescrito'], ['meta_descripcion'], ['encabezados']]);
  });
  it('casa segmentos enteros de la ruta, no trozos', () => {
    for (const p of ['/como-elegir-un-carrito-de-bebe', '/blog/cookies', '/abogados/legal/herencias/', '/condiciones/dolor-de-espalda/', '/registro/marcas/', '/servicios/legal/', '/asesoria-legal-empresas', '/lentes-de-contacto', '/checkout-express-para-tiendas', '/']) {
      expect(tecnicas('seo.thin_content', p), p).toEqual(['contenido_ampliado']);
    }
  });
  it('un título repetido lo representa la página que sí debe posicionar', () => {
    const page = (path: string) => ({ url: `${W}${path}`, urlHash: path, statusCode: 200, redirectTo: null, contentType: 'text/html', title: 'Igual', metaDescription: 'Igual', h1: ['x'], canonical: null, robotsMeta: null, xRobots: null, wordCount: 500, contentHash: path, simhash: null, depth: 1, inSitemap: false, jsonld: null, schemaTypes: null, imagesWithoutAlt: 0, error: null });
    const out = auditCrawl({ rootUrl: `${W}/`, pages: [page('/checkout'), page('/reformas')], inlinks: new Map(), truncated: false });
    for (const k of ['seo.title_duplicate', 'seo.meta_description_duplicate']) expect(out.find((x) => x.kind === k)?.url, k).toBe(`${W}/reformas`);
  });
});

describe('el mismo H1 sobrante en muchas páginas', () => {
  const f = (i: number, h1: string[] | null) => ({ id: `h${i}`, kind: 'seo.h1_multiple', severity: 'info' as const, url: `https://w.es/p${i}`, h1 });
  const muchas = (n: number) => Array.from({ length: n }, (_, i) => f(i, [`Artículo ${i}`, i % 2 ? '0 comentarios' : ' 3  Comentarios ']));

  it('es un solo arreglo de la plantilla, lo dice y cubre todas las páginas', () => {
    const plan = buildPlan(muchas(BATCH + 8), new Map(), null);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ technique: 'h1_comentarios', urls: [], estHours: 0.5 });
    expect(plan[0].title).toBe('Quitar el H1 de los comentarios (48 páginas)');
    expect(plan[0].findingIds).toHaveLength(BATCH + 8);
    expect(plan[0].evidence.pagesTotal).toBe(BATCH + 8);
  });
  it('lo que hay que mirar página a página sigue en su propuesta', () => {
    const plan = buildPlan([...muchas(MIN_PLANTILLA), f(90, ['Uno', 'Dos']), f(91, ['Uno más', 'Otro', '0 comentarios']), f(92, null)], new Map(), null);
    expect(plan.find((d) => d.technique === 'h1_comentarios')!.findingIds).toHaveLength(MIN_PLANTILLA);
    expect(plan.find((d) => d.technique === 'encabezados')!.findingIds.sort()).toEqual(['h90', 'h91', 'h92']);
  });
  it('«1 Comentario» es el mismo rótulo, y otro H1 repetido sigue siendo de la plantilla', () => {
    const plan = buildPlan([...muchas(MIN_PLANTILLA), f(90, ['Uno', '1 Comentario']), ...Array.from({ length: MIN_PLANTILLA }, (_, i) => f(20 + i, [`Servicio ${i}`, 'Mi empresa']))], new Map(), null);
    expect(plan.find((d) => d.technique === 'h1_comentarios')!.findingIds).toHaveLength(MIN_PLANTILLA + 1);
    expect(plan.find((d) => d.technique === 'web_cambio')!.title).toBe(`Quitar de la plantilla el H1 «Mi empresa» (${MIN_PLANTILLA} páginas)`);
  });
  it('una página con solo rótulos no rompe el plan ni se pierde', () => {
    const plan = buildPlan([...muchas(MIN_PLANTILLA), f(90, ['Comentarios', '0 comentarios'])], new Map(), null);
    expect(plan.find((d) => d.technique === 'h1_comentarios')!.findingIds).toHaveLength(MIN_PLANTILLA);
    expect(plan.find((d) => d.technique === 'encabezados')!.findingIds).toEqual(['h90']);
    expect(plan).toHaveLength(2);
  });
  it('en pocas páginas no se da por hecho que sea la plantilla', () => {
    expect(buildPlan(muchas(MIN_PLANTILLA - 1), new Map(), null).map((d) => d.technique)).toEqual(['encabezados']);
  });
});

describe('títulos largos por la misma coletilla', () => {
  const COLA = ' - Revista de Belleza y Cuidado Personal | MuyNoni';
  const f = (i: number, titulo: string | null) => ({ id: `t${i}`, kind: 'seo.title_long', severity: 'info' as const, url: `https://w.es/p${i}`, titulo });
  const muchas = (n: number, cola = COLA) => Array.from({ length: n }, (_, i) => f(i, `Tema ${i}${i % 2 ? ' - una guía' : ''}${cola}`));
  it('es un solo arreglo del plugin de SEO; los que ni así caben se escriben de nuevo', () => {
    const plan = buildPlan([...muchas(MIN_PLANTILLA), f(90, `${'Un título larguísimo de verdad '.repeat(2)}que no cabe${COLA}`), f(91, null)], new Map(), null);
    const uno = plan.find((d) => d.technique === 'coletilla_titulos')!;
    expect(uno).toMatchObject({ title: `Acortar la coletilla de los títulos (${MIN_PLANTILLA} páginas)`, urls: [], estHours: 0.5 });
    expect(uno.description).toContain('«- Revista de Belleza y Cuidado Personal | MuyNoni»');
    // La tarea enseña estos pasos, con la coletilla y la marca de la web.
    const pasos = stepsOf(uno.description);
    expect(pasos.slice(0, 6)).toEqual(expect.arrayContaining([expect.stringContaining('Revista de Belleza'), expect.stringContaining('en su lugar «MuyNoni»')]));
    expect(pasos.slice(0, 6).every((p) => p.split(/\s+/).length <= 20)).toBe(true);
    expect(plan.find((d) => d.technique === 'titulo_reescrito')!.findingIds.sort()).toEqual(['t90', 't91']);
  });
  it('con pocas páginas, o sin una marca corta clara, no se propone', () => {
    for (const fs of [muchas(MIN_PLANTILLA - 1), muchas(8, ' - Reformas integrales y construcciones García y Asociados'), muchas(8, ' | Muebles | Envío gratis en 24 horas en toda España')]) expect(buildPlan(fs, new Map(), null).map((d) => d.technique)).toEqual(['titulo_reescrito']);
  });
});
