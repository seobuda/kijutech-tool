// Product Architect · fase A (1 dic 2026): el mapa de navegación de Google Ads se comprueba contra el código.
//  - La tabla de rutas de docs/ads/ARQUITECTURA-INFORMACION-ADS.md coincide con las páginas reales de
//    app/(dashboard)/dashboard/ads (ni rutas sin documentar ni documentadas que ya no existen).
//  - Ads v2 (22 dic 2026): cada entrada del menú lateral apunta a una ruta que existe, y la entrada que declara el mapa es la
//    que ilumina el estado real de la navegación. El tipo (menú, menú de cuenta, hija, anterior) cuadra con el catálogo.
//  - Migas: todo tramo nuevo de Ads tiene nombre; los siete tramos pendientes y «Detalle» esperan al piloto (decisión 8).
// Lee el código fuente y afirma, al estilo de tests/ads-ficha.test.ts. Sin base de datos.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { breadcrumbs } from '@/components/app-shell/nav';
import { ACCOUNT_NAV_GROUPS, GLOBAL_NAV_GROUPS, getNavLabel } from '@/app/(dashboard)/dashboard/ads/_navigation/catalog';
import { TAB_LABEL } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/account-crumb';
import { canonicalPath } from '@/app/(dashboard)/dashboard/ads/_navigation/destinations';
import { buildNavigationState, litEntry } from '@/app/(dashboard)/dashboard/ads/_navigation/state';
import { PLAN_VISTAS, planHref } from '@/lib/ads/vistas';
import type { NavTarget } from '@/app/(dashboard)/dashboard/ads/_navigation/types';

const ROOT = process.cwd();
const ADS = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads');
const BASE = '/dashboard/ads';
const ACCOUNT_ROOT = `${BASE}/cuentas/[accountId]`;
const DOC = join(ROOT, 'docs', 'ads', 'ARQUITECTURA-INFORMACION-ADS.md');

type DocRow = { route: string; type: string; tab: string };

function pageRoutes(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === 'page.tsx') {
        const rel = relative(ADS, dir).split(sep).filter(Boolean).join('/');
        out.set(rel ? `${BASE}/${rel}` : BASE, full);
      }
    }
  };
  walk(ADS);
  return out;
}

function docRows(): DocRow[] {
  const text = readFileSync(DOC, 'utf8');
  const start = text.indexOf('<!-- mapa-rutas:inicio -->');
  const end = text.indexOf('<!-- mapa-rutas:fin -->');
  expect(start, 'falta el marcador <!-- mapa-rutas:inicio --> en ARQUITECTURA-INFORMACION-ADS.md').toBeGreaterThan(-1);
  expect(end, 'falta el marcador <!-- mapa-rutas:fin -->').toBeGreaterThan(start);
  const rows: DocRow[] = [];
  for (const line of text.slice(start, end).split(/\r?\n/)) {
    const m = line.match(/^\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/);
    if (!m) continue;
    rows.push({ route: m[1].trim(), type: m[2].trim(), tab: m[3].trim() });
  }
  return rows;
}

const UID = '00000000-0000-4000-8000-000000000000';
/** Entradas del menú lateral con su ruta: del catálogo y de los destinos reales, no de una copia. */
const entries = (groups: typeof GLOBAL_NAV_GROUPS, scope: 'global' | 'account') =>
  groups.flatMap((g) =>
    g.items.map((i) => ({
      id: i.id,
      admin: i.permission === 'admin',
      label: getNavLabel(i.id, null) ?? 'Por qué cambian los resultados',
      route: canonicalPath((scope === 'global' ? { scope, id: i.id } : { scope, id: i.id, accountId: UID }) as NavTarget).replace(UID, '[accountId]')
    }))
  );
const litLabel = (route: string): string | null => {
  const pathname = route.replace(/\[[^\]]+\]/g, UID);
  const state = buildNavigationState({ location: { pathname, search: '' }, permissions: { status: 'ready', canView: true, isAdmin: true }, account: { status: 'loading' }, badges: {} });
  const id = litEntry(state, pathname);
  return id ? (getNavLabel(id, null) ?? 'Por qué cambian los resultados') : null;
};

