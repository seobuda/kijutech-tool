import 'server-only';

// Módulo Web · ver cómo queda la página (1 ene 2027; docs/web/habilidades/PLAN-TANDA-C-VER.md). Google la abre en un móvil antes y
// después del cambio, en una tarea aparte: tarda hasta un minuto. Aquí se pide, se guarda y se compara.
import { and, asc, eq, inArray, isNotNull, lt, ne, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webRunItems, webRunShots, webRuns, type WebRun, type WebRunItem } from '@/lib/db/schema';
import { speedSource } from '@/lib/core/capabilities';
import { enqueueJob } from '@/lib/core/jobs';
import { RECETAS } from '@/lib/web/runs/recetas';
import { avisosDe, ESPERA_MS, ilegiblesNuevos, MAX_VISTAS, type Cifras } from '@/lib/web/runs/ver-rules';

export const VER_JOB = 'web.run.ver';
/** Lo que pueden ocupar todas las imágenes juntas. */
const TOPE_BYTES = 150 * 1_048_576;
const DIA_MS = 86_400_000;
type Fase = 'antes' | 'despues';
// Nunca la imagen: la pantalla se refresca cada pocos segundos.
const SIN_IMAGEN = { id: webRunShots.id, itemId: webRunShots.itemId, attempt: webRunShots.attempt, phase: webRunShots.phase, status: webRunShots.status, expiresAt: webRunShots.expiresAt, metrics: webRunShots.metrics, width: webRunShots.width, height: webRunShots.height, tiene: sql<boolean>`${webRunShots.data} IS NOT NULL` };
export type Captura = { id: string; itemId: string; attempt: number; phase: Fase; status: string; expiresAt: Date; metrics: Record<string, unknown> | null; width: number | null; height: number | null; tiene: boolean };
export const capturasDe = (runId: string): Promise<Captura[]> => db.select(SIN_IMAGEN).from(webRunShots).where(eq(webRunShots.runId, runId));

const esperando = (s: Captura | undefined, ahora: Date) => s?.status === 'pendiente' && s.expiresAt > ahora;
const cifras = (s: Captura | undefined) => (s?.status === 'vista' ? (s.metrics as Cifras) : null);
export type VistaDe = { antes?: Captura; despues?: Captura; mirando: boolean; /** Se intentó y no se pudo. */ sinVer: boolean; /** Se ve cómo está, pero no si ha empeorado. */ sinComparar: boolean; /** Tiene que verlo una persona. */ mirar: boolean; avisos: string[]; /** Textos que antes se leían y ahora no. */ ilegible: boolean };
/** Lo que se sabe del aspecto de un cambio, en su último intento. */
export function vistaDe(capturas: Captura[], it: Pick<WebRunItem, 'id' | 'attempts'>, ahora = new Date()): VistaDe | null {
  const suyas = capturas.filter((c) => c.itemId === it.id && c.attempt === it.attempts);
  if (!suyas.length) return null;
  const antes = suyas.find((c) => c.phase === 'antes');
  const despues = suyas.find((c) => c.phase === 'despues');
  const mirando = esperando(despues, ahora);
  const sinVer = Boolean(despues) && despues!.status !== 'vista' && !mirando;
  const sinComparar = despues?.status === 'vista' && !(cifras(antes)?.ilegibles && cifras(despues)?.ilegibles);
  const avisos = avisosDe(cifras(antes), cifras(despues));
  return { antes, despues, mirando, sinVer, sinComparar, avisos, mirar: sinVer || sinComparar || avisos.length > 0, ilegible: ilegiblesNuevos(cifras(antes), cifras(despues)).length > 0 };
}

