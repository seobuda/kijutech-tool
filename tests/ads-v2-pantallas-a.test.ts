// Google Ads v2 · Mi día, Tarea, Qué hacer, Cambios y Todas las cuentas, pintadas enteras con datos en modo simulado (admin,
// editor y lector) y con una cuenta de agencia vacía. Con base de datos: tenants propios que se borran al terminar.
import type { ReactElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';

const m = vi.hoisted(() => ({ user: { id: 0, tenantId: '', name: 'Ana', email: 'ana@kijutech.com' }, rol: 'admin' as 'admin' | 'edit' | 'view' }));
const nivel = { view: 0, edit: 1, admin: 2 } as Record<string, number>;
vi.mock('@/lib/auth/permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/auth/permissions')>()),
  requirePagePermission: vi.fn(async () => m.user),
  checkPermission: vi.fn(async (p: string) => (nivel[m.rol] >= (nivel[p] ?? 9) ? { ok: true, user: m.user } : { ok: false, error: 'no' }))
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); }
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return { default: ({ href, children, prefetch: _p, scroll: _s, ...r }: { href: string; children?: React.ReactNode; prefetch?: unknown; scroll?: unknown }) => React.createElement('a', { href: String(href), ...r }, children) };
});

import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsChangeEvents, adsFindings, adsSettings, tenants, users } from '@/lib/db/schema';

const SLUGS = ['prueba-ads-v2-a', 'prueba-ads-v2-a-vacia'];
let tid = '', vacio = '', cuenta = '', hallazgo = '';
const limpia = async () => {
  for (const s of SLUGS) {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, s));
    if (!t) continue;
    // Las peticiones caen con su cuenta y dejan borrar a quien las pidió.
    await db.delete(adsAccounts).where(eq(adsAccounts.tenantId, t.id));
    await db.delete(users).where(eq(users.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.id, t.id));
  }
};

