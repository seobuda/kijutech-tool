import 'server-only';

// Agencia autónoma, fase 3 (11 dic 2026): memoria de agencia de los agentes (agt_memories, versionada) y búsqueda en
// conversaciones. Los hechos de un cliente NO van aquí: siguen en client_memory (núcleo).
//   - Toda memoria nace «propuesto»; solo una persona la activa (human_approved). Lo externo (trust = 'externo': salió de
//     un turno que leyó una web, o de contenido de fuera) nunca pasa a «activo» sin persona: código + CHECK (M7).
//   - Volver a una versión crea una versión nueva; nada se borra (se retira).
//   - Una reescritura del sistema que pierde más del 25 % del texto se rechaza (regla de OpenClaw).
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { agtMemories, agtMemoryVersions, type AgtMemory, type AgtMemoryVersion } from '@/lib/db/schema';
import { MAX_MEMORIES_IN_PROMPT, rewriteLosesTooMuch } from '@/lib/agentes/learning/rules';

export class MemoryError extends Error {}
type Person = { id: number; name: string };
export type MemoryScope = 'agencia' | 'agente' | 'persona';
export const CONSOLIDATION_BY = 'consolidación';

const scopeOk = (s: string): s is MemoryScope => ['agencia', 'agente', 'persona'].includes(s);

function validate(input: { text: string; scopeType: string; scopeValue?: string | null }) {
  const text = input.text.replace(/\r/g, '').trim().slice(0, 2000);
  if (text.length < 5) throw new MemoryError('Escribe el recuerdo (al menos 5 letras).');
  if (/contrase[nñ]a\s*[:=]|password\s*[:=]|api[_ -]?key\s*[:=]|sk-[a-z0-9]{10,}/i.test(text)) throw new MemoryError('En la memoria no se guardan contraseñas ni claves.');
  if (!scopeOk(input.scopeType)) throw new MemoryError('Ámbito no válido.');
  const scopeValue = input.scopeType === 'agencia' ? null : (input.scopeValue ?? '').trim().slice(0, 80) || null;
  if (input.scopeType !== 'agencia' && !scopeValue) throw new MemoryError('Di de qué agente o persona es.');
  return { text, scopeType: input.scopeType as MemoryScope, scopeValue };
}

async function snapshot(m: AgtMemory, changedBy: string, reason: string | null) {
  await db.insert(agtMemoryVersions).values({ memoryId: m.id, version: m.version, text: m.text, status: m.status, changedBy: changedBy.slice(0, 255), reason: reason?.slice(0, 2000) ?? null }).onConflictDoNothing();
}

export async function getMemory(tenantId: string, id: string): Promise<AgtMemory | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [m] = await db.select().from(agtMemories).where(and(eq(agtMemories.id, id), eq(agtMemories.tenantId, tenantId))).limit(1);
  return m ?? null;
}

export async function listMemories(tenantId: string, statuses?: ('propuesto' | 'activo' | 'retirado')[]): Promise<AgtMemory[]> {
  return db
    .select()
    .from(agtMemories)
    .where(and(eq(agtMemories.tenantId, tenantId), statuses?.length ? inArray(agtMemories.status, statuses) : undefined))
    .orderBy(desc(agtMemories.updatedAt))
    .limit(300);
}

export async function memoryVersions(tenantId: string, id: string): Promise<AgtMemoryVersion[]> {
  if (!(await getMemory(tenantId, id))) return [];
  return db.select().from(agtMemoryVersions).where(eq(agtMemoryVersions.memoryId, id)).orderBy(desc(agtMemoryVersions.version)).limit(100);
}

/** Propone un recuerdo (siempre «propuesto»). */
export async function proposeMemory(input: {
  tenantId: string;
  text: string;
  scopeType: string;
  scopeValue?: string | null;
  provenance: 'conversacion' | 'decision' | 'manual' | 'consolidacion';
  trust: 'interno' | 'externo';
  sourceRef?: string | null;
  createdBy: string;
}): Promise<AgtMemory> {
  const v = validate(input);
  const [m] = await db
    .insert(agtMemories)
    .values({ tenantId: input.tenantId, ...v, status: 'propuesto', provenance: input.provenance, trust: input.trust, sourceRef: input.sourceRef?.slice(0, 120) ?? null, createdBy: input.createdBy.slice(0, 255), humanApproved: false })
    .returning();
  await snapshot(m, input.createdBy, 'Propuesto');
  return m;
}