/** Pide una captura. Solo en lo que cambia el aspecto de una página pública, y en las primeras de cada trabajo. */
export async function pedirVista(run: Pick<WebRun, 'id' | 'tenantId' | 'recipe'>, it: Pick<WebRunItem, 'id' | 'url' | 'attempts'>, fase: Fase, portada: string): Promise<void> {
  const receta = RECETAS[run.recipe];
  const fuente = speedSource();
  if (!receta?.aspecto || receta.borrador || !fuente?.ver) return;
  const hay = await capturasDe(run.id);
  if (fase === 'despues' ? !hay.some((c) => c.itemId === it.id && c.attempt === it.attempts) : !hay.some((c) => c.itemId === it.id) && new Set(hay.map((c) => c.itemId)).size >= MAX_VISTAS) return;
  if (!(await fuente.hasKey(run.tenantId))) return;
  const url = it.url && /^https?:\/\//.test(it.url) ? it.url : portada;
  // Con otras por delante en la cola, tarda más en empezar.
  const delante = hay.filter((c) => esperando(c, new Date())).length;
  const [s] = await db.insert(webRunShots).values({ tenantId: run.tenantId, runId: run.id, itemId: it.id, attempt: it.attempts, phase: fase, url, expiresAt: new Date(Date.now() + ESPERA_MS * (1 + delante)) }).onConflictDoNothing().returning({ id: webRunShots.id });
  if (s) await enqueueJob({ tenantId: run.tenantId, kind: VER_JOB, payload: { shotId: s.id }, priority: fase === 'despues' ? 3 : 4, dedupeKey: `${VER_JOB}:${s.id}` });
}
/** ¿Hay que esperar a la foto del antes para poder tocar esta página? */
export async function esperaAntes(run: Pick<WebRun, 'id'>, it: Pick<WebRunItem, 'id' | 'attempts'>): Promise<boolean> {
  return esperando((await capturasDe(run.id)).find((c) => c.itemId === it.id && c.attempt === it.attempts && c.phase === 'antes'), new Date());
}
/** Antes de seguir con la página siguiente se mira cómo han quedado las hechas: un diseño que no se lee no se repite en las demás. */
export async function comoVan(run: Pick<WebRun, 'id' | 'input'>, items: WebRunItem[]): Promise<{ mirando: boolean; malo: { id: string; texto: string } | null }> {
  const capturas = await capturasDe(run.id);
  const hechas = items.filter((i) => i.status === 'comprobado' && i.changes.length).flatMap((i) => { const v = vistaDe(capturas, i); return v ? [{ ...v, url: i.url }] : []; });
  const yaVistos = Array.isArray(run.input.capturasVistas) ? (run.input.capturasVistas as string[]) : [];
  const malo = hechas.find((v) => v.ilegible && !yaVistos.includes(v.despues!.id));
  // Solo espera por la primera: con ella ya se sabe si el diseño funciona en esa web.
  return { mirando: hechas.length === 1 && hechas[0].mirando, malo: malo ? { id: malo.despues!.id, texto: `${malo.url && URL.canParse(malo.url) ? `En ${new URL(malo.url).pathname === '/' ? 'la portada' : new URL(malo.url).pathname}: ` : ''}${malo.avisos[0]}` } : null };
}

