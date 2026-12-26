import 'server-only';

// Estrategia SEO · seguimiento contra la base (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). Reúne lo que consta de cada
// apuesta (trabajos, fechas, Search Console, mediciones del núcleo) y responde a las tres preguntas con seguimiento-rules.
// Solo lee, salvo `markChecked`. Ni IA ni llamadas externas.
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { interventions, seoBriefs, seoClientNeeds, seoCycleLines, seoCycles, seoCycleSlots, seoLinkSnapshots, seoPlanItems, seoRankChecks, seoStrategyVersions, seoTaskEvents, seoTasks, type SeoCycle, type SeoCycleLine, type StrategyBet, type StrategyDoc } from '@/lib/db/schema';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { markInterventionDone } from '@/lib/core/interventions';
import { urlVariants } from '@/lib/core/measure';
import { NOT_MEASURABLE } from '@/lib/core/measure-rules';
import { assertProject } from '@/lib/seo/estrategia/avisos';
import { isNewContent, realHours } from '@/lib/seo/estrategia/cierre-rules';
import { pendingApproval } from '@/lib/seo/estrategia/ciclos';
import { strategyFigures } from '@/lib/seo/estrategia/cifras';
import { StrategyError, type ActiveStrategy, type DataAnswer, type BetProgress } from '@/lib/seo/estrategia/contrato';
import { PLAYBOOKS, type PlaybookKey } from '@/lib/seo/estrategia/playbooks';
import { addDays, dataAnswer, deadlines, doneAnswer, failedSkip, resultAnswer, risesEnough, signalOf, MIN_IMPRESSIONS, weekOf, type MeasureKind, type NeedFact, type OwnFact, type ResultOutput, type WorkFact } from '@/lib/seo/estrategia/seguimiento-rules';
import { betOfLine, currentDoc, docOfCycle } from '@/lib/seo/estrategia/versiones';
import { madridToday } from '@/lib/seo/tareas/tareas';

/** Las mismas cifras y claves que el punto de partida. */
export { strategyFigures as currentFigures };

const madridDay = (d: Date) => madridToday(d);
const round1 = (n: number) => Math.round(n * 10) / 10;

export type TrackedBet = BetProgress & { trigger: ResultOutput['trigger']; bet: StrategyBet; firstDoneOn: string | null; /** Se mide con su propio dato, no con Search Console. */ own: boolean };
export const OWN_DATA: DataAnswer = { state: 'bien', text: 'Se mide con su propio dato.' };
export type Tracked = { cycle: SeoCycle; today: string; versionN: number; doc: StrategyDoc; bets: TrackedBet[]; data: DataAnswer; needs: NeedFact[]; property: { id: number; firstDate: string | null; lastDate: string | null } | null };

const kindOf = (l: Pick<SeoCycleLine, 'playbook' | 'technique'>): MeasureKind => (l.playbook === 'local_ficha_resenas' ? 'mapa' : l.playbook === 'autoridad_enlaces' ? 'enlaces' : NOT_MEASURABLE.has(l.technique) ? 'ninguna' : 'paginas');

/** La línea y las de los trimestres anteriores de las que continúa: el trabajo de una apuesta cuenta desde que empezó. */
async function chains(tenantId: string, projectId: string, lines: SeoCycleLine[]): Promise<Map<string, SeoCycleLine[]>> {
  const out = new Map(lines.map((l) => [l.id, [l]]));
  if (!lines.some((l) => l.carriedFrom)) return out;
  const all = new Map((await db.select().from(seoCycleLines).where(and(eq(seoCycleLines.tenantId, tenantId), eq(seoCycleLines.projectId, projectId)))).map((l) => [l.id, l]));
  for (const chain of out.values()) for (let next = chain[0].carriedFrom; next && all.has(next) && !chain.some((x) => x.id === next); ) {
    const prev = all.get(next)!;
    chain.push(prev);
    next = prev.carriedFrom;
  }
  return out;
}

