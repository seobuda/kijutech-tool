// Cliente de la API v2 de ClickUp. Autenticación con token personal: va en la
// cabecera Authorization SIN prefijo "Bearer".
//
// REGLA (ver CLAUDE.md): toda llamada a ClickUp pasa por cuFetch(), que
//  - cuenta las peticiones por minuto (el límite del token es 100/min) y espera
//    antes de seguir cuando se acerca al 80 %;
//  - reintenta con espera si ClickUp responde 429;
//  - registra cada petición en ops_clickup_requests (tabla de Ajustes).
// Las pantallas no deben llamar aquí para pintarse: usan la caché de la base de
// datos (lib/operaciones/structure.ts) y consultas agrupadas.
import { lt } from 'drizzle-orm';
import { collectTaskComments } from '@/lib/operaciones/private-brief-comments';
import { db } from '@/lib/db/drizzle';
import { opsClickupRequests } from '@/lib/db/schema';

const BASE_URL = 'https://api.clickup.com/api/v2';

// Zona horaria con la que se decide qué es "hoy" para las fechas de entrega.
export const OPS_TIMEZONE = 'Europe/Madrid';

// Tope de seguridad de páginas (100 tareas por página).
const MAX_TASK_PAGES = 30;

// Ninguna llamada a ClickUp puede quedarse esperando indefinidamente.
const CLICKUP_TIMEOUT_MS = 20_000;

// --- Límite de peticiones ---------------------------------------------------
export const CLICKUP_RATE_LIMIT = 100; // por minuto y token
const SOFT_LIMIT = Math.floor(CLICKUP_RATE_LIMIT * 0.8); // se espera al llegar a 80
const WINDOW_MS = 60_000;
const MAX_429_RETRIES = 3;
const LOG_RETENTION_MS = 24 * 60 * 60 * 1000;
const CLEANUP_EVERY_MS = 10 * 60 * 1000;

