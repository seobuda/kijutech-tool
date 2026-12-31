// Banco para probar una habilidad entera, con el motor de verdad y una web de mentira: preparar, aprobar, comprobar y deshacer.
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { jobs, tenants, users, webRuns, webSettings, webSites, type WebSite } from '@/lib/db/schema';
import { aprobar, avanzar, crearRun, deshacerTodo, leerItems, leerRun, type Deps } from '@/lib/web/runs/motor';
import { huellaPlan } from '@/lib/web/runs/rules';
import { seal } from '@/lib/web/store';
import { WebFalsa } from './web-runs-sim';

export const O = 'https://ejemplo.test';
export const relleno = 'Trabajamos en toda la comarca con equipo propio y materiales de primera. Contamos con muchos años en el oficio y cuidamos cada detalle de la obra de principio a fin para que quede bien rematada y dure muchos años sin dar ningún problema a nadie de la casa.';
export const todoVale = async (_q: unknown, _h: string, _e: string, _p: unknown, piezas: { id: string }[]) => ({ usd: 0.01, valor: new Map(piezas.map((x) => [x.id, { veredicto: 'vale', motivo: '' }])) });

export function banco(slug: string) {
  const b = {
    web: new WebFalsa(),
    tenantId: '',
    site: null as unknown as WebSite,
    by: { userId: 0, name: 'Prueba' },
    deps: (): Deps => ({ http: b.web.http, fetcher: b.web.fetcher, origen: O }),
    async limpiar() {
      await db.delete(users).where(eq(users.email, `${slug}@kijutech.test`));
      await db.delete(tenants).where(eq(tenants.slug, slug));
    },
    async montar() {
      await b.limpiar();
      b.tenantId = (await db.insert(tenants).values({ name: 'Habilidades (prueba)', slug }).returning())[0].id;
      const [u] = await db.insert(users).values({ email: `${slug}@kijutech.test`, name: 'Prueba', passwordHash: 'x', tenantId: b.tenantId }).returning();
      b.by = { userId: u.id, name: 'Prueba' };
      await db.insert(webSettings).values({ tenantId: b.tenantId, enabled: true, mode: 'real' });
      [b.site] = await db.insert(webSites).values({ tenantId: b.tenantId, name: 'Ejemplo', kind: 'wordpress', ownership: 'propia', domain: 'ejemplo.test', status: 'activa', testSite: true, connectorKeyId: 'kid', connectorSecret: seal('s'.repeat(43)) }).returning();
    },
    async otraWeb() {
      await db.delete(webRuns).where(eq(webRuns.tenantId, b.tenantId));
      await db.delete(jobs).where(eq(jobs.tenantId, b.tenantId));
      b.web = new WebFalsa();
    },
    async hasta(id: string) {
      for (let i = 0, sigue = true; i < 30 && sigue; i++) sigue = (await avanzar(b.tenantId, id, b.deps())).sigue;
      return (await leerRun(b.tenantId, id))!;
    },
    /** Lo prepara y se para antes de tocar nada. */
    async prepara(recipe: string, input: Record<string, unknown>, clientId: string | null = null) {
      const run = await crearRun(b.tenantId, { siteId: b.site.id, projectId: null, clientId, recipe, title: 'Prueba', origin: { kind: 'panel', ref: null }, input, by: b.by });
      const r = await b.hasta(run.id);
      return { id: run.id, estado: r.status, items: await leerItems(run.id) };
    },
    async aprueba(id: string) {
      await aprobar(b.tenantId, id, huellaPlan(await leerItems(id)), [], b.by);
      const r = await b.hasta(id);
      return { estado: r.status, items: await leerItems(id) };
    },
    async deshace(id: string) {
      await deshacerTodo(b.tenantId, id, b.by);
      return (await b.hasta(id)).status;
    }
  };
  return b;
}
