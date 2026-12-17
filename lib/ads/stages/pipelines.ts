import 'server-only';

// Módulo Google Ads · embudos nativos de GoHighLevel para configurar las etapas (ADS-17-PIPELINES, 17 dic 2026).
// Objetivo: aprovechar los embudos y etapas que el cliente YA tiene en GoHighLevel (nombres e IDs) para que la pantalla
// los precargue, sin duplicar el CRM. Solo lectura y solo cuando una persona lo pide (opt-in manual desde la acción de
// administración): no hay tareas programadas, no se guarda nada y no se escribe en GoHighLevel ni en Google Ads.
//
// Documentación oficial de la API v2 (LeadConnector), sin probar aún con una subcuenta real:
//  - «Get Pipelines»: GET /opportunities/pipelines?locationId=… con permiso opportunities.readonly. Devuelve
//    { pipelines: [{ id, name, stages: [{ id, name, position }] }] }.
//
// Límites de este archivo (los comprueba tests/ads-stage-pipelines.test.ts):
//  - Host y ruta fijos, método GET y un único `fetch(`: no hay forma de escribir ni de llegar a otra API.
//  - Aislamiento: el cliente tiene que ser de la cuenta (tenant) y la conexión se busca por cuenta Y cliente.
//  - Reutiliza el token cifrado que el cliente ya guardó (client_connections); se descifra aquí, se usa para esta lectura
//    y se descarta. No sale en el resultado ni en los errores (que nunca incluyen cuerpos ni cabeceras). No pide permisos:
//    sin opportunities.readonly se explica qué falta.
//  - Del cuerpo solo pasan IDs y nombres de embudos y etapas (configuración de la agencia, no datos de contactos). Nada de
//    locationId, fechas, oportunidades ni campos extra.
//  - Varios embudos por subcuenta, en el orden de GoHighLevel; las etapas en su orden real (stages.position). No se
//    inventan etapas: un embudo sin etapas se devuelve con la lista vacía.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientConnections, clients } from '@/lib/db/schema';
import { decrypt } from '@/lib/ai/encryption';
import { STAGE_LIMITS } from '@/lib/ads/stages/model';

export const GHL_PIPELINES_HOST = 'https://services.leadconnectorhq.com';
export const GHL_PIPELINES_PATH = '/opportunities/pipelines';
export const GHL_PIPELINES_SCOPE = 'opportunities.readonly';
export const PIPELINE_LIMITS = {
  maxPipelines: 50,
  maxSteps: STAGE_LIMITS.maxSteps,
  maxIdLength: STAGE_LIMITS.maxIdLength,
  maxLabelLength: STAGE_LIMITS.maxLabelLength
} as const;

export type GhlPipelineStep = { id: string; label: string };
export type GhlPipeline = { id: string; name: string; steps: GhlPipelineStep[] };
export type GhlPipelinesResult = { ok: true; pipelines: GhlPipeline[] } | { ok: false; error: string };

export type PipelinesFetch = (url: string, init: { method: 'GET'; headers: Record<string, string>; signal?: AbortSignal; cache?: 'no-store' }) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;
export type PipelinesDeps = { fetcher?: PipelinesFetch; sleep?: (ms: number) => Promise<void> };

/** Error con mensaje pensado para la persona (en español, sin token, subcuenta ni cuerpos de respuesta). */
export class PipelinesError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
    this.name = 'PipelinesError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCATION = /^[A-Za-z0-9]{8,40}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;
const PERMISSION_MSG = `El token de esta subcuenta no tiene el permiso ${GHL_PIPELINES_SCOPE}. No se pide solo: si se quiere usar, hay que añadirlo a la integración privada de GoHighLevel y volver a guardar el token.`;
const NOT_CONNECTED_MSG = 'Este cliente no tiene GoHighLevel conectado (Clientes → ficha → Conexiones).';

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function cleanId(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  // eslint-disable-next-line no-control-regex
  if (!s || s.length > PIPELINE_LIMITS.maxIdLength || /[\u0000-\u001f\u007f]/.test(s)) return null;
  return s;
}

function cleanLabel(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim() : '';
  return (s || fallback).slice(0, PIPELINE_LIMITS.maxLabelLength);
}

const positionOf = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/**
 * Pieza pura: del cuerpo de «Get Pipelines» a la lista segura. Embudos en el orden de GoHighLevel; etapas por
 * `position` (las que no la traen, al final en su orden original). Descarta IDs no válidos o repetidos y todo campo
 * que no sea id o nombre. `truncated` avisa si se pasó de los límites.
 */
