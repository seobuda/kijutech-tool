// Módulo Google Ads · modo simulado de planificación (paso 10 y paso final). NUNCA sale a internet. Lo usa sim.ts para las
// consultas `plan_*` y plan.ts para las fuentes que no son de Google Ads (Analytics, Search Console, velocidad y texto de
// las páginas), siempre deterministas.
//
// Un caso de cada cosa:
//  - Clínica (sanidad): superlativo y «sin dolor garantizado» en un anuncio (ANU-06), audiencia en «segmentación» y lista
//    propia en sector sensible (EST-05), una página del blog con gasto y sin conversiones (LAN-05), términos de PMax que
//    convierten y no son exacta (GOO-02), Display dentro de Búsqueda (GOO-05, del paso 3).
//  - Fontanería: el móvil convierte mucho peor (PUJ-07), una palabra amplia cara sin conversiones y otra repetida en dos
//    grupos (TER-07), un anuncio con solo 4 titulares y 2 enlaces de sitio (ANU-01), «calderas» y otro teléfono en un
//    anuncio (ANU-07), socios de búsqueda sin conversiones (GOO-05).
//  - Abogados: capacidad llena (NEG-02 → reducción honesta PLAN-03), «Ganamos tu despido» (ANU-06), Cádiz convierte fuera de
//    la zona de la ficha (ESC-06).
//  - Reformas: tope de CPC de la cartera por debajo de lo que cuestan los términos que convierten (PUJ-10), madrugada con
//    gasto y sin conversiones (PUJ-07), oferta caducada (ANU-07), página lenta (LAN-03).
//  - Academia: acuerdo simulado con CPL máximo holgado (ESC-04 cuando el semáforo está en verde), sin llamada ni ubicación
//    (ANU-01), consultas orgánicas sin cobertura de pago (ESC-02).
//  - Referencia del sector: dos clínicas y dos fontanerías «pares» simuladas (solo cifras agregadas de búsqueda sin marca)
//    para que esos sectores lleguen a 3 cuentas; abogados, reformas y academia se quedan sin benchmark (1 cuenta).
import type { ApiRow, AdsQuery } from '@/lib/ads/queries';

export type SimPlanCampaign = { id: string; name: string; type: 'SEARCH' | 'PERFORMANCE_MAX'; cpc: number; cr: number };
export type SimPlanCtx = {
  id: string;
  today: string;
  campaigns: SimPlanCampaign[];
  /** Suma del periodo de una campaña (lo mismo que dan las métricas simuladas). */
  period: (campaignId: string, from: string, to: string) => { cost: number; clicks: number; conv: number; impressions: number };
};

const micros = (v: number) => String(Math.round(v * 1_000_000));
const r2 = (v: number) => Math.round(v * 100) / 100;
const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Perfil simulado de planificación por cuenta (las simuladas no tienen cliente ni acuerdo real). */
export const SIM_PLAN_PROFILE: Record<string, { b: number; capacityPerWeek: number | null; cplMax: number | null; sectorKey: string }> = {
  '9990000001': { b: 0.75, capacityPerWeek: 20, cplMax: null, sectorKey: 'dental' },
  '9990000002': { b: 0.55, capacityPerWeek: 30, cplMax: null, sectorKey: 'fontaneria' },
  '9990000003': { b: 0.85, capacityPerWeek: 5, cplMax: null, sectorKey: 'abogados' },
  '9990000004': { b: 0.6, capacityPerWeek: null, cplMax: null, sectorKey: 'reformas' },
  '9990000005': { b: 0.92, capacityPerWeek: 15, cplMax: 30, sectorKey: 'academia' }
};

