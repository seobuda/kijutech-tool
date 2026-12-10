import 'server-only';

// Agencia autónoma, fase 3 (11 dic 2026): reglas y procedimientos de los agentes, versionados (agt_skills y
// agt_skill_versions). Nada se borra: se rechaza, se archiva o se vuelve a una versión (que crea una versión nueva con
// el contenido viejo; la historia nunca se reescribe). Solo una persona activa (human_approved): ninguna función de este
// archivo pasa algo a «activa» sin el id de un usuario, y el CHECK de la base lo respalda para lo derivado de fuera.
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { db } from '@/lib/db/drizzle';
import { agtSkills, agtSkillVersions, type AgtSkill, type AgtSkillVersion } from '@/lib/db/schema';
import { MAX_PROCEDURES_IN_PROMPT, MAX_RULES_IN_PROMPT } from '@/lib/agentes/learning/rules';

export class SkillError extends Error {}

export type SkillKind = 'regla' | 'procedimiento';
export type SkillScope = 'global' | 'agente' | 'herramienta' | 'entregable';
export type SkillStatus = 'propuesta' | 'activa' | 'obsoleta' | 'archivada' | 'rechazada';
export type Person = { id: number; name: string };

export const SKILL_STATUS_LABEL: Record<SkillStatus, string> = {
  propuesta: 'Propuesta',
  activa: 'Activa',
  obsoleta: 'Obsoleta (sin usar)',
  archivada: 'Archivada',
  rechazada: 'Rechazada'
};

const clean = (v: string, max: number) => v.replace(/\r/g, '').trim().slice(0, max);
const scopeOk = (s: string): s is SkillScope => ['global', 'agente', 'herramienta', 'entregable'].includes(s);

function validate(input: { title: string; body: string; scopeType: string; scopeValue?: string | null }) {
  const title = clean(input.title, 200);
  const body = clean(input.body, 8000);
  if (title.length < 3) throw new SkillError('Ponle un título (al menos 3 letras).');
  if (body.length < 10) throw new SkillError('Escribe la regla o el procedimiento (al menos 10 letras).');
  if (!scopeOk(input.scopeType)) throw new SkillError('Ámbito no válido.');
  const scopeValue = input.scopeType === 'global' ? null : clean(input.scopeValue ?? '', 80) || null;
  if (input.scopeType !== 'global' && !scopeValue) throw new SkillError('Di a qué agente, herramienta o entregable se aplica.');
  return { title, body, scopeType: input.scopeType as SkillScope, scopeValue };
}

async function snapshot(s: AgtSkill, changedBy: string, reason: string | null) {
  await db
    .insert(agtSkillVersions)
    .values({ skillId: s.id, version: s.version, title: s.title, body: s.body, scopeType: s.scopeType, scopeValue: s.scopeValue, status: s.status, changedBy: changedBy.slice(0, 255), reason: reason?.slice(0, 2000) ?? null })
    .onConflictDoNothing();
}

export async function getSkill(tenantId: string, id: string): Promise<AgtSkill | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [s] = await db.select().from(agtSkills).where(and(eq(agtSkills.id, id), eq(agtSkills.tenantId, tenantId))).limit(1);
  return s ?? null;
}

export async function listSkills(tenantId: string, statuses?: SkillStatus[]): Promise<AgtSkill[]> {
  return db
    .select()
    .from(agtSkills)
    .where(and(eq(agtSkills.tenantId, tenantId), statuses?.length ? inArray(agtSkills.status, statuses) : undefined))
    .orderBy(desc(agtSkills.updatedAt))
    .limit(300);
}

export async function skillVersions(tenantId: string, id: string): Promise<AgtSkillVersion[]> {
  const s = await getSkill(tenantId, id);
  if (!s) return [];
  return db.select().from(agtSkillVersions).where(eq(agtSkillVersions.skillId, id)).orderBy(desc(agtSkillVersions.version)).limit(100);
}

/** Propone una regla o procedimiento (siempre en «propuesta»). */
export async function proposeSkill(input: {
  tenantId: string;
  kind: SkillKind;
  title: string;
  body: string;
  scopeType: string;
  scopeValue?: string | null;
  sourceType: 'correccion' | 'agente' | 'manual' | 'curador';
  evidence?: string[];
  related?: unknown[];
  derivedExternal?: boolean;
  proposedBy: string;
  embedding?: number[] | null;
  embeddingModel?: string | null;
}): Promise<AgtSkill> {
  const v = validate(input);
  const [s] = await db
    .insert(agtSkills)
    .values({
      tenantId: input.tenantId,
      key: `${input.kind}-${randomUUID().slice(0, 12)}`,
      kind: input.kind,
      ...v,
      status: 'propuesta',
      sourceType: input.sourceType,
      evidence: input.evidence ?? [],
      related: input.related ?? [],
      derivedExternal: input.derivedExternal === true,
      humanApproved: false,
      proposedBy: input.proposedBy.slice(0, 255),
      embedding: input.embedding ?? null,
      embeddingModel: input.embeddingModel ?? null
    })
    .returning();
  await snapshot(s, input.proposedBy, 'Propuesta');
  return s;
}

