// SEO · Metodología como columna vertebral del proyecto (13 dic 2026, docs/seo/DISENO-PANEL-METODOLOGIA-2026-12-13.md):
// las 7 fases con los datos de ahora, la fase actual, «Ahora» por prioridad (≤ 3 líneas, ≤ 14 palabras, siempre con
// enlace o botón) y la navegación de 6 pestañas sin cambiar rutas. También el Resumen sin texto de relleno.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Facts } from '@/lib/seo/arranque/rules';
import { countableProperties, monthsWithData } from '@/lib/seo/vivo/month-rules';
import { evaluatePhases, nowLines, PHASE_KEYS, phaseProgress, type PhaseExtras } from '@/lib/seo/metodologia/rules';

const facts: Facts = {
  web: { url: 'https://cliente.com' },
  gsc: 'con_datos',
  monthlyHours: 10,
  analytics: true,
  isLocal: false,
  ficha: false,
  accesoWeb: true,
  dataforseo: true,
  budgetOk: true,
  wordpress: 'falta',
  gohighlevel: 'falta',
  crawl: 'reciente',
  crawlError: null,
  negocio: { propuesto: true, confirmado: true },
  competidores: { confirmados: 4, propuestos: 0 },
  volumenes: 20,
  temas: 12,
  planMaestro: 'ninguno',
  skipped: []
};
const extras: PhaseExtras = { plan: 'aprobado', cycle: 'activo', briefs: 2, positionsMeasured: true };
const st = (f: Facts, x: PhaseExtras = extras) => Object.fromEntries(evaluatePhases(f, x).map((r) => [r.key, r.status]));
const base = '/dashboard/projects/p1';
const now = (f: Facts, x: PhaseExtras = extras, more: Partial<{ started: boolean; criticos: number; mesPropuestas: number; mesHoras: number }> = {}) =>
  nowLines({ facts: f, phases: evaluatePhases(f, x), started: true, criticos: 0, mesPropuestas: 0, mesHoras: 0, base, ...more });

