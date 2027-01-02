// SEO parte 12 · panel en vivo e informe mensual (27 nov 2026; docs/DISENO-SEO-CIERRE.md §D con la auditoría Opus).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOUNDATIONS } from '@/lib/seo/estrategia/caso-rules';
import { TECHNIQUES } from '@/lib/core/techniques';
import { hechoParaCliente, hechoPorPagina, PARA_CLIENTE, vieneParaCliente } from '@/lib/seo/vivo/para-cliente';
import { monthlyReportText } from '@/lib/seo/vivo/report-rules';

const base = {
  clientName: 'Taller Rius',
  monthLabel: 'noviembre de 2026',
  leads: { connected: true, month: 12, prev: 10, organic: 7, topPages: [{ url: 'tallerrius.com/itv', n: 5 }] },
  gsc: { clicks: 400, prevClicks: 500, impressions: 9000 },
  positions: { top3: 4, top10: 9, tracked: 20 },
  ai: { share: 0.25, answers: 40 },
  work: [{ title: 'Página de demanda', verdict: 'funciono' }, { title: 'Enlazado interno', verdict: null }],
  next: ['Reescribir títulos']
};

describe('informe mensual: texto determinista', () => {
  it('cifras con su comparación y sin atribuir causas', () => {
    const r = monthlyReportText(base);
    expect(r.subject).toBe('Taller Rius: resumen SEO de noviembre de 2026');
    expect(r.body).toContain('Contactos por formularios (web y anuncios): 12 (+20 % frente al mes anterior), de ellos 7 llegados desde Google');
    expect(r.body).toContain('Visitas desde Google: 400 (-20 % frente al mes anterior)');
    expect(r.body).toContain('9 están en la primera página');
    expect(r.body).toContain('en el 25 % de las respuestas');
    expect(r.body).toContain('Página de demanda: ha funcionado');
    expect(r.body).toContain('QUÉ VIENE');
    expect(r.body).not.toMatch(/gracias a|debido a nuestro/i);
  });
  it('una búsqueda en singular y con su día', () => {
    expect(monthlyReportText({ ...base, positions: { top3: 1, top10: 1, tracked: 27, asOf: '2027-01-02' } }).body).toContain('De las 27 búsquedas que seguimos, una está en la primera página de Google y una entre los tres primeros resultados, mirado el 2 de enero.');
    expect(monthlyReportText({ ...base, positions: { top3: 0, top10: 0, tracked: 5 } }).body).toContain('ninguna está en la primera página de Google.');
  });
  it('a un cliente se le habla sin palabras del oficio, y cada trabajo tiene su frase', () => {
    const suyas = TECHNIQUES.filter((t) => t.domain === 'seo').map((t) => t.key);
    expect(suyas.filter((k) => !PARA_CLIENTE[k])).toEqual([]);
    for (const [k, x] of Object.entries(PARA_CLIENTE)) expect(x, k).not.toMatch(/\bH1\b|canonical|schema|sitemap|noindex|nofollow|meta|landing|404|robots|plugin|CTR|SEO|encargo/i);
  });
  it('junta los trabajos iguales, suma sus páginas y no mezcla resultados', () => {
    const t = (technique: string, urls: string[], verdict: string | null = 'pendiente') => ({ technique, title: 'Cambio a medida', urls, verdict });
    expect(hechoParaCliente([t('meta_descripcion', ['a', 'b']), t('meta_descripcion', ['b', 'c'], 'funciono'), t('encabezados', ['a']), t('web_cambio', []), t('otra', [])])).toEqual([
      { title: 'Descripciones nuevas para los resultados de Google (3 páginas)', verdict: null },
      { title: 'Titulares ordenados dentro de las páginas', verdict: 'pendiente' },
      { title: 'Cambio a medida', verdict: 'pendiente' }
    ]);
    expect(vieneParaCliente([{ technique: 'encabezados', title: 'Ordenar el H1 de 6 páginas' }, { technique: 'encabezados', title: 'Ordenar el H1 de 2 páginas' }, { technique: 'web_cambio', title: 'Medir los contactos de la web' }, { technique: 'web_cambio', title: 'Quitar de la plantilla el H1 «Logo» (12 páginas)' }, { technique: 'otra', title: 'Cosa interna' }])).toEqual(['Titulares ordenados dentro de las páginas', 'Contar los contactos que llegan desde la web', 'Un fallo que se repetía en muchas páginas']);
    // Los trabajos de base tienen todos la suya.
    for (const f of Object.values(FOUNDATIONS)) expect(vieneParaCliente([f])[0], f.title).not.toBe(f.title === 'Tener la web en marcha' ? '' : f.title);
  });
  it('cuenta lo hecho en cada página, sin repetir y con un tope', () => {
    const t = (technique: string, urls: string[]) => ({ technique, title: 'Cosa', urls, verdict: null });
    const pages = hechoPorPagina([t('meta_descripcion', ['https://a.es/itv/', 'https://a.es/']), t('encabezados', ['https://a.es/itv']), t('encabezados', ['https://a.es/itv/', 'no es una dirección']), t('otra', ['https://a.es/x/']), t('nap_antiguo_corregido', ['https://directorio.com/empresas/a-123', 'https://directorio.com/'])], 'https://www.a.es');
    expect(pages).toEqual([{ pagina: '/itv', hecho: ['Descripciones nuevas para los resultados de Google', 'Titulares ordenados dentro de las páginas'] }, { pagina: 'La portada', hecho: ['Descripciones nuevas para los resultados de Google'] }]);
    expect(monthlyReportText({ ...base, pages }).body).toContain('PÁGINA POR PÁGINA\n- /itv: descripciones nuevas para los resultados de Google; titulares ordenados dentro de las páginas.\n- La portada:');
    expect(monthlyReportText({ ...base, pages: Array.from({ length: 11 }, (_, i) => ({ pagina: `/p${i}`, hecho: ['Algo'] })) }).body).toContain('- Y otras 3 páginas más.');
    expect(monthlyReportText(base).body).not.toContain('PÁGINA POR');
    expect(hechoPorPagina([t('encabezados', ['https://a.es/?page_id=12'])], 'https://a.es').map((x) => x.pagina)).toEqual(['/?page_id=12']);
    expect(hechoPorPagina([t('encabezados', ['https://a.es/'])], null)).toEqual([]);
  });
  it('sin GoHighLevel ni datos, no inventa', () => {
    const r = monthlyReportText({ ...base, leads: { connected: false, month: 0, prev: 0, organic: 0, topPages: [] }, gsc: { clicks: null, prevClicks: null, impressions: null }, positions: null, ai: null, work: [], next: [] });
    expect(r.body).not.toContain('Contactos');
    expect(r.body).toContain('Aún no hay datos suficientes de este mes');
    expect(r.body).toContain('nos hemos centrado en vigilar');
    expect(r.body).not.toContain('QUÉ VIENE');
  });
});

describe('informe mensual: nunca sale solo (auditoría, grave 1)', () => {
  it('el borrador va siempre con aprobación forzada y una vez por proyecto y mes', () => {
    const src = readFileSync('lib/seo/vivo/vivo.ts', 'utf8');
    const call = src.slice(src.indexOf('createClientMessage({'), src.indexOf('});', src.indexOf('createClientMessage({')));
    expect(call).toContain('forceApproval: true');
    expect(call).toMatch(/dedupeKey: `informe:\$\{projectId\}:/);
  });
});
