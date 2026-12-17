// ADS-17-GUIA (17 dic 2026): cobertura operativa de las 54 técnicas del manual (docs/ads/OPTIMIZACION-PPC.md).
//  - El catálogo cubre exactamente las técnicas del manual, con el mismo estado, y solo cita reglas que existen en el
//    código (capacidades de Planificación y controles de la auditoría).
//  - Las técnicas prioritarias (T20, T25, T26, T27, T33, T34, T38, T41) tienen pasos concretos, regla real y seguimiento
//    de lo que la herramienta no ve.
//  - El cruce con la revisión: estados honestos (a mirar, revisada, sin comprobar, apagada, sin elemento, sin revisión,
//    en otro panel, a mano), evidencia limitada y enlazada, y excepciones (cuenta inválida, elementos rotos o ajenos).
//  - Ningún texto promete ejecutar nada ni lleva fuera de la herramienta; la preparación copiable no lleva datos del cliente.
// Datos sintéticos; sin base de datos ni Google.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EVIDENCE_MAX,
  PRIORITY_IDS,
  TECHNIQUES,
  buildGuidance,
  filterGuidance,
  guidanceCounts,
  isAccountId,
  prepText,
  targetHref,
  type GuideItem,
  type GuideTarget
} from '@/lib/ads/guidance';
import { planHref } from '@/lib/ads/vistas';

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const ACC = '00000000-0000-4000-8000-0000000000aa';
const OTHER = '00000000-0000-4000-8000-0000000000ff';

let seq = 0;
const it_ = (capability: string, over: Partial<GuideItem> = {}): GuideItem => ({
  id: `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
  capability,
  section: 'dinero',
  status: 'mal',
  kind: 'recomendacion',
  title: `Elemento ${seq}`,
  response: null,
  appliedAt: null,
  ...over
});
const row = (rows: ReturnType<typeof buildGuidance>, id: string) => {
  const r = rows.find((x) => x.id === id);
  if (!r) throw new Error(`falta ${id}`);
  return r;
};

describe('catálogo: las 54 técnicas del manual, ni una más', () => {
  const manual = read('docs', 'ads', 'OPTIMIZACION-PPC.md');
  const heads = [...manual.matchAll(/^#### (T\d{2}(?: bis)?) · /gm)].map((m) => m[1]);

  it('54 técnicas con identificador único y el mismo conjunto que el manual', () => {
    expect(TECHNIQUES).toHaveLength(54);
    const ids = TECHNIQUES.map((t) => t.id);
    expect(new Set(ids).size).toBe(54);
    expect([...ids].sort()).toEqual([...heads].sort());
  });

  it('el estado coincide con el del manual donde el manual lo dice con una palabra conocida', () => {
    const word: Record<string, string> = { implementado: 'implementado', 'solo diagnóstico': 'diagnostico', manual: 'manual', falta: 'falta' };
    let compared = 0;
    for (const t of TECHNIQUES) {
      const sec = manual.split(`#### ${t.id} · `)[1]?.split('\n####')[0] ?? '';
      const m = sec.match(/\*\*Estado:\*\* (solo diagnóstico|implementado|manual|falta)/);
      if (!m) continue;
      compared++;
      expect(t.state, t.id).toBe(word[m[1]]);
    }
    expect(compared).toBeGreaterThanOrEqual(50);
  });

  it('solo cita reglas que existen: capacidades de Planificación y controles de la auditoría', () => {
    const caps = read('lib', 'ads', 'plan-rules.ts');
    const audit = read('lib', 'ads', 'audit-rules.ts');
    for (const t of TECHNIQUES) {
      for (const c of t.caps) expect(caps, `${t.id} cita ${c}`).toContain(`'${c}':`);
      for (const a of t.audit) expect(audit, `${t.id} cita ${a}`).toContain(`'${a}'`);
    }
  });

  it('riesgo con la escala del manual, pasos, comprobación y vuelta atrás en todas', () => {
    for (const t of TECHNIQUES) {
      expect(t.risk, t.id).toMatch(/^(R[0-3]|RC)(\/(R[0-3]|RC))*$/);
      expect(t.steps.length, t.id).toBeGreaterThanOrEqual(2);
      expect(t.check.length, t.id).toBeGreaterThan(5);
      expect(t.rollback.length, t.id).toBeGreaterThan(5);
      expect(t.go.length, t.id).toBeGreaterThan(0);
    }
  });

  it('lo manual o lo que falta dice qué se hace fuera de la herramienta', () => {
    for (const t of TECHNIQUES.filter((x) => x.state === 'manual' || x.state === 'falta')) expect(t.manual, t.id).toBeTruthy();
  });

  it.each([...PRIORITY_IDS])('%s: regla real asociada, al menos 4 pasos y seguimiento de lo que la herramienta no ve', (id) => {
    const t = TECHNIQUES.find((x) => x.id === id)!;
    expect(t.caps.length + t.audit.length).toBeGreaterThan(0);
    expect(t.steps.length).toBeGreaterThanOrEqual(4);
    expect(t.manual).toBeTruthy();
  });

  it('asociaciones clave del encargo', () => {
    const by = (id: string) => TECHNIQUES.find((t) => t.id === id)!;
    expect(by('T25').caps).toEqual(expect.arrayContaining(['PUJ-11', 'CUO-06']));
    expect(by('T25').audit).toContain('marca_generico');
    expect(by('T26').caps).toContain('EST-03');
    expect(by('T27').caps).toEqual(['TER-09', 'TER-10']);
    expect(by('T33').caps).toContain('GOO-02');
    expect(by('T33').audit).toContain('pmax_redes');
    expect(by('T34').audit).toEqual(expect.arrayContaining(['ai_max', 'textos_automaticos', 'autoaplicadas']));
    expect(by('T38').caps).toEqual(expect.arrayContaining(['LAN-05', 'LAN-03', 'LAN-02', 'LAN-01']));
    expect(by('T41').caps).toEqual(expect.arrayContaining(['ANU-01', 'ANU-02', 'ANU-04', 'ANU-06', 'ANU-07']));
    expect(by('T20').go).toContain('hallazgos');
  });

  it('ningún texto promete ejecutar en Google Ads ni enlaza fuera; ninguna frase de 25 palabras o más', () => {
    for (const t of TECHNIQUES) {
      const texts = [t.name, ...t.steps, t.check, t.rollback, t.manual ?? ''];
      for (const s of texts) {
        expect(s, t.id).not.toMatch(/https?:|automáticamente|se aplica sol[oa]|ejecutar ahora|lo aplica la herramienta/i);
        for (const sentence of s.split(/[.;:]\s/)) expect((sentence.match(/[\p{L}\d%]+/gu) ?? []).length, `${t.id}: ${sentence}`).toBeLessThan(25);
      }
    }
  });
});

