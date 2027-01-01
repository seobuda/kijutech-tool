import 'server-only';

// Estrategia SEO · la propuesta (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md). Todo por reglas, sin IA ni gasto: mira
// las 11 áreas, reconoce el caso, elige temas reales y reparte las horas del contrato. Proponer no encarga nada.
import { and, avg, desc, eq, gte, inArray, isNull, ne, sql } from 'drizzle-orm';
import { agruparIdeas } from '@/lib/seo/demanda/agrupar';
import { db } from '@/lib/db/drizzle';
import { aiJobs, findings, projects, seoCycles, seoJefeProposals, seoMasterPlanItems, seoMasterPlans, seoStrategyProposals, type SeoStrategyProposal, type StrategyBet, type StrategyDoc, type StrategyTopic } from '@/lib/db/schema';
import { latestProjectCrawl } from '@/lib/seo/salud/audit';
import { nextCycleStart, quarterAt } from '@/lib/seo/jefe/ciclo-rules';
import { webPorConectar } from '@/lib/seo/estrategia/web-lista';
import { StrategyError, type ProposalView } from '@/lib/seo/estrategia/contrato';
import { contractOf, eligibilityContext } from '@/lib/seo/estrategia/ciclos';
import { contacts28, searchTraffic, strategyFigures } from '@/lib/seo/estrategia/cifras';
import { getGoal } from '@/lib/seo/estrategia/objetivo';
import { lessonsFor } from '@/lib/seo/estrategia/aprendizaje';
import { BRAIN_OUT } from '@/lib/seo/estrategia/cambio-rules';
import { recognizeCase } from '@/lib/seo/estrategia/caso-rules';
import { reviewAreas } from '@/lib/seo/estrategia/areas-rules';
import { forecastBet } from '@/lib/seo/estrategia/prevision-rules';
import { loadPools, profileOf } from '@/lib/seo/estrategia/temas';
import { urlKey } from '@/lib/seo/inventario/rules';
import { leerGuardado, paginasQueSobran } from '@/lib/seo/paginas/datos';
import { aplicaContexto } from '@/lib/seo/paginas/rules';
import { addDaysTo, allocate, betEvidence, COPY, inline, needsOf, REPEATED, strategyName, whyUnassigned, withManual, withWeeks, type Allocated, type Candidate } from '@/lib/seo/estrategia/propuesta-rules';
import { availableHours, CONTENT_PLAYBOOKS, eligibility, maxBets, playbookOf, PLAYBOOKS, reserveHours, rhythmFor, weeksOf, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';

export type Carry = { lineId: string; bet: StrategyBet }[];
export type BuildOpts = { now?: Date; startsOn?: string; carry?: Carry; /** Apuestas que quien aprueba no quiere. */ exclude?: string[]; /** Las que Brain no incluye por cómo fue el trimestre anterior, con su motivo. */ retire?: { playbook: string; text: string }[]; excludeTopics?: string[]; /** Temas puestos a mano: van los primeros de su apuesta. */ manual?: { playbook: string; topic: StrategyTopic }[] };
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;
const nf = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as unknown as Intl.NumberFormatOptions);
/** Sin horas puestas se calcula con esto, y se dice; no se puede aprobar hasta ponerlas. */
const ASSUMED_HOURS = 10;
/** La siguiente se puede pedir a mano desde cuatro semanas antes del final. */
const ASK_DAYS = 28;
/** Lo que cuesta consultar los resultados de Google de un tema (briefs.ts). */
const SERP_USD = 0.002;

const DROPPED_BET = 'Quitada al revisar la propuesta.';
export const DROPPED_TOPIC = 'Tema quitado al revisar la propuesta.';
/** Lo que quien aprueba ya quitó, y lo que Brain dejó fuera: se respeta al rehacerla. */
export const droppedOf = (doc: StrategyDoc) => ({
  bets: doc.not.filter((n) => n.reason === DROPPED_BET).flatMap((n) => playbookOf(n.title) ?? []),
  retired: doc.not.filter((n) => n.reason.startsWith(BRAIN_OUT)).flatMap((n) => (playbookOf(n.title) ? [{ playbook: playbookOf(n.title)!, text: n.reason.slice(BRAIN_OUT.length) }] : [])),
  topics: doc.not.filter((n) => n.reason === DROPPED_TOPIC).map((n) => n.title)
});