/** Pares simulados de la referencia del sector: búsqueda sin marca, 90 días. Nunca son cuentas: solo cifras. */
export const SIM_SECTOR_PEERS: { accountKey: string; sector: string; campaignType: string; impressions: number; clicks: number; cost: number; conversions: number }[] = [
  { accountKey: 'sim-par-dental-1', sector: 'dental', campaignType: 'SEARCH', impressions: 52_000, clicks: 2_300, cost: 4_600, conversions: 120 },
  { accountKey: 'sim-par-dental-2', sector: 'dental', campaignType: 'SEARCH', impressions: 31_000, clicks: 1_500, cost: 2_550, conversions: 66 },
  { accountKey: 'sim-par-fonta-1', sector: 'fontaneria', campaignType: 'SEARCH', impressions: 40_000, clicks: 2_600, cost: 6_500, conversions: 250 },
  { accountKey: 'sim-par-fonta-2', sector: 'fontaneria', campaignType: 'SEARCH', impressions: 22_000, clicks: 1_200, cost: 3_300, conversions: 96 }
];

type Kw = [text: string, match: string, qs: number | null, creative: string, postClick: string, ctr: string, costShare: number, convShare: number, adGroup: number];
const KEYWORDS: Record<string, Kw[]> = {
  '1100001': [['implantes dentales', 'PHRASE', 7, 'AVERAGE', 'ABOVE_AVERAGE', 'AVERAGE', 0.6, 0.7, 1], ['clinica dental', 'BROAD', 4, 'BELOW_AVERAGE', 'AVERAGE', 'BELOW_AVERAGE', 0.4, 0.3, 2]],
  '2200001': [['fontanero urgente', 'PHRASE', 8, 'ABOVE_AVERAGE', 'AVERAGE', 'ABOVE_AVERAGE', 0.45, 0.6, 1], ['desatascos', 'BROAD', 6, 'AVERAGE', 'AVERAGE', 'AVERAGE', 0.3, 0.4, 2], ['fontanero', 'BROAD', 3, 'BELOW_AVERAGE', 'BELOW_AVERAGE', 'BELOW_AVERAGE', 0.25, 0, 2]],
  '2200002': [['reforma baño', 'PHRASE', 6, 'AVERAGE', 'AVERAGE', 'AVERAGE', 0.6, 0.7, 1], ['reforma baño', 'PHRASE', null, 'AVERAGE', 'AVERAGE', 'AVERAGE', 0.4, 0.3, 2]],
  '3300001': [['abogado despido', 'PHRASE', 7, 'AVERAGE', 'ABOVE_AVERAGE', 'AVERAGE', 0.7, 0.75, 1], ['indemnizacion despido', 'BROAD', 5, 'AVERAGE', 'BELOW_AVERAGE', 'AVERAGE', 0.3, 0.25, 2]],
  '3300002': [['abogado accidente laboral', 'EXACT', 8, 'ABOVE_AVERAGE', 'AVERAGE', 'ABOVE_AVERAGE', 1, 1, 1]],
  '4400001': [['reformas', 'BROAD', 5, 'AVERAGE', 'BELOW_AVERAGE', 'AVERAGE', 0.6, 0.55, 1], ['reforma cocina', 'PHRASE', 7, 'AVERAGE', 'AVERAGE', 'AVERAGE', 0.4, 0.45, 2]],
  '5500001': [['academia ingles', 'PHRASE', 9, 'ABOVE_AVERAGE', 'ABOVE_AVERAGE', 'ABOVE_AVERAGE', 0.7, 0.8, 1], ['curso ingles', 'BROAD', 6, 'AVERAGE', 'AVERAGE', 'AVERAGE', 0.3, 0.2, 2]]
};

