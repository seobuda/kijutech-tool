// Google Ads · lote 4A de la revisión del 29 nov (docs/ads/REVISION-FABLE-29NOV.md §3.2-3.4 y G4): funciones puras de
// presentación de Hoy (U6), la tarjeta (U8), Cartera (U9, U12), el resumen semanal por cuenta (P3) y el enlace a Google
// Ads (G4, aún sin verificar). Sin base de datos.
import { describe, expect, it } from 'vitest';
import { activeFilters, coverageLine, dataFreshness, EMPTY_FILTER, ESPERA_BANDS, filterPortfolio, HACER_BANDS, hoyTabCounts, normalizeSearch, responseDestination, technicalAccountCount, RESPONSE_OPTIONS, TODAY_ORDER, todayCounts, todayHeadline, weekSummaryRows, whenEs } from '@/lib/ads/hoy-cartera';
import { adsDeepLink, customerIdLabel, DEEP_LINK_VERIFIED } from '@/lib/ads/links';
import { weeklyLines, type WeekAccount } from '@/lib/ads/revision-rules';

const L = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
const view = (o: Partial<Record<'urgent' | 'overdue' | 'decisions' | 'fyi' | 'below' | 'lots' | 'waiting' | 'following', number>>) => ({
  urgent: L(o.urgent ?? 0),
  overdue: L(o.overdue ?? 0),
  decide: { decisions: L(o.decisions ?? 0), fyi: L(o.fyi ?? 0), below: L(o.below ?? 0) },
  lots: L(o.lots ?? 0),
  waiting: L(o.waiting ?? 0),
  following: L(o.following ?? 0)
});

