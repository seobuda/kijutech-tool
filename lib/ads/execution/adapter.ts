import 'server-only';
// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Adaptador de ejecución con transporte INYECTABLE.
//
// Por defecto el transporte está BLOQUEADO: no se manda nada. Un transporte «vivo» se rechaza mientras
// `LIVE_TRANSPORT_AUTHORIZED` sea false (decisión de Enric, riesgo alto). Hoy solo corre el transporte «simulado», para
// pruebas y simulación. Este archivo no importa el cliente de la API ni conoce su dirección: la conexión viva, si algún
// día se autoriza, tendría que pasar además por la lista blanca de `lib/ads/client.ts`, que hoy no admite estas
// operaciones.
//
// Orden de las barreras: persona con permiso → modo «api» → transporte → lista blanca y huella → idempotencia →
// billete (se gasta una vez) → deriva frente a la foto actual → validación (`validateOnly`) → envío.
import {
  LIVE_TRANSPORT_AUTHORIZED,
  type AccountSnapshot,
  type ExecActor,
  type ExecTransport,
  type ExecutionPreview,
  type ExecutionResult,
  type MutateRequest
} from '@/lib/ads/execution/contract';
import { actorProblem, idempotencyKeyFor, type ConfirmationStore } from '@/lib/ads/execution/confirm';
import { detectDrift } from '@/lib/ads/execution/engine';
import { checkExecOperations } from '@/lib/ads/execution/operations';
import { hashOperations as hashOps } from '@/lib/ads/execution/hash';

/** Horas durante las que el mismo cambio ya ejecutado no se vuelve a mandar (devuelve «repetido»). */
export const IDEMPOTENCY_WINDOW_HOURS = 24;

/** Transporte por defecto: no manda nada. */
export const BLOCKED_TRANSPORT: ExecTransport = Object.freeze({
  kind: 'bloqueado' as const,
  async mutate() {
    return { ok: false as const, error: 'transporte bloqueado' };
  }
});

/** Transporte simulado (pruebas y simulación): registra las peticiones y devuelve nombres de recurso inventados. */
export function createSimulatedTransport(opts: { failWith?: string; failOnValidate?: string } = {}): ExecTransport & { calls: MutateRequest[] } {
  const calls: MutateRequest[] = [];
  return {
    kind: 'simulado',
    calls,
    async mutate(req) {
      calls.push(JSON.parse(JSON.stringify(req)) as MutateRequest);
      if (req.validateOnly && opts.failOnValidate) return { ok: false, error: opts.failOnValidate };
      if (!req.validateOnly && opts.failWith) return { ok: false, error: opts.failWith };
      return { ok: true, resourceNames: req.validateOnly ? [] : req.operations.map((_, i) => `customers/${req.customerId}/simulado/${i + 1}`) };
    }
  };
}

export type ExecuteDeps = {
  store: ConfirmationStore;
  /** Foto actual de la cuenta, leída justo antes de ejecutar (para la deriva). */
  current: AccountSnapshot;
  now: Date;
  /** Sin transporte, bloqueado. */
  transport?: ExecTransport;
  /** Solo validar (`validateOnly`), sin aplicar. */
  validateOnly?: boolean;
};

const result = (preview: ExecutionPreview, status: ExecutionResult['status'], message: string, extra: Partial<ExecutionResult> = {}): ExecutionResult => ({
  status,
  message,
  idempotencyKey: null,
  opsHash: preview.opsHash,
  resourceNames: [],
  executedAt: null,
  transport: null,
  revert: preview.revert,
  ...extra
});

