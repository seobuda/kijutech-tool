// Cada técnica a la que apunta un tipo de hallazgo tiene receta en el plan (si no, el plan fallaría al agrupar).
import { describe, expect, it } from 'vitest';
import { buildPlan, KIND_TECHNIQUE, NO_PROPOSAL, techniqueRecipe } from '@/lib/seo/plan/rules';

describe('recetas del plan', () => {
  it('ninguna técnica sin receta', () => {
    for (const [kind, tech] of Object.entries(KIND_TECHNIQUE)) {
      expect(techniqueRecipe(tech), `${kind} → ${tech}`).toBeTruthy();
      const drafts = buildPlan([{ id: `f-${kind}`, kind, severity: 'aviso', url: 'https://w.es/x', query: null, value: null, evidence: {} }] as never, new Map(), null);
      if (NO_PROPOSAL.has(kind)) expect(drafts, kind).toEqual([]);
      else expect(drafts.length, `${kind} → ${tech}`).toBeGreaterThan(0);
    }
  });
  // Las reseñas dependen del cliente: van por su programa, no por el plan (Enric, 26 dic 2026). Otra excepción se decide aquí.
  it('solo los avisos de reseñas se quedan sin propuesta', () => {
    expect([...NO_PROPOSAL].sort()).toEqual(['seo.reviews_behind', 'seo.reviews_stalled']);
  });
});
