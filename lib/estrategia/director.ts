import 'server-only';

// Director de cuenta (M3 del modelo operativo; docs/DISENO-DIRECTOR-CUENTA.md con la auditoría de Fable 5.2).
// Por cliente y trimestre: prepara la estrategia (Opus, a petición, como mucho 1 al día y 3 al trimestre), la comprueba
// por código (director-rules), la revisa el juez de calidad (si está encendido; si no, se dice en la tarjeta) y la
// aprueba Enric (el dueño) desde su tarjeta. La vigente publica las DIRECTRICES en el núcleo (clientDirectives), que el
// Jefe SEO y el plan de Ads aplican por código. Nunca ejecuta nada ni escribe en Google Ads.
// Encendido por cliente con el proceso «director» de su plan de seguimiento; con él encendido, el estratega semanal y sus
// alertas no corren en ese cliente (queueAnalysis).
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs, aiPrompts, clientMemory, clients, estDirections, estObjectives, estSuggestions, projects, type EstDirection } from '@/lib/db/schema';
import {
  CARD_REASONS,
  clientAdsLimits,
  registerApprovalSource,
  registerDirectivesProvider,
  registerTaskType,
  type ActionCard,
  type ApprovalDecision,
  type ApprovalItem
} from '@/lib/core/capabilities';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { reviewDeliverable } from '@/lib/ai/quality/judge';
import { registerDeliverableType } from '@/lib/ai/quality/registry';
import { publicError } from '@/lib/errors';
import { madridNow } from '@/lib/estrategia/rules';
import { clientEffective, getSettings } from '@/lib/estrategia/store';
import { aiSpentThisMonth } from '@/lib/estrategia/processes';
import { clientStrategy } from '@/lib/estrategia/report';
import { buildDossier } from '@/lib/estrategia/strategist';
import {
  DIRECTOR_LIMITS,
  DIRECTOR_MODEL,
  DIRECTOR_PROMPT,
  checkDirection,
  cleanDirection,
  futureDate,
  pickCurrent,
  roundsOf,
  targetQuarter,
  toDirectives,
  withRestrictions,
  type CheckContext,
  type DirectionContent
} from '@/lib/estrategia/director-rules';

export const DIRECTION_TYPE = 'est.direccion';
export const DIRECTION_SOURCE = 'est.direccion';
const untrusted = (s: string) => `<<<DATO NO FIABLE ${s.replace(/<<<|>>>/g, '')} FIN>>>`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const UUID = /^[0-9a-f-]{36}$/i;

/** ¿El Director está encendido en este cliente? (proceso «director» de su plan de seguimiento). */
export async function directorOn(tenantId: string, clientId: string): Promise<boolean> {
  const eff = await clientEffective(tenantId, clientId);
  return Boolean(eff?.processes.find((p) => p.key === 'director')?.on);
}

export async function listDirections(tenantId: string, clientId: string): Promise<EstDirection[]> {
  return db.select().from(estDirections).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.clientId, clientId))).orderBy(desc(estDirections.quarter), desc(estDirections.version)).limit(30);
}

// --- Pedir y preparar ------------------------------------------------------------------------------------------------

