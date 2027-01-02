import 'server-only';

// SEO · Plan de mejora (Hito 1, 23 nov 2026). Sin IA: las propuestas salen de los hallazgos abiertos (rules.ts).
//   - regeneratePlan: pone al día las propuestas pendientes del proyecto (una por técnica; lo ya aprobado o descartado
//     no se vuelve a proponer salvo que aparezcan hallazgos nuevos). Se llama al terminar cada auditoría y a mano.
//   - approvePlanItem: crea el encargo con el contrato del núcleo (workSource().createTask, con el proyecto), enlaza los
//     hallazgos al encargo y registra la intervención (técnica + hipótesis) en el núcleo.
//   - Cuando el encargo se termina, el núcleo marca la intervención como hecha y la propuesta pasa a «hecha».
//   Desde el 26 nov 2026 (Plan A+B): al aprobar se puede elegir lista, responsable, fecha, título, horas y quitar páginas
//   (sin IA si se elige la lista); descartar lleva motivo y actúa (el cliente no lo quiere → a su memoria; ya está hecho
//   → se vuelve a auditar); el plan se reparte por meses (planSchedule) y a principios de mes se avisa por Telegram.
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlRuns, findings, projects, seoPlanItems, type SeoPlanItem } from '@/lib/db/schema';
import { clickupOf } from '@/lib/seo/equipo/equipo';
import { registerScheduled, telegramOutbound, workSource, type RequestStatus, type TaskOptions } from '@/lib/core/capabilities';
import { addMemory } from '@/lib/core/clients';
import { registerJobKind } from '@/lib/core/jobs';
import { linkFindingToRequest } from '@/lib/core/findings';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { cancelIntervention, completeHypothesis, interventionsBySource, recordIntervention } from '@/lib/core/interventions';
import { startProjectAudit } from '@/lib/seo/salud/audit';
import { ORIGENES } from '@/lib/seo/salud/origenes';
import { enqueueKeywordMap } from '@/lib/seo/mapa/mapa';
import { SEO_KINDS } from '@/lib/seo/salud/kinds';
import { COLETILLA, SIN_CLICS, techniqueWorkType, buildPlan, scheduleMonths, type PlanFinding, type PlanSeverity } from '@/lib/seo/plan/rules';
import { urlKey } from '@/lib/seo/inventario/rules';
import { leerGuardado, paginasQueSobran } from '@/lib/seo/paginas/datos';
import { accountTechniqueTrends } from '@/lib/core/technique-trends';
import { planFactors } from '@/lib/core/technique-trends-rules';

export const PLAN_SOURCE = 'seo.plan';
const LABELS = Object.fromEntries(SEO_KINDS.map((k) => [k.kind, k.title]));

export class PlanError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}

