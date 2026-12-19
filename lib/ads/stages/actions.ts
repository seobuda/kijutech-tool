'use server';

// Acciones web de las etapas de GoHighLevel en Google Ads (ADS-17-STORE, 17 dic 2026). Todas comprueban el permiso en el
// servidor antes de nada y devuelven `{ ok: true, … } | { ok: false, error, errors? }`:
//   getAdsStagesAction(clientId)                                   view  → { view: StageView }
//   getAdsStageReportAction(clientId, pipelineId, days?)           view  → { result: StageReportResult }
//   simulateAdsStagesAction(clientId, { pipelineId?, proposed?, events? })
//                                                                  view  → { result: StageSimResult }  (en memoria)
//   saveAdsStageConfigAction(clientId, config, expectedVersion)    admin → { version }   (0 = embudo nuevo)
//   deleteAdsStageConfigAction(clientId, pipelineId)               admin → { deleted }   (borra también sus eventos)
//   rotateAdsStageSecretAction(clientId)                           admin → { secret, createdAt }  (el valor, UNA vez)
//   revokeAdsStageSecretAction(clientId)                           admin → { revoked }
//   deleteAdsStageEventsAction(clientId)                           admin → { deleted }   (borrado a petición)
// `config` = StageConfig ({ pipelineId, steps: [{ id, label, kind: 'step'|'qualified'|'won' }], enabled }).
// Nunca devuelven la subcuenta, contactos, ids de oportunidad, envío o evento, el hash del secreto ni correos del equipo
// (la autoría se guarda como nombre o «Usuario <id>»). Ninguna escribe en
// GoHighLevel ni en Google Ads, cambia la marca de un lead o activa la subida offline.
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth/permissions';
import { listGhlPipelines } from '@/lib/ads/stages/pipelines';
import { STAGE_LIMITS } from '@/lib/ads/stages/model';
import { publicError } from '@/lib/errors';
import {
  AdsStageError,
  deleteClientStageEvents,
  deleteStageConfig,
  getStageView,
  normalizeStageConfig,
  enableGateErrors,
  revokeStageSecret,
  rotateStageSecret,
  saveStageConfig,
  simulateStages,
  stageReportFor,
  type StageReportResult,
  type StageSimResult,
  type StageView
} from '@/lib/ads/stages/store';

type Fail = { ok: false; error: string; errors?: string[] };
type Ok<T = object> = ({ ok: true } & T) | Fail;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND: Fail = { ok: false, error: 'Cliente no encontrado' };
const fail = (e: unknown, fallback: string): Fail =>
  e instanceof AdsStageError ? { ok: false, error: e.userMessage, ...(e.errors.length ? { errors: e.errors } : {}) } : { ok: false, error: publicError(e, fallback) };
/**
 * Autoría que se guarda (y que verá un lector en la vista): el nombre, nunca el correo. Sin nombre, o si el nombre es un
 * correo, una etiqueta con el id interno. El almacén vuelve a filtrar con safeActor al escribir y al leer.
 */
const who = (u: { id: number; name: string | null }) => {
  const n = (u.name ?? '').trim();
  return n && !n.includes('@') ? n.slice(0, 120) : `Usuario ${u.id}`;
};
const validClient = (clientId: unknown): clientId is string => UUID.test(String(clientId ?? ''));
/** Tope del cuerpo del simulador y del guardado (lo que se pega desde la pantalla). */
const MAX_BYTES = 300_000;
const tooBig = (v: unknown): boolean => {
  try {
    return JSON.stringify(v ?? null).length > MAX_BYTES;
  } catch {
    return true;
  }
};
const refresh = (clientId: string) => revalidatePath(`/dashboard/ads/leads/${clientId}`);

export async function getAdsStagesAction(clientId: string): Promise<Ok<{ view: StageView }>> {
  try {
    const user = await requirePermission('view');
    if (!validClient(clientId)) return NOT_FOUND;
    return { ok: true, view: await getStageView(user.tenantId, clientId) };
  } catch (e) {
    return fail(e, 'No se pudieron leer las etapas');
  }
}