describe('U6: Hoy en treinta segundos', () => {
  it('el orden de las bandas es Urgente → Vencido → Por decidir → Tareas → Lotes → Esperando → Seguimiento', () => {
    expect([...TODAY_ORDER]).toEqual(['urgente', 'vencido', 'por_decidir', 'tareas', 'lotes', 'esperando', 'seguimiento']);
  });
  it('cuenta cada banda (Por decidir suma decisiones, «para que lo sepas» y lo de menor prioridad)', () => {
    const c = todayCounts(view({ urgent: 2, overdue: 1, decisions: 5, fyi: 3, below: 4, lots: 1, waiting: 2, following: 6 }), 3);
    expect(c).toEqual({ urgente: 2, vencido: 1, por_decidir: 12, tareas: 3, lotes: 1, esperando: 2, seguimiento: 6 });
  });
  it('con urgentes, la línea lo dice primero y en rojo; las bandas van en orden y sin «seguimiento»', () => {
    const h = todayHeadline(todayCounts(view({ urgent: 2, waiting: 1, decisions: 1, following: 3 }), 0));
    expect(h.tone).toBe('danger');
    expect(h.text).toMatch(/^2 urgentes/);
    expect(h.bands.map((b) => b.band)).toEqual(['urgente', 'por_decidir', 'esperando']);
    expect(h.bands[0].label).toBe('2 urgentes');
  });
  it('sin urgentes pero con cosas por decidir: aviso amable; sin nada: verde', () => {
    const a = todayHeadline(todayCounts(view({ overdue: 1 }), 1));
    expect(a.tone).toBe('warning');
    expect(a.bands.map((b) => b.label)).toEqual(['1 vencido', '1 tarea por aprobar']);
    const b = todayHeadline(todayCounts(view({ following: 2 }), 0));
    expect(b.tone).toBe('success');
    expect(b.bands).toEqual([]);
  });
  it('cero frente a sin dato: sin evaluación o con cuentas sin comprobar, «nada pendiente» nunca es verde', () => {
    const empty = todayCounts(view({}), 0);
    const blind = todayHeadline(empty, { checked: 20, total: 25, evaluated: true });
    expect(blind.tone).toBe('warning');
    expect(blind.text).toBe('Sin hallazgos en las 20 cuentas comprobadas; 5 no se pudieron comprobar.');
    const notEval = todayHeadline(empty, { checked: 25, total: 25, evaluated: false });
    expect(notEval.tone).toBe('warning');
    expect(notEval.text).toMatch(/aún no se han evaluado/);
    expect(todayHeadline(empty, { checked: 0, total: 3, evaluated: true }).tone).toBe('warning');
    expect(todayHeadline(empty, { checked: 25, total: 25, evaluated: true }).tone).toBe('success');
    expect(todayHeadline(todayCounts(view({ decisions: 1 }), 0), { checked: 2, total: 3, evaluated: true }).text).toMatch(/^Nada urgente en las 2 cuentas comprobadas/);
  });
  it('solo «esperando a terceros» no es algo por decidir: tono verde', () => {
    expect(todayHeadline(todayCounts(view({ waiting: 2 }), 0)).tone).toBe('success');
  });
  // B1 (Fable, tanda 4): con «Solo lo mío» la vista está filtrada; que no haya nada tuyo no dice nada de los demás.
  it('B1: con «Solo lo mío» y nada tuyo, nunca verde ni «todas las cuentas»', () => {
    const empty = todayCounts(view({}), 0);
    const h = todayHeadline(empty, { checked: 25, total: 25, evaluated: true, mine: true });
    expect(h.tone).not.toBe('success');
    expect(h.text).not.toMatch(/todas las cuentas/);
    expect(h.text).toBe('Nada tuyo pendiente hoy. Estás viendo solo lo tuyo: puede haber hallazgos de otras personas.');
  });
  it('B1: con «Solo lo mío», los textos hablan de lo tuyo (urgentes y resto)', () => {
    expect(todayHeadline(todayCounts(view({ urgent: 1 }), 0), { checked: 25, total: 25, evaluated: true, mine: true }).text).toBe('1 urgente tuyo: empieza por ahí.');
    expect(todayHeadline(todayCounts(view({ urgent: 3 }), 0), { checked: 25, total: 25, evaluated: true, mine: true }).text).toBe('3 urgentes tuyos: empieza por ahí.');
    const rest = todayHeadline(todayCounts(view({ waiting: 1 }), 0), { checked: 25, total: 25, evaluated: true, mine: true });
    expect(rest.text).toMatch(/^Nada urgente tuyo\./);
    expect(rest.tone).toBe('warning');
  });
  it('B1: la página no cuenta las tareas por aprobar (de todos) con «Solo lo mío»: con 0 no hay ficha de tareas', () => {
    const h = todayHeadline(todayCounts(view({ decisions: 1 }), 0), { checked: 25, total: 25, evaluated: true, mine: true });
    expect(h.bands.map((b) => b.band)).toEqual(['por_decidir']);
  });
  // B2: lo vencido no «puede esperar», y el verde no afirma «todas comprobadas» con reglas ciegas.
  it('B2: con vencidos y sin urgentes, la frase manda empezar por lo vencido', () => {
    const h = todayHeadline(todayCounts(view({ overdue: 2, decisions: 1 }), 0));
    expect(h.text).not.toMatch(/puede esperar/);
    expect(h.text).toBe('Nada urgente. Empieza por lo vencido (2).');
    expect(todayHeadline(todayCounts(view({ overdue: 1 }), 0), { checked: 25, total: 25, evaluated: true, mine: true }).text).toMatch(/Empieza por lo vencido \(1\)/);
    expect(todayHeadline(todayCounts(view({ decisions: 1 }), 0)).text).toBe('Nada urgente.'); // tanda 2: sin relleno
  });
  it('B2: con reglas «no comprobado» en alguna cuenta, no dice «todas las cuentas comprobadas»', () => {
    const empty = todayCounts(view({}), 0);
    const two = todayHeadline(empty, { checked: 25, total: 25, evaluated: true, blindRules: 2 });
    expect(two.text).not.toMatch(/todas las cuentas comprobadas/);
    expect(two.text).toBe('Nada pendiente hoy. En 2 cuentas alguna regla quedó sin comprobar (mira «ver cuáles no»).');
    expect(todayHeadline(empty, { checked: 25, total: 25, evaluated: true, blindRules: 1 }).text).toMatch(/En 1 cuenta alguna regla/);
    expect(todayHeadline(empty, { checked: 25, total: 25, evaluated: true, blindRules: 0 }).text).toBe('Nada pendiente hoy: todas las cuentas comprobadas y sin hallazgos.');
  });
  it('línea de cobertura con la hora de evaluación (o «aún sin evaluar»)', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    expect(coverageLine({ checked: 23, total: 25 }, '2026-11-29T08:12:00Z', now)).toBe('23 de 25 cuentas comprobadas · evaluado hoy 09:12');
    expect(coverageLine({ checked: 1, total: 1 }, null, now)).toBe('1 de 1 cuenta comprobada · aún sin evaluar');
  });
  it('fechas para la gestora: hoy, ayer o el día', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    expect(whenEs('2026-11-29T05:30:00Z', now)).toBe('hoy 06:30');
    expect(whenEs('2026-11-28T05:30:00Z', now)).toBe('ayer 06:30');
    expect(whenEs('2026-11-20T05:30:00Z', now)).toMatch(/^20 nov\.? 06:30$/);
  });
});