type Work = { id: string; lineId: string; title: string; week: string; status: string; skipReason: string | null; hours: number; keyword: string | null; doneOn: string | null; isNew: boolean; urls: string[]; measured: WorkFact['measured'] };
async function worksOf(tenantId: string, lines: SeoCycleLine[]): Promise<Work[]> {
  if (!lines.length) return [];
  const technique = new Map(lines.map((l) => [l.id, l.technique]));
  const rows = await db
    .select({ s: seoCycleSlots, plan: seoPlanItems.status, planUrls: seoPlanItems.urls, brief: seoBriefs.status, briefUrl: seoBriefs.publishedUrl })
    .from(seoCycleSlots)
    .leftJoin(seoPlanItems, eq(seoPlanItems.id, seoCycleSlots.planItemId))
    .leftJoin(seoBriefs, eq(seoBriefs.id, seoCycleSlots.briefId))
    .where(and(eq(seoCycleSlots.tenantId, tenantId), inArray(seoCycleSlots.lineId, [...technique.keys()])))
    .orderBy(asc(seoCycleSlots.dueWeek), asc(seoCycleSlots.n));
  const refs = [...new Set(rows.flatMap((r) => [r.s.planItemId, r.s.briefId]).filter((x): x is string => Boolean(x)))];
  const iv = new Map((refs.length ? await db.select().from(interventions).where(and(eq(interventions.tenantId, tenantId), inArray(interventions.source, ['seo.plan', 'seo.brief']), inArray(interventions.sourceRef, refs))) : []).map((i) => [i.sourceRef, i]));
  return rows.map(({ s, plan, planUrls, brief, briefUrl }) => {
    const done = s.status !== 'saltado' && (s.status === 'hecho' || plan === 'hecha' || brief === 'usado');
    const i = iv.get(s.briefId ?? '') ?? iv.get(s.planItemId ?? '');
    const last = ((i?.outcome as { checkpoints?: { days: number; verdict: string; effectPct: number | null }[] } | null)?.checkpoints ?? []).at(-1);
    return {
      id: s.id, lineId: s.lineId, title: s.title, week: s.dueWeek, status: done ? 'hecho' : s.status, skipReason: s.skipReason, hours: Number(s.estHours), keyword: s.keyword,
      doneOn: done ? madridDay(i?.doneAt ?? s.updatedAt) : null,
      isNew: s.briefId ? !s.targetUrl : isNewContent(technique.get(s.lineId) ?? ''),
      urls: [...new Set([briefUrl ?? s.targetUrl, ...(planUrls ?? []), ...(i?.urls ?? [])].filter((u): u is string => Boolean(u)))].slice(0, 50),
      measured: last ? { days: last.days, verdict: last.verdict, effectPct: last.effectPct } : null
    };
  });
}

/** Search Console de las páginas de cada trabajo: los últimos 28 días con datos y los 28 de antes de hacerlo. */
async function withPages(works: Work[], prop: Tracked['property']): Promise<Map<string, WorkFact>> {
  const done = works.filter((w) => w.doneOn);
  const byUrl = new Map<string, { date: string; imp: number; pos: number }[]>();
  const variants = [...new Set(done.flatMap((w) => w.urls.flatMap(urlVariants)))].slice(0, 3000);
  if (prop?.lastDate && variants.length) {
    const from = addDays(done.reduce((m, w) => (w.doneOn! < m ? w.doneOn! : m), done[0].doneOn!), -28);
    const rows = (await db.execute(sql`
      SELECT p.url, d.date::text AS date, sum(d.impressions)::int AS imp, sum(d.pos_sum)::float AS pos
      FROM gsc_pages p JOIN gsc_daily d ON d.page_id = p.id AND d.property_id = p.property_id AND d.search_type = 1 AND d.date >= ${from}::date
      WHERE p.property_id = ${prop.id} AND p.url IN (${sql.join(variants.map((u) => sql`${u}`), sql`, `)}) GROUP BY 1, 2`)) as unknown as { url: string; date: string; imp: number; pos: number }[];
    for (const r of rows) byUrl.set(r.url, [...(byUrl.get(r.url) ?? []), { date: r.date, imp: Number(r.imp), pos: Number(r.pos) }]);
  }
  return new Map(
    done.map((w) => {
      const days = [...new Set(w.urls.flatMap(urlVariants))].flatMap((u) => byUrl.get(u) ?? []);
      const sum = (from: string, to: string) => days.filter((d) => d.date >= from && d.date <= to).reduce((a, d) => ({ imp: a.imp + d.imp, pos: a.pos + d.pos }), { imp: 0, pos: 0 });
      const to = prop?.lastDate ?? w.doneOn!;
      const since = addDays(w.doneOn!, 1);
      const after = sum(addDays(to, -27) > since ? addDays(to, -27) : since, to);
      const before = sum(addDays(w.doneOn!, -28), addDays(w.doneOn!, -1));
      return [w.id, { doneOn: w.doneOn!, isNew: w.isNew, hasPages: w.urls.length > 0, impressions: after.imp, position: after.imp ? after.pos / after.imp : null, impressionsBefore: before.imp, positionBefore: before.imp ? before.pos / before.imp : null, measured: w.measured }];
    })
  );
}

