import 'server-only';

// Tarjeta de Acción (F1, 13 dic 2026; docs/PLAN-TARJETA-ACCION.md v2, D1-D5 aprobadas por Enric). Operaciones, dueño de
// las aprobaciones y de la escalera de confianza, junta las tarjetas de todas las fuentes registradas en el núcleo
// (registerApprovalSource) SIN importar ningún módulo, y registra cada decisión en ops_card_events (solo añadir).
//   - La tarjeta se deriva al leer de la fuente: lo abierto lo dice siempre la fuente (no hay tabla espejo).
//   - El nivel efectivo de cada tipo vive en ops_settings («card_level:<tipo>») recortado por su techo y su clase (D1, D2).
//     En F1 ningún tipo se ejecuta solo: N0 no se aplica todavía (la promoción con confirmación humana es F3).
//   - Decidir pasa por la fuente (su reclamo atómico, sus barreras) y después se apunta el evento y se avisa a los
//     oyentes de decisiones (aprendizaje). Si la fuente dice que no, se apunta «fallo» y la tarjeta sigue abierta.
import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, opsCardEvents, opsSettings } from '@/lib/db/schema';
import {
  approvalSource,
  approvalSources,
  CARD_REASONS,
  clampCardLevel,
  emitDecision,
  taskType,
  taskTypes,
  type ActionCard,
  type ApprovalItem,
  type CardLevel,
  type CardReason
} from '@/lib/core/capabilities';
import { needsCheck } from '@/lib/operaciones/cabina-check';

export type CardEntry = {
  key: string;
  sourceKey: string;
  itemId: string;
  card: ActionCard;
  level: CardLevel;
  clientId: string | null;
  since: Date;
  canMarkDone: boolean;
  dept: string;
};

/** Tope de tarjetas a la vista por sección (anti-fatiga, §7 del plan). */
export const CARD_SECTION_LIMIT = 20;
const PER_SOURCE = 60;

export const cardKey = (sourceKey: string, itemId: string) => `card:${sourceKey}:${itemId}`;
const levelKey = (type: string) => `card_level:${type}`.slice(0, 100);
const asLevel = (v: string | null | undefined): CardLevel | null => (v === 'N0' || v === 'N1' || v === 'N2' || v === 'N3' ? v : null);

/** Nivel efectivo de cada tipo registrado (lo guardado o el inicial, siempre recortado por techo y clase). */
export async function cardLevels(tenantId: string): Promise<Map<string, CardLevel>> {
  const types = taskTypes();
  if (!types.length) return new Map();
  const rows = await db
    .select({ key: opsSettings.key, value: opsSettings.value })
    .from(opsSettings)
    .where(and(eq(opsSettings.tenantId, tenantId), inArray(opsSettings.key, types.map((t) => levelKey(t.key)))));
  const saved = new Map(rows.map((r) => [r.key, r.value]));
  return new Map(types.map((t) => [t.key, clampCardLevel(t, asLevel(saved.get(levelKey(t.key))) ?? t.initial)]));
}

/** Orden de la bandeja (pura): lo crítico, después lo de más impacto en euros, después lo que más espera. */
export function sortCards<T extends Pick<CardEntry, 'card' | 'since'>>(list: T[]): T[] {
  const sev = { critico: 0, alta: 1, normal: 2 } as const;
  return [...list].sort(
    (a, b) => sev[a.card.severity] - sev[b.card.severity] || (b.card.impact?.eur ?? 0) - (a.card.impact?.eur ?? 0) || a.since.getTime() - b.since.getTime()
  );
}

function toEntry(i: ApprovalItem, levels: Map<string, CardLevel>): CardEntry | null {
  if (!i.card) return null;
  const t = taskType(i.card.taskType);
  const src = approvalSource(i.sourceKey);
  return {
    key: cardKey(i.sourceKey, i.itemId),
    sourceKey: i.sourceKey,
    itemId: i.itemId,
    card: i.card,
    level: levels.get(i.card.taskType) ?? t?.initial ?? 'N2',
    clientId: i.clientId,
    since: i.createdAt,
    canMarkDone: Boolean(src?.markDoneByHuman),
    dept: t?.dept ?? 'operaciones'
  };
}

/** Todas las tarjetas abiertas, ya ordenadas. Una fuente que falla no tumba la bandeja (se registra y se sigue). */
export async function listCards(tenantId: string): Promise<CardEntry[]> {
  const levels = await cardLevels(tenantId);
  const out: CardEntry[] = [];
  await Promise.all(
    approvalSources()
      .filter((s) => s.cards)
      .map(async (s) => {
      try {
        for (const i of await s.listPending(tenantId, PER_SOURCE)) {
          const e = toEntry(i, levels);
          if (e) out.push(e);
        }
      } catch (err) {
        console.error(`[tarjetas] ${s.key}:`, err instanceof Error ? err.message : err);
      }
    })
  );
  return sortCards(out);
}