// Estado compartido por todo el proceso (globalThis: las acciones de servidor y
// las páginas pueden cargar este módulo por separado).
type ClickUpState = {
  windows: Map<string, number[]>; // token → instantes de las peticiones del último minuto
  tokenTenant: Map<string, string>; // token → cuenta (para el registro)
  lastCleanup: number;
};
const g = globalThis as unknown as { __opsClickUp?: ClickUpState };
const state: ClickUpState = (g.__opsClickUp ??= {
  windows: new Map(),
  tokenTenant: new Map(),
  lastCleanup: 0
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Asocia un token con su cuenta, para poder registrar sus peticiones.
export function registerTokenTenant(token: string, tenantId: string) {
  state.tokenTenant.set(token, tenantId);
}

// Peticiones hechas con ese token en el último minuto.
export function requestsInLastMinute(token: string): number {
  const now = Date.now();
  return (state.windows.get(token) ?? []).filter((t) => now - t < WINDOW_MS).length;
}

// Espera hasta que haya hueco por debajo del 80 % del límite, y reserva el hueco.
async function acquireSlot(token: string): Promise<void> {
  for (;;) {
    const now = Date.now();
    const w = (state.windows.get(token) ?? []).filter((t) => now - t < WINDOW_MS);
    if (w.length < SOFT_LIMIT) {
      w.push(now);
      state.windows.set(token, w);
      return;
    }
    state.windows.set(token, w);
    // Espera a que salga del minuto la petición más antigua.
    await sleep(Math.min(WINDOW_MS - (now - w[0]) + 50, 10_000));
  }
}

function normalizeEndpoint(url: string): string {
  return url
    .replace(BASE_URL, '')
    .replace(/\?.*$/, '')
    .replace(/\d{5,}/g, '{id}')
    .replace(/\/[0-9a-z]{6,9}(?=\/|$)/g, (m) => (/^\/[0-9]/.test(m) ? '/{id}' : m))
    .slice(0, 200);
}

function logRequest(token: string, method: string, url: string, status: number, durationMs: number) {
  const tenantId = state.tokenTenant.get(token);
  if (!tenantId) return;
  db.insert(opsClickupRequests)
    .values({ tenantId, method, endpoint: normalizeEndpoint(url), status, durationMs })
    .then(() => {
      // Los registros de más de 24 h se borran solos (como mucho cada 10 min).
      if (Date.now() - state.lastCleanup > CLEANUP_EVERY_MS) {
        state.lastCleanup = Date.now();
        return db
          .delete(opsClickupRequests)
          .where(lt(opsClickupRequests.requestedAt, new Date(Date.now() - LOG_RETENTION_MS)));
      }
    })
    .catch(() => {
      // el registro es secundario: nunca debe romper una llamada a ClickUp
    });
}

export class ClickUpError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

function retryDelayMs(res: Response, attempt: number): number {
  const retryAfter = Number(res.headers.get('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1000, 30_000);
  const reset = Number(res.headers.get('x-ratelimit-reset')); // epoch en segundos
  if (Number.isFinite(reset) && reset > 1e9) {
    const ms = reset * 1000 - Date.now();
    if (ms > 0) return Math.min(ms + 250, 30_000);
  }
  return Math.min(5_000 * (attempt + 1), 20_000);
}

async function cuFetch(url: string, init: RequestInit): Promise<Response> {
  const headers = (init.headers ?? {}) as Record<string, string>;
  const token = headers.Authorization ?? '';
  const method = init.method ?? 'GET';
  // Entorno de pruebas (19 nov 2026): su «token» de ClickUp es un centinela que empieza por SIM:. Nunca sale a internet.
  if (token.startsWith('SIM:')) throw new ClickUpError('Entorno de pruebas: no se llama a ClickUp de verdad', 0);

  for (let attempt = 0; ; attempt++) {
    await acquireSlot(token);
    const t0 = Date.now();
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(CLICKUP_TIMEOUT_MS), ...init });
    } catch (e) {
      logRequest(token, method, url, 0, Date.now() - t0);
      if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
        throw new ClickUpError('ClickUp no responde (tiempo de espera agotado). Inténtalo de nuevo.');
      }
      throw new ClickUpError(
        `No se pudo conectar con ClickUp${e instanceof Error ? `: ${e.message}` : ''}`
      );
    }
    logRequest(token, method, url, res.status, Date.now() - t0);

    // Límite superado: se espera y se reintenta en vez de fallar.
    if (res.status === 429 && attempt < MAX_429_RETRIES) {
      await sleep(retryDelayMs(res, attempt));
      continue;
    }
    return res;
  }
}

async function errorFrom(res: Response, what = 'ClickUp respondió'): Promise<ClickUpError> {
  let detail = '';
  try {
    detail = (await res.json())?.err ?? '';
  } catch {}
  const msg =
    res.status === 401
      ? 'Token no válido o revocado (ClickUp respondió 401)'
      : res.status === 429
        ? 'ClickUp sigue limitando las peticiones (429) tras varios reintentos. Espera un minuto.'
        : `${what} ${res.status}${detail ? `: ${detail}` : ''}`;
  return new ClickUpError(msg, res.status);
}

async function cu<T>(token: string, path: string): Promise<T> {
  const res = await cuFetch(`${BASE_URL}${path}`, {
    headers: { Authorization: token },
    cache: 'no-store'
  });
  if (!res.ok) throw await errorFrom(res);
  return res.json() as Promise<T>;
}

async function cuSend<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await cuFetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store'
  });
  if (!res.ok) throw await errorFrom(res);
  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Estructura (solo la usa la sincronización de la caché)
// ---------------------------------------------------------------------------

export type ClickUpMember = {
  id: number;
  username: string;
  email: string;
  initials?: string;
  color?: string | null;
};

export type ClickUpWorkspace = {
  id: string;
  name: string;
  members: ClickUpMember[];
};

export async function getWorkspaces(token: string): Promise<ClickUpWorkspace[]> {
  const data = await cu<{
    teams: { id: string; name: string; members: { user: ClickUpMember }[] }[];
  }>(token, '/team');
  return data.teams.map((t) => ({
    id: t.id,
    name: t.name,
    members: t.members.map((m) => m.user)
  }));
}

export async function getMe(token: string): Promise<{ id: number; username: string }> {
  const data = await cu<{ user: { id: number; username: string } }>(token, '/user');
  return data.user;
}