/** Ejecuta una vista previa confirmada. Nunca lanza: devuelve el resultado con su motivo. */
export async function executePreview(preview: ExecutionPreview, ticketId: string, actor: ExecActor, deps: ExecuteDeps): Promise<ExecutionResult> {
  try {
    const who = actorProblem(actor, preview.scope, preview.risk);
    if (who) return result(preview, 'rechazado', who);
    if (preview.mode !== 'api') return result(preview, 'rechazado', 'Esta vista previa se hace a mano: no se manda nada.');

    const transport = deps.transport ?? BLOCKED_TRANSPORT;
    if (transport.kind === 'vivo' && !LIVE_TRANSPORT_AUTHORIZED) return result(preview, 'bloqueado', 'La conexión viva con Google Ads no está autorizada: no se ha mandado nada. Hazlo a mano con los pasos.', { transport: 'vivo' });
    if (transport.kind !== 'simulado' && transport.kind !== 'vivo') return result(preview, 'bloqueado', 'La ejecución está bloqueada: no se ha mandado nada. Hazlo a mano con los pasos.', { transport: transport.kind });

    const ops = preview.operations.map((o) => o.operation);
    const refused = checkExecOperations(preview.scope.customerId, ops);
    if (refused) return result(preview, 'rechazado', `Operación rechazada: ${refused}.`);
    if (hashOps(ops) !== preview.opsHash) return result(preview, 'rechazado', 'Las operaciones no coinciden con la vista previa.');

    const key = idempotencyKeyFor(preview.scope, preview.purpose, preview.opsHash);
    const tenantId = preview.scope.tenantId;
    const prev = await deps.store.getResult(tenantId, key);
    if (prev && prev.status === 'ejecutado' && prev.executedAt && deps.now.getTime() - Date.parse(prev.executedAt) < IDEMPOTENCY_WINDOW_HOURS * 3_600_000)
      return { ...prev, status: 'repetido', message: 'Este mismo cambio ya se aplicó: no se manda otra vez.' };

    const ticket = await deps.store.spend({ tenantId, ticketId, previewHash: preview.previewHash, opsHash: preview.opsHash, now: deps.now });
    if (!ticket) return result(preview, 'rechazado', 'El billete de confirmación no vale (caducado, ya usado o de otra vista previa): vuelve a preparar.');
    const s = preview.scope;
    if (ticket.clientId !== s.clientId || ticket.accountId !== s.accountId || ticket.customerId !== s.customerId || ticket.idempotencyKey !== key || ticket.userId !== actor.userId)
      return result(preview, 'rechazado', 'El billete no corresponde a este cambio o a esta persona.');

    if (deps.current?.customerId !== s.customerId) return result(preview, 'rechazado', 'La foto actual es de otra cuenta.');
    const drift = detectDrift(preview, deps.current);
    if (drift.length) return result(preview, 'rechazado', `La cuenta ha cambiado desde la vista previa (${drift.length} ${drift.length === 1 ? 'valor' : 'valores'}): vuelve a prepararla.`);

    const base: Omit<MutateRequest, 'validateOnly'> = { customerId: s.customerId, operations: ops, partialFailure: false, idempotencyKey: key };
    const check = await transport.mutate({ ...base, validateOnly: true });
    if (!check.ok) return result(preview, 'error', 'Google no ha aceptado el cambio al validarlo: no se ha aplicado nada.', { idempotencyKey: key, transport: transport.kind });
    if (deps.validateOnly) return result(preview, 'validado', 'Validado sin aplicar.', { idempotencyKey: key, transport: transport.kind });

    const sent = await transport.mutate({ ...base, validateOnly: false });
    if (!sent.ok) return result(preview, 'error', 'El envío ha fallado: no se ha aplicado nada (todo o nada).', { idempotencyKey: key, transport: transport.kind });
    const done = result(preview, 'ejecutado', transport.kind === 'simulado' ? 'Aplicado en la simulación.' : 'Aplicado.', {
      idempotencyKey: key,
      resourceNames: sent.resourceNames,
      executedAt: deps.now.toISOString(),
      transport: transport.kind
    });
    await deps.store.saveResult(tenantId, key, done);
    return done;
  } catch {
    // El detalle no sale al usuario (puede llevar datos de la cuenta).
    return result(preview, 'error', 'No se ha podido completar: no se ha aplicado nada.');
  }
}
