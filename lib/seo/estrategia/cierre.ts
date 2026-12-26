import 'server-only';

// Estrategia SEO · cierre y lectura a los seis meses (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3 y §6). Al cerrar se
// guarda qué se hizo y qué se ve; a los seis meses del inicio, un veredicto por apuesta con la medición que ya hace el núcleo
// (interventions.outcome) y la previsión guardada al aprobar. Una vez cada cosa: el informe se escribe solo si no estaba.
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { interventions, seoBriefs, seoClientNeeds, seoCycleLines, seoCycles, seoCycleSlots, seoLinkSnapshots, seoPlanItems, seoRankChecks, seoStrategyProposals, seoStrategyVersions, seoTasks, type SeoCycle, type SeoCycleLine, type StrategyDoc, type StrategyFigure } from '@/lib/db/schema';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { urlVariants } from '@/lib/core/measure';
import { pickCheckpoint, type CheckpointLite } from '@/lib/core/technique-trends-rules';
import { strategyFigures } from '@/lib/seo/estrategia/cifras';
import { closingSignal, daysBetween, isNewContent, judgeBet, nf, pairFigures, readDate, readSummary, CLOSED_SKIP, plannedHours, realFor, realHours, SIGNAL_DAYS, joinQuarters, workDone, type Item, type Measure, type PageRow, type SignalPages } from '@/lib/seo/estrategia/cierre-rules';
import { StrategyError, type CloseReport, type ReadReport } from '@/lib/seo/estrategia/contrato';
import { addVersion, betOfLine, docOfCycle } from '@/lib/seo/estrategia/versiones';
import { addDays } from '@/lib/seo/tareas/rules';

const ymd = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
/** Un cierre muy atrasado no puede dar las cifras de entonces: mejor «sin dato» que las de hoy. */
const LATE_DAYS = 21;

/** Los documentos de una estrategia, del vigente al primero. Vacío en las de antes de guardar versiones. */
export const docsOf = async (tenantId: string, cycleId: string): Promise<StrategyDoc[]> => (await db.select({ doc: seoStrategyVersions.doc }).from(seoStrategyVersions).where(and(eq(seoStrategyVersions.tenantId, tenantId), eq(seoStrategyVersions.cycleId, cycleId))).orderBy(desc(seoStrategyVersions.n))).map((v) => v.doc);
/** Una apuesta retirada ya no está en lo vigente: se busca en la última versión que la tenía. */
const betOf = (docs: StrategyDoc[], l: SeoCycleLine) => docs.flatMap((d) => d.bets.find((b) => b.playbook === l.playbook) ?? [])[0] ?? betOfLine(l);

/** La línea y las de los trimestres anteriores de las que continúa (la primera, al final). */
async function chainOf(tenantId: string, l: SeoCycleLine): Promise<SeoCycleLine[]> {
  const out = [l];
  for (let cur = l; cur.carriedFrom && out.length < 12; ) {
    const [prev] = await db.select().from(seoCycleLines).where(and(eq(seoCycleLines.id, cur.carriedFrom), eq(seoCycleLines.tenantId, tenantId), eq(seoCycleLines.projectId, l.projectId))).limit(1);
    if (!prev || out.some((x) => x.id === prev.id)) break;
    out.push(prev);
    cur = prev;
  }
  return out;
}