describe('Google Ads · el mapa de rutas del documento coincide con el código', () => {
  const pages = pageRoutes();
  const rows = docRows();
  const menu = entries(GLOBAL_NAV_GROUPS, 'global');
  const accountMenu = entries(ACCOUNT_NAV_GROUPS, 'account');

  it('el menú tiene las entradas del diseño, y las de responsable van marcadas como de administrador', () => {
    expect(menu.map((t) => t.label)).toEqual(['Mi día', 'Cambios por revisar', 'Todas las cuentas', 'Búsquedas', 'Medición', 'Practicar y mi progreso', 'Equipo y avisos', 'Añadir una cuenta', 'Ajustes']);
    expect(accountMenu.map((t) => t.label)).toEqual(['Resumen', 'Qué hacer', 'Por qué cambian los resultados', 'Campañas', 'Búsquedas', 'Mes y presupuesto', 'Informe al cliente', 'Revisión quincenal', 'Objetivo', 'Técnicas y ensayos', 'Integraciones']);
    expect([...menu, ...accountMenu].filter((t) => t.admin).map((t) => t.id)).toEqual(['equipo', 'alta', 'ajustes', 'tecnicas', 'integraciones']);
  });

  it('cada página de app/(dashboard)/dashboard/ads está en la tabla y cada fila de la tabla es una página', () => {
    const documented = new Set(rows.map((r) => r.route));
    const real = new Set(pages.keys());
    const sinDocumentar = [...real].filter((r) => !documented.has(r));
    const sinPagina = [...documented].filter((r) => !real.has(r));
    expect(sinDocumentar, 'rutas nuevas: añádelas a la tabla de ARQUITECTURA-INFORMACION-ADS.md §2').toEqual([]);
    expect(sinPagina, 'filas de la tabla sin page.tsx: quítalas o márcalas en el registro como retiradas').toEqual([]);
    expect(rows.length, 'una fila repetida en la tabla').toBe(documented.size);
  });

  it('cada entrada del menú apunta a una ruta que existe', () => {
    for (const t of [...menu, ...accountMenu]) expect(pages.has(t.route), `«${t.label}» apunta a ${t.route}, que no tiene page.tsx`).toBe(true);
  });

  it('la entrada marcada que declara el documento es la que ilumina el menú', () => {
    for (const r of rows) expect(litLabel(r.route), `${r.route}: el documento dice «${r.tab}»`).toBe(r.tab);
  });

  it('el tipo declarado cuadra con el menú', () => {
    const top = new Set(menu.map((t) => t.route));
    const inAccount = new Set(accountMenu.map((t) => t.route));
    for (const r of rows) {
      const allowed = top.has(r.route) ? ['menú'] : inAccount.has(r.route) ? ['menú de cuenta'] : ['hija', 'anterior'];
      expect(allowed, r.route).toContain(r.type);
    }
  });
});

