// Google Ads v2 · R9: la explicación de un aviso usa las palabras del tipo de cuenta en todos los sitios que la enseñan
// (tarjeta del aviso, tarjeta de «Para ti» y paquete del experto), con el tipo que ya viene de la base de datos.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db/drizzle';
import { adsFindings, adsTaskProposals } from '@/lib/db/schema';
import { agenciaFicticia, cuentaFicticia, type FixtureV2 } from './ads-v2-fixture';

vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));

const DE_CONTACTOS = /formulario|coste por lead|\bleads?\b/i;

describe('Guía del aviso según el tipo de cuenta', () => {
  let fx: FixtureV2;
  const avisos = {} as Record<'tienda' | 'contactos' | 'nada', { cuentaId: string; avisoId: string; propuestaId: string }>;
  beforeAll(async () => {
    fx = await agenciaFicticia('guia');
    for (const [clave, tipo] of [['tienda', 'tienda'], ['contactos', 'contactos'], ['nada', null]] as const) {
      const c = await cuentaFicticia(fx.tenantId, { nombre: `Cuenta ${clave}`, tipo, dias: 0 });
      const causeKey = `medicion:${c.id}`;
      const [f] = await db.insert(adsFindings).values({ tenantId: fx.tenantId, accountId: c.id, kind: 'medicion_rota', causeKey, channel: 'parte', severity: 'alta', title: 'Posible medición rota' }).returning();
      const [p] = await db.insert(adsTaskProposals).values({ tenantId: fx.tenantId, findingId: f.id, accountId: c.id, clientId: c.clienteId, kind: 'medicion_rota', causeKey, mode: 'aprobacion' }).returning();
      avisos[clave] = { cuentaId: c.id, avisoId: f.id, propuestaId: p.id };
    }
  });
  afterAll(async () => { await fx.borrar(); });

  const comprueba = async (texto: (a: (typeof avisos)['tienda']) => Promise<string>) => {
    const tienda = await texto(avisos.tienda);
    expect(tienda).toContain('Busca un pedido reciente');
    expect(tienda).not.toMatch(DE_CONTACTOS);
    for (const k of ['contactos', 'nada'] as const) {
      const t = await texto(avisos[k]);
      expect(t, k).toContain('Haz una conversión de prueba (formulario o llamada)');
      expect(t, k).not.toContain('Busca un pedido reciente');
    }
  };

  it('tarjeta del aviso', async () => {
    const { findingViewById } = await import('@/lib/ads/views');
    const { FindingCard } = await import('@/app/(dashboard)/dashboard/ads/finding-card');
    await comprueba(async (a) => {
      const f = (await findingViewById(fx.tenantId, a.avisoId))!;
      return renderToStaticMarkup(createElement(FindingCard, { f, canEdit: false, guideOpen: true }));
    });
  });

  it('tarjeta de «Para ti»', async () => {
    const { registerAdsApprovalSource } = await import('@/lib/ads/approval-source');
    const { approvalSource } = await import('@/lib/core/capabilities');
    registerAdsApprovalSource();
    await comprueba(async (a) => {
      const i = (await approvalSource('ads.task')!.getItem!(fx.tenantId, a.propuestaId))!;
      return JSON.stringify(i.card!.explain);
    });
  });

  it('paquete del experto', async () => {
    const { buildExpertPackage } = await import('@/lib/ads/expert-views');
    await comprueba(async (a) => JSON.stringify(await buildExpertPackage(fx.tenantId, a.cuentaId, 'pendientes', { section: 'hoy', days: 30, row: null })));
  });

  it('nadie lee la guía sin pasar por el tipo de cuenta', () => {
    const lectores: string[] = [];
    const mira = (dir: string) => {
      for (const e of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
        const ruta = `${dir}/${e.name}`;
        if (e.isDirectory()) mira(ruta);
        else if (/\.tsx?$/.test(e.name) && readFileSync(join(process.cwd(), ruta), 'utf8').includes('FINDING_GUIDE')) lectores.push(ruta);
      }
    };
    for (const dir of ['app', 'lib', 'components']) mira(dir);
    expect(lectores).toEqual(['lib/ads/finding-guide.ts']);
  });
});