// clientFieldId: campo personalizado "Cliente" de la lista (solo viene de la caché de estructura).
export type ClickUpStatus = { status: string; type: string };
export type ClickUpList = {
  id: string;
  name: string;
  folder: string | null;
  clientFieldId?: string | null;
  statuses?: ClickUpStatus[] | null;
};
export type ClickUpSpaceWithLists = { id: string; name: string; lists: ClickUpList[] };

// Espacios del workspace (sin sus listas): 1 petición.
export async function getSpacesBasic(
  token: string,
  workspaceId: string
): Promise<{ id: string; name: string }[]> {
  const { spaces } = await cu<{ spaces: { id: string; name: string }[] }>(
    token,
    `/team/${workspaceId}/space?archived=false`
  );
  return spaces.map((s) => ({ id: s.id, name: s.name }));
}

// Listas reales de un espacio (las sueltas y las de dentro de carpetas): 2 peticiones.
export async function getSpaceLists(token: string, spaceId: string): Promise<ClickUpList[]> {
  type RawList = { id: string; name: string; statuses?: { status: string; type: string }[] };
  const [folderless, folders] = await Promise.all([
    cu<{ lists: RawList[] }>(token, `/space/${spaceId}/list?archived=false`),
    cu<{ folders: { id: string; name: string; lists: RawList[] }[] }>(
      token,
      `/space/${spaceId}/folder?archived=false`
    )
  ]);
  // Los estados vienen en la propia respuesta de las listas: no cuestan peticiones extra.
  const st = (l: RawList) => (l.statuses ? l.statuses.map((x) => ({ status: x.status, type: x.type })) : null);
  return [
    ...folderless.lists.map((l) => ({ id: l.id, name: l.name, folder: null, statuses: st(l) })),
    ...folders.folders.flatMap((f) =>
      f.lists.map((l) => ({ id: l.id, name: l.name, folder: f.name, statuses: st(l) }))
    )
  ];
}

// ---------------------------------------------------------------------------
// Adjuntos
// ---------------------------------------------------------------------------

// Adjunta un archivo a una tarea (multipart; el boundary lo pone fetch).
export async function attachFileToTask(
  token: string,
  taskId: string,
  file: { filename: string; mimeType: string; data: Buffer }
): Promise<void> {
  const form = new FormData();
  form.append(
    'attachment',
    new Blob([new Uint8Array(file.data)], { type: file.mimeType }),
    file.filename
  );
  const res = await cuFetch(`${BASE_URL}/task/${taskId}/attachment`, {
    signal: AbortSignal.timeout(60_000), // subir un archivo puede tardar más
    method: 'POST',
    headers: { Authorization: token },
    body: form,
    cache: 'no-store'
  });
  if (!res.ok) throw await errorFrom(res, 'ClickUp no aceptó el adjunto');
}

// ---------------------------------------------------------------------------
// Tareas: consultas agrupadas a nivel de workspace
// ---------------------------------------------------------------------------

type RawTask = {
  id: string;
  name: string;
  url: string;
  due_date: string | null;
  status?: { status: string; type?: string };
  list?: { id: string; name: string };
  assignees: { id: number }[];
  priority?: { id?: string } | null;
};

export type OpsTask = {
  id: string;
  name: string;
  url: string;
  dueDate: number | null;
  status: string;
  listName: string;
  listId: string | null;
  assigneeIds: number[];
  /** 1 urgente … 4 baja; null sin prioridad (F2, «¿Qué hago ahora?»). */
  priority?: number | null;
};

function toOpsTask(t: RawTask): OpsTask {
  const prio = Number(t.priority?.id);
  return {
    id: t.id,
    name: t.name,
    url: t.url,
    dueDate: t.due_date ? Number(t.due_date) : null,
    status: t.status?.status ?? '',
    listName: t.list?.name ?? '—',
    listId: t.list?.id ?? null,
    assigneeIds: t.assignees.map((a) => a.id),
    priority: prio >= 1 && prio <= 4 ? prio : null
  };
}