export const activeCycleOf = async (tenantId: string, projectId: string, q: Pick<Tx, 'select'> = db) =>
  (await q.select().from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'activo'))).limit(1))[0] ?? null;

/** Apuesta completa a partir de sus temas ya elegidos. También la usa quien cambia un tema antes de aprobar. */
export function betOf(a: Allocated, i: { startsOn: string; months: number; clicks: number | null; brandSplit: boolean }): StrategyBet {
  const pb = PLAYBOOKS[a.playbook];
  const c = COPY[a.playbook];
  return {
    key: a.playbook,
    playbook: a.playbook,
    params: rhythmFor(a.playbook, a.topics.length, i.months, a.params),
    title: pb.label,
    why: a.masterTitle ? `${c.why} En el rumbo del año: «${a.masterTitle}».` : c.why,
    evidence: betEvidence(a),
    how: c.how,
    brainDoes: c.brain,
    personDoes: c.person,
    checkedBy: c.checked,
    topics: withWeeks(a.topics, i.startsOn, i.months),
    hours: a.hours,
    expect: forecastBet({ playbook: a.playbook, clicks: i.clicks, brandSplit: i.brandSplit, topics: a.topics }),
    signals: [{ ...c.signal, byWeek: Math.min(c.signal.byWeek, weeksOf(i.months)) }],
    changeIf: c.changeIf,
    masterItemId: a.masterItemId,
    carriedFrom: a.carriedFrom
  };
}

/** Frentes del plan de servicio aprobado que tocan en ese trimestre, por prioridad. Vacío si no hay plan. */
async function planFronts(tenantId: string, projectId: string, startsOn: string) {
  const [plan] = await db.select().from(seoMasterPlans).where(and(eq(seoMasterPlans.tenantId, tenantId), eq(seoMasterPlans.projectId, projectId), eq(seoMasterPlans.status, 'aprobado'))).limit(1);
  if (!plan) return [];
  const q = quarterAt(plan.startsOn, new Date(`${startsOn}T00:00:00Z`));
  const rows = await db.select().from(seoMasterPlanItems).where(and(eq(seoMasterPlanItems.tenantId, tenantId), eq(seoMasterPlanItems.planId, plan.id)));
  return rows.filter((r) => r.playbook && r.fromQuarter <= q && r.toQuarter >= q).sort((a, b) => a.priority - b.priority || a.sort - b.sort);
}

/** Coste medio de redactar un artículo en esta cuenta (90 días). Nulo si no se ha hecho ninguno. */
async function articleCost(tenantId: string, now: Date): Promise<number | null> {
  const [r] = await db.select({ usd: avg(aiJobs.estimatedCost) }).from(aiJobs).where(and(eq(aiJobs.tenantId, tenantId), eq(aiJobs.function, 'seo_redactar_articulo'), eq(aiJobs.status, 'completed'), gte(aiJobs.createdAt, new Date(now.getTime() - 90 * 86_400_000))));
  return r?.usd == null ? null : Number(r.usd);
}

