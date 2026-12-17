// ADS-17-TERMINOS (17 dic 2026): rediseño de Términos (vista «Lote»). Sin base de datos: se pinta TermBatch y ApplySection
// con una vista sintética (40 propuestas en tres motivos) y las acciones del servidor sustituidas por funciones vacías.
// Comprueba: franja de siguiente paso con contadores y acceso a #aplicar; tabla compacta paginada con cabecera fija;
// filtros (estado, motivo, riesgo, gasto, conversiones solo si hay dato); revisión múltiple solo para quien edita; detalle
// bajo demanda; motivo si no se puede aplicar; el lector sin botones ni instrucciones de editar; en simulación ningún
// enlace a Google Ads ni invitación a copiar, pegar o marcar como pegado; y las anclas de siempre.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { TermBatchView, ProposalView } from '@/lib/ads/term-views';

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
const { noop } = vi.hoisted(() => ({ noop: async () => ({ ok: true as const, message: 'ok', ids: [] as string[] }) }));
vi.mock('@/lib/ads/actions', () => ({
  addAdsTermListAction: noop,
  approveAdsTermGroupAction: noop,
  decideAdsTermsAction: noop,
  markAdsTermsPastedAction: noop,
  removeAdsTermListAction: noop,
  runAdsTermsNowAction: noop,
  unmarkAdsTermsPastedAction: noop
}));
vi.mock('@/lib/ads/write-actions', () => ({ prepareAdsNegativesAction: noop, prepareAdsUndoAction: noop, confirmAdsWriteAction: noop, cancelAdsWriteAction: noop }));

const { TermBatch, bulkEligible, bulkTargets, undoTargets, delicateNote, approvedNote, keptNote, decisionNote, reviewGroup, okFlash } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/term-batch');
const { ApplySection } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/apply-section');

const ACC = '00000000-0000-4000-8000-0000000000aa';
const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const GOOGLE = 'https://ads.google.com/aw/negativos-de-prueba';

function proposal(i: number, over: Partial<ProposalView> = {}): ProposalView {
  return {
    id: uuid(i),
    kind: 'negativa',
    motive: 'gratis',
    risk: 'R1',
    text: `termino ${i}`,
    matchType: 'PHRASE',
    campaignName: 'Búsqueda Madrid',
    cost: 100 - i,
    clicks: 10,
    conversions: 0,
    decision: 'pendiente',
    decidedBy: null,
    decisionReason: null,
    appliedAt: null,
    appliedBy: null,
    byHand: false,
    reviewOn: null,
    reason: `razón ${i}`,
    terms: [{ term: `termino ${i} gratis`, cost: 5, clicks: 2, conv: 0, reason: 'gratis' }],
    ...over
  };
}

