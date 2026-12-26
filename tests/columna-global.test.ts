// La única columna izquierda de la herramienta (regla de Enric, 24 dic 2026): la misma en todas las secciones, abierta y contraída,
// con las secciones de cada departamento dentro. Se pinta de verdad (sin navegador) con los permisos de cada rol.
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { DropdownMenu as DM } from 'radix-ui';
import { describe, expect, it } from 'vitest';
import { GLOBAL_NAV_GROUPS, getNavLabel } from '@/app/(dashboard)/dashboard/ads/_navigation/catalog';
import { canonicalPath, destinationHref, navigationContext } from '@/app/(dashboard)/dashboard/ads/_navigation/destinations';
import type { GlobalNavId } from '@/app/(dashboard)/dashboard/ads/_navigation/types';
import { buildCommands, score } from '@/components/app-shell/command-palette';
import { NAV, activeChild, breadcrumbs, hrefWith, visibleNav, type NavItem, type Roles } from '@/components/app-shell/nav';
import { NavList, SpaceMenuItems, revealDelta, spaceEntries, type SectionCounts } from '@/components/app-shell/nav-list';
import { SIDEBAR_SCRIPT, isCollapsed, readChoice } from '@/components/app-shell/sidebar-state';

const ROLES: Record<string, Roles> = {
  lector: { isAdmin: false, isSuperAdmin: false, canAccessAi: false, canEdit: false },
  editor: { isAdmin: false, isSuperAdmin: false, canAccessAi: false, canEdit: true },
  admin: { isAdmin: true, isSuperAdmin: false, canAccessAi: true, canEdit: true },
  superadmin: { isAdmin: true, isSuperAdmin: true, canAccessAi: true, canEdit: true }
};
const ADS = '/dashboard/ads';
const UID = '00000000-0000-4000-8000-000000000000';
const ads = (roles = ROLES.admin): NavItem => visibleNav(roles).flatMap((g) => g.items).find((i) => i.href === ADS)!;

type Extra = { search?: string; counts?: SectionCounts; collapsed?: boolean; touch?: boolean };
const list = (roles: Roles, pathname: string, extra: Extra = {}) => renderToStaticMarkup(createElement(NavList, { groups: visibleNav(roles), pathname, ...extra }));
/** La lista que se abre a la derecha con la columna contraída. */
const menu = (item: NavItem, pathname: string, extra: Extra = {}) =>
  renderToStaticMarkup(createElement(DM.Root, { open: true, modal: false }, createElement(DM.Content, { forceMount: true }, createElement(SpaceMenuItems, { item, pathname, ...extra }))));
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
const pages = (html: string) => html.match(/aria-current="page"/g)?.length ?? 0;
/** Texto del enlace marcado, tal como lo lee una persona o un lector de pantalla. */
const text = (html: string) => html.replace(/<[^>]+>/g, '');
const linkText = (html: string, href: string) => {
  const m = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)].filter((x) => x[1] === href).at(-1);
  return m ? text(m[2]) : null;
};

