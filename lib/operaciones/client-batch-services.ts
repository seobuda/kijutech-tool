import 'server-only';

// Lote de fichas · servicios INTERNOS desde el historial de ClickUp (16 dic 2026, docs/DISENO-INVESTIGAR-FICHA.md §Lote).
// Lo que el cliente contrata a la agencia sale de Operaciones (sus tareas de ClickUp con su opción del campo «Cliente»),
// nunca de su web ni de su nombre. Aquí solo se reutilizan las propuestas de client-proposals.ts (misma caché de 10 min):
//   - se leen al pulsar «Preparar lote» (abrir Clientes no llama a ClickUp) y son opcionales: si ClickUp falla, el lote
//     de web y ficha de Google funciona igual;
//   - cada propuesta lleva su evidencia (tareas, última actividad) y solo se marca como FIABLE con suficientes tareas;
//   - el responsable solo se propone si es claro (la mayoría de las tareas de ese servicio); si es dudoso, sin responsable;
//   - aplicar en bloque exige selección y confirmación explícita de un administrador, y el servidor lo revalida todo
//     (propuesta fiable, servicio activo, servicio aún ausente, persona del equipo). Solo añade servicios: no toca el
//     contrato, no quita nada y no lanza automatizaciones.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsClientServices, opsClients } from '@/lib/db/schema';
import { logEvent } from '@/lib/operaciones/events';
import { getServices, listClients } from '@/lib/operaciones/clients';
import { buildClientProposals, clearProposalCache, type ProposedService } from '@/lib/operaciones/client-proposals';
import { getStructure } from '@/lib/operaciones/structure';

/** Tareas mínimas de un servicio para proponerlo como fiable. */
export const MIN_SERVICE_TASKS = 3;
/** Parte mínima de las tareas del servicio que debe llevar una persona para proponerla como responsable. */
export const MIN_RESPONSIBLE_SHARE = 0.6;

export type InternalService = { key: string; label: string; tasks: number; reliable: boolean; responsible: { id: string; name: string } | null; note: string | null };
export type ClickupEvidence = { tasks: number; lastDays: number | null; services: InternalService[] };

/** Evidencia de un servicio propuesto → fiable o no, y responsable solo si es claro (pura). */
export function judgeService(s: ProposedService, hasIt: boolean): InternalService {
  const reliable = !hasIt && s.tasks >= MIN_SERVICE_TASKS;
  const share = s.tasks > 0 ? (s.responsibleTasks ?? 0) / s.tasks : 0;
  const clear = Boolean(s.responsible) && (s.responsibleTasks ?? 0) >= 2 && share >= MIN_RESPONSIBLE_SHARE;
  const note = hasIt ? 'Ya está en la ficha.' : !reliable ? `Pocas tareas (${s.tasks}): revísalo a mano.` : !clear && s.responsible ? 'Responsable dudoso: se añade sin responsable.' : null;
  return { key: s.key, label: s.label, tasks: s.tasks, reliable, responsible: clear ? s.responsible : null, note };
}

/** Evidencia de ClickUp por ficha (solo fichas enlazadas al campo «Cliente» con servicios ausentes). Nunca lanza. */
export async function clickupEvidence(tenantId: string): Promise<{ ok: true; byClient: Record<string, ClickupEvidence> } | { ok: false; error: string }> {
  try {
    const [r, clients] = await Promise.all([buildClientProposals(tenantId), listClients(tenantId)]);
    const byClient: Record<string, ClickupEvidence> = {};
    for (const p of r.proposals) {
      const have = new Set(clients.find((c) => c.id === p.clientId)?.services.map((s) => s.serviceKey) ?? []);
      const services = p.services.map((s) => judgeService(s, have.has(s.key))).filter((s) => s.note !== 'Ya está en la ficha.');
      if (services.length) byClient[p.clientId] = { tasks: p.tasks, lastDays: p.lastDays, services };
    }
    return { ok: true, byClient };
  } catch {
    return { ok: false, error: 'No se pudo consultar ClickUp: el lote funciona igual sin servicios internos.' };
  }
}

export type ServicePick = { clientId: string; keys: string[] };

/**
 * Añade en bloque los servicios elegidos y confirmados por un administrador. El servidor relee las propuestas y solo
 * añade lo que sigue siendo fiable y ausente; el responsable, solo si es claro y del equipo. Devuelve lo añadido.
 */
export async function applyBatchServices(tenantId: string, actorName: string, picks: ServicePick[]): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
  const ids = [...new Set(picks.map((p) => p.clientId))];
  if (!ids.length) return { ok: false, error: 'Elige al menos un servicio.' };
  let proposals: Awaited<ReturnType<typeof buildClientProposals>>;
  try {
    proposals = await buildClientProposals(tenantId);
  } catch {
    return { ok: false, error: 'No se pudo consultar ClickUp: no se ha cambiado nada.' };
  }
  const [owned, clients, services, structure] = await Promise.all([
    // Aislamiento: solo fichas de Operaciones de esta cuenta.
    db.select({ id: opsClients.id }).from(opsClients).where(and(eq(opsClients.tenantId, tenantId), inArray(opsClients.id, ids))),
    listClients(tenantId),
    getServices(tenantId),
    getStructure(tenantId)
  ]);
  const ownedIds = new Set(owned.map((o) => o.id));
  const active = new Set(services.filter((s) => s.active).map((s) => s.key));
  const members = new Set(structure.members.map((m) => m.id));
  let added = 0;
  let skipped = 0;
  for (const pick of picks) {
    const prop = proposals.proposals.find((p) => p.clientId === pick.clientId);
    const client = clients.find((c) => c.id === pick.clientId);
    if (!ownedIds.has(pick.clientId) || !prop || !client?.active || !client.clickupOptionId) {
      skipped += pick.keys.length;
      continue;
    }
    const have = new Set(client.services.map((s) => s.serviceKey));
    const rows = [...new Set(pick.keys)].flatMap((key) => {
      const s = prop.services.find((x) => x.key === key);
      const j = s ? judgeService(s, have.has(key)) : null;
      if (!j?.reliable || !active.has(key)) return [];
      return [{ clientId: client.id, serviceKey: key, responsibleClickupId: j.responsible && members.has(j.responsible.id) ? j.responsible.id : null }];
    });
    skipped += pick.keys.length - rows.length;
    if (!rows.length) continue;
    const ins = await db.insert(opsClientServices).values(rows).onConflictDoNothing().returning({ id: opsClientServices.id });
    added += ins.length;
    skipped += rows.length - ins.length;
  }
  if (added) {
    await logEvent(tenantId, { actor: { clickupUserId: null, name: actorName }, type: 'ficha_cliente', payload: { via: 'lote_servicios', servicesAdded: added } });
    clearProposalCache(tenantId);
  }
  return { ok: true, added, skipped };
}