const ADS: Record<string, { g: number; h: string[]; d: string[] }[]> = {
  '1100001': [
    { g: 1, h: ['Implantes dentales en Bilbao', 'Los mejores implantes de Bilbao', 'Implantes sin dolor garantizado', 'Clínica Dental Norte', 'Primera visita sin compromiso', 'Pide cita hoy'], d: ['Implantes, ortodoncia y limpieza en Bilbao y Getxo.', 'Equipo propio. Pide cita en Clínica Dental Norte.'] },
    { g: 2, h: ['Clínica dental en Bilbao', 'Ortodoncia y limpieza', 'Dental Norte en Getxo', 'Pide tu cita', 'Atención de lunes a viernes'], d: ['Tu clínica dental en Bilbao, Getxo y Barakaldo.', 'Llámanos o pide cita en la web.'] }
  ],
  '2200001': [
    { g: 1, h: ['Fontanero urgente en Madrid', 'Desatascos 24 horas', 'Fontanería Rápida', 'Llegamos en 30 minutos', 'Presupuesto sin compromiso'], d: ['Fontaneros en Madrid y Alcobendas, todos los días.', 'Urgencias y desatascos. Llama ya.'] },
    { g: 2, h: ['Desatascos en Madrid', 'Fontanero en Alcobendas', 'Reparamos calderas', 'Fontanería Rápida'], d: ['Reparamos calderas y tuberías. Llama al 910 999 999.', 'Urgencias en Madrid capital y Alcobendas.'] }
  ],
  '2200002': [
    { g: 1, h: ['Reforma de baño en Madrid', 'Cambio de bañera por plato', 'Presupuesto en 24 horas', 'Fontanería Rápida', 'Reformas de baño'], d: ['Reformamos tu baño en Madrid.', 'Plato de ducha, mamparas y alicatado.'] },
    { g: 2, h: ['Reformas de baño', 'Baño nuevo en Madrid', 'Pide presupuesto', 'Fontanería Rápida', 'Plato de ducha'], d: ['Reforma completa del baño.', 'Te asesoramos sin compromiso.'] }
  ],
  '3300001': [
    { g: 1, h: ['Abogado de despidos en Sevilla', 'Ganamos tu despido', 'Abogados Laboral', 'Primera consulta', 'Calcula tu indemnización'], d: ['Despidos y accidentes laborales en Sevilla.', 'Abogados especialistas en derecho laboral.'] },
    { g: 2, h: ['Indemnización por despido', 'Abogado laboral en Sevilla', 'Abogados Laboral', 'Consulta tu caso', 'Te llamamos hoy'], d: ['Revisamos tu carta de despido.', 'Especialistas en laboral en Sevilla y provincia.'] }
  ],
  '3300002': [{ g: 1, h: ['Abogado accidente laboral', 'Abogados Laboral Sevilla', 'Reclama tu accidente', 'Consulta tu caso', 'Especialistas en laboral'], d: ['Accidentes laborales en Sevilla y provincia.', 'Te ayudamos a reclamar.'] }],
  '4400001': [
    { g: 1, h: ['Reformas en Valencia', 'Reformas Integrales Levante', 'Solo hasta el {CADUCADA}', 'Presupuesto sin compromiso', 'Cocinas y baños'], d: ['Reformas de cocina y baño en Valencia.', 'Equipo propio y plazos cerrados.'] },
    { g: 2, h: ['Reforma de cocina en Valencia', 'Cocinas a medida', 'Reformas Integrales Levante', 'Pide presupuesto', 'Valencia y área metropolitana'], d: ['Tu cocina nueva en Valencia.', 'Diseño y obra con un solo equipo.'] }
  ],
  '5500001': [
    { g: 1, h: ['Academia de inglés en Zaragoza', 'Inglés para adultos y niños', 'Academia Centro', 'Prueba de nivel', 'Grupos reducidos'], d: ['Cursos de inglés en Zaragoza para todas las edades.', 'Clases presenciales en Academia Centro.'] },
    { g: 2, h: ['Curso de inglés en Zaragoza', 'Inglés para niños', 'Academia Centro', 'Matrícula abierta', 'Clases de inglés'], d: ['Aprende inglés en Zaragoza.', 'Horarios de mañana y tarde.'] }
  ]
};
/** Los anuncios de una campaña; la oferta caducada siempre acabó hace un mes, sea la fecha que sea. */
const anuncios = (id: string, today: string) => {
  const caducada = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(addDays(today, -30)));
  return (ADS[id] ?? []).map((a) => ({ ...a, h: a.h.map((t) => t.replace('{CADUCADA}', caducada)) }));
};
const SITELINKS: Record<string, number> = { '1100001': 4, '2200001': 2, '2200002': 4, '3300001': 4, '3300002': 4, '4400001': 4, '5500001': 4 };
const CALL: Record<string, boolean> = { '9990000001': true, '9990000002': true, '9990000003': true, '9990000004': true, '9990000005': false };
const landingUrl = (accId: string, campaignId: string) => `https://sim${accId.slice(-1)}.example/${campaignId}?utm_source=google&utm_medium=cpc`;

