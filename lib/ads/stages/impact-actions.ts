'use server';

// Acción web del impacto por etapa de GoHighLevel (ADS-17-BRIDGE). Solo LECTURA: comprueba el permiso en el servidor antes
// de nada, lee por el tenant del usuario y el cliente pedido y devuelve agregados sin datos personales. No cambia marcas,
// no sube conversiones ni escribe en GoHighLevel. Sin exportar tipos ni funciones internas (cada export es un endpoint).
import { requirePermission } from '@/lib/auth/permissions';
import { publicError } from '@/lib/errors';
import { loadStageImpact, PIPELINE_ID_RE, StageImpactError, type StageImpactResult } from '@/lib/ads/stages/impact';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Impacto de las etapas de un embudo por cuenta, campaña y formulario (lector). */
export async function getStageImpactAction(clientId: string, pipelineId: string): Promise<{ ok: true; impact: StageImpactResult } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('view');
    if (typeof clientId !== 'string' || !UUID_RE.test(clientId)) return { ok: false, error: 'Cliente no encontrado' };
    if (typeof pipelineId !== 'string' || !PIPELINE_ID_RE.test(pipelineId)) return { ok: false, error: 'Embudo no válido' };
    const impact = await loadStageImpact(user.tenantId, clientId, pipelineId);
    return { ok: true, impact };
  } catch (e) {
    return { ok: false, error: e instanceof StageImpactError ? e.userMessage : publicError(e, 'No se pudo leer el impacto por etapa') };
  }
}
