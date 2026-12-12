// Equipo humano + IA (fase 3 de la reorganización UX, 21 nov 2026): personas (Operaciones, ops_team_profiles) y agentes
// (Agentes, agt_agents) como un solo equipo, colocados en el organigrama (agt_departments) con su foto o avatar, su estado
// ahora y la actividad del día en un solo registro. Es una vista de la aplicación, como el Inicio: solo LEE de los dos
// módulos; cada módulo sigue siendo dueño de sus datos.
import 'server-only';
import { and, desc, eq, gte, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, adsFindings, agtAgentAvatars, agtJobs, agtTeamQuestions, aiJobs, aiPrompts, opsAgentActions, opsRequestEvents, opsRequests, opsTeamAvatars, opsTeamProfiles, opsWorkEvents } from '@/lib/db/schema';
import { listAgents, listDepartments } from '@/lib/agentes/store';
import { getCurrentDays } from '@/lib/operaciones/jornada';
import { STATUS_LABEL, type DayStatus } from '@/lib/operaciones/jornada-core';

export type MemberKind = 'persona' | 'agente';
export type Tone = 'success' | 'warning' | 'neutral' | 'info' | 'brand';

export type Member = {
  kind: MemberKind;
  id: string;
  name: string;
  role: string;
  deptKey: string | null;
  isHead: boolean;
  active: boolean;
  /** Estado ahora (personas: jornada; agentes: si tienen trabajos en marcha). */
  status: { label: string; tone: Tone; detail: string | null };
  avatarUrl: string | null;
  initials: string;
  /** Tono del círculo de iniciales (0-7), estable por nombre. */
  hue: number;
  /** Para enlazar con la actividad. */
  clickupUserId: string | null;
  agentKey: string | null;
};

export type OrgDept = { key: string; name: string; reportsTo: string; head: Member | null; members: Member[] };
export type TeamOrg = { depts: OrgDept[]; unassigned: Member[]; all: Member[] };

export function initialsOf(name: string): string {
  return (
    name
      .split(/[\s.\-_]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]!.toUpperCase())
      .join('') || '?'
  );
}

export function hueOf(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 8;
}

const STATUS_TONE: Record<DayStatus, Tone> = {
  trabajando: 'success',
  descanso: 'warning',
  comida: 'warning',
  fuera: 'warning',
  sin_empezar: 'neutral',
  terminado: 'neutral',
  ausente: 'neutral'
};

export const avatarUrl = (kind: MemberKind, id: string, updatedAt: Date) => `/api/equipo/avatar?tipo=${kind}&id=${id}&v=${updatedAt.getTime()}`;