async function pinta(el: ReactElement): Promise<string> {
  const { renderToReadableStream } = await import('react-dom/server.edge' as string);
  const errores: unknown[] = [];
  const s = await renderToReadableStream(el, { onError: (e: unknown) => { errores.push(e); } });
  await s.allReady;
  const h = await new Response(s).text();
  expect(errores).toEqual([]);
  return h.replace(/<!--.*?-->/g, '');
}
const sp = (o: Record<string, string> = {}) => Promise.resolve(o);
const P = {
  dia: async (o?: Record<string, string>) => pinta(await (await import('@/app/(dashboard)/dashboard/ads/page')).default({ searchParams: sp(o) } as never)),
  tarea: async () => pinta(await (await import('@/app/(dashboard)/dashboard/ads/hallazgos/[findingId]/page')).default({ params: Promise.resolve({ findingId: hallazgo }), searchParams: sp() } as never)),
  hacer: async () => pinta(await (await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/tareas/page')).default({ params: Promise.resolve({ accountId: cuenta }), searchParams: sp() } as never)),
  cambios: async (o?: Record<string, string>) => pinta(await (await import('@/app/(dashboard)/dashboard/ads/cambios/page')).default({ searchParams: sp(o) })),
  cuentas: async (o?: Record<string, string>) => pinta(await (await import('@/app/(dashboard)/dashboard/ads/cuentas/page')).default({ searchParams: sp(o) }))
};

describe('Google Ads v2 · las cinco pantallas se pintan', () => {
  beforeAll(async () => {
    await limpia();
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    const { evaluateAll } = await import('@/lib/ads/findings');
    for (const slug of SLUGS) {
      const [t] = await db.insert(tenants).values({ name: `Prueba ${slug}`, slug }).returning();
      await saveCredentials(t.id, 'SIM', 'prueba');
      await saveGeneral(t.id, { syncEnabled: false, historyMonths: 3, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
      if (slug === SLUGS[0]) tid = t.id; else vacio = t.id;
    }
    await runFullSync(tid);
    await evaluateAll(tid, { mode: 'todas' });
    const [f] = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.status, 'abierto'))).limit(1);
    hallazgo = f.id;
    cuenta = f.accountId ?? (await db.select().from(adsAccounts).where(eq(adsAccounts.tenantId, tid)))[0].id;
    // Un cambio del cliente por revisar: su autor sale de los cambios que ya trae el modo simulado.
    const [ev] = await db.select().from(adsChangeEvents).where(and(eq(adsChangeEvents.tenantId, tid), eq(adsChangeEvents.actorClass, 'cliente'))).limit(1);
    const { id: _id, ...base } = f;
    await db.insert(adsFindings).values({ ...base, accountId: ev.accountId, kind: 'cambio_ajeno', causeKey: 'cambio:prueba', title: 'El cliente cambió el presupuesto', evidence: { ...(base.evidence as object), data: { actor: (ev.userEmail ?? 'cliente').toLowerCase() } } as typeof base.evidence });
  }, 240_000);
  afterAll(limpia);

  for (const rol of ['admin', 'edit', 'view'] as const) {
    it(`con datos, como ${rol}`, async () => {
      Object.assign(m, { rol });
      m.user.tenantId = tid;
      const h = { dia: await P.dia(), tarea: await P.tarea(), hacer: await P.hacer(), cambios: await P.cambios({ ver: 'todos' }), cuentas: await P.cuentas(), todas: await P.cuentas({ ver: 'todas' }) };
      for (const [k, x] of Object.entries(h)) {
        expect(x, k).not.toMatch(/\bNaN\b|undefined|\[object Object\]|Infinity/);
        expect(x.length, k).toBeGreaterThan(1500);
      }
      const respuestas = /Sí, estaba previsto|falsa alarma<\/button>|>Hecho<\/button>|No lo sé: preguntar/;
      expect(h.cambios).toContain('Cambios por revisar');
      expect(h.cambios).toMatch(/Ver (el cambio|los \d+ cambios)/);
      expect(h.dia).toContain('Empieza por aquí');
      expect(h.dia).toContain('La descarga está apagada.');
      expect(respuestas.test(h.cambios)).toBe(rol !== 'view');
      expect(h.cuentas).toContain('Cómo se decide el estado');
      if (rol === 'view') for (const k of ['dia', 'tarea', 'hacer', 'cambios'] as const) expect(h[k], k).not.toMatch(respuestas);
      if (rol !== 'admin') expect(h.cuentas).not.toContain('Añadir una cuenta');
    }, 120_000);
  }
  it('sin nada que enseñar, cada una dice algo y no falla', async () => {
    Object.assign(m, { rol: 'admin' });
    m.user.tenantId = vacio;
    expect(await P.cuentas()).toContain('Aún no hay cuentas');
    expect(await P.cambios()).toContain('No hay cambios por revisar');
    expect((await P.dia()).length).toBeGreaterThan(500);
  }, 60_000);
  it('Cambios: mira los días del ajuste del inquilino y, si falla la lectura, no enseña recuentos', async () => {
    Object.assign(m, { rol: 'admin' });
    m.user.tenantId = tid;
    const { cambiosDe } = await import('@/lib/ads/cambios-datos');
    // El aviso que siembra esta prueba: el simulado trae otro de Google en otra cuenta y la base no garantiza el orden.
    const [f] = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.causeKey, 'cambio:prueba')));
    const ev = (await db.select().from(adsChangeEvents).where(and(eq(adsChangeEvents.tenantId, tid), eq(adsChangeEvents.accountId, f.accountId!), eq(adsChangeEvents.actorClass, 'cliente'))))[0];
    const a = async (dias: number) => {
      await db.update(adsChangeEvents).set({ changeAt: new Date(f.lastSeenAt.getTime() - dias * 86_400_000) }).where(eq(adsChangeEvents.id, ev.id));
      return (await cambiosDe(tid, [f.id]))[f.id].eventos.filter((e) => e.changeAt.getTime() === f.lastSeenAt.getTime() - dias * 86_400_000).length;
    };
    expect(await a(6)).toBe(1);
    expect(await a(10)).toBe(0);
    const [s] = await db.select().from(adsSettings).where(eq(adsSettings.tenantId, tid));
    await db.update(adsSettings).set({ state: { ...s.state, thresholds: { cambioDias: 20 } } as typeof s.state }).where(eq(adsSettings.tenantId, tid));
    expect(await a(10)).toBe(1);
    const datos = await import('@/lib/ads/cambios-datos');
    const espia = vi.spyOn(datos, 'cambiosDe').mockRejectedValue(new Error('fallo simulado'));
    const consola = vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = await P.cambios({ ver: 'google' });
    espia.mockRestore(); consola.mockRestore();
    expect(h).not.toMatch(/Con efecto posible|Ningún cambio de este tipo/);
    expect(h).toContain('El cliente cambió el presupuesto');
  }, 60_000);
  it('Mi día sin cuentas ni descarga sigue enseñando las peticiones de ayuda', async () => {
    const [u] = await db.insert(users).values({ tenantId: vacio, name: 'Eva', email: `eva-${vacio}@prueba.test`, passwordHash: 'x' }).returning();
    const [acc] = await db.insert(adsAccounts).values({ tenantId: vacio, customerId: '9994449902', name: 'Se deja de seguir', simulated: false, tracked: true }).returning();
    await db.update(adsSettings).set({ authMode: 'none' }).where(eq(adsSettings.tenantId, vacio));
    Object.assign(m, { rol: 'edit' });
    m.user = { ...m.user, id: u.id, tenantId: vacio };
    const { id: _id, ...fila } = (await db.select().from(adsFindings).where(eq(adsFindings.id, hallazgo)))[0];
    const [f] = await db.insert(adsFindings).values({ ...fila, tenantId: vacio, accountId: acc.id, campaignId: null }).returning();
    const { createRequest } = await import('@/lib/ads/review-requests');
    expect(await createRequest({ ...m.user }, 'hallazgo', f.id, 'No sé si esto es normal en la cuenta.')).toBe('created');
    await db.update(adsAccounts).set({ tracked: false }).where(eq(adsAccounts.id, acc.id));
    expect(await P.dia()).toContain('lo tiene tu responsable');
    m.user = { ...m.user, id: 0 };
  }, 60_000);
  it('un enlace antiguo con ?vista= lleva a su sitio nuevo', async () => {
    m.user.tenantId = tid;
    await expect(P.dia({ vista: 'actividad' })).rejects.toThrow('NEXT_REDIRECT:');
  });
});