export type CardDecision = 'aplicar' | 'hecho' | 'descartar' | 'confusa';
export type DecideCardInput = { sourceKey: string; itemId: string; decision: CardDecision; reason?: CardReason | null; note?: string | null; msToDecide?: number | null };
/** `isOwner`: quien lleva las operaciones. Solo sus decisiones cuentan como «dueño» para el aprendizaje y la escalera (M2). */
export type Decider = { userId: number; name: string; isOwner: boolean };

/**
 * Decide una tarjeta. Quien llama ya comprobó el permiso (acción del servidor con su guard). Reglas:
 *   - Solo si la fuente la sigue teniendo abierta y con tarjeta (getItem): nada de decidir a ciegas.
 *   - N3 no se aplica desde aquí (solo aviso) y descartar exige motivo.
 *   - «confusa» no decide nada: solo apunta que la explicación no se entiende (mejora de plantillas).
 */
export async function decideCard(tenantId: string, who: Decider, input: DecideCardInput, opts: { checked?: boolean } = {}): Promise<{ ok: boolean; message: string; needsCheck?: boolean }> {
  const src = approvalSource(input.sourceKey);
  if (!src) return { ok: false, message: 'Esa fuente ya no existe.' };
  const item = src.getItem ? await src.getItem(tenantId, input.itemId) : (await src.listPending(tenantId, 200)).find((i) => i.itemId === input.itemId) ?? null;
  if (!item?.card) return { ok: false, message: 'Esta tarjeta ya no está pendiente: otra persona o el sistema la ha resuelto.' };
  const card = item.card;
  const t = taskType(card.taskType);
  const level = (await cardLevels(tenantId)).get(card.taskType) ?? t?.initial ?? 'N2';
  const note = input.note?.trim().slice(0, 1000) || null;
  const ms = typeof input.msToDecide === 'number' && Number.isFinite(input.msToDecide) && input.msToDecide >= 0 ? Math.min(Math.round(input.msToDecide), 86_400_000) : null;
  const base = { tenantId, sourceKey: input.sourceKey, itemId: input.itemId.slice(0, 64), taskType: card.taskType.slice(0, 40), title: card.problem.slice(0, 300), clientName: card.context?.slice(0, 255) ?? null, actorUserId: who.userId, actorName: who.name.slice(0, 120), level };

  if (input.decision === 'confusa') {
    await db.insert(opsCardEvents).values({ ...base, event: 'explicacion_confusa', note, msToDecide: null });
    return { ok: true, message: 'Gracias: la explicación se revisará.' };
  }
  if (t?.decider === 'owner' && !who.isOwner) return { ok: false, message: 'Esto lo decide quien lleva las operaciones.' };
  if (input.decision === 'aplicar' && level === 'N3') return { ok: false, message: 'Esto es solo un aviso: se resuelve fuera de la herramienta.' };
  if (input.decision === 'aplicar' && card.applyHref) return { ok: false, message: 'Esto se aplica en su pantalla: usa el botón de la tarjeta.' };
  if (input.decision === 'descartar' && !input.reason) return { ok: false, message: 'Elige el motivo del descarte.' };
  if (input.decision === 'descartar' && input.reason === 'otro' && (!note || note.length < 3)) return { ok: false, message: 'Escribe en una frase el motivo.' };
  if (input.decision === 'hecho' && !src.markDoneByHuman) return { ok: false, message: 'Esta tarjeta no admite «Ya lo hice».' };
  // Modelo operativo §6.4: lo importante no se aplica sin la segunda verificación (la comprueba la cabina, cabina.ts).
  if (input.decision === 'aplicar' && needsCheck(card, { urgent: card.severity === 'critico' }) && !opts.checked) return { ok: false, message: 'Responde antes la pregunta de comprobación.', needsCheck: true };

  let r: { ok: boolean; message: string };
  try {
    if (input.decision === 'hecho') r = await src.markDoneByHuman!(tenantId, input.itemId, { userId: who.userId, name: who.name });
    else {
      r = await src.decide(tenantId, input.itemId, {
        decision: input.decision === 'aplicar' ? 'aprobar' : 'rechazar',
        byName: who.name,
        via: 'panel',
        how: who.isOwner ? 'dueno' : 'delegado',
        // Revisor (13 dic): a la fuente solo va la nota libre; el motivo va aparte y cada fuente compone su texto (el plan
        // SEO lo traduce a los suyos). Así no sale «Ya está hecho: Ya está hecho».
        note: note ?? undefined,
        reason: input.reason ?? undefined,
        userId: who.userId,
        decidedBy: { kind: 'persona', userId: who.userId, clickupUserId: null },
        checked: Boolean(opts.checked)
      });
    }
  } catch (e) {
    console.error(`[tarjetas] decidir ${input.sourceKey}:`, e instanceof Error ? e.message : e);
    r = { ok: false, message: 'No se pudo completar. Inténtalo de nuevo.' };
  }

  const event = !r.ok ? 'fallo' : input.decision === 'aplicar' ? 'aplicada' : input.decision === 'hecho' ? 'hecha_humano' : 'descartada';
  await db
    .insert(opsCardEvents)
    .values({ ...base, event, reason: input.decision === 'descartar' ? (input.reason ?? null) : null, note, msToDecide: r.ok ? ms : null, message: r.message.slice(0, 1000) })
    .catch((e) => console.error('[tarjetas] evento:', e instanceof Error ? e.message : e));
  if (r.ok && input.decision !== 'hecho') {
    await emitDecision({
      tenantId,
      source: input.sourceKey,
      refId: input.itemId,
      agentKey: null,
      tool: null,
      outcome: input.decision === 'aplicar' ? 'aprobado' : 'rechazado',
      before: null,
      after: null,
      note: [input.reason ? CARD_REASONS[input.reason] : null, note].filter(Boolean).join(': ') || null,
      byName: who.name,
      how: who.isOwner ? 'dueno' : 'delegado',
      at: new Date()
    });
  }
  return r;
}