/** La tarea aparte: abre la página en Google y guarda lo que ve, si lo que ve sigue siendo lo que se quería ver. */
export async function ver(tenantId: string, shotId: string): Promise<{ estado: string }> {
  const [s] = await db.select({ id: webRunShots.id, runId: webRunShots.runId, itemId: webRunShots.itemId, attempt: webRunShots.attempt, phase: webRunShots.phase, url: webRunShots.url, status: webRunShots.status, createdAt: webRunShots.createdAt }).from(webRunShots).where(and(eq(webRunShots.id, shotId), eq(webRunShots.tenantId, tenantId))).limit(1);
  const fuente = speedSource();
  if (!s || s.status !== 'pendiente') return { estado: 'nada' };
  const cierra = async (v: Partial<typeof webRunShots.$inferInsert>) => {
    await db.update(webRunShots).set({ ...v, updatedAt: new Date() }).where(and(eq(webRunShots.id, s.id), eq(webRunShots.status, 'pendiente')));
    return { estado: v.status! };
  };
  // El tiempo cuenta desde que empieza a mirar, no desde que se pidió.
  await db.update(webRunShots).set({ expiresAt: new Date(Date.now() + ESPERA_MS) }).where(and(eq(webRunShots.id, s.id), eq(webRunShots.status, 'pendiente')));
  const u = new URL(s.url);
  // Distinta en cada captura: ninguna caché puede enseñar la página de antes.
  u.searchParams.set('kiju', Date.now().toString(36));
  let p: Awaited<ReturnType<NonNullable<NonNullable<typeof fuente>['ver']>>> = null;
  let error = 'La página no se ha dejado ver.';
  try {
    p = (await fuente?.ver?.(tenantId, u.toString())) ?? null;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    console.error('[web] ver la página:', error);
  }
  if (!p) return cierra({ status: 'no_vista', error: error.slice(0, 300) });
  if (!(await sigueValiendo(s))) return cierra({ status: 'descartada' });
  const img = p.imagen && (await hazSitio(p.imagen.data.length)) ? p.imagen : null;
  return cierra({ status: 'vista', metrics: { ilegibles: p.ilegibles, pesoKb: p.pesoKb, saltos: p.saltos, lcpMs: p.lcpMs, entera: p.imagen?.entera ?? false } satisfies Cifras, ...(img ? { mime: img.mime, width: img.ancho, height: img.alto, sizeBytes: img.data.length, data: img.data } : {}) });
}
/** Mientras Google la abría, ¿ha cambiado algo? El antes vale si no se ha tocado; el después, si sigue puesto y nadie más la tocó. */
async function sigueValiendo(s: { runId: string; itemId: string; attempt: number; phase: Fase; createdAt: Date }): Promise<boolean> {
  const [it] = await db.select().from(webRunItems).where(eq(webRunItems.id, s.itemId)).limit(1);
  if (!it || it.attempts !== s.attempt) return false;
  if (s.phase === 'antes') return ['pendiente', 'preparado'].includes(it.status) && !it.changes.length;
  if (!['comprobado', 'aceptado'].includes(it.status)) return false;
  if (!it.url) return true;
  const [otro] = await db.select({ id: webRunItems.id }).from(webRunItems).where(and(eq(webRunItems.tenantId, it.tenantId), eq(webRunItems.url, it.url), ne(webRunItems.runId, s.runId), sql`${webRunItems.updatedAt} > ${s.createdAt.toISOString()}::timestamp`, sql`jsonb_array_length(${webRunItems.changes}) > 0`)).limit(1);
  return !otro;
}

const CERRADOS = ['aceptada', 'deshecha', 'cancelada', 'fallida'];
/** Deja sitio quitando las imágenes más viejas de trabajos cerrados. False: no cabe, se guardan solo las cifras. */
async function hazSitio(bytes: number): Promise<boolean> {
  const ocupa = async () => Number((await db.select({ n: sql<string>`coalesce(sum(${webRunShots.sizeBytes}), 0)` }).from(webRunShots).where(isNotNull(webRunShots.data)))[0]?.n ?? 0);
  if ((await ocupa()) + bytes <= TOPE_BYTES) return true;
  const viejas = await db.select({ id: webRunShots.id }).from(webRunShots).innerJoin(webRuns, eq(webRuns.id, webRunShots.runId)).where(and(isNotNull(webRunShots.data), inArray(webRuns.status, CERRADOS))).orderBy(asc(webRunShots.createdAt)).limit(20);
  if (viejas.length) await db.update(webRunShots).set({ data: null, sizeBytes: null, updatedAt: new Date() }).where(inArray(webRunShots.id, viejas.map((v) => v.id)));
  return (await ocupa()) + bytes <= TOPE_BYTES;
}
/** La imagen se borra una semana después de cerrar el trabajo, o al mes. Las cifras se quedan. */
export async function vaciarVistas(tenantId: string, ahora = new Date()): Promise<void> {
  const cerrados = db.select({ id: webRuns.id }).from(webRuns).where(and(eq(webRuns.tenantId, tenantId), inArray(webRuns.status, CERRADOS), lt(webRuns.updatedAt, new Date(ahora.getTime() - 7 * DIA_MS))));
  await db.update(webRunShots).set({ data: null, sizeBytes: null, updatedAt: new Date() }).where(and(eq(webRunShots.tenantId, tenantId), isNotNull(webRunShots.data), or(lt(webRunShots.createdAt, new Date(ahora.getTime() - 30 * DIA_MS)), inArray(webRunShots.runId, cerrados))));
}
export async function imagenDe(tenantId: string, id: string): Promise<{ mime: string; data: Buffer } | null> {
  const [s] = await db.select({ mime: webRunShots.mime, data: webRunShots.data }).from(webRunShots).where(and(eq(webRunShots.id, id), eq(webRunShots.tenantId, tenantId))).limit(1);
  return s?.data && s.mime ? { mime: s.mime, data: s.data } : null;
}