async function impressionsByUrl(tenantId: string, projectId: string): Promise<Map<string, number>> {
  const props = await gscPropertiesForProject(tenantId, projectId);
  if (!props.length) return new Map();
  const rows = (await db.execute(sql`
    SELECT p.url, sum(d.impressions)::int AS impressions
    FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id
    WHERE d.property_id IN (${sql.join(props.map((p) => sql`${p.id}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 90
    GROUP BY p.url`)) as unknown as { url: string; impressions: number }[];
  return new Map(rows.map((r) => [r.url, Number(r.impressions)]));
}

/** Las propuestas aprobadas cuyo encargo ya se terminó pasan a «hecha» (lo sabe el registro de intervenciones). */
async function markDone(tenantId: string, projectId: string): Promise<void> {
  const approved = await db
    .select({ id: seoPlanItems.id })
    .from(seoPlanItems)
    .where(and(eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'aprobada')));
  if (!approved.length) return;
  const done = (await interventionsBySource(tenantId, PLAN_SOURCE, approved.map((a) => a.id))).filter((i) => i.status === 'hecha').map((i) => i.sourceRef);
  if (done.length) await db.update(seoPlanItems).set({ status: 'hecha', updatedAt: new Date() }).where(inArray(seoPlanItems.id, done));
}

/** Pone al día las propuestas del proyecto con los hallazgos abiertos. */
export async function regeneratePlan(tenantId: string, projectId: string): Promise<{ pending: number; created: number; expired: number }> {
  const [project] = await db.select({ monthlyHours: projects.monthlyHours }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!project) throw new PlanError('Proyecto no encontrado');
  await markDone(tenantId, projectId);
  const [open, items, impressions, sobran, { contexto }] = await Promise.all([
    db
      .select({ id: findings.id, kind: findings.kind, severity: findings.severity, url: findings.url, query: findings.query, evidence: findings.evidence })
      .from(findings)
      .where(and(eq(findings.projectId, projectId), eq(findings.tenantId, tenantId), inArray(findings.source, ORIGENES), eq(findings.status, 'abierto'))),
    db.select().from(seoPlanItems).where(and(eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId))),
    impressionsByUrl(tenantId, projectId),
    paginasQueSobran(tenantId, projectId),
    leerGuardado(tenantId, projectId)
  ]);
  // Lo que contó una persona: si no se quieren más páginas por población, no se proponen.
  const sinZonas = contexto?.vigente?.evitar.some((e) => e.apuesta === 'paginas_servicio_zona') ?? false;
  // Lo que ya está en una propuesta decidida (aprobada, hecha o descartada) no se vuelve a proponer.
  // Simulación del 27 nov: una propuesta «hecha» cuyos hallazgos siguen abiertos NO los cubre si, tras hacerse, ya pasó al
  // menos una auditoría completa (que los habría cerrado de estar arreglados) y 14 días: se vuelven a proponer.
  const VERIFY_MS = 14 * 86_400_000;
  const [lastAudit] = await db.select({ at: crawlRuns.finishedAt }).from(crawlRuns).where(and(eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.finishedAt)).limit(1);
  // Tarjeta de Acción (13 dic 2026): lo marcado «Ya lo hice» (hecha sin encargo) no espera 14 días: «Ya lo hice» lanza una
  // auditoría completa y, si esa auditoría lo sigue viendo, se vuelve a proponer.
  const manual = (i: (typeof items)[number]) => i.status === 'hecha' && !i.requestRef;
  // Los enlaces y lo que citan los asistentes tardan meses en moverse y la auditoría de la web no los cierra.
  const lentos = new Set(open.filter((f) => f.kind === 'seo.link_gap' || f.kind === 'seo.ai_competitor_only').map((f) => f.id));
  const LENTO_MS = 75 * 86_400_000;
  const unverified = (i: (typeof items)[number]) => i.status === 'hecha' && (manual(i) || Date.now() - i.updatedAt.getTime() > VERIFY_MS) && Boolean(lastAudit?.at && lastAudit.at > i.updatedAt);
  // Quien no quiere cambiar la plantilla sigue teniendo títulos que no caben: se proponen página a página. Lo aplazado o ya hecho, no.
  const noQuiere = (i: (typeof items)[number]) => i.technique === COLETILLA && i.status === 'descartada' && ![DISCARD_REASONS.no_prioritario, DISCARD_REASONS.ya_hecho].some((m) => i.rejectNote?.startsWith(m));
  const sinColetilla = items.some(noQuiere);
  const covered = new Set(items.filter((i) => !noQuiere(i) && i.status !== 'pendiente' && i.status !== 'caducada' && !unverified(i)).flatMap((i) => i.findingIds));
  for (const i of items) if (i.status === 'hecha' && Date.now() - i.updatedAt.getTime() < LENTO_MS) for (const id of i.findingIds) if (lentos.has(id)) covered.add(id);
  // Las búsquedas y temas del mapa traen sus impresiones y su valor de negocio en la evidencia.
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  // Las URLs de un grupo de páginas puerta no se proponen además como duplicadas (misma técnica, tarea doble).
  const doorwayUrls = new Set(open.filter((f) => f.kind === 'seo.doorway_pages').flatMap((f) => ((f.evidence as { urls?: string[] } | null)?.urls ?? [])));
  const free: PlanFinding[] = open
    .filter((f) => !covered.has(f.id))
    // Nadie arregla una página que conviene quitar.
    .filter((f) => !(f.url && sobran.has(urlKey(f.url))) && !(sinZonas && f.kind === 'seo.zone_page_missing'))
    .filter((f) => !((f.kind === 'seo.near_duplicate' || f.kind === 'seo.duplicate_content') && f.url && doorwayUrls.has(f.url)))
    .map((f) => {
      const e = (f.evidence ?? {}) as Record<string, unknown>;
      return { id: f.id, kind: f.kind, url: f.url, query: f.query, severity: f.severity as PlanSeverity, impressions: num(e.impresiones), valor: num(e.valor), gain: num(e.clicsMes), peso: num(e.peso), h1: f.kind === 'seo.h1_multiple' && Array.isArray(e.h1) ? e.h1.filter((x): x is string => typeof x === 'string') : null, titulo: !sinColetilla && f.kind === 'seo.title_long' && typeof e.title === 'string' ? e.title : null };
    });
  const factors = planFactors(await accountTechniqueTrends(tenantId).catch(() => []));
  const drafts = buildPlan(free, impressions, project.monthlyHours != null ? Number(project.monthlyHours) : null, LABELS, factors);

  let created = 0;
  const keep = new Set<string>();
  // Solo la cola por reglas se rehace aquí (plan de ciclos, 27 nov 2026): lo que viene de una estrategia (origin «ia»)
  // o de una persona no se empareja, no se sobrescribe y no caduca.
  const ruleItems = items.filter((i) => i.origin === 'reglas');
  for (const d of drafts) {
    const same = ruleItems.filter((i) => i.technique === d.technique);
    const pending = same.find((i) => i.status === 'pendiente');
    const values = {
      title: d.title,
      description: d.description,
      findingIds: d.findingIds,
      urls: d.urls,
      priority: d.priority,
      score: d.score,
      estHours: d.estHours.toFixed(1),
      hypothesis: d.hypothesis,
      evidence: d.evidence,
      updatedAt: new Date()
    };
    if (pending) {
      await db.update(seoPlanItems).set(values).where(eq(seoPlanItems.id, pending.id));
      keep.add(pending.id);
    } else {
      // Clave nueva por técnica (técnica#n): una propuesta decidida nunca se reutiliza.
      const n = same.reduce((m, i) => Math.max(m, Number(i.planKey.split('#')[1] ?? 0)), 0) + 1;
      const [row] = await db
        .insert(seoPlanItems)
        .values({ tenantId, projectId, planKey: `${d.technique}#${n}`, technique: d.technique, origin: 'reglas', ...values })
        // Otra pasada a la vez (la tarea de fondo y el botón) puede haber creado la misma: vale la suya.
        .onConflictDoNothing()
        .returning({ id: seoPlanItems.id });
      if (!row) continue;
      keep.add(row.id);
      created++;
    }
  }
  // Pendientes que ya no tienen hallazgos detrás (se arreglaron o se descartaron): caducan.
  const stale = ruleItems.filter((i) => i.status === 'pendiente' && !keep.has(i.id)).map((i) => i.id);
  if (stale.length) await db.update(seoPlanItems).set({ status: 'caducada', updatedAt: new Date() }).where(inArray(seoPlanItems.id, stale));
  return { pending: keep.size, created, expired: stale.length };
}