function win(ctx: SimPlanCtx, q: AdsQuery, fallbackDays = 90): { from: string; to: string } {
  return { from: String(q.params.from ?? addDays(ctx.today, -fallbackDays)), to: String(q.params.to ?? addDays(ctx.today, -1)) };
}

/** Respuestas a las consultas `plan_*`. null = no es de planificación. */
export function planSimRows(ctx: SimPlanCtx, query: AdsQuery): ApiRow[] | null {
  const search = ctx.campaigns.filter((c) => c.type === 'SEARCH');
  const prof = SIM_PLAN_PROFILE[ctx.id];
  switch (query.key) {
    case 'plan_simulations':
      return ctx.campaigns.flatMap((c) => {
        const p = ctx.period(c.id, addDays(ctx.today, -30), addDays(ctx.today, -1));
        if (p.cost <= 0 || p.conv <= 0) return [];
        const dayCost = p.cost / 30;
        const dayConv = p.conv / 30;
        const b = prof?.b ?? 0.7;
        const points = [0.6, 0.8, 1, 1.25, 1.5].map((f) => ({ budgetAmountMicros: micros(dayCost * 1.2 * f), costMicros: micros(dayCost * f), biddableConversions: r2(dayConv * f ** b), clicks: String(Math.round((p.clicks / 30) * f ** 0.9)), impressions: String(Math.round((p.impressions / 30) * f ** 0.8)) }));
        const sims: ApiRow[] = [{ campaignSimulation: { campaignId: c.id, type: 'BUDGET', modificationMethod: 'UNIFORM', startDate: addDays(ctx.today, -7), endDate: addDays(ctx.today, -1), budgetPointList: { points } } }];
        // Como en producción (2 dic 2026): una campaña de búsqueda trae TARGET_CPA en UNIFORM y en SCALING a la vez.
        if (c.type === 'SEARCH') {
          const cpa = p.cost / p.conv;
          const cpaPoints = (scale: boolean) => [0.8, 1, 1.2].map((f) => ({ ...(scale ? { targetCpaScalingModifier: f } : { targetCpaMicros: micros(cpa * f) }), costMicros: micros(dayCost * f ** 0.8), biddableConversions: r2(dayConv * f ** 0.4), clicks: String(Math.round((p.clicks / 30) * f ** 0.7)), impressions: String(Math.round((p.impressions / 30) * f ** 0.6)) }));
          for (const method of ['UNIFORM', 'SCALING'] as const) sims.push({ campaignSimulation: { campaignId: c.id, type: 'TARGET_CPA', modificationMethod: method, startDate: addDays(ctx.today, -7), endDate: addDays(ctx.today, -1), targetCpaPointList: { points: cpaPoints(method === 'SCALING') } } });
        }
        return sims;
      });
    case 'plan_quality':
    case 'plan_keywords': {
      const w = win(ctx, query, query.key === 'plan_quality' ? 30 : 90);
      return search.flatMap((c) => {
        const p = ctx.period(c.id, w.from, w.to);
        return (KEYWORDS[c.id] ?? []).map(([text, match, qs, creative, postClick, ctr, cs, vs, g], i) => ({
          campaign: { id: c.id },
          adGroup: { id: `${c.id}${g}` },
          adGroupCriterion: { criterionId: String(700 + i), keyword: { text, matchType: match }, ...(query.key === 'plan_quality' ? { qualityInfo: { ...(qs === null ? {} : { qualityScore: qs }), creativeQualityScore: creative, postClickQualityScore: postClick, searchPredictedCtr: ctr } } : {}) },
          metrics: { impressions: String(Math.round(p.impressions * cs)), clicks: String(Math.round(p.clicks * cs)), costMicros: micros(p.cost * cs), conversions: r2(p.conv * vs) }
        }));
      });
    }
    case 'plan_ads':
      return search.flatMap((c) =>
        anuncios(c.id, ctx.today).map((ad, i) => ({
          campaign: { id: c.id },
          adGroup: { id: `${c.id}${ad.g}`, name: `Grupo ${ad.g} · ${c.name}` },
          adGroupAd: { adStrength: ad.h.length < 5 ? 'POOR' : 'GOOD', ad: { id: `${c.id}${i}9`, type: 'RESPONSIVE_SEARCH_AD', finalUrls: [landingUrl(ctx.id, c.id)], responsiveSearchAd: { headlines: ad.h.map((text) => ({ text })), descriptions: ad.d.map((text) => ({ text })) } } }
        }))
      );
    case 'plan_asset_perf': {
      const w = win(ctx, query, 30);
      return search.flatMap((c) =>
        anuncios(c.id, ctx.today).flatMap((ad) => {
          const p = ctx.period(c.id, w.from, w.to);
          return ad.h.slice(0, 3).map((text, k) => {
            const weak = ctx.id === '9990000002' && c.id === '2200001' && ad.g === 1 && k === 2;
            const imp = Math.max(1200, Math.round(p.impressions / 3));
            const clicks = weak ? Math.round(imp * 0.005) : Math.round(imp * 0.06);
            return { campaign: { id: c.id }, adGroup: { id: `${c.id}${ad.g}` }, asset: { id: `${c.id}${ad.g}${k}`, textAsset: { text } }, adGroupAdAssetView: { fieldType: 'HEADLINE', performanceLabel: weak ? 'LOW' : k === 0 ? 'BEST' : 'GOOD' }, metrics: { impressions: String(imp), clicks: String(clicks), conversions: r2(clicks * c.cr) } };
          });
        })
      );
    }
    case 'plan_assets_campaign':
      return search.flatMap((c) => [
        ...Array.from({ length: SITELINKS[c.id] ?? 4 }, () => ({ campaign: { id: c.id }, campaignAsset: { fieldType: 'SITELINK', status: 'ENABLED' } })),
        ...(CALL[ctx.id] ? [{ campaign: { id: c.id }, campaignAsset: { fieldType: 'CALL', status: 'ENABLED' } }] : [])
      ]);
    case 'plan_assets_customer':
      return [];
    case 'plan_audiences':
      return ctx.id === '9990000001' ? [{ campaign: { id: '1100001', name: 'Búsqueda · Implantes', advertisingChannelType: 'SEARCH' }, adGroup: { id: '11000011', name: 'Grupo 1 · Búsqueda · Implantes', targetingSetting: { targetRestrictions: [{ targetingDimension: 'AUDIENCE', bidOnly: false }] } }, adGroupCriterion: { type: 'USER_LIST', criterionId: '990001' } }] : [];
    case 'plan_segments': {
      const w = win(ctx, query, 90);
      const out: ApiRow[] = [];
      for (const c of ctx.campaigns) {
        const p = ctx.period(c.id, w.from, w.to);
        if (p.clicks <= 0) continue;
        // Reparto: móvil 60 %, ordenador 35 %, tableta 5 %; en Urgencias el móvil convierte mucho peor.
        const devices: [string, number, number][] = c.id === '2200001' ? [['MOBILE', 0.6, 0.25], ['DESKTOP', 0.35, 0.7], ['TABLET', 0.05, 0.05]] : [['MOBILE', 0.6, 0.6], ['DESKTOP', 0.35, 0.35], ['TABLET', 0.05, 0.05]];
        const blocks: [number, number, number][] = ctx.id === '9990000004' && c.id === '4400001' ? [[2, 0.08, 0], [12, 0.92, 1]] : [[3, 0.04, 0.04], [12, 0.96, 0.96]];
        for (const [dev, ds, dv] of devices)
          for (const [hour, hs, hv] of blocks)
            out.push({ campaign: { id: c.id }, segments: { device: dev, dayOfWeek: 'MONDAY', hour }, metrics: { clicks: String(Math.round(p.clicks * ds * hs)), costMicros: micros(p.cost * ds * hs), conversions: r2(p.conv * dv * hv) } });
      }
      return out;
    }
    case 'plan_geo': {
      if (ctx.id !== '9990000003') return [];
      const w = win(ctx, query, 90);
      const p = ctx.period('3300001', w.from, w.to);
      return [
        { campaign: { id: '3300001' }, segments: { geoTargetCity: 'geoTargetConstants/9100001' }, userLocationView: { targetingLocation: true }, metrics: { clicks: String(Math.round(p.clicks * 0.85)), costMicros: micros(p.cost * 0.85), conversions: r2(p.conv * 0.8) } },
        { campaign: { id: '3300001' }, segments: { geoTargetCity: 'geoTargetConstants/9100002' }, userLocationView: { targetingLocation: false }, metrics: { clicks: String(Math.round(p.clicks * 0.15)), costMicros: micros(p.cost * 0.15), conversions: Math.max(4, r2(p.conv * 0.2)) } }
      ];
    }
    case 'plan_geo_names': {
      const names: Record<string, string> = { '9100001': 'Sevilla', '9100002': 'Cádiz' };
      return String(query.params.ids ?? '')
        .split(',')
        .filter((id) => names[id])
        .map((id) => ({ geoTargetConstant: { id, name: names[id], canonicalName: `${names[id]},Spain`, targetType: 'City' } }));
    }
    case 'plan_landing': {
      const w = win(ctx, query, 90);
      const rows: ApiRow[] = ctx.campaigns.map((c) => {
        const p = ctx.period(c.id, w.from, w.to);
        return { landingPageView: { unexpandedFinalUrl: landingUrl(ctx.id, c.id) }, metrics: { clicks: String(p.clicks), costMicros: micros(p.cost), conversions: r2(p.conv) } };
      });
      if (ctx.id === '9990000001') rows.push({ landingPageView: { unexpandedFinalUrl: 'https://sim1.example/blog/cuidados-implantes' }, metrics: { clicks: '160', costMicros: micros(300), conversions: 0 } });
      return rows;
    }
    case 'plan_placements': return [];
    case 'plan_bid_caps':
      return ctx.id === '9990000004' ? [{ biddingStrategy: { id: '4440001', name: 'CPA objetivo reformas', type: 'TARGET_CPA', targetCpa: { cpcBidCeilingMicros: micros(0.9) } } }] : [];
    default:
      return detailSimRows(ctx, query);
  }
}