describe('Piloto PA-PRES-01: recuentos de las pestañas de vista de Hoy (CA2)', () => {
  const L = (n: number) => ({ length: n });
  const view = { urgent: L(2), overdue: L(1), decide: { decisions: L(5), fyi: L(3), below: L(6) }, lots: L(3), waiting: L(4), following: L(2) };
  it('cada recuento es la suma de las bandas de su vista, y entre las dos vistas están todas las bandas', () => {
    const c = todayCounts(view, 2);
    expect(hoyTabCounts(c)).toEqual({ hacer: 2 + 1 + 14 + 2 + 3, espera: 4 + 2, tecnico: 0 });
    expect([...HACER_BANDS, ...ESPERA_BANDS].sort()).toEqual([...TODAY_ORDER].sort());
  });
  it('con «Solo lo mío» las tareas no cuentan, aunque lleguen en los recuentos', () => {
    expect(hoyTabCounts(todayCounts(view, 2), { mine: true }).hacer).toBe(2 + 1 + 14 + 3);
    expect(hoyTabCounts(todayCounts(view, 0), { mine: true }).hacer).toBe(2 + 1 + 14 + 3);
  });
  it('sin permiso de aprobar, las tareas siguen contando: la banda se pinta («esperando aprobación»)', () => {
    const c = todayCounts(view, 3);
    expect(hoyTabCounts(c).hacer - hoyTabCounts(todayCounts(view, 0)).hacer).toBe(3);
  });
  it('técnico: el número de cuentas con la descarga caída que se le pase', () => {
    expect(hoyTabCounts(todayCounts(view, 0), { technical: 2 }).tecnico).toBe(2);
    const empty = { urgent: L(0), overdue: L(0), decide: { decisions: L(0), fyi: L(0), below: L(0) }, lots: L(0), waiting: L(0), following: L(0) };
    expect(hoyTabCounts(todayCounts(empty, 0))).toEqual({ hacer: 0, espera: 0, tecnico: 0 });
  });
});

describe('Piloto (supervisión F1 y F3): a dónde va un hallazgo respondido y cuentas sin vigilar', () => {
  it('«el cliente lo quiere» y «no es un problema» lo descartan; el resto lo deja en «En espera»', () => {
    for (const o of RESPONSE_OPTIONS) expect(responseDestination(o.key), o.key).toBe(o.key === 'cliente_lo_quiere' || o.key === 'no_es_problema' ? 'descartado' : 'espera');
  });
  it('técnico cuenta cuentas distintas, no hallazgos, y es el número de la pestaña (CA2)', () => {
    const tech = [{ id: 'a', accountId: 'c1' }, { id: 'b', accountId: 'c1' }, { id: 'c', accountId: 'c2' }, { id: 'd', accountId: null }];
    expect(technicalAccountCount(tech)).toBe(3);
    expect(technicalAccountCount([])).toBe(0);
    const L = (n: number) => ({ length: n });
    const empty = { urgent: L(0), overdue: L(0), decide: { decisions: L(0), fyi: L(0), below: L(0) }, lots: L(0), waiting: L(0), following: L(0) };
    expect(hoyTabCounts(todayCounts(empty, 0), { technical: technicalAccountCount(tech) }).tecnico).toBe(3);
  });
});

describe('U12: de cuándo son los datos', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  it('día completo más reciente, última descarga y cuántas cuentas van por detrás', () => {
    const f = dataFreshness({ lastComplete: ['2026-11-28', '2026-11-28', '2026-11-26', null], lastDownloads: ['2026-11-29T05:30:00Z', '2026-11-29T05:20:00Z', null] }, now);
    expect(f.completeUntil).toBe('2026-11-28');
    expect(f.behind).toBe(2);
    expect(f.lastDownload).toBe('2026-11-29T05:30:00Z');
    expect(f.text).toMatch(/^Datos completos hasta el 28 nov\.? · última descarga hoy 06:30 · 2 cuentas van más atrasadas$/);
  });
  it('sin ningún día completo ni descarga no inventa fechas', () => {
    const f = dataFreshness({ lastComplete: [null, null], lastDownloads: [null] }, now);
    expect(f.completeUntil).toBeNull();
    expect(f.lastDownload).toBeNull();
    expect(f.text).toBe('Aún no hay ningún día completo descargado · sin ninguna descarga correcta');
  });
  it('todas al día: sin coletilla de atrasadas', () => {
    expect(dataFreshness({ lastComplete: ['2026-11-28'], lastDownloads: ['2026-11-29T05:30:00Z'] }, now).text).not.toMatch(/atrasada/);
  });
});