describe('Google Ads · migas', () => {
  // Piloto (decisión 8 de Enric, 1 dic 2026): los siete tramos que salían en crudo ya tienen nombre en SEGMENT_LABELS.
  // La lista queda vacía: un tramo nuevo sin nombre hace fallar la prueba (CA8).
  const PENDIENTES_DEL_PILOTO = new Set<string>();
  const UUID = '00000000-0000-4000-8000-000000000000';

  it('todo tramo fijo de una ruta de Ads tiene nombre de miga (sin excepciones)', () => {
    expect(PENDIENTES_DEL_PILOTO.size).toBe(0);
    const sinNombre: string[] = [];
    for (const route of pageRoutes().keys()) {
      const concrete = route.replace(/\[[^\]]+\]/g, UUID);
      const segs = concrete.split('/').filter(Boolean).filter((s) => s !== 'dashboard');
      const crumbs = breadcrumbs(concrete);
      segs.forEach((seg, i) => {
        if (seg === UUID || PENDIENTES_DEL_PILOTO.has(seg)) return;
        if (crumbs[i]?.label === seg) sinNombre.push(`${route} → «${seg}»`);
      });
    }
    expect(sinNombre, 'añade el tramo a SEGMENT_LABELS (archivo compartido: con aprobación)').toEqual([]);
  });

  it('los siete tramos del piloto (datos, hallazgos, avisos, conexion, dia-cero, previa, guia) tienen nombre de miga (P2, decisión 8)', () => {
    const expected: Record<string, string> = {
      [`${BASE}/cuentas/${UUID}/datos`]: 'Datos',
      [`${BASE}/hallazgos`]: 'Tarea',
      [`${BASE}/ajustes/avisos`]: 'Avisos y tareas',
      [`${BASE}/ajustes/conexion`]: 'Conexión con Google',
      [`${BASE}/ajustes/dia-cero`]: 'Día de la cuenta real',
      [`${BASE}/ajustes/previa`]: 'Vista previa',
      [`${BASE}/leads/guia`]: 'Guía'
    };
    for (const [path, label] of Object.entries(expected)) expect(breadcrumbs(path).at(-1)?.label, path).toBe(label);
  });

  it('menú, migas y cabecera llaman igual a cada tramo, salvo las formas cortas ya decididas', () => {
    const miga = (path: string) => breadcrumbs(path).at(-1)?.label;
    // Miga y cabecera de la cuenta: sin excepciones.
    for (const [seg, label] of Object.entries(TAB_LABEL)) expect(miga(`${BASE}/cuentas/${UUID}/${seg}`), seg).toBe(label);
    // Menú frente a miga. La miga abrevia a propósito; «porque» depende en el menú del tipo de cuenta.
    const distintas: Record<string, [string | null, string | undefined]> = {};
    for (const [groups, scope] of [[GLOBAL_NAV_GROUPS, 'global'], [ACCOUNT_NAV_GROUPS, 'account']] as const) {
      for (const { id } of groups.flatMap((g) => g.items)) {
        // La raíz no tiene tramo propio: su miga es «Google Ads» o el nombre de la cuenta.
        if (id === 'dia' || id === 'resumen') continue;
        const menu = getNavLabel(id, null);
        const label = miga(canonicalPath((scope === 'global' ? { scope, id } : { scope, id, accountId: UUID }) as NavTarget));
        if (menu !== label) distintas[id] = [menu, label];
      }
    }
    expect(distintas).toEqual({
      porque: [null, 'Por qué cambia'],
      mes: ['Mes y presupuesto', 'Mes'],
      informe: ['Informe al cliente', 'Informe'],
      revision: ['Revisión quincenal', 'Revisión']
    });
  });

  it('«Técnicas y ensayos» se llama igual en su dirección y en la antigua, que abre la misma página (24 dic 2026)', () => {
    const nombre = getNavLabel('tecnicas', null);
    expect(nombre).toBe('Técnicas y ensayos');
    for (const seg of ['tecnicas', 'planificacion']) {
      const path = `${BASE}/cuentas/${UUID}/${seg}`;
      expect(breadcrumbs(path).at(-1)?.label, seg).toBe(nombre);
      expect(TAB_LABEL[seg], seg).toBe(nombre);
      expect(litLabel(path), seg).toBe(nombre);
    }
    for (const v of PLAN_VISTAS) expect(planHref(UUID, v.key).split('?')[0]).toBe(`${BASE}/cuentas/${UUID}/tecnicas`);
    // La misma página: conserva todas las vistas y los parámetros (resultado, practica, propuesta, operacion).
    expect(readFileSync(join(ADS, 'cuentas', '[accountId]', 'tecnicas', 'page.tsx'), 'utf8')).toContain("export { default } from '../planificacion/page'");
    // Ningún texto visible manda a una pantalla «Planificación», que ya no existe con ese nombre (sin contar comentarios).
    for (const file of ['cuentas/[accountId]/revision-view.tsx', 'cuentas/[accountId]/rendimiento/page.tsx', 'expert-ask.tsx'])
      expect(readFileSync(join(ADS, ...file.split('/')), 'utf8').replace(/^\s*\/\/.*$/gm, ''), file).not.toContain('Planificación');
    expect(readFileSync(join(ROOT, 'lib', 'ads', 'guidance', 'catalog.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '')).not.toContain('en Planificación');
  });

  it('los enlaces externos del hallazgo admiten varias líneas en móvil', () => {
    const source = readFileSync(join(ADS, 'hallazgos', '[findingId]', 'page.tsx'), 'utf8');
    expect(source.slice(source.indexOf('view.links.map'))).toMatch(/max-w-full whitespace-normal/);
  });
  it('nombra la cuenta intermedia sin repetirla en la pestaña y enlaza su resumen', () => {
    const path = BASE + '/cuentas/' + UUID;
    const named = { account:'Clínica Sol', label:'Clínica Sol · Datos' };
    expect(breadcrumbs(path + '/datos', named).slice(-2)).toEqual([
      {href:path, label:'Clínica Sol'}, {href:path + '/datos',label:'Datos'}
    ]);
    expect(breadcrumbs(path).at(-1)?.label).toBe('Cuenta');
    const finding = BASE + '/hallazgos/' + UUID;
    expect(breadcrumbs(finding).at(-1)?.label).toBe('Hallazgo');
    expect(breadcrumbs(finding,{label:'Pérdida de clics'}).at(-1)?.label).toBe('Pérdida de clics');
    expect(breadcrumbs('/dashboard/clientes/' + UUID).at(-1)?.label).toBe('Detalle');
  });
});

describe('Google Ads · contexto de cuenta (piloto PA-PRES-01)', () => {
  const ACCOUNT_DIR = join(ADS, 'cuentas', '[accountId]');
  const accountPages = () => [...pageRoutes().entries()].filter(([r]) => r === ACCOUNT_ROOT || r.startsWith(`${ACCOUNT_ROOT}/`));

  it('existe el documento de arquitectura de información y su tabla de rutas', () => {
    expect(existsSync(DOC)).toBe(true);
  });

  it('toda pantalla de cuenta lleva sus datos (número copiable, «Abrir Google Ads», cliente) y avisa arriba de lo no comprobado (P1, CA6)', () => {
    const layout = readFileSync(join(ACCOUNT_DIR, 'layout.tsx'), 'utf8');
    expect(layout).toContain("requirePagePermission('view')");
    expect(layout.indexOf('<AccountHeaderTop')).toBeGreaterThan(-1);
    expect(layout.indexOf('<AccountHeaderTop')).toBeLessThan(layout.indexOf('{children}'));
    expect(layout.indexOf('<AccountHeader ')).toBeGreaterThan(layout.indexOf('{children}'));
    expect(layout).toMatch(/<Suspense fallback=\{<AccountHeaderSkeleton \/>\}>/);
    const header = readFileSync(join(ACCOUNT_DIR, 'account-header.tsx'), 'utf8');
    for (const piece of ['<AccountIdCopy', '{h.gads.label}', '<AccountCrumb', '<UncheckedNotice']) expect(header, piece).toContain(piece);
    // El título es de cada pantalla: dos <h1> romperían la lectura con lector de pantalla.
    expect(header).not.toContain('<h1');
    expect(header).toContain('/integraciones');
  });

  it('la cabecera vive en el layout y en ningún otro sitio: ninguna página de la cuenta lleva PageHeader, CrumbLabel ni «Volver a la cuenta» (P11, CA6)', () => {
    for (const [route, file] of accountPages()) {
      const src = readFileSync(file, 'utf8');
      expect(src, route).not.toMatch(/<PageHeader\b/);
      expect(src, route).not.toMatch(/<CrumbLabel\b/);
      // El texto del botón (no los comentarios que cuentan que se quitó).
      expect(src, route).not.toMatch(/>\s*(?:<[^>]+\/>\s*)?Volver a la cuenta/);
      expect(src, route).not.toContain('<AccountHeader');
    }
    // Botones que repetían una pestaña (P11): «Mes, cierre e informe» y «Acuerdo de objetivos» del punto 7, y
    // «Aprendizaje de la agencia» en Planificación.
    expect(readFileSync(join(ACCOUNT_DIR, 'review-script.tsx'), 'utf8')).not.toMatch(/\/mes`\}>|\/acuerdo`\}>/);
    expect(readFileSync(join(ACCOUNT_DIR, 'planificacion', 'page.tsx'), 'utf8')).not.toContain('href="/dashboard/ads/aprendizaje"');
  });

  it('la última miga (TAB_LABEL) nombra todas las secciones de la cuenta', () => {
    const crumb = readFileSync(join(ACCOUNT_DIR, 'account-crumb.tsx'), 'utf8');
    const map = crumb.match(/TAB_LABEL: Record<string, string> = \{([^}]*)\}/)?.[1] ?? '';
    const named = new Set([...map.matchAll(/(\w+): '([^']+)'/g)].map((m) => m[1]));
    for (const [route] of accountPages()) {
      const seg = route.slice(ACCOUNT_ROOT.length + 1).split('/')[0];
      if (seg) expect(named.has(seg), `/${seg} no tiene nombre en TAB_LABEL`).toBe(true);
    }
  });

  it('desde Términos, «Abrir Google Ads» está a un clic: la cabecera con el enlace se pinta en el layout que envuelve Términos', () => {
    const header = readFileSync(join(ACCOUNT_DIR, 'account-header.tsx'), 'utf8');
    expect(header).toMatch(/<a href=\{h\.gads\.url\} target="_blank"/);
    expect(existsSync(join(ACCOUNT_DIR, 'terminos', 'page.tsx'))).toBe(true);
    expect(existsSync(join(ACCOUNT_DIR, 'terminos', 'layout.tsx')), 'un layout propio de Términos escondería la cabecera').toBe(false);
  });
  // El presupuesto de pantalla (antes un it.todo aquí) se comprueba en tests/ads-ux-vistas.test.ts (CA3-CA5).
});