/** Organigrama con personas y agentes. `withDetail` = mostrar en qué tarea está cada uno (solo admin). */
export async function getTeamOrg(tenantId: string, opts: { withDetail: boolean }): Promise<TeamOrg> {
  const [departments, agents, profiles, personAvatars, agentAvatars, days, busy] = await Promise.all([
    listDepartments(tenantId),
    listAgents(tenantId),
    db
      .select({ id: opsTeamProfiles.id, name: opsTeamProfiles.name, jobTitle: opsTeamProfiles.jobTitle, clickupUserId: opsTeamProfiles.clickupUserId, departmentKey: opsTeamProfiles.departmentKey })
      .from(opsTeamProfiles)
      .where(and(eq(opsTeamProfiles.tenantId, tenantId), eq(opsTeamProfiles.active, true))),
    db.select({ id: opsTeamAvatars.profileId, at: opsTeamAvatars.updatedAt }).from(opsTeamAvatars).where(eq(opsTeamAvatars.tenantId, tenantId)),
    db.select({ id: agtAgentAvatars.agentId, at: agtAgentAvatars.updatedAt }).from(agtAgentAvatars).where(eq(agtAgentAvatars.tenantId, tenantId)),
    getCurrentDays(tenantId),
    db.select({ agentId: agtJobs.agentId, title: agtJobs.title }).from(agtJobs).where(and(eq(agtJobs.tenantId, tenantId), eq(agtJobs.status, 'trabajando')))
  ]);
  const pAv = new Map(personAvatars.map((a) => [a.id, a.at]));
  const aAv = new Map(agentAvatars.map((a) => [a.id, a.at]));
  const heads = new Set(departments.map((d) => d.headAgentKey).filter(Boolean));

  const people: Member[] = profiles.map((p) => {
    const day = p.clickupUserId ? days.get(p.clickupUserId) : undefined;
    const st = day?.state.status;
    const at = pAv.get(p.id);
    return {
      kind: 'persona',
      id: p.id,
      name: p.name,
      role: p.jobTitle ?? '',
      deptKey: p.departmentKey,
      isHead: false,
      active: true,
      status: st
        ? { label: STATUS_LABEL[st], tone: STATUS_TONE[st], detail: opts.withDetail && st === 'trabajando' ? (day?.state.activeTask?.name ?? null) : null }
        : { label: 'Sin jornada', tone: 'neutral', detail: null },
      avatarUrl: at ? avatarUrl('persona', p.id, at) : null,
      initials: initialsOf(p.name),
      hue: hueOf(p.name),
      clickupUserId: p.clickupUserId,
      agentKey: null
    };
  });

  const bots: Member[] = agents.map((a) => {
    const jobs = busy.filter((j) => j.agentId === a.id);
    const at = aAv.get(a.id);
    return {
      kind: 'agente',
      id: a.id,
      name: a.name,
      role: a.role.split('\n')[0]?.slice(0, 140) ?? '',
      deptKey: a.departmentKey,
      isHead: heads.has(a.key),
      active: a.active,
      status: !a.active
        ? { label: 'Apagado', tone: 'neutral', detail: null }
        : jobs.length
          ? { label: 'Trabajando', tone: 'success', detail: opts.withDetail ? jobs[0].title : null }
          : { label: 'Disponible', tone: 'info', detail: null },
      avatarUrl: at ? avatarUrl('agente', a.id, at) : null,
      initials: initialsOf(a.name),
      hue: hueOf(a.name),
      clickupUserId: null,
      agentKey: a.key
    };
  });

  const all = [...bots, ...people];
  const byName = (x: Member, y: Member) => Number(y.kind === 'agente') - Number(x.kind === 'agente') || x.name.localeCompare(y.name, 'es');
  const depts: OrgDept[] = departments
    .filter((d) => d.active)
    .map((d) => {
      const head = bots.find((b) => b.agentKey === d.headAgentKey) ?? null;
      return {
        key: d.key,
        name: d.name,
        reportsTo: d.reportsTo,
        head,
        members: all.filter((m) => m.deptKey === d.key && m !== head).sort(byName)
      };
    });
  const known = new Set(depts.map((d) => d.key));
  const unassigned = all.filter((m) => !m.deptKey || !known.has(m.deptKey)).sort(byName);
  return { depts, unassigned, all };
}

// --- Actividad del día ------------------------------------------------------------------------------------------

export type ActivityItem = { key: string; at: Date; who: string; whoKind: MemberKind | 'sistema'; text: string; clickupUserId: string | null; agentKey: string | null };

/** Qué ha pasado cada vez que alguien del equipo pulsa un botón (los que son del sistema no salen en el registro). */
const EVENT_TEXT: Partial<Record<string, (title: string) => string>> = {
  seen: (t) => `vio el aviso de «${t}»`,
  later: (t) => `dejó para más tarde «${t}»`,
  start: (t) => `empezó «${t}»`,
  blocked: (t) => `se bloqueó en «${t}»`,
  done: (t) => `terminó «${t}»`,
  done_review: (t) => `entregó para revisar «${t}»`,
  accepted: (t) => `«${t}» fue aceptado`,
  returned: (t) => `«${t}» fue devuelto`,
  clickup_closed: (t) => `cerró «${t}» en ClickUp`,
  reassigned: (t) => `reasignó «${t}»`
};
export const PERSON_EVENTS = Object.keys(EVENT_TEXT);

// Jornada (23 nov 2026): cada fichaje del día, sea por Telegram, desde la web o automático.
const WORK_TEXT: Record<string, (task: string | null, minutes: number | null) => string> = {
  entrada: (t) => (t ? `empezó la jornada con «${t}»` : 'empezó la jornada'),
  descanso: (_t, m) => (m ? `se tomó un descanso de ${m} min` : 'se tomó un descanso'),
  comida: () => 'salió a comer',
  salida_urgente: () => 'salió por una urgencia',
  vuelta: () => 'volvió al trabajo',
  salida: () => 'terminó la jornada',
  ausencia: () => 'marcó una ausencia',
  tarea: (t) => (t ? `cambió a «${t}»` : 'cambió de tarea')
};

