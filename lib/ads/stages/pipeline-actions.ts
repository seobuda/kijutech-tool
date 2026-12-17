'use server';

// Acción web: leer los embudos y etapas nativos de GoHighLevel de un cliente para precargar la configuración de etapas
// (ADS-17-PIPELINES, 17 dic 2026). Opt-in manual: solo corre cuando un administrador lo pide desde la pantalla; no hay
// tareas programadas ni lecturas automáticas. Comprueba el permiso `admin` en el servidor antes de nada.
// Solo lectura: no guarda nada, no escribe en GoHighLevel ni en Google Ads. Nunca devuelve el token, el id de la subcuenta
// ni datos de contactos: solo IDs y nombres de embudos y etapas.
import { PermissionError, requirePermission } from '@/lib/auth/permissions';
import { listGhlPipelines } from '@/lib/ads/stages/pipelines';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FALLBACK = 'No se pudieron leer los embudos de GoHighLevel';

export async function listGhlPipelinesAction(clientId: string): Promise<{ ok: true; pipelines: { id: string; name: string; steps: { id: string; label: string }[] }[] } | { ok: false; error: string }> {
  try {
    const user = await requirePermission('admin');
    if (typeof clientId !== 'string' || !UUID.test(clientId)) return { ok: false, error: 'Cliente no encontrado' };
    const r = await listGhlPipelines(user.tenantId, clientId);
    return r.ok ? { ok: true, pipelines: r.pipelines } : { ok: false, error: r.error };
  } catch (e) {
    // Solo el mensaje de permiso llega tal cual; cualquier otro error, genérico (el detalle no sale al navegador).
    if (e instanceof PermissionError) return { ok: false, error: e.message };
    console.error('[ads/stages/pipeline-actions]', e instanceof Error ? e.name : 'desconocido');
    return { ok: false, error: FALLBACK };
  }
}