export async function listPlanItems(tenantId: string, projectId: string): Promise<SeoPlanItem[]> {
  return db
    .select()
    .from(seoPlanItems)
    .where(and(eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId)))
    // Parte 11: dentro de cada prioridad, el factor aprendido de la técnica (1 sin datos suficientes).
    .orderBy(asc(seoPlanItems.priority), sql`${seoPlanItems.score} * coalesce((${seoPlanItems.evidence}->>'factorTecnica')::float, 1) DESC`);
}

export type ApproveOptions = {
  note?: string;
  title?: string;
  estHours?: number;
  /** Páginas que se quedan en el encargo (las quitadas vuelven a proponerse en la siguiente tanda). */
  urls?: string[];
  listId?: string | null;
  assigneeId?: string | null;
  dueDate?: string | null;
};

const PRIORITY_TO_TASK: Record<number, number> = { 1: 2, 2: 3, 3: 4 };

/** Aprueba una propuesta: encargo (con el proyecto), hallazgos enlazados e intervención registrada. */
export async function approvePlanItem(tenantId: string, projectId: string, itemId: string, by: string, opts: ApproveOptions | string = {}): Promise<{ ok: boolean; message: string; url: string | null }> {
  const o: ApproveOptions = typeof opts === 'string' ? { note: opts } : opts;
  const [project] = await db.select({ clientId: projects.clientId, name: projects.name }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!project?.clientId) throw new PlanError('El proyecto no tiene cliente: no se puede crear el encargo.');
  const ws = workSource();
  if (!ws?.createTask) throw new PlanError('Operaciones no está disponible para crear encargos: inténtalo más tarde.');
  // Se reclama la propuesta (de pendiente a aprobada) para que dos personas no creen dos encargos.
  const [item] = await db
    .update(seoPlanItems)
    .set({ status: 'aprobada', decidedBy: by.slice(0, 120), decidedAt: new Date(), requestError: null, updatedAt: new Date(),
      // La fecha del encargo es también la de su tarea.
      evidence: o.dueDate ? sql`${seoPlanItems.evidence} || jsonb_build_object('fecha', ${o.dueDate}::text)` : sql`${seoPlanItems.evidence} - 'fecha'` })
    .where(and(eq(seoPlanItems.id, itemId), eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'pendiente')))
    .returning();
  if (!item) throw new PlanError('Otra persona la acaba de decidir o ya no está pendiente.');
  // Lo que cambió la persona: título, horas y páginas (las quitadas, y sus hallazgos, quedan para la siguiente tanda).
  const estHours = o.estHours && o.estHours > 0 && o.estHours <= 200 ? Math.round(o.estHours * 10) / 10 : Number(item.estHours);
  const keepUrls = o.urls ? item.urls.filter((u) => o.urls!.includes(u)) : item.urls;
  const dropped = item.urls.filter((u) => !keepUrls.includes(u));
  const escrito = o.title?.trim() ? o.title.trim().slice(0, 300) : item.title;
  // «de 40 páginas» con 3 elegidas confunde a quien la hace: si nadie tocó el título, lleva el número de verdad.
  const title = dropped.length && escrito === item.title ? escrito.replace(new RegExp(`\\b${item.urls.length} (páginas|redirecciones)(?![\\p{L}])`, 'u'), (_m, cosa: string) => `${keepUrls.length} ${keepUrls.length > 1 ? cosa : cosa === 'páginas' ? 'página' : 'redirección'}`) : escrito;
  let findingIds = item.findingIds;
  let description = item.description;
  if (dropped.length) {
    const fs = await db.select({ id: findings.id, url: findings.url }).from(findings).where(inArray(findings.id, item.findingIds));
    const droppedSet = new Set(dropped);
    findingIds = fs.filter((f) => !f.url || !droppedSet.has(f.url)).map((f) => f.id);
    description = description
      .split('\n')
      .filter((l) => !dropped.some((u) => l.startsWith(`- ${u}`)))
      .join('\n');
  }
  if (title !== item.title || estHours !== Number(item.estHours) || dropped.length) {
    await db.update(seoPlanItems).set({ title, estHours: estHours.toFixed(1), urls: keepUrls, findingIds, description, updatedAt: new Date() }).where(eq(seoPlanItems.id, item.id));
  }
  // Lo que no da clics (teléfono, accesibilidad, coletilla…) no los promete en el encargo.
  const hyp = SIN_CLICS.has(item.technique) ? (item.hypothesis ?? {}) : completeHypothesis(item.technique, item.hypothesis ?? undefined);
  const full = [description, hyp.verify ? `\n**Cómo verificaremos:** ${hyp.verify.how}` : '', o.note?.trim() ? `\n**Nota de ${by}:** ${o.note.trim().slice(0, 1000)}` : '', `\n_Arreglos SEO del proyecto ${project.name} (${estHours} h estimadas)._`].filter(Boolean).join('\n');
  // Tipo de trabajo según la técnica (si la cuenta lo tiene): Operaciones aprende cuánto tarda de verdad.
  const types = new Set((await ws.workTypes?.(tenantId).catch(() => []) ?? []).map((t) => t.key));
  const wt = techniqueWorkType(item.technique);
  // Sin responsable elegido, el de SEO → Ajustes: si no, lo escogería la IA de Operaciones.
  const assigneeId = o.assigneeId || (o.listId && o.assigneeId !== undefined ? null : await clickupOf(tenantId, projectId, 'seo'));
  const r = await ws.createTask(tenantId, {
    clientId: project.clientId,
    title,
    description: full,
    workType: types.has(wt) ? wt : null,
    requestedBy: by,
    projectId,
    listId: o.listId || null,
    assigneeId,
    dueDate: o.dueDate || null,
    priority: PRIORITY_TO_TASK[item.priority] ?? 3,
    origin: `Arreglos SEO (${project.name})`
  });
  if (!r.ok && !r.ref) {
    // No se creó nada: vuelve a pendiente para reintentarlo.
    await db.update(seoPlanItems).set({ status: 'pendiente', decidedBy: null, decidedAt: null, requestError: r.message.slice(0, 500), updatedAt: new Date() }).where(eq(seoPlanItems.id, item.id));
    return { ok: false, message: `No se creó el encargo: ${r.message} La propuesta sigue pendiente.`, url: null };
  }
  await db.update(seoPlanItems).set({ requestRef: r.ref, requestUrl: r.url, requestError: r.ok ? null : r.message.slice(0, 500), updatedAt: new Date() }).where(eq(seoPlanItems.id, item.id));
  if (r.ref) {
    for (const fid of findingIds) await linkFindingToRequest(tenantId, fid, r.ref).catch(() => undefined);
  }
  try {
    await recordIntervention({
      tenantId,
      clientId: project.clientId,
      projectId,
      domain: 'seo',
      technique: item.technique,
      urls: keepUrls,
      hypothesis: item.hypothesis,
      source: PLAN_SOURCE,
      sourceRef: item.id,
      requestRef: r.ref,
      createdBy: by
    });
  } catch (e) {
    console.error('[seo] registrar intervención:', e instanceof Error ? e.message : e);
  }
  // Si se quitaron páginas, el plan las vuelve a proponer en la siguiente tanda.
  if (dropped.length) await regeneratePlan(tenantId, projectId).catch(() => undefined);
  return { ok: r.ok, message: r.ok ? r.message : `Aprobada, pero: ${r.message}`, url: r.url };
}