describe('Columna global: cada rol llega a todo', () => {
  it.each(Object.entries(ROLES))('%s, abierta: todos los espacios siempre y las subentradas al entrar', (_n, roles) => {
    for (const item of visibleNav(roles).flatMap((g) => g.items)) {
      const found = hrefs(list(roles, item.href));
      for (const top of visibleNav(roles).flatMap((g) => g.items)) expect(found, `${item.href} → ${top.href}`).toContain(top.href);
      if ((item.children?.length ?? 0) > 1) for (const c of item.children!) expect(found, item.label).toContain(c.href);
    }
  });

  it.each(Object.entries(ROLES))('%s, contraída: cada espacio es un enlace o abre la lista de todas sus subentradas', (_n, roles) => {
    const html = list(roles, '/dashboard', { collapsed: true });
    for (const item of visibleNav(roles).flatMap((g) => g.items)) {
      expect(html).toContain(`data-tour="nav:${item.href}"`);
      expect(html).toContain(`title="${item.label}"`);
      if ((item.children?.length ?? 0) > 1) {
        const inMenu = hrefs(menu(item, '/dashboard'));
        for (const c of [item, ...item.children!]) expect(inMenu, item.label).toContain(c.href);
        expect(html).toMatch(new RegExp(`<button[^>]*data-tour="nav:${item.href}"`));
      } else expect(hrefs(html)).toContain(item.href);
    }
  });

  it('si ninguna subentrada lleva a la portada del espacio, la lista la añade', () => {
    const [a, b] = ads().children!.slice(1);
    expect(spaceEntries({ ...ads(), children: [a, b] }).map((e) => e.href)).toEqual([ADS, a.href, b.href]);
    expect(spaceEntries({ ...ads(), children: [a] })).toEqual([]);
  });

  it('no cambia al entrar en un departamento: mismos espacios, en el mismo orden', () => {
    const tops = (p: string, collapsed: boolean) => [...list(ROLES.superadmin, p, { collapsed }).matchAll(/data-tour="(nav:[^"]+)"/g)].map((m) => m[1]);
    for (const collapsed of [false, true])
      for (const p of [ADS, `${ADS}/cuentas/${UID}/campanas`, '/dashboard/projects/1', '/dashboard/operaciones/jornada', '/dashboard/clientes'])
        expect(tops(p, collapsed), p).toEqual(tops('/dashboard', collapsed));
  });

  it('el armazón no conoce ningún departamento ni trae estilos propios', () => {
    for (const f of ['app-shell.tsx', 'nav-list.tsx', 'sidebar-state.ts']) {
      const code = readFileSync(join(process.cwd(), 'components/app-shell', f), 'utf8');
      expect(code, f).not.toContain('/dashboard/ads');
      expect(code, f).not.toMatch(/import .*\.css'/);
    }
  });
});

describe('Columna global: secciones de Google Ads', () => {
  it('mismos textos, orden, rutas, permisos y contadores que su catálogo', () => {
    const catalog = GLOBAL_NAV_GROUPS.flatMap((g) => g.items);
    const kids = NAV[0].items.find((i) => i.href === ADS)!.children!;
    expect(kids.map((k) => k.label)).toEqual(catalog.map((i) => getNavLabel(i.id)));
    expect(kids.map((k) => k.href)).toEqual(catalog.map((i) => canonicalPath({ scope: 'global', id: i.id as GlobalNavId })));
    expect(kids.map((k) => Boolean(k.show))).toEqual(catalog.map((i) => i.permission === 'admin'));
    // «Búsquedas» tiene clave en el catálogo, pero la dirección de contadores nunca la ha devuelto.
    expect(kids.map((k) => k.count?.key)).toEqual(catalog.map((i) => (i.badgeKey === 'pendingFamilies' ? undefined : i.badgeKey)));
  });

  it('quien no administra no ve las tres últimas', () => {
    for (const r of [ROLES.lector, ROLES.editor]) expect(ads(r).children!.map((c) => c.label)).toEqual(['Mi día', 'Cambios por revisar', 'Todas las cuentas', 'Búsquedas', 'Medición', 'Practicar y mi progreso']);
    expect(ads().children).toHaveLength(9);
  });

  it.each([
    [ADS, 'Mi día', 1],
    [`${ADS}/hallazgos`, 'Mi día', 0],
    [`${ADS}/hallazgos/${UID}`, 'Mi día', 0],
    [`${ADS}/cartera`, 'Todas las cuentas', 0],
    [`${ADS}/cuentas`, 'Todas las cuentas', 1],
    [`${ADS}/cuentas/${UID}/campanas`, 'Todas las cuentas', 0],
    [`${ADS}/leads/guia`, 'Medición', 0],
    [`${ADS}/aprendizaje`, 'Equipo y avisos', 0],
    [`${ADS}/ajustes/conexion`, 'Ajustes', 0]
  ])('%s marca «%s»', (path, label, exact) => {
    expect(activeChild(ads(), path)?.label).toBe(label);
    for (const html of [list(ROLES.admin, path), menu(ads(), path)]) {
      expect(pages(html)).toBe(exact);
      const marked = [...html.matchAll(/<a [^>]*aria-current="(?:page|true)"[^>]*>(.*?)<\/a>/g)].map((m) => text(m[1]));
      expect(marked.at(-1)).toBe(label);
    }
  });

  it('quien no administra, en aprendizaje o ajustes solo ve marcado el espacio', () => {
    for (const path of [`${ADS}/aprendizaje`, `${ADS}/ajustes`]) {
      const html = list(ROLES.editor, path);
      expect(html.match(/aria-current=/g)).toHaveLength(1);
      expect(html).toMatch(/data-tour="nav:\/dashboard\/ads"[^>]*aria-current="true"/);
    }
  });

  it('en ninguna pantalla del menú hay dos páginas actuales', () => {
    for (const roles of Object.values(ROLES))
      for (const i of visibleNav(roles).flatMap((g) => g.items).flatMap((x) => [x, ...(x.children ?? [])])) {
        expect(pages(list(roles, i.href)), i.href).toBeLessThanOrEqual(1);
        expect(pages(list(roles, i.href, { collapsed: true })), i.href).toBeLessThanOrEqual(1);
      }
  });

  it('las migas empiezan en Google Ads, no en Clientes', () => {
    expect(breadcrumbs(`${ADS}/cambios`)).toEqual([{ href: ADS, label: 'Google Ads' }, { href: `${ADS}/cambios`, label: 'Cambios por revisar' }]);
  });
});

describe('Columna global: contadores', () => {
  const data = { todayTasks: 7, pendingChanges: 3, accounts: 25, measurementProblem: true, unconfiguredAccounts: 0 };
  const both = (counts: SectionCounts | undefined, path = ADS) => [list(ROLES.admin, path, { counts }), menu(ads(), path, { counts })];

  it('números y avisos con su texto accesible; el cero no pinta nada', () => {
    for (const html of both({ data })) {
      expect(linkText(html, ADS)).toBe('Mi día7, Tareas de hoy: 7');
      expect(linkText(html, `${ADS}/cambios`)).toBe('Cambios por revisar3, Cambios pendientes: 3');
      expect(linkText(html, `${ADS}/medicion`)).toBe('Medición!, Hay cuentas que no cuentan leads o ventas');
      expect(linkText(html, `${ADS}/alta`)).toBe('Añadir una cuenta');
    }
  });

  it('solo las tareas de hoy y los avisos van en color de marca', () => {
    for (const html of both({ data })) expect(html.match(/bg-brand text-white/g)).toHaveLength(2);
  });

  it('un contador que falla o que no llega es «—», nunca un cero; mientras carga, nada', () => {
    for (const html of both({ error: true })) {
      expect(linkText(html, ADS)).toBe('Mi día—, contador por comprobar');
      expect(html.match(/—/g)).toHaveLength(5);
    }
    for (const html of both({ data: { ...data, measurementProblem: undefined } })) expect(linkText(html, `${ADS}/medicion`)).toContain('—');
    for (const html of both({ data: { ...data, measurementProblem: false } })) expect(linkText(html, `${ADS}/medicion`)).toBe('Medición');
    for (const html of both({})) expect(html).not.toContain('—');
    // Con un dato anterior se sigue enseñando aunque falle el refresco.
    for (const html of both({ data, error: true })) expect(linkText(html, ADS)).toContain('7');
  });

  it('contraída, el punto del icono sale con lo prioritario pendiente y se lee', () => {
    const dot = (d: Record<string, unknown>) => list(ROLES.admin, ADS, { collapsed: true, counts: { data: d } });
    expect(text(dot(data))).toContain('Google Ads, Tareas de hoy: 7');
    expect(text(dot({ ...data, todayTasks: 0 }))).not.toMatch(/Google Ads,/);
  });

  it('fuera de su espacio no se pintan', () => {
    for (const html of both({ data }, '/dashboard')) expect(html).not.toContain('Tareas de hoy');
  });

  it('se piden a la dirección exacta', () => expect(ads().countsUrl).toBe('/api/ads/menu'));
});

describe('Columna global: enlaces que conservan parámetros', () => {
  const kid = (label: string) => ads().children!.find((c) => c.label === label)!;

  it.each(['p=7&vista=x', 'desde=2026-11-01&hasta=2026-11-30&comparar=0', 'mio=1&p=mes', 'mio=0', 'mes=2026-11-01', ''])('«%s»: igual que los destinos de Google Ads', (search) => {
    const context = navigationContext(`?${search}`);
    for (const [label, id] of [['Mi día', 'dia'], ['Todas las cuentas', 'cuentas'], ['Cambios por revisar', 'cambios']] as const)
      expect(hrefWith(kid(label), search, true), label).toBe(destinationHref({ scope: 'global', id }, context));
  });

  it('solo dentro del espacio, y con la columna abierta o contraída', () => {
    expect(hrefWith(kid('Todas las cuentas'), 'p=7', false)).toBe(`${ADS}/cuentas`);
    for (const render of [list(ROLES.admin, `${ADS}/cuentas`, { search: 'p=7' }), menu(ads(), `${ADS}/cuentas`, { search: 'p=7' })]) expect(hrefs(render)).toContain(`${ADS}/cuentas?p=7`);
    expect(hrefs(menu(ads(), '/dashboard/clientes', { search: 'p=7' }))).toContain(`${ADS}/cuentas`);
  });
});

describe('Columna global: abrir y contraer', () => {
  it('la elección manda en cualquier ancho; sin ella, abierta desde 1280 px; el antiguo «open» no es una elección', () => {
    for (const wide of [true, false]) {
      expect(isCollapsed(readChoice('collapsed'), wide)).toBe(true);
      expect(isCollapsed(readChoice('expanded'), wide)).toBe(false);
      for (const none of [null, 'open', 'otra']) expect(isCollapsed(readChoice(none), wide)).toBe(!wide);
    }
  });

  it('el script de antes de pintar decide lo mismo', () => {
    for (const stored of [null, 'open', 'collapsed', 'expanded'])
      for (const wide of [true, false]) {
        const doc = { documentElement: { dataset: {} as Record<string, string> } };
        new Function('localStorage', 'matchMedia', 'document', SIDEBAR_SCRIPT)({ getItem: () => stored }, () => ({ matches: wide }), doc);
        expect(doc.documentElement.dataset.sidebar === 'collapsed', `${stored} ${wide}`).toBe(isCollapsed(readChoice(stored), wide));
      }
  });

  it('el botón está siempre: sin condición que lo oculte', () => {
    const shell = readFileSync(join(process.cwd(), 'components/app-shell/app-shell.tsx'), 'utf8');
    const button = shell.slice(shell.lastIndexOf('<button', shell.indexOf('onClick={toggle}')), shell.indexOf("'Contraer menú'"));
    expect(button).not.toMatch(/\bhidden\b|disabled/);
  });

  it('en el cajón del móvil las filas miden 44 px', () => {
    const links = [...list(ROLES.admin, ADS, { touch: true }).matchAll(/<a [^>]*class="([^"]*)"/g)].map((m) => m[1].split(' '));
    for (const c of links) expect(c).toContain('h-11');
  });

  it('la marcada se trae a la vista solo si no se ve', () => {
    const box = { top: 100, bottom: 500 };
    expect(revealDelta(box, { top: 200, bottom: 232 })).toBe(0);
    expect(revealDelta(box, { top: 520, bottom: 552 })).toBe(60);
    expect(revealDelta(box, { top: 60, bottom: 92 })).toBe(-48);
  });
});

describe('Buscador (Ctrl K)', () => {
  const find = (q: string, roles = ROLES.superadmin) => buildCommands(visibleNav(roles), roles).map((c) => ({ c, s: score(c, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.c);

  it('encuentra cada sección de Google Ads por su nombre, la primera', () => {
    for (const k of ads().children!) {
      // «Mi día» y «Ajustes» se llaman igual en SEO y en Google Ads (26 dic 2026): se buscan con el nombre del espacio.
      const repetida = ['Ajustes', 'Mi día'].includes(k.label);
      const [first, ...rest] = find(repetida ? `${k.label} google ads` : k.label);
      expect(repetida ? [first, ...rest].map((c) => c.href) : [first.href], k.label).toContain(k.href);
    }
  });

  it('cada pantalla sale una vez, y la portada lleva sus dos nombres', () => {
    const all = buildCommands(visibleNav(ROLES.superadmin), ROLES.superadmin);
    expect(new Set(all.map((c) => c.href)).size).toBe(all.length);
    expect(all.find((c) => c.href === ADS)).toMatchObject({ label: 'Google Ads', also: 'Mi día' });
  });

  it('no enseña lo de administración a quien no administra', () => {
    expect(buildCommands(visibleNav(ROLES.lector), ROLES.lector).map((c) => c.href)).not.toContain(`${ADS}/ajustes`);
  });
});
