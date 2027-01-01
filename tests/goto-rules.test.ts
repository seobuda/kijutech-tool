import { describe, expect, it, vi } from 'vitest';
import { desenvuelve, envueltos, esGoto, sitioDe } from '@/lib/agentes/goto-rules';
import { dataForSeoSerpResult, summarizeSerpItems } from '@/lib/agentes/integrations';
import { phoneHits } from '@/lib/seo/local/citas-zonas-rules';
import { readSerp } from '@/lib/seo/posiciones/rules';

/** Una cuenta que no existe: no hay credenciales ni se guarda nada. */
const TENANT = '00000000-0000-4000-8000-000000000000';
const G = 'https://google.com/goto?url=CAES';
describe('resultados de Google envueltos en un enlace suyo', () => {
  it('reconoce el envoltorio de cualquier país y no confunde una página de Google', () => {
    expect([`${G}a`, '/goto?url=CAESa', 'https://www.google.es/goto?url=x', 'https://www.google.co.uk/url?url=x'].every(esGoto)).toBe(true);
    expect(['https://support.google.com/goto?url=x', 'https://www.google.com/maps', 'https://ikea.com/goto?url=x', null, ''].some(esGoto)).toBe(false);
  });
  it('saca la web de la ruta visible o del nombre, y si no lo sabe no se la inventa', () => {
    const d = { url: `${G}a`, domain: 'google.com' };
    expect(sitioDe({ ...d, breadcrumb: 'https://www.ikea.com › es › cocinas' })).toBe('ikea.com');
    expect(sitioDe({ ...d, breadcrumb: 'www.cashew.sg > contact' })).toBe('cashew.sg');
    expect(sitioDe({ ...d, breadcrumb: '230+ comentarios', website_name: 'Reddit' })).toBe('reddit.com');
    expect(sitioDe({ ...d, breadcrumb: '3.7K visualizaciones · hace 5 años' })).toBe('');
    expect(sitioDe({ url: 'https://www.ikea.com/es/', domain: 'www.ikea.com' })).toBe('ikea.com');
    expect(sitioDe({ url: 'https://support.google.com/x', domain: 'support.google.com' })).toBe('support.google.com');
  });
  it('pone el destino a los resueltos, también dentro de un bloque', () => {
    const items = [{ url: `${G}a`, domain: 'google.com' }, { url: `${G}b`, domain: 'google.com' }, { url: 'https://otra.es/' }, { references: [{ url: `${G}a` }] }];
    expect(envueltos(items)).toEqual([`${G}a`, `${G}b`]);
    desenvuelve(items, new Map([[`${G}a`, 'https://www.revista.es/cocinas/'], [`${G}b`, 'no es una dirección']]));
    expect(items[0]).toEqual({ url: 'https://www.revista.es/cocinas/', domain: 'revista.es' });
    expect(items[1]).toEqual({ url: `${G}b`, domain: 'google.com' });
    expect(items[3].references![0].url).toBe('https://www.revista.es/cocinas/');
  });
  it('las posiciones ven la web del cliente aunque venga envuelta', () => {
    const r = summarizeSerpItems([{ type: 'organic', rank_group: 4, domain: 'google.com', url: `${G}a`, breadcrumb: 'https://cliente.es › servicios' }]);
    expect(r.organic).toEqual([{ rank: 4, domain: 'cliente.es', url: '' }]);
    // Sin saber qué página es, la posición cuenta y el enlace de Google no se guarda como si lo fuera.
    expect(readSerp(r, 'cliente.es', [])).toMatchObject({ position: 4, url: null, clientUrls: [], top10: ['cliente.es'], top10Urls: [] });
  });
  it('un teléfono publicado se cuenta aunque solo se sepa la web', () => {
    expect(phoneHits([{ url: '', domain: 'directorio.es', title: 'Llama al 600 111 222' }, { url: '', domain: '', title: '600111222' }], '600111222', 'cliente.es')).toEqual(['https://directorio.es/']);
  });
  it('si en vivo no acaba, la pide por la cola y espera a que esté', async () => {
    // Solo se acorta la espera entre preguntas: la base de datos necesita su reloj.
    const reloj = globalThis.setTimeout;
    vi.stubGlobal('setTimeout', (f: () => void, ms?: number) => reloj(f, ms === 10_000 ? 0 : ms));
    const pedidas: string[] = [];
    let cuerpo = '';
    let veces = 0;
    vi.stubGlobal('fetch', async (u: string, o?: { body?: string }) => {
      if (u.includes('task_post')) cuerpo = o?.body ?? '';
      pedidas.push(u.split('/organic/')[1]);
      if (u.includes('/live/')) throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
      if (u.includes('task_post')) return new Response(JSON.stringify({ tasks: [{ id: 'T1', status_code: 20100, cost: 0.0012 }] }));
      if (++veces === 1) throw new Error('corte de red');
      if (veces < 3) return new Response(JSON.stringify({ tasks: [{ status_code: 40602 }] }));
      return new Response(JSON.stringify({ cost: 0, tasks: [{ status_code: 20000, result: [{ items: [{ type: 'organic', rank_group: 1, rank_absolute: 1, domain: 'revista.es', url: 'https://revista.es/maceteros/', title: 'Maceteros' }] }] }] }));
    });
    const r = dataForSeoSerpResult(TENANT, { keyword: 'maceteros exterior', location: 'Spain', language: 'es' });
    expect(await r).toMatchObject({ organic: [{ rank: 1, domain: 'revista.es', url: 'https://revista.es/maceteros/' }], costUsd: expect.closeTo(0.0032, 6) });
    expect(JSON.parse(cuerpo)[0]).toMatchObject({ priority: 2, resolve_goto_urls: true });
    expect(pedidas).toEqual(['live/advanced', 'task_post', ...Array(3).fill('task_get/advanced/T1')]);
    vi.unstubAllGlobals();
  });
  it('sin resultados es una respuesta buena; un error del proveedor, no', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ cost: 0.002, tasks: [{ status_code: codigo, status_message: 'x', result: null }] })));
    let codigo = 40102;
    expect(await dataForSeoSerpResult(TENANT, { keyword: 'x', location: 'Spain', language: 'es' })).toEqual({ organic: [], localPack: [], costUsd: 0.002 });
    codigo = 50000;
    await expect(dataForSeoSerpResult(TENANT, { keyword: 'x', location: 'Spain', language: 'es' })).rejects.toThrow('50000');
    vi.unstubAllGlobals();
  });
});