/** Página trabajada: si es nueva y la fecha del primer y del último trabajo hecho en ella. */
type Page = { url: string; fresh: boolean; first: string; last: string };
type Work = { items: Item[]; lineOf: Map<Item, string>; urls: string[]; pages: Page[]; measures: Measure[]; halfDoneOn: string | null };
async function workOf(tenantId: string, lineIds: string[], technique: string): Promise<Work> {
  const rows = await db
    .select({ slot: seoCycleSlots, planStatus: seoPlanItems.status, planUrls: seoPlanItems.urls, briefStatus: seoBriefs.status, briefUrl: seoBriefs.publishedUrl })
    .from(seoCycleSlots)
    .leftJoin(seoPlanItems, eq(seoPlanItems.id, seoCycleSlots.planItemId))
    .leftJoin(seoBriefs, eq(seoBriefs.id, seoCycleSlots.briefId))
    .where(and(eq(seoCycleSlots.tenantId, tenantId), inArray(seoCycleSlots.lineId, lineIds)))
    .orderBy(asc(seoCycleSlots.dueWeek), asc(seoCycleSlots.n));
  const refs = [...new Set(rows.flatMap((r) => [r.slot.planItemId, r.slot.briefId, r.slot.interventionRef]).filter((x): x is string => Boolean(x)))];
  const iv = refs.length ? await db.select().from(interventions).where(and(eq(interventions.tenantId, tenantId), inArray(interventions.source, ['seo.plan', 'seo.brief']), inArray(interventions.sourceRef, refs))) : [];
  const byRef = new Map(iv.map((i) => [i.sourceRef, i]));
  const items: Item[] = [];
  const lineOf = new Map<Item, string>();
  const pages = new Map<string, Page>();
  for (const r of rows) {
    // Terminada la estrategia nadie repasa los huecos: cuenta también lo que se acabó después.
    const done = r.slot.status === 'hecho' || r.planStatus === 'hecha' || r.briefStatus === 'usado';
    const i = [r.slot.planItemId, r.slot.briefId, r.slot.interventionRef].map((x) => (x ? byRef.get(x) : undefined)).find(Boolean);
    items.push({ status: r.slot.status, hours: Number(r.slot.estHours), week: r.slot.dueWeek, done, doneOn: done ? ymd(i?.doneAt ?? r.slot.updatedAt) : null, skip: r.slot.skipReason, topic: { keyword: r.slot.keyword, url: r.slot.targetUrl, key: r.slot.topicKey } });
    lineOf.set(items[items.length - 1], r.slot.lineId);
    if (!done) continue;
    const on = items[items.length - 1].doneOn!;
    // Un brief con página de destino actualiza una que ya existía (igual que en el seguimiento).
    const fresh = isNewContent(technique) && !(r.slot.briefId && r.slot.targetUrl);
    for (const u of [r.briefUrl ?? r.slot.targetUrl, ...(r.planUrls ?? []), ...(i?.urls ?? [])]) {
      if (!u) continue;
      const old = pages.get(u);
      pages.set(u, { url: u, fresh: fresh || Boolean(old?.fresh), first: old && old.first < on ? old.first : on, last: old && old.last > on ? old.last : on });
    }
  }
  const measures = iv.filter((i) => i.status === 'hecha').flatMap((i): Measure[] => {
    const checkpoints = ((i.outcome as { checkpoints?: CheckpointLite[] } | null)?.checkpoints ?? []) as (CheckpointLite & { verdict?: string })[];
    const c = pickCheckpoint({ id: i.id, clientId: i.clientId, technique: i.technique, taxonomyVersion: i.taxonomyVersion, source: i.source, windowDays: isNewContent(i.technique) ? 90 : Number(i.hypothesis?.windowDays ?? 56), checkpoints }) as (CheckpointLite & { verdict?: string }) | null;
    return c?.verdict ? [{ verdict: c.verdict, days: c.days, confounded: (c.confounders?.length ?? 0) > 0 }] : [];
  });
  const dates = items.flatMap((i) => (i.doneOn ? [i.doneOn] : [])).sort();
  const list = [...pages.values()].slice(0, 300);
  return { items, lineOf, urls: list.map((p) => p.url), pages: list, measures, halfDoneOn: dates.length ? dates[Math.floor((dates.length - 1) / 2)] : null };
}

