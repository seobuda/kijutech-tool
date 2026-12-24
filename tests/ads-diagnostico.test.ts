// Módulo Google Ads, paso 6 (29 nov 2026; docs/ads/DISENO-TECNICO-ADS.md «Paso diagnostico»): diagnóstico con el porqué.
//  - Estadística: binomial negativa (5.1), z robusto (5.5), madurez (5.4), LMDI (4.3), calendario (9.5) y lo obsoleto
//    (APR-08).
//  - Examen del motor (4.8): los 27 casos con su criterio de aprobado. Los que dependen de datos que aún no existen (CRM,
//    llamadas, web, formularios de Google y subastas) se prueban con evidencia sintética.
//  - Con la base de datos real (cuenta de prueba propia que se borra al terminar): modo simulado con los escenarios del
//    paso 6, sombra (sin hallazgo 13), puntuación, interruptor y calibración.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsDiagnoses, adsFindings, tenants } from '@/lib/db/schema';
import { addDays } from '@/lib/ads/rules';
import { nbZeroProbability } from '@/lib/ads/finding-rules';
import { DEFAULT_THRESHOLDS } from '@/lib/ads/thresholds';
import { blackFriday, easterSunday, mentionsObsolete, specialPeriod } from '@/lib/ads/diagnosis-calendar';
import { parseConversionLag } from '@/lib/ads/diagnosis-queries';
import {
  calibrateDiagnosis,
  classifyChange,
  detect,
  diagnose,
  lagCurve,
  lmdiShares,
  nbCdf,
  obsoleteMentions,
  robustZ,
  type DiagCampaignDay,
  type DiagChange,
  type DiagEvent,
  type DiagFact,
  type DiagInput,
  type Diagnosis
} from '@/lib/ads/diagnosis';

import { checkEvidence, evidenceSchema, readPacket, type Evidence } from '@/lib/ads/diagnostic-evidence';
import { ruleCalls, ruleLeadDelivery, ruleLaunch } from '@/lib/ads/signal-rules';
import { camp, crm, days, input, series, TODAY as signalDate, YESTERDAY } from './ads-senales-fixture';

const T = DEFAULT_THRESHOLDS;
const TODAY = '2026-03-11'; // miércoles, fuera de periodos especiales

// --- Generador de cuentas sintéticas -----------------------------------------------------------------------------------

