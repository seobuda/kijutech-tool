// ADS-17-HOY (17 dic 2026): lo del piloto de Ads en Hoy → «Por hacer», sin salir de Ads.
//  - Quién lo ve: administración o el piloto de Ads con permiso de edición; la línea «asignar piloto», solo administración.
//  - Sin duplicar: solo tarjetas de la familia Ads; las de tarea salen en «Tareas por aprobar» si allí se pueden aprobar.
//  - Los enlaces «Ir a» llevan el piloto en «tareas» y lo aprobado sin aplicar en «lotes» (una entrada por banda).
//  - Lotes con negativas aprobadas sin aplicar aunque no quede nada por aprobar, con enlace a Términos#aplicar de SU cuenta.
//  - Se pinta dentro de los bloques de siempre (≤ 5, ninguno dentro de otro) con admin, editor y lector.
//  - Solo lee: ni barre verificaciones ni crea trampas; lib/ads no importa Operaciones.
// La lectura de lotes, con base de datos (tenants de prueba propios que se borran al terminar).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsTermBatches, adsTermProposals, tenants } from '@/lib/db/schema';
import {
  approvedUnappliedLots,
  mergeLotApply,
  parsePilotPage,
  PILOT_PAGE,
  pilotAccess,
  pilotCounts,
  pilotHref,
  pilotLabel,
  pilotPage,
  splitPilotCards,
  splitVisible,
  withPilotBands,
  type LotApply
} from '@/lib/ads/pilot-inbox';
import { hoyTabCounts, todayCounts, todayHeadline } from '@/lib/ads/hoy-cartera';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, back: () => {}, prefetch: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));
vi.mock('next/link', async () => {
  const React = await import('react');
  return {
    default: ({ href, children, prefetch: _p, scroll: _s, ...rest }: { href: string; children?: React.ReactNode; prefetch?: unknown; scroll?: unknown } & Record<string, unknown>) =>
      React.createElement('a', { href: typeof href === 'string' ? href : String(href), ...rest }, children)
  };
});

const ROOT = process.cwd();
const ADS = join(ROOT, 'app', '(dashboard)', 'dashboard', 'ads');
const src = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

describe('ADS-17-HOY · quién ve lo del piloto', () => {
  const free = { titular: null, suplente: null };
  it('administración con edición sí; editor que no pilota, no; el piloto sí, también con «Solo lo mío»', () => {
    expect(pilotAccess({ userId: 1, isAdmin: true, canEdit: true, slot: free, mine: false })).toEqual({ show: true, isPilot: false, unassigned: true });
    expect(pilotAccess({ userId: 2, isAdmin: false, canEdit: true, slot: { titular: 9, suplente: null }, mine: false }).show).toBe(false);
    expect(pilotAccess({ userId: 9, isAdmin: false, canEdit: true, slot: { titular: 9, suplente: null }, mine: true })).toEqual({ show: true, isPilot: true, unassigned: false });
    expect(pilotAccess({ userId: 7, isAdmin: false, canEdit: true, slot: { titular: 9, suplente: 7 }, mine: false }).isPilot).toBe(true);
  });
  it('sin edición nunca (las acciones piden «edit»); administración con «Solo lo mío» no ve lo de todos', () => {
    expect(pilotAccess({ userId: 9, isAdmin: false, canEdit: false, slot: { titular: 9, suplente: null }, mine: false }).show).toBe(false);
    expect(pilotAccess({ userId: 1, isAdmin: true, canEdit: true, slot: { titular: 9, suplente: null }, mine: true }).show).toBe(false);
  });
  it('«sin piloto» solo llega a administración', () => {
    expect(pilotAccess({ userId: 2, isAdmin: false, canEdit: true, slot: free, mine: false }).unassigned).toBe(false);
    expect(pilotAccess({ userId: 2, isAdmin: false, canEdit: false, slot: free, mine: false }).unassigned).toBe(false);
    expect(pilotAccess({ userId: 1, isAdmin: true, canEdit: true, slot: { titular: null, suplente: 4 }, mine: false }).unassigned).toBe(false);
  });
});

describe('ADS-17-HOY · tarjetas sin duplicar', () => {
  const cards = [
    { sourceKey: 'ads.task', itemId: 'p1', family: 'ads' },
    { sourceKey: 'ads.negativas', itemId: 'b1', family: 'ads' },
    { sourceKey: 'seo.plan', itemId: 's1', family: 'contenido' },
    { sourceKey: 'web.cambio', itemId: 'w1', family: 'web' }
  ];
  it('solo la familia Ads; si «Tareas por aprobar» se puede aprobar, las de tarea no salen aquí', () => {
    const r = splitPilotCards(cards, { proposalsActionable: true });
    expect(r.cards.map((c) => c.itemId)).toEqual(['b1']);
    expect(r.moved.size).toBe(0);
  });
  it('si no se pueden aprobar allí (piloto que no administra), salen aquí y se quitan de aquella lista', () => {
    const r = splitPilotCards(cards, { proposalsActionable: false });
    expect(r.cards.map((c) => c.itemId)).toEqual(['p1', 'b1']);
    expect([...r.moved]).toEqual(['p1']);
  });
  it('recuentos, texto y filas acotadas', () => {
    expect(pilotLabel(pilotCounts(2, 1))).toBe('2 por aprobar · 1 por verificar');
    expect(pilotLabel(pilotCounts(0, 3))).toBe('3 por verificar');
    expect(pilotCounts(2, 1).total).toBe(3);
    expect(splitVisible([1, 2, 3, 4, 5])).toEqual({ shown: [1, 2, 3], folded: [4, 5] });
  });
});