const isClosed = (t: RawTask) => t.status?.type === 'closed' || t.status?.type === 'done';

// Inicio y fin (ms) del día actual en OPS_TIMEZONE.
export function todayRange(now = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: OPS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const [y, m, d] = fmt.format(now).split('-').map(Number);
  // Desfase de la zona en ese día = (hora local interpretada como UTC) - UTC real.
  const asUtc = (hh: number) => Date.UTC(y, m - 1, d, hh, 0, 0);
  const offsetAt = (ts: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: OPS_TIMEZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(new Date(ts));
    const gg = (t: string) => Number(parts.find((p) => p.type === t)!.value);
    return Date.UTC(gg('year'), gg('month') - 1, gg('day'), gg('hour'), gg('minute'), gg('second')) - ts;
  };
  const start = asUtc(0) - offsetAt(asUtc(12));
  return { start, end: start + 24 * 60 * 60 * 1000 };
}

function taskQuery(opts: { spaceIds: string[]; assigneeIds?: number[]; extra?: string; page: number }) {
  const q = new URLSearchParams();
  q.set('page', String(opts.page));
  q.set('subtasks', 'true');
  q.set('include_closed', 'false');
  for (const s of opts.spaceIds) q.append('space_ids[]', s);
  for (const a of opts.assigneeIds ?? []) q.append('assignees[]', String(a));
  return `${q.toString()}${opts.extra ? `&${opts.extra}` : ''}`;
}

// UNA consulta de workspace (paginada de 100 en 100) con todo lo vencido o de hoy:
// filtrada por fecha (due_date_lt = fin de hoy), espacios seleccionados y
// responsables. Las tareas sin fecha de entrega no entran por el filtro.
export async function fetchDueTasks(
  token: string,
  workspaceId: string,
  opts: { spaceIds: string[]; assigneeIds: number[]; dueBeforeMs: number }
): Promise<{ tasks: OpsTask[]; truncated: boolean; requests: number }> {
  const tasks: OpsTask[] = [];
  let requests = 0;
  for (let page = 0; ; page++) {
    if (page >= MAX_TASK_PAGES) return { tasks, truncated: true, requests };
    const res = await cu<{ tasks: RawTask[] }>(
      token,
      `/team/${workspaceId}/task?${taskQuery({
        spaceIds: opts.spaceIds,
        assigneeIds: opts.assigneeIds,
        extra: `due_date_lt=${opts.dueBeforeMs}`,
        page
      })}`
    );
    requests++;
    tasks.push(...res.tasks.filter((t) => !isClosed(t)).map(toOpsTask));
    if (res.tasks.length < 100) return { tasks, truncated: false, requests };
  }
}

// Cuántas tareas abiertas sin fecha de entrega tiene cada persona. ClickUp no
// tiene filtro de "sin fecha", así que hay que recorrer las tareas abiertas de
// los espacios seleccionados: por eso se hace aparte, en segundo plano y cada
// 30 minutos (ver lib/operaciones/team-today.ts).
export async function countTasksWithoutDate(
  token: string,
  workspaceId: string,
  opts: { spaceIds: string[] }
): Promise<{ counts: Record<string, number>; truncated: boolean; requests: number }> {
  const counts: Record<string, number> = {};
  let requests = 0;
  for (let page = 0; ; page++) {
    if (page >= MAX_TASK_PAGES) return { counts, truncated: true, requests };
    const res = await cu<{ tasks: RawTask[] }>(
      token,
      `/team/${workspaceId}/task?${taskQuery({ spaceIds: opts.spaceIds, page })}`
    );
    requests++;
    for (const t of res.tasks) {
      if (isClosed(t) || t.due_date) continue;
      for (const a of t.assignees) counts[String(a.id)] = (counts[String(a.id)] ?? 0) + 1;
    }
    if (res.tasks.length < 100) return { counts, truncated: false, requests };
  }
}

// ---------------------------------------------------------------------------
// Escritura: crear encargos como tareas de ClickUp
// ---------------------------------------------------------------------------

