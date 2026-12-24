import 'server-only';

// Módulo Google Ads · transporte REST (ADS-17-TRANSPORT, 17 dic 2026). Parte de servidor.
//
//  - `createInjectedRestTransport`: adaptador REST para el contrato `ExecTransport`. Construye la petición exacta
//    (`rest.ts`), aplica las barreras (`gateMutate`) y la entrega a un EMISOR INYECTADO (pruebas). El emisor no recibe
//    host, cabeceras ni credenciales: con él no se puede llegar a Google. Traduce la respuesta con las funciones del
//    cliente oficial (`translateApiError`, `parseMutateResponse`). Idempotencia por clave, validación previa obligatoria
//    antes de un envío, y un envío con resultado dudoso nunca se repite solo.
//  - `createLiveRestTransport`: devuelve SIEMPRE un transporte «bloqueado». La conexión viva no está autorizada
//    (`LIVE_TRANSPORT_AUTHORIZED = false`) y, aunque lo estuviera, el cliente oficial no tiene hoy una vía para estas
//    operaciones (su escritura `runMutate` solo admite el paquete C con billete). Abrirla es decisión de Enric (riesgo
//    alto) y se haría en `lib/ads/client.ts`, no aquí.
//  - `readExecSnapshot`: foto de la cuenta para el motor, con GAQL v26 (`snapshot.ts`) y comprobación de pertenencia y
//    permisos. `liveSnapshotReader` lee con `runQuery` del cliente oficial (OAuth y cupo incluidos, sin ver secretos).
import { createHash } from 'node:crypto';
import type { AccountSnapshot, ExecActor, ExecCompat, ExecScope, ExecTransport, MutateRequest, MutateResult } from '@/lib/ads/execution/contract';
import { DEFAULT_EXEC_COMPAT, EXEC_API_VERSION, EXEC_TICKET_TTL_MINUTES, LIVE_TRANSPORT_AUTHORIZED } from '@/lib/ads/execution/contract';
import { isCustomerId, isNativeId } from '@/lib/ads/execution/operations';
import { AdsApiError, parseMutateResponse, runQuery, translateApiError, type AdsConnection } from '@/lib/ads/client';
import { execq, isExecSnapshotQueryKey, type ExecSnapshotQueryKey } from '@/lib/ads/queries';
import { buildMutateHttpRequest, checkResourceNames, gateMutate, scrubError, type MutateHttpRequest, type MutateHttpResponse } from '@/lib/ads/transport/rest';
import { budgetIdsFromCampaignRows, parseSnapshot, SNAPSHOT_GAQL, SNAPSHOT_MAX_CAMPAIGN_FILTER, SnapshotError, type SnapshotQuery, type SnapshotRows } from '@/lib/ads/transport/snapshot';

// Exhaustividad en tipos (ADS-17-TRANSQA): las claves de la foto (`snapshot.ts`) y las registradas en `queries.ts` son el
// MISMO conjunto. Si se añade una parte a la foto sin registrarla (o al revés), tsc falla aquí.
type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const SNAPSHOT_KEYS_REGISTERED: SameKeys<SnapshotQuery['key'], ExecSnapshotQueryKey> = true;
void SNAPSHOT_KEYS_REGISTERED;

// --- Transporte inyectado ------------------------------------------------------------------------------------------------

/** Emisor de prueba: recibe la petición REST sin host ni credenciales y devuelve estado y cuerpo. */
export type RestSender = (req: MutateHttpRequest) => Promise<MutateHttpResponse>;

export type InjectedTransportOptions = {
  scope: ExecScope;
  /** Quién actúa: lo fija el servidor tras su guard; nunca viene del navegador. */
  actor: ExecActor;
  sender: RestSender;
  compat?: ExecCompat;
  apiVersion?: string;
  now?: () => Date;
};

const hashOps = (customerId: string, ops: unknown): string => createHash('sha256').update(`${customerId}|${JSON.stringify(ops)}`).digest('hex');