/** Aprueba de una vez lo que cabe este mes, con las opciones por defecto (responsable del servicio, lista habitual). */
export async function approveThisMonth(tenantId: string, projectId: string, by: string): Promise<{ approved: number; failed: string[] }> {
  const sched = await planSchedule(tenantId, projectId);
  const ids = sched.items.filter((i) => i.month === 0).map((i) => i.id);
  const failed: string[] = [];
  let approved = 0;
  for (const id of ids) {
    const d = sched.defaults;
    try {
      const r = await approvePlanItem(tenantId, projectId, id, by, { listId: d?.listId ?? null, assigneeId: d?.assigneeId ?? null, dueDate: sched.dueDate });
      if (r.ok) approved++;
      else failed.push(r.message);
    } catch (e) {
      failed.push(e instanceof PlanError ? e.userMessage : 'error');
    }
  }
  return { approved, failed };
}

export const DISCARD_REASONS = {
  no_aplica: 'No aplica a esta web',
  ya_hecho: 'Ya está hecho',
  no_prioritario: 'No es prioritario',
  cliente_no: 'El cliente no lo quiere'
} as const;
export type DiscardReason = keyof typeof DISCARD_REASONS;

/**
 * Descarta una propuesta con su motivo, y el motivo actúa: «ya está hecho» vuelve a pasar la auditoría (lo arreglado
 * se cierra solo); «el cliente no lo quiere» lo guarda en su memoria (el mapa deja de proponerlo y los agentes lo saben).
 */