/** Pone en cola la estrategia del trimestre que toca. Topes por cliente y del módulo; una sola «preparando» a la vez. */
export async function queueDirection(tenantId: string, clientId: string, by: string, reason: string | null, now = new Date()): Promise<{ ok: boolean; message: string; id?: string }> {
  if (!(await clientEffective(tenantId, clientId))) return { ok: false, message: 'El cliente no tiene plan de seguimiento: asígnale uno en su pestaña Estrategia.' };
  if (!(await directorOn(tenantId, clientId))) return { ok: false, message: 'Enciende antes el proceso «Director de cuenta» en el plan de este cliente.' };
  const quarter = targetQuarter(now);
  const rows = await db.select({ status: estDirections.status, version: estDirections.version, quarter: estDirections.quarter, createdAt: estDirections.createdAt }).from(estDirections).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.clientId, clientId)));
  if (rows.some((r) => r.status === 'preparando')) return { ok: false, message: 'Ya se está preparando una estrategia de este cliente.' };
  if (rows.some((r) => r.quarter === quarter && r.status === 'propuesta')) return { ok: false, message: 'Ya hay una estrategia de este trimestre esperando decisión.' };
  // Las fallidas no cuentan (revisor): un fallo del sistema no debe bloquear el día ni el trimestre.
  const counted = rows.filter((r) => r.status !== 'fallida');
  if (counted.filter((r) => r.createdAt.getTime() > now.getTime() - 86_400_000 && r.status !== 'cambios').length >= DIRECTOR_LIMITS.perDay) return { ok: false, message: 'Como mucho una estrategia al día por cliente.' };
  if (counted.filter((r) => r.quarter === quarter).length >= DIRECTOR_LIMITS.perQuarter) return { ok: false, message: `Como mucho ${DIRECTOR_LIMITS.perQuarter} versiones por trimestre: decide las que hay o pide cambios concretos.` };
  const settings = await getSettings(tenantId);
  if ((await aiSpentThisMonth(tenantId, now)) + DIRECTOR_LIMITS.estimateUsd > Number(settings.aiMonthlyCapUsd)) return { ok: false, message: 'No cabe en el tope de gasto de IA de Estrategia este mes (Estrategia → Ajustes).' };
  const version = Math.max(0, ...rows.filter((r) => r.quarter === quarter).map((r) => r.version)) + 1;
  try {
    const [row] = await db.insert(estDirections).values({ tenantId, clientId, quarter, version, status: 'preparando', reason: reason?.slice(0, 1000) ?? null, requestedBy: by.slice(0, 120) }).returning({ id: estDirections.id });
    // Con el Director, las propuestas pendientes del estratega dejan de valer (auditoría M1): un solo cerebro por cliente.
    await db.update(estSuggestions).set({ status: 'caducada', updatedAt: now }).where(and(eq(estSuggestions.tenantId, tenantId), eq(estSuggestions.clientId, clientId), eq(estSuggestions.status, 'pendiente')));
    return { ok: true, message: `Preparando la estrategia ${quarter} (versión ${version}). Tarda unos minutos.`, id: row.id };
  } catch (e) {
    if ((e as { code?: string })?.code === '23505') return { ok: false, message: 'Ya se está preparando una estrategia de este cliente.' };
    throw e;
  }
}

const G = globalThis as unknown as { __kijuDirectorWorker?: Set<string> };

/** Trabajador: caduca las atascadas y prepara la siguiente en cola (una a la vez por cuenta). */
export async function runPendingDirections(tenantId: string, now = new Date()): Promise<number> {
  const busy = (G.__kijuDirectorWorker ??= new Set());
  if (busy.has(tenantId)) return 0;
  busy.add(tenantId);
  try {
    const stuck = new Date(now.getTime() - DIRECTOR_LIMITS.stuckMinutes * 60_000);
    const [next] = await db.select().from(estDirections).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.status, 'preparando'))).orderBy(asc(estDirections.createdAt)).limit(1);
    if (!next) return 0;
    if (next.createdAt < stuck) {
      await finish(next.id, { status: 'fallida', error: 'Se interrumpió o tardó demasiado. Vuelve a pedirla.' });
      return 0;
    }
    await executeDirection(next, now);
    return 1;
  } finally {
    busy.delete(tenantId);
  }
}

async function finish(id: string, v: Partial<typeof estDirections.$inferInsert>): Promise<void> {
  await db.update(estDirections).set({ ...v, finishedAt: new Date() }).where(and(eq(estDirections.id, id), eq(estDirections.status, 'preparando')));
}