/** Texto de un fichaje de la jornada. Puro (se prueba sin base de datos). */
export function workEventText(e: { kind: string; task: string | null; plannedMinutes: number | null; source: string; createdByName: string | null }): string | null {
  const fn = WORK_TEXT[e.kind];
  if (!fn) return null;
  const base = fn(e.task, e.plannedMinutes);
  if (e.source === 'auto') return e.kind === 'salida' ? 'se le cerró la jornada automáticamente' : `${base} (automático)`;
  if (e.source === 'web' || e.source === 'correccion') return `${base} (anotado en la web${e.createdByName ? ` por ${e.createdByName}` : ''})`;
  return base;
}

/** Acciones hechas desde la web que también son actividad del día. Puro. */
export function webEventText(type: string, payload: Record<string, unknown> | null, title: string | null): string | null {
  const p = payload ?? {};
  if (type === 'owner_replied') return `respondió al bloqueo de «${title ?? 'una tarea'}»`;
  if (type === 'ficha_cliente') return p.client ? `actualizó la ficha de ${String(p.client)}` : 'actualizó la ficha de un cliente';
  if (type === 'calendario') {
    const name = typeof p.name === 'string' && p.name ? ` «${p.name}»` : '';
    return p.action === 'remove' ? `quitó${name} del calendario` : `añadió${name} al calendario`;
  }
  return null;
}
const WEB_EVENTS = ['owner_replied', 'ficha_cliente', 'calendario'];

/** Decisión de una persona sobre una propuesta del agente (Para ti, Correos, Mi bandeja o Telegram). Puro. */
export function decisionText(status: string, via: string | null, summary: string): string | null {
  const verb = status === 'aprobado' ? 'aprobó' : status === 'corregido' ? 'corrigió y aprobó' : status === 'rechazado' ? 'descartó' : null;
  if (!verb) return null;
  return `${verb}${via === 'panel' ? ' desde la web' : via === 'telegram' ? ' por Telegram' : ''}: ${summary || 'una propuesta del agente'}`;
}

function startOfDayMadrid(now: Date): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  // Medianoche de Madrid aproximada (±1 h según horario): suficiente para «lo de hoy».
  const utcMidnight = new Date(`${ymd}T00:00:00Z`);
  const offsetMin = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', timeZoneName: 'shortOffset' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value.replace('GMT', '') || 0) * 60;
  return new Date(utcMidnight.getTime() - offsetMin * 60_000);
}

// --- Trabajo automático (12 dic 2026) ----------------------------------------------------------------------------------
// Enric veía «Actividad» vacía aunque la herramienta trabaja sola cada día: con los agentes autónomos apagados, agt_jobs y
// ops_agent_actions no tienen nada, pero la IA de cada módulo (ai_jobs) y la vigilancia de Google Ads (hallazgos) sí. Se
// enseñan agrupados (una línea por función, no una por llamada) para que no inunden el registro.

/** Quién firma el trabajo de IA de una función: el agente si la función es suya; si no, el área del módulo. */
const AI_AREA: [RegExp, string][] = [
  [/^ads_/, 'IA de Google Ads'],
  [/^seo_|^cluster_|^content_plan|^competitor_/, 'IA de SEO'],
  [/^ops_/, 'IA de Operaciones'],
  [/^est_/, 'IA de Estrategia'],
  [/^kb_/, 'IA de Conocimiento'],
  [/^ai_quality_/, 'Control de calidad de la IA']
];
const AI_AGENT_BY_FUNCTION: Record<string, string> = { seo_jefe_plan: 'jefe_seo', seo_jefe_investigador: 'jefe_seo' };
/** Nombre legible de las funciones que no tienen prompt con su misma clave (auditoría U3: nunca la clave en crudo). */
const AI_FUNCTION_LABEL: Record<string, string> = {
  ads_terminos_embeddings: 'parecido entre términos de búsqueda',
  ads_sintonia_embeddings: 'parecido entre anuncios y búsquedas',
  ads_juez_terminos: 'juicio de términos de búsqueda',
  ads_redactor_anuncios: 'redacción de anuncios',
  ads_experto: 'preguntas al experto de Google Ads',
  seo_jefe_plan: 'plan SEO',
  seo_jefe_investigador: 'investigación SEO',
  ops_note_to_requests: 'notas del Bloc a encargos',
  ops_transcribe_audio: 'transcripción de audios',
  ai_quality_judge: 'revisión de respuestas de la IA',
  ai_quality_mechanic: 'revisión de respuestas de la IA'
};