/** Dato propio de la ficha (búsquedas entre los tres primeros del mapa) y de los enlaces (webs que enlazan). */
async function ownFact(tenantId: string, projectId: string, kind: MeasureKind, from: string, today: string): Promise<OwnFact> {
  if (kind === 'mapa') {
    const read = async (a: string, b: string) =>
      new Map(
        (await db
          .selectDistinctOn([seoRankChecks.keywordId], { k: seoRankChecks.keywordId, rank: seoRankChecks.localRank })
          .from(seoRankChecks)
          .where(and(eq(seoRankChecks.tenantId, tenantId), eq(seoRankChecks.projectId, projectId), eq(seoRankChecks.status, 'hecha'), eq(seoRankChecks.localPack, true), gte(seoRankChecks.checkedAt, new Date(`${a}T00:00:00Z`)), lte(seoRankChecks.checkedAt, new Date(`${b}T23:59:59Z`))))
          .orderBy(seoRankChecks.keywordId, desc(seoRankChecks.checkedAt))).map((r) => [r.k, r.rank != null && r.rank <= 3])
      );
    const start = addDays(from, 7);
    const recent = addDays(today, -28) > start ? addDays(today, -28) : addDays(start, 1);
    const [a, b] = await Promise.all([read(addDays(from, -28), start), read(recent, today)]);
    // Solo las búsquedas medidas las dos veces: añadir o quitar una no cuenta como mejora.
    const both = [...b.keys()].filter((k) => a.has(k));
    if (!both.length) return null;
    return { label: 'Entre los tres primeros del mapa', unit: `de ${both.length} búsquedas`, before: both.filter((k) => a.get(k)).length, after: both.filter((k) => b.get(k)).length, lowerBetter: false, asOf: today };
  }
  if (kind !== 'enlaces') return null;
  const rows = (await db.select({ month: seoLinkSnapshots.month, summary: seoLinkSnapshots.summary }).from(seoLinkSnapshots).where(and(eq(seoLinkSnapshots.tenantId, tenantId), eq(seoLinkSnapshots.projectId, projectId), eq(seoLinkSnapshots.isClient, true), lte(seoLinkSnapshots.month, today))).orderBy(asc(seoLinkSnapshots.month))).flatMap((r) => (typeof r.summary.referringDomains === 'number' ? [{ month: String(r.month), n: r.summary.referringDomains }] : []));
  const before = rows.filter((r) => r.month <= from).at(-1) ?? rows[0];
  const after = rows.at(-1);
  return before && after && after.month > before.month ? { label: 'Webs que enlazan', unit: '', before: before.n, after: after.n, lowerBetter: false, asOf: after.month } : null;
}

