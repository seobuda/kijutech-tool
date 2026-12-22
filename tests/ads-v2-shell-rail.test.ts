import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Circle } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { AdsRail, flattenAdsRail, isAdsPath, type AdsRailCount } from '@/components/app-shell/ads-rail';
import { visibleNav, type NavGroup, type Roles } from '@/components/app-shell/nav';

const ROLES: Record<string, Roles> = {
  lector: { isAdmin: false, isSuperAdmin: false, canAccessAi: false, canEdit: false },
  editor: { isAdmin: false, isSuperAdmin: false, canAccessAi: false, canEdit: true },
  admin: { isAdmin: true, isSuperAdmin: false, canAccessAi: true, canEdit: true },
  superadmin: { isAdmin: true, isSuperAdmin: true, canAccessAi: true, canEdit: true }
};

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const render = (groups: NavGroup[], pathname: string, count?: AdsRailCount) =>
  renderToStaticMarkup(createElement(AdsRail, { groups, pathname, count }));

const fixture: NavGroup[] = [
  {
    label: 'Prueba',
    items: [
      { href: '/dashboard/avisos', label: 'Avisos', icon: Circle, badge: 'paraTi' },
      {
        href: '/dashboard/espacio',
        label: 'Espacio',
        icon: Circle,
        children: [
          { href: '/dashboard/ads', label: 'Google Ads', icon: Circle, prefix: true },
          { href: '/dashboard/projects', label: 'SEO', icon: Circle, prefix: true },
          { href: '/dashboard/otra', label: 'Otra', icon: Circle }
        ]
      }
    ]
  }
];

describe('tira general en Google Ads', () => {
  it('delimita la ruta de Ads', () => {
    expect(isAdsPath('/dashboard/ads')).toBe(true);
    expect(isAdsPath('/dashboard/ads/cuentas/1')).toBe(true);
    expect(isAdsPath('/dashboard/ads-extra')).toBe(false);
    expect(isAdsPath('/dashboard')).toBe(false);
  });

  it.each(Object.entries(ROLES))('conserva todos los destinos para %s', (_name, roles) => {
    const groups = visibleNav(roles);
    const items = groups.flatMap((g) => g.items);
    const expected = items.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
    expect(expected.length).toBeGreaterThan(0);
    expect(flattenAdsRail(groups).map((e) => e.href)).toEqual(expected);

    const html = render(groups, '/dashboard/ads');
    for (const item of items) {
      expect(html).toContain(`aria-label="${escape(item.label)}`);
      if (!item.children?.length) expect(html).toContain(`href="${escape(item.href)}"`);
    }
    expect(html).not.toContain('href="#"');
  });

  it('muestra Google Ads y SEO y marca una sola página actual', () => {
    const html = render(fixture, '/dashboard/ads/cuentas/1');
    expect(html).toContain('href="/dashboard/ads"');
    expect(html).toContain('href="/dashboard/projects"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).not.toContain('sección actual');
  });

  it('marca el grupo cuando el hijo activo no tiene acceso directo', () => {
    const html = render(fixture, '/dashboard/otra');
    expect(html).toContain('aria-label="Espacio, sección actual"');
    expect(html).not.toContain('aria-current');
  });

  it('asigna el contador por badge y anuncia lo urgente', () => {
    const html = render(fixture, '/dashboard/ads', { count: 3, urgent: 2 });
    expect(html).toContain('aria-label="Avisos, 3 pendientes, 2 urgentes"');
    expect(html.match(/pendientes/g)).toHaveLength(2); // aria-label y title
    expect(render(fixture, '/dashboard/ads')).not.toContain('pendientes');
  });
});