type Mod = Partial<{ clicks: number; cpc: number; cr: number; is: number; bl: number; rl: number; top: number; form: number; call: number }>;
type Spec = {
  today?: string;
  days?: number;
  mod?: (day: string, campaign: string) => Mod;
  changes?: DiagChange[];
  events?: DiagEvent[];
  facts?: DiagFact[];
  health?: DiagInput['health'];
  statuses?: DiagInput['statuses'];
  bidding?: Record<string, string>;
  lag?: DiagInput['lag'];
  peers?: DiagInput['peers'];
  scale?: number;
};
const CAMPS = [
  { id: 'c1', clicks: 60, cpc: 1.5, cr: 0.05, is: 0.5, bl: 0.1, rl: 0.4, top: 0.6 },
  { id: 'c2', clicks: 40, cpc: 1.0, cr: 0.04, is: 0.45, bl: 0.05, rl: 0.5, top: 0.55 }
];
function lcg(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function build(spec: Spec = {}): DiagInput {
  const today = spec.today ?? TODAY;
  const days = spec.days ?? 220;
  const rnd = lcg(42);
  const daily: DiagCampaignDay[] = [];
  const actionDays: DiagInput['actionDays'] = [];
  const covered = new Set<string>();
  for (let i = days; i >= 1; i--) {
    const day = addDays(today, -i);
    covered.add(day);
    const wd = new Date(`${day}T12:00:00Z`).getUTCDay();
    const wf = wd === 0 ? 0.5 : wd === 6 ? 0.65 : 1;
    for (const c of CAMPS) {
      const m = spec.mod?.(day, c.id) ?? {};
      const noise = 0.9 + 0.2 * rnd();
      const clicks = Math.round(c.clicks * (spec.scale ?? 1) * wf * noise * (m.clicks ?? 1));
      const cpc = c.cpc * (m.cpc ?? 1) * (0.97 + 0.06 * rnd());
      const conv = clicks * c.cr * (m.cr ?? 1);
      const form = conv * 0.6 * (m.form ?? 1);
      const call = conv * 0.4 * (m.call ?? 1);
      daily.push({ campaign: c.id, day, cost: Math.round(clicks * cpc * 100) / 100, impressions: clicks * 20, clicks, conversions: form + call, is: m.is ?? c.is, budgetLost: m.bl ?? c.bl, rankLost: m.rl ?? c.rl, topIs: m.top ?? c.top });
      actionDays.push({ action: 'form', day, byClick: form }, { action: 'call', day, byClick: call });
    }
  }
  return {
    accountId: 'acc',
    name: 'Cuenta de prueba',
    customerId: '1234567890',
    currency: 'EUR',
    today,
    daily,
    covered,
    actions: [
      { resourceName: 'form', name: 'Formulario', primary: true },
      { resourceName: 'call', name: 'Llamada', primary: true }
    ],
    actionDays,
    campaigns: CAMPS.map((c) => ({ nativeId: c.id, name: c.id === 'c1' ? 'Búsqueda · Implantes' : 'Búsqueda · Ortodoncia', channelType: 'SEARCH', status: 'ENABLED', biddingStrategyType: spec.bidding?.[c.id] ?? 'MAXIMIZE_CONVERSIONS', budgetNativeId: `${c.id}b` })),
    changes: spec.changes ?? [],
    statuses: spec.statuses ?? [],
    events: spec.events ?? [],
    facts: spec.facts ?? [],
    lag: spec.lag ?? [],
    health: spec.health ?? { metricas: 'sana', estructura: 'sana', cambios: 'sana' },
    cplTarget: null,
    flaggedDays: new Set(),
    peers: spec.peers ?? null,
    t: T
  };
}
const since = (n: number, today = TODAY) => (day: string) => day >= addDays(today, -n);
const change = (x: Partial<DiagChange> & { day: string }): DiagChange => ({ actorClass: 'agencia', userEmail: 'gestor@kijutech.com', clientType: 'GOOGLE_ADS_WEB_CLIENT', resourceType: 'CAMPAIGN', campaignNativeId: 'c1', operation: 'UPDATE', changedFields: [], oldValue: null, newValue: null, ...x });
const top = (d: Diagnosis) => d.causes[0];

// --- Estadística ---------------------------------------------------------------------------------------------------------

describe('Google Ads · diagnóstico: estadística con pocos datos', () => {
  it('binomial negativa: P(0) coincide con la de la regla 12 y la cola acumula bien', () => {
    expect(nbCdf(0, 4.5, 2)).toBeCloseTo(nbZeroProbability(4.5, 2), 10);
    expect(nbCdf(0, 4.5, 2)).toBeCloseTo(0.0947, 3); // «menos de 1 vez de cada 10» de 4.7
    expect(nbCdf(0, 4.5, 1e9)).toBeCloseTo(Math.exp(-4.5), 4); // Poisson: 1,1 %
    expect(nbCdf(1000, 1000, 50)).toBeGreaterThan(0.45);
    expect(nbCdf(10, 30, 50)).toBeLessThan(0.001);
    expect(nbCdf(5, 0, 2)).toBe(1);
  });
  it('z robusto de 5.5: seis martes 40, 46, 38, 52, 44, 41', () => {
    const h = [40, 46, 38, 52, 44, 41];
    expect(robustZ(22, h)).toBeCloseTo(-4.6, 1);
    expect(robustZ(36, h)).toBeCloseTo(-1.5, 1);
  });
  it('LMDI del ejemplo de 4.3: 62 % cuota, 29 % conversión, 14 % demanda, el CTR compensa un 5,5 %', () => {
    const r = lmdiShares({ demanda: [1, 0.95], cuota: [1, 0.8], ctr: [1, 1.02], cr: [1, 0.9] });
    expect(Math.exp(r.total) - 1).toBeCloseTo(-0.302, 3);
    expect(r.shares.cuota).toBeCloseTo(0.62, 2);
    expect(r.shares.cr).toBeCloseTo(0.29, 2);
    expect(r.shares.demanda).toBeCloseTo(0.14, 2);
    expect(r.shares.ctr).toBeCloseTo(-0.055, 2);
  });
  it('curva de madurez (5.4): F(1), F(3) y F(7); sin 30 conversiones no se mide', () => {
    const F = lagCurve({ LESS_THAN_ONE_DAY: 70, ONE_TO_TWO_DAYS: 15, TWO_TO_THREE_DAYS: 5, FOUR_TO_FIVE_DAYS: 7, SEVEN_TO_EIGHT_DAYS: 3 })!;
    expect(F[1]).toBeCloseTo(0.7, 2);
    expect(F[2]).toBeCloseTo(0.85, 2);
    expect(F[8]).toBeCloseTo(1, 2);
    expect(lagCurve({ LESS_THAN_ONE_DAY: 10 })).toBeNull();
    const parsed = parseConversionLag([{ segments: { conversionAction: 'a', conversionLagBucket: 'ONE_TO_TWO_DAYS' }, metrics: { conversions: 3 } }, { segments: { conversionAction: 'a', conversionLagBucket: 'RARO' }, metrics: { conversions: 9 } }]);
    expect(parsed.get('a')).toEqual({ ONE_TO_TWO_DAYS: 3 });
  });
  it('calendario: Pascua, Black Friday y periodos especiales (5.5)', () => {
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
    expect(blackFriday(2026)).toBe('2026-11-27');
    expect(specialPeriod('2026-11-29')).toBe('Black Friday a Reyes');
    expect(specialPeriod('2027-01-06')).toBe('Black Friday a Reyes');
    expect(specialPeriod('2026-08-15')).toBe('agosto');
    expect(specialPeriod('2026-04-02')).toBe('Semana Santa');
    expect(specialPeriod('2026-03-11')).toBeNull();
  });
  it('qué hizo un cambio: presupuesto, objetivo, pausa y negativas', () => {
    expect(classifyChange(change({ day: TODAY, resourceType: 'CAMPAIGN_BUDGET', oldValue: { campaignBudget: { amountMicros: '50000000' } }, newValue: { campaignBudget: { amountMicros: '20000000' } } }))).toBe('presupuesto_baja');
    expect(classifyChange(change({ day: TODAY, changedFields: ['maximize_conversions.target_cpa_micros'], oldValue: { campaign: { maximizeConversions: { targetCpaMicros: '40000000' } } }, newValue: { campaign: { maximizeConversions: { targetCpaMicros: '25000000' } } } }))).toBe('objetivo_baja');
    expect(classifyChange(change({ day: TODAY, changedFields: ['status'], newValue: { campaign: { status: 'PAUSED' } } }))).toBe('pausa');
    expect(classifyChange(change({ day: TODAY, resourceType: 'CAMPAIGN_CRITERION', changedFields: ['keyword.text', 'negative'] }))).toBe('negativas');
  });
  it('APR-08: ningún texto recomienda prácticas obsoletas', () => {
    expect(mentionsObsolete('sube la posición media')).toMatch(/2019/);
    expect(mentionsObsolete('Revisa los anuncios de la campaña señalada')).toBeNull();
    expect(obsoleteMentions(diagnose(build()))).toEqual([]);
  });
});

// --- Cuenta sana: sin falsas alarmas -------------------------------------------------------------------------------------

describe('Google Ads · diagnóstico: una cuenta sana no avisa', () => {
  it('sin cambios: «sin anomalía», y en 90 días repetidos casi no habla', () => {
    const a = build();
    const d = diagnose(a);
    expect(d.status).toBe('sin_anomalia');
    expect(d.wouldAlert).toBe(false);
    const cal = calibrateDiagnosis([a], new Date('2026-03-11T08:00:00Z'), 60);
    const current = cal.grid.find((g) => g.alfa === T.diagAlfa)!;
    expect(current.alerts).toBeLessThanOrEqual(2);
    expect(cal.grid[0].alerts).toBeGreaterThanOrEqual(current.alerts); // la rejilla va de menos a más estricta
  });
  it('la calibración propone el umbral menos estricto que cabe en el presupuesto de atención (sin aplicarlo)', () => {
    const noisy = build({ mod: (d) => (new Date(`${d}T12:00:00Z`).getUTCDate() % 9 === 0 ? { clicks: 0.4 } : {}) });
    const cal = calibrateDiagnosis([noisy], new Date('2026-03-11T08:00:00Z'), 60);
    expect(cal.grid.every((g) => g.perDay >= 0)).toBe(true);
    expect(cal.note).toMatch(/avisos al día/);
    if (cal.proposal) expect(cal.grid.find((g) => g.alfa === cal.proposal!.alfa)!.perDay).toBeLessThanOrEqual(T.diagMaxPorDia);
  });
});

// --- Examen del motor: los 27 casos de 4.8 -------------------------------------------------------------------------------
//
// Criterio de aprobado (4.8): detecta ≥ 25 de 27 y explica bien ≥ 21. «Detecta»: el diagnóstico habla (no «sin anomalía»)
// o, si es un hecho ya avisado por su regla, lo cita como causa. «Explica bien»: la causa principal es la correcta, con la
// confianza que le toca, y no dice «todo bien» cuando no ha podido mirar.

type Case = { n: number; name: string; run: () => { detected: boolean; explained: boolean; d: Diagnosis } };
const fact = (kind: string, title: string, sinceDays = 3, campaign: string | null = null): DiagFact => ({ kind, title, campaignNativeId: campaign, since: addDays(TODAY, -sinceDays) });
const talks = (d: Diagnosis) => d.status === 'diagnosticado' || d.status === 'no_concluyente' || d.status === 'anotado' || d.status === 'no_comprobado';
/**
 * Hechos duros (4.2 A): los detecta su propia regla cada hora; el árbol los cita y no avisa dos veces. Si además hay
 * caída, el hecho es la causa principal (confianza alta); si la caída aún no se ve en la semana, se cita sin hablar.
 */
const factCase = (d: Diagnosis, kind: string) => ({
  detected: d.facts.some((f) => f.kind === kind),
  explained: !d.wouldAlert && ((top(d)?.kind === 'hecho' && top(d).confidence === 'alta') || (d.status === 'sin_anomalia' && d.causes.length === 0))
});

// Se parte del dato de origen. La regla debe producir el hallazgo que luego explica el árbol.
function signalCase(n: number, name: string, key: string, kind: string, evaluate: () => ReturnType<typeof ruleCalls>): Case {
  return { n, name, run: () => {
    const found = evaluate().findings.find(f => f.causeKey === key);
    expect(found?.kind).toBe(kind);
    const d = diagnose(build({ facts: [fact(found!.kind, found!.title)] }));
    expect(d.facts[0]?.title).toBe(found!.title);
    return { d, ...factCase(d, kind) };
  } };
}

const CASES: Case[] = [
  signalCase(2, 'Ads cuenta formularios que no aparecen en el CRM', 'entrega:acc:google', 'lead_no_llega', () =>
    ruleLeadDelivery(input({ ...series(() => 4, () => 1), crm: crm(day => {
      const paid = day >= addDays(YESTERDAY, -6) ? 0 : 4;
      return {day, total: paid + 2, paid, google: paid};
    }) }))),
  signalCase(4, 'llamadas perdidas en horario comercial', 'llamadas_perdidas:acc', 'llamadas', () =>
    ruleCalls(input({ ...series(() => 3, () => 2), calls: { ok: true, error: null, syncedAt: null, from: null, to: YESTERDAY,
      rows: days(14).map(day => ({ day, hour: 10, campaignNativeId: '1', status: 'perdida', n: 2, long: 0, durSum: 0 })) } }))),
  signalCase(11, 'campaña nueva sin impresiones', 'lanzamiento:acc:9:arranque', 'lanzamiento', () =>
    ruleLaunch(input({ ...series(() => 2, () => 0), campaigns: [camp('1'), camp('9', { startDate: addDays(signalDate, -4) })] }))),
  signalCase(13, 'revisar número de seguimiento cuando cesan llamadas y siguen los formularios', 'llamadas_cero:acc', 'llamadas', () =>
    ruleCalls(input({ ...series(() => 3, day => day >= addDays(YESTERDAY, -6) ? 0 : 3),
      calls: { ok: true, error: null, syncedAt: null, from: null, to: YESTERDAY, rows: [] } }))),
  {
    n: 1,
    name: 'el formulario se rompe de verdad (no envía)',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(8)(day) ? { form: 0 } : {}) }));
      return { d, detected: talks(d), explained: top(d)?.kind === 'medicion_accion' && d.lines.haria.includes('formulario de prueba') };
    }
  },
  {
    n: 3,
    name: 'tarjeta caducada o pago rechazado (la cuenta deja de servir)',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(3)(day) ? { clicks: 0 } : {}), facts: [fact('cuenta_no_sirve', 'La cuenta no sirve: 0 impresiones en horas de servicio', 3)] }));
      return { d, ...factCase(d, 'cuenta_no_sirve') };
    }
  },
  {
    n: 5,
    name: 'el cliente cambia cosas tras hablar con un comercial de Google',
    run: () => {
      const d = diagnose(build({ mod: (day, c) => (c === 'c1' && since(6)(day) ? { clicks: 0.3, is: 0.2, rl: 0.7 } : {}), changes: [change({ day: addDays(TODAY, -6), actorClass: 'cliente', userEmail: 'dueno@gmail.com', changedFields: ['maximize_conversions.target_cpa_micros'], oldValue: { campaign: { maximizeConversions: { targetCpaMicros: '40000000' } } }, newValue: { campaign: { maximizeConversions: { targetCpaMicros: '15000000' } } } })] }));
      return { d, detected: talks(d), explained: top(d)?.kind === 'cambio_cliente' && d.lines.haria.includes('cliente') };
    }
  },
  {
    n: 6,
    name: 'entra un competidor con presupuesto (confianza media como máximo)',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(9)(day) ? { clicks: 0.45, cpc: 1.5, is: 0.25, rl: 0.65, top: 0.3 } : {}) }));
      return { d, detected: talks(d), explained: d.causes.some((c) => c.kind === 'competencia' && c.confidence !== 'alta') && top(d)?.kind === 'competencia' };
    }
  },
  {
    n: 7,
    name: 'certificado o dominio caducados (página caída: hecho duro)',
    run: () => {
      const d = diagnose(build({ mod: (day, c) => (c === 'c1' && since(2)(day) ? { cr: 0 } : {}), facts: [fact('landing_caida', 'Página caída con gasto: certificado caducado', 2, 'c1')] }));
      return { d, ...factCase(d, 'landing_caida') };
    }
  },
  {
    n: 8,
    name: 'verificación del anunciante vencida (la cuenta no sirve)',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(4)(day) ? { clicks: 0 } : {}), facts: [fact('cuenta_no_sirve', 'La cuenta no puede servir (verificación del anunciante)', 4)] }));
      return { d, ...factCase(d, 'cuenta_no_sirve') };
    }
  },
  {
    n: 9,
    name: 'campaña pausada por vacaciones y no reactivada',
    run: () => {
      const d = diagnose(build({ mod: (day, c) => (c === 'c1' && since(12)(day) ? { clicks: 0 } : {}), changes: [change({ day: addDays(TODAY, -12), changedFields: ['status'], oldValue: { campaign: { status: 'ENABLED' } }, newValue: { campaign: { status: 'PAUSED' } } })] }));
      return { d, detected: talks(d), explained: top(d)?.kind === 'cambio_propio' && /pausa/i.test(top(d).label) };
    }
  },
  {
    n: 10,
    name: 'negocio cerrado con anuncios activos',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(5)(day) ? { cr: 0 } : {}), events: [{ day: addDays(TODAY, -5), endDay: addDays(TODAY, -1), kind: 'cierre', title: 'Vacaciones del cliente', measuredForLeads: false, scope: 'cuenta' }] }));
      return { d, detected: talks(d), explained: d.status === 'anotado' && d.observations.some((o) => o.startsWith('EST-10')) };
    }
  },
  {
    n: 18,
    name: 'recomendaciones que Google aplica solas',
    run: () => {
      const d = diagnose(build({ mod: (day, c) => (c === 'c1' && since(7)(day) ? { clicks: 0.35, is: 0.2, rl: 0.7 } : {}), changes: [change({ day: addDays(TODAY, -7), actorClass: 'google', userEmail: null, clientType: 'GOOGLE_ADS_RECOMMENDATIONS_SUBSCRIPTION', changedFields: ['maximize_conversions.target_cpa_micros'], oldValue: { campaign: { maximizeConversions: { targetCpaMicros: '40000000' } } }, newValue: { campaign: { maximizeConversions: { targetCpaMicros: '20000000' } } } })] }));
      return { d, detected: talks(d), explained: top(d)?.kind === 'cambio_google' };
    }
  },
  {
    n: 19,
    name: 'web caída',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(2)(day) ? { cr: 0.1 } : {}), facts: [fact('landing_caida', 'Página de destino caída con gasto (500)', 2)] }));
      return { d, ...factCase(d, 'landing_caida') };
    }
  },
  {
    n: 20,
    name: 'anuncios rechazados',
    run: () => {
      const d = diagnose(build({ mod: (day, c) => (c === 'c1' && since(4)(day) ? { clicks: 0.05 } : {}), facts: [fact('rechazo_con_gasto', 'Anuncio rechazado en «Implantes»', 4, 'c1')] }));
      return { d, ...factCase(d, 'rechazo_con_gasto') };
    }
  },
  {
    n: 21,
    name: 'un término que se come el presupuesto',
    run: () => {
      const d = diagnose(build({ mod: (day, c) => (c === 'c1' && since(5)(day) ? { cr: 0.3, cpc: 1.4 } : {}), facts: [fact('termino_come_gasto', 'Un término nuevo se come el gasto del día', 5, 'c1')] }));
      return { d, ...factCase(d, 'termino_come_gasto') };
    }
  },
  {
    n: 24,
    name: 'bajada de objetivo «porque lo pedía Google» (cambio propio)',
    run: () => {
      const d = diagnose(build({ mod: (day, c) => (c === 'c1' && since(8)(day) ? { clicks: 0.3, is: 0.2, rl: 0.7 } : {}), changes: [change({ day: addDays(TODAY, -8), changedFields: ['maximize_conversions.target_cpa_micros'], oldValue: { campaign: { maximizeConversions: { targetCpaMicros: '40000000' } } }, newValue: { campaign: { maximizeConversions: { targetCpaMicros: '22000000' } } } })] }));
      return { d, detected: talks(d), explained: top(d)?.kind === 'cambio_propio' && /objetivo/i.test(top(d).label) && top(d).confidence === 'alta' };
    }
  },
  {
    n: 25,
    name: 'presupuesto agotado a media mañana (cuota perdida por presupuesto)',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(8)(day) ? { clicks: 0.45, is: 0.22, bl: 0.45, rl: 0.33 } : {}) }));
      return { d, detected: talks(d), explained: top(d)?.kind === 'cuota_presupuesto' };
    }
  },
  {
    n: 26,
    name: 'festivo local',
    run: () => {
      const d = diagnose(build({ mod: (day) => (day === addDays(TODAY, -1) ? { clicks: 0.15 } : {}), events: [{ day: addDays(TODAY, -1), endDay: null, kind: 'festivo', title: 'San José', measuredForLeads: false, scope: 'cuenta' }] }));
      return { d, detected: talks(d), explained: d.status === 'anotado' && !d.wouldAlert && /festivo/.test(d.reason ?? '') };
    }
  },
  {
    n: 27,
    name: 'nuestra propia fuente se cae: «sin comprobar», nunca «todo bien» ni «formulario roto»',
    run: () => {
      const d = diagnose(build({ mod: (day) => (since(5)(day) ? { form: 0 } : {}), health: { metricas: 'caida', estructura: 'sana', cambios: 'sana' } }));
      return { d, detected: d.status === 'no_comprobado', explained: d.status === 'no_comprobado' && d.causes.length === 0 && !/formulario roto|todo bien\./i.test(d.lines.creo) && /no es «todo bien»/.test(d.lines.porQue) };
    }
  }
];

