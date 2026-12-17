// ADS-17-GUIA (17 dic 2026): la guía del manual en Planificación. Plegada en la barra común (no suma bloques ni tarjetas),
// lista compacta con filtros, enlaces internos, preparación para copiar y ningún botón que ejecute nada. Datos sintéticos.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PlanItemView, PlanView } from '@/lib/ads/plan-views';
import { GuidanceView } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/guidance-view';
import { PlanBar } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-view';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown } & Record<string, unknown>) => React.createElement('a', { href: String(href), ...rest }, children)
  };
});

const ACC = '00000000-0000-4000-8000-0000000000aa';
const item = (k: number, over: Partial<PlanItemView> = {}): PlanItemView => ({
  id: `00000000-0000-4000-8000-${String(k).padStart(12, '0')}`,
  capability: 'EST-03',
  capLabel: 'Estructura',
  section: 'dinero',
  kind: 'recomendacion',
  status: 'mal',
  risk: 'R3',
  title: `Elemento ${k}`,
  lines: ['Evidencia de prueba'],
  todo: ['Cambiarlo a mano en Google Ads'],
  exposure: 100,
  currency: 'EUR',
  prediction: null,
  blockedUntil: null,
  campaignCount: 1,
  response: null,
  responseLabel: null,
  responseReason: null,
  respondedBy: null,
  respondedAt: null,
  appliedAt: null,
  appliedEvent: null,
  draft: null,
  priority: k,
  ...over
});

function view(items: PlanItemView[], review = true): PlanView {
  return {
    account: { id: ACC, name: 'Cuenta de prueba', simulated: true, currency: 'EUR' },
    review: review ? { id: '00000000-0000-4000-8000-0000000000bb', createdAt: '2026-12-15T10:00:00Z', createdBy: null, readAt: null, readBy: null, periodFrom: '2026-11-15', periodTo: '2026-12-14' } : null,
    summary: { quarterly: '' } as unknown as PlanView['summary'],
    items,
    top: [],
    counts: { mal: items.length, info: 0, bien: 0, noComprobado: 0, apagada: 0 },
    settings: { leadQuality: null, lowVolumeOn: [], sectorKey: null, separation: {}, nextReviewOn: null, lastError: null, leadsMonth: 10, leadsMin: 20 },
    lowVolume: [],
    adGroups: [],
    campaigns: [],
    data: [],
    outcomes: [],
    experiments: []
  };
}

const rowsOf = (html: string) => (html.match(/<li class="border-b last:border-b-0"><details>/g) ?? []).length;

describe('Planificación · manual de técnicas', () => {
  it('plegado en la barra común: un botón, sin lista hasta abrirlo', () => {
    const bar = renderToStaticMarkup(createElement(PlanBar, { v: view([item(1)]), canEdit: true, vista: 'margen' }));
    expect(bar).toContain('Manual de técnicas');
    expect(bar).toContain('aria-expanded="false"');
    expect(bar).not.toContain('Técnicas del manual');
    // El lector también puede abrirlo (solo lee y copia).
    expect(renderToStaticMarkup(createElement(PlanBar, { v: view([item(1)]), canEdit: false, vista: 'margen' }))).toContain('Manual de técnicas');
  });

  it('con algo que mirar abre filtrado en «A mirar», con su evidencia enlazada a la sección', () => {
    const html = renderToStaticMarkup(createElement(GuidanceView, { v: view([item(1, { title: 'Campañas pequeñas' })]) }));
    expect(rowsOf(html)).toBe(1);
    expect(html).toContain('T26 · Estructura ni demasiado partida ni demasiado junta');
    expect(html).toContain(`href="/dashboard/ads/cuentas/${ACC}/planificacion?vista=dinero#sec-dinero"`);
    expect(html).toContain('Campañas pequeñas');
    expect(html).toContain('Copiar preparación');
    expect(html).toContain('Fuera de la herramienta:');
  });

  it('sin nada que mirar: las 54 técnicas en una lista compacta con cabecera fija, no 54 tarjetas', () => {
    const html = renderToStaticMarkup(createElement(GuidanceView, { v: view([item(1, { status: 'bien' })]) }));
    expect(rowsOf(html)).toBe(54);
    expect(html).not.toContain('<article');
    expect(html).toContain('max-h-[60vh] overflow-auto');
    expect(html).toContain('sticky top-0');
    // Plegadas: ninguna fila abierta de inicio.
    expect(html).not.toMatch(/<details open/);
  });

  it('sin revisión no afirma nada revisado', () => {
    const html = renderToStaticMarkup(createElement(GuidanceView, { v: view([], false) }));
    expect(html).toContain('sin revisión');
    expect(html).not.toContain('>revisada<');
    expect(html).toContain('0 a mirar');
  });

  it('ningún botón ejecuta ni envía; todos los enlaces son internos', () => {
    const html = renderToStaticMarkup(createElement(GuidanceView, { v: view([item(1, { status: 'bien' })]) }));
    const buttons = [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
    expect(buttons.every((b) => b === 'Copiar preparación')).toBe(true);
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(hrefs.length).toBeGreaterThan(54);
    expect(hrefs.every((h) => h.startsWith('/dashboard/ads'))).toBe(true);
  });

  it('el componente no llama a acciones del servidor ni a la red, y no usa «title» ni colores fijos', () => {
    const src = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'cuentas', '[accountId]', 'planificacion', 'guidance-view.tsx'), 'utf8');
    expect(src).not.toMatch(/-actions'|fetch\(|'use server'|\stitle=|text-\[\d+px\]|\buppercase\b|confirm\(/);
    expect(src).toContain("'use client'");
  });
});
