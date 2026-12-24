// Módulo Google Ads · lote 4B «Ficha de cuenta y navegación» (29 nov 2026; revisión de Fable U7, U11, U12, U14, U16, U17).
//  - Con la base de datos (tenant de prueba propio que se borra al terminar): «Marcar revisada» da por leídas la auditoría
//    vigente y la revisión de planificación abierta (U14), sin tocar las ya leídas ni las sustituidas.
//  - Sobre el código: pestañas del módulo y de la cuenta, carga y error con «Reintentar», índice con anclas, y que no
//    vuelvan los textos caducados del plan de trabajo («llegan en el paso 5», «paquete C»…).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsAudits, adsPlanReviews, tenants } from '@/lib/db/schema';

const ADS = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads');
const read = (...p: string[]) => readFileSync(join(ADS, ...p), 'utf8');

describe('Google Ads · «Marcar revisada» da por leídas auditoría y planificación (U14)', () => {
  const SLUG = 'prueba-ads-ficha-4b';
  let tid = '';
  let acc = '';
  let user = { id: 0, name: 'Prueba' as string | null, email: 'prueba@kijutech.com' };
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads ficha', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    user = { ...user, id: Number(u?.id ?? 0) };
    const [a] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9994440001', name: 'Ficha 4B', simulated: true }).returning();
    acc = a.id;
  });
  afterAll(cleanup);

  it('marca las dos sin leer, conserva quién y cuándo en las leídas y no toca las sustituidas', async () => {
    const { markReadOnReview } = await import('@/lib/ads/revision');
    const old = new Date('2026-11-01T10:00:00Z');
    const [sup] = await db.insert(adsAudits).values({ tenantId: tid, accountId: acc, createdAt: old, supersededAt: new Date('2026-11-10T10:00:00Z') }).returning();
    const [aud] = await db.insert(adsAudits).values({ tenantId: tid, accountId: acc }).returning();
    const [oldPlan] = await db.insert(adsPlanReviews).values({ tenantId: tid, accountId: acc, periodFrom: '2026-08-01', periodTo: '2026-10-31', status: 'sustituida', createdAt: old }).returning();
    const [plan] = await db.insert(adsPlanReviews).values({ tenantId: tid, accountId: acc, periodFrom: '2026-09-01', periodTo: '2026-11-28' }).returning();

    const now = new Date('2026-11-29T09:00:00Z');
    expect(await markReadOnReview(tid, user, acc, now)).toEqual({ audit: true, plan: true });
    const [a1] = await db.select().from(adsAudits).where(eq(adsAudits.id, aud.id));
    const [p1] = await db.select().from(adsPlanReviews).where(eq(adsPlanReviews.id, plan.id));
    expect(a1.readAt?.toISOString()).toBe(now.toISOString());
    expect(a1.readBy).toBe(user.id);
    expect(p1.readAt?.toISOString()).toBe(now.toISOString());
    // Las sustituidas siguen sin leer: no son las vigentes.
    expect((await db.select().from(adsAudits).where(eq(adsAudits.id, sup.id)))[0].readAt).toBeNull();
    expect((await db.select().from(adsPlanReviews).where(eq(adsPlanReviews.id, oldPlan.id)))[0].readAt).toBeNull();

    // Segunda vez: nada que marcar y la fecha de lectura no cambia.
    expect(await markReadOnReview(tid, user, acc, new Date('2026-11-30T09:00:00Z'))).toEqual({ audit: false, plan: false });
    expect((await db.select().from(adsAudits).where(eq(adsAudits.id, aud.id)))[0].readAt?.toISOString()).toBe(now.toISOString());
  });

  it('una cuenta sin auditoría ni planificación no falla', async () => {
    const { markReadOnReview } = await import('@/lib/ads/revision');
    const [b] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9994440002', name: 'Ficha 4B vacía', simulated: true }).returning();
    expect(await markReadOnReview(tid, user, b.id)).toEqual({ audit: false, plan: false });
  });

  it('otra cuenta del mismo tenant no se ve afectada', async () => {
    const { markReadOnReview } = await import('@/lib/ads/revision');
    const [c] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9994440003', name: 'Ficha 4B otra', simulated: true }).returning();
    const [aud] = await db.insert(adsAudits).values({ tenantId: tid, accountId: c.id }).returning();
    await markReadOnReview(tid, user, acc);
    expect((await db.select().from(adsAudits).where(eq(adsAudits.id, aud.id)))[0].readAt).toBeNull();
  });
});