/** Crea una regla o procedimiento escrito a mano por una persona: nace activo (lo ha escrito ella). */
export async function createManualSkill(tenantId: string, input: { kind: SkillKind; title: string; body: string; scopeType: string; scopeValue?: string | null }, by: Person): Promise<AgtSkill> {
  const s = await proposeSkill({ tenantId, ...input, sourceType: 'manual', proposedBy: by.name });
  return approveSkill(tenantId, s.id, by);
}

/** Cambio de estado o contenido con versión nueva. Atómico frente a dos pulsaciones (compara la versión leída). */
async function change(tenantId: string, id: string, by: Person | { id: null; name: string }, patch: Partial<typeof agtSkills.$inferInsert>, reason: string | null): Promise<AgtSkill> {
  const cur = await getSkill(tenantId, id);
  if (!cur) throw new SkillError('Esa regla ya no existe.');
  // Defensa en el código (además del CHECK): pasar a «activa» exige una persona.
  if (patch.status === 'activa' && (by.id === null || typeof by.id !== 'number')) throw new SkillError('Solo una persona puede activar una regla.');
  const statusChanged = patch.status && patch.status !== cur.status;
  const [row] = await db
    .update(agtSkills)
    .set({ ...patch, version: cur.version + 1, updatedAt: new Date(), ...(statusChanged ? { statusChangedAt: new Date() } : {}) })
    .where(and(eq(agtSkills.id, id), eq(agtSkills.tenantId, tenantId), eq(agtSkills.version, cur.version)))
    .returning();
  if (!row) throw new SkillError('Otra persona la ha cambiado a la vez; recarga la página.');
  await snapshot(row, by.name, reason);
  return row;
}

export async function approveSkill(tenantId: string, id: string, by: Person): Promise<AgtSkill> {
  const cur = await getSkill(tenantId, id);
  if (!cur) throw new SkillError('Esa regla ya no existe.');
  if (cur.status === 'activa') return cur;
  return change(tenantId, id, by, { status: 'activa', humanApproved: true, approvedBy: by.id, approvedAt: new Date() }, 'Aprobada');
}

export async function rejectSkill(tenantId: string, id: string, by: Person, reason: string | null): Promise<AgtSkill> {
  const cur = await getSkill(tenantId, id);
  if (!cur) throw new SkillError('Esa regla ya no existe.');
  if (cur.status !== 'propuesta') throw new SkillError('Solo se rechaza lo que está propuesto; lo activo se desactiva.');
  return change(tenantId, id, by, { status: 'rechazada' }, reason?.trim() ? `Rechazada: ${reason.trim()}` : 'Rechazada');
}

/** Desactivar (archivar) o restaurar. Restaurar a «activa» cuenta como aprobación de una persona. */
export async function setSkillStatus(tenantId: string, id: string, status: 'activa' | 'archivada', by: Person): Promise<AgtSkill> {
  const cur = await getSkill(tenantId, id);
  if (!cur) throw new SkillError('Esa regla ya no existe.');
  if (cur.status === status) return cur;
  if (status === 'activa') return change(tenantId, id, by, { status: 'activa', humanApproved: true, approvedBy: by.id, approvedAt: new Date() }, 'Restaurada');
  return change(tenantId, id, by, { status: 'archivada' }, 'Desactivada');
}

export async function editSkill(tenantId: string, id: string, input: { title: string; body: string; scopeType: string; scopeValue?: string | null }, by: Person, reason: string | null): Promise<AgtSkill> {
  const v = validate(input);
  const cur = await getSkill(tenantId, id);
  if (!cur) throw new SkillError('Esa regla ya no existe.');
  if (cur.title === v.title && cur.body === v.body && cur.scopeType === v.scopeType && (cur.scopeValue ?? null) === v.scopeValue) return cur;
  // La edita una persona: si ya estaba activa, sigue activa y aprobada por ella.
  return change(tenantId, id, by, { ...v, embedding: null, embeddingModel: null, ...(cur.status === 'activa' ? { humanApproved: true, approvedBy: by.id, approvedAt: new Date() } : {}) }, reason?.trim() || 'Editada');
}