function makeView(opts: { simulated?: boolean; conv?: boolean } = {}): TermBatchView {
  const gratis = Array.from({ length: 30 }, (_, i) => proposal(i + 1, i === 0 && opts.conv ? { conversions: 2 } : {}));
  gratis.push(proposal(31, { decision: 'aprobada' }), proposal(32, { decision: 'excluida', decisionReason: 'el cliente lo vende' }), proposal(33, { decision: 'aprobada', appliedAt: '2026-12-10T10:00:00Z' }));
  const juez = [proposal(34, { motive: 'juez', risk: 'R2' }), proposal(35, { motive: 'juez', risk: 'R2', decision: 'aprobada' })];
  // La de revisión, la de más gasto: sale en la primera página.
  const revisar = [proposal(36, { motive: 'revisar_negativa', kind: 'revisar_negativa', cost: 500 })];
  const group = (motive: ProposalView['motive'], label: string, list: ProposalView[]) => ({ motive, label, hint: `pista ${label}`, proposals: list, pending: list.filter((p) => p.decision === 'pendiente').length, cost: list.reduce((s, p) => s + p.cost, 0) });
  return {
    account: { id: ACC, name: 'Cuenta de prueba', customerIdLabel: '123-456-7890', simulated: Boolean(opts.simulated), currency: 'EUR', level: null },
    source: { lastOkAt: '2026-12-16T08:00:00Z', lastError: null, extraErrors: {}, historyFrom: '2026-09-01', nextBatchOn: '2026-12-23', lastBatchAt: '2026-12-16T08:00:00Z' },
    batch: {
      id: uuid(900),
      status: 'abierto',
      createdAt: '2026-12-16T08:00:00Z',
      periodFrom: '2026-11-16',
      periodTo: '2026-12-15',
      auto: true,
      summary: {
        reviewedTerms: 120,
        reviewedCost: 900,
        measurementBroken: false,
        cpl: { value: 40, note: 'del plan' },
        judge: { mode: 'simulado', asked: 0, calls: 0, cached: 0, failed: 0, capped: 0, reason: '' },
        embeddings: { used: false, simHigh: null, error: null },
        stat: { reason: 'sin simular' },
        blocked: [],
        info: { dudoso: { count: 1, cost: 5, items: [{ term: 'dudoso uno', cost: 5, clicks: 2, conv: 0, reason: 'poco dato' }] } }
      }
    } as unknown as TermBatchView['batch'],
    groups: [group('gratis', 'Gratis o hágalo usted mismo', gratis), group('juez', 'Según el juez (IA)', juez), group('revisar_negativa', 'Revisar negativa (6 meses)', revisar)],
    calibration: null,
    output: { count: 2, paste: '"termino 31"\n[termino 35]', csv: 'Campaign,Keyword\n' },
    lists: [{ id: uuid(800), kind: 'protegido', value: 'urgencias' }],
    googleAdsUrl: GOOGLE,
    fragments: null,
    applyBreakdown: [{ campaign: 'Búsqueda Madrid', count: 1, texts: ['termino 31'] }]
  };
}

const write = (canWrite = true, reason: string | null = null) => ({ enabled: true, settings: { maxNegativesPerClick: 100 }, canWrite, reason, writes: [] }) as unknown as Parameters<typeof ApplySection>[0]['write'];

function render(view: TermBatchView, canEdit: boolean, o: { canWrite?: boolean; reason?: string | null; vista?: 'lote' | 'explorar' | 'listas' } = {}) {
  const canWrite = o.canWrite ?? true;
  const apply = createElement(ApplySection, { write: write(canWrite, o.reason ?? null), approvedIds: [uuid(31)], manualOnly: 1, canEdit, breakdown: view.applyBreakdown, simulated: view.account.simulated });
  return renderToStaticMarkup(
    createElement(TermBatch, { view, canEdit, vista: o.vista ?? 'lote', apply, applyInfo: { count: 1, manualOnly: 1, canWrite: canEdit && canWrite, reason: o.reason ?? null } })
  );
}

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasButton = (html: string, label: string) => new RegExp(`<button[^>]*>(?:(?!</button>)[\\s\\S])*?${esc(label)}(?:(?!</button>)[\\s\\S])*?</button>`).test(html);
const blocks = (html: string) => [...html.matchAll(/data-bloque="([^"]+)"/g)].map((m) => m[1]);
const ids = (html: string) => new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const hashLinks = (html: string) => [...html.matchAll(/\shref="#([^"]+)"/g)].map((m) => m[1]);
const proposalRows = (html: string) => [...html.matchAll(/<tr class="border-t align-top"/g)].length;