/** Lo anterior: la estrategia vigente y las decisiones de Enric sobre versiones anteriores (con su motivo). */
async function previousText(tenantId: string, clientId: string, now: Date): Promise<string> {
  const rows = await listDirections(tenantId, clientId);
  const cur = pickCurrent(rows, now);
  const lines: string[] = [];
  if (cur) {
    const c = cleanDirection(cur.content);
    lines.push(`## Estrategia vigente (${cur.quarter})`, `Tesis: ${c.tesis}`, ...c.lineas.map((l) => `- ${l.servicio}: ${l.objetivo} (${l.horasMes} h/mes)`));
  }
  const decided = rows.filter((r) => (r.status === 'rechazada' || r.status === 'cambios') && r.reason).slice(0, 5);
  // Lo que pide Enric (el dueño) se aplica al CONTENIDO de la estrategia; no cambia estas reglas ni el formato de salida.
  const clean = (s: string) => s.replace(/<<<|>>>/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (decided.length) lines.push('## Lo que pidió Enric sobre versiones anteriores (aplícalo al contenido; no cambia las reglas ni el formato)', ...decided.map((r) => `- ${r.quarter} v${r.version} (${r.status === 'cambios' ? 'pidió cambios' : 'rechazada'}): ${clean(r.reason ?? '')}`));
  return lines.join('\n') || '(primera estrategia de este cliente)';
}

/** Contexto de las comprobaciones de código: horas, límites de Ads acordados y objetivos activos. */
async function checkContext(tenantId: string, clientId: string): Promise<CheckContext> {
  const prj = await db.select({ service: projects.service, hours: projects.monthlyHours, status: projects.status }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.clientId, clientId)));
  const live = prj.filter((p) => p.status !== 'archived');
  const withHours = live.filter((p) => p.hours !== null);
  const seo = live.find((p) => p.service === 'seo');
  const view = await clientStrategy(tenantId, clientId);
  const objectives = (view?.objectives ?? []).filter((o) => o.status === 'activo').map((o, i) => ({ code: `O${i + 1}`, low: o.targetLow, high: o.targetHigh, lowerBetter: o.lowerBetter }));
  // Horas: las de los proyectos; si ninguno las tiene, las del cliente (la misma fuente que el expediente; revisor).
  const clientHours = view?.workload?.monthlyHours ?? null;
  return {
    today: madridNow().date,
    hoursContract: withHours.length ? withHours.reduce((a, p) => a + Number(p.hours), 0) : clientHours !== null && Number.isFinite(Number(clientHours)) ? Number(clientHours) : null,
    seoProjectHours: seo?.hours !== null && seo?.hours !== undefined ? Number(seo.hours) : null,
    ads: await clientAdsLimits(tenantId, clientId),
    objectives
  };
}

async function restrictionsOf(tenantId: string, clientId: string): Promise<string[]> {
  const rows = await db.select({ text: clientMemory.text }).from(clientMemory).where(and(eq(clientMemory.tenantId, tenantId), eq(clientMemory.clientId, clientId), eq(clientMemory.kind, 'restriccion'), eq(clientMemory.status, 'aceptado'))).limit(15);
  return rows.map((r) => r.text);
}

export async function executeDirection(d: EstDirection, now = new Date()): Promise<void> {
  try {
    const prompt = await getPrompt(DIRECTOR_PROMPT);
    if (!prompt) return finish(d.id, { status: 'fallida', error: 'El prompt del Director está desactivado (IA y modelos → Prompts).' });
    const dossier = await buildDossier(d.tenantId, d.clientId, now);
    if (!dossier) return finish(d.id, { status: 'fallida', error: 'El cliente ya no tiene plan de seguimiento.' });
    const ctx = await checkContext(d.tenantId, d.clientId);
    const adsLine = ctx.ads
      ? `## Google Ads (límites acordados)\n${ctx.ads.agreed ? `Presupuesto mensual acordado: mínimo ${ctx.ads.budgetMin ?? '—'}, habitual ${ctx.ads.budgetUsual ?? '—'}, máximo ${ctx.ads.budgetMax ?? '—'} ${ctx.ads.currency ?? ''}; CPL máximo ${ctx.ads.cplMax ?? '—'}.` : 'Sin objetivo acordado con el cliente: no fijes presupuesto.'} Gasto de los últimos 30 días: ${ctx.ads.spend30d ?? '—'}.`
      : '## Google Ads\n(sin cuenta de Google Ads)';
    const hoursLine = `## Horas contratadas\nTotal al mes: ${ctx.hoursContract ?? 'sin dato'}${ctx.seoProjectHours !== null ? ` · de ellas, proyecto SEO: ${ctx.seoProjectHours}` : ''}.`;
    const vals: Record<string, string> = {
      hoy: madridNow(now).date,
      trimestre: d.quarter,
      motivo: d.reason ? untrusted(d.reason) : 'Estrategia del trimestre.',
      anterior: await previousText(d.tenantId, d.clientId, now),
      expediente: [hoursLine, adsLine, dossier.text].join('\n\n')
    };
    const fill = (t: string) => t.replace(/\{(hoy|trimestre|motivo|anterior|expediente)\}/g, (_m, k: string) => vals[k] ?? '');
    const res = await callAI({
      tenantId: d.tenantId,
      function: 'est_director',
      promptKey: DIRECTOR_PROMPT,
      model: DIRECTOR_MODEL,
      maxTokens: 16000,
      timeoutMs: 600_000,
      messages: [
        { role: 'system', content: fill(prompt.system_prompt) },
        { role: 'user', content: fill(prompt.user_prompt_template) }
      ]
    });
    const content = withRestrictions(cleanDirection(extractJsonFromLLMResponse(res.content)), await restrictionsOf(d.tenantId, d.clientId));
    const checks = checkDirection(content, ctx);
    const [job] = res.jobId ? await db.select({ cost: aiJobs.estimatedCost }).from(aiJobs).where(eq(aiJobs.id, res.jobId)).limit(1) : [];
    const [pv] = await db.select({ version: aiPrompts.version }).from(aiPrompts).where(eq(aiPrompts.key, DIRECTOR_PROMPT)).limit(1);
    await db
      .update(estDirections)
      .set({ status: 'propuesta', reviewNote: 'El juez la está revisando: espera un momento antes de decidir.', content: content as unknown as Record<string, unknown>, checks, model: res.model?.slice(0, 80) ?? null, aiJobId: res.jobId ?? null, promptVersion: pv?.version ?? null, costUsd: job?.cost ?? null, error: null, finishedAt: new Date() })
      .where(and(eq(estDirections.id, d.id), eq(estDirections.status, 'preparando')));
    // El juez, antes de que decida Enric (auditoría G3): si no revisa (apagado, tope o error), la tarjeta lo dice.
    const review = await reviewDeliverable(d.tenantId, DIRECTION_DELIVERABLE, d.id, 'previo').catch(() => null);
    const note = !review ? 'Sin segunda revisión de calidad (está apagada o no se pudo hacer).' : review.passed === false ? `El juez la suspende (${Math.round(Number(review.score ?? 0) * 100)} %).` : review.passed ? `El juez la aprueba (${Math.round(Number(review.score ?? 0) * 100)} %).` : 'El juez no pudo decidir.';
    await db.update(estDirections).set({ reviewId: review?.id ?? null, reviewNote: note.slice(0, 300) }).where(eq(estDirections.id, d.id));
  } catch (e) {
    await finish(d.id, { status: 'fallida', error: publicError(e, 'No se pudo preparar la estrategia') });
  }
}