// --- Rediseño E6: rendimiento por grupo, palabra y anuncio --------------------------------------------------------------
// Mismas palabras (con su reparto del coste y las conversiones) y anuncios que la planificación, día a día, para que la suma
// de las piezas cuadre con la campaña. Solo Búsqueda (PMax no tiene grupos de anuncios ni palabras clave).

const daysBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
};
const groupsOf = (campaignId: string) => [...new Set((KEYWORDS[campaignId] ?? []).map((k) => k[8]))];
const groupShare = (campaignId: string, g: number) => (KEYWORDS[campaignId] ?? []).filter((k) => k[8] === g);
const share = (kws: Kw[], field: 6 | 7) => kws.reduce((s, k) => s + (k[field] as number), 0);
const metricsRow = (p: { cost: number; clicks: number; conv: number; impressions: number }, cs: number, vs: number) => ({
  impressions: String(Math.round(p.impressions * cs)),
  clicks: String(Math.round(p.clicks * cs)),
  costMicros: micros(p.cost * cs),
  conversions: r2(p.conv * vs),
  conversionsValue: 0
});

function detailSimRows(ctx: SimPlanCtx, query: AdsQuery): ApiRow[] | null {
  const search = ctx.campaigns.filter((c) => c.type === 'SEARCH');
  const from = String(query.params.from ?? addDays(ctx.today, -7));
  const to = String(query.params.to ?? addDays(ctx.today, -1));
  const perDay = (fn: (c: SimPlanCampaign, day: string, p: ReturnType<SimPlanCtx['period']>) => ApiRow[]) =>
    search.flatMap((c) =>
      daysBetween(from, to).flatMap((day) => {
        const p = ctx.period(c.id, day, day);
        return p.impressions > 0 ? fn(c, day, p) : [];
      })
    );
  switch (query.key) {
    case 'detail_ad_group_daily':
      return perDay((c, day, p) =>
        groupsOf(c.id).map((g) => {
          const kws = groupShare(c.id, g);
          return { campaign: { id: c.id }, adGroup: { id: `${c.id}${g}`, name: `Grupo ${g} · ${c.name}`, status: 'ENABLED' }, segments: { date: day }, metrics: metricsRow(p, share(kws, 6), share(kws, 7)) };
        })
      );
    case 'detail_keyword_daily':
      return perDay((c, day, p) =>
        (KEYWORDS[c.id] ?? []).map(([text, match, , , , , cs, vs, g], i) => ({
          campaign: { id: c.id },
          adGroup: { id: `${c.id}${g}` },
          adGroupCriterion: { criterionId: String(700 + i), status: 'ENABLED', keyword: { text, matchType: match } },
          segments: { date: day },
          metrics: metricsRow(p, cs, vs)
        }))
      );
    case 'detail_ad_daily':
      return perDay((c, day, p) => {
        const ads = anuncios(c.id, ctx.today);
        return ads.map((ad, i) => {
          const kws = groupShare(c.id, ad.g);
          const n = ads.filter((x) => x.g === ad.g).length || 1;
          return {
            campaign: { id: c.id },
            adGroup: { id: `${c.id}${ad.g}` },
            adGroupAd: { status: 'ENABLED', adStrength: ad.h.length < 5 ? 'POOR' : 'GOOD', ad: { id: `${c.id}${i}9`, type: 'RESPONSIVE_SEARCH_AD', finalUrls: [landingUrl(ctx.id, c.id)], responsiveSearchAd: { headlines: ad.h.map((text) => ({ text })) } } },
            segments: { date: day },
            metrics: metricsRow(p, share(kws, 6) / n, share(kws, 7) / n)
          };
        });
      });
    case 'detail_segment_daily': {
      // Reparto fijo: móvil 62 %, ordenador 33 %, tableta 5 %; Búsqueda 90 %, socios de búsqueda 10 % (PMax: «MIXED»).
      const split: [string, string, number, number][] = [
        ['MOBILE', 'SEARCH', 0.56, 0.5],
        ['MOBILE', 'SEARCH_PARTNERS', 0.06, 0.03],
        ['DESKTOP', 'SEARCH', 0.3, 0.42],
        ['DESKTOP', 'SEARCH_PARTNERS', 0.03, 0.02],
        ['TABLET', 'SEARCH', 0.05, 0.03]
      ];
      return ctx.campaigns.flatMap((c) =>
        daysBetween(from, to).flatMap((day) => {
          const p = ctx.period(c.id, day, day);
          if (p.impressions <= 0) return [];
          return split.map(([device, network, cs, vs]) => ({ campaign: { id: c.id }, segments: { date: day, device, adNetworkType: c.type === 'SEARCH' ? network : 'MIXED' }, metrics: metricsRow(p, cs, vs) }));
        })
      );
    }
    case 'detail_ad_group_window':
    case 'detail_keyword_window': {
      const byKeyword = query.key === 'detail_keyword_window';
      return search.flatMap((c) => {
        const p = ctx.period(c.id, from, to);
        if (p.impressions <= 0) return [];
        const pieces: { g: number; id: string | null; cs: number; i: number }[] = byKeyword ? (KEYWORDS[c.id] ?? []).map((k, i) => ({ g: k[8], id: String(700 + i), cs: k[6], i })) : groupsOf(c.id).map((g, i) => ({ g, id: null, cs: share(groupShare(c.id, g), 6), i }));
        return pieces.map(({ g, id, cs, i }) => {
          // Una palabra con poca presencia cae en el centinela de Google («menos del 10 %»).
          const is = cs < 0.3 ? 0.0999 : Math.min(0.9001, 0.35 + (i % 4) * 0.12);
          return {
            campaign: { id: c.id },
            adGroup: { id: `${c.id}${g}` },
            ...(id ? { adGroupCriterion: { criterionId: id } } : {}),
            metrics: { impressions: String(Math.round(p.impressions * cs)), clicks: String(Math.round(p.clicks * cs)), searchImpressionShare: is, searchTopImpressionShare: r2(0.55 + (i % 3) * 0.1), searchAbsoluteTopImpressionShare: r2(0.2 + (i % 3) * 0.08), searchRankLostImpressionShare: is === 0.0999 ? 0.9001 : r2(Math.max(0, 0.9 - is)) }
          };
        });
      });
    }
    default:
      return null;
  }
}