/** Calcula la propuesta entera sin guardar nada. */
export async function buildStrategy(tenantId: string, projectId: string, opts: BuildOpts = {}): Promise<StrategyDoc> {
  const now = opts.now ?? new Date();
  const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) throw new StrategyError('Proyecto no encontrado.');
  const active = await activeCycleOf(tenantId, projectId);
  const startsOn = opts.startsOn ?? ymd(nextCycleStart(now, active && active.endsOn >= ymd(now) ? active.endsOn : null));
  const ctx = await eligibilityContext(tenantId, projectId, now);
  const monthly = ctx.monthlyHours;
  if (monthly != null && (availableHours(monthly, 1) ?? 0) <= 0) throw new StrategyError(`Con ${nf(monthly)} h al mes solo hay para arreglos: hacen falta más de 2 h al mes para una estrategia.`, 'horas');

  const [guardado, sobran, traffic, contacts, figures, goal, profile, crawl, open, lessons, fronts] = await Promise.all([
    leerGuardado(tenantId, projectId),
    paginasQueSobran(tenantId, projectId),
    searchTraffic(tenantId, projectId, now),
    contacts28(tenantId, p.clientId, now),
    strategyFigures(tenantId, projectId, now),
    getGoal(tenantId, projectId),
    profileOf(tenantId, projectId),
    latestProjectCrawl(projectId).then((c) => (c?.status === 'hecho' ? c : null)),
    db.select({ kind: findings.kind, severity: findings.severity, n: sql<number>`count(*)::int` }).from(findings).where(and(eq(findings.tenantId, tenantId), eq(findings.projectId, projectId), eq(findings.status, 'abierto'))).groupBy(findings.kind, findings.severity),
    lessonsFor(tenantId, projectId).catch(() => []),
    planFronts(tenantId, projectId, startsOn)
  ]);
  // Por tipo manda la gravedad más alta.
  const rank = ['critico', 'importante', 'aviso', 'info'];
  const kinds = new Map<string, { n: number; severity: string }>();
  for (const f of open) {
    const old = kinds.get(f.kind);
    kinds.set(f.kind, { n: (old?.n ?? 0) + Number(f.n), severity: old && rank.indexOf(old.severity) < rank.indexOf(f.severity) ? old.severity : f.severity });
  }
  const isLocal = ctx.hasGoogleProfile || ctx.zoneConfirmed;
  const kase = recognizeCase({
    hasWeb: ctx.hasWeb,
    hasSearchConsole: ctx.hasSearchConsole,
    clicks: traffic?.clicks ?? null,
    prevClicks: traffic?.prevClicks ?? null,
    lastYear: traffic?.lastYear ?? null,
    impressions: traffic?.impressions ?? null,
    historyDays: traffic?.from ? Math.round((Date.parse(traffic.to) - Date.parse(traffic.from)) / 86_400_000) : null,
    contacts: contacts?.value ?? null,
    isLocal,
    profileGaps: profile ? profile.gaps.length : null,
    dropFinding: kinds.has('seo.traffic_drop_diagnosed'),
    demanda: ctx.demanda
  });
  const max = maxBets(monthly);
  // En caída y con una sola apuesta: un mes para encontrar la causa, y con ella se decide el resto.
  const months = kase.key === 'en_caida' && max === 1 ? 1 : kase.months;
  const starter = kase.key === 'sin_datos';
  const foundations = starter
    ? [...(!ctx.hasWeb ? ['cimientos:web'] : []), ...(ctx.hasWeb && !traffic ? ['cimientos:gsc'] : []), ...(ctx.hasWeb && !crawl ? ['cimientos:revision'] : []), ...(!ctx.servicesConfirmed ? ['cimientos:expediente'] : []), ...(ctx.hasWeb && !contacts ? ['cimientos:contactos'] : []), 'cimientos:plan']
    : kase.key === 'en_caida'
      ? ['cimientos:caida']
      : kase.key === 'en_frio'
        ? [...(!traffic ? ['cimientos:gsc'] : []), ...(!contacts ? ['cimientos:contactos'] : [])]
        : [];
  const contexto = guardado.contexto?.vigente ?? null;
  const pools = withManual(aplicaContexto(await loadPools(tenantId, projectId, { services: ctx.services, zone: ctx.zone, profile, foundations, withPlanItems: starter || ['en_caida', 'en_frio'].includes(kase.key), carryLines: opts.carry?.map((c) => c.lineId), excludeTopics: opts.excludeTopics }), contexto, (u) => sobran.has(urlKey(u))), opts.manual ?? []);
  if (starter && pools.cimientos) pools.cimientos.sort((a, b) => Number(a.key === 'cimientos:plan') - Number(b.key === 'cimientos:plan'));

  const reserve = monthly == null ? r1(reserveHours(ASSUMED_HOURS, months)) : reserveHours(monthly, months);
  const forWork = availableHours(monthly ?? ASSUMED_HOURS, months)!;
  // Reseñas: recomendación con poco tiempo propio, nunca una apuesta (dependen del cliente).
  const reviewHours = isLocal && ctx.hasGoogleProfile && !starter && forWork >= 5 ? Math.min(2, Math.max(0.5, Math.round(forWork * 0.2) / 2)) : 0;

  const el = eligibility(ctx);
  const bag = new Map<PlaybookKey, string>(el.blocked.map((b) => [b.key, b.why]));
  const retired = (opts.retire ?? []).filter((r) => r.playbook in PLAYBOOKS && !opts.exclude?.includes(r.playbook));
  // Lo que contó quien lleva el proyecto: qué no hacer (con sus palabras) y qué va antes.
  const evitar = (contexto?.evitar ?? []).filter((e) => e.apuesta in PLAYBOOKS && e.apuesta !== 'cimientos').map((e) => ({ playbook: e.apuesta as PlaybookKey, cita: e.cita }));
  const subir = (contexto?.subir ?? []).map((e) => e.apuesta as PlaybookKey);
  const excluded = new Set([...(opts.exclude ?? []), ...retired.map((r) => r.playbook), ...evitar.map((e) => e.playbook)]);
  const fromPlan = new Map(fronts.map((f) => [f.playbook as PlaybookKey, f] as const).reverse());
  // El rumbo aprobado adelanta lo suyo, pero no se salta el caso: en una caída no se crea contenido aunque el plan lo diga.
  const order = starter ? (['cimientos'] as PlaybookKey[]) : [...kase.order.filter((k) => k === 'cimientos'), ...fronts.map((f) => f.playbook as PlaybookKey).filter((k) => k !== 'cimientos' && kase.order.includes(k)), ...subir.filter((k) => kase.order.includes(k)), ...kase.order];
  const cands: Candidate[] = [...new Set(order)].flatMap((k): Candidate[] => {
    const topics = pools[k] ?? [];
    if (excluded.has(k) || PLAYBOOKS[k].minMonths > months) return [];
    if (k === 'cimientos' ? !topics.length : bag.has(k)) return [];
    const carry = opts.carry?.find((c) => c.bet.playbook === k);
    const keep = new Set(carry?.bet.topics.map((t) => t.key));
    const front = fromPlan.get(k);
    const { condicionado: _c, ...params } = (front?.params ?? carry?.bet.params ?? {}) as Record<string, unknown>;
    return [{ playbook: k, topics: carry ? [...topics.filter((t) => keep.has(t.key)), ...topics.filter((t) => !keep.has(t.key))] : topics, masterItemId: front?.id ?? null, masterTitle: front?.title ?? null, carriedFrom: carry?.lineId ?? null, params, units: null }];
  });
  const { bets: chosen, out } = allocate(cands, { hours: r1(forWork - reviewHours), max: starter ? 1 : max, months });
  if (!chosen.length) {
    const why = [...evitar.map((e) => `${PLAYBOOKS[e.playbook].label}: por lo que contaste del proyecto.`), ...kase.order.flatMap((k) => (bag.has(k) ? [`${PLAYBOOKS[k].label}: ${bag.get(k)}`] : [])), ...out.map((o) => `${PLAYBOOKS[o.playbook].label}: ${o.reason}`)].slice(0, 3);
    throw new StrategyError(`${opts.exclude?.length || opts.excludeTopics?.length ? 'Sin lo que has quitado, no queda ninguna apuesta posible.' : 'Hoy no hay ninguna apuesta con temas reales.'}${why.length ? ` ${why.join(' ')}` : ''}`);
  }
  const bets = chosen.map((a) => betOf(a, { startsOn, months, clicks: traffic?.clicks ?? null, brandSplit: traffic?.brandSplit ?? false }));
  const keys = bets.map((b) => b.playbook as PlaybookKey);
  const betHours = r1(bets.reduce((a, b) => a + b.hours, 0));
  // Horas del contrato que nadie usa: se dicen, no se rellenan con trabajo sin motivo.
  const free = monthly == null ? 0 : r1(monthly * months - reserve - reviewHours - betHours);
  const unassigned = free >= 1 ? {
    hours: free,
    why: whyUnassigned(bets, [
      ...out.map((o) => ({ title: PLAYBOOKS[o.playbook].label, reason: o.reason })),
      ...(starter ? [] : kase.order.flatMap((k) => (bag.has(k) && !excluded.has(k) ? [{ title: PLAYBOOKS[k].label, reason: bag.get(k)! }] : [])))
    ])
  } : null;

  const areas = reviewAreas({
    open: kinds, crawled: Boolean(crawl), hasWeb: ctx.hasWeb, hasSearchConsole: Boolean(traffic), isLocal, hasGoogleProfile: ctx.hasGoogleProfile,
    profileGaps: profile?.gaps.map((g) => g.label) ?? [], votes: profile?.votes ?? figures.find((f) => f.key === 'resenas')?.value ?? null, rivalVotes: profile?.rivalVotes ?? null,
    servicesConfirmed: ctx.servicesConfirmed, servicesWithoutPage: ctx.servicesWithoutPage ?? 0, topicsWithDemand: pools.contenido_cadencia?.length ?? 0, strikingDistance: ctx.strikingDistance, decliningPages: ctx.decliningPages,
    linkTargets: ctx.linkTargets ?? 0, linkGapDomains: ctx.linkGapDomains, competitorsConfirmed: ctx.competitorsConfirmed, contacts: contacts?.value ?? null, bets: keys
  });

  const rest = out.filter((o) => (pools[o.playbook]?.length ?? 0) > 0);
  const content = bets.filter((b) => CONTENT_PLAYBOOKS.includes(b.playbook as PlaybookKey)).reduce((a, b) => a + b.topics.length, 0);
  const perArticle = content ? await articleCost(tenantId, now) : 0;
  const doc: StrategyDoc = {
    schema: 1,
    name: strategyName(startsOn, months),
    startsOn,
    endsOn: addDaysTo(startsOn, weeksOf(months) * 7 - 1),
    months,
    caseKey: kase.key,
    caseWhy: kase.why,
    summary: starter ? 'Un mes de cimientos: conectar los datos, dejar la base sana y decidir después dónde apostar.' : `${bets.length === 1 ? 'Una apuesta' : `${bets.length} apuestas`}: ${bets.map((b) => inline(b.title)).join(', ')}.`,
    goal,
    baseline: figures,
    bets,
    spare: rest.filter((o) => o.reason !== REPEATED).slice(0, 2).map((o) => ({ title: PLAYBOOKS[o.playbook].label, hours: r1(PLAYBOOKS[o.playbook].hoursPerUnit * Math.min(3, pools[o.playbook]!.length)) })),
    not: [
      ...retired.map((r) => ({ title: PLAYBOOKS[r.playbook as PlaybookKey].label, reason: `${BRAIN_OUT}${r.text}` })),
      ...(opts.exclude ?? []).filter((k) => k in PLAYBOOKS).map((k) => ({ title: PLAYBOOKS[k as PlaybookKey].label, reason: DROPPED_BET })),
      ...evitar.map((e) => ({ title: PLAYBOOKS[e.playbook].label, reason: `Por lo que contaste: «${e.cita.slice(0, 160)}».` })),
      ...kase.not,
      ...rest.map((o) => ({ title: PLAYBOOKS[o.playbook].label, reason: o.reason }))
    ].filter((x, k, all) => all.findIndex((y) => y.title === x.title) === k).slice(0, 8),
    areas,
    needs: needsOf(bets),
    risks: [
      ...(monthly == null ? [`El proyecto no tiene horas al mes: está calculada como si fueran ${ASSUMED_HOURS}. Ponlas antes de aprobar.`] : []),
      ...(!goal ? ['Falta el objetivo del cliente: sin él no se puede aprobar.'] : []),
      ...(traffic && !traffic.brandSplit ? ['Las visitas llevan dentro la marca: no se han podido separar.'] : []),
      ...(!contacts && !starter ? ['No se miden contactos: no se podrá decir cuántos trae.'] : []),
      ...(needsOf(bets).some((n) => n.required) ? ['Si el cliente tarda en dar lo que se le pide, se retrasa.'] : []),
      'Una actualización de Google puede mover los resultados.'
    ],
    changeIf: ['Si el trabajo está hecho y en el doble de su plazo no hay señales, se propone cambiar esa apuesta.', ...(kase.key === 'en_caida' ? [] : ['Si las visitas caen de golpe, primero se busca la causa.'])],
    recommendations: reviewHours ? [{ key: 'resenas', title: 'Ayudar al cliente a pedir reseñas', why: `${profile?.votes != null ? `Tiene ${nf(profile.votes)}${profile.rivalVotes != null ? ` y su competencia, ${nf(profile.rivalVotes)} de mediana` : ''}. ` : ''}Las pide él: nosotros preparamos el material y lo seguimos.`, hours: reviewHours }] : [],
    hours: { monthly, total: monthly == null ? null : r1(monthly * months), bets: betHours, reserve, recommendations: reviewHours, ...(unassigned ? { unassigned } : {}) },
    cost: {
      aiUsd: content ? (perArticle == null ? null : Math.round(perArticle * content * 100) / 100) : 0,
      dataUsd: Math.round(content * SERP_USD * 1000) / 1000,
      note: !content ? 'Sin gasto externo previsto.' : perArticle == null ? 'Aún no se ha redactado ningún artículo en la cuenta: no se sabe el coste de la IA.' : 'Según lo que han costado los artículos de los últimos 90 días.'
    },
    learning: lessons.filter((l) => keys.includes(l.playbook as PlaybookKey)).map((l) => ({ bet: l.playbook, text: l.text, cases: l.cases, clients: l.clients })),
    generatedAt: now.toISOString()
  };
  for (const title of opts.excludeTopics ?? []) doc.not.push({ title, reason: DROPPED_TOPIC });
  const kept = new Set(bets.flatMap((b) => b.topics.map((t) => t.key)));
  for (const { topic } of opts.manual ?? []) if (!kept.has(topic.key)) doc.not.push({ title: topic.title, reason: 'Lo pusiste a mano, pero con este reparto no cabe.' });
  return doc;
}