const nf = (v: number, d = 0) => v.toLocaleString('es-ES', { maximumFractionDigits: d });
function signalsOf(kind: MeasureKind, facts: WorkFact[], own: OwnFact, byWeek: number, dataOk: boolean): BetProgress['signals'] {
  if (kind === 'ninguna') return [];
  if (kind !== 'paginas') return [{ what: own?.label ?? (kind === 'mapa' ? 'Entre los tres primeros del mapa' : 'Webs que enlazan'), value: own ? `${nf(own.before)} → ${nf(own.after)}${own.unit ? ` ${own.unit}` : ''}` : 'Sin dato', ok: own ? own.after > own.before : null, byWeek }];
  const mine = facts.filter((f) => f.hasPages);
  if (!mine.length || !dataOk) return [{ what: 'Trabajos que ya se notan en Google', value: 'Sin dato', ok: null, byWeek }];
  // Sin el mínimo de impresiones no se dice ni «cumplida» ni «aún no».
  const FEW = 'Pocos datos';
  const known = mine.filter((f) => signalOf(f) !== null);
  const seen = known.filter((f) => signalOf(f) === true).length;
  const total = (k: 'impressions' | 'impressionsBefore') => mine.reduce((a, f) => a + f[k], 0);
  const pos = (p: 'position' | 'positionBefore', w: 'impressions' | 'impressionsBefore') => (total(w) >= MIN_IMPRESSIONS ? mine.reduce((a, f) => a + (f[p] ?? 0) * f[w], 0) / total(w) : null);
  const [now, before] = [pos('position', 'impressions'), pos('positionBefore', 'impressionsBefore')];
  const up = risesEnough(total('impressionsBefore'), total('impressions'));
  return [
    { what: 'Trabajos que ya se notan en Google', value: known.length ? `${seen} de ${known.length}` : FEW, ok: known.length ? seen * 2 >= known.length : null, byWeek },
    { what: 'Veces que salen en 28 días', value: up === null ? FEW : nf(total('impressions')), ok: up, byWeek },
    { what: 'Posición media', value: now === null ? FEW : `${nf(now, 1)}${before === null ? '' : ` (antes ${nf(before, 1)})`}`, ok: now === null || before === null ? null : now <= before - 0.5, byWeek }
  ];
}

const MEANWHILE: Record<MeasureKind, string> = { paginas: 'Enlaza estas páginas desde las que ya tienen visitas.', mapa: 'Mantén al día los servicios, las fotos y el horario de la ficha.', enlaces: 'Sigue con las webs que aún no han contestado.', ninguna: 'Sigue con los Arreglos.' };