// --- Fuentes que no son de Google Ads (simuladas) --------------------------------------------------------------------

export function simGa4(ctx: SimPlanCtx, from: string, to: string): { day: string; sessions: number }[] {
  const out: { day: string; sessions: number }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const clicks = ctx.campaigns.reduce((s, c) => s + ctx.period(c.id, d, d).clicks, 0);
    // Fontanería: tres días con clics que no llegan a la web (picos sin sesión).
    const spike = ctx.id === '9990000002' && [3, 9, 15].some((k) => d === addDays(ctx.today, -k));
    out.push({ day: d, sessions: Math.max(0, Math.round(clicks * (spike ? 0.3 : 0.92))) });
  }
  return out;
}

export function simGsc(ctx: SimPlanCtx): { query: string; clicks: number; impressions: number; position: number }[] {
  switch (ctx.id) {
    case '9990000001':
      return [{ query: 'implantes dentales bilbao', clicks: 40, impressions: 900, position: 2.4 }, { query: 'clinica dental norte', clicks: 120, impressions: 400, position: 1.1 }];
    case '9990000002':
      return [{ query: 'fontanero alcobendas', clicks: 15, impressions: 600, position: 8.5 }];
    case '9990000005':
      return [{ query: 'intercambio de idiomas zaragoza', clicks: 25, impressions: 700, position: 4.2 }, { query: 'academia ingles zaragoza', clicks: 60, impressions: 1500, position: 3.1 }];
    default:
      return [];
  }
}