describe('estado real de lo construido (17 dic 2026): dónde se comprueba y qué es simulación o trabajo fuera', () => {
  const by = (id: string) => TECHNIQUES.find((t) => t.id === id)!;
  const all = (id: string) => [...by(id).steps, by(id).manual ?? ''].join(' ');
  const app = (...p: string[]) => read('app', '(dashboard)', 'dashboard', 'ads', ...p);

  it('T11 deja de ser «falta»: cohortes en Seguimiento y etapas en Embudo', () => {
    expect(by('T11').state).toBe('diagnostico');
    expect(by('T11').go).toContain('leads_embudo');
    expect(all('T11')).toContain('«Cohortes del CRM»');
  });

  it('cada técnica señala la pantalla donde se comprueba ahora', () => {
    expect(by('T04').go).toEqual(expect.arrayContaining(['revision', 'leads_guia']));
    expect(by('T10').go).toContain('leads_formularios');
    expect(by('T12').go).toContain('datos_horas');
    expect(by('T36').go).toContain('datos_campanas');
    expect(by('T39').caps).toEqual(expect.arrayContaining(['LAN-07', 'PRO-10']));
    for (const id of ['T26', 'T42', 'T48', 'T50']) expect(by(id).go, id).toContain('plan_resultados');
    expect(by('T32').go).toContain('leads_embudo');
  });

  it('los paneles que cita existen en las pantallas (sin referencias a piezas inexistentes)', () => {
    const cites: [string, string, string[]][] = [
      ['T04', '«Recorrido de la medición»', ['cuentas', '[accountId]', 'trace-view.tsx']],
      ['T19', '«Competidores en la subasta»', ['cuentas', '[accountId]', 'auctions-view.tsx']],
      ['T15', '«Ensayar un cambio»', ['cuentas', '[accountId]', 'planificacion', 'execution-section.tsx']],
      ['T26', '«Rentabilidad por servicio»', ['cuentas', '[accountId]', 'planificacion', 'lab-services.tsx']],
      ['T42', '«Experimentos manuales»', ['cuentas', '[accountId]', 'planificacion', 'lab-experiments.tsx']],
      ['T48', '«Experimentos manuales»', ['cuentas', '[accountId]', 'planificacion', 'lab-experiments.tsx']],
      ['T50', '«Experimentos manuales»', ['cuentas', '[accountId]', 'planificacion', 'lab-experiments.tsx']],
      ['T11', '«Cohortes del CRM»', ['leads', '[clientId]', 'cohort-view.tsx']],
      ['T11', '«Embudo por etapas»', ['leads', '[clientId]', 'stages-view.tsx']],
      ['T32', '«Oportunidades del CRM»', ['leads', '[clientId]', 'opportunities-view.tsx']],
      ['T36', '«Por dispositivo»', ['cuentas', '[accountId]', 'datos', 'page.tsx']]
    ];
    for (const [id, label, file] of cites) {
      expect(all(id), id).toContain(label);
      expect(app(...file), `${id}: ${label}`).toContain(label.slice(1, -1));
    }
  });

  it('separa la simulación en pantalla de lo que se hace fuera, a mano', () => {
    for (const id of ['T04', 'T15', 'T42', 'T48', 'T50']) {
      const m = by(id).manual ?? '';
      expect(m, id).toContain('Simulación:');
      expect(m, id).toContain('Fuera:');
      expect(m.indexOf('Simulación:'), id).toBeLessThan(m.indexOf('Fuera:'));
    }
    for (const id of ['T42', 'T48', 'T50', 'T15']) expect(by(id).state, id).toBe('manual');
    expect(by('T50').manual).toMatch(/nunca se envía/);
  });

  it('no quedan textos de antes que niegan lo que ya está', () => {
    const stale = /falta en el núcleo|No hay registro de pruebas|No hay test de anuncios|No hay curva de cualificación|la herramienta no lo ve\.|se mira y se apunta a mano|Anota a mano el valor/;
    for (const t of TECHNIQUES) expect([...t.steps, t.manual ?? ''].join(' '), t.id).not.toMatch(stale);
  });
});