describe('ADS-17 · Términos: tabla compacta, siguiente paso y revisión múltiple', () => {
  it('quien edita: franja con siguiente paso y contadores, acceso a #aplicar y los bloques en su orden', () => {
    const html = render(makeView(), true);
    expect(blocks(html)).toEqual(['propuestas', 'pegar', 'aplicar', 'sin-propuesta']);
    expect(html).toContain('aria-label="Siguiente paso del lote"');
    expect(html).toMatch(/Siguiente: decide/);
    expect(html).toContain('href="#aplicar"');
    expect(html).toContain('Ir a aplicar');
    // La franja va antes de las propuestas (arriba, sin bajar).
    expect(html.indexOf('Siguiente paso del lote')).toBeLessThan(html.indexOf('data-bloque="propuestas"'));
    for (const h of hashLinks(html)) expect(ids(html).has(h), `#${h} sin su id`).toBe(true);
    expect(hasButton(html, 'Preparar')).toBe(true);
    expect(hasButton(html, 'Aprobar el grupo')).toBe(true);
  });

  it('tabla paginada de altura acotada con cabecera fija; por defecto, solo las pendientes', () => {
    const html = render(makeView(), true);
    expect(html).toContain('max-h-[min(32rem,70vh)] overflow-auto');
    expect(html).toContain('<thead class="sticky top-0 z-10');
    // 32 pendientes (30 + 1 del juez + 1 de revisión) → 25 en la primera página y paginación.
    expect(proposalRows(html)).toBe(25);
    expect(html).toContain('1–25 de 32');
    expect(hasButton(html, 'Siguiente')).toBe(true);
    // Las excepciones no se pierden: los demás estados siguen en el filtro con su recuento.
    expect(html).toContain('Sacadas (1)');
    expect(html).toContain('Aplicadas (1)');
    expect(html).toContain('Aprobadas sin aplicar (2)');
    // El detalle va bajo demanda: ninguna fila abierta al pintar.
    expect(html).not.toContain('id="detalle-');
    expect(html).toContain('aria-expanded="false"');
  });

  it('filtros: estado, motivo, riesgo y gasto; conversiones solo si hay dato', () => {
    const sin = render(makeView(), true);
    for (const f of ['Estado', 'Motivo', 'Riesgo', 'Gasto']) expect(sin).toContain(`>${f}<select`);
    expect(sin).not.toContain('>Conversiones<select');
    expect(sin).not.toContain('Conv.</button>');
    const con = render(makeView({ conv: true }), true);
    expect(con).toContain('>Conversiones<select');
    expect(con).toContain('Conv.</button>');
  });

  it('revisión múltiple solo para quien edita y solo sobre negativas sin aplicar del lote abierto', () => {
    const html = render(makeView(), true);
    expect(html).toContain('aria-label="Elegir las pendientes de esta página"');
    // La de revisión (revisar_negativa) se decide una a una: sin casilla.
    expect(html).not.toContain('aria-label="Elegir termino 36"');
    expect(hasButton(html, 'Mantener')).toBe(true);
    expect(html).toContain('aria-label="Elegir termino 1"');
    const closed = makeView();
    closed.batch = { ...closed.batch!, status: 'cerrado' };
    const c = render(closed, true);
    expect(c).not.toContain('type="checkbox"');
    expect(hasButton(c, 'Aprobar el grupo')).toBe(false);
    expect(c).toContain('Lote cerrado');
  });

  it('el lector: sin botones, casillas ni instrucciones de editar, y con el motivo a la vista', () => {
    const view = makeView();
    const html = render(view, false) + render(view, false, { vista: 'listas' });
    for (const label of ['Aprobar', 'Sacar', 'Mantener', 'Preparar', 'Proteger', 'No ofrece', 'Añadir', 'Marcar como pegadas', 'Quitar la marca', 'Descargar términos ahora', 'Rehacer el lote', 'Crear el lote ahora', 'Deshacer', 'Volver a pendiente']) expect(hasButton(html, label), `el lector no ve «${label}»`).toBe(false);
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain('aria-label="Quitar ');
    expect(html).toContain('Solo lectura: tu rol puede ver el lote');
    expect(html).toContain('Solo lectura: tu rol no puede aplicar cambios.');
    expect(html).not.toContain('Elige filas');
    expect(html).not.toContain('Lo que apruebes');
    expect(html).not.toContain('márcala con el botón');
    expect(html).not.toContain('Ir a aplicar');
  });

  it('si no se puede aplicar, el motivo sale arriba y en el bloque de aplicar', () => {
    const html = render(makeView(), true, { canWrite: false, reason: 'escrituras apagadas en Ajustes' });
    expect(html).toContain('No disponible: escrituras apagadas en Ajustes.');
    expect(hasButton(html, 'Preparar')).toBe(false);
    const done = makeView();
    for (const g of done.groups) {
      g.proposals = g.proposals.map((p) => (p.decision === 'pendiente' ? { ...p, decision: 'excluida' } : p));
      g.pending = 0;
    }
    const top = render(done, true, { canWrite: false, reason: 'escrituras apagadas en Ajustes' });
    expect(top).toContain('Aplicar no disponible: escrituras apagadas en Ajustes.');
  });

  it('cuenta real: lista para pegar con copiar, CSV y enlace a Google Ads', () => {
    const html = render(makeView(), true);
    expect(html).toContain(GOOGLE);
    expect(hasButton(html, 'Copiar (2)')).toBe(true);
    expect(hasButton(html, 'Marcar como pegadas a mano')).toBe(true);
  });

  it('simulación: ningún enlace real ni invitación a copiar, pegar o marcar como pegado', () => {
    const view = makeView({ simulated: true });
    for (const canWrite of [true, false]) {
      const html = render(view, true, { canWrite, reason: canWrite ? null : 'cuenta simulada' });
      expect(html).not.toContain(GOOGLE);
      expect(html).not.toContain('Abrir Google Ads');
      expect(hasButton(html, 'Copiar')).toBe(false);
      expect(hasButton(html, 'CSV para Editor')).toBe(false);
      expect(hasButton(html, 'Marcar como pegadas')).toBe(false);
      expect(html).not.toMatch(/[Pp]ega(lo|la|las|r)? /);
      expect(html).not.toMatch(/pega a mano|pégala|Pégalo|Usa la/);
      expect(html).toContain('Simulada: vista previa del formato');
    }
  });

  it('las anclas de siempre siguen en sus vistas', () => {
    const view = makeView();
    expect(blocks(render(view, true, { vista: 'listas' }))).toEqual(['listas', 'estado-lote']);
    expect(blocks(render(view, true, { vista: 'explorar' }))).toEqual([]);
    const lote = ids(render(view, true));
    for (const a of ['propuestas', 'pegar', 'aplicar', 'sin-propuesta']) expect(lote.has(a), a).toBe(true);
  });
});