async function change(tenantId: string, id: string, by: Person | { id: null; name: string }, patch: Partial<typeof agtMemories.$inferInsert>, reason: string): Promise<AgtMemory> {
  const cur = await getMemory(tenantId, id);
  if (!cur) throw new MemoryError('Ese recuerdo ya no existe.');
  if (patch.status === 'activo' && (by.id === null || typeof by.id !== 'number')) throw new MemoryError('Solo una persona puede activar un recuerdo.');
  const [row] = await db
    .update(agtMemories)
    .set({ ...patch, version: cur.version + 1, updatedAt: new Date() })
    .where(and(eq(agtMemories.id, id), eq(agtMemories.tenantId, tenantId), eq(agtMemories.version, cur.version)))
    .returning();
  if (!row) throw new MemoryError('Otra persona lo ha cambiado a la vez; recarga la página.');
  await snapshot(row, by.name, reason);
  return row;
}

/** Crea un recuerdo escrito a mano por una persona: nace activo. */
export async function createManualMemory(tenantId: string, input: { text: string; scopeType: string; scopeValue?: string | null }, by: Person): Promise<AgtMemory> {
  const m = await proposeMemory({ tenantId, ...input, provenance: 'manual', trust: 'interno', createdBy: by.name });
  return activateMemory(tenantId, m.id, by);
}

export async function activateMemory(tenantId: string, id: string, by: Person): Promise<AgtMemory> {
  const cur = await getMemory(tenantId, id);
  if (!cur) throw new MemoryError('Ese recuerdo ya no existe.');
  if (cur.status === 'activo') return cur;
  return change(tenantId, id, by, { status: 'activo', humanApproved: true, decidedBy: by.id, decidedAt: new Date() }, cur.status === 'retirado' ? 'Restaurado' : 'Aprobado');
}

export async function retireMemory(tenantId: string, id: string, by: Person, reason: string | null): Promise<AgtMemory> {
  const cur = await getMemory(tenantId, id);
  if (!cur) throw new MemoryError('Ese recuerdo ya no existe.');
  if (cur.status === 'retirado') return cur;
  return change(tenantId, id, by, { status: 'retirado', decidedBy: by.id, decidedAt: new Date() }, reason?.trim() ? `Retirado: ${reason.trim()}` : cur.status === 'propuesto' ? 'Rechazado' : 'Retirado');
}

/**
 * Edita el texto. Si lo cambia el sistema (consolidación) y pierde más del 25 % del texto, se rechaza. Si lo edita una
 * persona y estaba activo, sigue activo y aprobado por ella.
 */
export async function editMemory(tenantId: string, id: string, input: { text: string; scopeType: string; scopeValue?: string | null }, by: Person | { id: null; name: string }, reason: string | null): Promise<AgtMemory> {
  const v = validate(input);
  const cur = await getMemory(tenantId, id);
  if (!cur) throw new MemoryError('Ese recuerdo ya no existe.');
  if (by.id === null && rewriteLosesTooMuch(cur.text, v.text)) throw new MemoryError('La reescritura pierde más del 25 % del texto: se rechaza.');
  if (cur.text === v.text && cur.scopeType === v.scopeType && (cur.scopeValue ?? null) === v.scopeValue) return cur;
  // Una reescritura del sistema de algo activo vuelve a «propuesto» (la tiene que ver una persona).
  const statusPatch = by.id === null && cur.status === 'activo' ? { status: 'propuesto' as const, humanApproved: false } : by.id !== null && cur.status === 'activo' ? { humanApproved: true, decidedBy: by.id, decidedAt: new Date() } : {};
  return change(tenantId, id, by, { ...v, ...statusPatch, embedding: null, embeddingModel: null }, reason?.trim() || 'Editado');
}