// Las 12:00 (ms) de una fecha YYYY-MM-DD en OPS_TIMEZONE. Al mediodía de Madrid
// es la mañana en República Dominicana (UTC-4), así que la fecha cae en el
// MISMO día en ambos sitios. ClickUp recibe la fecha sin hora (due_date_time=false).
export function madridNoonMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  const wallAsUtc = Date.UTC(y, m - 1, d, 12, 0, 0);
  // Desfase de la zona en un instante concreto (en ms).
  const offsetAt = (ts: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: OPS_TIMEZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).formatToParts(new Date(ts));
    const gg = (t: string) => Number(parts.find((p) => p.type === t)!.value);
    return Date.UTC(gg('year'), gg('month') - 1, gg('day'), gg('hour'), gg('minute'), gg('second')) - ts;
  };
  // Dos pasadas: la segunda recalcula el desfase en el propio instante y así
  // se respetan los cambios de hora (CET/CEST).
  const first = wallAsUtc - offsetAt(wallAsUtc);
  return wallAsUtc - offsetAt(first);
}

export type CreateTaskInput = {
  name: string;
  description: string;
  assigneeId?: number | null;
  dueDate?: string | null; // YYYY-MM-DD
  priority?: number | null; // 1 urgente … 4 baja
  // Campos personalizados; en un desplegable, value = id de la opción.
  customFields?: { id: string; value: string }[];
};

export async function createTask(
  token: string,
  listId: string,
  input: CreateTaskInput
): Promise<{ id: string; url: string }> {
  const body: Record<string, unknown> = {
    name: input.name,
    markdown_description: input.description
  };
  if (input.assigneeId) body.assignees = [input.assigneeId];
  if (input.dueDate) {
    body.due_date = madridNoonMs(input.dueDate);
    body.due_date_time = false;
  }
  if (input.priority) body.priority = input.priority;
  if (input.customFields?.length) body.custom_fields = input.customFields;

  const task = await cuSend<{ id: string; url: string }>(token, `/list/${listId}/task`, body);
  return { id: task.id, url: task.url };
}

// Busca en la lista (abiertas y cerradas, subtareas incluidas) una tarea cuya
// descripción contenga la marca. Sirve para no duplicar al reintentar.
export async function findTaskByMarker(
  token: string,
  listId: string,
  marker: string
): Promise<{ id: string; url: string } | null> {
  for (let page = 0; page < MAX_TASK_PAGES; page++) {
    const { tasks } = await cu<{
      tasks: { id: string; url: string; description?: string; text_content?: string; markdown_description?: string }[];
    }>(
      token,
      `/list/${listId}/task?page=${page}&include_closed=true&subtasks=true&include_markdown_description=true`
    );
    const hit = tasks.find(
      (t) =>
        t.description?.includes(marker) ||
        t.text_content?.includes(marker) ||
        t.markdown_description?.includes(marker)
    );
    if (hit) return { id: hit.id, url: hit.url };
    if (tasks.length < 100) break;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Campos personalizados
// ---------------------------------------------------------------------------

export type ClickUpCustomField = {
  id: string;
  name: string;
  type: string; // drop_down, labels, short_text, text, …
  options: { id: string; label: string }[];
};

// Campos personalizados accesibles de una lista: 1 petición (ClickUp no tiene una
// consulta agrupada por workspace para esto).
export async function getListFields(token: string, listId: string): Promise<ClickUpCustomField[]> {
  const { fields } = await cu<{
    fields: {
      id: string;
      name: string;
      type: string;
      type_config?: { options?: { id: string; name?: string; label?: string }[] };
    }[];
  }>(token, `/list/${listId}/field`);
  return fields.map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    options: (f.type_config?.options ?? []).map((o) => ({ id: o.id, label: (o.name ?? o.label ?? '').trim() }))
  }));
}

// ---------------------------------------------------------------------------
// Estados y comentarios (flujo de trabajo del paso 5)
// ---------------------------------------------------------------------------

async function cuPut<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await cuFetch(`${BASE_URL}${path}`, {
    method: 'PUT',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store'
  });
  if (!res.ok) throw await errorFrom(res);
  return res.json() as Promise<T>;
}

export async function updateTaskStatus(token: string, taskId: string, status: string): Promise<void> {
  await cuPut(token, `/task/${taskId}`, { status });
}