export type CardHistoryRow = { id: string; event: string; title: string | null; clientName: string | null; actorName: string | null; reason: string | null; message: string | null; at: Date };

/** Historial reciente (lo decidido desde las tarjetas), del más nuevo al más viejo. */
export async function cardHistory(tenantId: string, days = 7, limit = 30): Promise<CardHistoryRow[]> {
  return db
    .select({ id: opsCardEvents.id, event: opsCardEvents.event, title: opsCardEvents.title, clientName: opsCardEvents.clientName, actorName: opsCardEvents.actorName, reason: opsCardEvents.reason, message: opsCardEvents.message, at: opsCardEvents.createdAt })
    .from(opsCardEvents)
    .where(and(eq(opsCardEvents.tenantId, tenantId), gte(opsCardEvents.createdAt, new Date(Date.now() - days * 86_400_000)), inArray(opsCardEvents.event, ['aplicada', 'hecha_humano', 'descartada', 'deshecha'])))
    .orderBy(desc(opsCardEvents.createdAt))
    .limit(limit);
}

/** Mediana (pura). null sin datos. */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const FAST_DECISION_MS = 3000;
export const FAST_DECISION_WINDOW = 10;

/**
 * Anti «aprobar sin mirar» (§7): ¿las últimas 10 decisiones de esta persona tienen una mediana de menos de 3 s desde que
 * vio la tarjeta? No bloquea nada: la bandeja lo dice con suavidad.
 */
export async function decidesTooFast(tenantId: string, userId: number): Promise<boolean> {
  const rows = await db
    .select({ ms: opsCardEvents.msToDecide })
    .from(opsCardEvents)
    .where(and(eq(opsCardEvents.tenantId, tenantId), eq(opsCardEvents.actorUserId, userId), isNotNull(opsCardEvents.msToDecide), inArray(opsCardEvents.event, ['aplicada', 'descartada'])))
    .orderBy(desc(opsCardEvents.createdAt))
    .limit(FAST_DECISION_WINDOW);
  if (rows.length < FAST_DECISION_WINDOW) return false;
  const m = median(rows.map((r) => Number(r.ms)));
  return m !== null && m < FAST_DECISION_MS;
}

export type AutoActionRow = { id: string; summary: string; at: Date; reverted: boolean };

/** «Hecho por la IA» (N0): lo que los agentes hicieron solos en los últimos días (con autonomía concedida por el dueño). */
export async function recentAutoActions(tenantId: string, days = 7, limit = 10): Promise<AutoActionRow[]> {
  const rows = await db
    .select({ id: opsAgentActions.id, summary: opsAgentActions.summary, at: opsAgentActions.createdAt, revertedAt: opsAgentActions.revertedAt })
    .from(opsAgentActions)
    .where(and(eq(opsAgentActions.tenantId, tenantId), eq(opsAgentActions.kind, 'agent_tool'), eq(opsAgentActions.status, 'auto'), gte(opsAgentActions.createdAt, new Date(Date.now() - days * 86_400_000))))
    .orderBy(desc(opsAgentActions.createdAt))
    .limit(limit);
  return rows.map((r) => ({ id: r.id, summary: r.summary, at: r.at, reverted: r.revertedAt !== null }));
}

/** Recuento por tipo y evento (para la futura escalera por tipo, F3). */
export async function cardStats(tenantId: string, days: number): Promise<{ taskType: string; event: string; n: number }[]> {
  const rows = await db
    .select({ taskType: opsCardEvents.taskType, event: opsCardEvents.event, n: sql<number>`count(*)::int` })
    .from(opsCardEvents)
    .where(and(eq(opsCardEvents.tenantId, tenantId), gte(opsCardEvents.createdAt, new Date(Date.now() - days * 86_400_000))))
    .groupBy(opsCardEvents.taskType, opsCardEvents.event);
  return rows.map((r) => ({ ...r, n: Number(r.n) }));
}