describe('Google Ads · navegación, carga y error del módulo (U16, U17)', () => {
  it('el marco decide en el servidor si se enseñan las pestañas de responsable', () => {
    const layout = read('layout.tsx');
    expect(layout).toContain("requirePagePermission('view')");
    expect(layout).toContain("checkPermission('admin')");
    expect(layout).toContain('<AdsNavShell');
    // Al navegador solo va lo mínimo de cada cuenta: ni notas de vínculo ni cliente.
    expect(layout).not.toMatch(/linkNote|linkedBy|clientId/);
  });
  it('carga con esqueleto y error con «Reintentar» que vuelve a pedir los datos', () => {
    expect(read('loading.tsx')).toContain('aria-busy');
    expect(read('cuentas', '[accountId]', 'loading.tsx')).toContain('aria-busy');
    const err = read('error.tsx');
    expect(err).toMatch(/^'use client'/);
    expect(err).toContain('Reintentar');
    expect(err).toContain('router.refresh()');
    // Las pruebas «pantallas-*» del despliegue reconocen la página de error por esta marca.
    expect(err).toContain('data-pagina-error=""');
    // Y manda el fallo al registro central de errores, como app/error.tsx.
    expect(err).toContain('usePageError(');
  });
});

describe('Google Ads · ficha de cuenta (U7, U11, U12; piloto PA-PRES-01)', () => {
  const page = read('cuentas', '[accountId]', 'page.tsx');
  const estado = read('cuentas', '[accountId]', 'estado-view.tsx');
  const revision = read('cuentas', '[accountId]', 'revision-view.tsx');
  const order = (src: string, ids: string[]) => {
    const at = ids.map((x) => src.indexOf(x));
    expect(at.every((i) => i > 0), `faltan: ${ids.filter((_, k) => at[k] < 0).join(', ')}`).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  };
  it('Estado: cifras y acuerdo, hallazgos y campañas, en ese orden; la vigilancia (antes «Reglas») va arriba', () => {
    order(estado, ['<Block id="cifras"', 'id="medicion"', 'id="acuerdo"', '<Block id="hallazgos"', '<Block id="campanas"']);
    // 3 dic (Enric): «Reglas» deja de ser un plegado al final y pasa junto a «En pocas palabras» como «Vigilancia de la cuenta».
    expect(estado).not.toContain('<Fold');
    expect(read('cuentas', '[accountId]', 'resumen-top.tsx')).toContain('<WatchPanel rules={d.rules} />');
    expect(read('cuentas', '[accountId]', 'watch-panel.tsx')).toContain('id="reglas"');
    // Campañas: por defecto solo las activas.
    expect(estado).toContain("filter((c) => c.status === 'ENABLED')");
    expect(estado).toContain('<CampaignsToggle');
  });
  it('Revisión: el guion en orden (1-3 con la línea de tiempo, 4, 5 con la visibilidad, después del clic, 6 y 7)', () => {
    order(revision, ['<Block id="guion"', '<Fold id="cambios"', '<Block id="dinero"', '<Block id="margen"', '<Fold id="visibilidad"', '<Block id="despues-del-clic"', '<Block id="cierre"']);
  });
  it('sin índice de anclas; cada vista pide solo sus datos; el ancla antigua abre su vista', () => {
    expect(page).not.toContain('aria-label="Índice');
    // Ads v2: el Resumen completo de siempre vive en resumen-anterior.tsx y se abre con ?vista=.
    expect(page).toContain('<ResumenAnterior');
    return resumenAnterior(read('cuentas', '[accountId]', 'resumen-anterior.tsx'));
  });
  const resumenAnterior = (page: string) => {
    expect(page).not.toContain('aria-label="Índice');
    expect(page).toContain('parseVista(RESUMEN_VISTAS');
    expect(page).toContain('<OpenFoldOnHash key={vista}');
    const start = page.indexOf("if (vista === 'estado')");
    const end = page.indexOf('} else {', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const estadoBranch = page.slice(start, end);
    for (const heavy of ['marginView(', 'scriptView(']) expect(estadoBranch, heavy).not.toContain(heavy);
    // La tarjeta reúne las fuentes de Revisión únicamente para editores fuera de simulación.
    expect(estadoBranch).toMatch(/const showOpportunities\s*=\s*canEdit\s*&&\s*!d\.simulatedMode\s*&&\s*!d\.account\.simulated\s*;/);
    for (const source of ['auditView', 'accountSignalsView', 'planView', 'pendingTermBatch', 'detectAccount']) {
      const calls = estadoBranch.match(new RegExp('\\b' + source + '\\s*\\(', 'g'));
      expect(calls, source).toHaveLength(1);
      expect(estadoBranch).toMatch(new RegExp('showOpportunities\\s*\\?\\s*(?:await\\s+)?' + source + '\\(user\\.tenantId,\\s*' + (source === 'detectAccount' ? 'd,' : 'accountId[,)]')));
    }
    expect(estadoBranch).toMatch(/showOpportunities\s*&&\s*<AccountOpportunities\b/);
  };
  it('todo plegado lleva su resumen (CA11)', () => {
    for (const src of [estado, revision]) {
      for (const m of src.matchAll(/<Fold[\s\S]*?>/g)) expect(m[0], m[0]).toContain('summary=');
    }
  });
  it('un solo punto 5 (el guion ya no pinta su propio «¿Dónde hay margen?»)', () => {
    expect(read('cuentas', '[accountId]', 'review-script.tsx')).not.toContain('<Point n={5}');
    expect((revision.match(/5 · ¿Dónde hay margen\?/g) ?? []).length).toBe(1);
    expect(page + estado).not.toContain('5 · ¿Dónde hay margen');
  });
  // Tanda 4 (Fable) y piloto PA-PRES-01 (CA7): la frescura, el número copiable y «Abrir Google Ads» viven en la cabecera
  // persistente de la cuenta (layout), con la misma función, la misma fuente (métricas) y el mismo formato que Hoy y Cartera.
  const headerData = readFileSync(join(process.cwd(), 'lib', 'ads', 'account-header.ts'), 'utf8');
  const header = read('cuentas', '[accountId]', 'account-header.tsx');
  it('fecha de los datos en la cabecera, con dataFreshness y la fuente de métricas (CA7)', () => {
    expect(headerData).toContain('dataFreshness(');
    expect(headerData).toContain("x.source === 'metricas'");
    expect(header).toContain('{h.freshness}');
  });
  it('F1: «Abrir Google Ads» y el número copiable en la barra de la cuenta, salvo el enlace en cuentas simuladas (CA7)', () => {
    expect(headerData).toMatch(/account\.simulated \? null : adsDeepLink\(/);
    expect(read('_navigation', 'account-bar.tsx')).toContain('<AccountIdCopy label={account.value.customerIdLabel} compact />');
    // El enlace lleva el número a la vista: Google puede abrir la última cuenta usada.
    expect(header).toMatch(/\{h\.gads\.label\} <span[^>]*>\{h\.customerIdLabel\}/);
    expect(header).toMatch(/\{h\.gads && \(/);
  });
  it('la cabecera pasa las fuentes sin comprobar por problemsText, sin claves internas en crudo (P14)', () => {
    expect(headerData).toContain('problemsText(coverage.problems)');
    expect(page).not.toContain('(${p.health})');
  });
  it('sin textos caducados del plan de trabajo ni notas de trabajo en pantalla', () => {
    const files = [
      ['cuentas', '[accountId]', 'review-script.tsx'],
      ['cuentas', '[accountId]', 'signals-section.tsx'],
      ['cuentas', '[accountId]', 'planificacion', 'plan-section.tsx'],
      ['ajustes', 'alertas-view.tsx'],
      ['ajustes', 'escrituras-view.tsx'],
      ['leads', 'leads-ui.tsx']
    ].map((p) => read(...p));
    for (const src of files) {
      expect(src).not.toMatch(/llegan en el paso|: paso 5\.|, paso 9\)|\[según la investigación|\(paso 2\)"|\(paquete C\)"|\(paso 8\)"/);
    }
    expect(page).not.toMatch(/hallazgos 3, 5, 6, 7 y 14/);
  });
});
