// Módulo Google Ads · ensayo de cambios en Planificación (ADS-17-EXECUI, 17 dic 2026). CONTRATO de integración.
//
// Solo tipos y constantes, sin dependencias de servidor: la pantalla (componente de cliente) importa de aquí y de
// `@/lib/ads/preview/actions`. Nada más de esta carpeta debe llegar al navegador (el motor usa `node:crypto`).
//
// Qué NO sale nunca hacia el navegador: id de organización, id de cliente, id de cliente de Google Ads (customerId), ids
// nativos de campañas, presupuestos o grupos, las operaciones de la API ni las huellas. Cada elemento lleva una referencia
// opaca («C1», «G2», «P3») que solo vale para la foto de ESA cuenta, rehecha en el servidor en cada ensayo.
//
// El ensayo no escribe nada en ningún sitio ni habla con Google: corre el motor de vista previa
// (`lib/ads/execution/engine.ts`) sobre una foto leída de lo guardado (`live: false`), así que como mucho sale «hazlo a
// mano». No hay botón de aplicar: confirmar y ejecutar siguen fuera de esta pantalla.
import type { ExecMode, ExecRisk, ExecTechnique, IssueSeverity, RevertPlan } from '@/lib/ads/execution/contract';

/** real: la foto de la cuenta (lo guardado). ejemplo: datos ficticios, nunca mezclados con los reales. */
export type RehearsalSource = 'real' | 'ejemplo';

/** Técnicas que la pantalla sabe ensayar con formulario. Las demás del motor salen como «solo a mano». */
export const REHEARSAL_TECHNIQUES = ['T13', 'T15', 'T16', 'T47', 'T43', 'T18', 'T35', 'T36', 'T37'] as const;
export type RehearsalTechnique = (typeof REHEARSAL_TECHNIQUES)[number];

/** Qué campo del formulario pide cada técnica. */
export const TECHNIQUE_FORM: Record<RehearsalTechnique, 'horario' | 'presupuesto' | 'objetivo_cpa' | 'cpc_grupo' | 'redes' | 'dispositivo' | 'tipo_geo'> = {
  T13: 'horario',
  T15: 'horario',
  T16: 'presupuesto',
  T47: 'presupuesto',
  T43: 'objetivo_cpa',
  T18: 'cpc_grupo',
  T35: 'redes',
  T36: 'dispositivo',
  T37: 'tipo_geo'
};

/** Etiqueta corta de cada técnica en el selector (la lectora es experta en PPC). */
export const TECHNIQUE_SHORT: Record<RehearsalTechnique, string> = {
  T13: 'Horario: madrugada',
  T15: 'Horario',
  T16: 'Mover presupuesto',
  T47: 'Escalar o reducir presupuesto',
  T43: 'Objetivo de CPA',
  T18: 'CPC máximo del grupo',
  T35: 'Redes',
  T36: 'Ajuste por dispositivo',
  T37: 'Presencia o interés'
};

/**
 * Propuesta de la revisión (capacidad) → técnicas que se pueden ensayar. Lo que no está aquí no tiene ensayo y se
 * resuelve en la propia fila de la revisión.
 */
export const TECHNIQUES_FOR_CAPABILITY: Record<string, readonly RehearsalTechnique[]> = {
  'PUJ-07': ['T15', 'T13', 'T36'],
  'PUJ-10': ['T18'],
  'PUJ-04': ['T43'],
  'PUJ-02': ['T43'],
  'PUJ-05': ['T16'],
  'CUO-02': ['T16', 'T47'],
  'ESC-04': ['T47'],
  'PLAN-02': ['T47'],
  'PLAN-03': ['T47'],
  'ESC-06': ['T37']
};

/** Técnicas que necesitan datos que hoy no se guardan de la cuenta real (redes, zona, dispositivos, CPC por grupo). */
export const REAL_UNSUPPORTED: Record<string, string> = {
  T18: 'el CPC de cada grupo no se guarda',
  T35: 'las redes de la campaña no se guardan',
  T36: 'los ajustes por dispositivo no se guardan',
  T37: 'el tipo de zona no se guarda'
};

export type DayPreset = 'todos' | 'laborables' | 'finde';
export const DAY_PRESET_LABEL: Record<DayPreset, string> = { todos: 'Todos los días', laborables: 'Lunes a viernes', finde: 'Fin de semana' };