/** Una fila por función de IA, ya contada en la base: veces, cuántas fallaron y la última. */
export type AiJobRow = { function: string; n: number; failed: number; at: Date };

/** Una línea por función de IA usada en la ventana: cuántas veces, cuántas fallaron y la última hora. Sin pruebas internas. */
export function aiWorkItems(rows: AiJobRow[], agents: { key: string; name: string }[], promptName: (fn: string) => string | null): ActivityItem[] {
  const out: ActivityItem[] = [];
  for (const g of rows) {
    const fn = g.function;
    if (fn === 'test_prompt' || g.n <= 0) continue;
    const exam = fn.endsWith('_examen');
    const base = exam ? fn.slice(0, -'_examen'.length) : fn;
    // Revisor (12 dic): el motor de agentes registra `agt_<clave>` (conversación) y `agt_<clave>_resumen`.
    const ownAgent = base.startsWith('agt_') ? [...agents].sort((a, b) => b.key.length - a.key.length).find((a) => base === `agt_${a.key}` || base.startsWith(`agt_${a.key}_`)) : undefined;
    const agent = ownAgent ?? (AI_AGENT_BY_FUNCTION[base] ? agents.find((a) => a.key === AI_AGENT_BY_FUNCTION[base]) : undefined);
    const who = agent?.name ?? AI_AREA.find(([re]) => re.test(base))?.[1] ?? 'IA de la herramienta';
    const times = g.n === 1 ? 'una vez' : `${g.n} veces`;
    const err = g.failed ? ` (${g.failed} con error)` : '';
    let text: string;
    if (ownAgent) text = `${base.endsWith('_resumen') ? 'resumió una conversación' : 'respondió en una conversación'} ${times}${err}`;
    else {
      const what = promptName(base) ?? AI_FUNCTION_LABEL[base] ?? null;
      text = what ? `${exam ? 'pasó el examen de' : 'trabajó en'} «${what}» ${times}${err}` : `${exam ? 'pasó un examen' : 'hizo tareas de IA'} ${times}${err}`;
    }
    out.push({ key: `ai-${fn}`, at: g.at, who, whoKind: 'agente', text, clickupUserId: null, agentKey: agent?.key ?? null });
  }
  return out;
}

/** Hallazgos que abrió la vigilancia de Google Ads en la ventana, en una línea (cuántos y cuántos de gravedad alta). */
export function adsWatchItem(c: { n: number; high: number; at: Date | null } | null): ActivityItem | null {
  if (!c || c.n <= 0 || !c.at) return null;
  const { n, high, at } = c;
  const text = `abrió ${n === 1 ? 'un hallazgo' : `${n} hallazgos`}${high ? ` (${high} de gravedad alta)` : ''}`;
  return { key: 'ads-watch', at, who: 'Vigilancia de Google Ads', whoKind: 'sistema', text, clickupUserId: null, agentKey: null };
}

/**
 * Actividad de personas y agentes, lo más reciente primero (como mucho `limit`). Por defecto, la de hoy (hora de Madrid);
 * con `hours`, la de las últimas N horas (la portada de Equipo usa 24: a primera hora «hoy» está vacío).
 */