/** Search Console de cada página en 28 días, en el orden de `urls`. Nulo = sin datos de Google de esas fechas. */
async function pagesAt(tenantId: string, projectId: string, urls: string[], until: string): Promise<{ to: string; rows: PageRow[] } | null> {
  if (!urls.length) return null;
  const props = (await gscPropertiesForProject(tenantId, projectId)).filter((p) => p.status !== 'inactiva' && p.lastDate).sort((a, b) => Number(b.kind === 'dominio') - Number(a.kind === 'dominio') || a.id - b.id);
  const prop = props[0];
  if (!prop) return null;
  const to = prop.lastDate! < until ? prop.lastDate! : until;
  if (daysBetween(to, until) > 10 || (prop.firstDate && prop.firstDate > addDays(to, -27))) return null;
  const variants = urls.map(urlVariants);
  const rows = (await db.execute(sql`
    SELECT pg.url, sum(d.impressions)::int AS imp, sum(d.clicks)::int AS clicks, sum(d.pos_sum)::float AS pos
    FROM gsc_pages pg JOIN gsc_daily d ON d.page_id = pg.id AND d.property_id = pg.property_id AND d.search_type = 1 AND d.date BETWEEN ${addDays(to, -27)}::date AND ${to}::date
    WHERE pg.property_id = ${prop.id} AND pg.url IN (${sql.join([...new Set(variants.flat())].map((u) => sql`${u}`), sql`, `)}) GROUP BY 1`)) as unknown as { url: string; imp: number; clicks: number; pos: number }[];
  const by = new Map([...rows].map((r) => [r.url, r]));
  return { to, rows: variants.map((vs) => {
    const mine = vs.flatMap((v) => by.get(v) ?? []);
    const impressions = mine.reduce((a, r) => a + Number(r.imp), 0);
    return { impressions, clicks: mine.reduce((a, r) => a + Number(r.clicks), 0), position: impressions ? mine.reduce((a, r) => a + Number(r.pos), 0) / impressions : null };
  }) };
}

/** Lo que se ve de cada página trabajada, separando las nuevas de las que ya tenían visitas. */
async function signalPages(tenantId: string, projectId: string, pages: Page[], today: string): Promise<SignalPages> {
  const now = await pagesAt(tenantId, projectId, pages.map((p) => p.url), today);
  const out: SignalPages = { fresh: null, ready: [], recent: 0, unknown: 0 };
  const known = pages.map((p, n) => ({ ...p, after: now?.rows[n] ?? null }));
  if (now) out.fresh = known.flatMap((p) => (p.fresh ? [p.after!] : []));
  const old = known.filter((p) => !p.fresh);
  // La ventana de ahora tiene que ser entera posterior al último trabajo en la página.
  const ripe = old.filter((p) => daysBetween(p.last, now?.to ?? today) >= SIGNAL_DAYS);
  out.recent = old.length - ripe.length;
  for (const first of new Set(ripe.map((p) => p.first))) {
    const mine = ripe.filter((p) => p.first === first);
    const before = now ? await pagesAt(tenantId, projectId, mine.map((p) => p.url), addDays(first, -1)) : null;
    if (!before) out.unknown += mine.length;
    else mine.forEach((p, n) => out.ready.push({ before: before.rows[n], after: p.after! }));
  }
  return out;
}

/** Dato propio de lo que no se puede medir en visitas: el mapa para la ficha, los dominios para los enlaces. */
async function ownFact(tenantId: string, projectId: string, playbook: string, from: string, to: string): Promise<string | null> {
  if (playbook === 'local_ficha_resenas') {
    const read = async (a: string, b: string) =>
      new Map(
        (await db
          .selectDistinctOn([seoRankChecks.keywordId], { k: seoRankChecks.keywordId, rank: seoRankChecks.localRank })
          .from(seoRankChecks)
          .where(and(eq(seoRankChecks.tenantId, tenantId), eq(seoRankChecks.projectId, projectId), eq(seoRankChecks.status, 'hecha'), eq(seoRankChecks.localPack, true), gte(seoRankChecks.checkedAt, new Date(`${a}T00:00:00Z`)), lte(seoRankChecks.checkedAt, new Date(`${b}T23:59:59Z`))))
          .orderBy(seoRankChecks.keywordId, desc(seoRankChecks.checkedAt))).map((r) => [r.k, r.rank != null && r.rank <= 3])
      );
    const [a, b] = await Promise.all([read(addDays(from, -28), addDays(from, 7)), read(addDays(to, -28), to)]);
    // Solo las búsquedas medidas las dos veces: añadir o quitar una no cuenta como cambio.
    const both = [...b.keys()].filter((k) => a.has(k));
    if (both.length) return `En el mapa sale entre los tres primeros en ${both.filter((k) => b.get(k)).length} de ${both.length} búsquedas; al empezar, en ${both.filter((k) => a.get(k)).length}.`;
    return b.size ? `En el mapa sale entre los tres primeros en ${[...b.values()].filter(Boolean).length} de ${b.size} búsquedas.` : null;
  }
  if (playbook === 'autoridad_enlaces') {
    const rows = await db.select({ month: seoLinkSnapshots.month, summary: seoLinkSnapshots.summary }).from(seoLinkSnapshots).where(and(eq(seoLinkSnapshots.tenantId, tenantId), eq(seoLinkSnapshots.projectId, projectId), eq(seoLinkSnapshots.isClient, true), lte(seoLinkSnapshots.month, to))).orderBy(asc(seoLinkSnapshots.month));
    const n = (r?: (typeof rows)[number]) => (typeof r?.summary.referringDomains === 'number' ? r.summary.referringDomains : null);
    const [a, b] = [n(rows.filter((r) => r.month <= addDays(from, 31)).at(-1)), n(rows.at(-1))];
    return b == null ? null : `Enlazan ${b} webs${a != null ? `; al empezar, ${a}` : ''}.`;
  }
  return null;
}

