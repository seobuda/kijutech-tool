// SEO v2 · cuenta DEMO desde la consola (docs/seo/SEO-V2-DEMO.md). Pide SEO_DEMO=1.
//   SEO_DEMO_ACCION=ver | sembrar | borrar  (borrar: además SEO_DEMO_CONFIRMO=demo-seo-v2)
import { it } from 'vitest';
import { wireApp } from '@/lib/app-wiring';
import { DEMO_SLUG, demoEnabled } from '@/lib/core/demo';
import { deleteDemo, demoContents, seedDemo } from '@/lib/seo/demo/sembrar';

const say = (s: string) => process.stdout.write(`${s}\n`);
const enseña = async () => {
  const c = await demoContents();
  if (!c.tenantId) return say(`No existe la cuenta ${DEMO_SLUG}.`);
  say(`Cuenta ${DEMO_SLUG} (${c.tenantId})`);
  for (const t of c.tables) say(`  ${String(t.rows).padStart(6)}  ${t.table}`);
  say('  y lo que depende de sus proyectos (rastreos, Search Console, posiciones).');
};
it('cuenta DEMO', async () => {
  if (!demoEnabled()) throw new Error('Pon SEO_DEMO=1');
  wireApp();
  const a = process.env.SEO_DEMO_ACCION ?? 'ver';
  if (a === 'sembrar') {
    await seedDemo(process.env.SEO_DEMO_HASH ?? 'sin-acceso', say);
    await enseña();
  } else if (a === 'borrar') {
    await enseña();
    if (process.env.SEO_DEMO_CONFIRMO !== DEMO_SLUG) return say(`\nNo se ha borrado nada. Para borrar todo lo de arriba, repite con SEO_DEMO_CONFIRMO=${DEMO_SLUG}. No se puede deshacer.`);
    say((await deleteDemo(DEMO_SLUG)).deleted ? 'Borrada.' : 'No había nada que borrar.');
  } else await enseña();
});