export async function discardPlanItem(tenantId: string, projectId: string, itemId: string, by: string, note: string | null, reason: DiscardReason | null = null): Promise<boolean> {
  const label = reason ? DISCARD_REASONS[reason] : null;
  const text = [label, note?.trim()].filter(Boolean).join(': ').slice(0, 1000) || null;
  const r = await db
    .update(seoPlanItems)
    .set({ status: 'descartada', decidedBy: by.slice(0, 120), decidedAt: new Date(), rejectNote: text, updatedAt: new Date() })
    .where(and(eq(seoPlanItems.id, itemId), eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'pendiente')))
    .returning();
  if (!r.length) return false;
  const item = r[0];
  try {
    if (reason === 'ya_hecho') {
      await startProjectAudit(tenantId, projectId);
    } else if (reason === 'cliente_no') {
      const [p] = await db.select({ clientId: projects.clientId }).from(projects).where(eq(projects.id, projectId)).limit(1);
      if (p?.clientId) {
        const qs = await db.select({ query: findings.query }).from(findings).where(inArray(findings.id, item.findingIds));
        const about = [...new Set(qs.map((q) => q.query).filter((q): q is string => Boolean(q)))].slice(0, 8);
        const what = about.length ? about.join(', ') : item.title;
        await addMemory(tenantId, p.clientId, { kind: 'restriccion', text: `No quiere: ${what}${note?.trim() ? ` (${note.trim().slice(0, 300)})` : ''}`.slice(0, 1000), status: 'aceptado', sourceType: 'manual', sourceId: item.id, by: null });
        await enqueueKeywordMap(tenantId, projectId);
      }
    }
  } catch (e) {
    console.error('[seo] motivo del descarte:', e instanceof Error ? e.message : e);
  }
  return true;
}