const OPEN = ['pendiente', 'cambios'];
const notChange = ne(seoStrategyProposals.kind, 'cambio');
export const viewOf = (r: SeoStrategyProposal): ProposalView => ({
  id: r.id, kind: r.kind as ProposalView['kind'], status: r.status as ProposalView['status'], doc: r.doc, change: r.change ?? null, decidedBy: r.decidedBy, decisionReason: r.decisionReason,
  decidedAt: r.decidedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(), waitingStart: r.kind !== 'cambio' && r.status === 'aprobada' && !r.cycleId
});
/** Un solo escritor por proyecto: proponer, aprobar y arrancar se esperan entre sí. */
export const lockProject = (tx: Tx, projectId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`seo_estrategia:${projectId}`}))`);

/** Guarda la propuesta; la que estuviera por decidir caduca. */
export async function saveProposal(tx: Tx, i: { tenantId: string; projectId: string; kind: 'inicial' | 'siguiente'; doc: StrategyDoc; by: string; decisionReason?: string | null; expired: string; carry?: Carry }): Promise<string> {
  const mine = and(eq(seoStrategyProposals.tenantId, i.tenantId), eq(seoStrategyProposals.projectId, i.projectId), notChange);
  await tx.update(seoStrategyProposals).set({ status: 'caducada', decisionReason: i.expired, decidedAt: new Date(), updatedAt: new Date() }).where(and(mine, inArray(seoStrategyProposals.status, OPEN)));
  // Las estrategias que proponía el Jefe por su lado quedan sustituidas por esta.
  await tx
    .update(seoJefeProposals)
    .set({ status: 'caducada', decisionReason: 'La sustituye la nueva propuesta de estrategia.', decidedAt: new Date(), payload: sql`${seoJefeProposals.payload} || '{"pendingCreate": false}'::jsonb` })
    .where(and(eq(seoJefeProposals.tenantId, i.tenantId), eq(seoJefeProposals.projectId, i.projectId), eq(seoJefeProposals.kind, 'ciclo'), sql`(${seoJefeProposals.status} = 'pendiente' OR (${seoJefeProposals.status} = 'aprobada' AND ${seoJefeProposals.payload}->>'pendingCreate' = 'true'))`));
  const [row] = await tx
    .insert(seoStrategyProposals)
    .values({ tenantId: i.tenantId, projectId: i.projectId, kind: i.kind, status: 'pendiente', startsOn: i.doc.startsOn, doc: i.doc, objectiveId: i.doc.goal?.objectiveId ?? null, decisionReason: i.decisionReason ?? null, createdBy: i.by.slice(0, 120) })
    .returning({ id: seoStrategyProposals.id });
  return row.id;
}

/** Prepara la propuesta y la deja por decidir. No crea encargos, tareas ni gasto. */
export async function proposeStrategy(tenantId: string, projectId: string, by: string, opts: BuildOpts & { kind?: 'inicial' | 'siguiente' } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const active = await activeCycleOf(tenantId, projectId);
  const running = active && active.endsOn >= ymd(now);
  if (running && !opts.kind && (Date.parse(active.endsOn) - now.getTime()) / 86_400_000 > ASK_DAYS) throw new StrategyError(`La estrategia actual va hasta el ${new Date(`${active.endsOn}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' })}. La siguiente se puede preparar en sus últimas cuatro semanas.`);
  // Antes de apostar por artículos, las búsquedas que se responden con la misma página van juntas.
  await agruparIdeas(tenantId, projectId, { timeoutMs: 75_000 }).catch((e) => console.error('[seo] temas de la demanda:', projectId, e instanceof Error ? e.message : e));
  const doc = await buildStrategy(tenantId, projectId, { ...opts, now });
  return db.transaction(async (tx) => {
    await lockProject(tx, projectId);
    const [waiting] = await tx.select({ id: seoStrategyProposals.id }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), notChange, eq(seoStrategyProposals.status, 'aprobada'), isNull(seoStrategyProposals.cycleId))).limit(1);
    if (waiting) throw new StrategyError('Ya hay una estrategia aprobada que empieza al acabar la actual. Si no la quieres, recházala antes.');
    return saveProposal(tx, { tenantId, projectId, kind: opts.kind ?? (active ? 'siguiente' : 'inicial'), doc, by, expired: 'La sustituye una propuesta más reciente.' });
  });
}