// Cambia la fecha de entrega (sin hora): mediodía de Madrid, igual que al crear la tarea.
export async function updateTaskDue(token: string, taskId: string, ymd: string): Promise<void> {
  await cuPut(token, `/task/${taskId}`, { due_date: madridNoonMs(ymd), due_date_time: false });
}

// Cambia el responsable: añade a la persona nueva y quita a las anteriores indicadas.
export async function updateTaskAssignees(token: string, taskId: string, add: string[], rem: string[]): Promise<void> {
  await cuPut(token, `/task/${taskId}`, { assignees: { add: add.map(Number), rem: rem.map(Number) } });
}

export async function addTaskComment(token: string, taskId: string, text: string): Promise<void> {
  await cuSend(token, `/task/${taskId}/comment`, { comment_text: text, notify_all: false });
}

export type TaskContext = {
  name: string;
  status: string;
  description: string;
  comments: { author: string; text: string; date: number }[];
};

// Tarea + comentarios para que la IA responda a un bloqueo: 2 peticiones.
export async function getTaskContext(token: string, taskId: string): Promise<TaskContext> {
  const [task, comments] = await Promise.all([
    cu<{ name: string; status?: { status: string }; text_content?: string; description?: string }>(
      token,
      `/task/${taskId}`
    ),
    cu<{ comments: { comment_text: string; user?: { username: string }; date: string }[] }>(
      token,
      `/task/${taskId}/comment`
    )
  ]);
  return {
    name: task.name,
    status: task.status?.status ?? '',
    description: task.text_content ?? task.description ?? '',
    comments: (comments.comments ?? []).map((c) => ({
      author: c.user?.username ?? '—',
      text: c.comment_text,
      date: Number(c.date)
    }))
  };
}

/** ¿Sigue existiendo la tarea? (atasco 12 de la simulación SEO, 27 nov 2026). 1 petición. Solo «no existe» cuando ClickUp
 * responde 404 o «Task not found»; cualquier otro error (red, 401, 429) lanza, para no cancelar nada por un fallo pasajero. */
export async function taskExists(token: string, taskId: string): Promise<boolean> {
  const res = await cuFetch(`${BASE_URL}/task/${encodeURIComponent(taskId)}`, { headers: { Authorization: token }, cache: 'no-store' });
  if (res.ok) return true;
  if (res.status === 404) return false;
  const err = await errorFrom(res);
  if (/ITEM_013|not found/i.test(err.message)) return false;
  throw err;
}

// Estados de una lista concreta (algunas listas no traen "statuses" en la consulta del espacio): 1 petición.
export async function getListStatuses(token: string, listId: string): Promise<ClickUpStatus[]> {
  const list = await cu<{ statuses?: { status: string; type: string }[] }>(token, `/list/${listId}`);
  return (list.statuses ?? []).map((x) => ({ status: x.status, type: x.type }));
}

// ---------------------------------------------------------------------------
// Vigilancia de tareas (paso 6C): consulta agrupada de lo creado o actualizado
// ---------------------------------------------------------------------------

export type WatchTask = {
  id: string;
  name: string;
  url: string;
  description: string;
  markdown: string; // descripción en Markdown (para comparar con la del encargo y guardarla igual que se creó)
  statusName: string;
  statusType: string;
  listId: string;
  listName: string;
  assignees: { id: string; username: string }[];
  creatorId: string | null;
  createdMs: number;
  updatedMs: number;
  closedMs: number | null; // fecha de cierre o de hecho, si la tiene
  dueMs: number | null;
  priority: number | null;
  // Campos personalizados de tipo desplegable: id del campo → id y texto de la opción elegida.
  dropdowns: Record<string, { optionId: string; label: string; fieldName: string }>;
};

type RawWatchTask = {
  id: string;
  name: string;
  url: string;
  description?: string;
  text_content?: string;
  markdown_description?: string;
  status?: { status: string; type?: string };
  list?: { id: string; name: string };
  assignees?: { id: number; username?: string }[];
  creator?: { id: number };
  date_created?: string;
  date_updated?: string;
  date_closed?: string | null;
  date_done?: string | null;
  due_date?: string | null;
  priority?: { id?: string } | null;
  custom_fields?: {
    id: string;
    name: string;
    type: string;
    value?: unknown;
    type_config?: { options?: { id: string; name?: string; label?: string; orderindex?: number }[] };
  }[];
};