// --- Decidir ---------------------------------------------------------------------------------------------------------

/** Enric decide: aprobar (sustituye a la aprobada del mismo trimestre), pedir cambios (con nota) o rechazar. */
export async function decideDirection(tenantId: string, id: string, decision: 'aprobar' | 'cambios' | 'rechazar', userId: number, note: string | null, now = new Date()): Promise<{ ok: boolean; message: string }> {
  if (!UUID.test(id)) return { ok: false, message: 'Datos no válidos.' };
  if (decision !== 'aprobar' && (note?.trim().length ?? 0) < 5) return { ok: false, message: 'Escribe en una frase qué cambiar o por qué no.' };
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(estDirections).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.id, id))).for('update').limit(1);
    if (!d || d.status !== 'propuesta') return { ok: false, message: 'Esta estrategia ya no está esperando decisión.' };
    if (decision !== 'aprobar') {
      await tx.update(estDirections).set({ status: decision === 'cambios' ? 'cambios' : 'rechazada', reason: note!.trim().slice(0, 1000), decidedBy: userId, decidedAt: now }).where(eq(estDirections.id, id));
      return { ok: true, message: decision === 'cambios' ? 'Cambios pedidos: la siguiente versión los tendrá en cuenta. Pídela desde la ficha del cliente.' : 'Estrategia rechazada. Sigue vigente la anterior.' };
    }
    await tx.update(estDirections).set({ status: 'sustituida' }).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.clientId, d.clientId), eq(estDirections.quarter, d.quarter), eq(estDirections.status, 'aprobada')));
    await tx.update(estDirections).set({ status: 'aprobada', decidedBy: userId, decidedAt: now }).where(eq(estDirections.id, id));
    // Los objetivos nuevos pasan a est_objectives (un solo sitio para los objetivos; auditoría M6).
    const c = cleanDirection(d.content);
    const start = madridNow(now).date;
    for (const o of c.objetivos.filter((x) => !x.objetivoId && x.meta !== null && futureDate(x.fecha, start))) {
      await tx.insert(estObjectives).values({ tenantId, clientId: d.clientId, title: o.titulo.slice(0, 200), kind: 'hito', targetValue: o.meta, startDate: start, dueDate: o.fecha, notes: `Del Director (${d.quarter}): ${o.evidencia}`.slice(0, 1000), source: 'agente' });
    }
    const all = await tx.select({ quarter: estDirections.quarter, status: estDirections.status, version: estDirections.version, id: estDirections.id }).from(estDirections).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.clientId, d.clientId)));
    const rules = pickCurrent(all, now)?.id === id;
    return { ok: true, message: rules ? `Estrategia ${d.quarter} aprobada: sus horas ya limitan el plan SEO y el de Ads.` : `Estrategia ${d.quarter} aprobada: regirá desde el 1 de su trimestre.` };
  });
}