describe('enlaces internos y aislamiento de la cuenta', () => {
  const targets: GuideTarget[] = ['hoy', 'hallazgos', 'resumen', 'revision', 'porque', 'rendimiento', 'datos', 'datos_horas', 'datos_campanas', 'terminos', 'plan_margen', 'plan_dinero', 'plan_cliente', 'plan_resultados', 'plan_ajustes', 'mes', 'acuerdo', 'leads', 'leads_guia', 'leads_embudo', 'leads_formularios', 'aprendizaje'];

  it('vistas nuevas: Datos por horas y por campaña, y Leads del cliente con ?vista=embudo y ?vista=formularios', () => {
    expect(targetHref('datos_horas', ACC)).toBe(`/dashboard/ads/cuentas/${ACC}/datos?vista=horas`);
    expect(targetHref('datos_campanas', ACC)).toBe(`/dashboard/ads/cuentas/${ACC}/datos?vista=campanas`);
    expect(targetHref('datos_horas', 'abc')).toBeNull();
    const CLI = '00000000-0000-4000-8000-0000000000CC';
    expect(targetHref('leads_embudo', ACC, CLI)).toBe(`/dashboard/ads/leads/${CLI.toLowerCase()}?vista=embudo`);
    expect(targetHref('leads_formularios', ACC, CLI)).toBe(`/dashboard/ads/leads/${CLI.toLowerCase()}?vista=formularios`);
    // Sin cliente (la guía solo conoce la cuenta) o con uno inválido: a la lista de Leads, nunca una ruta inventada.
    for (const bad of [undefined, null, '', '../x', `${CLI}?vista=x`]) {
      expect(targetHref('leads_embudo', ACC, bad)).toBe('/dashboard/ads/leads');
      expect(targetHref('leads_formularios', ACC, bad)).toBe('/dashboard/ads/leads');
    }
    // Las vistas existen en la página de Leads del cliente.
    const page = read('app', '(dashboard)', 'dashboard', 'ads', 'leads', '[clientId]', 'page.tsx');
    expect(page).toContain("key: 'embudo'");
    expect(page).toContain("key: 'formularios'");
  });

  it('ninguna fila repite enlace (la vista usa la dirección como clave)', () => {
    for (const r of buildGuidance({ accountId: ACC, hasReview: true, items: [] })) {
      const hrefs = r.links.map((l) => l.href);
      expect(new Set(hrefs).size, r.id).toBe(hrefs.length);
    }
  });

  it('todas las rutas son del módulo y las de la cuenta llevan solo esa cuenta', () => {
    for (const g of targets) {
      const h = targetHref(g, ACC);
      expect(h, g).toMatch(/^\/dashboard\/ads(\/|\?|$)/);
      if (h!.includes('/cuentas/')) expect(h).toContain(`/cuentas/${ACC}`);
    }
    expect(targetHref('plan_dinero', ACC)).toBe(planHref(ACC, 'dinero'));
  });

  it('con un identificador de cuenta inválido no se arma ninguna ruta de cuenta', () => {
    for (const bad of ['', 'abc', '../otra', `${ACC}/../x`, `${ACC}?x=1`]) {
      expect(isAccountId(bad)).toBe(false);
      for (const g of targets) {
        const h = targetHref(g, bad);
        if (h) expect(h).not.toContain('/cuentas/');
      }
    }
    const rows = buildGuidance({ accountId: '../otra', hasReview: true, items: [it_('EST-03')] });
    for (const r of rows) {
      for (const l of r.links) expect(l.href).not.toContain('/cuentas/');
      for (const e of r.evidence) expect(e.href).toBeNull();
    }
  });

  it('las rutas de una cuenta nunca apuntan a otra', () => {
    const rows = buildGuidance({ accountId: ACC, hasReview: true, items: [it_('EST-03'), it_('GOO-02', { section: 'margen' })] });
    const hrefs = rows.flatMap((r) => [...r.links.map((l) => l.href), ...r.evidence.map((e) => e.href ?? '')]);
    expect(hrefs.join(' ')).not.toContain(OTHER);
    expect(hrefs.every((h) => h === '' || h.startsWith('/dashboard/ads'))).toBe(true);
  });
});