/** Todo lo que se sabe de la estrategia activa (o de la que se pida, ya cerrada). Nulo si no hay ninguna. */
export async function track(tenantId: string, projectId: string, now = new Date(), cycleId?: string): Promise<Tracked | null> {
  await assertProject(tenantId, projectId);
  const [cycle] = await db.select().from(seoCycles).where(and(eq(seoCycles.tenantId, tenantId), eq(seoCycles.projectId, projectId), cycleId ? eq(seoCycles.id, cycleId) : eq(seoCycles.status, 'activo'))).limit(1);
  if (!cycle) return null;
  const today = madridDay(now);
  const [lines, version, props, needs, history] = await Promise.all([
    db.select().from(seoCycleLines).where(and(eq(seoCycleLines.cycleId, cycle.id), eq(seoCycleLines.tenantId, tenantId))).orderBy(asc(seoCycleLines.sort), asc(seoCycleLines.createdAt)),
    currentDoc(tenantId, cycle.id),
    gscPropertiesForProject(tenantId, projectId).then((ps) => ps.filter((p) => p.status === 'activa').sort((a, b) => Number(Boolean(b.lastDate)) - Number(Boolean(a.lastDate)) || Number(b.kind === 'dominio') - Number(a.kind === 'dominio') || a.id - b.id)),
    db.select({ title: seoClientNeeds.title, dueOn: seoClientNeeds.dueOn, bet: seoClientNeeds.bet }).from(seoClientNeeds).where(and(eq(seoClientNeeds.tenantId, tenantId), eq(seoClientNeeds.projectId, projectId), eq(seoClientNeeds.status, 'pendiente'), eq(seoClientNeeds.required, true), or(eq(seoClientNeeds.cycleId, cycle.id), isNull(seoClientNeeds.cycleId)))),
    db.select({ doc: seoStrategyVersions.doc }).from(seoStrategyVersions).where(and(eq(seoStrategyVersions.tenantId, tenantId), eq(seoStrategyVersions.cycleId, cycle.id))).orderBy(desc(seoStrategyVersions.n))
  ]);
  const doc = version?.doc ?? docOfCycle(cycle, lines);
  // Una apuesta retirada ya no está en lo vigente: se busca en la última versión que la tenía.
  const betOf = (l: SeoCycleLine) => history.map((h) => h.doc.bets.find((b) => b.playbook === l.playbook)).find(Boolean) ?? betOfLine(l);
  const property = props[0] ? { id: props[0].id, firstDate: props[0].firstDate, lastDate: props[0].lastDate } : null;
  const data = dataAnswer({ connected: Boolean(property), lastDate: property?.lastDate ?? null, today });
  const chain = await chains(tenantId, projectId, lines);
  const works = await worksOf(tenantId, [...chain.values()].flat());
  const facts = await withPages(works, property);
  const tasks = lines.length ? await db.select({ line: seoTasks.cycleLineId, minutes: seoTasks.actualMinutes }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), inArray(seoTasks.cycleLineId, lines.map((l) => l.id)), inArray(seoTasks.status, ['hecha', 'verificada']))) : [];
  const bets: TrackedBet[] = [];
  for (const line of lines) {
    const ids = new Set(chain.get(line.id)!.map((l) => l.id));
    const mine = works.filter((w) => w.lineId === line.id);
    const done = works.filter((w) => ids.has(w.lineId) && w.doneOn).map((w) => facts.get(w.id)!);
    const bet = betOf(line);
    const kind = kindOf(line);
    const firstDoneOn = done.length ? done.reduce((m, f) => (f.doneOn < m ? f.doneOn : m), done[0].doneOn) : null;
    const own = firstDoneOn ? await ownFact(tenantId, projectId, kind, firstDoneOn, today) : null;
    const byWeeks = bet.signals.map((s) => s.byWeek).filter((n) => n > 0);
    const next = mine.find((w) => !['hecho', 'saltado'].includes(w.status));
    const result = resultAnswer({ kind, data, works: done, own, byWeeks, readDays: PLAYBOOKS[line.playbook as PlaybookKey]?.readDays ?? 56, endsOn: cycle.extendedUntil ?? cycle.endsOn, today, meanwhile: next ? `Sigue con «${next.title}».` : MEANWHILE[kind] });
    const live = mine.filter((w) => w.status !== 'saltado' || failedSkip(w));
    bets.push({
      lineId: line.id, key: bet.key, title: bet.title, status: line.status === 'cancelada' ? 'cancelada' : 'activa',
      hoursPlanned: round1(live.reduce((a, w) => a + w.hours, 0)),
      hoursDone: round1(mine.filter((w) => w.status === 'hecho').reduce((a, w) => a + w.hours, 0)),
      hoursReal: realHours(tasks.filter((t) => t.line === line.id)),
      answers: { data: kind === 'paginas' ? data : OWN_DATA, done: doneAnswer(mine.map((w) => ({ dueWeek: w.week, status: w.status, skipReason: w.skipReason })), today), signal: result.signal, result: result.result },
      signals: signalsOf(kind, done, own, deadlines(byWeeks, false).first, data.state === 'bien'),
      items: mine.map((w) => ({ id: w.id, title: w.title, week: w.week, status: w.status, hours: w.hours, keyword: w.keyword })),
      expect: bet.expect, trigger: line.status === 'cancelada' ? null : result.trigger, bet, firstDoneOn, own: kind !== 'paginas'
    });
  }
  return { cycle, today, versionN: version?.n ?? 0, doc, bets, data, needs, property };
}

