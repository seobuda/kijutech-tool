// SEO parte 7 (demanda): reglas puras.
import { describe, expect, it } from 'vitest';
import { buscaPagina, closestTopic, demandWithoutPage, filterIdeas, isNoise, keywordKey, sameIntentPairs, serpIntent, topicVolume, urlType } from '@/lib/seo/demanda/rules';
import { conCorrecciones, faltaAgrupar, temasSinPagina, validaTemas } from '@/lib/seo/demanda/agrupar-rules';
import { SEO_KINDS } from '@/lib/seo/salud/kinds';
import { KIND_TECHNIQUE } from '@/lib/seo/plan/rules';
import { TECHNIQUE_BY_KEY } from '@/lib/core/techniques';

describe('normalizar y volumen de un tema', () => {
  it('variantes cercanas comparten clave', () => {
    expect(keywordKey('Fontaneros Sabadell')).toBe(keywordKey('fontanero en sabadell'));
    expect(keywordKey('reforma cocina')).toBe(keywordKey('cocina reforma'));
  });
  it('el volumen no se infla con variantes (máximo por clave, suma entre claves)', () => {
    const vol = new Map([
      [keywordKey('fontanero sabadell'), 320],
      [keywordKey('desatascos sabadell'), 90]
    ]);
    expect(topicVolume(['fontanero sabadell', 'fontaneros sabadell', 'desatascos sabadell'], (k) => vol.get(k))).toBe(410);
    expect(topicVolume(['nada'], () => null)).toBeNull();
  });
});

describe('intención por la SERP', () => {
  it('tipo de URL', () => {
    expect(urlType('https://www.habitissimo.es/presupuestos/x')).toBe('directorio');
    expect(urlType('https://w.es/blog/como-elegir-caldera')).toBe('articulo');
    expect(urlType('https://w.es/fontanero-sabadell')).toBe('servicio');
    expect(isNoise('https://es-es.facebook.com/x')).toBe(true);
  });
  it('local, informacional, transaccional y mixta', () => {
    expect(serpIntent(['https://a.es/'], ['local_pack'], 'fontanero').intent).toBe('local');
    const arts = Array.from({ length: 6 }, (_, i) => `https://s${i}.es/blog/guia-${i}`).concat(['https://a.es/', 'https://b.es/']);
    expect(serpIntent(arts, [], 'cuánto cuesta una reforma').intent).toBe('informacional');
    const serv = Array.from({ length: 8 }, (_, i) => `https://s${i}.es/servicio`);
    expect(serpIntent(serv, [], 'empresa reformas').intent).toBe('transaccional');
  });
});

describe('validación de temas con la SERP', () => {
  const urls = (p: string, n: number) => Array.from({ length: n }, (_, i) => `https://comp${i}.es/${p}`);
  const shared = urls('x', 5);
  it('misma intención: 4+ URLs compartidas, páginas distintas', () => {
    const t = [
      { topicKey: 'a', name: 'reformas cocina', url: 'https://w.es/cocinas', position: 8, top10: [...shared, ...urls('a', 5)] },
      { topicKey: 'b', name: 'reforma de cocinas', url: 'https://w.es/reforma-cocina', position: 12, top10: [...shared, ...urls('b', 5)] }
    ];
    expect(sameIntentPairs(t, 'w.es', new Set())).toHaveLength(1);
    // Directorios y la propia web no cuentan.
    const noisy = [
      { ...t[0], top10: ['https://www.habitissimo.es/1', 'https://www.facebook.com/2', 'https://w.es/3', 'https://www.paginasamarillas.es/4', 'https://www.cronoshare.com/5', ...urls('a', 5)] },
      { ...t[1], top10: ['https://www.habitissimo.es/1', 'https://www.facebook.com/2', 'https://w.es/3', 'https://www.paginasamarillas.es/4', 'https://www.cronoshare.com/5', ...urls('b', 5)] }
    ];
    expect(sameIntentPairs(noisy, 'w.es', new Set())).toHaveLength(0);
    // Las dos en el top 3, o con canibalización abierta: no.
    expect(sameIntentPairs(t.map((x) => ({ ...x, position: 2 })), 'w.es', new Set())).toHaveLength(0);
    expect(sameIntentPairs(t, 'w.es', new Set(['https://w.es/cocinas']))).toHaveLength(0);
  });
});