/** Volver a una versión: crea una versión NUEVA con el contenido de aquella (estado sin cambiar). */
export async function rollbackSkill(tenantId: string, id: string, version: number, by: Person): Promise<AgtSkill> {
  const cur = await getSkill(tenantId, id);
  if (!cur) throw new SkillError('Esa regla ya no existe.');
  const [old] = await db.select().from(agtSkillVersions).where(and(eq(agtSkillVersions.skillId, id), eq(agtSkillVersions.version, version))).limit(1);
  if (!old) throw new SkillError('Esa versión no existe.');
  return change(
    tenantId,
    id,
    by,
    { title: old.title, body: old.body, scopeType: old.scopeType, scopeValue: old.scopeValue, embedding: null, embeddingModel: null, ...(cur.status === 'activa' ? { humanApproved: true, approvedBy: by.id, approvedAt: new Date() } : {}) },
    `Vuelta a la versión ${version}`
  );
}

export async function lockSkill(tenantId: string, id: string, locked: boolean, by: Person): Promise<AgtSkill> {
  const cur = await getSkill(tenantId, id);
  if (!cur) throw new SkillError('Esa regla ya no existe.');
  if (cur.locked === locked) return cur;
  return change(tenantId, id, by, { locked }, locked ? 'Bloqueada (el curador no la toca)' : 'Desbloqueada');
}

/** Cambio que hace el sistema (curador): nunca activa. */
export async function systemSetStatus(tenantId: string, id: string, status: 'obsoleta' | 'archivada', reason: string): Promise<AgtSkill> {
  return change(tenantId, id, { id: null, name: 'Curador' }, { status }, reason);
}

/** Reglas activas que se aplican a un agente: globales, de ese agente o de sus herramientas (máx. 12, las más usadas). */
export async function activeRulesFor(tenantId: string, agentKey: string, tools: string[]): Promise<AgtSkill[]> {
  const scope = or(
    eq(agtSkills.scopeType, 'global'),
    and(eq(agtSkills.scopeType, 'agente'), eq(agtSkills.scopeValue, agentKey)),
    tools.length ? and(eq(agtSkills.scopeType, 'herramienta'), inArray(agtSkills.scopeValue, tools)) : undefined
  );
  return db
    .select()
    .from(agtSkills)
    .where(and(eq(agtSkills.tenantId, tenantId), eq(agtSkills.kind, 'regla'), eq(agtSkills.status, 'activa'), scope))
    .orderBy(desc(agtSkills.timesUsed), desc(agtSkills.updatedAt))
    .limit(MAX_RULES_IN_PROMPT);
}

/**
 * Procedimientos activos relevantes para un texto (máx. 3). Búsqueda de texto de PostgreSQL, sin IA: es gratis y no
 * añade una llamada de embeddings a cada mensaje (directiva de optimización de IA).
 */
export async function relevantProcedures(tenantId: string, agentKey: string, text: string, k = MAX_PROCEDURES_IN_PROMPT, tools: string[] = []): Promise<AgtSkill[]> {
  const q = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!q) return [];
  const doc = sql`to_tsvector('spanish', ${agtSkills.title} || ' ' || ${agtSkills.body})`;
  // Cualquiera de las palabras (O): con «Y» casi nunca coincidiría una petición con un procedimiento. Se ordena por rango.
  const query = sql`replace(plainto_tsquery('spanish', ${q})::text, '&', '|')::tsquery`;
  return db
    .select()
    .from(agtSkills)
    .where(
      and(
        eq(agtSkills.tenantId, tenantId),
        eq(agtSkills.kind, 'procedimiento'),
        eq(agtSkills.status, 'activa'),
        or(eq(agtSkills.scopeType, 'global'), eq(agtSkills.scopeType, 'entregable'), and(eq(agtSkills.scopeType, 'agente'), eq(agtSkills.scopeValue, agentKey)), tools.length ? and(eq(agtSkills.scopeType, 'herramienta'), inArray(agtSkills.scopeValue, tools)) : undefined),
        sql`${doc} @@ ${query}`
      )
    )
    .orderBy(sql`ts_rank(${doc}, ${query}) DESC`)
    .limit(Math.max(1, Math.min(MAX_PROCEDURES_IN_PROMPT, k)));
}

/** Cuenta un uso de las reglas o procedimientos que entraron en el prompt (el curador caduca lo que no se usa). */
export async function markUsed(tenantId: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db
    .update(agtSkills)
    .set({ timesUsed: sql`${agtSkills.timesUsed} + 1`, lastUsedAt: new Date() })
    .where(and(eq(agtSkills.tenantId, tenantId), inArray(agtSkills.id, ids)));
}
