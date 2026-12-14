// Reparación prudente del JSON de la IA (14 dic 2026): el estratega falló en producción por un JSON casi bueno.
import { describe, expect, it } from 'vitest';
import { extractJsonFromLLMResponse, repairJson } from '@/lib/ai/parsers/json-extractor';

describe('extractJsonFromLLMResponse: reparación', () => {
  it('quita comas finales y escapa saltos de línea reales dentro de las cadenas', () => {
    const raw = 'Aquí va:\n{"a": "línea uno\nlínea dos", "b": [1, 2,],}\nFin.';
    expect(extractJsonFromLLMResponse(raw)).toEqual({ a: 'línea uno\nlínea dos', b: [1, 2] });
  });
  it('no toca lo que ya es válido ni las comillas escapadas', () => {
    expect(repairJson('{"a":"di \\"hola\\"","b":1}')).toBe('{"a":"di \\"hola\\"","b":1}');
  });
  it('no toca las comas dentro de las cadenas', () => {
    expect(extractJsonFromLLMResponse('{"a": "lista [x, ]", "b": 1,}')).toEqual({ a: 'lista [x, ]', b: 1 });
  });
  it('si no se puede reparar, sigue fallando', () => {
    expect(() => extractJsonFromLLMResponse('{"a": }')).toThrow(/no es JSON válido/);
  });
});

describe('isSeoCovered', () => {
  it('reconoce la frase de los procesos que vigila el proyecto SEO', async () => {
    const { isSeoCovered, SEO_COVERED } = await import('@/lib/estrategia/seo-covered');
    expect(isSeoCovered('omitido', SEO_COVERED)).toBe(true);
    expect(isSeoCovered('omitido', 'Aún no hay palabras clave')).toBe(false);
    expect(isSeoCovered('ok', SEO_COVERED)).toBe(false);
  });
});
