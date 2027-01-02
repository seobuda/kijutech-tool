import { describe, expect, it } from 'vitest';
import { comparar, fallosDe, leerFuente, mirarPlugins, type Rango } from '@/lib/web/diagnostico/seguridad';
import { diagnosticar } from '@/lib/web/diagnostico/reglas';

const r = (hasta: string | null, mas: Partial<Rango> = {}): Rango => ({ desde: null, desdeOp: null, hasta, hastaOp: 'lt', nota: 5, cuenta: true, pica: true, ...mas });
const p = (carpeta: string, version: string, mas = {}) => ({ archivo: `${carpeta}/x.php`, nombre: carpeta, version, disponible: null, activo: true, ...mas });

describe('plugins con fallos conocidos', () => {
  it('compara versiones con más de tres números', () => {
    expect(comparar('3.20.0.1', '3.20.0.2')).toBeLessThan(0);
    expect(comparar('7.10', '7.9.5')).toBeGreaterThan(0);
    expect(comparar('2.0', '2')).toBe(0);
    expect(comparar('3.0-beta', '3.0')).toBeNull();
  });
  it('solo afirma lo que entiende', () => {
    expect(fallosDe('4.4.3', [r('4.4.4')])).toMatchObject({ cuantos: 1, arregla: '4.4.4', gravedad: 'aviso' });
    expect(fallosDe('4.4.4', [r('4.4.4')])).toBeNull();
    expect(fallosDe('4.4.4', [r('4.4.4', { hastaOp: 'le' })])).toMatchObject({ arregla: null });
    expect(fallosDe('1.0', [r('3.0', { desde: '2.0', desdeOp: 'ge' })])).toBeNull();
    for (const x of [r(null), r('9', { hastaOp: '??' }), r('9', { desde: 'x', desdeOp: 'ge' })]) expect(fallosDe('1.0', [x])).toBeNull();
    expect(fallosDe('1.0', [r('1.2'), r('1.10')])!.arregla).toBe('1.10');
  });
  it('lo más grave es lo que se ataca sin cuenta y sin que nadie pique', () => {
    const g = (mas: Partial<Rango>) => fallosDe('1', [r('2', mas)])!.gravedad;
    expect([g({ nota: 9.8, cuenta: false, pica: false }), g({ nota: 8.8, cuenta: true }), g({ nota: 5.3, cuenta: false, pica: false }), g({ nota: 6.1, cuenta: false, pica: true }), g({ nota: null, cuenta: null, pica: null })]).toEqual(['critico', 'importante', 'importante', 'aviso', 'aviso']);
  });
  it('lee la fuente: desconocido no es lo mismo que sin fallos', () => {
    const con = (vulnerability: unknown, name: string | null = 'X') => ({ error: 0, data: { name, vulnerability } });
    expect([leerFuente(con(null, null)), leerFuente({ error: 1 }), leerFuente('hola'), leerFuente(con(null))]).toEqual([null, null, null, []]);
    expect(leerFuente(con([{ operator: { min_version: null, min_operator: null, max_version: '2.1', max_operator: 'lt' }, impact: { cvss: { score: '9.8', pr: 'n', ui: 'n' } } }, { operator: { max_version: '1.0', max_operator: 'lt' }, impact: [] }]))).toEqual([
      { desde: null, desdeOp: null, hasta: '2.1', hastaOp: 'lt', nota: 9.8, cuenta: false, pica: false },
      { desde: null, desdeOp: null, hasta: '1.0', hastaOp: 'lt', nota: null, cuenta: null, pica: null }
    ]);
  });
  it('cuenta los desactivados, calla con los que no conoce y se rinde si la fuente está caída', async () => {
    const visto: string[] = [];
    const m = await mirarPlugins({ plugins: [p('uno', '1.0', { activo: false }), p('pago', '1.0'), p('kijutech-connector', '1.0'), { archivo: 'hello.php', nombre: 'Hello', version: '1' }, p('bien', '3.0')] }, async (n) => { visto.push(n); return n === 'pago' ? null : [r('2.0')]; }, 0);
    expect(visto).toEqual(['uno', 'pago', 'bien']);
    expect(m.fallos).toMatchObject([{ kind: 'web.plugin_con_fallo', severity: 'aviso', evidence: { archivo: 'uno/x.php', arregla: '2.0', apagado: true, detalle: expect.stringContaining('bórralo') } }]);
    expect([...m.dudosos]).toEqual(['web.plugin_con_fallo:pago/x.php']);
    let veces = 0;
    const caida = await mirarPlugins({ plugins: ['a1', 'b1', 'c1', 'd1', 'e1'].map((n) => p(n, '1.0')) }, async () => { veces++; throw new Error('caída'); }, 0);
    expect([veces, caida.fallos.length, caida.dudosos.size]).toEqual([3, 0, 5]);
  });
  it('el aviso no sale de las reglas de siempre: necesita la fuente', () => expect(diagnosticar([], { plugins: [p('uno', '1.0')] }, new Date()).map((f) => f.kind)).toEqual([]));
});