// Corrección ADS-17 (17 dic 2026): la revisión múltiple admitía sacadas y aprobadas; aprobar en bloque una sacada y después
// «Deshacer» la dejaba en pendiente sin su motivo. Y la tabla de grupos iba antes de las búsquedas.
describe('ADS-17 · Términos: selección múltiple solo de pendientes, «Deshacer» acotado y búsquedas primero', () => {
  const rowsOf = (v: TermBatchView) => v.groups.flatMap((g) => g.proposals);
  /** Quita los separadores de texto de React (`<!-- -->`) para buscar frases con números intercalados. */
  const strip = (h: string) => h.replace(/<!-- -->/g, '');

  it('la selección múltiple solo admite negativas pendientes sin aplicar (nunca sacadas, aprobadas, aplicadas ni de revisión)', () => {
    const rows = rowsOf(makeView());
    const byId = (i: number) => rows.find((p) => p.id === uuid(i))!;
    expect(bulkEligible(byId(1))).toBe(true);
    expect(bulkEligible(byId(31)), 'aprobada').toBe(false);
    expect(bulkEligible(byId(32)), 'sacada con motivo').toBe(false);
    expect(bulkEligible(byId(33)), 'aplicada').toBe(false);
    expect(bulkEligible(byId(36)), 'revisión de negativa').toBe(false);
    // Aunque la selección traiga ids no admitidos (p. ej. elegidos antes de un refresco), al confirmar se descartan.
    const sel = new Set([uuid(1), uuid(2), uuid(31), uuid(32), uuid(33), uuid(36)]);
    expect(bulkTargets(rows, sel).map((p) => p.id)).toEqual([uuid(1), uuid(2)]);
    // Y lo que ya no está a la vista con los filtros actuales, tampoco.
    expect(bulkTargets(rows, sel, new Set([uuid(2), uuid(32)])).map((p) => p.id)).toEqual([uuid(2)]);
    // Tras un refresco, la sacada no vuelve a ser elegible aunque siga en la selección.
    const refreshed = rows.map((p) => (p.id === uuid(1) ? { ...p, decision: 'excluida', decisionReason: 'lo vende' } : p));
    expect(bulkTargets(refreshed, sel).map((p) => p.id)).toEqual([uuid(2)]);
  });

  it('«Deshacer» solo devuelve a pendiente lo que esa acción aprobó y sigue aprobado: no toca sacadas, aplicadas ni otras', () => {
    const rows = rowsOf(makeView());
    // La acción aprobó 1 y 2 (pendientes). Entre medias, 2 se sacó con motivo a mano. 31 estaba aprobada de antes.
    const after = rows.map((p) => (p.id === uuid(1) ? { ...p, decision: 'aprobada' } : p.id === uuid(2) ? { ...p, decision: 'excluida', decisionReason: 'el cliente lo vende' } : p));
    expect(undoTargets([uuid(1), uuid(2)], after)).toEqual([uuid(1)]);
    // Nunca devuelve una aplicada, aunque su id viniera en la lista, ni ids repetidos.
    expect(undoTargets([uuid(33), uuid(1), uuid(1)], after)).toEqual([uuid(1)]);
    // La aprobada de antes (31) no entra si no la aprobó esta acción.
    expect(undoTargets([uuid(1)], after)).not.toContain(uuid(31));
  });

  it('en la tabla, casillas solo en pendientes; sin pendientes (vista «Todas»), ninguna casilla de fila', () => {
    const html = render(makeView(), true);
    expect(html).toContain('aria-label="Elegir termino 1"');
    for (const i of [31, 32, 33, 35, 36]) expect(html, `termino ${i}`).not.toContain(`aria-label="Elegir termino ${i}"`);
    // Con todo pendiente decidido, ninguna fila es elegible y la casilla de página queda desactivada.
    const done = makeView();
    for (const g of done.groups) g.proposals = g.proposals.map((p) => (p.decision === 'pendiente' ? { ...p, decision: 'excluida' } : p));
    const d = render(done, true);
    expect(d).not.toMatch(/aria-label="Elegir termino \d+"/);
    expect(d).toMatch(/<input type="checkbox"[^>]*disabled=""[^>]*aria-label="Elegir las pendientes de esta página"/);
    // Sin selección no hay barra de acciones múltiples.
    expect(html).not.toContain('aria-label="Decidir las elegidas"');
  });

  it('búsquedas primero: la tabla antes que las opciones por grupo, plegadas y con «Aprobar el grupo» dentro', () => {
    const html = strip(render(makeView(), true));
    const table = html.indexOf('Negativas propuestas del lote');
    const groups = html.indexOf('Opciones por grupo');
    expect(table).toBeGreaterThan(0);
    expect(groups).toBeGreaterThan(table);
    // Ya no hay tabla de grupos encima: el primer botón de aprobar que aparece es el de la primera búsqueda.
    expect(html).not.toContain('Propuestas por motivo');
    expect(html.indexOf('>Aprobar<')).toBeLessThan(html.indexOf('Aprobar el grupo'));
    const details = html.slice(html.lastIndexOf('<details', groups), html.indexOf('</details>', groups));
    expect(details).not.toMatch(/^<details[^>]*\sopen/);
    expect(details).toContain('Aprobar el grupo (30)');
    // Qué es una negativa, a la vista en la cabecera de la sección y en la ayuda de la columna.
    expect(html).toContain('Búsquedas en las que dejarían de salir los anuncios');
    expect(html).toContain('Qué es una negativa');
    // Filtros en una línea: etiqueta y desplegable juntos.
    expect(html).toMatch(/<label class="flex items-center gap-1 [^"]*">Estado<select/);
  });

  it('sin nada por pegar ni aplicar, ambos bloques son una línea; el historial de escrituras va plegado', () => {
    const view = makeView();
    view.output = { count: 0, paste: '', csv: '' };
    const writes = { enabled: true, settings: { maxNegativesPerClick: 100 }, canWrite: true, reason: null, writes: [{ id: uuid(700), origin: 'aplicar', summary: '3 negativas', createdAt: '2026-12-10T10:00:00Z', requestedBy: 'Eury', status: 'aplicada', undoneAt: null, error: null, canUndo: true }] } as unknown as Parameters<typeof ApplySection>[0]['write'];
    const apply = createElement(ApplySection, { write: writes, approvedIds: [], manualOnly: 0, canEdit: true, breakdown: [], simulated: false });
    const html = strip(renderToStaticMarkup(createElement(TermBatch, { view, canEdit: true, vista: 'lote', apply, applyInfo: { count: 0, manualOnly: 0, canWrite: true, reason: null } })));
    const pegar = html.slice(html.indexOf('data-bloque="pegar"'), html.indexOf('data-bloque="aplicar"'));
    const aplicar = html.slice(html.indexOf('data-bloque="aplicar"'), html.indexOf('data-bloque="sin-propuesta"'));
    expect(pegar).toContain('nada aprobado pendiente');
    expect(pegar).not.toContain('class="p-5"');
    expect(aplicar).toContain('nada aprobado por aplicar');
    expect(aplicar).not.toContain('class="p-5"');
    expect(hasButton(aplicar, 'Preparar')).toBe(false);
    // El historial sigue (con su «Deshacer…»), pero plegado.
    expect(aplicar).toMatch(/<details><summary[^>]*>Lo que ha escrito la herramienta \(1\)<\/summary>/);
    expect(hasButton(aplicar, 'Deshacer')).toBe(true);
    // «Sin propuesta» también plegado.
    const sinProp = html.slice(html.indexOf('data-bloque="sin-propuesta"'));
    expect(sinProp).not.toMatch(/<details[^>]*\sopen/);
  });
});