describe('U8: tres respuestas a la vista y el resto en «Otra respuesta»', () => {
  it('las tres primeras son «Ya está arreglado», «Lo arreglo yo» y «Esperando al cliente…»', () => {
    expect(RESPONSE_OPTIONS.filter((o) => o.primary).map((o) => [o.key, o.label])).toEqual([
      ['hecho', 'Ya está arreglado'],
      ['lo_hago_yo', 'Lo arreglo yo'],
      ['esperando_cliente', 'Esperando al cliente…']
    ]);
  });
  it('están las ocho respuestas del motor, una vez cada una, y todas con su explicación', () => {
    const keys = RESPONSE_OPTIONS.map((o) => o.key);
    expect(new Set(keys).size).toBe(8);
    expect([...keys].sort()).toEqual(['cliente_lo_quiere', 'encargar', 'esperando_cliente', 'hecho', 'lo_hago_yo', 'no_es_problema', 'posponer', 'ya_lo_sabia']);
    for (const o of RESPONSE_OPTIONS) expect(o.hint.length).toBeGreaterThan(20);
  });
  // B3: las explicaciones dicen lo que hace el motor (finding-rules.ts: 2 días en seguimiento; encargar = tarea en ClickUp).
  it('B3: «Ya está arreglado» y «Lo arreglo yo» dicen el plazo de 2 días y que vuelve como vencido', () => {
    const hint = (k: string) => RESPONSE_OPTIONS.find((o) => o.key === k)!.hint;
    for (const k of ['hecho', 'lo_hago_yo']) {
      expect(hint(k)).toMatch(/2 días/);
      expect(hint(k)).toMatch(/vencido/);
    }
  });
  it('B3: «encargar» se llama «Crear tarea…», va al equipo en ClickUp y no al cliente; la clave no cambia', () => {
    const o = RESPONSE_OPTIONS.find((x) => x.key === 'encargar')!;
    expect(o.label).toBe('Crear tarea…');
    expect(o.hint).toMatch(/ClickUp/);
    expect(o.hint).toMatch(/equipo/);
    expect(o.hint).not.toMatch(/encargo para el cliente/);
    expect(o.hint).toMatch(/7 días/);
    expect(RESPONSE_OPTIONS.some((x) => x.label === 'Encargar')).toBe(false);
  });
});

describe('U9: buscar y filtrar en Cartera', () => {
  const rows = [
    { name: 'Clínica Dental Norte', customerIdLabel: '123-456-7890', clientName: 'Clínica Norte SL', level: 'A', checked: true, urgentFindings: 1, reviewOverdue: false },
    { name: 'Fontanería Pérez', customerIdLabel: '222-333-4444', clientName: null, level: 'B', checked: false, urgentFindings: 0, reviewOverdue: true },
    { name: 'Abogados Ruiz', customerIdLabel: '555-666-7777', clientName: 'Ruiz y asociados', level: 'C', checked: true, urgentFindings: 0, reviewOverdue: false },
    { name: 'Sin nivel', customerIdLabel: '888-999-0000', clientName: null, level: null, checked: true, urgentFindings: 2, reviewOverdue: true }
  ];
  const names = (f: Partial<typeof EMPTY_FILTER>) => filterPortfolio(rows, { ...EMPTY_FILTER, ...f }).map((r) => r.name);
  it('sin filtros, todas', () => expect(names({})).toHaveLength(4));
  it('busca sin tildes ni mayúsculas en cuenta y cliente', () => {
    expect(normalizeSearch('  Fontanería ')).toBe('fontaneria');
    expect(names({ q: 'fontaneria' })).toEqual(['Fontanería Pérez']);
    expect(names({ q: 'ASOCIADOS' })).toEqual(['Abogados Ruiz']);
    expect(names({ q: 'clinica' })).toEqual(['Clínica Dental Norte']);
  });
  it('busca por número con o sin guiones', () => {
    expect(names({ q: '1234567890' })).toEqual(['Clínica Dental Norte']);
    expect(names({ q: '222-333' })).toEqual(['Fontanería Pérez']);
  });
  it('filtros rápidos combinados con «y» y niveles con «o»', () => {
    expect(names({ urgent: true })).toEqual(['Clínica Dental Norte', 'Sin nivel']);
    expect(names({ reviewOverdue: true })).toEqual(['Fontanería Pérez', 'Sin nivel']);
    expect(names({ unchecked: true })).toEqual(['Fontanería Pérez']);
    expect(names({ levels: ['A', 'C'] })).toEqual(['Clínica Dental Norte', 'Abogados Ruiz']);
    expect(names({ urgent: true, reviewOverdue: true })).toEqual(['Sin nivel']);
    expect(names({ q: 'zzz' })).toEqual([]);
  });
  it('cuenta los filtros activos (para «Quitar filtros»)', () => {
    expect(activeFilters(EMPTY_FILTER)).toBe(0);
    expect(activeFilters({ ...EMPTY_FILTER, q: ' x ', urgent: true, levels: ['A', 'B'] })).toBe(4);
  });
});

