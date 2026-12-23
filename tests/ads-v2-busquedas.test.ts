// Ads v2 · Búsquedas: familias, juicio con pruebas (R6), «Qué significa» y permisos.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { palabras } from '@/lib/ads/cuenta-v2';
import { daResultados, porMoneda, familias, juicio, MIN_CLICS_FAMILIA, palabraDe, queSignifica, sinResultado, type BusquedaIn, type PropuestaIn } from '@/lib/ads/familias';

const p = palabras('tienda');
const b = (texto: string, clics: number, gasto: number, resultados = 0): BusquedaIn => ({ norm: texto, texto, clics, gasto, resultados });
const prop = (id: string, texto: string, extra: Partial<PropuestaIn> = {}): PropuestaIn => ({ id, accountId: 'c1', motive: 'gratis', text: texto, reason: 'busca algo gratis o casero («casera»)', normas: [texto], gasto: 1, ...extra });

describe('Ads v2 · Búsquedas · familias', () => {
  it('juzga la familia con todas las búsquedas que llevan la palabra, también las que Brain no proponía', () => {
    const [f] = familias([prop('1', 'casera con diarrea'), prop('2', 'casera recetas')], new Map([['c1', [b('casera con diarrea', 11, 0.39), b('casera recetas', 8, 0.22), b('comida casera para perros', 25, 10.94, 1), b('pienso', 90, 80)]]]));
    expect(f).toMatchObject({ palabra: 'casera', ids: ['1', '2'], propuestas: 2, clics: 44, resultados: 1 });
    expect(f.principal?.texto).toBe('comida casera para perros');
    expect(juicio(f, 67, p, 'EUR')).toMatchObject({ valor: 'no_excluir', confianza: 'confirmado' });
  });
  it('no mezcla cuentas ni motivos', () => {
    const fs = familias([prop('1', 'x gratis'), prop('2', 'x gratis', { accountId: 'c2' }), prop('3', 'empleo', { motive: 'empleo_curso', reason: 'busca empleo («empleo»)' })], new Map());
    expect(fs.map((f) => f.ids.length)).toEqual([1, 1, 1]);
  });
  it('saca la palabra de lo que guardó la regla', () => {
    expect(palabraDe({ motive: 'fuera_zona', text: 'x', reason: 'nombra Sevilla, fuera de la zona (Madrid)' })).toBe('Sevilla');
    expect(palabraDe({ motive: 'juez', text: 'x', reason: 'la IA dice «algo»' })).toBeNull();
    expect(palabraDe({ motive: 'gratis', text: 'x', reason: 'quiere hacerlo él mismo («cómo …»)' })).toBeNull();
  });
  it('sin clics suficientes no propone nada; con ellos, solo «probable»', () => {
    const f = { motive: 'gratis', clics: MIN_CLICS_FAMILIA - 1, gasto: 5, resultados: 0, principal: null };
    expect(juicio(f, null, p, 'EUR').valor).toBe('sin_pruebas');
    expect(juicio({ ...f, clics: MIN_CLICS_FAMILIA }, null, p, 'EUR')).toMatchObject({ valor: 'excluir', confianza: 'probable' });
    expect(juicio({ ...f, clics: 99, motive: 'fuera_zona' }, null, p, 'EUR').valor).toBe('por_comprobar');
    expect(juicio({ ...f, clics: 99, motive: 'competidor' }, null, p, 'EUR').valor).toBe('por_comprobar');
  });
  it('si vende pero muy caro, no recomienda dejarla sin más', () => {
    expect(juicio({ motive: 'gratis', clics: 80, gasto: 300, resultados: 1, principal: null }, 60, p, 'EUR').valor).toBe('por_comprobar');
  });
});