/** Volver a una versión: crea una versión NUEVA con aquel texto (el estado no cambia). */
export async function rollbackMemory(tenantId: string, id: string, version: number, by: Person): Promise<AgtMemory> {
  const cur = await getMemory(tenantId, id);
  if (!cur) throw new MemoryError('Ese recuerdo ya no existe.');
  const [old] = await db.select().from(agtMemoryVersions).where(and(eq(agtMemoryVersions.memoryId, id), eq(agtMemoryVersions.version, version))).limit(1);
  if (!old) throw new MemoryError('Esa versión no existe.');
  return change(tenantId, id, by, { text: old.text, embedding: null, embeddingModel: null, ...(cur.status === 'activo' ? { humanApproved: true, decidedBy: by.id, decidedAt: new Date() } : {}) }, `Vuelta a la versión ${version}`);
}

/** Recuerdos activos para el prompt de un agente: de la agencia y los suyos (máx. 20). */
export async function memoriesFor(tenantId: string, agentKey: string): Promise<AgtMemory[]> {
  return db
    .select()
    .from(agtMemories)
    .where(and(eq(agtMemories.tenantId, tenantId), eq(agtMemories.status, 'activo'), or(eq(agtMemories.scopeType, 'agencia'), and(eq(agtMemories.scopeType, 'agente'), eq(agtMemories.scopeValue, agentKey)))))
    .orderBy(desc(agtMemories.updatedAt))
    .limit(MAX_MEMORIES_IN_PROMPT);
}

/** Diario de la consolidación: versiones que dejó el proceso nocturno, las más recientes primero. */
export async function consolidationDiary(tenantId: string, limit = 30): Promise<(AgtMemoryVersion & { scopeType: string })[]> {
  const rows = await db
    .select({ v: agtMemoryVersions, scopeType: agtMemories.scopeType })
    .from(agtMemoryVersions)
    .innerJoin(agtMemories, eq(agtMemories.id, agtMemoryVersions.memoryId))
    .where(and(eq(agtMemories.tenantId, tenantId), eq(agtMemoryVersions.changedBy, CONSOLIDATION_BY)))
    .orderBy(desc(agtMemoryVersions.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r.v, scopeType: r.scopeType }));
}

// --- Búsqueda en conversaciones --------------------------------------------------------------------------------------

export type ConversationHit = { messageId: string; conversationId: string; at: Date; channel: string; peerName: string | null; agentName: string; role: string; excerpt: string };

/**
 * Busca en los mensajes guardados de las conversaciones (índice de texto en español, sin IA). Devuelve la procedencia
 * con el dato: fecha, canal, conversación y quién hablaba.
 */
export async function searchConversations(tenantId: string, query: string, opts: { agentKey?: string | null; limit?: number } = {}): Promise<ConversationHit[]> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (q.length < 2) return [];
  const limit = Math.max(1, Math.min(30, opts.limit ?? 10));
  const rows = await db.execute<{ id: string; conversation_id: string; created_at: Date | string; channel: string; peer_name: string | null; agent_name: string; role: string; excerpt: string }>(sql`
    SELECT m.id, m.conversation_id, m.created_at, c.channel, c.peer_name, a.name AS agent_name, m.role,
      ts_headline('spanish', m.content, plainto_tsquery('spanish', ${q}), 'StartSel=«, StopSel=», MaxWords=30, MinWords=10, MaxFragments=1') AS excerpt
    FROM agt_messages m
    JOIN agt_conversations c ON c.id = m.conversation_id
    JOIN agt_agents a ON a.id = c.agent_id
    WHERE m.tenant_id = ${tenantId}
      AND to_tsvector('spanish', m.content) @@ plainto_tsquery('spanish', ${q})
      ${opts.agentKey ? sql`AND a.key = ${opts.agentKey}` : sql``}
    ORDER BY m.created_at DESC
    LIMIT ${limit}`);
  return [...rows].map((r) => ({ messageId: r.id, conversationId: r.conversation_id, at: new Date(r.created_at), channel: r.channel, peerName: r.peer_name, agentName: r.agent_name, role: r.role, excerpt: String(r.excerpt ?? '').slice(0, 600) }));
}