describe('cruce con la revisión de Planificación', () => {
  it('estados honestos por técnica', () => {
    const items = [
      it_('EST-03', { section: 'dinero' }),
      it_('TER-09', { status: 'apagada' }),
      it_('TER-10', { status: 'apagada' }),
      it_('GOO-02', { status: 'bien', section: 'margen' }),
      it_('LAN-05', { status: 'no_comprobado' }),
      it_('PUJ-11', { response: 'hecho', section: 'margen' }),
      it_('ANU-01', { status: 'info', kind: 'evidencia', section: 'anuncios' }),
      it_('ANU-02', { status: 'mal', section: 'anuncios' })
    ];
    const rows = buildGuidance({ accountId: ACC, hasReview: true, items });
    expect(row(rows, 'T26').status).toBe('mirar');
    expect(row(rows, 'T26').pending).toBe(1);
    expect(row(rows, 'T26').evidence[0].href).toBe(`${planHref(ACC, 'dinero')}#sec-dinero`);
    expect(row(rows, 'T27').status).toBe('apagada');
    expect(row(rows, 'T33').status).toBe('revisado');
    expect(row(rows, 'T38').status).toBe('sin_comprobar');
    expect(row(rows, 'T25').status).toBe('revisado');
    expect(row(rows, 'T41').status).toBe('mirar');
    expect(row(rows, 'T41').evidence[0].href).toBe(`${planHref(ACC, 'dinero')}#sec-anuncios`);
    // Sin capacidad en la revisión: la evidencia vive en otro panel o se hace a mano.
    expect(row(rows, 'T34').status).toBe('otro_panel');
    expect(row(rows, 'T19').status).toBe('manual');
    // T11 ya tiene cohortes del CRM en Leads: su evidencia vive en otro panel, no fuera de la herramienta.
    expect(row(rows, 'T11').status).toBe('otro_panel');
    // Con regla pero sin elemento en esta revisión.
    expect(row(rows, 'T43').status).toBe('sin_elemento');
  });

  it('sin revisión: las técnicas con regla salen «sin revisión», nunca «revisada»', () => {
    const rows = buildGuidance({ accountId: ACC, hasReview: false, items: [] });
    expect(row(rows, 'T26').status).toBe('sin_revision');
    expect(row(rows, 'T15').status).toBe('manual');
    expect(rows.some((r) => r.status === 'revisado' || r.status === 'mirar')).toBe(false);
  });

  it('la evidencia: lo abierto primero y como mucho tres elementos', () => {
    const items = [it_('LAN-03', { status: 'bien' }), it_('LAN-01', { status: 'info' }), it_('LAN-02', { status: 'bien' }), it_('LAN-05'), it_('LAN-05')];
    const r = row(buildGuidance({ accountId: ACC, hasReview: true, items }), 'T38');
    expect(r.evidence).toHaveLength(EVIDENCE_MAX);
    expect(r.pending).toBe(2);
    expect(r.evidence[0].status).toBe('mal');
    expect(r.evidence[1].status).toBe('mal');
  });

  it('ignora elementos rotos y capacidades desconocidas sin lanzar', () => {
    const broken = [null, undefined, { id: 5 }, it_('XXX-99'), it_('EST-03', { section: 'seccion-inexistente' })] as unknown as GuideItem[];
    const rows = buildGuidance({ accountId: ACC, hasReview: true, items: broken });
    expect(rows).toHaveLength(54);
    expect(rows.flatMap((r) => r.evidence).every((e) => !e.title.includes('XXX'))).toBe(true);
    // Sección desconocida: sin enlace inventado.
    expect(row(rows, 'T26').evidence[0].href).toBeNull();
  });

  it('la preparación copiable no lleva títulos de elementos, nombres ni cifras de la cuenta', () => {
    const rows = buildGuidance({ accountId: ACC, hasReview: true, items: [it_('EST-03', { title: 'Campaña Cliente Secreto 1.234 €' })] });
    const r = row(rows, 'T26');
    expect(r.prep).not.toContain('Cliente Secreto');
    expect(r.prep).not.toContain(ACC);
    expect(r.prep).toContain('[ ] 1.');
    expect(r.prep).toContain('Vuelta atrás:');
    expect(r.prep).toContain('Fuera de la herramienta:');
    expect(r.prep).toContain('se hace a mano en Google Ads');
    expect(prepText(TECHNIQUES[0])).toBe(row(rows, 'T01').prep);
  });
});

