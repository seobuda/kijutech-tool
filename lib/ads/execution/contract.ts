// Módulo Google Ads · motor de ejecución (ADS-17-EXEC, 17 dic 2026). CONTRATO de integración.
//
// Solo tipos y constantes, sin dependencias de servidor ni de Node: la pantalla puede importar de aquí (y de
// `@/lib/ads/execution/view`) sin arrastrar nada al navegador. El motor vive en `engine.ts`; las confirmaciones en
// `confirm.ts`; el adaptador (con transporte inyectable y BLOQUEADO por defecto) en `adapter.ts`.
//
// Nada de aquí habla con Google ni con la base de datos. La herramienta sigue sin escribir en Google Ads fuera de la vía
// acotada del paquete C (`lib/ads/write-rules.ts`): este motor prepara, valida y simula; la conexión viva NO está
// autorizada (`LIVE_TRANSPORT_AUTHORIZED = false`). Los nombres de campos de la API v26 están SIN VERIFICAR con una cuenta
// real: por eso, por defecto, todo sale en modo «manual» (pasos para hacerlo a mano) hasta que una forma de operación
// figure como verificada en la compatibilidad que se pasa al motor.

// --- Técnicas y riesgo --------------------------------------------------------------------------------------------------

/** Técnicas de `docs/ads/OPTIMIZACION-PPC.md` que el motor sabe previsualizar. */
export const EXEC_TECHNIQUES = ['T01', 'T03', 'T05', 'T13', 'T13bis', 'T15', 'T16', 'T18', 'T34', 'T35', 'T36', 'T37', 'T43', 'T47'] as const;
export type ExecTechnique = (typeof EXEC_TECHNIQUES)[number];

/** Riesgo con la definición de `docs/ads/INVESTIGACION-GOOGLE-ADS.md` §3 (R0 aviso … R3 aprendizaje, RC cliente). */
export type ExecRisk = 'R0' | 'R1' | 'R2' | 'R3' | 'RC';

/** Versión de la API para la que se generan las operaciones. */
export const EXEC_API_VERSION = 'v26';

// --- Formas de operación (para la compatibilidad) ------------------------------------------------------------------------

/**
 * Cada forma de operación que el motor sabe generar. Solo las que figuren como verificadas en `ExecCompat` pueden salir en
 * modo «api»; las demás se degradan a «manual».
 */
export const OPERATION_SHAPES = [
  'presupuesto.importe',
  'grupo.cpc',
  'campana.redes',
  'campana.tipo_geo',
  'campana.objetivo_cpa',
  'criterio.zona.crear',
  'criterio.zona.quitar',
  'criterio.dispositivo.ajuste',
  'criterio.horario.crear',
  'criterio.horario.quitar',
  'conversion.principal',
  'exclusion_datos.crear'
] as const;
export type OperationShape = (typeof OPERATION_SHAPES)[number];

export type ExecCompat = {
  /** Versión de la API contra la que se comprobaron las formas. Distinta de `EXEC_API_VERSION` = nada verificado. */
  apiVersion: string;
  /** Formas comprobadas contra la API (p. ej. con `validateOnly` en una cuenta de prueba). Por defecto, ninguna. */
  verifiedShapes: readonly OperationShape[];
};

/** Por defecto nada está verificado: todo se degrada a manual. */
export const DEFAULT_EXEC_COMPAT: ExecCompat = { apiVersion: EXEC_API_VERSION, verifiedShapes: [] };

// --- Ámbito (aislamiento) -------------------------------------------------------------------------------------------------

/** A quién pertenece el cambio. Todo plan, billete y resultado va atado a este ámbito completo. */
export type ExecScope = {
  tenantId: string;
  clientId: string;
  /** Id interno de la cuenta (ads_accounts.id). */
  accountId: string;
  /** Id de cliente de Google Ads, 10 dígitos sin guiones. */
  customerId: string;
};

// --- Foto de la cuenta (el «antes») ---------------------------------------------------------------------------------------