const VALIDATION_TTL_MS = EXEC_TICKET_TTL_MINUTES * 60_000;

/** Copia del resultado: quien lo recibe no puede alterar el guardado para la repetición. */
const copyResult = (r: MutateResult): MutateResult => (r.ok ? { ok: true, resourceNames: [...r.resourceNames] } : { ok: false, error: r.error });

/** Traduce una respuesta HTTP del emisor al resultado del contrato, con el cliente oficial. */
export function interpretMutateResponse(customerId: string, res: MutateHttpResponse, expectedOps: number | null): MutateResult {
  if (!res || typeof res.status !== 'number') return { ok: false, error: 'Respuesta no válida de Google Ads.' };
  if (res.status < 200 || res.status >= 300) return { ok: false, error: scrubError(translateApiError(res.status, res.body).userMessage) };
  const names = parseMutateResponse((res.body ?? null) as Parameters<typeof parseMutateResponse>[0]).map((r) => r.resourceName);
  const wrong = checkResourceNames(customerId, names, expectedOps);
  return wrong ? { ok: false, error: wrong } : { ok: true, resourceNames: names };
}

/**
 * Transporte REST con emisor inyectado (kind «simulado»). Ligado a UN ámbito (organización, cliente, cuenta) y a UNA
 * persona. Cada instancia guarda en memoria sus validaciones y sus envíos por clave de idempotencia.
 */
export function createInjectedRestTransport(opts: InjectedTransportOptions): ExecTransport & { kind: 'simulado' } {
  const scope = Object.freeze({ ...opts.scope });
  const actor = Object.freeze({ ...opts.actor, permissions: Object.freeze({ ...opts.actor.permissions }) });
  const compat = opts.compat ?? DEFAULT_EXEC_COMPAT;
  const apiVersion = opts.apiVersion ?? EXEC_API_VERSION;
  const now = opts.now ?? (() => new Date());
  const validated = new Map<string, number>();
  const sent = new Map<string, { hash: string; result: MutateResult | null }>();

  return {
    kind: 'simulado',
    async mutate(req: MutateRequest): Promise<MutateResult> {
      const hash = hashOps(scope.customerId, req?.operations ?? null);
      const at = now().getTime();
      const validAt = validated.get(hash);
      const freshValidation = validAt !== undefined && at - validAt <= VALIDATION_TTL_MS;
      // Orden: 1) barreras completas (organización, cuenta, permiso, persona, lista blanca, versión, todo o nada);
      // 2) repetición por clave; 3) solo si es nuevo, validación previa vigente y envío. Una clave ya usada NUNCA llega al
      // emisor, por eso la repetición no exige (ni consume) otra validación: las demás barreras se aplican igual.
      const prev = req && !req.validateOnly && typeof req.idempotencyKey === 'string' ? sent.get(req.idempotencyKey) : undefined;
      const refused = gateMutate({ scope, actor, req, compat, apiVersion, injected: true, validatedBefore: prev ? true : freshValidation });
      if (refused) return { ok: false, error: `No se envía nada: ${refused}.` };

      if (!req.validateOnly) {
        if (prev && prev.hash !== hash) return { ok: false, error: 'No se envía nada: esa clave de idempotencia ya se usó para otros cambios.' };
        if (prev && !prev.result) return { ok: false, error: 'No se envía nada: ese envío ya está en curso.' };
        if (prev?.result) return copyResult(prev.result); // repetido: mismo resultado, sin volver a enviar
        sent.set(req.idempotencyKey, { hash, result: null }); // reservado ANTES de enviar (síncrono: sin carreras)
      }

      let http: MutateHttpRequest;
      try {
        http = buildMutateHttpRequest(req, apiVersion);
      } catch {
        if (!req.validateOnly) sent.delete(req.idempotencyKey); // solo la reserva recién hecha
        return { ok: false, error: 'No se envía nada: la petición no tiene la forma admitida.' };
      }

      let result: MutateResult;
      try {
        result = interpretMutateResponse(scope.customerId, await opts.sender(http), req.validateOnly ? null : req.operations.length);
      } catch (e) {
        // Sin detalle técnico hacia fuera. Si era un envío, no se sabe si se aplicó: no se repite con esta clave.
        const why = e instanceof AdsApiError ? scrubError(e.userMessage) : 'no se pudo contactar con Google Ads';
        result = { ok: false, error: req.validateOnly ? `La validación no se completó: ${why}.` : `No se sabe si el cambio se aplicó (${why}): compruébalo en Google Ads antes de repetir.` };
      }

      if (req.validateOnly) {
        if (result.ok) validated.set(hash, at);
        else validated.delete(hash);
      } else {
        sent.set(req.idempotencyKey, { hash, result: copyResult(result) });
        validated.delete(hash); // una validación sirve para un solo envío
      }
      return copyResult(result);
    }
  };
}

