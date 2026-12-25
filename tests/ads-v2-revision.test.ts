// Ads v2 · Revisión de la cuenta: qué contesta Brain y qué no (R1), y permisos.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { motivoSinRitmo } from '@/lib/ads/cartera-rules';
import { cambiosAjenos, pasoDinero, pasoMedicion, type DineroIn } from '@/lib/ads/revision-v2';

const base: DineroIn = { proyeccion: 3703, previsto: 3666, ratio: 1.01, banda: 0.1, motivo: null, coste: 61, objetivo: { valor: 53, pactado: false } };

describe('Ads v2 · Revisión · lo que contesta Brain', () => {
  it('la medición solo se da por buena si está sana', () => {
    expect(pasoMedicion({ estado: 'sana', nota: null, diasCon: 10, dias: 13 }, 'tienda')).toMatchObject({ contestado: true, confianza: 'confirmado' });
    expect(pasoMedicion({ estado: 'sin_datos', nota: 'sin datos para afirmar: no hay acciones', diasCon: 3, dias: 13 }, null).respuestas[0].detalle).toBe('Sin datos para afirmar: no hay acciones. 3 de los últimos 13 días que cuentan tuvieron alguna.');
    // Rota: la nota habla de otras acciones y no explica la rotura.
    expect(pasoMedicion({ estado: 'rota', nota: 'sin datos para afirmar: Lead form', diasCon: null, dias: 0 }, 'contactos').respuestas[0].detalle).toBe('Puede haber un fallo al contar leads: compruébalo antes de seguir.');
    for (const estado of ['rota', 'sin_datos', 'no_comprobado', 'sin_evaluar'] as const) expect(pasoMedicion({ estado, nota: null, diasCon: null, dias: 0 }, 'tienda').contestado).toBe(false);
  });
  it('sin objetivo pactado no juzga el coste: solo orienta', () => {
    const p = pasoDinero(base, 'tienda', 'EUR');
    expect(p.contestado).toBe(true);
    expect(p.respuestas[0]).toMatchObject({ texto: 'Gasto: bien.', tono: 'bien' });
    expect(p.respuestas[1]).toMatchObject({ texto: 'Coste por venta: no se puede decir.', tono: 'aviso' });
  });
  it('con objetivo pactado sí lo juzga', () => {
    expect(pasoDinero({ ...base, objetivo: { valor: 53, pactado: true } }, 'contactos', 'EUR').respuestas[1]).toMatchObject({ texto: 'Coste por lead: por encima.', tono: 'mal' });
  });
  it('sin ritmo o sin coste no queda contestado (desconocido no es cero)', () => {
    const pronto = motivoSinRitmo({ reference: { amount: 1000, mode: 'acuerdo' }, paceComplete: true, paceEarly: true, pacePending: true })!.frase;
    expect(pasoDinero({ ...base, motivo: pronto }, 'tienda', 'EUR')).toMatchObject({ contestado: false, respuestas: [{ detalle: 'Aún es pronto para saber cómo acabará el mes.' }, {}] });
    expect(pasoDinero({ ...base, coste: null }, 'tienda', 'EUR').contestado).toBe(false);
  });
  it('sin tipo de cuenta no habla de leads ni de ventas', () => {
    expect(JSON.stringify([pasoDinero(base, null, 'EUR'), pasoMedicion({ estado: 'sana', nota: null, diasCon: 3, dias: 13 }, null)])).not.toMatch(/lead|venta/i);
  });
  it('solo hay que mirar los cambios que no hizo la agencia; los sin identificar también', () => {
    expect(cambiosAjenos(['agencia', 'google', 'cliente', 'desconocido', 'herramienta'].map((actor) => ({ actor }))).map((c) => c.actor)).toEqual(['google', 'cliente', 'desconocido']);
  });
});

describe('Ads v2 · Revisión · permisos', () => {
  const src = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'revision', 'page.tsx'), 'utf8');
  it('comprueba el permiso antes de leer y terminar pide `edit` en el servidor', () => {
    const cuerpo = src.slice(src.indexOf('export default'));
    expect(cuerpo.indexOf("requirePagePermission('view')")).toBeLessThan(cuerpo.indexOf('accountDetail('));
    const acciones = readFileSync(join(process.cwd(), 'lib', 'ads', 'revision-actions.ts'), 'utf8');
    expect(acciones.slice(acciones.indexOf('function closeAdsReviewAction')).slice(0, 320)).toContain("requirePermission('edit')");
  });
  it('conserva el guion completo de antes', () => expect(src).toContain('<RevisionView '));
});