export async function getActivityToday(tenantId: string, opts: { limit?: number; now?: Date; hours?: number } = {}): Promise<ActivityItem[]> {
  const now = opts.now ?? new Date();
  const since = opts.hours ? new Date(now.getTime() - opts.hours * 3600_000) : startOfDayMadrid(now);
  const limit = opts.limit ?? 60;
  const [events, jobs, answers, actions, agents, work, web, decisions, aiRows, prompts, findings] = await Promise.all([
    db
      .select({ id: opsRequestEvents.id, at: opsRequestEvents.createdAt, type: opsRequestEvents.eventType, who: opsRequestEvents.personName, cu: opsRequestEvents.personClickupUserId, title: opsRequests.title })
      .from(opsRequestEvents)
      .leftJoin(opsRequests, eq(opsRequests.id, opsRequestEvents.requestId))
      .where(and(eq(opsRequestEvents.tenantId, tenantId), gte(opsRequestEvents.createdAt, since), inArray(opsRequestEvents.eventType, PERSON_EVENTS), isNotNull(opsRequestEvents.personName)))
      .orderBy(desc(opsRequestEvents.createdAt))
      .limit(limit),
    db
      .select({ id: agtJobs.id, agentId: agtJobs.agentId, title: agtJobs.title, status: agtJobs.status, createdAt: agtJobs.createdAt, finishedAt: agtJobs.finishedAt })
      .from(agtJobs)
      .where(and(eq(agtJobs.tenantId, tenantId), gte(agtJobs.createdAt, since), notInArray(agtJobs.status, ['cancelado'])))
      .orderBy(desc(agtJobs.createdAt))
      .limit(limit),
    db
      .select({ id: agtTeamQuestions.id, by: agtTeamQuestions.askedByName, answeredBy: agtTeamQuestions.answeredBy, at: agtTeamQuestions.answeredAt })
      .from(agtTeamQuestions)
      .where(and(eq(agtTeamQuestions.tenantId, tenantId), gte(agtTeamQuestions.answeredAt, since)))
      .orderBy(desc(agtTeamQuestions.answeredAt))
      .limit(limit),
    db
      .select({ id: opsAgentActions.id, summary: opsAgentActions.summary, status: opsAgentActions.status, at: opsAgentActions.createdAt })
      .from(opsAgentActions)
      .where(and(eq(opsAgentActions.tenantId, tenantId), gte(opsAgentActions.createdAt, since)))
      .orderBy(desc(opsAgentActions.createdAt))
      .limit(limit),
    listAgents(tenantId),
    db
      .select({ id: opsWorkEvents.id, at: opsWorkEvents.at, kind: opsWorkEvents.kind, who: opsWorkEvents.personName, cu: opsWorkEvents.clickupUserId, task: opsWorkEvents.task, plannedMinutes: opsWorkEvents.plannedMinutes, source: opsWorkEvents.source, createdByName: opsWorkEvents.createdByName })
      .from(opsWorkEvents)
      .where(and(eq(opsWorkEvents.tenantId, tenantId), gte(opsWorkEvents.at, since), isNull(opsWorkEvents.voidedAt)))
      .orderBy(desc(opsWorkEvents.at))
      .limit(limit),
    db
      .select({ id: opsRequestEvents.id, at: opsRequestEvents.createdAt, type: opsRequestEvents.eventType, who: opsRequestEvents.personName, cu: opsRequestEvents.personClickupUserId, payload: opsRequestEvents.payload, title: opsRequests.title })
      .from(opsRequestEvents)
      .leftJoin(opsRequests, eq(opsRequests.id, opsRequestEvents.requestId))
      .where(and(eq(opsRequestEvents.tenantId, tenantId), gte(opsRequestEvents.createdAt, since), inArray(opsRequestEvents.eventType, WEB_EVENTS), isNotNull(opsRequestEvents.personName)))
      .orderBy(desc(opsRequestEvents.createdAt))
      .limit(limit),
    db
      .select({ id: opsAgentActions.id, summary: opsAgentActions.summary, status: opsAgentActions.status, by: opsAgentActions.decidedByName, via: opsAgentActions.decidedVia, at: opsAgentActions.decidedAt })
      .from(opsAgentActions)
      .where(and(eq(opsAgentActions.tenantId, tenantId), gte(opsAgentActions.decidedAt, since), isNotNull(opsAgentActions.decidedByName), inArray(opsAgentActions.decidedVia, ['panel', 'telegram'])))
      .orderBy(desc(opsAgentActions.decidedAt))
      .limit(limit),
    // Trabajo de IA de los módulos, ya agrupado por función en la base (una fila por función).
    db
      .select({ function: aiJobs.function, at: sql<Date>`max(${aiJobs.createdAt})`.mapWith(aiJobs.createdAt), n: sql<number>`count(*)::int`, failed: sql<number>`(count(*) FILTER (WHERE ${aiJobs.status} IN ('failed', 'error')))::int` })
      .from(aiJobs)
      // Sin las filas de coste de herramientas (DataForSEO) que se apuntan con la función del agente: no son trabajo de IA.
      .where(and(eq(aiJobs.tenantId, tenantId), gte(aiJobs.createdAt, since), sql`coalesce(${aiJobs.provider}, '') <> 'dataforseo'`))
      .groupBy(aiJobs.function),
    db.select({ key: aiPrompts.key, name: aiPrompts.name }).from(aiPrompts),
    db
      .select({ n: sql<number>`count(*)::int`, high: sql<number>`(count(*) FILTER (WHERE ${adsFindings.severity} = 'alta'))::int`, at: sql<Date | null>`max(${adsFindings.episodeStartedAt})`.mapWith(adsFindings.episodeStartedAt) })
      .from(adsFindings)
      .leftJoin(adsAccounts, eq(adsAccounts.id, adsFindings.accountId))
      .where(and(eq(adsFindings.tenantId, tenantId), gte(adsFindings.episodeStartedAt, since), sql`coalesce(${adsAccounts.simulated}, false) = false`))
  ]);
  const agentById = new Map(agents.map((a) => [a.id, a]));
  const manager = agents.find((a) => a.kind === 'principal');
  const jefeOps = agents.find((a) => a.key === 'jefe_operaciones');

  const items: ActivityItem[] = [];
  for (const e of events) {
    const fn = EVENT_TEXT[e.type];
    if (!fn) continue;
    items.push({ key: `e-${e.id}`, at: e.at, who: e.who ?? 'Alguien', whoKind: 'persona', text: fn(e.title ?? 'una tarea'), clickupUserId: e.cu, agentKey: null });
  }
  for (const j of jobs) {
    const a = agentById.get(j.agentId);
    const name = a?.name ?? 'Un agente';
    const text = j.status === 'hecho' ? `entregó «${j.title}»` : j.status === 'fallido' ? `no pudo terminar «${j.title}»` : `está con «${j.title}»`;
    items.push({ key: `j-${j.id}`, at: j.finishedAt ?? j.createdAt, who: name, whoKind: 'agente', text, clickupUserId: null, agentKey: a?.key ?? null });
  }
  for (const q of answers) {
    if (!q.at) continue;
    const byEnric = q.answeredBy === 'enric';
    items.push({
      key: `q-${q.id}`,
      at: q.at,
      who: byEnric ? 'Enric' : (jefeOps?.name ?? 'Jefe de operaciones'),
      whoKind: byEnric ? 'persona' : 'agente',
      text: `respondió una duda de ${q.by}`,
      clickupUserId: null,
      agentKey: byEnric ? null : (jefeOps?.key ?? null)
    });
  }
  for (const x of actions) {
    const verb = x.status === 'propuesto' ? 'propuso' : x.status === 'auto' ? 'hizo solo' : x.status === 'rechazado' ? 'propuso (rechazado)' : 'propuso (aprobado)';
    items.push({ key: `a-${x.id}`, at: x.at, who: manager?.name ?? 'El agente', whoKind: 'agente', text: `${verb}: ${x.summary || 'una acción'}`, clickupUserId: null, agentKey: manager?.key ?? null });
  }
  for (const w of work) {
    const task = (w.task as { name?: unknown } | null)?.name;
    const text = workEventText({ kind: w.kind, task: typeof task === 'string' ? task : null, plannedMinutes: w.plannedMinutes, source: w.source, createdByName: w.createdByName });
    if (text) items.push({ key: `w-${w.id}`, at: w.at, who: w.who, whoKind: 'persona', text, clickupUserId: w.cu, agentKey: null });
  }
  for (const e of web) {
    const text = webEventText(e.type, e.payload as Record<string, unknown> | null, e.title);
    if (text) items.push({ key: `e-${e.id}`, at: e.at, who: e.who ?? 'Alguien', whoKind: 'persona', text, clickupUserId: e.cu, agentKey: null });
  }
  for (const d of decisions) {
    const text = d.at && d.by ? decisionText(d.status, d.via, d.summary) : null;
    if (text && d.at && d.by) items.push({ key: `d-${d.id}`, at: d.at, who: d.by, whoKind: 'persona', text, clickupUserId: null, agentKey: null });
  }
  const promptByKey = new Map(prompts.map((p) => [p.key, p.name]));
  items.push(...aiWorkItems(aiRows, agents, (fn) => promptByKey.get(fn) ?? null));
  const watch = adsWatchItem(findings[0] ?? null);
  if (watch) items.push(watch);
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

/** Actividad de un miembro concreto (para su ficha). */
export function activityOf(items: ActivityItem[], m: Pick<Member, 'name' | 'clickupUserId' | 'agentKey'>): ActivityItem[] {
  return items.filter((i) => (m.agentKey ? i.agentKey === m.agentKey : (m.clickupUserId && i.clickupUserId === m.clickupUserId) || i.who === m.name));
}