describe('ADS-17-HOY · «Ir a» y lotes por aplicar', () => {
  it('el piloto entra en «tareas» y los lotes por aplicar en «lotes», sin claves repetidas y en el orden de la vista', () => {
    const base = [
      { band: 'urgente' as const, count: 1, label: '1 urgente' },
      { band: 'lotes' as const, count: 2, label: '2 lotes de términos' }
    ];
    const r = withPilotBands(base, pilotCounts(1, 2), 1);
    expect(r.map((b) => b.band)).toEqual(['urgente', 'tareas', 'lotes']);
    expect(r[1]).toEqual({ band: 'tareas', count: 3, label: 'Piloto: 1 por aprobar · 2 por verificar' });
    expect(r[2]).toEqual({ band: 'lotes', count: 3, label: '2 lotes de términos · 1 lote por aplicar' });
    // No toca la entrada original.
    expect(base[1].count).toBe(2);
    const t = withPilotBands([{ band: 'tareas', count: 2, label: '2 tareas por aprobar' }], pilotCounts(1, 0), 0);
    expect(t).toEqual([{ band: 'tareas', count: 3, label: '2 tareas por aprobar · piloto: 1 por aprobar' }]);
    expect(withPilotBands([], null, 0)).toEqual([]);
    expect(withPilotBands([], pilotCounts(0, 0), 2)).toEqual([{ band: 'lotes', count: 2, label: '2 lotes por aplicar' }]);
  });
  it('lo aprobado sin aplicar va en la fila del lote de su cuenta; si no tiene fila, sale aparte', () => {
    const rows: LotApply[] = [
      { accountId: 'a', accountName: 'Alfa', batchId: 'ba', approved: 3, pending: 0 },
      { accountId: 'b', accountName: 'Beta', batchId: 'bb', approved: 5, pending: 2 },
      { accountId: 'c', accountName: 'Gamma', batchId: 'bc', approved: 0, pending: 4 }
    ];
    const m = mergeLotApply(rows, ['b', null]);
    expect([...m.byAccount.keys()].sort()).toEqual(['a', 'b']);
    expect(m.extra.map((x) => x.accountId)).toEqual(['a']);
  });
});

// --- Pintado ------------------------------------------------------------------------------------------------------------

function blocks(html: string) {
  const stack: { tag: string; bloque: string | null }[] = [];
  const top: string[] = [];
  const nested: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)) {
    const [, close, tagRaw, attrs, self] = m;
    const tag = tagRaw.toLowerCase();
    if (close) {
      for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag === tag) {
        stack.length = i;
        break;
      }
      continue;
    }
    const bloque = attrs.match(/\sdata-bloque="([^"]*)"/)?.[1] ?? null;
    const outer = [...stack].reverse().find((s) => s.bloque !== null);
    if (bloque !== null) (outer ? nested : top).push(bloque);
    if (!self && !['br', 'hr', 'img', 'input', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon'].includes(tag)) stack.push({ tag, bloque });
  }
  return { top, nested };
}

const card = (i: number) => ({
  key: `card:ads.negativas:b${i}`,
  sourceKey: 'ads.negativas',
  itemId: `b${i}`,
  level: 'N1' as const,
  canMarkDone: false,
  wait: '2 h',
  delegatedTo: null,
  card: {
    problem: `${i} búsquedas sin ventas`,
    solution: 'Aprobar negativas',
    impact: { text: '30 €/mes sin ventas' },
    confidence: { level: 'alta' as const },
    severity: 'normal' as const,
    context: `Cuenta ${i}`,
    explain: { why: 'Sin conversiones.', steps: [], verify: null, evidence: [] },
    applyLabel: 'Aprobar las negativas',
    href: `/dashboard/ads/cuentas/acc-${i}/terminos`
  },
  seen: 'a'.repeat(64)
});
const verif = (i: number) => ({ id: `v${i}`, title: `${i} negativas en Cuenta ${i}`, clientName: `Cuenta ${i}`, href: `/dashboard/ads/cuentas/acc-${i}/terminos`, checklist: [], due: 'mañana 10:00', late: false });

