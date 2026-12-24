// Módulo Google Ads · lote final «lo que hace seguro encender los avisos» (feature/ads-final-avisos2; E1-E5, E8 y E9 de
// docs/ads/REVISION-FABLE-TANDA3.md, huecos 1-3 del veredicto final de Fable y el punto medio del revisor de la tanda 5):
//  - E3: al encender solo sale lo nuevo (reglas puras y, con la base, la transacción del interruptor);
//  - reparto: los estadísticos sin fila y los tipos en «Nada» se quedan en Hoy; los hechos nunca se callan;
//  - E1 cero de verdad con campaña reactivada, E2 «sin impresiones» no es hecho, E4 causa común con final, E5 etiquetas
//    movidas al gestor de etiquetas, E9 retraso del dato horario;
//  - vista previa: tono «no se sabe» y las respuestas de Hoy como marcas; G7: reinicio por regla.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsFindings, adsSettings, tenants } from '@/lib/db/schema';
import {
  autoBlockedReason,
  commonCauseGroups,
  isFactFinding,
  isMutedKind,
  isUrgentFinding,
  resolveRecipients,
  routesFor,
  switchOnBacklog,
  switchOnLines,
  type BacklogRow,
  type PersonLite
} from '@/lib/ads/avisos-rules';
import { DEFAULT_THRESHOLDS, recentStatusChange, ruleCampaignStoppedOrRunaway, type AccountInput, type CampaignIn, type ChangeIn, type DailyIn, type HourlyIn } from '@/lib/ads/finding-rules';
import { tagLosses } from '@/lib/ads/tag-check';
import { measurementGateOf } from '@/lib/ads/terms';
import { addDays, SOURCES, type AdsSource, type SourceHealth } from '@/lib/ads/rules';
import { ruleOfThreshold, tallyUsefulness, type FindingFact } from '@/lib/ads/usefulness';
import { marksWithAnswers, previewDeliveries, whatIfSummary, type EpisodeComparison, type EpisodeLite } from '@/lib/ads/previa-rules';
import { lagSummary, lastHourWithImpressions, pushLagSample } from '@/lib/ads/hourly-lag';
import { saveAlertSettings } from '@/lib/ads/settings';
import * as store from '@/lib/ads/store';

const NOW = new Date('2026-11-25T10:00:00Z');
const H = 3_600_000;