const linesOf = (tenantId: string, cycleId: string) => db.select().from(seoCycleLines).where(and(eq(seoCycleLines.tenantId, tenantId), eq(seoCycleLines.cycleId, cycleId))).orderBy(asc(seoCycleLines.sort));
const figuresNow = (tenantId: string, projectId: string, now: Date): Promise<StrategyFigure[] | null> =>
  strategyFigures(tenantId, projectId, now).catch((e) => {
    console.error('[seo] estrategia: cifras finales', e instanceof Error ? e.message : e);
    return null;
  });

/** Qué se ha hecho y qué se ve en cada apuesta. Lo usan el cierre y el resumen para el cliente. */
export async function betFacts(tenantId: string, cycle: Pick<SeoCycle, 'id' | 'projectId' | 'startsOn'>, docs: StrategyDoc[], today: string) {
  const out: { line: SeoCycleLine; title: string; key: string; work: ReturnType<typeof workDone>; hours: number; signal: string }[] = [];
  for (const line of await linesOf(tenantId, cycle.id)) {
    const w = await workOf(tenantId, [line.id], line.technique);
    const work = workDone(w.items, line.status === 'cancelada' && line.closedAt ? ymd(line.closedAt) : null);
    const [pages, own] = await Promise.all([signalPages(tenantId, cycle.projectId, w.pages, today), ownFact(tenantId, cycle.projectId, line.playbook, cycle.startsOn, today)]);
    const bet = betOf(docs, line);
    // El dato de la ficha o de los enlaces, también solo si se puede comparar con el del principio.
    const firstDone = w.items.flatMap((i) => (i.doneOn ? [i.doneOn] : [])).sort()[0];
    out.push({ line, title: bet.title, key: bet.key, work, hours: w.items.length ? plannedHours(w.items) : Number(line.hoursBudget), signal: closingSignal({ done: work.done, technique: line.technique, pages, own: own?.includes('al empezar') ? own : null, ownReady: Boolean(firstDone) && daysBetween(firstDone, today) >= SIGNAL_DAYS }) });
  }
  return out;
}