// --- Transporte vivo (bloqueado) -----------------------------------------------------------------------------------------

/**
 * Transporte vivo. Hoy SIEMPRE bloqueado: no hay autorización (`LIVE_TRANSPORT_AUTHORIZED = false`) ni vía en el cliente
 * oficial para estas operaciones. No acepta conexión ni emisor a propósito: no hay nada que invocar.
 */
export function createLiveRestTransport(): ExecTransport & { kind: 'bloqueado' } {
  const why = LIVE_TRANSPORT_AUTHORIZED
    ? 'el cliente oficial de Google Ads todavía no tiene una vía de escritura para estas operaciones'
    : 'la conexión viva con Google Ads no está autorizada';
  return {
    kind: 'bloqueado',
    async mutate(): Promise<MutateResult> {
      return { ok: false, error: `No se envía nada: ${why}. Hazlo a mano con los pasos de la vista previa.` };
    }
  };
}

// --- Foto de la cuenta ---------------------------------------------------------------------------------------------------

/** Lector de la foto: ejecuta una consulta GAQL y devuelve las filas tal cual (JSON de REST). */
export type SnapshotReader = { live: boolean; run(query: SnapshotQuery): Promise<Record<string, unknown>[]> };

/** Cuenta tal como la cargó el servidor de `ads_accounts` (sin token ni datos de la conexión). */
export type OwnedAccount = { id: string; tenantId: string; clientId: string | null; customerId: string; simulated: boolean; tracked: boolean };

export type SnapshotReadResult = { ok: true; snapshot: AccountSnapshot } | { ok: false; code: SnapshotError['code'] | 'permiso' | 'lectura'; error: string };

/** ¿Puede ESTA persona leer la foto de ESTA cuenta para preparar cambios? Motivo o null. Puro. */
export function checkSnapshotAccess(actor: ExecActor, scope: ExecScope, account: OwnedAccount | null): string | null {
  if (actor.tenantId !== scope.tenantId) return 'quien actúa es de otra organización';
  if (!actor.permissions.edit) return 'falta permiso de edición';
  if (!account) return 'la cuenta no existe';
  if (account.tenantId !== scope.tenantId || account.id !== scope.accountId) return 'la cuenta no es de esta organización';
  if (!account.clientId || account.clientId !== scope.clientId) return 'la cuenta no está vinculada a este cliente';
  if (account.customerId !== scope.customerId || !isCustomerId(scope.customerId)) return 'el id de Google Ads no coincide con la cuenta';
  if (!account.tracked) return 'la cuenta no se sigue';
  return null;
}

/**
 * Lee la foto de la cuenta para el motor. Comprueba permiso y pertenencia ANTES de leer y otra vez en cada fila. Una
 * cuenta simulada nunca da una foto «en vivo». `campaignIds` acota la foto a esas campañas.
 */