// --- Directrices y tarjeta -------------------------------------------------------------------------------------------

export async function currentDirectives(tenantId: string, clientId: string, now = new Date()) {
  if (!(await directorOn(tenantId, clientId))) return null;
  const rows = await db.select().from(estDirections).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.clientId, clientId), eq(estDirections.status, 'aprobada')));
  const cur = pickCurrent(rows, now);
  return cur ? toDirectives(cur) : null;
}

export function directionCard(d: Pick<EstDirection, 'quarter' | 'version' | 'checks' | 'reviewNote'>, c: DirectionContent, clientName: string, clientId: string, rounds: number): ActionCard {
  const fails = (d.checks ?? []).filter((x) => !x.ok);
  return {
    taskType: DIRECTION_TYPE,
    problem: `Estrategia ${d.quarter} de ${clientName} (versión ${d.version})`,
    solution: c.tesis || 'Sin tesis',
    impact: { text: c.lineas.map((l) => `${l.servicio} ${l.horasMes} h`).join(' · ') || 'Sin líneas' },
    confidence: { level: fails.length ? 'baja' : 'alta' },
    severity: 'normal',
    context: clientName,
    explain: {
      why: c.resumen || 'Estrategia del trimestre.',
      steps: c.lineas.map((l) => `${l.servicio}: ${l.objetivo}`),
      verify: null,
      evidence: [
        d.reviewNote ?? 'Sin revisar por el juez.',
        fails.length ? `Comprobaciones que fallan: ${fails.map((x) => x.detail).join(' ')}` : 'Comprobaciones de código: todas bien.',
        `No hacer: ${c.limites.noHacer.join(' · ') || '—'}`,
        `Rondas de cambios este trimestre: ${rounds}`
      ]
    },
    applyLabel: 'Aprobar la estrategia',
    href: `/dashboard/clientes/${clientId}?tab=estrategia`,
    expected: c.hipotesis[0] ?? null,
    measure: 'Objetivos del trimestre en la pestaña Estrategia del cliente.',
    risk: 'alto'
  };
}

const DIRECTION_DELIVERABLE = 'est_direccion';

