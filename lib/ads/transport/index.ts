// Módulo Google Ads · transporte REST del motor de ejecución — CONTRATO DE INTEGRACIÓN (ADS-17-TRANSPORT, 17 dic 2026).
//
// Este índice solo exporta reglas puras y tipos (sin red, sin base de datos, sin secretos). Las piezas de servidor van en
// `@/lib/ads/transport/server` (server-only).
//
// ── Para quien conecte el motor (`lib/ads/execution`) ───────────────────────────────────────────────────────────────
//   createInjectedRestTransport({ scope, actor, sender, compat?, now? })  → ExecTransport kind «simulado»
//       Solo pruebas. `sender` recibe { method, path, body } SIN host ni credenciales. Orden obligatorio:
//       1) mutate({ …, validateOnly: true })  → valida operaciones de la lista blanca del motor, de ESA cuenta;
//       2) mutate({ …, validateOnly: false }) → solo si las mismas operaciones se validaron con éxito hace ≤ 10 min,
//          todas sus formas están verificadas para v26 en `compat`, y `actor` es una persona con permiso de edición.
//       Misma clave de idempotencia y mismas operaciones → devuelve el resultado anterior sin reenviar. Un envío con
//       resultado dudoso (red) no se repite solo con esa clave.
//   createLiveRestTransport()  → ExecTransport kind «bloqueado» SIEMPRE (LIVE_TRANSPORT_AUTHORIZED = false).
//   readExecSnapshot({ actor, scope, account, reader, now, campaignIds? }) → { ok, snapshot } | { ok: false, code, error }
//       `account` = fila de ads_accounts cargada por el servidor. Comprueba organización, cliente, cuenta, permiso de
//       edición y que la cuenta se sigue; y en cada fila que el recurso sea de esa cuenta. Un dato ausente o raro hace
//       fallar la foto (no se inventa). Cuenta simulada o lector simulado → `live: false` (el motor degrada a manual).
//   liveSnapshotReader(conn, scope) → lector con `runQuery` del cliente oficial (6-7 consultas, cupo «escritura»).
//
// Qué NO devuelve nunca: tokens, cabeceras, correos ni teléfonos (los mensajes de error pasan por `scrubError`).
// Sin verificar con una cuenta real: los nombres de campos GAQL v26 y si REST omite booleanos que valen false.
export {
  buildMutateHttpRequest,
  checkResourceNames,
  gateMutate,
  IDEMPOTENCY_KEY_RE,
  requiredShapes,
  scrubError,
  type GateInput,
  type MutateHttpBody,
  type MutateHttpRequest,
  type MutateHttpResponse
} from '@/lib/ads/transport/rest';
export {
  budgetIdsFromCampaignRows,
  parseCustomer,
  parseSnapshot,
  SNAPSHOT_API_VERSION,
  SNAPSHOT_GAQL,
  SNAPSHOT_MAX_CAMPAIGN_FILTER,
  SNAPSHOT_MAX_ROWS,
  SNAPSHOT_PARTS,
  SnapshotError,
  type ParsedCustomer,
  type SnapshotPart,
  type SnapshotQuery,
  type SnapshotRows
} from '@/lib/ads/transport/snapshot';
export type { InjectedTransportOptions, OwnedAccount, RestSender, SnapshotReader, SnapshotReadResult } from '@/lib/ads/transport/server';