describe('filtros y recuentos', () => {
  const rows = buildGuidance({ accountId: ACC, hasReview: true, items: [it_('EST-03'), it_('GOO-02', { status: 'bien', section: 'margen' })] });

  it('recuento total y por estado', () => {
    const c = guidanceCounts(rows);
    expect(c.total).toBe(54);
    expect(c.mirar).toBe(1);
    expect(c.conEvidencia).toBe(2);
    expect(c.manual).toBeGreaterThan(10);
  });

  it('busca por identificador o nombre sin importar tildes ni mayúsculas', () => {
    expect(filterGuidance(rows, { q: 'pmax' }).map((r) => r.id)).toContain('T33');
    expect(filterGuidance(rows, { q: 't25' }).map((r) => r.id)).toEqual(['T25']);
    expect(filterGuidance(rows, { q: 'medicion' }).length).toBeGreaterThan(0);
    expect(filterGuidance(rows, { q: 'nada que coincida jamás' })).toEqual([]);
  });

  it('filtra por estado y por bloque', () => {
    expect(filterGuidance(rows, { filter: 'mirar' }).map((r) => r.id)).toEqual(['T26']);
    expect(filterGuidance(rows, { filter: 'evidencia' }).map((r) => r.id).sort()).toEqual(['T26', 'T33']);
    expect(filterGuidance(rows, { filter: 'manual' }).every((r) => r.status === 'manual' || r.status === 'otro_panel' || r.manual)).toBe(true);
    expect(filterGuidance(rows, { block: 'G' }).map((r) => r.id)).toEqual(['T33', 'T34', 'T35']);
    expect(filterGuidance(rows, { filter: 'todas', block: '' })).toHaveLength(54);
  });
});

describe('la lógica de la guía es pura y no amplía nada', () => {
  const dir = join(ROOT, 'lib', 'ads', 'guidance');
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  // Lista exacta: los módulos hermanos de la guía (por alias obligatorio) y la única dependencia pura (vistas).
  const PURE_IMPORTS = new Set([
    '@/lib/ads/guidance/catalog',
    '@/lib/ads/guidance/links',
    '@/lib/ads/guidance/evaluate',
    '@/lib/ads/vistas'
  ]);

  it('sin base de datos, servidor, red, secretos ni escrituras', () => {
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8');
      const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
      for (const i of imports) expect(PURE_IMPORTS.has(i), `${f} importa ${i}`).toBe(true);
      // Sin imports de efecto, dinámicos ni require que esquiven la lista.
      expect(src, f).not.toMatch(/^\s*import\s+['"]|import\(|require\(/m);
      expect(src, f).not.toMatch(/process\.env|fetch\(|'use server'|server-only/);
    }
  });

  it('exporta los contratos de integración desde index.ts', () => {
    const idx = readFileSync(join(dir, 'index.ts'), 'utf8');
    for (const name of ['TECHNIQUES', 'buildGuidance', 'filterGuidance', 'guidanceCounts', 'prepText', 'targetHref', 'GuideRow', 'GuideItem']) expect(idx).toContain(name);
  });
});