describe('metodología: siete fases', () => {
  it('un proyecto completo tiene las 7 fases hechas y ninguna actual', () => {
    const rows = evaluatePhases(facts, extras);
    expect(rows.map((r) => r.key)).toEqual([...PHASE_KEYS]);
    expect(rows.every((r) => r.status === 'hecho')).toBe(true);
    expect(phaseProgress(rows)).toMatchObject({ done: 7, index: null, current: null });
  });

  it('proyecto recién creado: todo pendiente y la fase actual es la 1', () => {
    const fresh: Facts = { ...facts, gsc: 'sin_asignar', crawl: 'nunca', negocio: { propuesto: false, confirmado: false }, competidores: { confirmados: 0, propuestos: 0 }, volumenes: 0, temas: 0 };
    const x: PhaseExtras = { plan: 'ninguno', cycle: 'ninguno', briefs: 0, positionsMeasured: false };
    const s = st(fresh, x);
    expect(s).toMatchObject({ negocio: 'pendiente', palabras: 'pendiente', web: 'pendiente', datos: 'bloqueado', plan: 'pendiente', contenido: 'pendiente' });
    expect(phaseProgress(evaluatePhases(fresh, x)).index).toBe(0);
  });

  it('«te toca» en lo que espera a una persona: negocio propuesto, competidores, plan en sombra, estrategia propuesta', () => {
    expect(st({ ...facts, negocio: { propuesto: true, confirmado: false } }).negocio).toBe('te_toca');
    expect(st({ ...facts, competidores: { confirmados: 1, propuestos: 4 } }).competencia).toBe('te_toca');
    expect(st(facts, { ...extras, plan: 'sombra' }).plan).toBe('te_toca');
    expect(st(facts, { ...extras, cycle: 'propuesto' }).contenido).toBe('te_toca');
  });

  it('sin web: la fase Web cuenta como resuelta («sin web») y no bloquea el avance', () => {
    const rows = evaluatePhases({ ...facts, web: { url: null } }, extras);
    expect(rows.find((r) => r.key === 'web')?.status).toBe('sin_web');
    expect(phaseProgress(rows).index).toBeNull();
  });

  it('«Seguir sin web» de verdad: sin web, sin Search Console y lo saltado cuenta como resuelto (sin rojo eterno)', () => {
    const f: Facts = { ...facts, web: { url: null }, gsc: 'sin_asignar', crawl: 'nunca', skipped: ['conn:web', 'conn:search_console', 'stage:web', 'stage:datos'] };
    const s = st(f);
    expect(s.web).toBe('sin_web');
    expect(s.datos).toBe('sin_datos');
    expect(st({ ...f, skipped: [] }).datos).toBe('bloqueado');
    expect(st({ ...facts, competidores: { confirmados: 1, propuestos: 0 }, skipped: ['stage:mercado'] }).competencia).toBe('sin_datos');
    expect(st({ ...facts, crawl: 'error', skipped: ['stage:web'] }).web).toBe('sin_datos');
  });

  it('palabras: con Search Console descargando no se da por hecha (no retrocede luego)', () => {
    expect(st({ ...facts, gsc: 'sin_descargar', temas: 0, volumenes: 30 }).palabras).toBe('en_curso');
  });

  it('Search Console: bloqueado sin asignar, en curso descargando y «sin datos suficientes» con poco historial', () => {
    expect(st({ ...facts, gsc: 'sin_asignar' }).datos).toBe('bloqueado');
    expect(st({ ...facts, gsc: 'sin_descargar' }).datos).toBe('en_curso');
    expect(st({ ...facts, gsc: 'propiedad_nueva' }).datos).toBe('sin_datos');
    expect(st(facts, { ...extras, positionsMeasured: false }).datos).toBe('en_curso');
  });

  it('palabras: sin historial de Search Console basta la demanda con volumen', () => {
    expect(st({ ...facts, gsc: 'propiedad_nueva', temas: 0, volumenes: 30 }).palabras).toBe('hecho');
    expect(st({ ...facts, temas: 0, volumenes: 30 }).palabras).toBe('en_curso');
  });

  it('competencia sin DataForSEO y sin propuestos: bloqueada', () => {
    expect(st({ ...facts, dataforseo: false, competidores: { confirmados: 0, propuestos: 0 } }).competencia).toBe('bloqueado');
  });
});