function toWatchTask(t: RawWatchTask): WatchTask {
  const dropdowns: WatchTask['dropdowns'] = {};
  for (const f of t.custom_fields ?? []) {
    if (f.type !== 'drop_down' || f.value === undefined || f.value === null || f.value === '') continue;
    const opts = f.type_config?.options ?? [];
    // ClickUp devuelve el valor como posición (orderindex) o como id de la opción.
    const o = opts.find((x) => x.id === f.value) ?? opts.find((x) => x.orderindex === Number(f.value));
    if (o) dropdowns[f.id] = { optionId: o.id, label: o.name ?? o.label ?? '', fieldName: f.name };
  }
  const prio = Number(t.priority?.id);
  return {
    id: t.id,
    name: t.name,
    url: t.url,
    description: (t.text_content || t.description || '').trim(),
    markdown: (t.markdown_description || t.text_content || t.description || '').trim(),
    statusName: t.status?.status ?? '',
    statusType: t.status?.type ?? '',
    listId: t.list?.id ?? '',
    listName: t.list?.name ?? '—',
    assignees: (t.assignees ?? []).map((a) => ({ id: String(a.id), username: a.username ?? '' })),
    creatorId: t.creator?.id != null ? String(t.creator.id) : null,
    createdMs: Number(t.date_created) || 0,
    updatedMs: Number(t.date_updated) || 0,
    closedMs: Number(t.date_closed || t.date_done) || null,
    dueMs: t.due_date ? Number(t.due_date) : null,
    priority: prio >= 1 && prio <= 4 ? prio : null,
    dropdowns
  };
}

// UNA consulta de workspace (paginada de 100 en 100) con las tareas creadas o actualizadas desde un
// instante, en los espacios dados. Con updatedAfterMs = null, todas las abiertas (lectura inicial).
export async function fetchWatchTasks(
  token: string,
  workspaceId: string,
  opts: { spaceIds: string[]; updatedAfterMs: number | null }
): Promise<{ tasks: WatchTask[]; truncated: boolean; requests: number }> {
  const tasks: WatchTask[] = [];
  let requests = 0;
  for (let page = 0; ; page++) {
    if (page >= MAX_TASK_PAGES) return { tasks, truncated: true, requests };
    const q = new URLSearchParams();
    q.set('page', String(page));
    q.set('subtasks', 'true');
    q.set('include_closed', opts.updatedAfterMs !== null ? 'true' : 'false');
    // Misma petición, con la descripción también en Markdown: la vigilancia la compara con la del encargo (23 nov).
    q.set('include_markdown_description', 'true');
    for (const s of opts.spaceIds) q.append('space_ids[]', s);
    if (opts.updatedAfterMs !== null) {
      q.set('date_updated_gt', String(opts.updatedAfterMs));
      q.set('order_by', 'updated');
      // De la más antigua a la más reciente: si hay más páginas de las que se leen, lo que queda
      // fuera son los cambios más nuevos, que entran en la pasada siguiente (el cursor avanza
      // solo hasta lo leído). En orden descendente se perdían los más antiguos.
      q.set('reverse', 'true');
    }
    const res = await cu<{ tasks: RawWatchTask[] }>(token, `/team/${workspaceId}/task?${q.toString()}`);
    requests++;
    tasks.push(...res.tasks.map(toWatchTask));
    if (res.tasks.length < 100) return { tasks, truncated: false, requests };
  }
}