const external: [number, Evidence, RegExp, Partial<Evidence>][] = [
  [12,{type:'auction',owner:'former_agency',otherAccount:true,matchedAds:3,overlappingDays:4},/competencia entre cuentas/,{owner:'unknown'}],
  [14,{type:'google_form',submissions:8,downloaded:0,delivered:0,oldestPendingHours:26,deliveryChecked:true},/sin recoger/,{delivered:8}],
  [15,{type:'redirect',probes:3,arrivedWithId:0,passedBefore:true,newRedirect:true,consentGranted:true},/identificador de clic/,{consentGranted:false}],
  [16,{type:'quality',change:'ai_max',before:{leads:50,qualified:30,spendCents:50000},after:{leads:60,qualified:10,spendCents:45000},mature:true,comparable:true},/menos cualificados/,{mature:false}],
  [17,{type:'form_change',changed:true,received:12,matchedAds:9,counted:0,lagElapsed:true},/sin medirlos/,{lagElapsed:false}],
  [22,{type:'tag',deployment:true,distinctSubmissions:4,repeatedSameAction:3,counted:7,deduplicated:false},/doble conteo/,{deduplicated:true}],
  [23,{type:'spam',reviewed:40,confirmedSpam:16,baselineReviewed:50,baselineSpam:5},/spam confirmado/,{confirmedSpam:2}]
];
const eventFor = (evidence:unknown):DiagEvent => ({day:TODAY,endDay:null,kind:'otro',title:'Contraste',measuredForLeads:false,scope:'cuenta',evidence});
for (const [n,evidence,expected,negative] of external) {
  CASES.push({n,name:expected.source,run:() => {
    const d = diagnose(build({events:[eventFor(evidence)]}));
    return {d, detected:d.status === 'anotado' && !d.wouldAlert && expected.test(d.title),
      explained:expected.test(d.causes[0]?.label ?? '') && !!d.causes[0]?.evidence.length && d.lines.haria.length > 20 &&
        d.confidence === ([12,16].includes(n) ? 'posible' : 'media')};
  }});
  it('sin falsa alarma en el control negativo ' + n, () => {
    const neutral = {...evidence,...negative};
    expect(checkEvidence(evidenceSchema.parse(neutral))).toBeNull();
    for (const e of [eventFor(neutral),{...eventFor(evidence),day:addDays(TODAY,-7)}, {...eventFor(evidence),scope:'agencia' as const}]) {
      expect(diagnose(build({events:[e]})).status).toBe('sin_anomalia');
    }
  });
}
it('el último contraste válido sustituye al anterior y las métricas caídas impiden concluir', () => {
  const [,evidence,,negative] = external[1];
  const events = [eventFor(evidence), eventFor({...evidence, ...negative})];
  events[0].day = addDays(TODAY,-1);
  expect(diagnose(build({events})).status).toBe('sin_anomalia');
  const stale = diagnose(build({events:[eventFor(evidence)],health:{metricas:'caida',estructura:'sana',cambios:'sana'}}));
  expect(stale.status).toBe('no_comprobado');
  expect(stale.causes).toEqual([]);
});
it('rechaza otras cuentas, entornos, fechas y datos personales, y conserva el diagnóstico de métricas', () => {
  const id = '12345678-1234-4123-a123-123456789012';
  const evidence = external[6][1];
  const p = {accountId:id,simulated:true,day:TODAY,evidence};
  const parse = (over:object) => readPacket(JSON.stringify({...p,...over}),id,true,TODAY);
  expect(parse({})).toEqual(p);
  for (const patch of [{accountId:id.replace('1','2')},{simulated:false},{day:'2026-02-31'},{day:addDays(TODAY,1)},
      {evidence:{...evidence,email:'test@example.invalid'}},{evidence:{...evidence,confirmedSpam:50}}]) expect(parse(patch)).toBeNull();
  const a = build({mod: day => since(8)(day) ? {form:0} : {}});
  const base = diagnose(a);
  const updated = diagnose({...a,events:[eventFor(evidence)]});
  expect(updated.causes).toEqual(base.causes);
  expect(updated.wouldAlert).toBe(base.wouldAlert);
  expect(updated.observations.join(' ')).toContain('spam confirmado');
});