it('una cadena ajena no es demanda suya, salvo que trabaje con ella', () => {
  const ideas = [{ keyword: 'montador muebles ikea', volume: 500, cpc: null, competition: null }];
  const o = { competitorTokens: [], avoid: [], known: new Set<string>() };
  expect(filterIdeas(ideas, o)).toEqual([]);
  expect(filterIdeas(ideas, { ...o, suyo: 'Montaje de muebles de IKEA' })).toHaveLength(1);
  expect(filterIdeas([{ ...ideas[0], keyword: 'perfumes primor' }], { ...o, suyo: 'Productos primordiales' })).toEqual([]);
});

describe('búsquedas juntas en temas', () => {
  const ideas = ['deco habitacion matrimonio', 'dormitorio matrimonio moderno', 'diseñador de baños', 'cocinas con isla', 'salones pequeños'].map((keyword, i) => ({ keyword, volume: 1000 - i * 100 }));
  const paginas = [{ url: '/islas', title: 'Islas que enamoran', h1: null, mainQuery: null }];
  const raw = { temas: [
    { titulo: 'Ideas para decorar el dormitorio de matrimonio', busquedas: [2, 1, 99], pagina: 0, encaja: true, motivo: 'x' },
    { titulo: 'Diseñadores de baños', busquedas: [3, 1], pagina: 0, encaja: false, motivo: 'Busca un profesional' },
    { titulo: 'Cocinas con isla', busquedas: [4], pagina: 1, encaja: true }
  ] };
  it('cada búsqueda en un tema y solo en uno; la que se deja la IA no se pierde', () => {
    const t = validaTemas(raw, ideas, paginas);
    expect(t.map((x) => [x.claves.length, x.url, x.encaja])).toEqual([[2, null, true], [1, null, false], [1, '/islas', true]]);
    // Si se deja casi todas, no es una ordenación.
    expect(validaTemas({ temas: raw.temas.slice(2) }, ideas, paginas)).toEqual([]);
    expect(validaTemas({ temas: 'no' }, ideas, paginas)).toEqual([]);
  });
  it('un artículo por tema: ni el que ya tiene página, ni el que no es para la web', () => {
    const g = { h: 'h', temas: validaTemas(raw, ideas, paginas) };
    expect(temasSinPagina(ideas, paginas, g)).toEqual([{ keyword: 'deco habitacion matrimonio', volume: 1000, titulo: 'Ideas para decorar el dormitorio de matrimonio', otras: ['dormitorio matrimonio moderno'] }, { keyword: 'salones pequeños', volume: 600, titulo: 'Salones pequeños', otras: [] }]);
    // La página que puso ya no está: el tema vuelve a pedir una.
    expect(temasSinPagina(ideas, [{ ...paginas[0], url: '/otra' }], g).map((t) => t.titulo)).toContain('Cocinas con isla');
    // Una persona dice que sí es para la web.
    expect(conCorrecciones(g, { [g.temas[1].claves[0]]: 'hoy' }).temas[1].encaja).toBe(true);
    // Descartada la principal, el tema sigue con la otra y no hace falta volver a preguntar.
    expect(temasSinPagina(ideas.slice(1), paginas, g)[0]).toMatchObject({ keyword: 'dormitorio matrimonio moderno', otras: [] });
    expect(faltaAgrupar(g, 'h', ideas.slice(1, 4))).toBe(false);
    expect(faltaAgrupar(g, 'h', ideas)).toBe(true);
    // La que Brain ya vio y dejó fuera no se vuelve a pagar.
    expect(faltaAgrupar({ ...g, vistas: ideas.map((i) => keywordKey(i.keyword)) }, 'h', ideas)).toBe(false);
    expect(faltaAgrupar(g, 'h', [...ideas, { keyword: 'sofás cama', volume: 10 }])).toBe(true);
    expect(faltaAgrupar(g, 'otra', ideas)).toBe(true);
  });
});