// --- Base de conocimiento (20 nov 2026) ---------------------------------------------------------------------------
// UNA consulta de workspace (paginada de 100 en 100) con todas las tareas de un espacio, abiertas y cerradas, con la
// descripción en Markdown. La usa la importación de la base de conocimiento (lib/operaciones/kb-import.ts). Los adjuntos
// (clips de vídeo) no vienen en esta consulta: pedirlos sería una petición por tarea, así que se guarda el enlace a la
// tarea original, donde siguen.
export type KbSourceTask = { id: string; name: string; url: string; markdown: string; listName: string; folderName: string; updatedMs: number };
type RawKbTask = {
  id: string;
  name: string;
  url: string;
  markdown_description?: string;
  description?: string;
  text_content?: string;
  list?: { id: string; name: string };
  folder?: { id: string; name: string; hidden?: boolean };
  date_updated?: string;
};

export async function fetchSpaceTasksForKb(token: string, workspaceId: string, spaceId: string): Promise<{ tasks: KbSourceTask[]; truncated: boolean; requests: number }> {
  const tasks: KbSourceTask[] = [];
  let requests = 0;
  for (let page = 0; ; page++) {
    if (page >= MAX_TASK_PAGES) return { tasks, truncated: true, requests };
    const q = new URLSearchParams();
    q.set('page', String(page));
    q.set('subtasks', 'true');
    q.set('include_closed', 'true');
    q.set('include_markdown_description', 'true');
    q.append('space_ids[]', spaceId);
    const res = await cu<{ tasks: RawKbTask[] }>(token, `/team/${workspaceId}/task?${q.toString()}`);
    requests++;
    for (const t of res.tasks) {
      tasks.push({
        id: t.id,
        name: t.name,
        url: t.url,
        markdown: t.markdown_description || t.text_content || t.description || '',
        listName: t.list?.name ?? '',
        folderName: t.folder && !t.folder.hidden ? t.folder.name : '',
        updatedMs: Number(t.date_updated) || 0
      });
    }
    if (res.tasks.length < 100) return { tasks, truncated: false, requests };
  }
}

/** Adjuntos de una tarea (1 petición). Solo para las tareas sin descripción de la importación de conocimiento. */
export async function getTaskAttachments(token: string, taskId: string): Promise<{ title: string; url: string }[]> {
  const t = await cu<{ attachments?: { title?: string; url?: string; extension?: string }[] }>(token, `/task/${taskId}`);
  return (t.attachments ?? []).filter((a) => a.url).map((a) => ({ title: a.title || `Adjunto${a.extension ? ` (${a.extension})` : ''}`, url: String(a.url) }));
}

export type TaskFile = { title: string; url: string; extension: string; mimeType: string; bytes: number | null };

/**
 * Adjuntos de una tarea con su tipo y tamaño (1 petición, con el contador). Para «vídeo → borrador de conocimiento»: la
 * URL que devuelve ClickUp lleva el token firmado (da acceso y caduca), así que solo se usa para descargar al momento y
 * nunca se guarda ni se registra.
 */
export async function getTaskFiles(token: string, taskId: string): Promise<TaskFile[]> {
  const t = await cu<{ attachments?: { title?: string; url?: string; extension?: string; mimetype?: string; size?: number | string }[] }>(token, `/task/${encodeURIComponent(taskId)}`);
  return (t.attachments ?? [])
    .filter((a) => a.url)
    .map((a) => {
      const size = Number(a.size);
      return { title: a.title || 'Adjunto', url: String(a.url), extension: String(a.extension ?? '').toLowerCase(), mimeType: String(a.mimetype ?? '').toLowerCase(), bytes: Number.isFinite(size) && size > 0 ? size : null };
    });
}

/** F1: únicamente hilos de la misma conexión y ventana del último cierre. */
export async function readPrivateClosureComments(
  token: string, workspaceId: string, threadId: string, earliestMs: number, signal?: AbortSignal,
  heartbeat?: () => Promise<void>,
) {
  const path = '/task/' + encodeURIComponent(threadId);
  signal?.throwIfAborted();
  const task = await cu<{ team_id?: unknown }>(token, path);
  if (!workspaceId || String(task.team_id) !== workspaceId) throw new Error('Hilo fuera de la cuenta configurada');
  return collectTaskComments(earliestMs, async (cursor) => {
    signal?.throwIfAborted();
    await heartbeat?.();
    const query = cursor ? '?' + new URLSearchParams(cursor).toString() : '';
    return cu<unknown>(token, path + '/comment' + query);
  });
}
