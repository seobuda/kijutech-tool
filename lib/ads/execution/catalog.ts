// Módulo Google Ads · motor de ejecución (ADS-17-EXEC). Catálogo de técnicas: qué cambios admite cada una, su riesgo y
// si alguna vez puede salir en modo «api». Fuente del método: docs/ads/OPTIMIZACION-PPC.md. Puro, sin dependencias.
import type { ChangeKind, ExecRisk, ExecTechnique } from '@/lib/ads/execution/contract';

export type TechniqueSpec = {
  id: ExecTechnique;
  title: string;
  risk: ExecRisk;
  kinds: readonly ChangeKind[];
  /** false = nunca sale en modo «api» (se degrada a manual aunque la forma esté verificada). */
  apiEligible: boolean;
  /** Por qué no es «api», si aplica. */
  manualReason?: string;
  /** Límite de variación por paso en %, si aplica (T44: ±20 % como mucho). */
  maxStepPct?: number;
  /** Nota del método para la persona. */
  note: string;
};

export const MAX_STEP_PCT = 20;

export const TECHNIQUES: Record<ExecTechnique, TechniqueSpec> = {
  T01: {
    id: 'T01',
    title: 'Limpiar las acciones de conversión principales',
    risk: 'R3',
    kinds: ['conversion_principal'],
    apiEligible: false,
    manualReason: 'cambia lo que aprende la puja y hay que avisar al cliente antes',
    note: 'Deja como principal solo el contacto real; lo demás, secundaria. Series en paralelo durante la ventana.'
  },
  T03: {
    id: 'T03',
    title: 'Excluir de la puja los días sin medir',
    risk: 'R3',
    kinds: ['exclusion_datos'],
    apiEligible: false,
    manualReason: 'una exclusión de datos no se deshace',
    note: 'Solo en las campañas afectadas, desde el episodio de medición rota hasta el arreglo.'
  },
  T05: {
    id: 'T05',
    title: 'Sustituir una señal débil',
    risk: 'R3',
    kinds: ['conversion_principal'],
    apiEligible: false,
    manualReason: 'nunca se degrada la señal vieja sin sustituto medido en paralelo',
    note: 'La señal nueva entra primero como secundaria; la vieja deja de ser principal después.'
  },
  T13: {
    id: 'T13',
    title: 'Madrugada con gasto y sin conversiones',
    risk: 'R2',
    kinds: ['horario'],
    apiEligible: true,
    note: 'Antes, quitar el recurso de llamada fuera del horario de la ficha; apagar la franja solo si tampoco llegan formularios.'
  },
  T13bis: {
    id: 'T13bis',
    title: 'Franjas que convierten poco: revisar',
    risk: 'R0',
    kinds: ['revision'],
    apiEligible: false,
    manualReason: 'es una señal para investigar, no un cambio',
    note: 'Validar en otro periodo, retardo de conversión, calidad de los leads y atención a esas horas.'
  },
  T15: {
    id: 'T15',
    title: 'Programación de anuncios',
    risk: 'R2',
    kinds: ['horario'],
    apiEligible: true,
    note: 'Con Smart Bidding, solo para excluir franjas con evidencia o por la atención del cliente.'
  },
  T16: {
    id: 'T16',
    title: 'Mover presupuesto por cuota perdida',
    risk: 'R2',
    kinds: ['presupuesto'],
    apiEligible: true,
    maxStepPct: MAX_STEP_PCT,
    note: 'Mover dentro del contrato; más inversión es decisión del cliente.'
  },
  T18: {
    id: 'T18',
    title: 'Tope de CPC',
    risk: 'R2',
    kinds: ['cpc_grupo'],
    apiEligible: true,
    maxStepPct: MAX_STEP_PCT,
    note: 'Subir en pasos del 10-20 % tras mirar términos e historial de cambios.'
  },
  T34: {
    id: 'T34',
    title: 'Automatismos de Google',
    risk: 'R2',
    kinds: ['automatismo'],
    apiEligible: false,
    manualReason: 'las suscripciones y AI Max no tienen forma de operación verificada',
    note: 'Apagar autoaplicadas que tocan gasto; AI Max solo como experimento.'
  },
  T35: {
    id: 'T35',
    title: 'Socios de búsqueda y Display en Búsqueda',
    risk: 'R2',
    kinds: ['redes'],
    apiEligible: true,
    note: 'Decidir por coste por lead cualificado, no por CTR.'
  },
  T36: {
    id: 'T36',
    title: 'Ajuste por dispositivo',
    risk: 'R2',
    kinds: ['dispositivo'],
    apiEligible: true,
    note: 'Con Smart Bidding solo sirve el −100 %; mejor un objetivo distinto por dispositivo.'
  },
  T37: {
    id: 'T37',
    title: 'Presencia frente a interés y zonas',
    risk: 'R2',
    kinds: ['tipo_geo', 'zonas'],
    apiEligible: true,
    note: 'Presencia física en negocio local, salvo motivo apuntado.'
  },
  T43: {
    id: 'T43',
    title: 'Objetivo de CPA',
    risk: 'R3',
    kinds: ['objetivo_cpa'],
    apiEligible: true,
    maxStepPct: MAX_STEP_PCT,
    note: 'El objetivo es el CPL que el negocio puede pagar; cambios de ±20 % como mucho.'
  },
  T47: {
    id: 'T47',
    title: 'Escalar o reducir presupuesto',
    risk: 'R2',
    kinds: ['presupuesto'],
    apiEligible: true,
    maxStepPct: MAX_STEP_PCT,
    note: 'Subir por tramos del 10-20 % y medir dos semanas; con la agenda llena, nunca subir.'
  }
};

export const MODE_LABEL = { api: 'Se puede aplicar tras confirmar', manual: 'Hazlo a mano en Google Ads', bloqueado: 'No se puede aplicar', sin_cambios: 'Ya está así' } as const;