describe('Google Ads · examen del motor de diagnóstico (4.8, 27 casos)', () => {
  const results = new Map<number, { detected: boolean; explained: boolean }>();
  for (const c of CASES) {
    it(`caso ${c.n}: ${c.name}`, () => {
      const r = c.run();
      results.set(c.n, r);
      expect(r.detected, JSON.stringify({ status: r.d.status, reason: r.d.reason, causes: r.d.causes.map((x) => [x.kind, x.confidence, x.label]) })).toBe(true);
      expect(r.explained, JSON.stringify({ status: r.d.status, reason: r.d.reason, causes: r.d.causes.map((x) => [x.kind, x.confidence, x.label]), lines: r.d.lines })).toBe(true);
    });
  }


  it('recuento: 27 casos únicos con detección y explicación', () => {
    const all = CASES.map((c) => c.n).sort((x, y) => x - y);
    expect(all).toEqual(Array.from({ length: 27 }, (_, i) => i + 1));
    const detected = [...results.values()].filter((r) => r.detected).length;
    const explained = [...results.values()].filter((r) => r.explained).length;
    expect(detected).toBe(CASES.length);
    expect(explained).toBe(CASES.length);
    expect(CASES).toHaveLength(27);
  });
});

// --- Casos del modo simulado y reglas de 4.1-4.5 ------------------------------------------------------------------------

