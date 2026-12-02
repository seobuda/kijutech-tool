// Rediseño Ads (E3 segunda parte, 2 dic 2026): cada tipo de hallazgo explica «por qué importa» y «qué hacer».
import { describe, expect, it } from 'vitest';
import { FINDING_GUIDE } from '@/lib/ads/finding-guide';
import { KIND_INFO } from '@/lib/ads/finding-rules';

describe('Ads · guía de cada hallazgo', () => {
  it('los 15 tipos tienen por qué importa y al menos un paso, en frases completas', () => {
    for (const kind of Object.keys(KIND_INFO) as (keyof typeof KIND_INFO)[]) {
      const g = FINDING_GUIDE[kind];
      expect(g, kind).toBeTruthy();
      expect(g.why.length, kind).toBeGreaterThan(40);
      expect(g.steps.length, kind).toBeGreaterThan(0);
      for (const st of g.steps) expect(st, kind).toMatch(/[.:)]$/);
    }
  });
});