/**
 * Tarjeta de Acción · «Ya lo hice»: una persona lo hizo a mano, sin encargo. Pasa de «pendiente» a «hecha» (reclamo
 * atómico) y vuelve a pasar la auditoría del proyecto: lo arreglado se cierra solo y lo que siga mal volverá a proponerse.
 */
export async function markPlanItemDoneByHuman(tenantId: string, projectId: string, itemId: string, by: string): Promise<boolean> {
  const r = await db
    .update(seoPlanItems)
    .set({ status: 'hecha', decidedBy: by.slice(0, 120), decidedAt: new Date(), rejectNote: 'Hecho a mano (sin encargo)', updatedAt: new Date() })
    .where(and(eq(seoPlanItems.id, itemId), eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'pendiente')))
    .returning({ id: seoPlanItems.id });
  if (!r.length) return false;
  try {
    await startProjectAudit(tenantId, projectId);
  } catch (e) {
    console.error('[seo] auditoría tras «ya lo hice»:', e instanceof Error ? e.message : e);
  }
  return true;
}

/** Vuelve a proponer una descartada (sus hallazgos vuelven a contar en el siguiente plan). */
export async function reopenPlanItem(tenantId: string, projectId: string, itemId: string): Promise<boolean> {
  const r = await db
    .update(seoPlanItems)
    .set({ status: 'caducada', updatedAt: new Date() })
    .where(and(eq(seoPlanItems.id, itemId), eq(seoPlanItems.projectId, projectId), eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'descartada')))
    .returning({ id: seoPlanItems.id });
  if (r.length) {
    await cancelIntervention(tenantId, PLAN_SOURCE, itemId);
    await regeneratePlan(tenantId, projectId);
  }
  return r.length > 0;
}

// --- Reparto por meses, estado de lo aprobado y aviso mensual (26 nov 2026) -------------------------------------------

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Nombre del mes a «offset» meses de hoy (zona de Madrid). */
export function monthName(offset: number, now = new Date()): string {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return MONTHS[d.getUTCMonth()];
}
function monthStartMadrid(now = new Date()): Date {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(now).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1));
}