export async function getAdsStageReportAction(clientId: string, pipelineId: string, days?: number): Promise<Ok<{ result: StageReportResult }>> {
  try {
    const user = await requirePermission('view');
    if (!validClient(clientId)) return NOT_FOUND;
    return { ok: true, result: await stageReportFor(user.tenantId, clientId, String(pipelineId ?? ''), Number(days ?? 90)) };
  } catch (e) {
    return fail(e, 'No se pudo preparar el informe de etapas');
  }
}

export async function simulateAdsStagesAction(clientId: string, opts?: { pipelineId?: string | null; proposed?: unknown; events?: unknown[] | null }): Promise<Ok<{ result: StageSimResult }>> {
  try {
    const user = await requirePermission('view');
    if (!validClient(clientId)) return NOT_FOUND;
    if (tooBig(opts)) return { ok: false, error: 'Demasiados datos para el simulador' };
    const result = await simulateStages(user.tenantId, clientId, {
      pipelineId: opts?.pipelineId ?? null,
      events: opts?.events ?? null,
      ...(opts && 'proposed' in opts ? { proposed: opts.proposed } : {})
    });
    return { ok: true, result };
  } catch (e) {
    return fail(e, 'No se pudo simular');
  }
}

export async function saveAdsStageConfigAction(clientId: string, config: unknown, expectedVersion: number): Promise<Ok<{ version: number }>> {
  try {
    const user = await requirePermission('admin');
    if (!validClient(clientId)) return NOT_FOUND;
    if (tooBig(config)) return { ok: false, error: 'Configuración demasiado grande' };
    const parsed=normalizeStageConfig(config);
    if(!parsed.ok) return {ok:false,error:parsed.errors[0],errors:parsed.errors};
    const cfg=parsed.config;
    // Se puede desconectar sin acceso al CRM. Para activar, comprueba los identificadores y el orden en la subcuenta.
    if(cfg.enabled){
      const view=await getStageView(user.tenantId,clientId);
      const issues=enableGateErrors(cfg,{connected:view.connection.connected,authorized:view.authorized});
      if(issues.length) return {ok:false,error:issues[0],errors:issues};
      const current=await listGhlPipelines(user.tenantId,clientId);
      if(!current.ok) return current;
      const pipe=current.pipelines.find(p=>p.id===cfg.pipelineId);
      let last=-1;
      for(const step of cfg.steps){
        const index=pipe?.steps.findIndex(s=>s.id===step.id && s.label.slice(0,STAGE_LIMITS.maxLabelLength).trim()===step.label)??-1;
        if(index<=last) return {ok:false,error:'El embudo o sus etapas no coinciden con GoHighLevel. Vuelve a leerlos y revisa la selección.'};
        last=index;
      }
    }
    const r = await saveStageConfig(user.tenantId, clientId, cfg, Number(expectedVersion), who(user));
    refresh(clientId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo guardar el embudo');
  }
}

export async function deleteAdsStageConfigAction(clientId: string, pipelineId: string): Promise<Ok<{ deleted: boolean }>> {
  try {
    const user = await requirePermission('admin');
    if (!validClient(clientId)) return NOT_FOUND;
    const r = await deleteStageConfig(user.tenantId, clientId, String(pipelineId ?? ''));
    refresh(clientId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo borrar el embudo');
  }
}

export async function rotateAdsStageSecretAction(clientId: string): Promise<Ok<{ secret: string; createdAt: string }>> {
  try {
    const user = await requirePermission('admin');
    if (!validClient(clientId)) return NOT_FOUND;
    const r = await rotateStageSecret(user.tenantId, clientId, who(user));
    refresh(clientId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo crear el secreto');
  }
}

export async function revokeAdsStageSecretAction(clientId: string): Promise<Ok<{ revoked: boolean }>> {
  try {
    const user = await requirePermission('admin');
    if (!validClient(clientId)) return NOT_FOUND;
    const r = await revokeStageSecret(user.tenantId, clientId, who(user));
    refresh(clientId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudo revocar el secreto');
  }
}

export async function deleteAdsStageEventsAction(clientId: string): Promise<Ok<{ deleted: number }>> {
  try {
    const user = await requirePermission('admin');
    if (!validClient(clientId)) return NOT_FOUND;
    const r = await deleteClientStageEvents(user.tenantId, clientId);
    refresh(clientId);
    return { ok: true, ...r };
  } catch (e) {
    return fail(e, 'No se pudieron borrar los eventos');
  }
}