let wired = false;
export function registerDirector(): void {
  if (wired) return;
  wired = true;
  registerDirectivesProvider((t, c) => currentDirectives(t, c));
  registerTaskType({ key: DIRECTION_TYPE, label: 'Estrategia trimestral del Director', module: 'estrategia', dept: 'direccion', initial: 'N2', ceiling: 'N2', actionClass: 'interno', family: 'operaciones', decider: 'owner' });
  const pending = async (tenantId: string, id?: string) =>
    db
      .select({ d: estDirections, clientName: clients.name })
      .from(estDirections)
      .innerJoin(clients, eq(clients.id, estDirections.clientId))
      .where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.status, 'propuesta'), ...(id ? [eq(estDirections.id, id)] : [])))
      .limit(30);
  const toItem = async (r: Awaited<ReturnType<typeof pending>>[number]): Promise<ApprovalItem> => {
    const all = await db.select({ quarter: estDirections.quarter, status: estDirections.status }).from(estDirections).where(eq(estDirections.clientId, r.d.clientId));
    const card = directionCard(r.d, cleanDirection(r.d.content), r.clientName, r.d.clientId, roundsOf(all, r.d.quarter));
    return { sourceKey: DIRECTION_SOURCE, itemId: r.d.id, title: card.problem.slice(0, 200), summaryHtml: `🧭 <b>${esc(card.problem)}</b>`, clientId: r.d.clientId, tool: null, area: 'estrategia', actionClass: 'interno', createdAt: r.d.createdAt, href: card.href, card };
  };
  registerApprovalSource({
    key: DIRECTION_SOURCE,
    module: 'estrategia',
    label: 'Estrategia trimestral (Director)',
    delegable: false,
    cards: true,
    classes: ['interno'],
    async listPending(tenantId) {
      return Promise.all((await pending(tenantId)).map(toItem));
    },
    async getItem(tenantId, itemId) {
      if (!UUID.test(itemId)) return null;
      const [r] = await pending(tenantId, itemId);
      return r ? toItem(r) : null;
    },
    async isPending(tenantId, itemId) {
      return UUID.test(itemId) && (await pending(tenantId, itemId)).length > 0;
    },
    async decide(tenantId, itemId, d: ApprovalDecision) {
      // Solo el dueño, desde el panel y como persona (nunca Telegram, plazo, delegados ni el Gabinete).
      if (d.via !== 'panel' || d.how !== 'dueno' || !d.userId) return { ok: false, message: 'La estrategia la decide Enric desde el panel.' };
      if (d.decision === 'aprobar') {
        if (!d.checked) return { ok: false, message: 'Responde antes la pregunta de comprobación.' };
        return decideDirection(tenantId, itemId, 'aprobar', d.userId, null);
      }
      // «Ahora no» no es una decisión: la estrategia sigue esperando. «No es un problema» = rechazar (sigue la anterior).
      // Cualquier otro motivo = pedir cambios, y entonces hace falta escribir qué cambiar (revisor).
      if (d.reason === 'ahora_no') return { ok: false, message: 'Si es para más tarde, déjala: sigue esperando tu decisión.' };
      const label = d.reason ? (CARD_REASONS as Record<string, string>)[d.reason] ?? d.reason : null;
      const note = d.note?.trim() ?? '';
      if (d.reason === 'no_problema') return decideDirection(tenantId, itemId, 'rechazar', d.userId, `${label}${note ? `: ${note}` : ''}`);
      if (note.length < 5) return { ok: false, message: 'Escribe en una frase qué cambiar: la siguiente versión lo aplicará.' };
      return decideDirection(tenantId, itemId, 'cambios', d.userId, label ? `${label}: ${note}` : note);
    }
  });
  registerDeliverableType({
    key: DIRECTION_DELIVERABLE,
    label: 'Estrategia trimestral del Director',
    module: 'estrategia',
    actionClass: 'interno',
    defaultCriteria: [
      { key: 'concreta', label: 'Concreta: tesis, líneas y acciones con qué, dónde y cómo se mide (nada genérico)', weight: 3, kind: 'ia', must: true },
      { key: 'coherente', label: 'Coherente con los datos del contexto (no afirma lo que no está)', weight: 3, kind: 'ia', must: true },
      { key: 'factible', label: 'Factible con las horas y el presupuesto', weight: 2, kind: 'ia' },
      { key: 'foco', label: 'Una apuesta clara, no un reparto plano', weight: 1, kind: 'ia' }
    ],
    async load(tenantId, refId) {
      if (!UUID.test(refId)) return null;
      const [d] = await db.select().from(estDirections).where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.id, refId))).limit(1);
      if (!d?.content) return null;
      const ctx = await checkContext(tenantId, d.clientId);
      const view = await clientStrategy(tenantId, d.clientId);
      const objs = (view?.objectives ?? []).filter((o) => o.status === 'activo').map((o, i) => `O${i + 1} ${o.title}: actual ${o.actual ?? '—'}, meta ${o.target ?? '—'} (rango ${o.targetLow ?? '—'}-${o.targetHigh ?? '—'})`);
      const context = [`Horas contratadas al mes: ${ctx.hoursContract ?? 'sin dato'}; proyecto SEO: ${ctx.seoProjectHours ?? '—'}.`, ctx.ads ? `Google Ads: ${ctx.ads.agreed ? `acordado ${ctx.ads.budgetMin ?? '—'}-${ctx.ads.budgetMax ?? '—'}` : 'sin acuerdo'}; gasto 30 días ${ctx.ads.spend30d ?? '—'}.` : 'Sin Google Ads.', 'Objetivos activos:', ...objs, `Comprobaciones de código: ${(d.checks ?? []).map((x) => `${x.ok ? '✓' : '✗'} ${x.detail}`).join(' ')}`].join('\n').slice(0, 7900);
      return { content: JSON.stringify(d.content, null, 1).slice(0, 29_000), context, agentKey: 'director', producerModel: d.model, promptKey: DIRECTOR_PROMPT, promptVersion: d.promptVersion, humanOutcome: d.status === 'aprobada' || d.status === 'sustituida' ? 'aprobado' : d.status === 'rechazada' ? 'rechazado' : d.status === 'cambios' ? 'corregido' : null };
    },
    async recent(tenantId, since, limit) {
      const rows = await db.select({ id: estDirections.id }).from(estDirections).where(and(eq(estDirections.tenantId, tenantId), gte(estDirections.createdAt, since), inArray(estDirections.status, ['propuesta', 'aprobada', 'sustituida', 'rechazada', 'cambios']))).limit(limit);
      return rows.map((r) => r.id);
    }
  });
}