export type RehearsalCampaign = {
  ref: string;
  name: string;
  /** Activa, en pausa. */
  statusLabel: string;
  /** Estrategia legible (Maximizar conversiones, CPA objetivo, CPC manual…). */
  biddingLabel: string;
  smartBidding: boolean;
  portfolio: boolean;
  /** Presupuesto diario, si se conoce y no es compartido raro. */
  budget: number | null;
  budgetShared: boolean;
  targetCpa: number | null;
  /** Programación actual en texto («lunes 09-19 h, …») o «todo el día». */
  scheduleText: string;
  /** Manos quietas hasta (AAAA-MM-DD) o null. */
  lockedUntil: string | null;
  /** Solo ejemplo: valores para prerrellenar el formulario. */
  networks?: { searchPartners: boolean; display: boolean };
  geoTargetType?: 'PRESENCE' | 'PRESENCE_OR_INTEREST' | null;
};

export type RehearsalAdGroup = { ref: string; campaignRef: string; name: string; cpc: number | null };

export type RehearsalProposal = {
  ref: string;
  title: string;
  capLabel: string;
  /** Riesgo de la revisión (R0…R3, RC). */
  risk: string;
  techniques: RehearsalTechnique[];
  campaignRefs: string[];
  /** Evidencia de la revisión (líneas ya visibles en la propia fila), recortada. */
  evidence: string[];
};

/** Lo que recibe la pantalla al pintarse. Serializable tal cual. */
export type RehearsalBundle = {
  checks?: import('@/lib/ads/plan-views').PlanView['checks'];
  source: RehearsalSource;
  /** La cuenta es simulada (no es un cliente real), aunque la fuente sea «real». */
  simulatedAccount: boolean;
  currency: string;
  snapshotAt: string;
  campaigns: RehearsalCampaign[];
  adGroups: RehearsalAdGroup[];
  proposals: RehearsalProposal[];
  /** Técnicas disponibles con estos datos; el resto se degrada a manual con su motivo. */
  techniques: RehearsalTechnique[];
  unsupported: { technique: RehearsalTechnique; reason: string }[];
  limits: { agreed: boolean; monthlyBudgetMax: number | null; cplMax: number | null };
  /** Por qué no se puede ensayar con esta fuente (sin cliente, sin campañas…); null = se puede. */
  unavailable: string | null;
};

// --- Petición del navegador --------------------------------------------------------------------------------------------

export type RehearsalValues =
  | { form: 'presupuesto'; amount: number }
  | { form: 'objetivo_cpa'; targetCpa: number }
  | { form: 'cpc_grupo'; adGroupRef: string; cpc: number }
  | { form: 'horario'; allDay: boolean; days: DayPreset; startHour: number; endHour: number }
  | { form: 'redes'; searchPartners: boolean; display: boolean }
  | { form: 'dispositivo'; device: 'MOBILE' | 'DESKTOP' | 'TABLET'; modifierPct: number | null }
  | { form: 'tipo_geo'; geoTargetType: 'PRESENCE' | 'PRESENCE_OR_INTEREST' };

export type RehearsalRequest = {
  source: RehearsalSource;
  proposalRef: string | null;
  technique: RehearsalTechnique;
  campaignRef: string;
  values: RehearsalValues;
};

// --- Resultado -----------------------------------------------------------------------------------------------------------

export type RehearsalDiff = { entityName: string; fieldLabel: string; before: string; after: string; deltaPct: number | null };

export type RehearsalResult =
  | {
      ok: true;
      /** Referencia corta del ensayo (no es una huella reutilizable). */
      ref: string;
      source: RehearsalSource;
      technique: ExecTechnique;
      techniqueTitle: string;
      campaignName: string;
      proposalTitle: string | null;
      risk: ExecRisk;
      mode: ExecMode;
      modeLabel: string;
      reasons: string[];
      issues: { severity: IssueSeverity; message: string }[];
      diffs: RehearsalDiff[];
      manualSteps: string[];
      previousSchedules: { campaignName: string; slots: string[] }[];
      evidence: string[];
      revert: {
        kind: RevertPlan['kind'];
        text: string;
        /** Ensayo de la vuelta atrás sobre la foto ya cambiada (sin red): qué haría y si deja todo como estaba. */
        check: { modeLabel: string; diffs: RehearsalDiff[]; restores: boolean } | null;
      };
      preparedAt: string;
    }
  | { ok: false; error: string };

/** Máximo de ensayos que se comparan a la vez. */
export const MAX_COMPARE = 3;
/** Líneas de evidencia que se envían como mucho por propuesta. */
export const MAX_EVIDENCE_LINES = 6;
