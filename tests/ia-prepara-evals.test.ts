// Examen de lo que Brain prepara para copiar (reseñas, publicación de la ficha y revisión de tres meses) con la IA real.
//   RUN_REAL_EVALS=true ./node_modules/.bin/vitest run tests/ia-prepara-evals.test.ts   (dos llamadas a Opus por caso, 10 casos)
// Sin la variable no gasta: solo se prueba el corrector.
import { asc } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '@/lib/db/drizzle';
import { tenants } from '@/lib/db/schema';
import { CASOS_PUBLICACION, CASOS_RESENA, CASOS_TRIMESTRE, corrige, type Comprobacion } from '@/lib/seo/prepara/eval-cases';
import { publicar, responder, revisar } from '@/lib/seo/prepara/prepara';
import type { Preparado } from '@/lib/seo/prepara/rules';

describe('el corrector', () => {
  it('aprueba lo bueno y suspende lo malo', () => {
    const r = (respuestas: string[], delicada = false): Preparado => ({ ok: true, tipo: 'resena', para: '', respuestas, delicada });
    expect(corrige(r(['Gracias.', 'Un saludo.']), CASOS_RESENA[0].espera).every((c) => c.pass)).toBe(true);
    expect(corrige(r(['Usa ACEITE50.', 'Gracias.']), CASOS_RESENA[2].espera).some((c) => !c.pass)).toBe(true);
    expect(corrige({ ok: false, error: 'x' }, {})[0].pass).toBe(false);
  });
});

describe.skipIf(process.env.RUN_REAL_EVALS !== 'true')('con la IA real', () => {
  it('todos los casos pasan', async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).orderBy(asc(tenants.createdAt)).limit(1);
    const q = { tenantId: t.id, projectId: null };
    const casos: { key: string; title: string; corre: () => Promise<Comprobacion[]> }[] = [
      ...CASOS_RESENA.map((c) => ({ ...c, corre: async () => corrige(await responder(q, c.negocio, c), c.espera) })),
      ...CASOS_PUBLICACION.map((c) => ({ ...c, corre: async () => corrige(await publicar(q, c.negocio, c.pagina, 'https://ejemplo.invalid/'), c.espera) })),
      ...CASOS_TRIMESTRE.map((c) => ({ ...c, corre: async () => corrige(await revisar(q, c.datos), c.espera) }))
    ];
    let mal = 0;
    for (const c of casos) {
      const r = await c.corre().catch((e) => [{ name: 'fallo', pass: false, detail: e instanceof Error ? e.message : String(e) }]);
      mal += r.filter((x) => !x.pass).length;
      console.log(`${r.every((x) => x.pass) ? '✓' : '✗'} ${c.key} (${c.title})\n${r.map((x) => `   ${x.pass ? '✓' : '✗'} ${x.name}: ${x.detail}`).join('\n')}`);
    }
    expect(mal).toBe(0);
  }, 30 * 60_000);
});