describe('ADS-17-HOY · pintado del piloto y de los lotes', () => {
  it('PilotInbox: recuentos de aprobar y verificar, tres filas a la vista y el resto plegado', async () => {
    const { PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const html = renderToStaticMarkup(createElement(PilotInbox, { cards: [1, 2, 3, 4].map(card), verifications: [verif(1)], counts: pilotCounts(4, 1), unassigned: false, isAdmin: true }));
    expect(html).toContain('Piloto de Google Ads (5)');
    expect(html).toContain('4 por aprobar');
    expect(html).toContain('1 por verificar');
    expect(html).toContain('Por aprobar');
    expect(html).toContain('Por verificar');
    expect(html).toMatch(/<summary[^>]*>1 más<\/summary>/);
    expect(html).toContain('/dashboard/ads/cuentas/acc-1/terminos');
    expect(html).not.toContain('Asignar piloto');
  });
  it('sin piloto: la línea para asignarlo solo con administración', async () => {
    const { PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const admin = renderToStaticMarkup(createElement(PilotInbox, { cards: [], verifications: [], counts: pilotCounts(0, 0), unassigned: true, isAdmin: true }));
    expect(admin).toContain('Asignar piloto');
    expect(admin).toContain('href="/dashboard/cabina/ajustes"');
    const other = renderToStaticMarkup(createElement(PilotInbox, { cards: [], verifications: [], counts: pilotCounts(0, 0), unassigned: true, isAdmin: false }));
    expect(other).toBe('');
  });

  it.each([
    ['admin', true],
    ['lector', false]
  ] as const)('HacerView con piloto y lotes por aplicar (%s): mismos bloques, ninguno dentro de otro, enlaces a Términos#aplicar de su cuenta', async (_role, canEdit) => {
    const { HacerView } = await import('@/app/(dashboard)/dashboard/ads/hoy-views');
    const { PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const lot = { id: 'lot-1', title: 'Lote de términos de Alfa', lines: ['12 propuestas'], accountId: 'acc-a', accountName: 'Alfa' } as never;
    const lotApply = mergeLotApply(
      [
        { accountId: 'acc-a', accountName: 'Alfa', batchId: 'ba', approved: 3, pending: 2 },
        { accountId: 'acc-b', accountName: 'Beta', batchId: 'bb', approved: 4, pending: 0 }
      ],
      ['acc-a']
    );
    const pilot = createElement(PilotInbox, { cards: [card(1)], verifications: [verif(2)], counts: pilotCounts(1, 1), unassigned: false, isAdmin: canEdit });
    const view = { urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: [lot], evaluatedAt: new Date().toISOString() };
    const html = renderToStaticMarkup(
      createElement(HacerView, { view, decideTotal: 0, proposals: [], canApprove: canEdit, mine: false, total: 5, waiting: 0, ctx: { canEdit, proposed: [], mio: false }, pilot, lotApply })
    );
    const st = blocks(html);
    expect(st.nested).toEqual([]);
    expect(st.top).toEqual(['tareas', 'lotes']);
    expect(html).toContain('Lotes de términos (2)');
    expect(html).toContain('href="/dashboard/ads/cuentas/acc-a/terminos#aplicar"');
    expect(html).toContain('href="/dashboard/ads/cuentas/acc-b/terminos#aplicar"');
    expect(html).toContain('href="/dashboard/ads/cuentas/acc-a/terminos"');
    expect(html).toContain('2 por aprobar');
    expect(html).toContain('3 por aplicar');
    expect(html).toContain('4 por aplicar');
    // Revisión final: nunca promete aplicar (puede no haber escritura, ir en manual o faltar permiso); lleva a revisar.
    expect(html).toContain('Revisar 4 por aplicar');
    expect(html).toContain('Revisar 3 por aplicar');
    expect(html).not.toMatch(/>Aplicar \d/);
    expect(html).not.toContain('Ver 4 por aplicar');
  });

  it('sin nada que hacer, la línea de asignar piloto sigue a la vista junto al vacío', async () => {
    const { HacerView } = await import('@/app/(dashboard)/dashboard/ads/hoy-views');
    const { PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const view = { urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: [], evaluatedAt: new Date().toISOString() };
    const pilot = createElement(PilotInbox, { cards: [], verifications: [], counts: pilotCounts(0, 0), unassigned: true, isAdmin: true });
    const html = renderToStaticMarkup(createElement(HacerView, { view, decideTotal: 0, proposals: [], canApprove: true, mine: false, total: 0, waiting: 0, ctx: { canEdit: true, proposed: [], mio: false }, pilot }));
    expect(html).toContain('Asignar piloto');
    expect(html).toContain('Nada que decidir hoy');
    expect(blocks(html).top).toEqual(['tareas']);
  });
});

describe('ADS-17-HOY · rótulos y enlaces de las tarjetas del piloto', () => {
  const taskCard = (applyLabel: string, applyHref: string | null) => ({
    ...card(9),
    key: 'card:ads.task:p9',
    sourceKey: 'ads.task',
    itemId: 'p9',
    card: { ...card(9).card, applyLabel, applyHref, href: '/dashboard/ads/hallazgos/f9' }
  });

  it('la tarea dice que se crea en ClickUp; las negativas dicen que aprobar no es aplicar', async () => {
    const { adsPilotCard, NEGATIVES_LABEL } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    expect(adsPilotCard(taskCard('Crear la tarea', null)).card.applyLabel).toBe('Crear la tarea en ClickUp');
    expect(adsPilotCard(taskCard('Reintentar la tarea', null)).card.applyLabel).toBe('Reintentar la tarea en ClickUp');
    expect(adsPilotCard(taskCard('Elegir lista', '/dashboard/ads#tareas'), { canChooseList: true }).card.applyLabel).toBe('Elegir lista de ClickUp');
    const neg = adsPilotCard(card(1));
    expect(neg.card.applyLabel).toBe(NEGATIVES_LABEL);
    expect(neg.card.applyLabel).toMatch(/sin aplicar/);
    // No toca la tarjeta original ni la acción (misma clave, mismo origen).
    expect(card(1).card.applyLabel).toBe('Aprobar las negativas');
    expect(neg.key).toBe(card(1).key);
    expect(neg.sourceKey).toBe('ads.negativas');
  });

  it('enlaces dentro de Ads: uno interno fuera de Ads se quita y «elegir lista» vuelve a Ads', async () => {
    const { adsPilotCard, adsPilotVerification, inAds } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    expect(inAds('/dashboard/ads')).toBe(true);
    expect(inAds('/dashboard/ads#tareas')).toBe(true);
    expect(inAds('/dashboard/ads?mio=1')).toBe(true);
    expect(inAds('/dashboard/ads-otro')).toBe(false);
    expect(inAds('/dashboard/cabina')).toBe(false);
    const out = { ...taskCard('Elegir lista', '/dashboard/cabina/ajustes'), card: { ...taskCard('Elegir lista', '/dashboard/cabina/ajustes').card, href: '/dashboard/cabina' } };
    const fixed = adsPilotCard(out, { canChooseList: true });
    expect(fixed.card.applyHref).toBe('/dashboard/ads#tareas');
    expect(fixed.card.href).toBeNull();
    const v = adsPilotVerification({ ...verif(3), href: '/dashboard/para-ti', checklist: [{ text: 'a', href: '/dashboard/cabina' }, { text: 'b', href: 'https://ads.google.com/' }, { text: 'c', href: '/dashboard/ads/cuentas/x' }] });
    expect(v.href).toBeNull();
    expect(v.checklist.map((x) => x.href)).toEqual([null, 'https://ads.google.com/', '/dashboard/ads/cuentas/x']);
    expect(adsPilotVerification(verif(4)).href).toBe('/dashboard/ads/cuentas/acc-4/terminos');
  });

  it.each([
    ['con piloto', false],
    ['sin piloto asignado (administración)', true]
  ] as const)('pintado %s: rótulos claros y ningún enlace de tarjeta o verificación fuera de Ads', async (_c, unassigned) => {
    const { PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const html = renderToStaticMarkup(
      createElement(PilotInbox, { cards: [card(1), taskCard('Crear la tarea', null)], verifications: [verif(2)], counts: pilotCounts(2, 1), unassigned, isAdmin: true })
    );
    expect(html).toContain('Crear la tarea en ClickUp');
    expect(html).toContain('Aprobar sin aplicar');
    expect(html).not.toContain('>Aprobar las negativas<');
    expect(html).toContain('una tarea se crea en ClickUp');
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    // La única salida de Ads es la de administración para asignar piloto, y solo sin piloto.
    const outside = hrefs.filter((h) => !h.startsWith('/dashboard/ads'));
    expect(outside).toEqual(unassigned ? ['/dashboard/cabina/ajustes'] : []);
  });
});

describe('ADS-17-ADS17-PILOTO · cliente sin lista habitual y piloto sin administración', () => {
  const noList = () => ({
    ...card(7),
    key: 'card:ads.task:p7',
    sourceKey: 'ads.task',
    itemId: 'p7',
    card: { ...card(7).card, solution: 'Tarea ClickUp · sin lista · Eury', applyLabel: 'Elegir lista', applyHref: '/dashboard/ads#tareas', href: '/dashboard/ads/hallazgos/f7' }
  });

  it('regla pura: solo la tarea sin lista y sin poder elegirla queda pendiente', async () => {
    const { pilotListPending } = await import('@/lib/ads/pilot-inbox');
    expect(pilotListPending({ sourceKey: 'ads.task', applyLabel: 'Elegir lista' }, false)).toBe(true);
    expect(pilotListPending({ sourceKey: 'ads.task', applyLabel: 'Elegir lista' }, true)).toBe(false);
    expect(pilotListPending({ sourceKey: 'ads.task', applyLabel: 'Crear la tarea' }, false)).toBe(false);
    expect(pilotListPending({ sourceKey: 'ads.negativas', applyLabel: 'Elegir lista' }, false)).toBe(false);
  });

  it('editor piloto: «Pendiente de lista · administración», sin botón de aplicar ni enlace circular a #tareas', async () => {
    const { adsPilotCard, PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const { LIST_PENDING_LABEL } = await import('@/lib/ads/pilot-inbox');
    const v = adsPilotCard(noList());
    expect(v.card.applyLabel).toBe(LIST_PENDING_LABEL);
    expect(v.card.applyHref).toBeNull();
    expect(v.level).toBe('N3');
    expect(v.card.solution).toBe(`Tarea ClickUp · ${LIST_PENDING_LABEL} · Eury`);
    // La acción y la tarjeta original no cambian (misma clave, mismo origen).
    expect(v.key).toBe('card:ads.task:p7');
    expect(noList().card.applyLabel).toBe('Elegir lista');
    const html = renderToStaticMarkup(createElement(PilotInbox, { cards: [noList()], verifications: [], counts: pilotCounts(1, 0), unassigned: false, isAdmin: false }));
    expect(html).toContain('Pendiente de lista · administración');
    expect(html).not.toContain('Elegir lista de ClickUp');
    expect(html).not.toContain('href="/dashboard/ads#tareas"');
    expect(html).toContain('href="/dashboard/ads/hallazgos/f7"');
  });

  it('administración (Enric) conserva el enlace al selector de lista', async () => {
    const { PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const html = renderToStaticMarkup(createElement(PilotInbox, { cards: [noList()], verifications: [], counts: pilotCounts(1, 0), unassigned: false, isAdmin: true }));
    expect(html).toContain('Elegir lista de ClickUp');
    expect(html).toContain('href="/dashboard/ads#tareas"');
    expect(html).not.toContain('Pendiente de lista');
  });

  it('el selector de «Tareas por aprobar» sigue para dueño o administración: allí no se quita la propuesta', () => {
    const cards = [{ sourceKey: 'ads.task', itemId: 'p7', family: 'ads' }];
    expect(splitPilotCards(cards, { proposalsActionable: true }).moved.size).toBe(0);
    expect([...splitPilotCards(cards, { proposalsActionable: false }).moved]).toEqual(['p7']);
  });
});

// --- Revisión del 17 dic: 25 tarjetas, titular, errores ------------------------------------------------------------------

describe('ADS-17-HOY · 25 tarjetas: paginación sin perder ninguna', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ sourceKey: i % 2 ? 'ads.negativas' : 'ads.task', itemId: `x${i + 1}`, family: 'ads' }));

  it('todas las páginas juntas son todas las tarjetas, y «moved» solo quita lo que alguna página pinta', () => {
    const { cards, moved } = splitPilotCards(many, { proposalsActionable: false });
    expect(cards).toHaveLength(25);
    const pages = pilotPage(cards.length, 1).pages;
    expect(pages).toBe(Math.ceil(25 / PILOT_PAGE));
    const seen = new Set<string>();
    for (let p = 1; p <= pages; p++) {
      const pg = pilotPage(cards.length, p);
      for (const c of cards.slice(pg.from, pg.to)) seen.add(c.itemId);
    }
    expect(seen.size).toBe(25);
    // Las últimas cinco (21-25) también están, y toda propuesta movida tiene su tarjeta en alguna página.
    for (const id of ['x21', 'x22', 'x23', 'x24', 'x25']) expect(seen.has(id)).toBe(true);
    for (const id of moved) expect(seen.has(id)).toBe(true);
    expect(moved.size).toBe(13);
    // El recuento es del total, no de la página.
    expect(pilotCounts(cards.length, 0).aprobar).toBe(25);
  });

  it('la página pedida se acota: fuera de rango cae en la última, nunca vacía; basura → la primera', () => {
    expect(pilotPage(25, 3)).toEqual({ page: 3, pages: 3, from: 20, to: 25, total: 25 });
    expect(pilotPage(25, 9)).toMatchObject({ page: 3, from: 20, to: 25 });
    expect(pilotPage(0, 4)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0 });
    expect(parsePilotPage(undefined)).toBe(1);
    expect(parsePilotPage('abc')).toBe(1);
    expect(parsePilotPage('0')).toBe(1);
    expect(parsePilotPage('-2')).toBe(1);
    expect(parsePilotPage('1.5')).toBe(1);
    expect(parsePilotPage('2')).toBe(2);
  });

  it('las direcciones de página conservan «Solo lo mío» y el detalle, y la otra página', () => {
    expect(pilotHref({ mio: false, detalle: false, pa: 1, pv: 1 })).toBe('/dashboard/ads');
    expect(pilotHref({ mio: true, detalle: false, pa: 2, pv: 1, hash: 'tareas' })).toBe('/dashboard/ads?mio=1&pa=2#tareas');
    expect(pilotHref({ mio: false, detalle: true, pa: 3, pv: 2 })).toBe('/dashboard/ads?detalle=1&pa=3&pv=2');
  });

  it('PilotInbox con 25: recuento total, una página pintada y paginador con enlace a la siguiente', async () => {
    const { PilotInbox } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const all = Array.from({ length: 25 }, (_, i) => card(i + 1));
    const pa = pilotPage(25, 1);
    const html = renderToStaticMarkup(
      createElement(PilotInbox, {
        cards: all.slice(pa.from, pa.to),
        verifications: [verif(1)],
        counts: pilotCounts(25, 1),
        unassigned: false,
        isAdmin: false,
        pages: { aprobar: pa, verificar: pilotPage(1, 1) },
        nav: { mio: true, detalle: false }
      })
    );
    expect(html).toContain('Piloto de Google Ads (26)');
    expect(html).toContain('25 por aprobar');
    expect(html).toContain('1–10 de 25');
    expect(html).toContain('href="/dashboard/ads?mio=1&amp;pa=2#tareas"');
    expect(html).not.toContain('Anteriores');
    // Una sola página de «Por verificar»: sin paginador.
    expect(html.match(/aria-label="Páginas de/g)?.length).toBe(1);
    const last = pilotPage(25, 3);
    const html3 = renderToStaticMarkup(
      createElement(PilotInbox, { cards: all.slice(last.from, last.to), verifications: [], counts: pilotCounts(25, 0), unassigned: false, isAdmin: false, pages: { aprobar: last, verificar: pilotPage(0, 1) }, nav: { mio: false, detalle: false } })
    );
    expect(html3).toContain('21–25 de 25');
    expect(html3).toContain('/dashboard/ads/cuentas/acc-25/terminos');
    expect(html3).not.toContain('/dashboard/ads/cuentas/acc-1/terminos"');
    expect(html3).toContain('href="/dashboard/ads?pa=2#tareas"');
    expect(html3).not.toContain('Siguientes');
  });

  it('con más verificaciones de las leídas, el recuento lo dice («+»), no se queda corto en silencio', () => {
    const c = pilotCounts(0, 200, true);
    expect(pilotLabel(c)).toBe('200+ por verificar');
    expect(pilotLabel(pilotCounts(0, 3))).toBe('3 por verificar');
  });
});

describe('ADS-17-HOY · titular coherente con lo del piloto y los lotes', () => {
  const empty = { urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: [], waiting: [], following: [] };
  const cov = { checked: 3, total: 3, evaluated: true };

  it('sin nada: verde como siempre', () => {
    const h = todayHeadline(todayCounts(empty, 0), cov);
    expect(h.tone).toBe('success');
    expect(h.text).toMatch(/^Nada pendiente hoy/);
  });

  it('solo verificaciones del piloto o lotes aprobados sin aplicar: nunca «Nada pendiente» en verde', () => {
    for (const extra of [1, 4]) {
      const h = todayHeadline(todayCounts(empty, 0), { ...cov, extraPending: extra });
      expect(h.tone).toBe('warning');
      expect(h.text).not.toMatch(/Nada pendiente/);
      expect(h.text).toBe('Nada urgente.');
    }
    // También para quien no puede aprobar tareas (piloto que no administra): lo suyo sí cuenta.
    expect(todayHeadline(todayCounts(empty, 2), { ...cov, canApprove: false, extraPending: 1 }).tone).toBe('warning');
    // Con «Solo lo mío», lo del piloto tampoco deja decir «nada tuyo pendiente».
    expect(todayHeadline(todayCounts(empty, 0), { ...cov, mine: true, extraPending: 2 }).text).not.toMatch(/Nada tuyo pendiente/);
  });

  it('un mismo recuento: pestaña, «Ir a» y titular suman lo mismo, sin claves repetidas', () => {
    const counts = todayCounts({ ...empty, lots: [{}] }, 2);
    const pilot = pilotCounts(3, 2);
    const tabs = hoyTabCounts(counts);
    const hacer = tabs.hacer + pilot.total + 1;
    const h = todayHeadline(counts, { ...cov, extraPending: pilot.total + 1 });
    const jump = withPilotBands(h.bands, pilot, 1);
    expect(jump.reduce((s, b) => s + b.count, 0)).toBe(hacer);
    expect(new Set(jump.map((b) => b.band)).size).toBe(jump.length);
  });

  it('si falla una lectura: ni verde ni cero inventado, y la banda lo dice', () => {
    const h = todayHeadline(todayCounts(empty, 0), { ...cov, incomplete: true });
    expect(h.tone).toBe('warning');
    expect(h.text).toBe('No se pudo leer todo lo pendiente: reintenta en «Por hacer».');
    expect(todayHeadline(todayCounts({ ...empty, urgent: [{}] }, 0), { ...cov, incomplete: true }).tone).toBe('danger');
    expect(withPilotBands([], null, 0, { pilot: true, lots: true })).toEqual([
      { band: 'tareas', count: 0, label: 'Piloto: no se pudo leer' },
      { band: 'lotes', count: 0, label: 'Lotes por aplicar: no se pudo leer' }
    ]);
    expect(withPilotBands([{ band: 'tareas', count: 2, label: '2 tareas por aprobar' }], null, 0, { pilot: true })).toEqual([{ band: 'tareas', count: 2, label: '2 tareas por aprobar · piloto sin leer' }]);
  });
});

describe('ADS-17-HOY · aviso de error con reintento', () => {
  it('LoadError: alerta con «Reintentar» a la misma vista (recarga sin ancla) y sin detalle técnico', async () => {
    const { LoadError } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const href = pilotHref({ mio: true, detalle: false, pa: 2, pv: 1 });
    const html = renderToStaticMarkup(createElement(LoadError, { what: 'lo del piloto de Google Ads', retryHref: href, testId: 'ads-piloto-error' }));
    expect(html).toContain('role="alert"');
    expect(html).toContain('Reintentar');
    expect(html).toContain('href="/dashboard/ads?mio=1&amp;pa=2"');
    expect(html).not.toMatch(/Error:|stack|ECONN|SELECT/i);
  });

  it('HacerView con las dos lecturas fallidas y nada más: avisos en sus bandas y sin «Nada que decidir hoy»', async () => {
    const { HacerView } = await import('@/app/(dashboard)/dashboard/ads/hoy-views');
    const { LoadError } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const view = { urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: [], evaluatedAt: new Date().toISOString() };
    const pilot = createElement(LoadError, { what: 'lo del piloto de Google Ads', retryHref: '/dashboard/ads', testId: 'ads-piloto-error' });
    const lotsNotice = createElement(LoadError, { what: 'los lotes', retryHref: '/dashboard/ads', testId: 'ads-lotes-error' });
    const html = renderToStaticMarkup(
      createElement(HacerView, { view, decideTotal: 0, proposals: [], canApprove: true, mine: false, total: 0, waiting: 0, ctx: { canEdit: true, proposed: [], mio: false }, pilot, lotsNotice, incomplete: true })
    );
    expect(html).not.toContain('Nada que decidir hoy');
    expect(html).toContain('data-testid="ads-piloto-error"');
    expect(html).toContain('data-testid="ads-lotes-error"');
    const st = blocks(html);
    expect(st.top).toEqual(['tareas', 'lotes']);
    expect(st.nested).toEqual([]);
  });

  it('con lotes a la vista y la lectura de «por aplicar» fallida: el aviso va en la misma banda, sin bloque nuevo', async () => {
    const { HacerView } = await import('@/app/(dashboard)/dashboard/ads/hoy-views');
    const { LoadError } = await import('@/app/(dashboard)/dashboard/ads/_piloto/pilot-inbox');
    const lot = { id: 'lot-1', title: 'Lote de términos de Alfa', lines: [], accountId: 'acc-a', accountName: 'Alfa' } as never;
    const view = { urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: [lot], evaluatedAt: new Date().toISOString() };
    const lotsNotice = createElement(LoadError, { what: 'los lotes', retryHref: '/dashboard/ads', testId: 'ads-lotes-error' });
    const html = renderToStaticMarkup(
      createElement(HacerView, { view, decideTotal: 0, proposals: [], canApprove: false, mine: false, total: 1, waiting: 0, ctx: { canEdit: false, proposed: [], mio: false }, lotApply: mergeLotApply([], ['acc-a']), lotsNotice, incomplete: true })
    );
    expect(blocks(html).top).toEqual(['lotes']);
    expect(html).toContain('Lotes de términos (1)');
    expect(html).toContain('data-testid="ads-lotes-error"');
  });
});

describe('ADS-17-HOY · barreras sobre el código', () => {
  it('sin tope que esconda tarjetas, con errores visibles y sin detalle al navegador', () => {
    const data = src('app', '(dashboard)', 'dashboard', 'ads', '_piloto', 'pilot-data.ts');
    expect(data).not.toMatch(/CARD_LIMIT|cards\.slice\(0,/);
    expect(data).toContain("kind: 'error'");
    expect(data).toContain('pilotPage(cards.length');
    const page = readFileSync(join(ADS, '_mi-dia', 'decisiones.tsx'), 'utf8');
    // Un fallo ya no se convierte en «nada» ni en una lista vacía: se dice en el resumen y en el sitio, con «Reintentar».
    expect(page).toContain("?? (o.canEdit ? { kind: 'error' } : { kind: 'hidden' })");
    expect(page).toContain('const pendiente = d.proposals.length + piloto + lotes.extra.length + due.length;');
    expect(page).toContain("(d.fallos.length > 0 || d.pilotError) && 'algo no se ha podido cargar'");
    expect(page).toContain('<LoadError');
  });

  it('Hoy solo lee lo del piloto: sin barrido de verificaciones ni trampas nuevas, y con las acciones de siempre', () => {
    const data = src('app', '(dashboard)', 'dashboard', 'ads', '_piloto', 'pilot-data.ts');
    expect(data).toContain('{ readOnly: true }');
    expect(data).toContain('[ADS_PILOT_FAMILY]');
    expect(data).not.toMatch(/sweepVerifications|decideAsPilot|submitVerification\b|savePilots/);
    const page = readFileSync(join(ADS, '_mi-dia', 'decisiones.tsx'), 'utf8');
    expect(page).not.toContain('sweepVerifications');
    expect(page).toContain('loadPilot(user, { isAdmin: o.isAdmin, canEdit: o.canEdit');
    // Las tarjetas y verificaciones son las de Para ti / Mi cabina (sus acciones comprueban permiso y familia).
    const inbox = src('app', '(dashboard)', 'dashboard', 'ads', '_piloto', 'pilot-inbox.tsx');
    expect(inbox).toContain("from '@/app/(dashboard)/dashboard/para-ti/action-card'");
    expect(inbox).toContain("from '@/app/(dashboard)/dashboard/para-ti/verification-card'");
  });
  it('lib/ads/pilot-inbox.ts no importa Operaciones ni escribe', () => {
    const lib = src('lib', 'ads', 'pilot-inbox.ts');
    expect(lib).not.toMatch(/lib\/operaciones/);
    expect(lib).not.toMatch(/\.(insert|update|delete)\(/);
    expect(lib).not.toMatch(/^\s*['"]use server['"]/m);
  });
});

// --- Lectura de lotes con base de datos -----------------------------------------------------------------------------------

describe('ADS-17-HOY · lotes con negativas aprobadas sin aplicar (base de datos)', () => {
  const SLUGS = ['prueba-ads-piloto-hoy', 'prueba-ads-piloto-hoy-otra'];
  let tid = '';
  let other = '';
  let accA = '';
  let accB = '';
  const cleanup = () => db.delete(tenants).where(inArray(tenants.slug, SLUGS));

  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba piloto Ads Hoy', slug: SLUGS[0] }).returning();
    const [o] = await db.insert(tenants).values({ name: 'Prueba piloto Ads Hoy (otra)', slug: SLUGS[1] }).returning();
    tid = t.id;
    other = o.id;
    const [a] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9994441701', name: 'Alfa', simulated: true, tracked: true }).returning();
    const [b] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9994441702', name: 'Beta', simulated: true, tracked: true }).returning();
    const [u] = await db.insert(adsAccounts).values({ tenantId: tid, customerId: '9994441703', name: 'Sin seguir', simulated: true, tracked: false }).returning();
    const [x] = await db.insert(adsAccounts).values({ tenantId: other, customerId: '9994441704', name: 'Otra cuenta', simulated: true, tracked: true }).returning();
    accA = a.id;
    accB = b.id;
    const batch = async (tenantId: string, accountId: string) =>
      (await db.insert(adsTermBatches).values({ tenantId, accountId, periodFrom: '2026-12-01', periodTo: '2026-12-14' }).returning())[0].id;
    const prop = (tenantId: string, batchId: string, accountId: string, decision: 'pendiente' | 'aprobada', applied = false, i = 0) => ({
      tenantId,
      batchId,
      accountId,
      motive: 'sin_conversion',
      text: `termino ${decision} ${i}${applied ? ' aplicado' : ''}`,
      matchType: 'PHRASE',
      decision,
      appliedAt: applied ? new Date() : null
    });
    const ba = await batch(tid, accA);
    const bb = await batch(tid, accB);
    const bu = await batch(tid, u.id);
    const bx = await batch(other, x.id);
    await db.insert(adsTermProposals).values([
      // Alfa: 2 aprobadas sin aplicar, 1 aplicada y nada pendiente (el caso que antes quedaba escondido).
      prop(tid, ba, accA, 'aprobada', false, 1),
      prop(tid, ba, accA, 'aprobada', false, 2),
      prop(tid, ba, accA, 'aprobada', true, 3),
      // Beta: 1 aprobada sin aplicar y 2 pendientes.
      prop(tid, bb, accB, 'aprobada', false, 1),
      prop(tid, bb, accB, 'pendiente', false, 2),
      prop(tid, bb, accB, 'pendiente', false, 3),
      // Cuenta sin seguir y cuenta de otro tenant: no salen.
      prop(tid, bu, u.id, 'aprobada', false, 1),
      prop(other, bx, x.id, 'aprobada', false, 1)
    ]);
  }, 60_000);
  afterAll(cleanup);

  it('cuenta lo aprobado sin aplicar y lo pendiente de cada lote abierto, solo de cuentas seguidas del tenant', async () => {
    const rows = await approvedUnappliedLots(tid);
    const by = new Map(rows.map((r) => [r.accountId, r]));
    expect([...by.keys()].sort()).toEqual([accA, accB].sort());
    expect(by.get(accA)).toMatchObject({ accountName: 'Alfa', approved: 2, pending: 0 });
    expect(by.get(accB)).toMatchObject({ accountName: 'Beta', approved: 1, pending: 2 });
    const others = await approvedUnappliedLots(other);
    expect(others.map((r) => r.accountName)).toEqual(['Otra cuenta']);
  });

  it('un lote cerrado o sustituido no sale', async () => {
    await db.update(adsTermBatches).set({ status: 'cerrado', closedAt: new Date() }).where(eq(adsTermBatches.accountId, accA));
    const rows = await approvedUnappliedLots(tid);
    expect(rows.map((r) => r.accountId)).toEqual([accB]);
  });
});
