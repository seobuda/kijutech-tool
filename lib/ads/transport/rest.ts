// Módulo Google Ads · transporte REST (ADS-17-TRANSPORT, 17 dic 2026). Reglas puras del adaptador.
//
// Traduce un `MutateRequest` del contrato (`lib/ads/execution/contract.ts`) a la petición REST de mutación agrupada de la
// API v26 (ruta relativa y cuerpo JSON) y decide si se puede emitir. NO lleva el host, ni cabeceras, ni credenciales:
// eso solo existe dentro de `lib/ads/client.ts` (barreras de arquitectura). Por eso el emisor que recibe esta petición
// no puede, por sí solo, llegar a Google.
//
// Reglas de emisión (las aplica `server.ts`):
//  - validateOnly: operaciones de la lista blanca del motor (`checkExecOperations`), de ESTA cuenta y nada más.
//  - envío real (validateOnly = false): además, todas las formas verificadas para v26, una validación previa con éxito
//    de exactamente las mismas operaciones, una persona con permiso de edición y un transporte inyectado de prueba.
//    La conexión viva no está autorizada (`LIVE_TRANSPORT_AUTHORIZED = false`) y aquí no hay forma de saltárselo.
import type { ExecActor, ExecCompat, ExecScope, MutateOperation, MutateRequest, OperationShape } from '@/lib/ads/execution/contract';
import { EXEC_API_VERSION } from '@/lib/ads/execution/contract';
import { checkExecOperations, isCustomerId, shapeOf } from '@/lib/ads/execution/operations';

export type MutateHttpBody = { mutateOperations: MutateOperation[]; partialFailure: false; validateOnly: boolean };
/** Petición REST sin host ni cabeceras: `POST /v26/customers/<id>/googleAds:mutate` con su cuerpo. */
export type MutateHttpRequest = { method: 'POST'; path: string; body: MutateHttpBody };
/** Respuesta cruda del emisor (estado HTTP y cuerpo JSON ya leído). */
export type MutateHttpResponse = { status: number; body: unknown };

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:_.-]{8,200}$/;

/** Construye la petición REST exacta (sin enviarla). Lanza si la petición no es de la forma admitida. */
export function buildMutateHttpRequest(req: MutateRequest, apiVersion: string = EXEC_API_VERSION): MutateHttpRequest {
  if (!/^v\d{2}$/.test(apiVersion)) throw new Error('Versión de la API no válida');
  if (!isCustomerId(req.customerId)) throw new Error('Cuenta no válida');
  return {
    method: 'POST',
    path: `/${apiVersion}/customers/${req.customerId}/googleAds:mutate`,
    body: { mutateOperations: req.operations, partialFailure: false, validateOnly: req.validateOnly === true }
  };
}

/** Formas que necesitaría verificar una lista de operaciones. Quitar un criterio puede ser zona u horario: pide ambas. */
export function requiredShapes(customerId: string, ops: MutateOperation[]): OperationShape[] {
  const out = new Set<OperationShape>();
  for (const op of ops) {
    const r = shapeOf(customerId, op);
    if ('error' in r) continue;
    if (r.shape === 'criterio.zona.quitar') {
      out.add('criterio.zona.quitar');
      out.add('criterio.horario.quitar');
    } else out.add(r.shape);
  }
  return [...out];
}

export type GateInput = {
  scope: ExecScope;
  actor: ExecActor;
  req: MutateRequest;
  compat: ExecCompat;
  apiVersion: string;
  /** ¿El transporte es de prueba (emisor inyectado)? El envío real solo se admite así. */
  injected: boolean;
  /** ¿Se validó antes con éxito exactamente esta lista de operaciones (y sigue vigente)? */
  validatedBefore: boolean;
};

/** Motivo por el que NO se puede emitir, o null si se puede. Puro y sin efectos. */
export function gateMutate(g: GateInput): string | null {
  const { scope, actor, req } = g;
  if (!req || typeof req !== 'object') return 'petición no válida';
  if (!isCustomerId(scope.customerId) || req.customerId !== scope.customerId) return 'la petición es de otra cuenta';
  if (actor.tenantId !== scope.tenantId) return 'quien actúa es de otra organización';
  if (!actor.permissions.edit) return 'falta permiso de edición';
  if (req.partialFailure !== false) return 'solo se admite todo o nada (sin fallo parcial)';
  if (typeof req.validateOnly !== 'boolean') return 'falta indicar si es solo validación';
  if (typeof req.idempotencyKey !== 'string' || !IDEMPOTENCY_KEY_RE.test(req.idempotencyKey)) return 'falta una clave de idempotencia válida';
  if (g.apiVersion !== EXEC_API_VERSION) return `las operaciones se generan para ${EXEC_API_VERSION}`;
  const refused = checkExecOperations(scope.customerId, req.operations);
  if (refused) return `operación no admitida: ${refused}`;
  if (req.validateOnly) return null;
  // Envío real: solo una persona, con transporte de prueba, formas verificadas y validación previa idéntica.
  if (actor.kind !== 'humano') return 'solo una persona puede confirmar un envío';
  if (!g.injected) return 'el envío real solo se admite con un transporte de prueba inyectado';
  if (g.compat.apiVersion !== EXEC_API_VERSION) return 'la compatibilidad no es de esta versión de la API';
  const missing = requiredShapes(scope.customerId, req.operations).filter((s) => !g.compat.verifiedShapes.includes(s));
  if (missing.length) return `formas sin verificar: ${missing.join(', ')}`;
  if (!g.validatedBefore) return 'antes hay que validar (validateOnly) exactamente estas operaciones';
  return null;
}

/** Quita direcciones de correo y números largos de un texto de error antes de devolverlo (nada personal a la pantalla). */
export function scrubError(msg: string): string {
  return String(msg ?? '')
    .replace(/[^\s@«»"']+@[^\s@«»"']+/g, '[correo]')
    .replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (/^\d{10}$/.test(m) ? m : '[número]'))
    .slice(0, 500);
}

/** Comprueba los recursos devueltos: uno por operación al enviar, todos de ESTA cuenta. */
export function checkResourceNames(customerId: string, names: string[], expected: number | null): string | null {
  if (expected !== null && names.length !== expected) return 'Google no ha confirmado todas las operaciones: comprueba en Google Ads antes de repetir.';
  if (names.some((n) => !n.startsWith(`customers/${customerId}/`))) return 'Google ha devuelto recursos de otra cuenta: comprueba en Google Ads antes de repetir.';
  return null;
}