export function parseGhlPipelineList(raw: unknown): { pipelines: GhlPipeline[]; truncated: boolean } {
  const list = obj(raw).pipelines;
  if (!Array.isArray(list)) return { pipelines: [], truncated: false };
  const pipelines: GhlPipeline[] = [];
  const seenPipelines = new Set<string>();
  let truncated = false;
  for (const p of list) {
    const po = obj(p);
    const id = cleanId(po.id);
    if (!id || seenPipelines.has(id)) continue;
    if (pipelines.length >= PIPELINE_LIMITS.maxPipelines) {
      truncated = true;
      break;
    }
    seenPipelines.add(id);
    const stagesRaw = Array.isArray(po.stages) ? po.stages : [];
    const ordered = stagesRaw
      .map((s, i) => ({ s: obj(s), i }))
      .map(({ s, i }) => ({ s, i, pos: positionOf(s.position) }))
      .sort((a, b) => (a.pos === null ? (b.pos === null ? a.i - b.i : 1) : b.pos === null ? -1 : a.pos - b.pos || a.i - b.i));
    const steps: GhlPipelineStep[] = [];
    const seenSteps = new Set<string>();
    for (const { s } of ordered) {
      const sid = cleanId(s.id);
      if (!sid || seenSteps.has(sid)) continue;
      if (steps.length >= PIPELINE_LIMITS.maxSteps) {
        truncated = true;
        break;
      }
      seenSteps.add(sid);
      steps.push({ id: sid, label: cleanLabel(s.name, `Etapa ${steps.length + 1}`) });
    }
    pipelines.push({ id, name: cleanLabel(po.name, 'Embudo sin nombre'), steps });
  }
  return { pipelines, truncated };
}

/** Única llamada de red de este archivo: GET fijo a «Get Pipelines». El token llega como argumento y no se guarda. */
export async function fetchGhlPipelines(token: string, locationId: string, deps: PipelinesDeps = {}): Promise<unknown> {
  if (!LOCATION.test(locationId)) throw new PipelinesError('La subcuenta de GoHighLevel guardada no es válida.');
  const fetcher: PipelinesFetch = deps.fetcher ?? ((url, init) => fetch(url, init));
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const url = `${GHL_PIPELINES_HOST}${GHL_PIPELINES_PATH}?${new URLSearchParams({ locationId }).toString()}`;
  for (let attempt = 0; ; attempt++) {
    let res: Awaited<ReturnType<PipelinesFetch>>;
    try {
      res = await fetcher(url, { method: 'GET', headers: { Authorization: `Bearer ${token}`, Version: '2021-07-28', Accept: 'application/json', 'User-Agent': 'kijutech-tool/1.0' }, signal: AbortSignal.timeout(30_000), cache: 'no-store' });
    } catch {
      throw new PipelinesError('No se pudo hablar con GoHighLevel.');
    }
    if (res.status === 429 && attempt < 3) {
      await sleep(11_000);
      continue;
    }
    if (res.status === 401 || res.status === 403) throw new PipelinesError(PERMISSION_MSG);
    if (!res.ok) throw new PipelinesError(`GoHighLevel respondió ${res.status}.`);
    try {
      return await res.json();
    } catch {
      throw new PipelinesError('GoHighLevel devolvió una respuesta ilegible.');
    }
  }
}

/** Conexión de GoHighLevel del cliente DE ESTA CUENTA (cliente comprobado contra el tenant). Nunca devuelve el token. */
async function ghlConnection(tenantId: string, clientId: string): Promise<{ locationId: string; enc: string; iv: string } | null> {
  const [own] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  if (!own) return null;
  const [c] = await db
    .select({ externalId: clientConnections.externalId, enc: clientConnections.secretEncrypted, iv: clientConnections.secretIv })
    .from(clientConnections)
    .where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel')))
    .limit(1);
  return c && c.externalId ? { locationId: c.externalId, enc: c.enc, iv: c.iv } : null;
}

/**
 * Embudos y etapas de la subcuenta del cliente. Quien llama ya comprobó el permiso (lib/ads/stages/pipeline-actions.ts).
 * No escribe en ninguna tabla ni marca la conexión como rota: un fallo aquí solo se devuelve.
 */
export async function listGhlPipelines(tenantId: string, clientId: string, deps: PipelinesDeps = {}): Promise<GhlPipelinesResult> {
  if (!tenantId || !UUID.test(String(clientId ?? ''))) return { ok: false, error: 'Cliente no encontrado.' };
  const conn = await ghlConnection(tenantId, clientId);
  if (!conn) return { ok: false, error: NOT_CONNECTED_MSG };
  // El token solo vive dentro de esta función: se descifra, se pasa a la lectura y no se devuelve ni se registra.
  let token: string;
  try {
    token = decrypt(conn.enc, conn.iv);
  } catch {
    return { ok: false, error: 'No se pudo leer el token guardado de GoHighLevel.' };
  }
  try {
    const { pipelines } = parseGhlPipelineList(await fetchGhlPipelines(token, conn.locationId, deps));
    return { ok: true, pipelines };
  } catch (e) {
    if (e instanceof PipelinesError) return { ok: false, error: e.userMessage };
    console.error('[ads/stages/pipelines] fallo al leer los embudos', e instanceof Error ? e.name : 'desconocido');
    return { ok: false, error: 'No se pudieron leer los embudos de GoHighLevel.' };
  }
}
