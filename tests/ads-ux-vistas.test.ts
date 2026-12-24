// Product Architect · piloto (1 dic 2026): regla PA-PRES-01 «una vista, una pregunta» (docs/ads/PATRONES-UI-ADS.md §5).
//  - CA1: toda vista declara su pregunta; ninguna pantalla tiene más de 6 vistas; `parseVista` cae en la de por defecto.
//  - CA10: el estado va en la dirección (`hoyHref` conserva `mio` y `detalle`; `resumenHref`; anclas antiguas).
//  - CA3: cada vista (las 4 de Hoy, las 2 del Resumen y la cabecera de la cuenta) se pinta sin fallar con admin, editor y
//    lector, con datos de verdad en modo simulado (peor caso) y con una cuenta vacía. El lector no ve respuestas.
//  - CA4: sobre lo pintado, ningún bloque dentro de otro, ningún índice de anclas, un plegado de evidencia por bloque.
//  - CA5: presupuesto de 5 bloques y 5 h2 visibles por vista: INFORMA (console.warn) y no bloquea hasta que Enric apruebe
//    PA-PRES-01; las excepciones se leen de la tabla de PATRONES-UI-ADS.md §5. Imprime el recuento de cada vista.
//  - CA9: todo href="#x" tiene su id en la misma vista; cada ancla antigua existe en la vista a la que apunta.
//  - CA11: como mucho 4 cifras destacadas por vista.
// Tanda 2 (3 dic 2026): Términos (3 vistas), Mes e informe (2) y Planificación (5) entran en CA1, CA10 y en el pintado con
// los tres roles (bloques exactos por vista, ≤ 5 bloques, ≤ 4 cifras, y el lector sin botones de acción); y la guarda de
// cambios sin guardar de las pestañas de vista (con marcador no se navega al primer clic).
// Con base de datos (tenant de prueba propio que se borra al terminar; descarga apagada).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsClientReports, tenants } from '@/lib/db/schema';
import { HOY_VISTAS, LEGACY_ANCHORS, MES_VISTAS, PANTALLAS_CON_VISTAS, PLAN_VISTAS, PLAN_VISTA_SECTIONS, RESUMEN_VISTAS, SIN_GUARDAR_ATTR, TERMINOS_VISTAS, frenaPorSinGuardar, hoyHref, mesHref, parseVista, planHref, resumenHref, terminosHref, visibleVistas } from '@/lib/ads/vistas';
import { PLAN_RESPONSE_LABEL, PLAN_SECTIONS } from '@/lib/ads/plan-labels';
import { TermBatch } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/term-batch';
import { ApplySection } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/apply-section';
import { MesView, mesTabNotes } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/mes/mes-view';
import { PlanBar, PlanVistaView, planVistaCounts } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-view';
import { needsConsult, nextStep } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/plan-rows';
import { SAFETY_NOTE } from '@/lib/ads/glossary';
import { hoyTabCounts, RESPONSE_OPTIONS, todayCounts } from '@/lib/ads/hoy-cartera';
import { ActividadView, EsperaView, HacerView, TecnicoView } from '@/app/(dashboard)/dashboard/ads/hoy-views';
import { EstadoView } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/estado-view';
import { RevisionView } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/revision-view';
import { AccountHeaderView } from '@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/account-header';

// Sin enrutador de Next: lo mínimo para pintar componentes de cliente en el servidor.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  }
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown; scroll?: unknown } & Record<string, unknown>) =>
      React.createElement('a', { href: typeof href === 'string' ? href : String(href), ...rest }, children)
  };
});

describe('Google Ads · vistas: cada una con su pregunta (CA1)', () => {
  it('toda vista declara una pregunta y ninguna pantalla pasa de 6 vistas', () => {
    for (const [name, list] of Object.entries(PANTALLAS_CON_VISTAS)) {
      expect(list.length, name).toBeGreaterThan(1);
      expect(list.length, name).toBeLessThanOrEqual(6);
      expect(new Set(list.map((v) => v.key)).size, `${name}: claves repetidas`).toBe(list.length);
      for (const v of list) {
        expect(v.question.trim().endsWith('?'), `${name}/${v.key}: la pregunta termina en «?»`).toBe(true);
        expect(v.label.length, `${name}/${v.key}`).toBeGreaterThan(2);
      }
      expect(list[0].adminOnly, `${name}: la vista por defecto no puede ser solo de administración`).toBeFalsy();
    }
  });

  it('parseVista cae en la vista por defecto ante un valor desconocido, vacío o repetido', () => {
    expect(parseVista(HOY_VISTAS, undefined)).toBe('hacer');
    expect(parseVista(HOY_VISTAS, '')).toBe('hacer');
    expect(parseVista(HOY_VISTAS, 'otra')).toBe('hacer');
    expect(parseVista(HOY_VISTAS, ['espera', 'actividad'])).toBe('espera');
    expect(parseVista(HOY_VISTAS, 'actividad')).toBe('actividad');
    expect(parseVista(RESUMEN_VISTAS, 'revision')).toBe('revision');
    expect(parseVista(RESUMEN_VISTAS, 'REVISION')).toBe('estado');
  });

  it('la vista técnica solo la ve administración: sin serlo, cae en la de por defecto', () => {
    expect(parseVista(HOY_VISTAS, 'tecnico')).toBe('hacer');
    expect(parseVista(HOY_VISTAS, 'tecnico', { isAdmin: false })).toBe('hacer');
    expect(parseVista(HOY_VISTAS, 'tecnico', { isAdmin: true })).toBe('tecnico');
    expect(visibleVistas(HOY_VISTAS, false).map((v) => v.key)).toEqual(['hacer', 'espera', 'actividad']);
    expect(visibleVistas(HOY_VISTAS, true).map((v) => v.key)).toEqual(['hacer', 'espera', 'actividad', 'tecnico']);
  });
});

