'use client';

import { approveQuarterAction } from '@/lib/seo/novedades-actions';
import { BotonAccion } from '../../../seo/_ui/accion';

export const AprobarTrimestre = ({ projectId, n }: { projectId: string; n: number }) => (
  <BotonAccion tipo="principal" confirma={`Se aprueban ${n === 1 ? '1 trabajo' : `${n} trabajos`}. Cada uno se encarga solo dos semanas antes. Entonces habrá encargos en ClickUp y consultas de pago a DataForSEO.`} accion={() => approveQuarterAction(projectId)}>
    Aprobar el trimestre
  </BotonAccion>
);