// Ajuste ADS-17 (17 dic 2026): en móvil (390 px) los cuatro filtros iban en cuatro alturas y «Aprobar» quedaba a 934 px.
// Ahora: Estado a la vista y el resto tras «Filtros» (2×2 en móvil, en línea desde sm). Riesgo: «bajo» solo si es R1;
// sin dato, guion con nombre accesible. Y el aviso de delicadas concuerda en número.
describe('ADS-17 · Términos: filtros compactos en móvil, etiqueta de riesgo y concordancia', () => {
  const strip = (h: string) => h.replace(/<!-- -->/g, '');

  it('móvil: Estado a la vista; los secundarios plegados tras «Filtros» y en línea desde sm', () => {
    const html = render(makeView(), true);
    expect(html).toMatch(/<button[^>]*class="[^"]*sm:hidden[^"]*"[^>]*aria-expanded="false"[^>]*aria-controls="terminos-filtros-secundarios"/);
    const box = html.match(/<div id="terminos-filtros-secundarios" class="([^"]+)">/);
    expect(box?.[1]).toContain('hidden');
    expect(box?.[1]).toContain('grid-cols-2');
    expect(box?.[1]).toContain('sm:contents');
    // Estado va fuera del plegable; Motivo, Riesgo y Gasto dentro.
    const inner = html.slice(html.indexOf('id="terminos-filtros-secundarios"'));
    expect(html.indexOf('>Estado<select')).toBeLessThan(html.indexOf('id="terminos-filtros-secundarios"'));
    for (const f of ['Motivo', 'Riesgo', 'Gasto']) expect(inner).toContain(`>${f}<select`);
    // Sin filtros secundarios activos: ni indicador ni «Limpiar filtros».
    expect(hasButton(html, 'Limpiar filtros')).toBe(false);
    expect(strip(html)).not.toMatch(/Filtros<span class="tabular-nums">/);
    // El recuento «N de M» solo desde sm: en móvil no se repite.
    expect(strip(html)).toMatch(/<span class="hidden text-xs text-muted-foreground tabular-nums sm:inline">32 de 36<\/span>/);
  });

  it('riesgo: «bajo» solo si está clasificada R1; sin dato, guion sin inducir bajo', async () => {
    const view = makeView();
    view.groups[0].proposals[0] = { ...view.groups[0].proposals[0], risk: '' };
    const html = render(view, true);
    expect(html).toContain('>bajo<');
    expect(html).toContain('<span class="sr-only">Sin dato de riesgo</span>');
    // La leyenda va plegada en el «(?)» de la columna (Popover en portal: no sale en el HTML estático). Se comprueba en el
    // componente real pintando la ayuda en línea solo en esta prueba.
    vi.resetModules();
    vi.doMock('@/app/(dashboard)/dashboard/ads/info-tip', () => ({
      InfoTip: ({ children }: { children?: unknown }) => createElement('span', { 'data-tip': '' }, children as never),
      WithTip: ({ children, tip }: { children?: unknown; tip?: unknown }) => createElement('span', null, children as never, createElement('span', { 'data-tip': '' }, tip as never))
    }));
    try {
      const { TermBatch: TBTip } = await import('@/app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/term-batch');
      const withTips = renderToStaticMarkup(
        createElement(TBTip, { view, canEdit: true, vista: 'lote', apply: null, applyInfo: { count: 1, manualOnly: 1, canWrite: true, reason: null } })
      );
      expect(withTips).toMatch(/<span data-tip="">[^<]*«Bajo»: clasificada R1\. «—»: sin dato de riesgo\.<\/span>/);
    } finally {
      vi.doUnmock('@/app/(dashboard)/dashboard/ads/info-tip');
      vi.resetModules();
    }
    // Las del juez siguen como «IA», no como «bajo».
    const juez = makeView();
    for (const g of juez.groups) g.proposals = g.proposals.filter((p) => p.motive === 'juez');
    expect(render(juez, true)).not.toContain('>bajo<');
  });

  it('el aviso de delicadas concuerda en número', () => {
    expect(delicateNote(1)).toBe('1 requiere revisión especial (IA o con calma): mira su detalle.');
    expect(delicateNote(3)).toBe('3 requieren revisión especial (IA o con calma): mira su detalle.');
  });
});