/** La estrategia activa, para la pantalla. */
export async function getActive(tenantId: string, projectId: string, now = new Date()): Promise<ActiveStrategy | null> {
  const t = await track(tenantId, projectId, now);
  if (!t) return null;
  const c = t.cycle;
  const [pending, figures, [extra]] = await Promise.all([
    pendingApproval(c),
    strategyFigures(tenantId, projectId, now).catch((e) => {
      console.error('[seo] estrategia: cifras', projectId, e instanceof Error ? e.message : e);
      return [];
    }),
    // Lo hecho fuera de las apuestas: los Arreglos, con el tiempo apuntado o, si falta, el estimado.
    db.select({ minutes: sql<number>`coalesce(sum(coalesce(${seoTasks.actualMinutes}, ${seoTasks.minutes})), 0)::int` }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), isNull(seoTasks.cycleLineId), inArray(seoTasks.status, ['hecha', 'verificada']), gte(seoTasks.doneAt, new Date(`${c.startsOn}T00:00:00Z`)), lt(seoTasks.doneAt, new Date(now.getTime() + 86_400_000))))
  ]);
  const weeks = weekOf(c.startsOn, c.endsOn);
  return {
    data: t.data, cycleId: c.id, name: c.name, startsOn: c.startsOn, endsOn: c.endsOn, extendedUntil: c.extendedUntil, week: weekOf(c.startsOn, t.today), weeks, versionN: t.versionN, doc: t.doc,
    bets: t.bets.map(({ trigger: _t, bet: _b, firstDoneOn: _f, own: _o, ...b }) => b),
    reserve: { hours: t.doc.hours.reserve, done: round1(Number(extra?.minutes ?? 0) / 60) },
    now: figures,
    pendingApproval: pending
  };
}

/** Una persona da por hecho y comprobado un trabajo que Brain no puede ver (ficha, enlaces, un cambio sin rastro en la web). */
export async function markChecked(tenantId: string, projectId: string, slotId: string, by: { name: string; userId: number | null }, note: string, now = new Date()): Promise<void> {
  await assertProject(tenantId, projectId);
  const itemId = await db.transaction(async (tx) => {
    const [s] = await tx.select().from(seoCycleSlots).where(and(eq(seoCycleSlots.id, slotId), eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId))).for('update');
    if (!s) throw new StrategyError('Trabajo no encontrado.');
    if (s.briefId) throw new StrategyError('Un contenido se da por hecho al apuntar dónde se ha publicado.');
    if (!['encargado', 'hecho'].includes(s.status)) throw new StrategyError('Este trabajo aún no se ha encargado.');
    if (s.status !== 'hecho') await tx.update(seoCycleSlots).set({ status: 'hecho', updatedAt: now }).where(eq(seoCycleSlots.id, slotId));
    if (!s.planItemId) return null;
    await tx.update(seoPlanItems).set({ status: 'hecha', updatedAt: now }).where(and(eq(seoPlanItems.id, s.planItemId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'aprobada')));
    const tasks = await tx.update(seoTasks).set({ status: 'verificada', doneAt: sql`coalesce(${seoTasks.doneAt}, ${now.toISOString()}::timestamp)`, waitUntil: null, waitReason: null, verifyOn: null, updatedAt: now }).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), eq(seoTasks.origin, 'plan'), eq(seoTasks.originRef, s.planItemId), inArray(seoTasks.status, ['pendiente', 'esperando', 'hecha']))).returning({ id: seoTasks.id });
    if (tasks.length) await tx.insert(seoTaskEvents).values(tasks.map((t) => ({ tenantId, taskId: t.id, kind: 'verificada', userId: by.userId, byName: by.name.slice(0, 120), note: note.trim().slice(0, 1000) || 'Comprobado por una persona' })));
    return s.planItemId;
  });
  if (itemId) await markInterventionDone(tenantId, 'seo.plan', itemId, now);
}