describe('Google Ads · vistas: el estado va en la dirección (CA10)', () => {
  it('hoyHref: la vista por defecto no lleva «vista=» y se conservan «mio» y «detalle»', () => {
    expect(hoyHref('hacer')).toBe('/dashboard/ads');
    expect(hoyHref('hacer', { hash: 'tareas' })).toBe('/dashboard/ads#tareas');
    expect(hoyHref('espera')).toBe('/dashboard/ads?vista=espera');
    expect(hoyHref('actividad', { mio: true })).toBe('/dashboard/ads?vista=actividad&mio=1');
    expect(hoyHref('hacer', { mio: true, detalle: true })).toBe('/dashboard/ads?mio=1&detalle=1');
    expect(hoyHref('tecnico', { mio: false, detalle: true })).toBe('/dashboard/ads?vista=tecnico&detalle=1');
  });

  it('resumenHref: Estado sin parámetro, Revisión con él, y ancla al final', () => {
    const id = '00000000-0000-4000-8000-000000000000';
    expect(resumenHref(id, 'estado')).toBe(`/dashboard/ads/cuentas/${id}`);
    expect(resumenHref(id, 'estado', 'hallazgos')).toBe(`/dashboard/ads/cuentas/${id}#hallazgos`);
    expect(resumenHref(id, 'revision', 'dinero')).toBe(`/dashboard/ads/cuentas/${id}?vista=revision#dinero`);
  });

  it('las once anclas del índice antiguo tienen vista (ninguna se pierde)', () => {
    const antiguas = ['hallazgos', 'campanas', 'visibilidad', 'acuerdo', 'guion', 'dinero', 'margen', 'despues-del-clic', 'cierre', 'reglas', 'cambios'];
    expect(Object.keys(LEGACY_ANCHORS).sort()).toEqual([...antiguas].sort());
    const keys = new Set<string>(RESUMEN_VISTAS.map((v) => v.key));
    for (const v of Object.values(LEGACY_ANCHORS)) expect(keys.has(v)).toBe(true);
  });

  // Tanda 2: Términos, Mes e informe y Planificación.
  it('terminosHref, mesHref y planHref: la vista por defecto sin «vista=» (los enlaces antiguos caen en ella) y el mes se conserva', () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const base = `/dashboard/ads/cuentas/${id}`;
    expect(terminosHref(id, 'lote')).toBe(`${base}/terminos`);
    expect(terminosHref(id, 'explorar')).toBe(`${base}/terminos?vista=explorar`);
    expect(terminosHref(id, 'listas')).toBe(`${base}/terminos?vista=listas`);
    expect(mesHref(id, 'cierre')).toBe(`${base}/mes`);
    expect(mesHref(id, 'cierre', '2026-11-01')).toBe(`${base}/mes?mes=2026-11-01`);
    expect(mesHref(id, 'informe')).toBe(`${base}/mes?vista=informe`);
    expect(mesHref(id, 'informe', '2026-11-01')).toBe(`${base}/mes?vista=informe&mes=2026-11-01`);
    expect(mesHref(id, 'informe', null)).toBe(`${base}/mes?vista=informe`);
    expect(planHref(id, 'margen')).toBe(`${base}/tecnicas`);
    expect(planHref(id, 'ajustes')).toBe(`${base}/tecnicas?vista=ajustes`);
    expect(parseVista(TERMINOS_VISTAS, 'otra')).toBe('lote');
    expect(parseVista(MES_VISTAS, undefined)).toBe('cierre');
    expect(parseVista(PLAN_VISTAS, ['cliente'])).toBe('cliente');
  });

  it('Planificación: cada sección del guion vive en una vista y solo en una', () => {
    const placed = Object.values(PLAN_VISTA_SECTIONS).flat();
    expect([...placed].sort()).toEqual(PLAN_SECTIONS.map((s) => s.key).sort());
    expect(new Set(placed).size).toBe(placed.length);
  });
});

describe('Google Ads · vistas: guarda de cambios sin guardar al cambiar de vista (tanda 2)', () => {
  it('con marcador no se navega al primer clic; el segundo clic en la misma pestaña sale; sin marcador nunca frena', () => {
    expect(frenaPorSinGuardar({ marcador: true, avisadoPara: null, destino: 'informe' })).toBe(true);
    expect(frenaPorSinGuardar({ marcador: true, avisadoPara: 'informe', destino: 'informe' })).toBe(false);
    // Avisado para otra pestaña: vuelve a avisar para esta.
    expect(frenaPorSinGuardar({ marcador: true, avisadoPara: 'cierre', destino: 'informe' })).toBe(true);
    expect(frenaPorSinGuardar({ marcador: false, avisadoPara: null, destino: 'informe' })).toBe(false);
  });

  it('las pestañas usan la guarda y los dos formularios del mes pintan el marcador; sin la ventana del navegador', () => {
    const ADS = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads');
    const tabs = readFileSync(join(ADS, 'view-tabs.tsx'), 'utf8');
    expect(tabs).toContain('frenaPorSinGuardar({ marcador: document.querySelector(`[${SIN_GUARDAR_ATTR}]`) !== null');
    expect(tabs).toContain('role="status"');
    expect(tabs).not.toMatch(/\bconfirm\(/);
    const ui = readFileSync(join(ADS, 'cuentas', '[accountId]', 'revision-ui.tsx'), 'utf8');
    expect(SIN_GUARDAR_ATTR).toBe('data-sin-guardar');
    expect([...ui.matchAll(/data-sin-guardar=\{/g)].length, 'ReportEditor y CloseMonthForm').toBe(2);
  });
});

// --- CA3-CA11: cada vista se pinta con datos de verdad (modo simulado) y con los tres roles ----------------------------
// Se pintan los componentes de presentación (los mismos que usan las páginas) con renderToStaticMarkup, con los datos que
// devuelven las funciones de las páginas sobre una cuenta de prueba en modo simulado (peor caso: las 5 cuentas simuladas
// con sus escenarios) y sobre una cuenta vacía. next/navigation y next/link se sustituyen (no hay enrutador).

const ROLES = {
  admin: { canEdit: true, isAdmin: true, canApprove: true },
  editor: { canEdit: true, isAdmin: false, canApprove: false },
  lector: { canEdit: false, isAdmin: false, canApprove: false }
} as const;
type Role = keyof typeof ROLES;

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);

/** Estructura medida sobre el HTML pintado: bloques de primer nivel, bloques anidados, plegados por bloque, h2 visibles. */
function structure(html: string) {
  const stack: { tag: string; bloque: string | null; plegado: boolean }[] = [];
  const blocks: string[] = [];
  const nested: string[] = [];
  const foldsPerBlock = new Map<string, number>();
  // Supervisión §4: por bloque, sub-apartados con título (h3) y plegados a cualquier profundidad (sin contar «Explain»).
  const inner = new Map<string, { h3: number; details: number }>();
  let h2 = 0;
  let h3 = 0;
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)) {
    const [, close, tagRaw, attrs, selfClose] = m;
    const tag = tagRaw.toLowerCase();
    if (close) {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag === tag) {
        stack.length = i;
        break;
      }
      continue;
    }
    const bloque = attrs.match(/\sdata-bloque="([^"]*)"/)?.[1] ?? null;
    const plegado = /\sdata-plegado=""/.test(attrs);
    const outerBlock = [...stack].reverse().find((s) => s.bloque !== null);
    if (outerBlock) {
      const k = outerBlock.bloque!;
      const cur = inner.get(k) ?? { h3: 0, details: 0 };
      if (tag === 'h3') cur.h3++;
      if (tag === 'details' && !/class="text-xs text-muted-foreground\s/.test(attrs)) cur.details++;
      inner.set(k, cur);
    }
    if (bloque !== null) {
      if (outerBlock) nested.push(`${bloque} dentro de ${outerBlock.bloque}`);
      else blocks.push(bloque);
    } else if (plegado && outerBlock) {
      // Un plegado de evidencia dentro de un bloque (no dentro de otro plegado).
      if (!stack.some((s) => s.plegado)) foldsPerBlock.set(outerBlock.bloque!, (foldsPerBlock.get(outerBlock.bloque!) ?? 0) + 1);
    }
    if (tag === 'h2' && !/class="[^"]*\bsr-only\b/.test(attrs)) h2++;
    if (tag === 'h3') h3++;
    if (!VOID.has(tag) && !selfClose) stack.push({ tag, bloque, plegado });
  }
  return { blocks, nested, foldsPerBlock, inner, h2, h3 };
}