/** Cierra (una sola vez) y devuelve el informe. Vale para la activa que ya pasó su final y para la «cerrada» sin informe. */
export async function closeCycle(tenantId: string, cycleId: string, now = new Date()): Promise<CloseReport> {
  const [c] = await db.select().from(seoCycles).where(and(eq(seoCycles.id, cycleId), eq(seoCycles.tenantId, tenantId))).limit(1);
  if (!c) throw new StrategyError('Estrategia no encontrada.');
  if (c.closeReport) return c.closeReport as unknown as CloseReport;
  const today = ymd(now);
  const limit = c.extendedUntil && c.extendedUntil > c.endsOn ? c.extendedUntil : c.endsOn;
  if (c.status === 'activo' ? today <= limit : c.status !== 'cerrado') throw new StrategyError(c.status === 'activo' ? 'La estrategia aún no ha terminado.' : 'Esta estrategia no se puede cerrar.');
  const closedOn = c.closedAt ? ymd(c.closedAt) : today;
  const docs = await docsOf(tenantId, cycleId);
  const facts = await betFacts(tenantId, c, docs, closedOn);
  const doc = docs[0] ?? docOfCycle(c, facts.map((f) => f.line));
  const ids = facts.map((f) => f.line.id);
  const [tasks, needs, next, waiting, figures] = await Promise.all([
    ids.length ? db.select({ minutes: seoTasks.actualMinutes }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), inArray(seoTasks.cycleLineId, ids), inArray(seoTasks.status, ['hecha', 'verificada']))) : [],
    db.select({ title: seoClientNeeds.title }).from(seoClientNeeds).where(and(eq(seoClientNeeds.tenantId, tenantId), eq(seoClientNeeds.cycleId, cycleId), eq(seoClientNeeds.status, 'pendiente'))).orderBy(asc(seoClientNeeds.dueOn)),
    ids.length ? db.select({ from: seoCycleLines.carriedFrom }).from(seoCycleLines).where(and(eq(seoCycleLines.tenantId, tenantId), inArray(seoCycleLines.carriedFrom, ids))) : [],
    db.select({ doc: seoStrategyProposals.doc }).from(seoStrategyProposals).where(and(eq(seoStrategyProposals.tenantId, tenantId), eq(seoStrategyProposals.projectId, c.projectId), eq(seoStrategyProposals.kind, 'siguiente'), inArray(seoStrategyProposals.status, ['pendiente', 'cambios', 'aprobada']))),
    daysBetween(closedOn, today) <= LATE_DAYS ? figuresNow(tenantId, c.projectId, now) : null
  ]);
  const carriedIds = new Set([...next.map((n) => n.from), ...waiting.flatMap((w) => w.doc.bets.map((b) => b.carriedFrom))]);
  const report: CloseReport = {
    closedOn,
    hoursPlanned: Math.round(facts.reduce((a, f) => a + f.hours, 0) * 10) / 10,
    hoursReal: realHours(tasks),
    bets: facts.map((f) => ({ key: f.key, title: f.title, done: f.work.done, planned: f.work.planned, signal: f.signal })),
    figures: pairFigures(doc.baseline, figures),
    pendingClient: needs.map((n) => n.title),
    carried: facts.filter((f) => carriedIds.has(f.line.id)).map((f) => f.title)
  };
  const written = await db.transaction(async (tx) => {
    const r = await tx
      .update(seoCycles)
      .set({ status: 'cerrado', closedAt: c.closedAt ?? now, closeReport: report as unknown as Record<string, unknown>, readDueOn: readDate(c.startsOn, closedOn > c.endsOn ? closedOn : c.endsOn), updatedAt: new Date() })
      .where(and(eq(seoCycles.id, cycleId), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, c.status), isNull(seoCycles.closeReport)))
      .returning({ id: seoCycles.id });
    if (!r.length) return false;
    // Lo que no se llegó a encargar no queda colgando. Lo ya encargado sigue y contará en la lectura.
    await tx.update(seoCycleSlots).set({ status: 'saltado', skipReason: CLOSED_SKIP, updatedAt: new Date() }).where(and(eq(seoCycleSlots.cycleId, cycleId), inArray(seoCycleSlots.status, ['previsto', 'aprobado'])));
    const done = report.bets.reduce((a, b) => a + b.done, 0);
    const all = report.bets.reduce((a, b) => a + b.planned, 0);
    await addVersion(tx, { tenantId, projectId: c.projectId, cycleId, kind: 'cierre', doc, summary: `Cierre: ${done} de ${all} trabajos terminados.`, by: 'Brain' });
    return true;
  });
  if (written) return report;
  const [again] = await db.select({ r: seoCycles.closeReport }).from(seoCycles).where(eq(seoCycles.id, cycleId)).limit(1);
  if (!again?.r) throw new StrategyError('La estrategia ha cambiado mientras se cerraba. Vuelve a intentarlo.');
  return again.r as unknown as CloseReport;
}

