// El expediente estratégico con Search Console conectado (26 dic 2026): pedía una columna que no existe en gsc_daily y
// fallaba siempre, así que no se podía generar el plan de servicio de ningún cliente con datos.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { deleteDemo, seedDemo } from '@/lib/seo/demo/sembrar';
import { DEMO_SLUG } from '@/lib/core/demo';
import { buildStrategicDossier } from '@/lib/seo/jefe/expediente';

describe('expediente estratégico con Search Console', () => {
  let t = '';
  let con: string[] = [];
  beforeAll(async () => {
    process.env.SEO_DEMO = '1';
    const s = await seedDemo();
    t = s.tenantId;
    con = ((await db.execute(sql`SELECT DISTINCT pa.project_id AS id FROM gsc_properties g JOIN project_assets pa ON pa.client_asset_id = g.client_asset_id WHERE g.tenant_id = ${t}`)) as unknown as { id: string }[]).map((r) => r.id);
  }, 300_000);
  afterAll(async () => {
    await deleteDemo(DEMO_SLUG);
  });
  it('se construye y lleva los totales de 90 días', async () => {
    expect(con.length).toBeGreaterThan(0);
    const d = await buildStrategicDossier(t, con[0]);
    const g = d.evidence.get('S:gsc');
    expect(Number(g?.data.impresiones)).toBeGreaterThan(0);
  });
});
