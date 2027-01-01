import { describe, expect, it } from 'vitest';
import { desenvuelve, envueltos, esGoto, sitioDe } from '@/lib/agentes/goto-rules';
import { summarizeSerpItems } from '@/lib/agentes/integrations';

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
    expect(r.organic).toEqual([{ rank: 4, domain: 'cliente.es', url: `${G}a` }]);
  });
});