// --- E3 ------------------------------------------------------------------------------------------------------------------
describe('E3 · al encender solo sale lo nuevo', () => {
  const row = (id: string, over: Partial<BacklogRow> = {}): BacklogRow => ({ id, kind: 'ritmo_gasto', causeKey: `ritmo:${id}`, channel: 'interrupcion', confidence: 'alta', evidence: {}, status: 'abierto', recipient: 'gestor', notifyState: null, episodeStartedAt: new Date(NOW.getTime() - 2 * H), ...over });

  it('lo urgente de las últimas 24 h sigue; lo demás pasa a «sombra»; los urgentes antiguos se nombran', () => {
    const rows = [
      row('hecho-nuevo', { kind: 'landing_caida', causeKey: 'landing:x' }),
      row('hecho-viejo', { kind: 'landing_caida', causeKey: 'landing:y', episodeStartedAt: new Date(NOW.getTime() - 30 * H) }),
      row('estadistico-nuevo'),
      row('comun', { kind: 'medicion_rota', causeKey: 'comun:medicion_rota', confidence: 'media' }),
      row('miembro-retenido', { kind: 'medicion_rota', causeKey: 'medicion:a:1', notifyState: 'comun', episodeStartedAt: new Date(NOW.getTime() - 40 * H) }),
      row('silenciado', { status: 'silenciado', episodeStartedAt: new Date(NOW.getTime() - 100 * H) }),
      row('ya-avisado', { notifyState: 'encolado' }),
      row('tecnico', { kind: 'fuente_sin_datos', recipient: 'tecnico' }),
      row('al-parte', { channel: 'parte' })
    ];
    const b = switchOnBacklog(rows, NOW);
    expect(b.keep.map((f) => f.id).sort()).toEqual(['comun', 'hecho-nuevo']);
    expect(b.mark.map((f) => f.id).sort()).toEqual(['estadistico-nuevo', 'hecho-viejo', 'miembro-retenido', 'silenciado']);
    expect(b.oldUrgent.map((f) => f.id)).toEqual(['hecho-viejo']);
    // Un tipo que no avisa a nadie ni sale ahora ni se nombra en el mensaje.
    const c = switchOnBacklog(rows, NOW, (k) => k === 'landing_caida');
    expect(c.keep.map((f) => f.id)).toEqual(['comun']);
    expect(c.oldUrgent).toEqual([]);
    expect(c.mark.map((f) => f.id)).toContain('hecho-nuevo');
  });

  it('el mensaje al dueño cuenta lo que queda en Hoy y nombra los urgentes antiguos uno a uno', () => {
    const lines = switchOnLines({ marked: 3, kept: 1, oldUrgent: [{ accountName: 'Clínica', title: 'La página no carga', url: 'https://x/dashboard/ads/hallazgos/1' }] });
    expect(lines.join('\n')).toMatch(/3 avisos abiertos de antes de encender no se envían: siguen en Google Ads → Hoy/);
    expect(lines.join('\n')).toMatch(/1 urgente de las últimas 24 h sale ahora/);
    expect(lines.join('\n')).toMatch(/• Clínica: La página no carga \(https:\/\/x\/dashboard\/ads\/hallazgos\/1\)/);
    expect(switchOnLines({ marked: 0, kept: 0, oldUrgent: [] })[1]).toBe('No había avisos acumulados en modo sombra.');
  });
});

// --- Reparto -------------------------------------------------------------------------------------------------------------
describe('Reparto: sin fila y «Nada»', () => {
  const people = new Map<string, PersonLite>();
  const ctx = { people, owner: { name: 'Enric', clickupUserId: 'cu-owner', email: 'e@kijutech.com', telegramLinked: true, userId: 1 }, gestorClickupId: null };

  it('sin fila: los cinco casos aprobados y el técnico al dueño; lo demás, a nadie (solo en Hoy)', () => {
    for (const k of ['cuenta_no_sirve', 'rechazo_con_gasto', 'campana_parada_desbocada', 'medicion_rota', 'fuente_sin_datos']) {
      expect(routesFor(k, []), k).toEqual([{ target: 'dueno', channels: { telegram: true, email: false } }]);
      expect(isMutedKind(k, []), k).toBe(false);
    }
    for (const k of ['landing_caida', 'lanzamiento', 'lead_no_llega', 'llamadas', 'ritmo_gasto', 'cambio_ajeno', 'caida_leads']) {
      expect(routesFor(k, []), k).toEqual([]);
      expect(isMutedKind(k, []), k).toBe(true);
    }
    // Si un administrador lo marca, avisa.
    expect(resolveRecipients('landing_caida', [{ kind: 'landing_caida', target: 'dueno', channels: 'telegram' }], ctx).recipients).toHaveLength(1);
    expect(resolveRecipients('ritmo_gasto', [], ctx)).toEqual({ recipients: [], fellBack: false, problems: [], muted: true });
  });

  it('un estadístico con alguien en el reparto avisa; uno protegido en «Nada» cae al dueño y lo dice', () => {
    const r = resolveRecipients('ritmo_gasto', [{ kind: 'ritmo_gasto', target: 'dueno', channels: 'email' }], ctx);
    expect(r.recipients[0]).toMatchObject({ target: 'dueno', channels: { telegram: false, email: true } });
    expect(r.muted).toBeUndefined();
    const t = resolveRecipients('fuente_sin_datos', [{ kind: 'fuente_sin_datos', target: 'dueno', channels: '' }], ctx);
    expect(t).toMatchObject({ fellBack: true, recipients: [expect.objectContaining({ target: 'dueno' })] });
    expect(t.problems.join(' ')).toMatch(/no se puede callar/);
    // La campaña parada o desbocada tampoco: es uno de los avisos que pidió Enric.
    expect(resolveRecipients('campana_parada_desbocada', [{ kind: 'campana_parada_desbocada', target: 'dueno', channels: '' }], ctx).fellBack).toBe(true);
  });

  it('regla dura intacta: con destinatario que no lo puede recibir (gestor sin resolver), va al dueño; sin directorio, igual', () => {
    const g = resolveRecipients('ritmo_gasto', [{ kind: 'ritmo_gasto', target: 'gestor', channels: 'telegram' }], ctx);
    expect(g).toMatchObject({ fellBack: true, recipients: [expect.objectContaining({ target: 'dueno' })] });
    expect(g.muted).toBeUndefined();
  });

  it('la vista previa cuenta lo callado aparte (no es «perdido»)', () => {
    const p = previewDeliveries([{ accountId: 'A', days: 30, rules: { ritmo_gasto: { interrupciones: 2, parte: 1 }, landing_caida: { interrupciones: 1, parte: 0 }, rechazo_con_gasto: { interrupciones: 1, parte: 0 } } }], (kind) => resolveRecipients(kind, [], ctx));
    expect(p.muted).toBe(4);
    expect(p.lost).toBe(0);
    expect(p.people[0].total.interrupciones).toBe(1);
  });
});

