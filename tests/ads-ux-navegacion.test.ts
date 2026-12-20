// Product Architect · fase A (1 dic 2026): el mapa de navegación de Google Ads se comprueba contra el código.
//  - La tabla de rutas de docs/ads/ARQUITECTURA-INFORMACION-ADS.md coincide con las páginas reales de
//    app/(dashboard)/dashboard/ads (ni rutas sin documentar ni documentadas que ya no existen).
//  - Cada pestaña y sub-pestaña de ads-tabs.tsx apunta a una ruta que existe.
//  - La «pestaña marcada» que declara el mapa es la que se ilumina según las reglas `active` de ads-tabs.tsx.
//  - El tipo declarado (pestaña, sub-pestaña, hija, redirección) cuadra con el código.
//  - Migas: todo tramo nuevo de Ads tiene nombre; los siete tramos pendientes y «Detalle» esperan al piloto (decisión 8).
// Lee el código fuente y afirma, al estilo de tests/ads-ficha.test.ts. Sin base de datos.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { breadcrumbs } from '@/components/app-shell/nav';

const ROOT = process.cwd();
const ADS = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads');
const BASE = '/dashboard/ads';
const ACCOUNT_ROOT = `${BASE}/cuentas/[accountId]`;
const DOC = join(ROOT, 'docs', 'ads', 'ARQUITECTURA-INFORMACION-ADS.md');

type DocRow = { route: string; type: string; tab: string; subTab: string | null };
type Tab = { label: string; href: string; exact: boolean; prefixes: string[] };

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
    const [tab, subTab] = m[3].split('›').map((s) => s.trim());
    rows.push({ route: m[1].trim(), type: m[2].trim(), tab, subTab: subTab ?? null });
  }
  return rows;
}

/** Lee las pestañas de ads-tabs.tsx: etiqueta, destino y sus reglas `active` (igualdad exacta y prefijos `under`). */
function parseTabs(fn: 'AdsModuleTabs' | 'AdsAccountTabs'): Tab[] {
  const src = readFileSync(join(ADS, 'ads-tabs.tsx'), 'utf8');
  const from = src.indexOf(`export function ${fn}`);
  expect(from, `no encuentro ${fn} en ads-tabs.tsx`).toBeGreaterThan(-1);
  const next = src.indexOf('export function', from + 10);
  const body = src.slice(from, next === -1 ? undefined : next);
  const base = fn === 'AdsModuleTabs' ? BASE : ACCOUNT_ROOT;
  const expand = (s: string) => s.replace(/\$\{(BASE|root)\}/g, base);
  const tabs: Tab[] = [];
  // Cada pestaña va en una línea; la regla `active` termina en la llave que cierra el objeto (las de `${BASE}` van seguidas
  // de «/» o de comilla invertida, no de coma, paréntesis o fin de línea).
  const re = /\{\s*href:\s*(BASE|root|`[^`]+`)\s*,\s*label:\s*'([^']+)'[^}\n]*?active:\s*\(p\)\s*=>\s*(.*?)\s*\}(?=\s*[,)\r\n]|\s*$)/g;
  for (const m of body.matchAll(re)) {
    const href = m[1] === 'BASE' || m[1] === 'root' ? base : expand(m[1].slice(1, -1));
    const active = m[3];
    tabs.push({
      label: m[2],
      href,
      exact: /p\s*===\s*(BASE|root)\b/.test(active),
      prefixes: [...active.matchAll(/under\(p,\s*`([^`]+)`\)/g)].map((x) => expand(x[1]))
    });
  }
  return tabs;
}

const isActive = (t: Tab, route: string) =>
  (t.exact && route === t.href) || t.prefixes.some((p) => route === p || route.startsWith(`${p}/`));