export async function readExecSnapshot(input: { actor: ExecActor; scope: ExecScope; account: OwnedAccount | null; reader: SnapshotReader; now: Date; campaignIds?: string[] }): Promise<SnapshotReadResult> {
  const denied = checkSnapshotAccess(input.actor, input.scope, input.account);
  if (denied) return { ok: false, code: 'permiso', error: `No se lee la cuenta: ${denied}.` };
  const filter = input.campaignIds;
  if (filter && (!filter.length || filter.length > SNAPSHOT_MAX_CAMPAIGN_FILTER || !filter.every(isNativeId))) return { ok: false, code: 'dato_invalido', error: 'Lista de campañas no válida.' };
  const live = input.reader.live && !input.account!.simulated;
  try {
    const run = (q: SnapshotQuery) => input.reader.run(q);
    const customer = await run(SNAPSHOT_GAQL.customer());
    const campaigns = await run(SNAPSHOT_GAQL.campaigns(filter));
    const budgetIds = budgetIdsFromCampaignRows(input.scope.customerId, campaigns);
    const budgets = budgetIds.length ? await readInChunks(budgetIds, (ids) => run(SNAPSHOT_GAQL.budgets(ids))) : [];
    const rows: SnapshotRows = {
      customer,
      campaigns,
      budgets,
      criteria: await run(SNAPSHOT_GAQL.criteria(filter)),
      adGroups: await run(SNAPSHOT_GAQL.adGroups(filter)),
      conversionActions: await run(SNAPSHOT_GAQL.conversionActions())
    };
    return { ok: true, snapshot: parseSnapshot(input.scope, rows, { now: input.now, live }) };
  } catch (e) {
    if (e instanceof SnapshotError) return { ok: false, code: e.code, error: e.message };
    if (e instanceof AdsApiError) return { ok: false, code: 'lectura', error: scrubError(e.userMessage) };
    return { ok: false, code: 'lectura', error: 'No se pudo leer la cuenta de Google Ads.' };
  }
}

async function readInChunks(ids: string[], read: (chunk: string[]) => Promise<Record<string, unknown>[]>): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < ids.length; i += SNAPSHOT_MAX_CAMPAIGN_FILTER) out.push(...(await read(ids.slice(i, i + SNAPSHOT_MAX_CAMPAIGN_FILTER))));
  return out;
}

/**
 * Lector en vivo con el cliente oficial (`runQuery`: OAuth o cuenta de servicio, rutas de acceso y cupo, sin exponer
 * secretos). Cada consulta cuenta en el cupo como lectura previa a una escritura. Con la conexión simulada no hay foto
 * en vivo (el simulador no conoce estas consultas): se rechaza en vez de inventarla.
 */
export function liveSnapshotReader(conn: AdsConnection, scope: ExecScope, opts: { signal?: AbortSignal; now?: Date } = {}): SnapshotReader {
  return {
    live: conn.mode !== 'sim',
    async run(q: SnapshotQuery) {
      if (conn.tenantId !== scope.tenantId) throw new AdsApiError('bloqueada', 'La conexión de Google Ads es de otra organización.');
      if (conn.mode === 'sim') throw new AdsApiError('bloqueada', 'Con la conexión simulada no hay foto en vivo de la cuenta.');
      // Clave registrada en queries.ts (`ExecSnapshotQueryKey`), sin cast. Solo un SELECT de una clave conocida: lo demás
      // se rechaza ANTES de gastar cupo. Es una lectura (`searchStream`): cuenta en el cupo como lectura previa a una
      // escritura, igual que las `write_*`.
      let query: ReturnType<typeof execq>;
      try {
        if (!q || !isExecSnapshotQueryKey(q.key)) throw new Error('clave');
        query = execq(q.key, q.gaql);
      } catch {
        throw new AdsApiError('consulta', 'Consulta de la foto no reconocida.');
      }
      // `person`: la foto se lee para un cambio de una persona (`checkSnapshotAccess`); no la frena el cortacircuitos del cupo.
      return runQuery(conn, scope.customerId, query, { kind: 'escritura', person: true, signal: opts.signal, now: opts.now });
    }
  };
}