// --- E2 ------------------------------------------------------------------------------------------------------------------
describe('E2 · «sin impresiones desde las HH:00» no es un hecho', () => {
  const f = { kind: 'cuenta_no_sirve', causeKey: 'cuenta:a:sin_impresiones', channel: 'interrupcion', confidence: 'alta' };
  it('urgente sí, hecho no; sin tarea automática y con su motivo', () => {
    expect(isFactFinding(f)).toBe(false);
    expect(isUrgentFinding(f)).toBe(true);
    expect(autoBlockedReason('cuenta_no_sirve', f)).toMatch(/dato horario/);
    // El estado de la cuenta (suspendida) sigue siendo un hecho.
    expect(isFactFinding({ ...f, causeKey: 'cuenta:a:estado' })).toBe(true);
    expect(isUrgentFinding({ ...f, confidence: 'media' })).toBe(false);
  });
});

// --- E1 ------------------------------------------------------------------------------------------------------------------
describe('E1 · el cero de verdad con una campaña pausada o reactivada', () => {
  const TODAY = '2026-11-25';
  const YESTERDAY = '2026-11-24';
  const SANA = Object.fromEntries(SOURCES.map((s) => [s, 'sana'])) as Record<AdsSource, SourceHealth>;
  const dayOf = (d: Date) => d.toISOString().slice(0, 10);
  const camp = (over: Partial<CampaignIn> = {}): CampaignIn => ({ nativeId: '1', name: 'Campaña 1', status: 'ENABLED', servingStatus: 'SERVING', channelType: 'SEARCH', budgetNativeId: 'b1', startDate: '2025-01-01', endDate: null, adSchedule: null, ...over });
  const cover = new Set(Array.from({ length: 35 }, (_, i) => addDays(TODAY, -(i + 1))));
  const daily: DailyIn[] = [7, 14, 21, 28].map((n) => ({ campaignNativeId: '1', day: addDays(YESTERDAY, -n), cost: 10, impressions: 1000, clicks: 20, conversions: 1 }));
  const change = (over: Partial<ChangeIn> = {}): ChangeIn => ({ changeAt: new Date(`${TODAY}T08:00:00Z`), userEmail: 'cliente@ejemplo.es', actorClass: 'cliente', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CAMPAIGN', campaignNativeId: '1', operation: 'UPDATE', changedFields: ['status'], newValue: null, ...over });
  const input = (over: Partial<AccountInput> = {}): AccountInput =>
    ({ accountId: 'acc', name: 'Cuenta', status: 'ENABLED', currency: 'EUR', today: TODAY, hour: 15, now: new Date(`${TODAY}T14:00:00Z`), campaigns: [camp()], budgets: [], daily, covered: cover, hourly: [], hourlyDays: new Set(), hourlyThrough: null, policies: [], landing: [], changes: [], conversions: [], actions: [], goal: null, health: { ...SANA }, t: { ...DEFAULT_THRESHOLDS }, ...over }) as AccountInput;

  it('sin cambios, el cero de ayer es un hecho (como antes)', () => {
    const [f] = ruleCampaignStoppedOrRunaway(input(), dayOf).findings;
    expect(f).toMatchObject({ causeKey: 'parada:acc:1', channel: 'interrupcion', data: { branch: 'dia', yesterday: 0 } });
    expect(isFactFinding({ ...f, evidence: { data: f.data } })).toBe(true);
  });

  it('reactivada hoy por el cliente (pausada hace 5 días): no se afirma ni se resuelve', () => {
    const r = ruleCampaignStoppedOrRunaway(input({ changes: [change(), change({ changeAt: new Date(`${addDays(TODAY, -5)}T09:00:00Z`) })] }), dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.uncheckedCauses).toContain('parada:acc:1');
    expect(r.reason).toMatch(/estuvo pausada o se reactivó/);
  });

  it('ventana: ayer −6 días cuenta; −7 no; otra campaña o un cambio de nombre no', () => {
    const c = camp();
    const a = (ch: ChangeIn) => ({ changes: [ch] });
    const from = addDays(YESTERDAY, -6);
    expect(recentStatusChange(a(change({ changeAt: new Date(`${from}T09:00:00Z`) })), c, from, dayOf)).not.toBeNull();
    expect(recentStatusChange(a(change({ changeAt: new Date(`${addDays(from, -1)}T09:00:00Z`) })), c, from, dayOf)).toBeNull();
    expect(recentStatusChange(a(change({ campaignNativeId: '2' })), c, from, dayOf)).toBeNull();
    expect(recentStatusChange(a(change({ changedFields: ['name'] })), c, from, dayOf)).toBeNull();
    // Sin lista de campos no se puede descartar que fuera el estado: cuenta.
    expect(recentStatusChange(a(change({ changedFields: [] })), c, from, dayOf)).not.toBeNull();
  });

  it('por horas: reactivada hoy, el cero del tramo no se afirma', () => {
    const refs = [7, 14].map((n) => addDays(TODAY, -n));
    const hourly: HourlyIn[] = refs.flatMap((d) => [10, 11, 12].map((h) => ({ campaignNativeId: '1', day: d, hour: h, impressions: 10, clicks: 0, cost: 0, conversions: 0 })));
    const base = { daily: [], hourly, hourlyDays: new Set(refs), hourlyThrough: 12 };
    expect(ruleCampaignStoppedOrRunaway(input(base), dayOf).findings[0]).toMatchObject({ causeKey: 'parada:acc:1' });
    const r = ruleCampaignStoppedOrRunaway(input({ ...base, changes: [change()] }), dayOf);
    expect(r.findings).toHaveLength(0);
    expect(r.uncheckedCauses).toContain('parada:acc:1');
  });
});

// --- E4 ------------------------------------------------------------------------------------------------------------------
describe('E4 · la causa común tiene final', () => {
  const f = (acc: string, hoursAgo: number) => ({ kind: 'medicion_rota', causeKey: `medicion:${acc}:x`, accountId: acc, episodeStartedAt: new Date(NOW.getTime() - hoursAgo * H), confidence: 'alta', evidence: { data: { silence: true, reachable: true } } });

  it('con un común abierto, lo que empieza más de 24 h después ya no se junta', () => {
    const open = new Map([['medicion_rota', new Date(NOW.getTime() - 30 * H)]]);
    // Tres que empezaron alrededor de la apertura: grupo; tres que empiezan 30 h después: no.
    expect(commonCauseGroups([f('a', 31), f('b', 30), f('c', 29)], 10, NOW, open).get('medicion_rota')).toHaveLength(3);
    expect(commonCauseGroups([f('a', 1), f('b', 1), f('c', 1)], 10, NOW, open).size).toBe(0);
  });

  it('a las 48 h abierto se cierra (no devuelve grupo) y suelta a los miembros', () => {
    const open = new Map([['medicion_rota', new Date(NOW.getTime() - 49 * H)]]);
    expect(commonCauseGroups([f('a', 49), f('b', 49), f('c', 49)], 10, NOW, open).size).toBe(0);
  });

  it('no cuentan las cuentas vistas por primera vez hace menos de 48 h', () => {
    const seen = new Map<string, Date | null>([['c', new Date(NOW.getTime() - 5 * H)]]);
    expect(commonCauseGroups([f('a', 1), f('b', 1), f('c', 1)], 10, NOW, new Map(), seen).size).toBe(0);
    expect(commonCauseGroups([f('a', 1), f('b', 1), f('c', 1)], 10, NOW, new Map(), new Map([['c', new Date(NOW.getTime() - 50 * H)]])).size).toBe(1);
  });
});

// --- E5 ------------------------------------------------------------------------------------------------------------------
describe('E5 · etiquetas movidas al gestor de etiquetas', () => {
  const hist = (over: Record<string, unknown>) => ({ urlNormalized: 'https://web.es/', cost7d: 100, formSummary: { tags: over } });
  const gone = { first: '2026-10-01T10:00:00.000Z', last: '2026-11-10T10:00:00.000Z', misses: 3, goneAt: '2026-11-11T10:00:00.000Z', missAt: '2026-11-13T10:00:00.000Z' };
  const present = { first: '2026-11-11T10:00:00.000Z', last: '2026-11-20T10:00:00.000Z', misses: 0, goneAt: null, missAt: null };

  it('AW- que desaparece mientras aparece un GTM-: no es una pérdida; sin GTM-, sí', () => {
    expect(tagLosses([hist({ 'AW-123': gone, 'GTM-ABC': present })], '2026-11-20')).toEqual([]);
    expect(tagLosses([hist({ 'AW-123': gone })], '2026-11-20').map((l) => l.id)).toEqual(['AW-123']);
  });

  it('la rama «etiqueta» sola no apaga el juez ni la estadística de términos', () => {
    const tag = { kind: 'medicion_rota', status: 'abierto', evidence: { data: { branch: 'etiqueta' } } };
    expect(measurementGateOf([tag])).toEqual({ broken: false, branch: null, judgeOff: false, statOff: false });
    expect(measurementGateOf([tag, { kind: 'medicion_rota', status: 'abierto', evidence: { data: { branch: 'cero' } } }])).toMatchObject({ broken: true, judgeOff: true });
  });
});

// --- E9 ------------------------------------------------------------------------------------------------------------------
describe('E9 · retraso del dato horario', () => {
  it('guarda la última hora con impresiones y resume mediana, p90 y máximo frente al supuesto', () => {
    expect(lastHourWithImpressions([{ hour: 8, impressions: 3 }, { hour: 10, impressions: 0 }, { hour: 9, impressions: 1 }])).toBe(9);
    expect(lastHourWithImpressions([{ hour: 8, impressions: 0 }])).toBeNull();
    let s = pushLagSample(undefined, { now: NOW, queryHour: 11, lastHour: 9 });
    s = pushLagSample(s, { now: NOW, queryHour: 12, lastHour: null });
    s = pushLagSample(s, { now: new Date(NOW.getTime() + H), queryHour: 12, lastHour: 11 });
    expect(s).toHaveLength(2);
    // Las de más de 7 días se olvidan.
    expect(pushLagSample(s, { now: new Date(NOW.getTime() + 8 * 24 * H), queryHour: 10, lastHour: 9 })).toHaveLength(1);
    const sum = lagSummary([...s, { at: NOW.toISOString(), queryHour: 15, lastHour: 11 }], 2)!;
    expect(sum).toMatchObject({ samples: 3, median: 2, max: 4, assumed: 2 });
    expect(sum.text).toMatch(/más que el margen/);
    expect(lagSummary([], 2)).toBeNull();
  });
});

// --- Vista previa -------------------------------------------------------------------------------------------------------
describe('Vista previa · «qué habrías perdido» sin visto verde a ciegas', () => {
  const ep = (id: string, day = '2026-11-10', causeKey = `c:${id}`): EpisodeLite => ({ id, kind: 'ritmo_gasto', causeKey, day, channel: 'interrupcion', escalated: false, title: id, accountId: 'A', accountName: 'Cuenta' });
  const cmp = (lost: EpisodeLite[]): EpisodeComparison => ({ base: 10, kept: 10 - lost.length, delayed: [], downgraded: [], lost, added: [] });

  it('perdidos sin marcar → «no se sabe» con la advertencia; marcado real → peligro; nada perdido → bien', () => {
    const s = whatIfSummary(cmp([ep('a'), ep('b')]), {}, [], 90);
    expect(s).toMatchObject({ tone: 'no_se_sabe', danger: false, lostUnknown: 2 });
    expect(s.text).toMatch(/0 «era real», 0 «falsa» y 2 sin marcar/);
    expect(s.text).toMatch(/no apruebes el cambio solo con esto/);
    expect(whatIfSummary(cmp([ep('a')]), { a: 'real' }, [], 90)).toMatchObject({ tone: 'peligro', danger: true });
    expect(whatIfSummary(cmp([ep('a')]), { a: 'falsa' }, [], 90).tone).toBe('bien');
    expect(whatIfSummary(cmp([]), {}, [], 90).tone).toBe('bien');
  });

  it('las respuestas de Hoy cuentan como marcas (misma cuenta y causa, de −1 a +3 días); la calibración manda', () => {
    const lost = [ep('a', '2026-11-10', 'k1'), ep('b', '2026-11-10', 'k2'), ep('c', '2026-11-10', 'k3'), ep('d', '2026-11-10', 'k4')];
    const answers = [
      { accountId: 'A', causeKey: 'k1', day: '2026-11-12', cls: 'util' },
      { accountId: 'A', causeKey: 'k2', day: '2026-11-09', cls: 'ruido' },
      { accountId: 'A', causeKey: 'k3', day: '2026-11-15', cls: 'util' },
      { accountId: 'A', causeKey: 'k4', day: '2026-11-10', cls: 'util' }
    ];
    expect(marksWithAnswers(lost, { d: 'falsa' }, answers)).toEqual({ a: 'real', b: 'falsa', d: 'falsa' });
  });
});

// --- G7 por regla ----------------------------------------------------------------------------------------------------------
describe('Revisor (punto medio): tras decidir un umbral, solo esa regla vuelve a contar', () => {
  const from = new Date('2026-08-27T00:00:00Z');
  const fact = (rule: string, day: number, cls: FindingFact['cls'] = 'ruido', acc = 'a1'): FindingFact => ({ kind: 'campana_parada_desbocada', accountId: acc, cls, startedAt: new Date(`2026-11-${String(day).padStart(2, '0')}T10:00:00Z`), resolvedAlone: false, hours: 1, rule });

  it('la decisión de «parada (horas)» no borra el recuento de «desbocada»', () => {
    const facts = [1, 2, 3].map((d) => fact('parada_horas', d)).concat([4, 5, 6].map((d) => fact('desbocada', d, 'util', 'a2')));
    const names = new Map([['a1', 'Uno'], ['a2', 'Dos']]);
    const before = tallyUsefulness(facts, [], { from, decidedAt: {}, names, t: DEFAULT_THRESHOLDS }).campana_parada_desbocada;
    expect(before.decided).toBe(6);
    const after = tallyUsefulness(facts, [], { from, decidedAt: {}, decidedAtByRule: { parada_horas: new Date('2026-11-10T00:00:00Z') }, names, t: DEFAULT_THRESHOLDS }).campana_parada_desbocada;
    expect(after.decided).toBe(3);
    expect(after.useful).toBe(3);
    expect(after.sinceDecision).toBe(true);
    expect(after.ruleSince).toEqual([{ rule: 'parada_horas', label: 'parada (horas sin impresiones)', since: '2026-11-10T00:00:00.000Z' }]);
    // Una decisión antigua sin regla (por tipo) sigue reiniciando el tipo entero.
    expect(tallyUsefulness(facts, [], { from, decidedAt: { campana_parada_desbocada: new Date('2026-11-10T00:00:00Z') }, names, t: DEFAULT_THRESHOLDS }).campana_parada_desbocada.decided).toBe(0);
  });

  it('el umbral de la decisión dice la regla', () => {
    expect(ruleOfThreshold('campana_parada_desbocada', 'paradaMinImpresiones')).toBe('parada_horas');
    expect(ruleOfThreshold('ritmo_gasto', 'agotadoMinDias')).toBe('agotado');
    expect(ruleOfThreshold('llamadas', 'ritmoBanda')).toBeNull();
  });
});

// --- E3 con la base ----------------------------------------------------------------------------------------------------------
describe('E3 · encender con la base: transacción y lo acumulado a «sombra»', () => {
  const SLUG = 'prueba-ads-final-avisos';
  let tid = '';
  let acc = '';
  const cleanup = async () => {
    const [t] = await db.select().from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(tenants).where(eq(tenants.id, t.id));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads avisos finales', slug: SLUG }).returning();
    tid = t.id;
    // Cuenta real (no simulada): en modo simulado no se encienden los avisos. Sin credencial de verdad: nada sale a Google.
    await db.insert(adsSettings).values({ tenantId: tid, authMode: 'service_account', mccCustomerId: '1112223333', alertsEnabled: false });
    await store.upsertAccount(tid, { customerId: '9990000099', name: 'Real 99', currency: 'EUR', timeZone: 'Europe/Madrid', status: 'ENABLED', isTest: false, simulated: false });
    acc = (await store.listAccounts(tid))[0].id;
  });
  afterAll(cleanup);

  it('marca lo acumulado una sola vez, deja salir el hecho reciente y no toca lo de después', async () => {
    const now = new Date();
    const ins = async (causeKey: string, kind: string, hoursAgo: number, extra: Partial<typeof adsFindings.$inferInsert> = {}) =>
      (await db.insert(adsFindings).values({ tenantId: tid, accountId: acc, kind, causeKey, channel: 'interrupcion', title: causeKey, confidence: 'alta', episodeStartedAt: new Date(now.getTime() - hoursAgo * H), firstSeenAt: new Date(now.getTime() - hoursAgo * H), ...extra }).returning())[0].id;
    const old = await ins('ritmo:viejo', 'ritmo_gasto', 72);
    const fresh = await ins('servir:nueva', 'cuenta_no_sirve', 1);
    const oldFact = await ins('servir:vieja', 'cuenta_no_sirve', 30);
    await saveAlertSettings(tid, { alertsEnabled: true }, 'prueba');
    const state = async (id: string) => (await db.select({ s: adsFindings.notifyState }).from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.id, id))))[0].s;
    expect(await state(old)).toBe('sombra');
    expect(await state(oldFact)).toBe('sombra');
    expect(await state(fresh)).toBeNull();
    expect((await store.getSettingsRow(tid))!.alertsEnabled).toBe(true);
    // Volver a encender (doble clic) no marca lo nuevo.
    const later = await ins('ritmo:despues', 'ritmo_gasto', 0);
    await saveAlertSettings(tid, { alertsEnabled: true }, 'prueba');
    expect(await state(later)).toBeNull();
    // Apagar y volver a encender sí marca lo acumulado entretanto.
    await saveAlertSettings(tid, { alertsEnabled: false }, 'prueba');
    expect((await store.getSettingsRow(tid))!.alertsEnabled).toBe(false);
    await saveAlertSettings(tid, { alertsEnabled: true }, 'prueba');
    expect(await state(later)).toBe('sombra');
  });
});