const ids = (html: string) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const hashLinks = (html: string) => [...html.matchAll(/\shref="#([^"]+)"/g)].map((m) => m[1]);
/** Cifras destacadas: el valor grande de StatCard (components/ui/page.tsx). */
const bigFigures = (html: string) => [...html.matchAll(/text-2xl font-semibold tracking-tight tabular-nums/g)].length;

/** Excepciones escritas de docs/ads/PATRONES-UI-ADS.md §5 (la prueba lee la tabla). */
function writtenExceptions(): string {
  const doc = readFileSync(join(process.cwd(), 'docs', 'ads', 'PATRONES-UI-ADS.md'), 'utf8');
  const from = doc.indexOf('**Excepciones escritas**');
  return from < 0 ? '' : doc.slice(from, doc.indexOf('**Antipatrón AP-PRES-01', from));
}

describe('Google Ads · cada vista se pinta con admin, editor y lector (CA3) y su estructura (CA4, CA5, CA9, CA11)', () => {
  const SLUG = 'prueba-ads-ux-vistas';
  const SLUG_EMPTY = 'prueba-ads-ux-vistas-vacia';
  let tid = '';
  let tidEmpty = '';
  let accountIds: string[] = [];
  let emptyAccount = '';
  const report: string[] = [];
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
    await db.delete(tenants).where(eq(tenants.slug, SLUG_EMPTY));
  };

  beforeAll(async () => {
    await cleanup();
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync } = await import('@/lib/ads/sync');
    const { evaluateAll } = await import('@/lib/ads/findings');
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads vistas', slug: SLUG }).returning();
    tid = t.id;
    await saveCredentials(tid, 'SIM', 'prueba');
    // Sin encender la descarga: el trabajador de la app local no recoge trabajos de esta cuenta mientras corre la prueba.
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 3, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    const s = await runFullSync(tid);
    expect(s.errors).toEqual([]);
    await evaluateAll(tid, { mode: 'todas' });
    accountIds = (await db.select().from(adsAccounts).where(eq(adsAccounts.tenantId, tid))).filter((a) => a.tracked).map((a) => a.id);
    // Cuenta vacía: modo simulado, sin descargar nada.
    const [e] = await db.insert(tenants).values({ name: 'Prueba Google Ads vistas vacía', slug: SLUG_EMPTY }).returning();
    tidEmpty = e.id;
    await saveCredentials(tidEmpty, 'SIM', 'prueba');
    await saveGeneral(tidEmpty, { syncEnabled: false, historyMonths: 3, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    const [acc] = await db.insert(adsAccounts).values({ tenantId: tidEmpty, customerId: '9994449901', name: 'Vistas vacía', simulated: true, tracked: true }).returning();
    emptyAccount = acc.id;
  }, 240_000);

  // 2 de enero de 2027: enero no tiene días maduros y diciembre ha terminado, pero aún recibe leads.
  const NOW_INMADURO = new Date('2027-01-02T12:00:00Z');
  const CERO_LEADS = /(?:^|[^\d.,])0(?:,0+)? leads\b/i;
  const mesInmaduro = async (month: string) => {
    const { monthView } = await import('@/lib/ads/revision-views');
    const v = await monthView(tidEmpty, emptyAccount, month, NOW_INMADURO);
    if (!v) throw new Error(`monthView no devolvió la cuenta de prueba (${month})`);
    return v;
  };
  const textoDe = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ').trim();
  const botonesDe = (html: string) =>
    (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).map((b) => ({
      text: textoDe(b),
      disabled: /^<button\b[^>]*\sdisabled=""/.test(b)
    }));
  /** HTML completo del elemento con ese id, hasta su etiqueta de cierre. */
  const bloqueConId = (html: string, id: string) => {
    const open = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\sid="${id}"[^>]*>`).exec(html);
    if (!open) throw new Error(`No hay ningún bloque con id="${id}"`);
    const tags = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, 'g');
    tags.lastIndex = open.index;
    let depth = 0;
    for (let m = tags.exec(html); m; m = tags.exec(html)) {
      depth += m[1] ? -1 : 1;
      if (depth === 0) return html.slice(open.index, tags.lastIndex);
    }
    throw new Error(`El bloque con id="${id}" no se cierra`);
  };

  it('mes sin días maduros: conserva la previsión y marca el origen como pendiente, no como 0 leads', async () => {
    const v = await mesInmaduro('2027-01-01');
    expect(v.finished).toBe(false);
    expect(v.computed.blockedReason).toBeTruthy();

    const cierre = textoDe(renderToStaticMarkup(createElement(MesView, { v, canEdit: true, vista: 'cierre' })));
    expect(cierre).toContain('Cifras pendientes');
    expect(cierre).toContain('Aún no hay días maduros en este mes.');
    expect(cierre).toContain('Previsión del mes');
    expect(cierre).not.toMatch(CERO_LEADS);

    const informe = renderToStaticMarkup(createElement(MesView, { v, canEdit: true, vista: 'informe' }));
    const origen = textoDe(bloqueConId(informe, 'origen'));
    expect(origen).toContain('Origen pendiente');
    expect(origen).not.toMatch(CERO_LEADS);
    expect(textoDe(informe)).not.toMatch(CERO_LEADS);
  });

  it('mes terminado pero inmaduro: el cierre se monta con Cerrar desactivado y sin aviso en la pestaña', async () => {
    const v = await mesInmaduro('2026-12-01');
    expect(v.finished).toBe(true);
    expect(v.computed.blockedReason).toBeTruthy();
    expect(mesTabNotes(v).cierreWarn).toBeFalsy();

    const html = renderToStaticMarkup(createElement(MesView, { v, canEdit: true, vista: 'cierre' }));
    const cerrar = botonesDe(html).filter((b) => /cerrar/i.test(b.text));
    expect(cerrar.length).toBeGreaterThan(0);
    expect(cerrar.every((b) => b.disabled)).toBe(true);
  });

  it('borrador manual con el periodo pendiente: visible y copiable, sin poder pasarlo a aprobación; el lector no tiene acciones', async () => {
    const subject = 'Asunto manual de enero para la prueba';
    const body = 'Texto manual del informe escrito antes de tener cifras maduras.';
    const [fila] = await db
      .insert(adsClientReports)
      .values({ tenantId: tidEmpty, accountId: emptyAccount, month: '2027-01-01', subject, body, edited: true })
      .returning();
    try {
      const v = await mesInmaduro('2027-01-01');
      expect(v.computed.blockedReason).toBeTruthy();
      expect(v.report).toMatchObject({ id: fila.id, subject, body, edited: true, sentAt: null });

      const editor = renderToStaticMarkup(createElement(MesView, { v, canEdit: true, vista: 'informe' }));
      expect(editor).toContain(subject);
      expect(editor).toContain(body);
      const botones = botonesDe(editor);
      expect(botones.some((b) => /copiar/i.test(b.text) && !b.disabled)).toBe(true);
      const pasar = botones.filter((b) => /pasar a aprobación/i.test(b.text));
      expect(pasar).toHaveLength(1);
      expect(pasar[0].disabled).toBe(true);

      // El lector puede copiar, pero no guardar, cerrar ni pasar a aprobación.
      for (const vista of ['cierre', 'informe'] as const) {
        const lector = renderToStaticMarkup(createElement(MesView, { v, canEdit: false, vista }));
        const acciones = botonesDe(lector).filter((b) => /guardar|cerrar|pasar a aprobación/i.test(b.text));
        expect(acciones, vista).toEqual([]);
      }

      // Leer y pintar no cambia el borrador guardado.
      const [despues] = await db.select().from(adsClientReports).where(eq(adsClientReports.id, fila.id));
      expect(despues).toEqual(fila);
    } finally {
      await db.delete(adsClientReports).where(eq(adsClientReports.id, fila.id));
    }
  });

  afterAll(async () => {
    await cleanup();
    if (report.length) console.log(`[vistas] recuento por vista (bloques · h2 visibles · h3 · cifras destacadas · plegados de evidencia · por bloque: sub-apartados h3 y plegados a cualquier profundidad):\n${report.join('\n')}`);
  });

  /** Pinta y mide. Falla (bloquea) en CA3, CA4, CA9 y CA11; en CA5 solo avisa hasta que Enric apruebe PA-PRES-01. */
  function check(name: string, el: React.ReactElement, opts: { maxFolds?: number; anchors?: string[] } = {}) {
    let html = '';
    expect(() => {
      html = renderToStaticMarkup(el);
    }, `${name}: falla al pintarse`).not.toThrow();
    const st = structure(html);
    expect(st.nested, `${name}: bloque dentro de bloque (AP-PRES-01)`).toEqual([]);
    expect(html, `${name}: índice de anclas`).not.toContain('aria-label="Índice');
    for (const [b, n] of st.foldsPerBlock) expect(n, `${name}: más de un plegado de evidencia en el bloque «${b}»`).toBeLessThanOrEqual(opts.maxFolds ?? 1);
    const present = ids(html);
    for (const h of hashLinks(html)) expect(present.has(h), `${name}: enlace a #${h} sin su id en la misma vista`).toBe(true);
    for (const a of opts.anchors ?? []) expect(present.has(a), `${name}: falta el ancla «${a}»`).toBe(true);
    expect(bigFigures(html), `${name}: más de 4 cifras destacadas`).toBeLessThanOrEqual(4);
    const folds = [...st.foldsPerBlock].map(([b, n]) => `${b}:${n}`).join(',') || '—';
    const perBlock = st.blocks.map((b) => `${b}[h3 ${st.inner.get(b)?.h3 ?? 0}, plegados ${st.inner.get(b)?.details ?? 0}]`).join(' ') || '—';
    report.push(`  ${name}: ${st.blocks.length} · ${st.h2} · ${st.h3} · ${bigFigures(html)} · ${folds} · ${perBlock}`);
    const exceptions = writtenExceptions();
    const vistaKey = name.split(' ')[0];
    if ((st.blocks.length > 5 || st.h2 > 5) && !exceptions.includes(`\`${vistaKey}\``)) console.warn(`[vistas] CA5 (informa, no bloquea): ${name} pasa del presupuesto de 5 (${st.blocks.length} bloques, ${st.h2} h2) sin excepción escrita`);
    return { html, st };
  }

  const responseButton = (html: string) => RESPONSE_OPTIONS.some((o) => new RegExp(`<button[^>]*>(?:(?!</button>)[\\s\\S])*?${o.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:(?!</button>)[\\s\\S])*?</button>`).test(html));

  it.each(Object.keys(ROLES) as Role[])('Hoy · las vistas de %s (peor caso simulado y vacío)', async (role) => {
    const r = ROLES[role];
    const { todayView } = await import('@/lib/ads/views');
    const { tasksTodayView } = await import('@/lib/ads/avisos-views');
    const sim = await todayView(tid);
    // Peor caso del diseño (2 urgentes, 2 vencidos, 5 + 3 por decidir y 6 plegados, 3 lotes, 3 en espera, 3 en seguimiento,
    // 1 técnico), con copias de los hallazgos reales del simulado (cada una con su id).
    const pool = [...sim.urgent, ...sim.overdue, ...sim.decide.decisions, ...sim.decide.fyi, ...sim.decide.below, ...sim.waiting, ...sim.following, ...sim.lots, ...sim.technical];
    expect(pool.length, 'el simulado tiene que dar algún hallazgo').toBeGreaterThan(0);
    const fill = (n: number, tag: string, extra: Partial<(typeof pool)[number]> = {}) => Array.from({ length: n }, (_, i) => ({ ...pool[i % pool.length], id: `${tag}-${i}`, ...extra }));
    const worst = { ...sim, urgent: fill(2, 'u'), overdue: fill(2, 'o', { overdue: true }), decide: { decisions: fill(5, 'd'), fyi: fill(3, 'f', { fyi: true }), below: fill(6, 'b') }, lots: fill(3, 'l'), waiting: fill(3, 'w'), following: fill(3, 's'), technical: fill(1, 't') };
    const scenarios = [['simulado', sim, tid], ['peor caso', worst, tid], ['vacío', await todayView(tidEmpty), tidEmpty]] as const;
    for (const [label, view, tenant] of scenarios) {
      const proposals = await tasksTodayView(tenant);
      const counts = todayCounts(view, proposals.length);
      const tabs = hoyTabCounts(counts, { technical: new Set(view.technical.map((f) => f.accountId ?? f.id)).size });
      for (const detalle of [false, true]) {
        const ctx = { canEdit: r.canEdit, proposed: proposals.map((p) => p.findingId), mio: false, detalle };
        const tag = `${label}${detalle ? ', desplegado' : ''}, ${role}`;
        const hacer = check(`hacer (${tag})`, createElement(HacerView, { view, decideTotal: counts.por_decidir, proposals, canApprove: r.canApprove, mine: false, total: tabs.hacer, waiting: tabs.espera, ctx }));
        check(`espera (${tag})`, createElement(EsperaView, { waiting: view.waiting, following: view.following, ctx }));
        check(`actividad (${tag})`, createElement(ActividadView, { changes: view.changes, diag: { enabled: false, wouldAlert: 2, pending: 1 }, mio: false }));
        if (r.isAdmin) check(`tecnico (${tag})`, createElement(TecnicoView, { coverage: view.coverage, technical: view.technical, ctx }));
        if (role === 'lector') expect(responseButton(hacer.html), `hacer (${tag}): el lector no ve botones de respuesta`).toBe(false);
        if (role !== 'lector' && detalle && label === 'peor caso' && view.urgent.length + view.overdue.length + view.decide.decisions.length > 0) expect(responseButton(hacer.html), `hacer (${tag}): quien edita ve las respuestas`).toBe(true);
        // ≤ 5 bloques en «Por hacer» con el peor caso (el presupuesto de la vista).
        expect(hacer.st.blocks.length, `hacer (${tag})`).toBeLessThanOrEqual(5);
      }
    }
  }, 120_000);

  it('la vista técnica solo se pinta con administración (página) y «tecnico» sin serlo cae en «Por hacer»', () => {
    const page = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'page.tsx'), 'utf8');
    // Ads v2: lo técnico vive en Equipo y avisos, que exige administración; `?vista=tecnico` solo lleva allí a quien la tiene.
    expect(page).toContain("(r.target.id !== 'equipo' || isAdmin)");
    const equipo = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', 'equipo', 'page.tsx'), 'utf8');
    expect(equipo).toContain("requirePagePermission('admin')");
    expect(parseVista(HOY_VISTAS, 'tecnico', { isAdmin: false })).toBe('hacer');
  });

  // Panel de la cuenta (4 dic 2026): la carga de verdad contra la base, en todas las cuentas simuladas y en una vacía.
  it('Cuenta · panel de la cuenta: todas las lecturas responden, se pinta, y otro tenant no ve nada de la cuenta', async () => {
    const { accountDetail } = await import('@/lib/ads/views');
    const { resumenPanel } = await import('@/lib/ads/resumen-panel');
    const { ResumenPanel } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/resumen-panel');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const [tenant, acc] of [...accountIds.map((a) => [tid, a] as const), [tidEmpty, emptyAccount] as const]) {
        const d = await accountDetail(tenant, acc);
        const p = await resumenPanel(tenant, acc, new Date());
        expect(p.status, acc).toBe('ready'); // los últimos 30 días siempre tienen días maduros
        for (const k of ['keywords', 'segments', 'why', 'changes', 'audit', 'quality', 'landings', 'recommendations', 'pmax'] as const) expect(p[k], `${acc}: ${k}`).not.toBeNull();
        const html = renderToStaticMarkup(createElement(ResumenPanel, { d: d!, p }));
        // Doce tarjetas, y una más si la cuenta tiene campañas de Máximo rendimiento (sin ellas, «canales» es una línea).
        expect(html.match(/<section/g)?.length, acc).toBe(p.pmax?.state === 'sin_pmax' ? 12 : 13);
        expect(html).not.toContain('No se pudo cargar');
      }
      expect(errors.mock.calls.filter((c) => String(c[0]).includes('panel de la cuenta'))).toEqual([]);
      // Aislamiento: con el tenant equivocado no hay panel, ni siquiera vacío: falla con un error genérico que no dice nada
      // de la cuenta.
      const other = resumenPanel(tidEmpty, accountIds[0], new Date());
      await expect(other).rejects.toThrow(/cuenta/i);
      await expect(other).rejects.not.toThrow(accountIds[0]);
    } finally {
      errors.mockRestore();
    }
  }, 120_000);

  // Panel de la cartera (4 dic 2026): las dos consultas agrupadas de verdad contra la base.
  it('Cartera y Hoy · cifras del periodo: la carga responde, cuadra con los Datos de cada cuenta, se pinta, y otro tenant no ve nada', async () => {
    const { portfolioView } = await import('@/lib/ads/views');
    const { datosView } = await import('@/lib/ads/datos-views');
    const { carteraPeriod, carteraPeriodOf, carteraToday } = await import('@/lib/ads/cartera-periodo');
    const { healthSummary } = await import('@/lib/ads/cartera-rules');
    const { CarteraPanel } = await import('@/app/(dashboard)/dashboard/ads/cartera/cartera-panel');
    const { HoyFranja } = await import('@/app/(dashboard)/dashboard/ads/hoy-franja');
    const { todayView } = await import('@/lib/ads/views');
    const now = new Date();
    const { rows } = await portfolioView(tid, now);
    const period = carteraPeriodOf({ p: '30' }, now);
    const fig = await carteraPeriod(tid, period, undefined, now);
    expect(Object.keys(fig.periods).sort()).toEqual([...accountIds].sort());
    expect(fig.totals.map((t) => t.currency)).toEqual(['EUR']);
    expect(fig.totals[0].accounts).toBe(accountIds.length);
    expect(fig.totals[0].cur!.cost).toBeGreaterThan(0);
    expect(fig.totals[0].series).toHaveLength(30);
    // R2: una misma cuenta y periodo dan la misma cifra en la Cartera y en su pestaña Datos (mismos días maduros).
    for (const r of rows) {
      const p = fig.periods[r.accountId];
      const v = await datosView(tid, r.accountId, { p: '30' }, now);
      if (!v || v.status !== 'ready') throw new Error(`${r.name}: Datos no tiene cifras maduras de los últimos 30 días`);
      expect(p.status, `${r.name}: estado`).toBe('ready');
      const { from, to, prevFrom, prevTo } = v.period;
      expect(p.maturity?.effective, `${r.name}: fechas`).toMatchObject({ from, to, prevFrom, prevTo });
      expect(fig.range, `${r.name}: rango común`).toMatchObject({ from, to, prevFrom, prevTo });
      expect(v.totals.daysNotComplete, `${r.name}: días sin cobertura completa`).toBe(p.gapCur);
      if (p.cur) {
        if (!v.totals.m) throw new Error(`${r.name}: la Cartera tiene cifra y Datos no`);
        expect(p.cur.cost, `${r.name}: gasto`).toBeCloseTo(v.totals.m.cost, 1);
        expect(p.cur.conversions, `${r.name}: conversiones`).toBeCloseTo(v.totals.m.conversions, 1);
      } else {
        expect(p.gapCur, `${r.name}: sin cifra solo con días sin cobertura`).toBeGreaterThan(0);
        expect(v.totals.m?.cost ?? 0, `${r.name}: sin cifra no es 0 con gasto`).toBe(0);
      }
    }
    // El total es la suma de sus cuentas, y el CPL sale de las sumas.
    const sumCost = rows.reduce((s, r) => s + (fig.periods[r.accountId].cur?.cost ?? 0), 0);
    expect(fig.totals[0].cur!.cost).toBeCloseTo(sumCost, 1);
    // Con la lista de cuentas que ya tiene la página sale lo mismo que buscándolas.
    const same = await carteraPeriod(tid, period, rows.map((r) => ({ id: r.accountId, currency: r.currency })), now);
    expect(same.totals[0].cur).toEqual(fig.totals[0].cur);
    // Aislamiento: con el tenant equivocado no sale ni una fila ni un día cubierto de esas cuentas.
    const other = await carteraPeriod(tidEmpty, period, accountIds.map((id) => ({ id, currency: 'EUR' })), now);
    for (const id of accountIds) expect(other.periods[id]).toMatchObject({ cur: null, prev: null, gapCur: 30, gapPrev: 30 });
    expect(other.totals.every((t) => t.cur === null && t.prev === null)).toBe(true);
    for (const id of accountIds) expect(await datosView(tidEmpty, id, { p: '30' }, now)).toBeNull();
    // Cuenta sin descargar nada: no tiene cifra (nunca 0).
    const empty = await carteraPeriod(tidEmpty, period, undefined, now);
    expect(Object.keys(empty.periods)).toEqual([emptyAccount]);
    expect(empty.periods[emptyAccount].cur).toBeNull();
    // Se pinta con los datos de verdad: el panel de la Cartera y la franja de Hoy (7 días).
    const panel = renderToStaticMarkup(createElement(CarteraPanel, { rows, figures: fig, period, today: carteraToday(now) }));
    expect(panel).toContain('Panel de la cartera · Últimos 30 días');
    expect(panel.match(/<section class="flex min-w-0 flex-col/g)?.length).toBe(3);
    expect(panel).not.toContain('No se pudo cargar');
    const view = await todayView(tid, now);
    const week = await carteraPeriod(tid, carteraPeriodOf({ p: '7' }, now));
    const franja = renderToStaticMarkup(
      createElement(HoyFranja, { headline: { tone: 'warning', text: 'Titular de prueba' }, hacer: 0, bands: [], view, coverage: view.coverage, hasAccounts: true, isAdmin: false, mio: false, detalle: false, technicalAccounts: 0, diag: null, showDiag: false, readOnly: false, health: healthSummary(rows), week })
    );
    expect(franja.match(/<section class="flex min-w-0 flex-col/g)?.length).toBe(4);
    expect(franja).not.toContain('No se pudo cargar');
    expect(franja).not.toContain('No se han podido leer');
  }, 120_000);

  it.each(Object.keys(ROLES) as Role[])('Cuenta · Resumen (Estado y Revisión) y cabecera con %s, en todas las cuentas simuladas y en una vacía', async (role) => {
    const r = ROLES[role];
    const { accountDetail } = await import('@/lib/ads/views');
    const { visibilityView } = await import('@/lib/ads/share-views');
    const { listGoldenCases, accountSignalsView } = await import('@/lib/ads/signals');
    const { auditView } = await import('@/lib/ads/audit-views');
    const { marginView } = await import('@/lib/ads/plan-views');
    const { scriptView } = await import('@/lib/ads/revision-views');
    const { accountHeaderView } = await import('@/lib/ads/account-header');
    const today = new Date().toISOString().slice(0, 10);
    for (const [tenant, acc] of [...accountIds.map((a) => [tid, a] as const), [tidEmpty, emptyAccount] as const]) {
      const d = await accountDetail(tenant, acc);
      expect(d, acc).not.toBeNull();
      const [visibility, golden] = await Promise.all([visibilityView(tenant, acc), listGoldenCases(tenant, { accountId: acc, limit: 20 })]);
      const estadoAnchors = Object.entries(LEGACY_ANCHORS).filter(([, v]) => v === 'estado').map(([k]) => k).filter((k) => k !== 'campanas' || visibility).filter((k) => k !== 'reglas'); // «reglas» va en resumen-top (WatchPanel)
      const estado = check(`estado (${d!.account.name}, ${role})`, createElement(EstadoView, { d: d!, canEdit: r.canEdit, visibility, golden, triggers: [] }), { anchors: estadoAnchors });
      expect(estado.st.blocks.length).toBeLessThanOrEqual(4);
      const [audit, signals, margin, script] = await Promise.all([auditView(tenant, acc), accountSignalsView(tenant, acc), marginView(tenant, acc), scriptView(tenant, acc, d!)]);
      const revAnchors = Object.entries(LEGACY_ANCHORS).filter(([, v]) => v === 'revision').map(([k]) => k).filter((k) => k !== 'visibilidad' || visibility);
      const rev = check(`revision (${d!.account.name}, ${role})`, createElement(RevisionView, { d: d!, canEdit: r.canEdit, audit: audit!, signals: signals!, script: script!, margin, visibility, today }), { anchors: revAnchors });
      expect(rev.st.blocks).toEqual(['guion', 'dinero', 'margen', 'despues-del-clic', 'cierre']);
      if (role === 'lector') expect(responseButton(estado.html), 'el lector no ve botones de respuesta en la ficha').toBe(false);
      const h = await accountHeaderView(tenant, acc);
      expect(h).not.toBeNull();
      const header = check(`cabecera (${h!.name}, ${role})`, createElement(AccountHeaderView, { h: h!, canEdit: r.canEdit }));
      // Nombre, número y «Simulada» van en la barra de la cuenta (tests/ads-v2-nav-cuenta.test.ts), no repetidos al pie.
      expect(header.html).not.toContain(h!.customerIdLabel);
      expect(header.html, 'cuenta simulada: sin «Abrir Google Ads»').not.toContain('Abrir Google Ads');
      expect(header.st.blocks).toEqual([]);
    }
    // Supervisión F5: si falla la parte de estado, la cabecera se pinta igual y lo dice.
    const failing = await accountHeaderView(tid, accountIds[0], new Date(), async () => {
      throw new Error('fallo simulado del estado');
    });
    expect(failing?.stateFailed).toBe(true);
    const broken = check(`cabecera sin estado (${role})`, createElement(AccountHeaderView, { h: failing!, canEdit: r.canEdit }));
    expect(broken.html).toContain('data-cabecera-cuenta');
    expect(broken.html).toContain('No se pudo cargar el estado de la cuenta');
  }, 180_000);

  // --- Tanda 2: Términos, Mes e informe y Planificación ---------------------------------------------------------------
  // Los lotes de términos y las revisiones de planificación se crean aquí (una vez), después de las pruebas de Hoy y del
  // Resumen, para no cambiarles los datos. Todo en modo simulado: sin IA real y sin salir a Google.
  let extras: Promise<void> | null = null;
  const ensureExtras = () =>
    (extras ??= (async () => {
      const { syncTerms } = await import('@/lib/ads/terms');
      const { runAuditAll } = await import('@/lib/ads/audit');
      const { evaluateAll } = await import('@/lib/ads/findings');
      const { runPlanningAll } = await import('@/lib/ads/plan');
      for (const a of accountIds) await syncTerms(tid, a, { forceBatch: true });
      await runAuditAll(tid);
      await evaluateAll(tid, { mode: 'todas' });
      await runPlanningAll(tid, { fresh: true });
    })());
  const all = () => [...accountIds.map((a) => [tid, a] as const), [tidEmpty, emptyAccount] as const];
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** ¿Hay un botón cuyo texto contiene la etiqueta? (los enlaces y los textos de ayuda no cuentan). */
  const hasButton = (html: string, label: string) => new RegExp(`<button[^>]*>(?:(?!</button>)[\\s\\S])*?${esc(label)}(?:(?!</button>)[\\s\\S])*?</button>`).test(html);

  it.each(Object.keys(ROLES) as Role[])('Cuenta · Términos (Lote, Explorar, Listas y estado) con %s, en todas las cuentas simuladas y en una vacía', async (role) => {
    const r = ROLES[role];
    await ensureExtras();
    const { termBatchView } = await import('@/lib/ads/term-views');
    // «Aplicar» con una vista de escrituras simulada (encendida y vacía): no se toca la base ni lib/ads/writes.ts.
    const write = { enabled: true, settings: { maxNegativesPerClick: 100 }, canWrite: true, reason: null, writes: [] } as Parameters<typeof ApplySection>[0]['write'];
    let withBatch = 0;
    let approveSeen = false;
    for (const [tenant, acc] of all()) {
      const view = await termBatchView(tenant, acc);
      expect(view, acc).not.toBeNull();
      const name = `${view!.account.name}, ${role}`;
      const apply = view!.batch ? createElement(ApplySection, { write, approvedIds: ['00000000-0000-4000-8000-000000000001'], canEdit: r.canEdit }) : null;
      const lote = check(`lote (${name})`, createElement(TermBatch, { view: view!, canEdit: r.canEdit, vista: 'lote', apply }));
      const explorar = check(`explorar (${name})`, createElement(TermBatch, { view: view!, canEdit: r.canEdit, vista: 'explorar' }));
      const listas = check(`listas (${name})`, createElement(TermBatch, { view: view!, canEdit: r.canEdit, vista: 'listas' }));
      if (view!.batch) {
        withBatch++;
        expect(lote.st.blocks, `lote (${name})`).toEqual(['propuestas', 'pegar', 'aplicar', 'sin-propuesta']);
        expect(explorar.st.blocks, `explorar (${name})`).toEqual(view!.fragments ? ['fragmentos'] : []);
      } else {
        // Sin lote: el estado (con «Descargar» y «Crear el lote») y el aviso de vacío.
        expect(lote.st.blocks, `lote sin lote (${name})`).toEqual(['estado-lote']);
        expect(lote.html).toContain('Sin lote todavía');
        expect(explorar.st.blocks).toEqual([]);
      }
      expect(listas.st.blocks, `listas (${name})`).toEqual(['listas', 'estado-lote']);
      // El estado del lote ya no va plegado, y la tabla de términos en crudo se enlaza (Rendimiento), no se duplica.
      expect(listas.html).not.toContain('<details class="rounded-xl border bg-card shadow-xs"');
      expect(explorar.html).toContain(`/dashboard/ads/cuentas/${acc}/rendimiento?nivel=terminos`);
      for (const v of [lote, explorar, listas]) expect(v.st.blocks.length).toBeLessThanOrEqual(5);
      const html = lote.html + explorar.html + listas.html;
      if (role === 'lector') {
        for (const label of ['Aprobar', 'Sacar', 'Mantener', 'Preparar', 'Proteger', 'No ofrece', 'Añadir', 'Marcar como pegadas', 'Quitar la marca', 'Descargar términos ahora', 'Rehacer el lote', 'Crear el lote ahora']) expect(hasButton(html, label), `${name}: el lector no ve «${label}»`).toBe(false);
        expect(html, `${name}: el lector no ve botones de quitar de las listas`).not.toContain('aria-label="Quitar ');
      } else {
        // Quien edita conserva todas las acciones (ninguna se pierde al repartir en vistas).
        expect(hasButton(listas.html, 'Añadir'), `${name}: añadir a las listas`).toBe(true);
        expect(hasButton(listas.html, 'Descargar términos ahora'), `${name}: descargar`).toBe(true);
        if (view!.batch) expect(hasButton(lote.html, 'Preparar'), `${name}: preparar para Google Ads`).toBe(true);
        if (view!.batch?.status === 'abierto' && view!.groups.some((g) => g.pending > 0)) {
          approveSeen = true;
          expect(hasButton(lote.html, 'Aprobar el grupo'), `${name}: aprobar el grupo`).toBe(true);
        }
        if (view!.batch?.status === 'abierto') expect(hasButton(listas.html, 'Rehacer el lote'), `${name}: rehacer el lote`).toBe(true);
        if (view!.fragments && view!.fragments.rows.length > 0 && view!.fragments.rows.every((x) => !x.list)) expect(hasButton(explorar.html, 'No ofrece'), `${name}: «No ofrece» en fragmentos`).toBe(true);
      }
    }
    expect(withBatch, 'las cuentas simuladas tienen lote').toBeGreaterThan(0);
    if (role !== 'lector') expect(approveSeen, 'algún lote simulado tiene propuestas pendientes').toBe(true);
  }, 240_000);

  it.each(Object.keys(ROLES) as Role[])('Cuenta · Mes e informe (Cierre e Informe al cliente) con %s, en el mes por defecto y en el mes en curso', async (role) => {
    const r = ROLES[role];
    const { monthView } = await import('@/lib/ads/revision-views');
    let editorSeen = false;
    for (const [tenant, acc] of all()) {
      const def = await monthView(tenant, acc, null);
      expect(def, acc).not.toBeNull();
      const current = await monthView(tenant, acc, def!.months[0].value);
      for (const [label, v] of [['mes terminado', def!], ['mes en curso', current!]] as const) {
        const name = `${v.accountName}, ${label}, ${role}`;
        const cierre = check(`cierre (${name})`, createElement(MesView, { v, canEdit: r.canEdit, vista: 'cierre' }));
        const informe = check(`informe (${name})`, createElement(MesView, { v, canEdit: r.canEdit, vista: 'informe' }));
        expect(cierre.st.blocks, `cierre (${name})`).toEqual(['cifras', 'cierre', 'prevision']);
        expect(informe.st.blocks, `informe (${name})`).toEqual(['informe', 'reunion', 'valor', 'origen']);
        // Antes eran 7 cifras destacadas en una sola tira: ahora 4 + 3 (CA11 lo comprueba en `check`).
        expect(bigFigures(cierre.html)).toBe(4);
        expect(bigFigures(informe.html)).toBe(3);
        const notes = mesTabNotes(v);
        expect(['cerrado', 'sin cerrar']).toContain(notes.cierre);
        if (!v.finished) expect(notes.informe).toBe('mes en curso');
        const html = cierre.html + informe.html;
        if (role === 'lector') {
          for (const b of ['Guardar borrador', 'Pasar a aprobación', 'Cerrar el mes']) expect(hasButton(html, b), `${name}: el lector no ve «${b}»`).toBe(false);
          expect(html, `${name}: el lector no tiene nada que guardar`).not.toContain('aria-label="Texto del informe"');
        } else if (v.finished) {
          if (v.report.body && v.report.status !== 'en_aprobacion') {
            editorSeen = true;
            expect(hasButton(informe.html, 'Guardar borrador'), `${name}: guardar el informe`).toBe(true);
            expect(hasButton(informe.html, 'Pasar a aprobación'), `${name}: pasar a aprobación`).toBe(true);
          }
          if (v.stored?.status !== 'cerrado') expect(hasButton(cierre.html, 'Cerrar el mes'), `${name}: cerrar el mes`).toBe(true);
        }
        // La ficha de reunión se puede copiar con cualquier rol (no cambia nada).
        expect(hasButton(informe.html, 'Copiar la ficha'), `${name}: copiar la ficha`).toBe(true);
      }
    }
    if (role !== 'lector') expect(editorSeen, 'algún mes terminado tiene informe que editar').toBe(true);
  }, 240_000);

  it.each(Object.keys(ROLES) as Role[])('Cuenta · Planificación (las 5 vistas y la barra) con %s, en todas las cuentas simuladas y en una vacía', async (role) => {
    const r = ROLES[role];
    await ensureExtras();
    const { planView } = await import('@/lib/ads/plan-views');
    const EXPECTED: Record<string, string[]> = {
      // ADS-17-PLAN: las decisiones (secciones «5 · margen» y «Planificación») antes que el contexto lateral (semáforo,
      // cifras y escenarios plegados).
      margen: ['sec-margen', 'sec-planificacion', 'semaforo', 'cifras', 'escenarios'],
      dinero: ['sec-dinero', 'sec-anuncios'],
      cliente: ['sec-terceros', 'trimestral'],
      resultados: ['aplicado', 'experimentos'],
      ajustes: ['ajustes', 'datos']
    };
    const responses = Object.values(PLAN_RESPONSE_LABEL);
    let withReview = 0;
    let responseSeen = false;
    let r3Seen = false;
    // La fila de un elemento: desde su `<li id="elemento-…">` hasta la siguiente fila.
    const rowHtml = (html: string, id: string) => {
      const start = html.indexOf(`id="elemento-${id}"`);
      expect(start, `fila del elemento ${id}`).toBeGreaterThanOrEqual(0);
      const next = html.indexOf('id="elemento-', start + 1);
      return html.slice(start, next === -1 ? undefined : next);
    };
    for (const [tenant, acc] of all()) {
      const v = await planView(tenant, acc);
      expect(v, acc).not.toBeNull();
      const reviewed = Boolean(v!.review && v!.summary);
      if (reviewed) withReview++;
      const counts = planVistaCounts(v!);
      expect(counts.resultados).toBeNull();
      expect(counts.ajustes).toBeNull();
      let html = '';
      for (const vista of PLAN_VISTAS) {
        const name = `${vista.key} (${v!.account.name}, ${role})`;
        const got = check(name, createElement('div', null, createElement(PlanBar, { v: v!, canEdit: r.canEdit, vista: vista.key }), createElement(PlanVistaView, { v: v!, canEdit: r.canEdit, vista: vista.key })));
        const sinRevision = !reviewed && ['margen', 'dinero', 'cliente'].includes(vista.key);
        expect(got.st.blocks, name).toEqual(sinRevision ? [] : EXPECTED[vista.key]);
        if (sinRevision) expect(got.html).toContain('Sin revisión de planificación todavía');
        expect(got.st.blocks.length, name).toBeLessThanOrEqual(5);
        // «Copiar revisión trimestral» solo donde está el texto.
        expect(hasButton(got.html, 'Copiar revisión trimestral'), name).toBe(reviewed && vista.key === 'cliente' && Boolean(v!.summary?.quarterly));
        if (reviewed && vista.key !== 'resultados' && vista.key !== 'ajustes') expect(typeof counts[vista.key], `${name}: recuento de la pestaña`).toBe('number');
        if (vista.key === 'dinero' && reviewed) expect(got.html).toContain(`/dashboard/ads/cuentas/${acc}/rendimiento?nivel=palabras`);
        html += got.html;
      }
      // Salvaguardas de la barra con cualquier rol: nada cambia en Google Ads sin una persona.
      expect(html, v!.account.name).not.toContain('Todo se aplica a mano.');
      expect(html, `${v!.account.name}: nota de seguridad`).toContain(SAFETY_NOTE);
      expect(hasButton(html, 'Ejecutar'), `${v!.account.name}: Planificación no ejecuta nada en Google Ads`).toBe(false);
      // Riesgo alto pendiente (en los datos simulados): control «Consultar antes de aplicar» y aviso en el detalle.
      // (Un borrador, un argumento o lo bloqueado tienen su propia siguiente acción; el aviso del detalle sale igual.)
      for (const item of v!.items.filter((i) => reviewed && needsConsult(i) && Object.values(PLAN_VISTA_SECTIONS).some((s) => s.includes(i.section)))) {
        const row = rowHtml(html, item.id);
        expect(row, `${item.title}: aviso de riesgo alto`).toContain('Riesgo alto: consúltalo antes de aplicar el cambio.');
        expect(hasButton(row, 'Probar en la mitad'), `${item.title}: el riesgo alto no se prueba en la mitad`).toBe(false);
        if (item.blockedUntil || item.kind === 'borrador' || item.kind === 'argumento') continue;
        expect(nextStep(item)).toMatchObject({ label: 'Consultar antes de aplicar', decide: true });
        expect(row, `${item.title}: control de riesgo alto`).toContain('Consultar antes de aplicar');
      }
      if (role === 'lector') {
        for (const label of [...responses, 'Probar en la mitad', 'Rehacer', 'Hacer la revisión ahora', 'Marcar leída', 'Refrescar textos y sintonía', 'Son buenos', 'No son buenos', 'Pedir borrador', 'Guardar']) expect(hasButton(html, label), `${v!.account.name}: el lector no ve «${label}»`).toBe(false);
      } else {
        expect(hasButton(html, v!.review ? 'Rehacer' : 'Hacer la revisión ahora'), `${v!.account.name}: rehacer o hacer la revisión`).toBe(true);
        expect(hasButton(html, 'Refrescar textos y sintonía')).toBe(true);
        expect(hasButton(html, 'Son buenos'), `${v!.account.name}: ajustes de la cuenta`).toBe(true);
        if (responses.some((l) => hasButton(html, l))) responseSeen = true;
      }
      // Riesgo alto forzado sobre un elemento real (por si los datos simulados no traen ninguno pendiente): en «Margen» la
      // fila enseña el control «Consultar antes de aplicar» y el aviso; quien edita responde a mano, el lector no ve botones.
      const base = reviewed ? v!.items.find((i) => i.section === 'margen' || i.section === 'planificacion') : undefined;
      if (base && !r3Seen) {
        r3Seen = true;
        const forced = { ...base, id: `${base.id}-r3`, kind: 'propuesta', status: 'mal', risk: 'R3', response: null, responseLabel: null, responseReason: null, respondedBy: null, respondedAt: null, appliedAt: null, appliedEvent: null, blockedUntil: null, draft: null, campaignCount: 10 };
        expect(needsConsult(forced)).toBe(true);
        expect(nextStep(forced)).toEqual({ label: 'Consultar antes de aplicar', tone: 'danger', decide: true });
        const got = check(`margen con riesgo alto (${v!.account.name}, ${role})`, createElement(PlanVistaView, { v: { ...v!, items: [forced, ...v!.items] }, canEdit: r.canEdit, vista: 'margen' }));
        expect(got.st.blocks).toEqual(EXPECTED.margen);
        const row = rowHtml(got.html, forced.id);
        expect(row).toContain('Consultar antes de aplicar');
        expect(row).toContain('Riesgo alto: consúltalo antes de aplicar el cambio.');
        expect(hasButton(row, 'Probar en la mitad'), 'el riesgo alto no se prueba en la mitad').toBe(false);
        expect(hasButton(row, 'Ejecutar')).toBe(false);
        const rowResponses = responses.filter((l) => hasButton(row, l));
        if (role === 'lector') expect(rowResponses, 'el lector no responde al riesgo alto').toEqual([]);
        else expect(rowResponses.length, 'quien edita registra a mano lo decidido').toBeGreaterThan(0);
      }
    }
    expect(r3Seen, 'se ha comprobado el control de riesgo alto').toBe(true);
    expect(withReview, 'las cuentas simuladas tienen revisión de planificación').toBeGreaterThan(0);
    if (role !== 'lector') expect(responseSeen, 'quien edita ve respuestas de planificación en alguna cuenta').toBe(true);
  }, 240_000);
});