describe('metodología: «Ahora»', () => {
  it('sin analizar va primero, con botón (no enlace)', () => {
    const f: Facts = { ...facts, gsc: 'sin_asignar', crawl: 'nunca', negocio: { propuesto: false, confirmado: false }, competidores: { confirmados: 0, propuestos: 0 }, volumenes: 0, temas: 0 };
    const l = now(f, { plan: 'ninguno', cycle: 'ninguno', briefs: 0, positionsMeasured: false }, { started: false });
    expect(l[0]).toMatchObject({ key: 'empezar', action: 'empezar' });
  });

  it('con fases hechas nunca dice «sin analizar», aunque no conste el análisis inicial (SEO v2)', () => {
    const l = now(facts, { ...extras, plan: 'sombra' }, { started: false });
    expect(l.map((x) => x.key)).toEqual(['fase:plan']);
  });

  it('la estrategia no espera al rumbo del año: objetivo → propuesta → aprobar, y en marcha es hecha', () => {
    const fila = (x: Partial<PhaseExtras>) => evaluatePhases(facts, { ...extras, plan: 'ninguno', briefs: 0, ...x }).find((r) => r.key === 'contenido');
    expect(fila({ cycle: 'ninguno' })).toMatchObject({ status: 'pendiente', note: 'Pon el objetivo y propón la estrategia' });
    expect(fila({ cycle: 'propuesto' })).toMatchObject({ status: 'te_toca', note: 'Decide la estrategia propuesta' });
    expect(fila({ cycle: 'activo' })).toMatchObject({ status: 'hecho', note: 'Estrategia en marcha' });
  });

  it('un mes con 0 impresiones es «sin datos», no cero visitas (SEO v2)', () => {
    const m = monthsWithData([{ month: '2026-10', clicks: 0, impressions: 0 }, { month: '2026-11', clicks: 0, impressions: 40 }, { month: '2026-12', clicks: 230, impressions: 900 }]);
    expect(m.map((x) => x.month)).toEqual(['2026-11', '2026-12']);
    expect(countableProperties([{ kind: 'prefijo' }, { kind: 'dominio' }])).toEqual([{ kind: 'dominio' }]);
    expect(countableProperties([{ kind: 'prefijo' }, { kind: 'prefijo' }])).toHaveLength(2);
  });

  it('orden: conexiones que bloquean → fases que te tocan → graves → propuestas del mes; como mucho 3', () => {
    const f: Facts = { ...facts, gsc: 'sin_asignar', negocio: { propuesto: true, confirmado: false } };
    const l = now(f, { ...extras, plan: 'sombra' }, { criticos: 2, mesPropuestas: 3, mesHoras: 6.5 });
    expect(l.map((x) => x.key)).toEqual(['conn:search_console', 'fase:negocio', 'fase:plan']);
    const l2 = now(facts, extras, { criticos: 2, mesPropuestas: 3, mesHoras: 6.5 });
    expect(l2.map((x) => x.key)).toEqual(['criticos', 'mes']);
    expect(l2[1].text).toBe('3 propuestas este mes · 6,5 h');
  });

  it('nada pendiente: una sola línea sin enlace', () => {
    expect(now(facts)).toEqual([{ key: 'nada', text: 'Nada pendiente', tone: 'info' }]);
  });

  it('«Nada pendiente» solo con las 7 fases resueltas: si falta la estrategia, el rumbo o algo está en marcha, lo dice (auditoría UX A1)', () => {
    const l = now(facts, { ...extras, plan: 'ninguno', cycle: 'ninguno', briefs: 0 });
    expect(l).toEqual([{ key: 'fase:contenido', text: 'Pon el objetivo y propón la estrategia', tone: 'accion', href: `${base}/estrategia` }]);
    expect(now(facts, { ...extras, plan: 'ninguno' })).toEqual([{ key: 'fase:plan', text: 'Pide el rumbo del año', tone: 'accion', href: `${base}/servicio` }]);
    const l2 = now({ ...facts, crawl: 'en_curso' });
    expect(l2[0]).toMatchObject({ key: 'fase:web', tone: 'info', text: 'En marcha: Rastreando la web' });
    // Sin Search Console no se repite: ya lo dice la conexión que falta.
    expect(now({ ...facts, gsc: 'sin_asignar' }).map((x) => x.key)).toEqual(['conn:search_console']);
  });

  it('Search Console sin permiso lleva a la ficha del cliente (Webs y cuentas), no a Editar proyecto', () => {
    const f: Facts = { ...facts, gsc: 'error' };
    const con = nowLines({ facts: f, phases: evaluatePhases(f, extras), started: true, criticos: 0, mesPropuestas: 0, mesHoras: 0, base, clientBase: '/dashboard/clientes/c1' });
    expect(con).toEqual([{ key: 'conn:search_console', text: 'Search Console sin permiso', tone: 'accion', href: '/dashboard/clientes/c1?tab=webs' }]);
    // Proyecto sin cliente: no hay ficha a la que ir.
    expect(now(f)[0]).toMatchObject({ key: 'conn:search_console', text: 'Search Console sin permiso', href: `${base}/edit` });
    // Si falta asignarlo, sigue siendo el alcance del proyecto.
    expect(now({ ...facts, gsc: 'sin_asignar' })[0]).toMatchObject({ text: 'Falta: Search Console', href: `${base}/edit` });
  });

  it('cada línea con enlace o botón y como mucho 14 palabras (presupuesto de contenido-interfaz)', () => {
    const cases: Facts[] = [
      { ...facts, web: { url: null }, gsc: 'error', monthlyHours: null },
      { ...facts, negocio: { propuesto: true, confirmado: false }, competidores: { confirmados: 0, propuestos: 12 } }
    ];
    for (const f of cases)
      for (const l of [...now(f, { ...extras, plan: 'propuesto', cycle: 'propuesto' }, { criticos: 120, mesPropuestas: 14, mesHoras: 33.25 }), ...now(f, extras, { started: false })]) {
        expect(Boolean(l.href || l.action), l.key).toBe(true);
        expect(l.text.split(/\s+/).length, l.text).toBeLessThanOrEqual(14);
      }
  });
});