export type DeviceKind = 'MOBILE' | 'DESKTOP' | 'TABLET' | 'CONNECTED_TV';
export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
export const DAYS_OF_WEEK: readonly DayOfWeek[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
export type GeoTargetType = 'PRESENCE' | 'PRESENCE_OR_INTEREST';

/** Franja de programación: horas enteras [startHour, endHour) en el huso de la cuenta. `bidModifier` null = sin ajuste. */
export type ScheduleSlot = { day: DayOfWeek; startHour: number; endHour: number; bidModifier: number | null };

export type SnapCampaign = {
  id: string;
  name: string;
  status: 'ENABLED' | 'PAUSED' | 'REMOVED';
  channelType: string;
  /** Tipo de estrategia (MANUAL_CPC, MAXIMIZE_CONVERSIONS, TARGET_CPA, MAXIMIZE_CLICKS…). */
  biddingStrategyType: string;
  /** Estrategia de cartera compartida: cambiarla afecta a otras campañas. */
  portfolioStrategy: boolean;
  budgetId: string | null;
  networks: { googleSearch: boolean; searchPartners: boolean; display: boolean };
  geoTargetType: GeoTargetType | null;
  /** Objetivo de CPA en moneda de la cuenta (no micros). null = sin objetivo. */
  targetCpa: number | null;
  locations: { criterionId: string; geoTargetConstantId: string }[];
  devices: { criterionId: string; device: DeviceKind; bidModifier: number | null }[];
  schedule: (ScheduleSlot & { criterionId: string })[];
  /** Manos quietas (PUJ-06): no se toca hasta esta fecha ISO salvo para volver atrás. */
  lockedUntil?: string | null;
};

export type SnapBudget = { id: string; amount: number; shared: boolean; campaignIds: string[] };
export type SnapAdGroup = { id: string; campaignId: string; name: string; status: 'ENABLED' | 'PAUSED' | 'REMOVED'; cpcBid: number | null };
export type SnapConversionAction = { id: string; name: string; primaryForGoal: boolean; status: 'ENABLED' | 'REMOVED' | 'HIDDEN' };

/** Foto de la cuenta en el momento de preparar. Se lee con las consultas de lectura que ya existen; el motor no lee. */
export type AccountSnapshot = {
  customerId: string;
  currency: string;
  /** Cuándo se leyó (ISO). Una foto vieja degrada a manual. */
  capturedAt: string;
  /** true = foto leída en vivo de la API; false = reconstruida de lo guardado (no basta para el modo «api»). */
  live: boolean;
  campaigns: SnapCampaign[];
  budgets: SnapBudget[];
  adGroups: SnapAdGroup[];
  conversionActions: SnapConversionAction[];
};

// --- Cambios pedidos ------------------------------------------------------------------------------------------------------

export type DesiredChange =
  | { kind: 'presupuesto'; budgetId: string; amount: number }
  | { kind: 'cpc_grupo'; adGroupId: string; cpcBid: number }
  | { kind: 'redes'; campaignId: string; searchPartners?: boolean; display?: boolean }
  | { kind: 'dispositivo'; campaignId: string; device: DeviceKind; bidModifier: number | null }
  | { kind: 'tipo_geo'; campaignId: string; geoTargetType: GeoTargetType }
  | { kind: 'zonas'; campaignId: string; add: string[]; remove: string[] }
  | { kind: 'horario'; campaignId: string; slots: ScheduleSlot[] }
  | { kind: 'objetivo_cpa'; campaignId: string; targetCpa: number }
  | { kind: 'conversion_principal'; conversionActionId: string; primaryForGoal: boolean }
  | { kind: 'exclusion_datos'; campaignIds: string[]; startDateTime: string; endDateTime: string }
  | { kind: 'automatismo'; campaignId: string | null; item: 'autoaplicadas' | 'ai_max' | 'textos_automaticos'; enabled: boolean }
  | { kind: 'revision'; campaignId: string | null; note: string };

export type ChangeKind = DesiredChange['kind'];

/** Para qué se prepara: aplicar un cambio o volver atrás uno anterior (sin límite de paso, con confirmación). */
export type ExecPurpose = 'aplicar' | 'revertir';

/** Límites del acuerdo del cliente (los de `ClientAdsLimits`), ya leídos por quien llama. */
export type ExecLimits = {
  agreed: boolean;
  /** Presupuesto mensual máximo acordado, en moneda de la cuenta. */
  monthlyBudgetMax: number | null;
  /** CPL máximo acordado. */
  cplMax: number | null;
};

export type PreviewInput = {
  scope: ExecScope;
  technique: ExecTechnique;
  purpose?: ExecPurpose;
  changes: DesiredChange[];
  snapshot: AccountSnapshot;
  limits: ExecLimits;
  compat?: ExecCompat;
  now: Date;
};

// --- Resultado de la previsualización ------------------------------------------------------------------------------------

/**
 * api: se puede ejecutar por el adaptador tras confirmación humana (hoy, solo con transporte simulado).
 * manual: la persona lo hace en Google Ads con los pasos (no verificable, de riesgo alto o fuera de lo admitido).
 * bloqueado: una barrera lo impide también a mano (límite, manos quietas, entidad de otra cuenta…).
 * sin_cambios: lo pedido ya es lo que hay.
 */
export type ExecMode = 'api' | 'manual' | 'bloqueado' | 'sin_cambios';

export type IssueSeverity = 'error' | 'manual' | 'aviso';
export type ExecIssue = { code: string; severity: IssueSeverity; message: string };

/** Una fila del antes/después. Los valores van ya en texto para pintarlos. */
export type DiffRow = {
  entity: 'presupuesto' | 'campana' | 'grupo' | 'conversion' | 'cuenta';
  entityId: string;
  entityName: string;
  field: string;
  fieldLabel: string;
  before: string;
  after: string;
  /** Variación relativa en % cuando es numérica (redondeada a un decimal). */
  deltaPct: number | null;
};

export type MutateOperation = Record<string, unknown>;

export type GeneratedOperation = { shape: OperationShape; operation: MutateOperation };

export type RevertPlan =
  /** Volver atrás con otra previsualización: estos cambios devuelven el «antes». */
  | { kind: 'cambios'; technique: ExecTechnique; changes: DesiredChange[]; note: string }
  | { kind: 'manual'; steps: string[]; note: string }
  | { kind: 'no_reversible'; note: string };

export type ExecutionPreview = {
  /** Huella de lo previsualizado (ámbito, técnica, operaciones y foto): el billete solo vale para ESTA vista previa. */
  previewHash: string;
  /** Huella de las operaciones exactas. */
  opsHash: string;
  scope: ExecScope;
  technique: ExecTechnique;
  purpose: ExecPurpose;
  risk: ExecRisk;
  mode: ExecMode;
  /** Motivos del modo, en castellano, para la persona. */
  reasons: string[];
  issues: ExecIssue[];
  diffs: DiffRow[];
  operations: GeneratedOperation[];
  manualSteps: string[];
  revert: RevertPlan;
  /** Copia de la programación anterior por campaña (T13, T15): se conserva antes de cambiarla. */
  previousSchedules: { campaignId: string; campaignName: string; slots: ScheduleSlot[] }[];
  /** Valores de la foto que tocan los cambios: lo que se vuelve a comparar antes de ejecutar (deriva). */
  touched: { key: string; value: string }[];
  snapshotAt: string;
  preparedAt: string;
};

// --- Confirmación e idempotencia -----------------------------------------------------------------------------------------

/** Quién actúa. Lo fija el servidor tras su guard (`lib/auth/permissions.ts`); nunca viene del navegador. */
export type ExecActor = {
  kind: 'humano' | 'ia' | 'sistema';
  userId: number;
  tenantId: string;
  permissions: { edit: boolean; admin: boolean };
};

export type ConfirmationTicket = {
  id: string;
  tenantId: string;
  clientId: string;
  accountId: string;
  customerId: string;
  previewHash: string;
  opsHash: string;
  idempotencyKey: string;
  userId: number;
  createdAt: string;
  expiresAt: string;
  status: 'pendiente' | 'gastado';
};

/** Minutos que vale un billete (igual que el plan del paquete C). */
export const EXEC_TICKET_TTL_MINUTES = 10;
/** Edad máxima de la vista previa al confirmar. */
export const EXEC_PREVIEW_MAX_AGE_MINUTES = 15;
/** Edad máxima de la foto para el modo «api». */
export const EXEC_SNAPSHOT_MAX_AGE_MINUTES = 30;

// --- Transporte y resultado ---------------------------------------------------------------------------------------------

export type TransportKind = 'bloqueado' | 'simulado' | 'vivo';

/** La conexión viva no está autorizada: cambiarlo exige decisión expresa de Enric (riesgo alto). */
export const LIVE_TRANSPORT_AUTHORIZED = false;

export type MutateRequest = {
  customerId: string;
  operations: MutateOperation[];
  validateOnly: boolean;
  partialFailure: false;
  idempotencyKey: string;
};

export type MutateResult = { ok: true; resourceNames: string[] } | { ok: false; error: string };

export type ExecTransport = { kind: TransportKind; mutate(req: MutateRequest): Promise<MutateResult> };

export type ExecutionStatus = 'ejecutado' | 'validado' | 'bloqueado' | 'rechazado' | 'error' | 'repetido';

export type ExecutionResult = {
  status: ExecutionStatus;
  message: string;
  idempotencyKey: string | null;
  opsHash: string;
  resourceNames: string[];
  executedAt: string | null;
  transport: TransportKind | null;
  revert: RevertPlan;
};

// --- Vista para la pantalla (sin ids internos, sin secretos ni datos personales) -------------------------------------

export type PreviewView = {
  ref: string;
  technique: ExecTechnique;
  title: string;
  risk: ExecRisk;
  mode: ExecMode;
  modeLabel: string;
  reasons: string[];
  issues: { severity: IssueSeverity; message: string }[];
  diffs: { entityName: string; fieldLabel: string; before: string; after: string; deltaPct: number | null }[];
  manualSteps: string[];
  revert: { kind: RevertPlan['kind']; text: string };
  previousSchedules: { campaignName: string; slots: string[] }[];
  operationsCount: number;
  canConfirm: boolean;
  preparedAt: string;
};

export type ExecutionView = { status: ExecutionStatus; statusLabel: string; message: string; executedAt: string | null; revert: { kind: RevertPlan['kind']; text: string } };