describe('ideas', () => {
  it('filtra marcas de la competencia, largas, sin volumen y conocidas', () => {
    const ideas = [
      { keyword: 'fontanero sabadell', volume: 300, cpc: 2, competition: 'high' },
      { keyword: 'fontaneria garcia sabadell', volume: 50, cpc: 1, competition: 'low' },
      { keyword: 'x'.repeat(90), volume: 10, cpc: null, competition: null },
      { keyword: 'desatascos baratos', volume: 0, cpc: null, competition: null },
      { keyword: 'fontaneros sabadell', volume: 290, cpc: 2, competition: 'high' }
    ];
    const out = filterIdeas(ideas, { competitorTokens: [['fontaneria', 'garcia']], avoid: [], known: new Set() });
    expect(out.map((i) => i.keyword)).toEqual(['fontanero sabadell']);
  });
  it('quien busca una cadena por su nombre no es demanda propia', () => {
    const k = (keyword: string) => ({ keyword, volume: 100, cpc: null, competition: null });
    expect(filterIdeas([k('sombrillas en leroy merlin'), k('jysk maceteros'), k('sombrillas de jardín')], { competitorTokens: [], avoid: [], known: new Set() }).map((i) => i.keyword)).toEqual(['sombrillas de jardín']);
  });
  it('reconoce la página que ya responde por su título o su H1', () => {
    const p = { url: '/cocinas', title: 'Cocinas modernas: 20 ideas', h1: 'Diseño de cocinas', mainQuery: null };
    const tiene = buscaPagina([p]);
    expect(tiene('cocina moderna')).toBe(p);
    expect(tiene('cocinas modernas con isla')).toBeUndefined();
    expect(buscaPagina([])('cocina')).toBeUndefined();
    // En un negocio de servicios, un artículo no responde a quien quiere contratar.
    const art = { title: 'Cuánto cuesta reformar un baño en Reus', h1: null, mainQuery: null, pageType: 'articulo' };
    expect(buscaPagina([art], false)('reformar baño reus')).toBeUndefined();
    expect(buscaPagina([art], false)('cuanto cuesta reformar baño reus')).toBe(art);
    expect(buscaPagina([art])('reformar baño reus')).toBe(art);
  });
  it('tema más parecido y demanda sin página', () => {
    expect(closestTopic('reforma cocina sabadell', [{ topicKey: 't1', queries: ['reformas de cocina sabadell'] }, { topicKey: 't2', queries: ['baños'] }])).toBe('t1');
    expect(closestTopic('pintor', [{ topicKey: 't1', queries: ['reformas de cocina'] }])).toBeNull();
    const f = demandWithoutPage([
      { keyword: 'a', volume: 100, topicHasPage: false, intent: null },
      { keyword: 'b', volume: 100, topicHasPage: true, intent: null },
      { keyword: 'c', volume: 10, topicHasPage: false, intent: null }
    ]);
    expect(f.map((x) => x.query)).toEqual(['a']);
    expect(f[0].value).toBe(5);
  });
});

describe('tipos y técnicas de la parte 7', () => {
  it('cada tipo nuevo existe y tiene técnica', () => {
    for (const k of ['seo.serp_same_intent', 'seo.demand_no_page']) {
      expect(SEO_KINDS.some((x) => x.kind === k)).toBe(true);
      expect(TECHNIQUE_BY_KEY.has(KIND_TECHNIQUE[k])).toBe(true);
    }
  });
});
