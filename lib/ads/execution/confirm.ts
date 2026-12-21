import 'server-only';
// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Confirmación humana con caducidad e idempotencia.
//
// - Solo una PERSONA con permiso de edición Y de administrador (cualquier riesgo, ADS-V2-PERMISOS) emite un billete, y
//   solo para una vista previa en modo «api», reciente y de su misma organización.
// - El billete vale para ESA vista previa (huella), esas operaciones exactas, ese ámbito completo, durante
//   `EXEC_TICKET_TTL_MINUTES`, y se gasta una vez (el almacén lo gasta de forma atómica).
// - La clave de idempotencia sale del ámbito y de las operaciones: repetir el mismo cambio devuelve el resultado guardado
//   en lugar de mandarlo otra vez.
// El almacén es una interfaz: aquí va uno en memoria para pruebas y simulación. Uno persistente necesitaría una tabla
// nueva (migración aditiva) y queda fuera de este encargo.
import { createHash, randomUUID } from 'node:crypto';
import {
  EXEC_PREVIEW_MAX_AGE_MINUTES,
  EXEC_TICKET_TTL_MINUTES,
  type ConfirmationTicket,
  type ExecActor,
  type ExecScope,
  type ExecutionPreview,
  type ExecutionResult
} from '@/lib/ads/execution/contract';

export interface ConfirmationStore {
  save(ticket: ConfirmationTicket): Promise<void>;
  /** Gasta el billete de forma atómica si coincide todo y no ha caducado. Devuelve el billete gastado o null. */
  spend(q: { tenantId: string; ticketId: string; previewHash: string; opsHash: string; now: Date }): Promise<ConfirmationTicket | null>;
  getResult(tenantId: string, idempotencyKey: string): Promise<ExecutionResult | null>;
  saveResult(tenantId: string, idempotencyKey: string, result: ExecutionResult): Promise<void>;
}

/** Clave de idempotencia: mismo ámbito + mismo propósito + mismas operaciones = misma clave. */
export function idempotencyKeyFor(scope: ExecScope, purpose: string, opsHash: string): string {
  return createHash('sha256').update([scope.tenantId, scope.clientId, scope.accountId, scope.customerId, purpose, opsHash].join('|')).digest('hex');
}

export type IssueResult = { ok: true; ticket: ConfirmationTicket } | { ok: false; error: string };

/** ¿Puede esta persona confirmar este riesgo? Lo fija el servidor tras su guard; aquí se vuelve a comprobar. */
export function actorProblem(actor: ExecActor | null | undefined, scope: ExecScope, risk: string): string | null {
  if (!actor) return 'Falta quién confirma.';
  if (actor.kind !== 'humano') return 'Solo una persona puede confirmar un cambio en Google Ads.';
  if (!Number.isInteger(actor.userId) || actor.userId <= 0) return 'Usuario no válido.';
  if (actor.tenantId !== scope.tenantId) return 'Ese cambio es de otra organización.';
  if (!actor.permissions?.edit) return 'Hace falta permiso de edición.';
  if ((risk === 'R3' || risk === 'RC') && !actor.permissions.admin) return 'Un cambio de riesgo alto lo confirma un administrador.';
  if (!actor.permissions.admin) return 'Solo un responsable (administrador) puede confirmar cambios en Google Ads.';
  return null;
}

/** Emite el billete de confirmación de una vista previa en modo «api». */
export async function issueConfirmation(preview: ExecutionPreview, actor: ExecActor, store: ConfirmationStore, now: Date): Promise<IssueResult> {
  const who = actorProblem(actor, preview.scope, preview.risk);
  if (who) return { ok: false, error: who };
  if (preview.mode !== 'api') return { ok: false, error: 'Esta vista previa no se aplica desde la herramienta: sigue los pasos para hacerlo a mano.' };
  if (!preview.operations.length) return { ok: false, error: 'No hay operaciones que confirmar.' };
  const age = (now.getTime() - Date.parse(preview.preparedAt)) / 60_000;
  if (!Number.isFinite(age) || age < -1 || age > EXEC_PREVIEW_MAX_AGE_MINUTES) return { ok: false, error: 'La vista previa ha caducado: vuelve a prepararla.' };
  const ticket: ConfirmationTicket = {
    id: randomUUID(),
    tenantId: preview.scope.tenantId,
    clientId: preview.scope.clientId,
    accountId: preview.scope.accountId,
    customerId: preview.scope.customerId,
    previewHash: preview.previewHash,
    opsHash: preview.opsHash,
    idempotencyKey: idempotencyKeyFor(preview.scope, preview.purpose, preview.opsHash),
    userId: actor.userId,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + EXEC_TICKET_TTL_MINUTES * 60_000).toISOString(),
    status: 'pendiente'
  };
  await store.save(ticket);
  return { ok: true, ticket };
}

/** Almacén en memoria (pruebas y simulación). Aísla por organización: un billete o resultado de otra no se ve. */
export function createMemoryConfirmationStore(): ConfirmationStore & { size(): number } {
  const tickets = new Map<string, ConfirmationTicket>();
  const results = new Map<string, ExecutionResult>();
  return {
    async save(t) {
      tickets.set(`${t.tenantId}|${t.id}`, { ...t });
    },
    async spend(q) {
      const key = `${q.tenantId}|${q.ticketId}`;
      const t = tickets.get(key);
      if (!t || t.status !== 'pendiente' || t.tenantId !== q.tenantId || t.previewHash !== q.previewHash || t.opsHash !== q.opsHash) return null;
      if (Date.parse(t.expiresAt) <= q.now.getTime()) return null;
      const spent = { ...t, status: 'gastado' as const };
      tickets.set(key, spent);
      return { ...spent };
    },
    async getResult(tenantId, k) {
      const r = results.get(`${tenantId}|${k}`);
      return r ? { ...r } : null;
    },
    async saveResult(tenantId, k, r) {
      results.set(`${tenantId}|${k}`, { ...r });
    },
    size: () => tickets.size
  };
}
