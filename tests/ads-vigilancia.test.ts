// Google Ads · Resumen de la cuenta · «Vigilancia de la cuenta» (3 dic 2026, pedido de Enric): orden por gravedad, recuento
// y tres a la vista; y las respuestas del chat, plegadas.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WATCH_VISIBLE, WatchPanel, watchSummary } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/watch-panel';

const at = '2026-12-03T10:00:00.000Z';
const rules = [
  { rule: 'a', label: 'Ritmo de gasto', outcome: 'ok', reason: null, at },
  { rule: 'b', label: 'Medición rota', outcome: 'no_comprobado', reason: 'ayer aún no está completo', at },
  { rule: 'c', label: 'Página de destino caída con gasto', outcome: 'hallazgo', reason: 'la página responde 404', at },
  { rule: 'd', label: 'Campaña parada', outcome: 'ok', reason: null, at },
  { rule: 'e', label: 'Cuenta sin servir', outcome: 'ok', reason: null, at }
];

describe('Ads · vigilancia de la cuenta', () => {
  it('ordena por gravedad (problemas, sin comprobar, bien) y cuenta cada grupo', () => {
    const s = watchSummary(rules);
    expect(s.sorted.map((r) => r.rule)).toEqual(['c', 'b', 'a', 'd', 'e']);
    expect(s.counts).toEqual({ mal: 1, sin_comprobar: 1, bien: 3 });
    expect(s.total).toBe(5);
  });
  it('pinta el donut con su texto, tres a la vista y el resto desplegable; el color nunca va solo', () => {
    const html = renderToStaticMarkup(createElement(WatchPanel, { rules }));
    expect(html).toContain('Vigilancia de la cuenta');
    expect(html).toContain('5 comprobaciones: 1 con problema, 1 sin comprobar y 3 sin incidencias');
    expect(html).toContain('id="reglas"');
    expect(WATCH_VISIBLE).toBe(3);
    expect(html).toContain('Ver las 5 comprobaciones');
    expect(html.indexOf('Página de destino caída con gasto')).toBeLessThan(html.indexOf('Medición rota'));
    expect(html.indexOf('Medición rota')).toBeLessThan(html.indexOf('<details'));
    expect(html).toContain('con problema');
    expect(html).toContain('sin comprobar');
  });
  it('expresa el objeto comprobado sin presentar una avería como positiva',()=>{
    const html=renderToStaticMarkup(createElement(WatchPanel,{rules:[{rule:'cuenta_no_sirve',label:'La cuenta no puede servir',outcome:'ok',at,reason:null}]}));
    expect(html).toContain('Estado de la cuenta');
    expect(html).toContain('sin incidencias');
    expect(html).not.toContain('no puede servir');
  });
  it('sin evaluar todavía lo dice', () => {
    expect(renderToStaticMarkup(createElement(WatchPanel, { rules: [] }))).toContain('Aún sin evaluar');
  });
});

describe('Ads · «Pregunta a la IA»: respuestas plegadas', () => {
  it('cada pregunta es un botón que despliega su respuesta; la recién preguntada queda abierta', () => {
    const src = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/expert-ask.tsx'), 'utf8');
    expect(src).toContain('aria-expanded={open}');
    expect(src).toContain('setOpenId(r.id);');
    expect(src).toContain('{!open ? null :');
    expect(src).toContain('}, [count]);');
  });
});