export function simSpeed(ctx: SimPlanCtx): { url: string; lcpMs: number | null; inpMs: number | null; cls: number | null }[] {
  return ctx.campaigns.map((c) => ({ url: landingUrl(ctx.id, c.id), lcpMs: ctx.id === '9990000004' ? 4200 : 1900, inpMs: ctx.id === '9990000004' ? 340 : 120, cls: 0.05 }));
}

export function simLandingText(url: string): { title: string; h1: string; text: string; hasTel: boolean; formFields: number | null; mentionsReviews: boolean } {
  const n = url.match(/sim(\d)\.example/)?.[1] ?? '0';
  const by: Record<string, [string, string]> = {
    '1': ['Implantes dentales en Bilbao | Clínica Dental Norte', 'Implantes, ortodoncia y limpieza en Bilbao, Getxo y Barakaldo. Pide cita. Opiniones de pacientes.'],
    '2': ['Fontanero urgente en Madrid | Fontanería Rápida', 'Fontaneros en Madrid y Alcobendas. Urgencias y desatascos todos los días. Reformas de baño.'],
    '3': ['Abogados laboralistas en Sevilla | Abogados Laboral', 'Despidos y accidentes laborales en Sevilla y provincia. Primera consulta.'],
    '4': ['Reformas en Valencia | Reformas Integrales Levante', 'Reformas de cocina y baño en Valencia y área metropolitana. Presupuesto sin compromiso.'],
    '5': ['Academia de inglés en Zaragoza | Academia Centro', 'Inglés para adultos y niños en Zaragoza. Prueba de nivel gratis. Grupos reducidos.']
  };
  const [title, text] = by[n] ?? ['Página', 'Contenido'];
  if (url.includes('/blog/')) return { title: 'Cuidados después de un implante', h1: 'Cuidados después de un implante dental', text: 'Consejos de higiene tras un implante dental. Artículo del blog.', hasTel: false, formFields: null, mentionsReviews: false };
  return { title, h1: title.split('|')[0].trim(), text, hasTel: n !== '4', formFields: n === '3' ? 9 : 4, mentionsReviews: /opiniones/i.test(text) };
}