describe('P3: el resumen semanal no casa cuentas por prefijo del nombre', () => {
  const base: WeekAccount = { name: 'Clínica', currency: 'EUR', cost: 100, conversions: 5, prevConversions: 5, changes: { agencia: 0, cliente: 0, google: 0 }, openFindings: 0, urgent: 0, overduePendings: 0, churn: 'verde' };
  it('dos cuentas con el mismo prefijo (o el mismo nombre) llevan cada una su texto', () => {
    const accounts = [
      { ...base, accountId: 'a', name: 'Clínica', urgent: 1 },
      { ...base, accountId: 'b', name: 'Clínica: Norte', changes: { agencia: 0, cliente: 2, google: 0 } },
      { ...base, accountId: 'c', name: 'Clínica', overduePendings: 1 },
      { ...base, accountId: 'd', name: 'Tranquila' }
    ];
    const w = weekSummaryRows(accounts);
    expect(w.quiet).toBe(1);
    expect(w.rows.map((r) => r.accountId)).toEqual(['a', 'b', 'c']);
    expect(w.rows[0].text).toMatch(/1 urgente/);
    expect(w.rows[0].text).not.toMatch(/cliente/);
    expect(w.rows[1].text).toMatch(/2 del cliente/);
    expect(w.rows[1].text).not.toMatch(/urgente/);
    expect(w.rows[2].text).toMatch(/petición/);
  });
  it('las líneas del informe de Operaciones no cambian', () => {
    const w = weeklyLines([{ ...base, urgent: 1 }, base]);
    expect(w.quiet).toBe(1);
    expect(w.lines).toHaveLength(1);
    expect(w.lines[0]).toMatch(/^Clínica: .*1 urgente\(s\)$/);
  });
  it('riesgo de baja por cuenta', () => {
    const w = weekSummaryRows([{ ...base, accountId: 'x', churn: 'ambar' }, { ...base, accountId: 'y' }]);
    expect(w.risky).toEqual([{ accountId: 'x', name: 'Clínica' }]);
  });
});

describe('G4: enlace a Google Ads (sin verificar con una sesión real)', () => {
  it('mientras no se verifique, degrada: URL genérica, sin parámetros inventados y con el número para comprobar', () => {
    expect(DEEP_LINK_VERIFIED).toBe(false);
    const l = adsDeepLink({ customerId: '1234567890', campaignNativeId: '987', view: 'campanas' });
    expect(l.deep).toBe(false);
    expect(l.checkAccount).toBe('123-456-7890');
    expect(l.url).toBe('https://ads.google.com/aw/campaigns');
    expect(l.url).not.toMatch(/[?&](ocid|__c|__u|__e|campaignId)=/);
  });
  it('cada vista a su pantalla y sin cuenta no hay número', () => {
    expect(adsDeepLink({ customerId: '1234567890', view: 'negativas' }).url).toBe('https://ads.google.com/aw/keywords/negative');
    expect(adsDeepLink({ customerId: '1234567890', view: 'historial' }).url).toBe('https://ads.google.com/aw/changehistory');
    expect(adsDeepLink({ customerId: '1234567890' }).url).toBe('https://ads.google.com/aw/overview');
    expect(adsDeepLink({ customerId: null }).checkAccount).toBeNull();
  });
  it('número de cuenta con guiones', () => {
    expect(customerIdLabel('1234567890')).toBe('123-456-7890');
    expect(customerIdLabel('123-456-7890')).toBe('123-456-7890');
    expect(customerIdLabel('')).toBeNull();
  });
});