const P = join('app', '(dashboard)', 'dashboard', 'projects', '[projectId]');

describe('proyecto SEO: navegación y Resumen', () => {
  const nav = readFileSync(join(P, 'seo-nav.tsx'), 'utf8');

  it('9 pestañas; toda sección con página figura en la navegación; ningún grupo enseña más de 5 apartados', () => {
    const groups = [...nav.matchAll(/\{ key: '([a-z]+)', label: '[^']+', icon: /g)].map((m) => m[1]);
    expect(groups).toEqual(['resumen', 'estrategia', 'tareas', 'contenidos', 'articulos', 'posiciones', 'salud', 'local', 'autoridad']);
    const sections = [...nav.matchAll(/^\s+([a-z]+): \{ group: '([a-z]+)'(.*)$/gm)].map((m) => ({ key: m[1], group: m[2], oculta: m[3].includes('oculta: true') }));
    const folders = readdirSync(P, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(P, d.name, 'page.tsx')) && !['seo', 'edit'].includes(d.name))
      .map((d) => d.name);
    for (const f of folders) expect(sections.map((s) => s.key), f).toContain(f);
    // «Estrategia» lleva cinco por diseño (docs/seo/ESTRATEGIA-ESPECIFICACION.md §4); las demás, cuatro como mucho.
    for (const g of groups) expect(sections.filter((s) => s.group === g && !s.oculta).length, g).toBeLessThanOrEqual(g === 'estrategia' ? 5 : 4);
    expect(sections.filter((s) => s.oculta).map((s) => s.key)).toEqual(['rumbo']);
    expect(nav).toContain('/edit');
  });

  it('el Resumen: sin párrafo de cabecera, sin tamaños fijos, sin mayúsculas decorativas ni emojis; tira, «Ahora» y fases', () => {
    const src = readFileSync(join(P, 'resumen', 'page.tsx'), 'utf8');
    expect(src).not.toMatch(/description=/);
    expect(src).not.toMatch(/text-\[/);
    expect(src).not.toMatch(/uppercase/);
    expect(src).not.toMatch(/\p{Extended_Pictographic}/u);
    const order = ['<FigureStrip', '<Ahora', '<MetodologiaPanel', '<PhaseCard'].map((t) => src.indexOf(t));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('el SEO no importa piezas de Ads ni de Web (barreras de arquitectura)', () => {
    for (const f of [join(P, 'resumen', 'page.tsx'), join(P, 'resumen', 'ahora.tsx'), join(P, 'metodologia-panel.tsx'), join(P, '_ui', 'cifras.tsx'), 'lib/seo/metodologia/rules.ts', 'lib/seo/metodologia/view.ts']) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/from '@\/lib\/(ads|web)\//);
      expect(src, f).not.toMatch(/dashboard\/ads/);
    }
  });
});

describe('proyecto sin web: brief de la web demo (por código, sin IA)', () => {
  it('junta negocio, una página por servicio con la zona, búsquedas y competidores, con topes', async () => {
    const { buildDemoBrief } = await import('@/lib/seo/metodologia/rules');
    const b = buildDemoBrief({
      name: 'Fisio Ruiz',
      negocio: 'Fisioterapia deportiva',
      servicios: ['Fisioterapia', 'Punción seca'],
      zona: 'Sabadell',
      publico: null,
      telefono: '+34 600 000 000',
      competidores: [{ name: 'FisioCentro', domain: 'fisiocentro.es' }],
      busquedas: Array.from({ length: 20 }, (_, i) => ({ keyword: `fisio ${i}`, volume: 100 - i }))
    });
    expect(b).toContain('# Web demo: Fisio Ruiz');
    expect(b).toContain('- Punción seca en Sabadell: una página por servicio');
    expect(b).toContain('- FisioCentro (fisiocentro.es)');
    expect(b.match(/^- fisio \d+/gm)?.length).toBe(15);
    expect(b).not.toContain('Público');
  });
});