describe('Google Ads · diagnóstico: reglas del árbol', () => {
  it('cambio propio con peso: alta confianza, y «para que lo sepas» si es de hace menos de 14 días (manos quietas)', () => {
    const d = diagnose(build({ mod: (day) => (since(10)(day) ? { clicks: 0.45, is: 0.22, bl: 0.45, rl: 0.33 } : {}), changes: [change({ day: addDays(TODAY, -10), resourceType: 'CAMPAIGN_BUDGET', oldValue: { campaignBudget: { amountMicros: '66000000' } }, newValue: { campaignBudget: { amountMicros: '30000000' } } })] }));
    expect(top(d).kind, JSON.stringify({ start: d.startDay, c: d.causes.map((x) => [x.kind, x.confidence, x.label, x.checks]) })).toBe('cambio_propio');
    expect(d.fyi).toBe(true);
    expect(d.causes.some((c) => c.kind === 'cuota_presupuesto')).toBe(true);
  });
  it('filtro de peso: un cambio en lo que no gasta no es causa (y se dice en lo descartado)', () => {
    const d = diagnose(build({ mod: (day) => (since(9)(day) ? { clicks: 0.45, cpc: 1.5, is: 0.25, rl: 0.65, top: 0.3 } : {}), changes: [change({ day: addDays(TODAY, -9), campaignNativeId: 'c9', changedFields: ['status'], newValue: { campaign: { status: 'PAUSED' } } })] }));
    expect(d.causes.some((c) => c.step === 2)).toBe(false);
    expect(d.discarded.some((x) => x.branch === 'cambios')).toBe(true);
  });
  it('17 ago 2026: CPA objetivo, limitada por presupuesto y CPC al alza → «posible», nunca alta', () => {
    const today = '2026-08-27';
    const d = diagnose(build({ today, bidding: { c1: 'TARGET_CPA', c2: 'TARGET_CPA' }, mod: (day) => (day >= '2026-08-17' ? { clicks: 0.5, cpc: 1.16, is: 0.31, bl: 0.33, rl: 0.36 } : {}) }));
    const plat = d.causes.find((c) => c.kind === 'plataforma');
    expect(plat?.confidence, JSON.stringify({ s: d.status, r: d.reason, k: d.kpi, start: d.startDay, c: d.causes.map((x) => [x.kind, x.confidence, x.label]), disc: d.discarded })).toBe('posible');
    expect(plat?.label).toMatch(/objetivo/);
    expect(d.fyi).toBe(true); // agosto es periodo especial
  });
  it('17 ago sin CPA ni ROAS objetivo: descartado con su motivo', () => {
    const d = diagnose(build({ today: '2026-08-27', mod: (day) => (day >= '2026-08-17' ? { clicks: 0.5, is: 0.31, bl: 0.33, rl: 0.36 } : {}) }));
    expect(d.causes.some((c) => c.kind === 'plataforma' && /objetivo/.test(c.label))).toBe(false);
    expect(d.discarded.some((x) => x.branch === 'plataforma')).toBe(true);
  });
  it('madurez: los últimos días parecen flojos pero son conversiones que aún no llegaron → se anota, no se avisa', () => {
    const slow = lagCurve({ LESS_THAN_ONE_DAY: 30, ONE_TO_TWO_DAYS: 20, TWO_TO_THREE_DAYS: 20, THREE_TO_FOUR_DAYS: 10, FIVE_TO_SIX_DAYS: 10, SEVEN_TO_EIGHT_DAYS: 10 })!;
    const F = (age: number) => slow[Math.min(age, slow.length - 1)];
    const a = build({ mod: (day) => (since(4)(day) ? { form: F(Math.round((Date.parse(`${TODAY}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000)), call: F(Math.round((Date.parse(`${TODAY}T12:00:00Z`) - Date.parse(`${day}T12:00:00Z`)) / 86_400_000)) } : {}), lag: [{ action: 'form', F: slow }, { action: 'call', F: slow }] });
    const d = diagnose(a);
    expect(d.wouldAlert).toBe(false);
    expect(['anotado', 'sin_anomalia']).toContain(d.status);
    expect(detect(a).immatureDays.length).toBeGreaterThan(0);
  });
  it('PRO-09: muchas cuentas a la vez → causa común y las causas propias pierden el contraste', () => {
    const d = diagnose(build({ mod: (day) => (since(6)(day) ? { clicks: 0.4, is: 0.25, rl: 0.6, top: 0.35, cpc: 1.4 } : {}), peers: { anomalous: 9, total: 20 } }));
    expect(d.causes.some((c) => c.kind === 'causa_comun')).toBe(true);
    expect(d.causes.filter((c) => c.step >= 2 && c.kind !== 'causa_comun').every((c) => c.checks.contrast === false)).toBe(true);
  });
  it('no concluyente nunca es un callejón: siempre lleva la siguiente comprobación guiada', () => {
    const d = diagnose(build({ mod: (day) => (since(7)(day) ? { cr: 0.35 } : {}) }));
    expect(['diagnosticado', 'no_concluyente']).toContain(d.status);
    expect(d.unchecked.length).toBeGreaterThan(0);
    expect(d.unchecked.every((u) => u.how.length > 20)).toBe(true);
    expect(d.lines.creo).toMatch(/No he podido mirar/);
  });
  it('con menos de 30 conversiones en la base: solo el orden de los factores, no porcentajes', () => {
    const d = diagnose(build({ scale: 0.12, mod: (day) => (since(7)(day) ? { clicks: 0.2 } : {}) }));
    if (d.status === 'diagnosticado' || d.status === 'no_concluyente') {
      if (d.kpi !== 'clics') expect(['orden', 'aditiva']).toContain(d.decomposition.method);
      expect(d.decomposition.factors.every((f) => d.decomposition.method === 'lmdi' || f.share === null || ['entrega', 'conversion'].includes(f.key))).toBe(true);
    }
  });
  it('las cuatro líneas de 4.7 siempre salen, y con el porqué de «ahora»', () => {
    const d = diagnose(build({ mod: (day) => (since(9)(day) ? { clicks: 0.45, cpc: 1.5, is: 0.25, rl: 0.65, top: 0.3 } : {}) }));
    expect(d.lines.que).toMatch(/se esperaban|lo normal/);
    expect(d.lines.porQue).toMatch(/Si nada hubiera cambiado|fuera de lo normal/);
    expect(d.lines.creo).toMatch(/Creo que es|No lo sé/);
    expect(d.lines.haria.length).toBeGreaterThan(20);
    expect(d.exposure).toBeGreaterThan(0);
  });
});

// --- Con la base de datos (modo simulado) ------------------------------------------------------------------------------

describe('Google Ads · diagnóstico con la base de datos (modo simulado)', () => {
  const SLUG = 'prueba-ads-paso6-diagnostico';
  let tid = '';
  let userId = 0;
  const cleanup = async () => {
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba Google Ads paso 6', slug: SLUG }).returning();
    tid = t.id;
    const [u] = [...(await db.execute<{ id: number }>(sql`SELECT id FROM users ORDER BY id LIMIT 1`))];
    userId = Number(u?.id ?? 0);
  });
  afterAll(async () => {
    vi.useRealTimers();
    await cleanup();
  });
  const accountId = async (customerId: string) => (await db.select().from(adsAccounts).where(and(eq(adsAccounts.tenantId, tid), eq(adsAccounts.customerId, customerId))))[0].id;

  it('sombra: diagnostica los escenarios simulados, no crea el hallazgo 13, se puntúa, y con el interruptor sí lo crea', async () => {
    const { saveCredentials, saveGeneral } = await import('@/lib/ads/settings');
    const { runFullSync, syncSchedules } = await import('@/lib/ads/sync');
    const { runDiagnosis, setDiagnosisEnabled } = await import('@/lib/ads/diagnostics');
    const { evaluateAll } = await import('@/lib/ads/findings');
    const { upsertScore, scoreTotals, diagnosisOn } = await import('@/lib/ads/diagnosis-store');
    // Fecha FIJA para toda la pasada (reloj de JavaScript incluido, para que las pantallas, la puntuación y la descarga
    // vean el mismo día). El simulado dibuja sus escenarios relativos a «hoy», y el único que debe avisar (la clínica:
    // competidor, sin hechos abiertos) depende del día: (1) su subida del CPL queda justo en el umbral (p ≈ α), y del 4
    // al 25 nov 2026 ni se detecta; (2) la «llamadas a cero» de la misma cuenta (paso 5) también va justo (p0 ≈ α) y,
    // cuando se abre, el árbol la cita como hecho y calla, que es lo correcto (no avisa dos veces). Con la hora real la
    // prueba pasaba solo los días en que se daban las dos cosas (26 y 29 nov–1 dic) y falló el 2 dic. El 1 dic 2026
    // a las 17:00 de Madrid (con las conversiones de ayer ya contadas, desde las 15:00; martes, día cerrado, ya desplegado ese día) la clínica avisa con «competencia»; el resto
    // calla por sus hechos y la academia se anota. Si se cambia el simulado, se vuelve a elegir y documentar la fecha.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T16:00:00Z'));
    const now = new Date();
    await saveCredentials(tid, 'SIM', 'prueba');
    // Sin encender la descarga: así ningún proceso se encola y el trabajador del contenedor (con la imagen anterior) no
    // pisa el histórico simulado; runFullSync lo descarga todo en línea con este código.
    await saveGeneral(tid, { syncEnabled: false, historyMonths: 10, agencyEmailDomains: ['kijutech.com'] }, 'prueba');
    expect((await runFullSync(tid, { now })).errors).toEqual([]);
    await saveGeneral(tid, { syncEnabled: false }, 'prueba');
    await syncSchedules(tid);
    await evaluateAll(tid, { mode: 'todas', now });

    const store = await import('@/lib/ads/diagnosis-store');
    const target = await accountId('9990000001');
    const eventId = await store.insertEvent({tenantId:tid, accountId:target, kind:'otro',
      day:'2026-12-01', title:'Contraste', evidence:external[6][1], createdBy:userId});
    expect(await store.deleteEvent(tid,eventId)).toBe(false);
    const r = await runDiagnosis(tid, { force: true, calibrate: true, now });
    expect(r.accounts).toBe(5);
    expect(r.calibrated).toBe(true);
    expect(r.findings).toBe(0); // sombra: nada sale
    const rows = await db.select().from(adsDiagnoses).where(eq(adsDiagnoses.tenantId, tid));
    expect(rows).toHaveLength(5);
    const ids = new Map<string, string>();
    for (const c of ['9990000001', '9990000002', '9990000003', '9990000004', '9990000005']) ids.set(c, await accountId(c));
    const diag = (c: string) => rows.find((x) => x.accountId === ids.get(c))!.diagnosis as unknown as Diagnosis;
    // Clínica: competidor (confianza media como máximo). Abogados: bajada de presupuesto de la agencia.
    const cl = diag('9990000001');
    expect(cl.observations.join(' ')).toContain('spam confirmado');
    expect(diag('9990000002').observations.join(' ')).not.toContain('spam confirmado');
    expect(await store.deleteEvent(tid,eventId,true)).toBe(true);
    // En la fecha fija la clínica es la cuenta que avisa (sin hechos abiertos que la tapen); si no, revisar la fecha.
    expect(cl.wouldAlert, 'clínica: ' + JSON.stringify({ s: cl.status, k: cl.kpi, facts: cl.facts })).toBe(true);
    expect(cl.kpi, JSON.stringify(cl.causes.map((x) => [x.kind, x.confidence]))).not.toBeNull();
    expect(cl.causes.some((x) => x.kind === 'competencia' && x.confidence !== 'alta'), JSON.stringify({ s: cl.status, k: cl.kpi, st: cl.startDay, c: cl.causes.map((x) => [x.kind, x.confidence, x.evidence]), f: cl.decomposition, u: cl.unchecked.map((u) => u.branch), o: cl.observations })).toBe(true);
    const ab = diag('9990000003');
    // Los hechos ya conocidos de los otros pasos (llamadas perdidas, campaña nueva que no arranca) van delante; la primera
    // causa nueva tiene que ser la bajada de presupuesto de la agencia.
    expect(ab.causes.find((x) => x.kind !== 'hecho')?.kind, JSON.stringify(ab.causes.map((x) => [x.kind, x.confidence, x.label]))).toBe('cambio_propio');
    // Fontanería: la medición rota ya es un hecho (hallazgo 12): se cita y no se avisa dos veces.
    const fo = diag('9990000002');
    expect(fo.facts.some((f) => f.kind === 'medicion_rota'), 'fonta ' + JSON.stringify(fo.facts)).toBe(true);
    // Reformas: PUJ-03 (posible efecto del 17 ago) y la PMax parada como hecho.
    const re = diag('9990000004');
    expect(re.observations.some((o) => o.startsWith('PUJ-03')), 'reformas ' + JSON.stringify(re.observations)).toBe(true);
    // Academia: festivo simulado de ayer → se anota; y la acción de la MCC madura despacio (curva medida).
    const ac = diag('9990000005');
    expect(ac.status, JSON.stringify([ac.reason, ac.numbers])).toBe('anotado');
    expect(ac.numbers.curvaMedida).toBe('sí');
    // Nada de hallazgo 13 en sombra.
    expect((await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.kind, 'caida_leads')))).length).toBe(0);
    // Puntuación (una por persona; la segunda la sustituye).
    const clinicRow = rows.find((x) => x.accountId === ids.get('9990000001'))!;
    await upsertScore(tid, clinicRow.id, userId, 'no_se', null);
    await upsertScore(tid, clinicRow.id, userId, 'acertado', 'Sí, entró una cadena nueva');
    expect(await scoreTotals(tid, new Date(Date.now() - 86_400_000))).toEqual({ acertado: 1 });
    // Interruptor encendido: el 13 aparece como hallazgo normal (con el diagnóstico enlazado); apagado, se cierra.
    await setDiagnosisEnabled(tid, true, 'prueba');
    const on = await runDiagnosis(tid, { force: true, now });
    expect(on.findings).toBeGreaterThan(0);
    const f13 = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.kind, 'caida_leads')));
    expect(f13.length).toBe(on.findings);
    expect((f13[0].evidence as { lines?: string[] }).lines?.[0]).toMatch(/^Qué pasa\./);
    const linked = await diagnosisOn(f13[0].accountId!, clinicRow.asOf);
    expect(linked?.findingId).toBe(f13[0].id);
    // Pantallas: sombra (estadísticas, calibración, calendario) y Hallazgo (por id de diagnóstico y por id de hallazgo).
    const { shadowView, hallazgoView, shadowBadge } = await import('@/lib/ads/diagnosis-views');
    const sv = await shadowView(tid, userId);
    expect(sv.enabled).toBe(true);
    expect(sv.state.calibration?.grid.length).toBeGreaterThan(0);
    expect(sv.items.length).toBeGreaterThan(0);
    expect(sv.platform.some((p) => p.day === '2026-08-17')).toBe(true);
    expect((await shadowBadge(tid, userId))?.enabled).toBe(true);
    const hv = await hallazgoView(tid, clinicRow.id, userId);
    expect(hv?.diagnosis?.lines.que).toBeTruthy();
    expect(hv?.myScore?.score).toBe('acertado');
    expect(hv?.links.some((l) => l.url.includes('ads.google.com'))).toBe(true);
    const hf = await hallazgoView(tid, f13[0].id, userId);
    expect(hf?.finding?.kind).toBe('caida_leads');
    expect(hf?.diagnosis).not.toBeNull();
    expect(await hallazgoView(tid, '00000000-0000-0000-0000-000000000000', userId)).toBeNull();
    // Calendario: un cierre apuntado en la cuenta lo ve el árbol en la pasada siguiente.
    const { insertEvent, eventsFor } = await import('@/lib/ads/diagnosis-store');
    await insertEvent({ tenantId: tid, accountId: ids.get('9990000002')!, kind: 'cierre', day: '2026-08-01', endDay: '2026-08-31', title: 'Vacaciones de agosto', measuredForLeads: false, createdBy: userId });
    expect((await eventsFor(tid, ids.get('9990000002')!, '2026-08-10', '2026-08-12')).length).toBe(1);
    expect((await eventsFor(tid, ids.get('9990000001')!, '2026-08-10', '2026-08-12')).length).toBe(0);
    await setDiagnosisEnabled(tid, false, 'prueba');
    const after = await db.select().from(adsFindings).where(and(eq(adsFindings.tenantId, tid), eq(adsFindings.kind, 'caida_leads'), eq(adsFindings.status, 'abierto')));
    expect(after).toHaveLength(0);
    // Encenderlo otra vez sin rehacer el árbol (ya hay diagnóstico de hoy): la pasada normal pone el 13 al día.
    await setDiagnosisEnabled(tid, true, 'prueba');
    const again = await runDiagnosis(tid, { now });
    expect(again.findings).toBeGreaterThan(0);
    await setDiagnosisEnabled(tid, false, 'prueba');
    // El interruptor y la calibración conviven en state.diagnosis sin pisarse.
    const { getSettingsRow } = await import('@/lib/ads/store');
    const st = ((await getSettingsRow(tid))?.state as { diagnosis?: { enabled?: boolean; calibration?: unknown } }).diagnosis;
    expect(st?.enabled).toBe(false);
    expect(st?.calibration).toBeTruthy();
  }, 240_000);
});