async function readCycle(tenantId: string, c: SeoCycle, now: Date): Promise<boolean> {
  const today = ymd(now);
  const lines = await linesOf(tenantId, c.id);
  const docs = await docsOf(tenantId, c.id);
  const doc = docs[0] ?? docOfCycle(c, lines);
  const figures = pairFigures(doc.baseline, await figuresNow(tenantId, c.projectId, now));
  const verdicts: { id: string; bet: ReadReport['bets'][number] }[] = [];
  for (const line of lines) {
    const chain = await chainOf(tenantId, line);
    const root = chain[chain.length - 1];
    // Una apuesta que continúa se lee desde su punto de partida original, con todo su trabajo y todo lo que se previó.
    const [rootCycle] = root.cycleId === c.id ? [c] : await db.select().from(seoCycles).where(and(eq(seoCycles.id, root.cycleId), eq(seoCycles.tenantId, tenantId))).limit(1);
    const bet = betOf(docs, line);
    const start = rootCycle?.startsOn ?? c.startsOn;
    const w = await workOf(tenantId, chain.map((x) => x.id), line.technique);
    const { items, expected } = joinQuarters(await Promise.all([...chain].reverse().map(async (l) => ({ items: w.items.filter((x) => w.lineOf.get(x) === l.id), expect: betOf(l.cycleId === c.id ? docs : await docsOf(tenantId, l.cycleId), l).expect }))));
    const work = workDone(items, line.status === 'cancelada' && line.closedAt ? ymd(line.closedAt) : null);
    const [after, before, own] = await Promise.all([pagesAt(tenantId, c.projectId, w.urls, today), pagesAt(tenantId, c.projectId, w.urls, addDays(start, -1)), ownFact(tenantId, c.projectId, line.playbook, start, today)]);
    const contacts = line.playbook === 'conversion' ? figures.find((f) => f.start.key === 'contactos') : null;
    const real = realFor(expected, { fresh: isNewContent(line.technique), done: work.done, before: before?.rows ?? null, after: after?.rows ?? null });
    const v = judgeBet({ technique: line.technique, work, measures: w.measures, expected, real, matureDays: w.halfDoneOn ? daysBetween(w.halfDoneOn, today) : null, own: contacts?.start.value != null && contacts.end != null ? `Contactos al mes: de ${nf(contacts.start.value)} a ${nf(contacts.end)}.` : own, withdrawnReason: line.status === 'cancelada' ? line.closeReason : null });
    verdicts.push({ id: line.id, bet: { key: bet.key, title: bet.title, verdict: v.verdict, expected, real, text: v.text } });
  }
  const report: ReadReport = { readOn: today, bets: verdicts.map((v) => v.bet), figures };
  return db.transaction(async (tx) => {
    const r = await tx
      .update(seoCycles)
      .set({ status: 'leido', readReport: report as unknown as Record<string, unknown>, updatedAt: new Date() })
      .where(and(eq(seoCycles.id, c.id), eq(seoCycles.tenantId, tenantId), eq(seoCycles.status, 'cerrado'), isNull(seoCycles.readReport)))
      .returning({ id: seoCycles.id });
    if (!r.length) return false;
    for (const v of verdicts) await tx.update(seoCycleLines).set({ verdict: v.bet.verdict, updatedAt: new Date() }).where(and(eq(seoCycleLines.id, v.id), eq(seoCycleLines.tenantId, tenantId)));
    await addVersion(tx, { tenantId, projectId: c.projectId, cycleId: c.id, kind: 'lectura', doc, summary: readSummary(report.bets), by: 'Brain' });
    return true;
  });
}

/** Informes de cierre que falten y lecturas de seis meses que ya tocan. Devuelve cuántas ha hecho. */
export async function readDue(tenantId: string, projectId: string, now = new Date()): Promise<{ closed: number; read: number }> {
  const mine = and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), eq(seoCycles.status, 'cerrado'));
  const out = { closed: 0, read: 0 };
  for (const c of await db.select({ id: seoCycles.id }).from(seoCycles).where(and(mine, isNull(seoCycles.closeReport))).orderBy(asc(seoCycles.seq))) {
    await closeCycle(tenantId, c.id, now);
    out.closed++;
  }
  const due = await db.select().from(seoCycles).where(and(mine, isNull(seoCycles.readReport), lte(seoCycles.readDueOn, ymd(now)))).orderBy(asc(seoCycles.seq));
  for (const c of due) if (await readCycle(tenantId, c, now)) out.read++;
  return out;
}