/** La que está por decidir o, si no, la aprobada que espera a que acabe la actual. */
export async function openProposal(tenantId: string, projectId: string): Promise<ProposalView | null> {
  const [r] = await db
    .select()
    .from(seoStrategyProposals)
    .where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), notChange, sql`(${seoStrategyProposals.status} IN ('pendiente', 'cambios') OR (${seoStrategyProposals.status} = 'aprobada' AND ${seoStrategyProposals.cycleId} IS NULL))`))
    .orderBy(sql`(${seoStrategyProposals.status} = 'aprobada')`, desc(seoStrategyProposals.createdAt))
    .limit(1);
  if (!r) return null;
  const { clientId, monthlyHours } = await contractOf(tenantId, projectId);
  return { ...viewOf(r), falta: [...(!r.doc.goal ? (['objetivo'] as const) : []), ...(monthlyHours == null ? (['horas'] as const) : []), ...(!clientId ? (['cliente'] as const) : []), ...((await webPorConectar(tenantId, projectId)) ? (['web'] as const) : [])] };
}

export async function lastProposals(tenantId: string, projectId: string, n = 5): Promise<ProposalView[]> {
  const rows = await db.select().from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, projectId), notChange)).orderBy(desc(seoStrategyProposals.createdAt)).limit(Math.min(50, Math.max(1, n)));
  return rows.map(viewOf);
}

/** Todo lo que espera decisión en la cuenta: estrategias y cambios de apuesta, lo más antiguo primero. */
export async function listOpenProposals(tenantId: string): Promise<(ProposalView & { projectId: string })[]> {
  const rows = await db.select().from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), inArray(seoStrategyProposals.status, OPEN))).orderBy(seoStrategyProposals.createdAt).limit(200);
  return rows.map((r) => ({ ...viewOf(r), projectId: r.projectId }));
}