export type PlanSchedule = {
  monthlyHours: number | null;
  /** Las que quedan para arreglos: las del mes menos las de la estrategia. */
  reactiveHours: number | null;
  usedThisMonth: number;
  items: { id: string; month: number }[];
  /** Opciones para crear el encargo (listas, personas y lo que se pondría por defecto). */
  options: TaskOptions | null;
  defaults: TaskOptions['defaults'] | null;
  /** Fecha por defecto: hoy + plazo del cliente (o 7 días), nunca después de fin de mes si cabe este mes. */
  dueDate: string;
  status: Record<string, RequestStatus>;
};

/** El plan repartido por meses con las horas del proyecto, las opciones del encargo y el estado de lo aprobado. */
export async function planSchedule(tenantId: string, projectId: string): Promise<PlanSchedule> {
  const [project] = await db.select({ monthlyHours: projects.monthlyHours, clientId: projects.clientId }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!project) throw new PlanError('Proyecto no encontrado');
  const items = await listPlanItems(tenantId, projectId);
  const start = monthStartMadrid();
  const ws = workSource();
  const refs = items.filter((i) => i.requestRef && (i.status === 'aprobada' || i.status === 'hecha')).map((i) => i.requestRef!);
  const st = refs.length && ws?.requestStatus ? await ws.requestStatus(tenantId, refs).catch(() => []) : [];
  const byRef = new Map(st.map((x) => [x.ref, x]));
  // Atasco 3 de la simulación (27 nov 2026): lo consumido es el máximo entre lo estimado y lo fichado de verdad, y un
  // encargo cancelado (borrado) no consume nada.
  // Dos bolsas (estrategia por ciclos, auditoría G1): lo que sale de una estrategia va por su propio calendario y no cuenta
  // aquí; la cola reactiva tiene las horas que el ciclo no usa este mes, y como mínimo su reserva.
  const usedThisMonth = items
    .filter((i) => !i.cycleId && (i.status === 'aprobada' || i.status === 'hecha') && i.decidedAt && i.decidedAt >= start)
    .reduce((a, i) => {
      const s2 = i.requestRef ? byRef.get(i.requestRef) : undefined;
      if (s2?.cancelled) return a;
      return a + Math.max(Number(i.estHours), (s2?.spentMinutes ?? 0) / 60);
    }, 0);
  const pending = items.filter((i) => i.status === 'pendiente' && !i.cycleId);
  const monthly = project.monthlyHours != null ? Number(project.monthlyHours) : null;
  const [cyc] = (await db.execute(sql`
    SELECT c.reserve_pct, coalesce(sum(s.est_hours) FILTER (WHERE s.status <> 'saltado' AND to_char(s.due_week, 'YYYY-MM') = to_char(now() AT TIME ZONE 'Europe/Madrid', 'YYYY-MM')), 0)::float AS hours
    FROM seo_cycles c LEFT JOIN seo_cycle_slots s ON s.cycle_id = c.id
    WHERE c.project_id = ${projectId} AND c.status = 'activo' GROUP BY c.reserve_pct`)) as unknown as { reserve_pct: number; hours: number }[];
  const reactiveHours = monthly != null && cyc ? Math.max((monthly * Number(cyc.reserve_pct)) / 100, monthly - Number(cyc.hours)) : monthly;
  const sched = scheduleMonths(
    pending.map((i) => ({ id: i.id, estHours: Number(i.estHours), priority: i.priority, severity: (i.evidence as { severity?: string }).severity ?? null })),
    reactiveHours,
    usedThisMonth
  );
  const options = project.clientId && ws?.taskOptions ? await ws.taskOptions(tenantId, project.clientId, 'seo').catch(() => null) : null;
  const days = options?.defaults.dueDays ?? 7;
  const due = new Date(Date.now() + Math.max(1, days) * 86_400_000);
  return {
    monthlyHours: project.monthlyHours != null ? Number(project.monthlyHours) : null,
    reactiveHours: reactiveHours != null ? Math.round(reactiveHours * 10) / 10 : null,
    usedThisMonth: Math.round(usedThisMonth * 10) / 10,
    items: pending.map((i) => ({ id: i.id, month: sched.get(i.id) ?? 0 })),
    options,
    defaults: options?.defaults ?? null,
    dueDate: due.toISOString().slice(0, 10),
    status: Object.fromEntries(st.map((x) => [x.ref, x]))
  };
}