// ADS-17-ADS17-UX (17 dic 2026): al aprobar varias en una cuenta simulada, el aviso repetía el mensaje del servidor, que
// ordenaba copiar y pegar en Google Ads. Ahora la confirmación es propia y segura para toda cuenta: solo la cantidad
// aprobada, sin aplicar, y el siguiente paso en la franja. Los errores del servidor no se ocultan.
describe('ADS-17 · Términos: confirmación segura al aprobar', () => {
  const SERVER = 'Aprobadas 3. Cópialas y pégalas en Google Ads (Palabras clave negativas).';

  it('solo dice la cantidad aprobada sin aplicar y remite a la franja, con concordancia', () => {
    expect(approvedNote(1)).toBe('1 aprobada, sin aplicar. El siguiente paso, en la franja de arriba.');
    expect(approvedNote(3)).toBe('3 aprobadas, sin aplicar. El siguiente paso, en la franja de arriba.');
    for (const n of [1, 3, 25]) {
      const t = approvedNote(n);
      expect(t).not.toMatch(/[Pp]eg|[Cc]opi|Google Ads|Editor|CSV|aplicad[ao]s? en/);
      expect(t).toContain('sin aplicar');
    }
  });

  it('al aprobar, el texto propio sustituye al del servidor (ninguna orden de copiar o pegar)', () => {
    const t = okFlash(SERVER, approvedNote(3), true);
    expect(t).toBe(approvedNote(3));
    expect(t).not.toContain('Google Ads');
    expect(t).not.toMatch(/[Pp]ég|[Cc]ópi/);
  });

  it('fuera de las aprobaciones se conserva el mensaje del servidor y el de reserva', () => {
    expect(okFlash('Quitado.', 'Hecho a mano.')).toBe('Quitado.');
    expect(okFlash(undefined, 'Deshecho: vuelven a pendiente.')).toBe('Deshecho: vuelven a pendiente.');
    expect(okFlash(undefined)).toBe('Hecho.');
    // Sin texto propio, «own» no deja el aviso vacío.
    expect(okFlash(SERVER, undefined, true)).toBe(SERVER);
  });

  it('los errores no se ocultan: la ruta de error sigue mostrando el texto del servidor', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const file = resolve(process.cwd(), 'app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/term-batch.tsx');
    // Sin depender del formato: se quitan comentarios y se compactan espacios, saltos (CRLF incluidos) y comas finales.
    const src = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
      .replace(/\s+/g, ' ')
      .replace(/,\s*([)}\]])/g, '$1')
      .replace(/\s*([(){}\[\],;:])\s*/g, '$1');
    // Cada llamada completa a run(...), con paréntesis equilibrados.
    const runCalls: string[] = [];
    for (let i = src.indexOf('run('); i !== -1; i = src.indexOf('run(', i + 1)) {
      if (/[\w.$]/.test(src[i - 1] ?? '')) continue;
      let depth = 0;
      for (let j = i + 3; j < src.length; j++) {
        if (src[j] === '(') depth++;
        else if (src[j] === ')' && --depth === 0) {
          runCalls.push(src.slice(i, j + 1));
          break;
        }
      }
    }
    // Errores: la rama sin éxito muestra r.error tal cual, sin pasar por okFlash ni por un texto propio.
    expect(src).toMatch(/else ?\{?setMsg\(\{ok:false,text:r\.error\}\)/);
    expect(src).not.toMatch(/ok:false,text:okFlash/);
    // Las tres aprobaciones (fila, elegidas y grupo) usan la confirmación propia, con `own` = true como último argumento.
    const approvals = runCalls.filter((c) => /decideAdsTermsAction\([^)]*'aprobada'\)|approveAdsTermGroupAction\(/.test(c));
    expect(approvals).toHaveLength(3);
    for (const c of approvals) {
      expect(c).toMatch(/(decisionNote|approvedNote)\(/);
      expect(c).toMatch(/,true\)$/);
    }
    // La fila y el grupo distinguen revisión («Mantener»); las elegidas, aprobación.
    expect(approvals.some((c) => /\[p\.id\]/.test(c) && /decisionNote\(1,review\)/.test(c))).toBe(true);
    expect(approvals.some((c) => /approveAdsTermGroupAction\(/.test(c) && /decisionNote\([^)]*reviewGroup\(g\)\)/.test(c))).toBe(true);
    expect(approvals.some((c) => /decideAdsTermsAction\(ids,'aprobada'\)/.test(c) && /approvedNote\(ids\.length\)/.test(c))).toBe(true);
  });

  it('«Mantener» una negativa ya aplicada: «se mantiene», en singular o plural, sin copiar, pegar ni aplicar', () => {
    expect(keptNote(1)).toBe('Se mantiene la negativa.');
    expect(keptNote(3)).toBe('Se mantienen las 3 negativas.');
    for (const n of [1, 3]) {
      expect(decisionNote(n, true)).toBe(keptNote(n));
      expect(decisionNote(n, false)).toBe(approvedNote(n));
      expect(keptNote(n)).not.toMatch(/[Pp]eg|[Cc]ópi|[Cc]opi|Google Ads|aplicar|aprobad/);
    }
    // El texto del servidor (lib/ads/terms.ts) manda copiar: con «own» nunca llega a la pantalla.
    expect(okFlash(SERVER, decisionNote(1, true), true)).toBe('Se mantiene la negativa.');
  });

  it('el grupo de revisión dice «se mantienen», no «aprobadas sin aplicar»; los demás grupos, igual que antes', () => {
    const v = makeView();
    const [gratis, juez, revisar] = v.groups;
    expect(reviewGroup(revisar)).toBe(true);
    expect(reviewGroup(gratis)).toBe(false);
    expect(reviewGroup(juez)).toBe(false);
    // Sin pendientes no es grupo de revisión (no hay nada que aprobar).
    expect(reviewGroup({ proposals: revisar.proposals.map((p) => ({ ...p, decision: 'aprobada' })) })).toBe(false);
    expect(decisionNote(2, reviewGroup(revisar))).toBe('Se mantienen las 2 negativas.');
    expect(decisionNote(2, reviewGroup(gratis))).toBe(approvedNote(2));
  });

  it('simulación: con selección o sin ella, la pantalla no invita a pegar', () => {
    const html = render(makeView({ simulated: true }), true);
    expect(html).not.toMatch(/pega a mano|pégala|Pégalo|Usa la|Cópialas/);
  });
});