describe('Ads v2 · Búsquedas · lo que más gasta sin resultado', () => {
  it('solo búsquedas generales, sin resultado, con gasto y no excluidas', () => {
    const l = [{ ...b('marca', 9, 90), clase: 'marca' }, { ...b('vende', 9, 80, 2), clase: 'generico' }, { ...b('fuera', 9, 70), clase: 'generico' }, { ...b('poco', 1, 2), clase: 'generico' }, { ...b('esta', 75, 102), clase: 'generico' }];
    expect(sinResultado(l, new Set(['fuera'])).map((x) => x.texto)).toEqual(['esta']);
  });
  it('qué significa: lo esperable, el clic caro, la repetida y las pocas pruebas', () => {
    const m = { clicsPorResultado: 40, cpc: 0.64 };
    const una = b('comida natural para perros', 75, 60);
    expect(queSignifica(una, [], m, p, 'EUR')).toBe('Lo normal serían 2 ventas. Mira el anuncio y la página a la que lleva.');
    expect(queSignifica(b('comida perros natural', 32, 20), [una], m, p, 'EUR')).toBe('Lo mismo que «comida natural para perros».');
    expect(queSignifica(b('cara', 6, 38), [], m, p, 'EUR')).toContain('10 veces la media');
    expect(queSignifica(b('nueva', 5, 3), [], m, p, 'EUR')).toBe('Con 5 clics aún no se sabe nada.');
  });
});

describe('Ads v2 · Búsquedas · permisos', () => {
  const ads = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads');
  const cuenta = readFileSync(join(ads, 'cuentas', '[accountId]', 'busquedas', 'page.tsx'), 'utf8');
  const todas = readFileSync(join(ads, 'busquedas', 'page.tsx'), 'utf8');
  const botones = readFileSync(join(ads, 'cuentas', '[accountId]', 'busquedas', 'familia-acciones.tsx'), 'utf8');
  it('las dos páginas comprueban el permiso antes de leer', () => {
    for (const [src, carga] of [[cuenta, 'terminosPeriodo(user'], [todas, 'familiasCartera(user']]) {
      const cuerpo = src.slice(src.indexOf('export default'));
      expect(cuerpo.indexOf("requirePagePermission('view')")).toBeGreaterThan(0);
      expect(cuerpo.indexOf("requirePagePermission('view')")).toBeLessThan(cuerpo.indexOf(carga));
    }
  });
  it('excluir solo se ofrece a administración, con confirmación, y ningún botón aprueba varias familias', () => {
    expect(botones).toContain('const puedeExcluir = esAdmin && !da;');
    expect(botones.match(/\{puedeExcluir && recomendado/g)).toHaveLength(2);
    expect(botones.match(/decidir\('excluir'\)/g)).toHaveLength(1);
    for (const src of [botones, todas, cuenta]) expect(src).not.toMatch(/approveAdsTermGroupAction|decideAdsTermsAction/);
  });
  it('el aviso con «Deshacer» vive en la página, fuera de la tarjeta que desaparece', () => {
    for (const src of [cuenta, todas]) expect(src).toMatch(/<AvisosFamilias>[\s\S]*<\/AvisosFamilias>/);
    expect(botones.slice(botones.indexOf('export function FamiliaAcciones'))).not.toContain('Deshacer');
  });
  it('monedas distintas no se mezclan ni se ordenan juntas', () => {
    const g = porMoneda([{ m: 'USD', n: 9 }, { m: 'EUR', n: 5 }, { m: null, n: 7 }, { m: 'EUR', n: 1 }], (x) => x.m);
    expect(g.map((x) => [x.moneda, x.lista.map((y) => y.n)])).toEqual([['EUR', [5, 1]], [null, [7]], ['USD', [9]]]);
  });
  it('medio resultado ya cuenta como que la familia da resultados', () => {
    expect([0, 0.49, 0.5, 1].map((resultados) => daResultados({ resultados }))).toEqual([false, false, true, true]);
  });
  it('escribir en Google Ads pide administración en el servidor', () => {
    const w = readFileSync(join(process.cwd(), 'lib', 'ads', 'write-actions.ts'), 'utf8');
    for (const accion of ['prepareAdsNegativesAction', 'confirmAdsWriteAction']) expect(w.slice(w.indexOf(`function ${accion}`)).slice(0, 260)).toContain("requirePermission('admin')");
  });
});