const esc = (s2: string) => s2.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const G = globalThis as unknown as { __kijuPlanNotice?: Map<string, number> };

/**
 * A principios de mes (la primera vez que corre en los 7 primeros días, entre las 8 y las 20 de Madrid), un solo aviso por Telegram
 * con lo que cabe este mes en cada proyecto que tiene propuestas pendientes. Una vez por mes y cuenta (clave única).
 */
export async function monthlyPlanNotice(tenantId: string, now = new Date()): Promise<boolean> {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }).format(now));
  const day = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', day: '2-digit' }).format(now));
  // Solo la primera semana del mes y en horario de trabajo.
  if (day > 7 || hour < 8 || hour >= 20) return false;
  const rows = await db
    .select({ projectId: seoPlanItems.projectId, project: projects.name, client: clients.name })
    .from(seoPlanItems)
    .innerJoin(projects, eq(projects.id, seoPlanItems.projectId))
    .leftJoin(clients, eq(clients.id, projects.clientId))
    .where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.status, 'pendiente')))
    .groupBy(seoPlanItems.projectId, projects.name, clients.name);
  if (!rows.length) return false;
  const lines: string[] = [];
  for (const r of rows.slice(0, 15)) {
    const sch = await planSchedule(tenantId, r.projectId).catch(() => null);
    if (!sch) continue;
    const items = await listPlanItems(tenantId, r.projectId);
    const now0 = new Set(sch.items.filter((i) => i.month === 0).map((i) => i.id));
    const these = items.filter((i) => now0.has(i.id));
    if (!these.length) continue;
    const h = these.reduce((a, i) => a + Number(i.estHours), 0);
    lines.push(`• <b>${esc(r.client ?? r.project)}</b>: ${these.length} propuesta${these.length === 1 ? '' : 's'}, ${h.toLocaleString('es-ES', { maximumFractionDigits: 1 })} h${sch.monthlyHours ? ` de ${sch.monthlyHours} h` : ''}`);
  }
  if (!lines.length) return false;
  const base = (process.env.BASE_URL || '').replace(/\/+$/, '');
  const ym = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(now);
  await telegramOutbound()?.notifyOwner(
    tenantId,
    `seo.plan.mes:${ym}`,
    `📅 <b>Arreglos SEO de ${monthName(0, now)}</b>: lo que cabe este mes, listo para aprobar.\n${lines.join('\n')}${base ? `\n\nEn cada proyecto → Qué hacer → Arreglos → «Aprobar lo de este mes» (${base}/dashboard/para-ti).` : ''}`
  );
  return true;
}

let registered = false;
/** Trabajo de la cola: rehacer el plan (lo encola la auditoría al terminar). */
export function registerPlanJobs(): void {
  if (registered) return;
  registered = true;
  registerJobKind({ kind: 'seo.plan.regenerate', timeoutS: 120, maxConcurrent: 2, maxAttempts: 2, run: async (ctx, payload) => regeneratePlan(ctx.tenantId, String(payload.projectId ?? '')) });
  // Aviso de principios de mes: se mira como mucho una vez cada hora por proceso (la clave del aviso evita repetirlo).
  registerScheduled('plan de mejora: aviso mensual', async (tenantId) => {
    const key = Math.floor(Date.now() / 3_600_000);
    const seen = (G.__kijuPlanNotice ??= new Map());
    if (seen.get(tenantId) === key) return;
    seen.set(tenantId, key);
    await monthlyPlanNotice(tenantId);
  });
}