describe('Google Ads · el mapa de rutas del documento coincide con el código', () => {
  const pages = pageRoutes();
  const rows = docRows();
  const moduleTabs = parseTabs('AdsModuleTabs');
  const accountTabs = parseTabs('AdsAccountTabs');

  it('lee las pestañas de ads-tabs.tsx (cinco del módulo y ocho de la cuenta: Rendimiento entra con la E7)', () => {
    expect(moduleTabs.map((t) => t.label)).toEqual(['Hoy', 'Cartera', 'Leads', 'Aprendizaje', 'Ajustes']);
    expect(accountTabs.map((t) => t.label)).toEqual(['Resumen', 'Optimización', 'Rendimiento', 'Datos', 'Términos', 'Planificación', 'Mes e informe', 'Acuerdo']);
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

  it('cada pestaña y sub-pestaña apunta a una ruta que existe', () => {
    for (const t of [...moduleTabs, ...accountTabs]) {
      expect(pages.has(t.href), `la pestaña «${t.label}» apunta a ${t.href}, que no tiene page.tsx`).toBe(true);
    }
  });

  it('la pestaña marcada que declara el documento es la que se ilumina según ads-tabs.tsx', () => {
    for (const r of rows) {
      const lit = moduleTabs.filter((t) => isActive(t, r.route)).map((t) => t.label);
      expect(lit, `${r.route}: se iluminan ${JSON.stringify(lit)} y el documento dice «${r.tab}»`).toEqual([r.tab]);
      const inAccount = r.route === ACCOUNT_ROOT || r.route.startsWith(`${ACCOUNT_ROOT}/`);
      const sub = inAccount ? accountTabs.filter((t) => isActive(t, r.route)).map((t) => t.label) : [];
      expect(sub, `${r.route}: sub-pestaña iluminada ${JSON.stringify(sub)} y el documento dice «${r.subTab ?? '—'}»`).toEqual(
        r.subTab ? [r.subTab] : []
      );
    }
  });

  it('el tipo declarado cuadra con el código', () => {
    const moduleHrefs = new Set(moduleTabs.map((t) => t.href));
    const accountHrefs = new Set(accountTabs.map((t) => t.href));
    for (const r of rows) {
      const file = pages.get(r.route);
      if (!file) continue; // ya lo señala la prueba de arriba
      const src = readFileSync(file, 'utf8');
      const expected = moduleHrefs.has(r.route)
        ? 'pestaña'
        : accountHrefs.has(r.route)
          ? 'sub-pestaña'
          : /\bredirect\(/.test(src) && !/<PageHeader\b/.test(src)
            ? 'redirección'
            : 'hija';
      expect(r.type, `${r.route}`).toBe(expected);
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
      [`${BASE}/hallazgos`]: 'Hallazgos',
      [`${BASE}/ajustes/avisos`]: 'Avisos y tareas',
      [`${BASE}/ajustes/conexion`]: 'Conexión con Google',
      [`${BASE}/ajustes/dia-cero`]: 'Día de la cuenta real',
      [`${BASE}/ajustes/previa`]: 'Vista previa',
      [`${BASE}/leads/guia`]: 'Guía'
    };
    for (const [path, label] of Object.entries(expected)) expect(breadcrumbs(path).at(-1)?.label, path).toBe(label);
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

  it('las siete sub-pestañas de la cuenta muestran nombre, número copiable y «Abrir Google Ads» de la cuenta (P1, CA6)', () => {
    const layout = readFileSync(join(ACCOUNT_DIR, 'layout.tsx'), 'utf8');
    expect(layout).toContain('<AccountHeader');
    expect(layout).toContain("requirePagePermission('view')");
    expect(layout.indexOf('<AccountHeader')).toBeLessThan(layout.indexOf('<AdsAccountTabs'));
    expect(layout).toMatch(/<Suspense fallback=\{<AccountHeaderSkeleton \/>\}>/);
    const header = readFileSync(join(ACCOUNT_DIR, 'account-header.tsx'), 'utf8');
    for (const piece of ['<h1', '<AccountIdCopy', '{h.gads.label}', '<AccountCrumb']) expect(header, piece).toContain(piece);
    expect(header).toContain('/integraciones');
    expect(accountPages().map(([r]) => r.slice(ACCOUNT_ROOT.length) || '/').sort()).toEqual(['/', '/acuerdo', '/datos', '/integraciones', '/mes', '/optimizacion', '/planificacion', '/porque', '/rendimiento', '/terminos']);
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

  it('las etiquetas de la última miga (TAB_LABEL) son las de las sub-pestañas de ads-tabs.tsx (supervisión F12)', () => {
    const tabs = readFileSync(join(ADS, 'ads-tabs.tsx'), 'utf8');
    const crumb = readFileSync(join(ACCOUNT_DIR, 'account-crumb.tsx'), 'utf8');
    const map = crumb.match(/TAB_LABEL: Record<string, string> = \{([^}]*)\}/)?.[1] ?? '';
    const pairs = [...map.matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]] as const);
    expect(pairs.length).toBe(7);
    for (const [seg, label] of pairs) {
      expect(tabs, `«${label}» no es una etiqueta de ads-tabs.tsx`).toContain(`label: '${label}'`);
      expect(tabs, `la pestaña «${label}» no apunta a /${seg}`).toContain(`\${root}/${seg}`);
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
