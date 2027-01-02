import 'server-only';

// Núcleo · puerto de ejecuciones (30 dic 2026; docs/web/DISENO-EJECUCIONES.md §3). Un módulo pide aquí que Brain haga un
// trabajo y otro lo ejecuta, sin conocerse: SEO pide «pon estos enlaces» y Web los pone. El motor, sus tablas y sus recetas
// son del módulo que ejecuta. Este archivo no importa módulos ni guarda nada.

/** Cómo va, en una palabra. Es lo que el módulo que pide guarda en su fila. */
export type ExecState = 'programada' | 'preparando' | 'lista' | 'aplicando' | 'pausada' | 'por_revisar' | 'deshaciendo' | 'aceptada' | 'deshecha' | 'cancelada' | 'fallida';
/** Estados en los que el trabajo sigue vivo: ni se pide otro ni la tarea se da por hecha. */
export const EXEC_OPEN: readonly ExecState[] = ['programada', 'preparando', 'lista', 'aplicando', 'pausada', 'por_revisar', 'deshaciendo'];

export type ExecOrigin = { kind: 'seo_task' | 'panel' | 'chat' | 'audio' | 'correo'; ref: string | null };
export type ExecBy = { userId: number; name: string };
export type ExecRequest = {
  recipe: string;
  projectId: string;
  clientId: string | null;
  /** Web pública del proyecto: solo se trabaja en una web conectada con ese dominio. */
  webUrl: string | null;
  title: string;
  origin: ExecOrigin;
  input: Record<string, unknown>;
  by: ExecBy;
  /** Cuándo empezar y cuándo deshacerlo solo (promociones con fecha). */
  runAt?: Date | null;
  revertAt?: Date | null;
};
export type ExecAvailability = { ok: true; siteId: string; /** Enseña los cambios antes de publicarlos. */ antes: boolean; /** Es una web de pruebas: aquí se puede ensayar lo que aún no se ofrece a clientes. */ pruebas?: boolean } | { ok: false; reason: 'sin_web' | 'sin_conectar' | 'apagado' | 'no_sabe' | 'pausada'; message: string; href?: string; /** Qué dice el enlace. */ enlace?: string };
export type ExecCounts = { total: number; hechos: number; dudosos: number; omitidos: number; fallidos: number };
export type ExecSummary = { id: string; state: ExecState; recipe: string; title: string; counts: ExecCounts; /** Qué se ha cambiado, cuando contar páginas no basta: «3 páginas, 7 enlaces». */ cambiado?: string | null; error: string | null; updatedAt: string };

/** `parar`: no es por este trabajo (la web está ocupada, no queda presupuesto): pedir otro ahora daría lo mismo. */
export type ExecRequested = { ok: true; id: string } | { ok: false; error: string; parar?: boolean; /** Pasará igual con cualquier encargo de ese tipo. */ deLaReceta?: boolean };
export type ExecProvider = {
  availability: (tenantId: string, q: { projectId: string; clientId: string | null; webUrl: string | null; recipe: string }) => Promise<ExecAvailability>;
  request: (tenantId: string, r: ExecRequest) => Promise<ExecRequested>;
  summary: (tenantId: string, id: string) => Promise<ExecSummary | null>;
};
export type ExecEvent = { tenantId: string; id: string; origin: ExecOrigin; state: ExecState; counts: ExecCounts; by: ExecBy | null; note: string | null; /** Páginas en las que quedó puesto. */ urls: string[]; /** Páginas que una persona tiene que hacer. */ pendientes: string[]; /** Páginas que están bien como están, con su motivo. */ bien?: { url: string; motivo: string }[]; projectId?: string | null; /** Páginas que ahora viven en otra dirección, o que han vuelto a la suya. */ movidas?: { de: string; a: string; deshecha: boolean }[] };

const G = globalThis as unknown as { __kijuExec?: Map<string, ExecProvider>; __kijuExecOn?: Map<string, (e: ExecEvent) => Promise<void>> };

export function registerExecutionProvider(domain: 'web', p: ExecProvider): void {
  (G.__kijuExec ??= new Map()).set(domain, p);
}
/** Quien pidió el trabajo se entera de cada cambio. Uno por tipo de origen. */
export function onExecution(originKind: ExecOrigin['kind'], fn: (e: ExecEvent) => Promise<void>): void {
  (G.__kijuExecOn ??= new Map()).set(originKind, fn);
}
/** Avisa a quien lo pidió. Si falla, el trabajo ya hecho no se pierde. */
export async function emitExecution(e: ExecEvent): Promise<void> {
  try {
    await G.__kijuExecOn?.get(e.origin.kind)?.(e);
  } catch (err) {
    console.error('[ejecuciones] aviso a quien lo pidió:', err instanceof Error ? err.message : err);
  }
}

const TIMEOUT_MS = 4_000;
const NO_DISPONIBLE: ExecAvailability = { ok: false, reason: 'apagado', message: 'Ahora mismo Brain no puede hacerlo. Puedes hacerlo a mano.' };

/**
 * ¿Puede hacerlo Brain? Nunca lanza ni espera de más: si el módulo que ejecuta falla, quien pregunta sigue funcionando y
 * la tarea se hace a mano.
 */
export async function canExecute(domain: 'web', tenantId: string, q: Parameters<ExecProvider['availability']>[1]): Promise<ExecAvailability> {
  const p = G.__kijuExec?.get(domain);
  if (!p) return NO_DISPONIBLE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p.availability(tenantId, q), new Promise<ExecAvailability>((r) => { timer = setTimeout(() => r(NO_DISPONIBLE), TIMEOUT_MS); })]);
  } catch (e) {
    console.error('[ejecuciones] disponibilidad:', e instanceof Error ? e.message : e);
    return NO_DISPONIBLE;
  } finally {
    clearTimeout(timer);
  }
}
export async function requestExecution(domain: 'web', tenantId: string, r: ExecRequest): Promise<ExecRequested> {
  const p = G.__kijuExec?.get(domain);
  return p ? p.request(tenantId, r) : { ok: false, error: 'Ahora mismo Brain no puede hacerlo.', parar: true };
}
/** En qué estado está de verdad. null: ya no existe. undefined: ahora no se puede saber, y no se toca nada. */
export async function executionState(domain: 'web', tenantId: string, id: string): Promise<ExecState | null | undefined> {
  const p = G.__kijuExec?.get(domain);
  if (!p) return undefined;
  try {
    return (await p.summary(tenantId, id))?.state ?? null;
  } catch {
    return undefined;
  }
}
export async function executionSummary(domain: 'web', tenantId: string, id: string): Promise<ExecSummary | null> {
  try {
    return (await G.__kijuExec?.get(domain)?.summary(tenantId, id)) ?? null;
  } catch {
    return null;
  }
}
