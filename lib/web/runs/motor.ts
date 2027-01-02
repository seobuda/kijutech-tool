import 'server-only';

// Módulo Web · motor de ejecuciones (30 dic 2026; docs/web/DISENO-EJECUCIONES.md §6). Una página cada vez: prepara, aplica,
// mira la página desde fuera y sigue. Si algo se rompe, lo deshace y para. Se puede cortar en cualquier punto: lo que se manda
// a la web se guarda antes con su clave, y repetir la misma clave no escribe dos veces.
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, lte, notInArray, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs, webRunItems, webRuns, webSites, webSkillNotes, type WebRun, type WebRunItem, type WebSite } from '@/lib/db/schema';
import { AIBudgetError } from '@/lib/ai/budget';
import { extractPage, sameSite } from '@/lib/core/crawl-extract';
import { safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { apuntarMudanzas, type Mudanza } from '@/lib/core/page-moves';
import { emitExecution, EXEC_OPEN, type ExecBy, type ExecOrigin, type ExecState } from '@/lib/core/executions';
import { enqueueJob, ensureScheduleIfMissing } from '@/lib/core/jobs';
import { contextoNegocio, contextoPagina } from '@/lib/web/habilidades/contexto';
import { ErrorConGasto } from '@/lib/web/habilidades/ia';
import { INSTRUCCIONES } from '@/lib/web/habilidades/instrucciones';
import type { HttpFn } from '@/lib/web/http';
import { mirarBorrador, alEscribir } from '@/lib/web/runs/borrador';
import { connection, connectorFor, getSite, getWebSettings, logOperation, WebError } from '@/lib/web/store';
import { comprobarCambios, ConectorError, contenidos, deshacer, operar, sabe, type Cambio } from '@/lib/web/runs/protocolo';
import { capturasDe, comoVan, esperaAntes, pedirVista, vaciarVistas, vistaDe } from '@/lib/web/runs/ver';
import { RECETAS, type Ctx, type Peticion, type Plan, type Publica, type Receta, type Vista } from '@/lib/web/runs/recetas';
import { contar, deformada, EN_MARCHA, FALLOS_SEGUIDOS, forma, hayQueParar, huellaPlan, POR_HACER, puedePasar, rota, type Forma } from '@/lib/web/runs/rules';

export const RUN_JOB = 'web.run';
export const RUN_TICK = 'web.runs.tick';
const TRAMO_MS = 75_000;
/** Una página que escribe y se repasa puede tardar varios minutos: el turno se renueva solo mientras se trabaja en ella. */
const TURNO_MS = 6 * 60_000;
const RENUEVA_MS = 60_000;
export const MAX_PAGINAS = 200;
/** Topes de IA de los trabajos en webs, además del tope general (Enric, 31 dic 2026: todo Brain, 150 $ al mes). */
export const TOPE_TRABAJO_USD = 5;
export const TOPE_DIA_USD = 10;
export const TOPE_MES_USD = 90;
/** Trabajos aceptados hasta que una habilidad recién estrenada deja de enseñar antes lo que va a publicar. */
export const ESTRENO = 3;
/** Puede ser el editor abierto u otro cambio en marcha: para los dos vale esperar y seguir. */
const ocupada = (url: string | null, deshaciendo = false) => {
  const ruta = url && URL.canParse(url) ? new URL(url).pathname : null;
  return `WordPress está ocupado con ${ruta === null ? 'esa página' : ruta === '/' ? 'la portada' : `«${ruta}»`}. Si alguien la tiene abierta, que la cierre. Después, pulsa «Seguir»${deshaciendo ? ' para terminar de deshacer' : ''}.`;
};

export type Deps = { http?: HttpFn; fetcher?: Fetcher; now?: () => Date; /** Solo pruebas. */ origen?: string; tramoMs?: number };
export type Guardado = { peticiones?: Peticion[]; vista?: Vista[]; espera?: Record<string, unknown>; palabras?: number | null; forma?: Forma | null; ya?: boolean; /** Una persona puede desatascarlo escribiendo algo. */ elige?: boolean; /** Está bien como está. */ bien?: boolean; /** Se cortó al escribir: no se sabe si llegó a la web. */ aMedias?: boolean; /** Lo que se mandó sobre una página recién creada: repetirlo tiene que ser idéntico. */ mandadas?: Record<number, Peticion>; /** Lo que se esperaba en el intento anterior, si la persona pidió cambiarlo. */ previa?: Record<string, unknown>; /** Veces que se deshizo a medias: con la clave de antes el plugin contestaría sin escribir. */ vuelta?: number };
export type Hecho = Cambio & { deshecho?: boolean; /** Alguien lo editó después: ya no se intenta. */ divergido?: boolean; /** Por qué no se pudo deshacer. */ fallo?: string };
const aviso = (que: string) => (e: unknown) => console.error(`[web] ${que}:`, e instanceof Error ? e.message : e);

// --- Pasos del trabajo --------------------------------------------------------------------------------------------------

export async function leerRun(tenantId: string, id: string): Promise<WebRun | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await db.select().from(webRuns).where(and(eq(webRuns.id, id), eq(webRuns.tenantId, tenantId))).limit(1);
  return r ?? null;
}
/** ¿Se enseña antes de publicar? Siempre en las que lo piden, y en los primeros trabajos de una recién estrenada. */
export const veAntes = (run: Pick<WebRun, 'recipe' | 'input'>): boolean => Boolean(RECETAS[run.recipe]?.antes) || run.input.verAntes === true;
/** Se cuenta en cada web: que salga bien en la de un cliente no dice nada del diseño de otra. */
export async function deEstreno(tenantId: string, siteId: string, receta: Receta): Promise<boolean> {
  if (receta.antes || !receta.estreno) return false;
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(webRuns).where(and(eq(webRuns.tenantId, tenantId), eq(webRuns.siteId, siteId), eq(webRuns.recipe, receta.key), eq(webRuns.status, 'aceptada')));
  return Number(r?.n ?? 0) < ESTRENO;
}
export const leerItems = (runId: string): Promise<WebRunItem[]> => db.select().from(webRunItems).where(eq(webRunItems.runId, runId)).orderBy(asc(webRunItems.position));

/** Cambia el estado si sigue en el que se cree. Devuelve null si otro se adelantó. */
export async function mover(run: WebRun, a: ExecState, patch: Partial<typeof webRuns.$inferInsert> = {}, by: ExecBy | null = null): Promise<WebRun | null> {
  if (!puedePasar(run.status as ExecState, a)) return null;
  const [r] = await db.update(webRuns).set({ ...patch, status: a, updatedAt: new Date() }).where(and(eq(webRuns.id, run.id), eq(webRuns.status, run.status))).returning();
  if (!r) return null;
  await avisar(r, by);
  return r;
}
async function avisar(r: WebRun, by: ExecBy | null): Promise<void> {
  const items = await leerItems(r.id);
  const bien = items.filter((i) => i.url && i.status === 'omitido' && (i.payload as Guardado).bien);
  let movidas = mudanzasDe(items);
  if (movidas.length && r.projectId) movidas = await apuntarMudanzas(r.tenantId, r.projectId, movidas).catch((e) => (aviso('direcciones nuevas')(e), movidas));
  await emitExecution({
    tenantId: r.tenantId, id: r.id, origin: { kind: r.originKind as ExecOrigin['kind'], ref: r.originRef }, state: r.status as ExecState, counts: contar(items), by, note: r.error,
    urls: items.filter((i) => ['comprobado', 'aceptado'].includes(i.status) && i.url).map((i) => i.url!),
    // Todo lo que no está hecho y comprobado: también lo omitido y lo que no llegó a empezar.
    pendientes: items.filter((i) => !['comprobado', 'aceptado'].includes(i.status) && !bien.includes(i) && i.url).map((i) => i.url!),
    bien: bien.map((i) => ({ url: i.url!, motivo: i.reason ?? '' })),
    projectId: r.projectId, movidas
  });
}
/** Las páginas que este trabajo ha llevado a otra dirección, según lo que hay puesto ahora. */
function mudanzasDe(items: WebRunItem[]): Mudanza[] {
  return items.flatMap((i) => {
    const m = (i.payload as Guardado).espera?.muda as { de: string; a: string } | undefined;
    const c = m && (i.changes as unknown as Hecho[]).find((x) => x.op === 'contenido.mudar');
    return c ? [{ de: m.de, a: m.a, deshecha: Boolean(c.deshecho) }] : [];
  });
}
export async function encolar(r: Pick<WebRun, 'id' | 'tenantId'>, enMs = 0): Promise<void> {
  // La clave lleva la hora: el trabajo en curso no impide encolar su continuación. El turno evita que coincidan dos.
  await enqueueJob({ tenantId: r.tenantId, kind: RUN_JOB, payload: { runId: r.id }, priority: 5, runAt: new Date(Date.now() + enMs), dedupeKey: `${RUN_JOB}:${r.id}:${Math.floor(Date.now() / 1000)}` });
}

export type Nuevo = { siteId: string; projectId: string | null; clientId: string | null; recipe: string; title: string; origin: ExecOrigin; input: Record<string, unknown>; by: ExecBy; runAt?: Date | null; revertAt?: Date | null };
/** Crea el trabajo. Quien lo pide ya ha pasado su permiso: el clic es la aprobación, salvo en las recetas que se ven antes. */
export async function crearRun(tenantId: string, n: Nuevo): Promise<WebRun> {
  const receta = RECETAS[n.recipe];
  if (!receta) throw new WebError('Brain todavía no sabe hacer ese trabajo.');
  const vistos = new Set<string>();
  const entradas = receta.entradas(n.input).filter((e) => !vistos.has(e.clave) && vistos.add(e.clave));
  if (!entradas.length) throw new WebError('No hay ninguna página en la que trabajar.');
  if (entradas.length > MAX_PAGINAS) throw new WebError(`Como mucho ${MAX_PAGINAS} páginas de una vez.`);
  const programada = Boolean(n.runAt && n.runAt.getTime() > Date.now());
  const estreno = await deEstreno(tenantId, n.siteId, receta);
  const antes = receta.antes || estreno || n.input.verAntes === true;
  const run = await db.transaction(async (tx) => {
    const [r] = await tx
      .insert(webRuns)
      .values({
        tenantId, siteId: n.siteId, projectId: n.projectId, clientId: n.clientId, recipe: receta.key, recipeVersion: receta.version, skillHash: Object.hasOwn(INSTRUCCIONES, receta.key) ? INSTRUCCIONES[receta.key].huella : null, originKind: n.origin.kind, originRef: n.origin.ref, title: n.title.slice(0, 300),
        status: programada ? 'programada' : antes ? 'preparando' : 'aplicando', input: estreno ? { ...n.input, verAntes: true } : n.input, requestedBy: n.by.name.slice(0, 120), requestedByUserId: n.by.userId, runAt: n.runAt ?? null, revertAt: n.revertAt ?? null,
        ...(antes ? {} : { approvedBy: n.by.name.slice(0, 120), approvedByUserId: n.by.userId, approvedAt: new Date() })
      })
      .onConflictDoNothing()
      .returning();
    if (!r) throw new WebError('Brain ya está con esto.');
    await tx.insert(webRunItems).values(entradas.map((e, i) => ({ runId: r.id, tenantId, position: i, targetKey: e.clave.slice(0, 300), url: e.url, label: e.etiqueta.slice(0, 300), input: e.datos })));
    return r;
  });
  await ensureScheduleIfMissing(tenantId, RUN_TICK, '', 5);
  if (!programada) await encolar(run);
  await avisar(run, n.by);
  return run;
}

// --- La página desde fuera -----------------------------------------------------------------------------------------------

export async function mirar(fetcher: Fetcher, url: string, fresca: boolean): Promise<Publica & { palabras: number }> {
  let u = url;
  for (let i = 0; i < 5; i++) {
    const conVer = fresca ? `${u}${u.includes('?') ? '&' : '?'}kiju=${Date.now().toString(36)}` : u;
    const r = await fetcher(conVer);
    if (r.location && r.status >= 300 && r.status < 400) {
      const sig = new URL(r.location, conVer);
      sig.searchParams.delete('kiju');
      // La web se queda sin el parámetro: volver a ponerlo sería un bucle.
      if (sig.toString() === u) fresca = false;
      u = sig.toString();
      continue;
    }
    return { status: r.status, html: r.body, finalUrl: u, palabras: r.body ? (extractPage(r.body, u).wordCount ?? 0) : 0 };
  }
  return { status: 310, html: null, finalUrl: u, palabras: 0 };
}

/** El código de la página para las recetas. Null: no se ha podido abrir. */
const comoLaVen = (fetcher: Fetcher) => async (url: string): Promise<string | null> => {
  const r = await mirar(fetcher, url, true).catch(() => null);
  return r?.status === 200 ? r.html : null;
};
/** Lo que una receta puede mirar de la web antes de decidir. */
function miradas(fetcher: Fetcher, http: HttpFn, sitio: Ctx['sitio']): Pick<Ctx, 'publica' | 'estado' | 'publicadas'> {
  let todo: ReturnType<typeof contenidos> | null = null;
  return {
    publica: comoLaVen(fetcher),
    estado: async (url) => { const r = await mirar(fetcher, url, sameSite(url, sitio.origin)).catch(() => null); return { status: r?.status ?? 0, finalUrl: r?.finalUrl ?? url }; },
    publicadas: async () => (await (todo ??= contenidos(http, sitio))).filter((c) => c.estado === 'publish')
  };
}

// --- Un tramo ----------------------------------------------------------------------------------------------------------

/** Fallos que son de la web entera, no de una página: se para y se dice. */
const DE_LA_WEB = new Set(['kiju_solo_lectura', 'kiju_sin_configurar', 'rest_no_route', 'kiju_caducada']);
const deLaWeb = (e: ConectorError) => (e.code !== null && DE_LA_WEB.has(e.code)) || e.status === 401;
const A_MANO = new Set(['kiju_sin_capacidad', 'kiju_no_editable', 'kiju_no_objeto']);

type Turno = { negocio: string; /** Lo que declara el plugin de esa web. */ capacidades: string[]; run: WebRun; receta: Receta; ctx: Ctx; fetcher: Fetcher; usd: number; sigue: () => Promise<boolean> };
const guarda = (id: string, v: Partial<typeof webRunItems.$inferInsert>) => db.update(webRunItems).set({ ...v, updatedAt: new Date() }).where(eq(webRunItems.id, id));

/** ¿Se puede trabajar en esta web ahora? Se mira al empezar cada tramo: apagarla para también lo que está en marcha. */
export async function webLista(tenantId: string, site: WebSite | null, recipe: string): Promise<string | null> {
  const s = await getWebSettings(tenantId);
  if (!s.enabled) return 'Los trabajos en webs están apagados en Webs → Ajustes.';
  if (!site) return 'Esa web ya no está en Brain.';
  if (site.status === 'pausada') return 'La web está en pausa.';
  if (!site.execEnabled) return 'Los trabajos de Brain están apagados en esta web.';
  if (site.recipesOff.includes(recipe)) return 'Este tipo de trabajo está apagado en esta web.';
  if (RECETAS[recipe]?.fase === 'en_prueba' && !site.testSite) return 'Brain todavía está aprendiendo a hacer esto: de momento, a mano.';
  if (site.ownership === 'cliente' && !site.clientId) return 'La web no tiene cliente: asígnalo antes de tocarla.';
  return null;
}

/** Avanza un trabajo. Devuelve si queda algo por hacer. */
export async function avanzar(tenantId: string, runId: string, deps: Deps = {}, signal?: AbortSignal): Promise<{ sigue: boolean; estado: string }> {
  const testigo = randomUUID();
  const ahora = deps.now?.() ?? new Date();
  const [run] = await db.transaction(async (tx) => {
    // Con varios trabajadores, dos trabajos de la misma web podrían coger turno en el mismo instante.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('web_run'), hashtext(site_id::text)) FROM web_runs WHERE id = ${runId}`);
    return tx
    .update(webRuns)
    .set({ leaseToken: testigo, leaseUntil: new Date(ahora.getTime() + TURNO_MS) })
    .where(and(
      eq(webRuns.id, runId), eq(webRuns.tenantId, tenantId), inArray(webRuns.status, [...EN_MARCHA]), or(isNull(webRuns.leaseUntil), lte(webRuns.leaseUntil, ahora)),
      // De uno en uno por web: dos trabajos a la vez se pisarían.
      sql`NOT EXISTS (SELECT 1 FROM web_runs o WHERE o.site_id = ${webRuns.siteId} AND o.id <> ${webRuns.id} AND o.lease_until > ${ahora.toISOString()}::timestamp)`
    ))
    .returning();
  });
  if (!run) return { sigue: false, estado: 'ocupado' };
  const sigue = async () => {
    if (signal?.aborted) return false;
    const r = await db.update(webRuns).set({ leaseUntil: new Date((deps.now?.() ?? new Date()).getTime() + TURNO_MS) }).where(and(eq(webRuns.id, runId), eq(webRuns.leaseToken, testigo), eq(webRuns.status, run.status))).returning({ id: webRuns.id });
    return r.length > 0;
  };
  const latido = setInterval(() => void sigue().catch(aviso(`turno ${runId}`)), RENUEVA_MS);
  let queda = false;
  try {
    const site = await getSite(tenantId, run.siteId);
    const receta = RECETAS[run.recipe];
    // Deshacer se puede siempre, aunque la web o la receta se hayan apagado después.
    const no = run.status === 'deshaciendo' ? (site ? null : 'Esa web ya no está en Brain.') : ((await webLista(tenantId, site, run.recipe)) ?? (run.input.soloPruebas === true && !site?.testSite ? 'Este trabajo todavía es solo para webs de pruebas.' : null));
    const conn = site && connectorFor(site);
    const c = await connection(tenantId);
    const http = deps.http ?? (c.mode === 'real' ? c.http : null);
    const pega = no ?? (!receta ? 'Brain ya no tiene ese tipo de trabajo.' : !conn ? 'La web no está conectada.' : !http ? 'Los trabajos en webs están en modo de prueba.' : run.status === 'aplicando' && !run.approvedByUserId ? 'Falta el visto bueno de una persona.' : null);
    if (pega || !conn || !http || !site) return parar(run, pega ?? 'No se puede trabajar en esta web.');
    const origen = deps.origen ?? conn.origin;
    const sitio = { ...conn, origin: origen };
    const saber = await contextoNegocio(run, site.env);
    const t: Turno = {
      negocio: saber.negocio, capacidades: Array.isArray(site.env?.capacidades) ? (site.env.capacidades as string[]) : [], run, receta, fetcher: deps.fetcher ?? safeFetcher, usd: 0, sigue,
      ctx: { ...miradas(deps.fetcher ?? safeFetcher, http, sitio), puede: (op) => sabe(t.capacidades, [op]), http, sitio, origen, q: { tenantId, projectId: run.projectId }, gasto: (u) => void (t.usd += u), nota: null, conocido: saber.conocido }
    };
    const fin = Date.now() + (deps.tramoMs ?? TRAMO_MS);
    const r = run.status === 'deshaciendo' ? await tramoDeshacer(t, fin) : await tramoHacer(t, fin);
    queda = r.sigue && r.estado !== 'cede';
    return r;
  } catch (e) {
    if (e instanceof AIBudgetError) return parar(run, 'Se ha llegado al tope de gasto de IA. Sigue cuando se renueve.');
    if (e instanceof ConectorError) return parar(run, e.code === 'kiju_ocupada' ? ocupada(null) : e.message);
    aviso(`ejecución ${runId}`)(e);
    return parar(run, 'Ha fallado algo dentro de Brain. Lo hecho está guardado.');
  } finally {
    clearInterval(latido);
    await db.update(webRuns).set({ leaseToken: null, leaseUntil: null }).where(and(eq(webRuns.id, runId), eq(webRuns.leaseToken, testigo)));
    if (!queda) await despertar(run).catch(aviso('siguiente trabajo de la web'));
  }
}
/** Un trabajo aprobado, o que se está deshaciendo, que se quedó sin turno en esta web. El que espera una foto ya tiene el suyo en la cola. */
async function alguienEspera(run: WebRun): Promise<boolean> {
  const [x] = await db.select({ id: webRuns.id }).from(webRuns).where(and(
    eq(webRuns.siteId, run.siteId), sql`${webRuns.id} <> ${run.id}`, inArray(webRuns.status, ['aplicando', 'deshaciendo']), isNull(webRuns.leaseUntil),
    sql`NOT EXISTS (SELECT 1 FROM jobs j WHERE j.kind = ${RUN_JOB} AND j.status IN ('pendiente', 'en_curso') AND j.payload->>'runId' = ${webRuns.id}::text)`
  )).limit(1);
  return Boolean(x);
}
/** Al acabar uno, el siguiente de la misma web no espera a la pasada: antes lo aprobado que lo que se está preparando. */
async function despertar(run: WebRun): Promise<void> {
  const [otro] = await db.select({ id: webRuns.id, tenantId: webRuns.tenantId }).from(webRuns).where(and(eq(webRuns.siteId, run.siteId), sql`${webRuns.id} <> ${run.id}`, inArray(webRuns.status, [...EN_MARCHA]), isNull(webRuns.leaseUntil))).orderBy(sql`(${webRuns.status} = 'preparando')`, asc(webRuns.createdAt)).limit(1);
  if (otro) await encolar(otro);
}
async function parar(run: WebRun, motivo: string): Promise<{ sigue: boolean; estado: string }> {
  await mover(run, 'pausada', { error: motivo.slice(0, 500), failures: 0 });
  return { sigue: false, estado: 'pausada' };
}

const TOPE_ALCANZADO = 'Este trabajo ha llegado a su tope de gasto de IA';
/** Seguir después de llegar al tope es autorizar otro tanto. */
const topeDe = (run: Pick<WebRun, 'input'>) => Math.max(TOPE_TRABAJO_USD, Number(run.input.topeUsd ?? 0) || 0);
async function gastado(run: WebRun, usd: number): Promise<string | null> {
  const total = Number(run.costUsd) + usd;
  if (total >= topeDe(run)) return `${TOPE_ALCANZADO} (${topeDe(run)} $). Lo hecho está guardado. Si sigues, tendrá otros ${TOPE_TRABAJO_USD} $.`;
  // Por la fecha de cada llamada: revisar hoy un trabajo de la semana pasada no lo vuelve a contar.
  const desde = (d: Date) => db.select({ usd: sql<string>`coalesce(sum(${aiJobs.estimatedCost}), 0)` }).from(aiJobs).where(and(eq(aiJobs.tenantId, run.tenantId), gte(aiJobs.createdAt, d), or(like(aiJobs.function, 'web\\_hacer\\_%'), like(aiJobs.function, 'web\\_repasar\\_%')))).then(([r]) => Number(r?.usd ?? 0));
  const hoy = new Date();
  if ((await desde(new Date(hoy.getTime() - 86_400_000))) >= TOPE_DIA_USD) return 'Los trabajos en webs han llegado a su tope de IA de hoy. Sigue mañana.';
  if ((await desde(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1)))) >= TOPE_MES_USD) return 'Los trabajos en webs han llegado a su tope de IA de este mes. Lo que no usa IA sigue funcionando.';
  return null;
}

/** Reserva propia del piloto: preparar solo no puede dejar sin IA a quien pulsa el botón. */
export const PILOTO_DIA_USD = 4;
export const PILOTO_MES_USD = 35;
/** Días que espera un visto bueno lo que preparó el piloto: después, la página ya puede ser otra. */
const CADUCA_MS = 7 * 86_400_000;
const sinBarra = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();
/** ¿Puede el piloto pedir esto ahora? De uno en uno por web y nunca sobre una página que ya espera otro cambio. */
export async function huecoPiloto(tenantId: string, siteId: string, recipe: string, input: Record<string, unknown>): Promise<{ error: string; parar?: boolean } | null> {
  const receta = RECETAS[recipe];
  const abiertos = await db.select({ id: webRuns.id, status: webRuns.status, recipe: webRuns.recipe }).from(webRuns).where(and(eq(webRuns.tenantId, tenantId), eq(webRuns.siteId, siteId), inArray(webRuns.status, [...EXEC_OPEN])));
  if (abiertos.some((r) => r.status === 'programada' || (EN_MARCHA as string[]).includes(r.status))) return { error: 'Brain está terminando otro trabajo en esta web.', parar: true };
  if (receta.alcance === 'web' && abiertos.some((r) => RECETAS[r.recipe]?.alcance === 'web')) return { error: 'Ya hay un cambio de toda la web esperando.' };
  if (abiertos.length) {
    const suyas = new Set(receta.entradas(input).flatMap((e) => (e.url ? [sinBarra(e.url)] : [])));
    const ocupadas = await db.select({ url: webRunItems.url }).from(webRunItems).where(and(inArray(webRunItems.runId, abiertos.map((r) => r.id)), isNotNull(webRunItems.url), notInArray(webRunItems.status, ['omitido', 'descartado', 'deshecho'])));
    if (ocupadas.some((x) => suyas.has(sinBarra(x.url!)))) return { error: 'Alguna de sus páginas ya espera otro cambio.' };
  }
  if (receta.piensa === 'codigo') return null;
  const hoy = new Date();
  const desde = async (d: Date) => Number((await db.select({ usd: sql<string>`coalesce(sum(${webRuns.costUsd}), 0)` }).from(webRuns).where(and(eq(webRuns.tenantId, tenantId), gte(webRuns.createdAt, d), sql`${webRuns.input}->>'piloto' = 'true'`)))[0]?.usd ?? 0);
  if ((await desde(new Date(hoy.getTime() - 86_400_000))) >= PILOTO_DIA_USD) return { error: 'El piloto ha usado la IA que tiene para hoy.' };
  if ((await desde(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1)))) >= PILOTO_MES_USD) return { error: 'El piloto ha usado la IA que tiene para este mes.' };
  return null;
}

async function tramoHacer(t: Turno, fin: number): Promise<{ sigue: boolean; estado: string }> {
  const { run, receta } = t;
  const preparando = run.status === 'preparando';
  let seguidos = run.failures;
  for (let hechas = 0; ; hechas++) {
    const items = await leerItems(run.id);
    const it = items.find((i) => (preparando ? i.status === 'pendiente' : (POR_HACER as string[]).includes(i.status)));
    if (!it) break;
    if (Date.now() > fin) return { sigue: true, estado: run.status };
    // Preparar es largo: lo que una persona ya ha aprobado en esta web va antes. Siempre tras hacer una, para no pararse.
    if (preparando && hechas > 0 && (await alguienEspera(run))) return { sigue: true, estado: 'cede' };
    if (!(await t.sigue())) return { sigue: false, estado: 'cortado' };
    t.usd = 0;
    t.ctx.nota = it.note;
    t.ctx.previa = (it.payload as Guardado).previa ?? null;
    t.ctx.contesta = typeof it.input.contesta === 'string' ? it.input.contesta : null;
    t.ctx.hermanas = items.filter((i) => i.id !== it.id && ['preparado', 'aplicando', 'comprobado', 'aceptado'].includes(i.status)).map((i) => (i.payload as Guardado).espera ?? {});
    try {
      if (it.status === 'pendiente') {
        // Las que se hacen con código no gastan: un tope de IA no las para.
        if (receta.piensa !== 'codigo') {
          const [vivo] = await db.select({ usd: webRuns.costUsd }).from(webRuns).where(eq(webRuns.id, run.id)).limit(1);
          const tope = await gastado({ ...run, costUsd: vivo?.usd ?? run.costUsd }, 0);
          if (tope) return parar(run, tope);
        }
        await preparar(t, it);
        const [listo] = await db.select().from(webRunItems).where(eq(webRunItems.id, it.id)).limit(1);
        if (listo?.status === 'preparado') await pedirVista(run, listo, 'antes', t.ctx.origen).catch(aviso('captura del antes'));
      } else {
        if (it.status === 'preparado') {
          const van = await comoVan(run, items);
          if (van.malo) {
            await db.update(webRuns).set({ input: sql`${webRuns.input} || ${JSON.stringify({ capturasVistas: [...(Array.isArray(run.input.capturasVistas) ? (run.input.capturasVistas as string[]) : []), van.malo.id] })}::jsonb` }).where(eq(webRuns.id, run.id));
            return parar(run, `${van.malo.texto} Míralo antes de seguir con las demás.`);
          }
          if (van.mirando || (await esperaAntes(run, it))) return { sigue: true, estado: 'mirando' };
        }
        const sin = await copiaPrevia(t, items);
        if (sin) return parar(run, sin);
        await aplicar(t, it);
        const [hecho] = await db.select().from(webRunItems).where(eq(webRunItems.id, it.id)).limit(1);
        if (hecho?.status === 'comprobado' && hecho.changes.length) await pedirVista(run, hecho, 'despues', t.ctx.origen).catch(aviso('captura del después'));
      }
      seguidos = 0;
      if (run.failures) await db.update(webRuns).set({ failures: 0 }).where(eq(webRuns.id, run.id));
    } catch (e) {
      if (e instanceof AIBudgetError) throw e;
      if (e instanceof ErrorConGasto) t.usd += e.usd;
      if (!(e instanceof ConectorError)) {
        // Algo de dentro ha fallado en esta página (la IA, una imagen): se aparta y se sigue. Si se repite, no es la página.
        aviso(`ejecución ${run.id}, página ${it.url}`)(e);
        await dejarAMedias(it, 'Brain no ha podido con esta página.');
        await db.update(webRuns).set({ failures: ++seguidos }).where(eq(webRuns.id, run.id));
        if (seguidos >= FALLOS_SEGUIDOS) return parar(run, 'Ha fallado algo dentro de Brain en varias páginas. Lo hecho está guardado.');
        continue;
      }
      if (deLaWeb(e)) return parar(run, e.message);
      if (e.red || e.code === 'kiju_ocupada') {
        // La página queda como estaba: al volver se repite con la misma clave.
        await db.update(webRuns).set({ failures: ++seguidos }).where(eq(webRuns.id, run.id));
        if (seguidos >= FALLOS_SEGUIDOS) return parar(run, e.code === 'kiju_ocupada' ? ocupada(it.url) : `La web no contesta bien. ${e.message}`);
        return { sigue: true, estado: 'reintento' };
      }
      await falloDePagina(it, e, veAntes(run));
      // Con otro plugin fallando al guardar, la siguiente página puede quedar igual: decide una persona.
      if (e.code === 'kiju_a_medias') return parar(run, e.message);
    } finally {
      if (t.usd) await db.update(webRuns).set({ costUsd: sql`${webRuns.costUsd} + ${t.usd.toFixed(6)}::numeric` }).where(eq(webRuns.id, run.id));
    }
    if (!preparando) {
      const rs = resultados(await leerItems(run.id));
      // Tras un «Seguir» se vuelve a contar desde ahí: lo que ya se miró no vuelve a parar.
      const para = hayQueParar(rs.slice(Number(run.input.desde ?? 0)).map((i) => (i.status === 'falta' ? 'falta' : 'bien')));
      if (para) return parar(run, `${para} Míralo antes de seguir.`);
      const roto = rs.find((i) => i.id === it.id && i.verify?.rota);
      if (roto) return parar(run, `Una página se rompió y se ha dejado como estaba: ${roto.reason ?? ''}`);
    }
  }
  const items = await leerItems(run.id);
  if (preparando && items.some((i) => i.status === 'preparado')) await mover(run, 'lista', { planHash: huellaPlan(items), error: null });
  else await mover(run, 'por_revisar', { error: null, driftAt: new Date(Date.now() + 86_400_000) });
  return { sigue: false, estado: 'fin' };
}

const resultados = (items: WebRunItem[]) => items.filter((i) => (i.status === 'comprobado' && i.changes.length) || i.status === 'falta').sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());

async function falloDePagina(it: WebRunItem, e: ConectorError, vistoAntes: boolean): Promise<void> {
  if (e.code && A_MANO.has(e.code)) return void (await guarda(it.id, { status: 'manual', reason: e.message, payload: {} }));
  // Alguien editó mientras tanto: se vuelve a preparar una vez. Si una persona ya dio el visto bueno a un texto, no se cambia por otro.
  if ((e.code === 'kiju_cambiada' || e.code === 'kiju_no_encontrado') && it.attempts < 2 && !vistoAntes) return void (await guarda(it.id, { status: 'pendiente', attempts: it.attempts + 1, payload: {} }));
  await guarda(it.id, { status: 'falta', reason: e.code === 'kiju_cambiada' && vistoAntes ? 'Alguien editó la página después de tu visto bueno. No se ha tocado.' : e.message });
}

async function preparar(t: Turno, it: WebRunItem): Promise<void> {
  t.ctx.q.contexto = t.negocio;
  t.ctx.q.alrededor = it.url ? contextoPagina(t.run.input, it.url) : '';
  const plan: Plan = await t.receta.planificar(t.ctx, { url: it.url ?? '', clave: it.targetKey, etiqueta: it.label, datos: it.input });
  if (plan.tipo === 'ya') return void (await guarda(it.id, { status: 'comprobado', reason: plan.motivo, doubtful: false, payload: { ya: true } satisfies Guardado }));
  if (plan.tipo !== 'cambiar') return void (await guarda(it.id, { status: plan.tipo === 'omitir' ? 'omitido' : 'manual', reason: plan.motivo, payload: plan.elige ? { elige: true } : plan.bien ? { bien: true } : {} }));
  const antes = t.receta.sigueViva && it.url ? await mirar(t.fetcher, it.url, true).catch(() => null) : null;
  const payload: Guardado = { peticiones: plan.peticiones, vista: plan.vista, espera: plan.espera, palabras: antes && antes.status === 200 ? antes.palabras : null, forma: antes && antes.status === 200 ? forma(antes.html) : null };
  await guarda(it.id, { status: 'preparado', doubtful: Boolean(plan.dudoso), reason: plan.dudoso ?? null, payload: payload as Record<string, unknown> });
}

/** Aparta una página. Si ya se estaba escribiendo, queda señalada: al deshacer se averigua qué llegó a la web. */
async function dejarAMedias(it: Pick<WebRunItem, 'id'>, motivo: string): Promise<void> {
  const [vivo] = await db.select().from(webRunItems).where(eq(webRunItems.id, it.id)).limit(1);
  if (!vivo) return;
  const escribia = vivo.status === 'aplicando';
  await guarda(it.id, { status: 'falta', reason: escribia ? `${motivo} El cambio pudo llegar a la web: míralo.` : motivo, ...(escribia ? { payload: { ...vivo.payload, aMedias: true } } : {}) });
}

/** Con tantas páginas, además del deshacer de cada una se guarda una copia de todo. */
const COPIA_DESDE = 5;
/** Una copia de la web antes de escribir por primera vez. Devuelve por qué no se puede seguir sin ella. */
async function copiaPrevia(t: Turno, items: WebRunItem[]): Promise<string | null> {
  const { run, receta } = t;
  const obligada = receta.alcance === 'web';
  // La cabecera y el pie salen en todas las páginas: si la web puede hacer la copia, se hace.
  const plantilla = items.some((it) => ((it.payload as Guardado | null)?.peticiones ?? []).some((p) => p.objeto?.tipo === 'plantilla'));
  if (run.input.copia || (!obligada && !plantilla && items.length < COPIA_DESDE)) return null;
  if (!sabe(t.capacidades, ['copia.crear'])) return obligada ? 'Este cambio se ve en toda la web y su plugin no puede hacer una copia antes. En WordPress, actualiza el plugin y enciende «Copias» en Ajustes → Kijutech.' : null;
  let copia: Record<string, unknown>;
  try {
    const r = await operar(t.ctx.http, t.ctx.sitio, `${run.id}:copia`, null, [{ op: 'copia.crear', motivo: run.title.slice(0, 200) }]);
    if (!r.ok) throw new ConectorError(500, null, r.errores?.[0] ?? '');
    copia = { at: new Date().toISOString(), cambio: r.cambios[0]?.id ?? null };
  } catch (e) {
    if (!(e instanceof ConectorError) || e.code === 'kiju_ocupada' || deLaWeb(e)) throw e;
    // Si la web no contesta, que lo trate quien lleva los reintentos. Pero una copia que no era obligada y no termina en una web
    // grande no puede dejar el trabajo parado para siempre: al segundo intento se sigue sin ella.
    if (e.red && (obligada || !run.failures)) throw e;
    if (obligada) return 'No se ha podido hacer una copia de la web antes de empezar. No se ha tocado nada.';
    aviso(`copia previa ${run.id}`)(e);
    copia = { at: new Date().toISOString(), fallo: true };
  }
  run.input = { ...run.input, copia };
  await db.update(webRuns).set({ input: sql`${webRuns.input} || ${JSON.stringify({ copia })}::jsonb` }).where(eq(webRuns.id, run.id));
  return null;
}

async function aplicar(t: Turno, it: WebRunItem): Promise<void> {
  const { aMedias, ...p } = it.payload as Guardado;
  // Solo la primera vez: si se retoma algo a medias, el cambio puede estar ya puesto.
  const no = it.status === 'preparado' && !aMedias && it.url ? await t.receta.sigueTocando?.(t.ctx, it.url, p.espera ?? {}) : null;
  if (no) return void (await guarda(it.id, no.hecho ? { status: 'comprobado', doubtful: false, reason: no.motivo, payload: { ya: true } satisfies Guardado } : { status: 'falta', reason: no.motivo }));
  await guarda(it.id, { status: 'aplicando', payload: p as Record<string, unknown> });
  const hechos: Hecho[] = [];
  try {
    for (const [i, suya] of (p.peticiones ?? []).entries()) {
      if ((suya.nuevo || suya.busca) && !p.mandadas?.[i]) {
        await guarda(it.id, { payload: { ...p, mandadas: { ...p.mandadas, [i]: await alEscribir(t.ctx.http, t.ctx.sitio, suya, hechos) } } });
        // Se manda tal como ha quedado guardada: la base ordena los campos a su manera y al repetir tiene que ser igual.
        const [g] = await db.select({ payload: webRunItems.payload }).from(webRunItems).where(eq(webRunItems.id, it.id)).limit(1);
        p.mandadas = (g.payload as Guardado).mandadas;
      }
      const pet = p.mandadas?.[i] ?? suya;
      const r = await operar(t.ctx.http, t.ctx.sitio, `${it.id}:${it.attempts}${p.vuelta ? `.${p.vuelta}` : ''}:${i}`, pet.objeto, pet.ops);
      if (!r.ok) throw new ConectorError(500, null, r.errores?.[0]?.slice(0, 200) || 'WordPress no ha guardado el cambio.');
      hechos.push(...r.cambios);
      // Se apunta tras cada petición: si lo siguiente se corta, se sabe qué hay puesto.
      await guarda(it.id, { changes: hechos as Record<string, unknown>[] });
    }
  } catch (e) {
    // Todo o nada también entre peticiones: lo primero se deshace, salvo que no se sepa qué ha pasado (se repetirá igual).
    if (hechos.length && !(e instanceof ConectorError && e.red)) {
      delete p.mandadas;
      p.vuelta = (p.vuelta ?? 0) + 1;
      await guarda(it.id, { payload: p as Record<string, unknown> });
      const quedan = await deshacerCambios(t, it, hechos);
      await guarda(it.id, { changes: quedan as Record<string, unknown>[] });
    }
    throw e;
  }
  await comprobar(t, { ...it, changes: hechos as Record<string, unknown>[] }, p);
}

async function comprobar(t: Turno, it: WebRunItem, p: Guardado): Promise<void> {
  const url = it.url ?? '';
  if (t.receta.borrador) {
    const falla = await mirarBorrador(t.ctx.http, t.ctx.sitio, t.receta, it.changes as unknown as Hecho[], p.espera ?? {});
    return void (await guarda(it.id, { status: falla ? 'falta' : 'comprobado', ...(falla ? { reason: falla } : {}), verify: { ok: !falla, at: new Date().toISOString() } }));
  }
  let pagina = await mirar(t.fetcher, url, true);
  let falla = t.receta.comprobar(pagina, p.espera ?? {}, url);
  if (t.receta.sigueViva) {
    const mala = () => (pagina.status ? rota(pagina.status, pagina.html, p.palabras ?? null, pagina.palabras) ?? deformada(p.forma, forma(pagina.html)) : null);
    let mal = mala();
    if (mal) {
      // Una segunda mirada: un corte de un segundo no es una página rota.
      await new Promise((r) => setTimeout(r, 1500));
      pagina = await mirar(t.fetcher, url, true);
      mal = mala();
      falla = t.receta.comprobar(pagina, p.espera ?? {}, url);
    }
    if (mal) {
      const quedan = await deshacerCambios(t, it, it.changes as unknown as Hecho[]);
      return void (await guarda(it.id, { status: 'falta', changes: quedan as Record<string, unknown>[], reason: `${mal} ${quedan.some((c) => !c.deshecho) ? 'No se ha podido deshacer del todo: míralo ya.' : 'Se ha dejado como estaba.'}`, verify: { rota: true, at: new Date().toISOString() } }));
    }
  }
  if (falla) {
    // Con la caché delante puede tardar en verse: se mira tal cual la ve la gente.
    const normal = await mirar(t.fetcher, url, false);
    if (normal.status === 200 || !t.receta.sigueViva) falla = t.receta.comprobar(normal, p.espera ?? {}, url);
  }
  // Lo que se cambia en varias páginas a la vez se mira en todas.
  for (const otra of falla || !Array.isArray(p.espera?.tambien) ? [] : (p.espera.tambien as string[])) {
    const mal = t.receta.comprobar(await mirar(t.fetcher, otra, true), p.espera ?? {}, otra) && t.receta.comprobar(await mirar(t.fetcher, otra, false), p.espera ?? {}, otra);
    if (mal) { falla = `En ${new URL(otra).pathname}: ${mal}`; break; }
  }
  const verify = { ok: !falla, status: pagina.status, at: new Date().toISOString() };
  // Una dirección nueva puede verse bien saltándose la caché y seguir fallando para quien entra.
  if (!falla && !t.receta.sigueViva) {
    const normal = await mirar(t.fetcher, url, false).catch(() => null);
    if (normal?.status && t.receta.comprobar(normal, p.espera ?? {}, url)) return void (await guarda(it.id, { status: 'comprobado', doubtful: true, reason: 'Está hecho, pero la caché de la web aún enseña lo de antes. Vacíala en WordPress y vuelve a abrir la página.', verify: { ...verify, cache: true } }));
  }
  // Sin respuesta desde fuera no se sabe: queda hecho y arriba en la revisión.
  if (falla && !pagina.status) return void (await guarda(it.id, { status: 'comprobado', doubtful: true, reason: 'WordPress lo ha guardado, pero Brain no ha podido abrir la página.', verify }));
  if (falla && t.receta.siNoSeVe) {
    const quedan = await deshacerCambios(t, it, it.changes as unknown as Hecho[]);
    return void (await guarda(it.id, { status: 'falta', changes: quedan as Record<string, unknown>[], reason: `${falla} ${quedan.some((c) => !c.deshecho) ? 'No se ha podido quitar: míralo en WordPress.' : 'Se ha dejado como estaba.'}`, verify }));
  }
  await guarda(it.id, falla ? { status: 'falta', reason: falla, verify } : { status: 'comprobado', verify });
}

// --- Deshacer ----------------------------------------------------------------------------------------------------------

const EDITADA = new Set(['kiju_cambiada', 'kiju_no_encontrado', 'kiju_no_objeto']);
async function deshacerCambios(t: Pick<Turno, 'ctx'>, it: Pick<WebRunItem, 'id'>, cambios: Hecho[]): Promise<Hecho[]> {
  const out = cambios.map((c) => ({ ...c }));
  for (const c of [...out].reverse()) {
    if (c.deshecho) continue;
    delete c.fallo;
    try {
      const r = await deshacer(t.ctx.http, t.ctx.sitio, `${it.id}:deshacer:${c.id}`, c.id);
      c.deshecho = r.estado === 'deshecho' || r.estado === 'ya_deshecho';
      c.divergido = r.estado === 'divergido';
    } catch (e) {
      // Si no contesta o no deja, no es que alguien lo haya editado: se para y se podrá repetir.
      if (!(e instanceof ConectorError) || e.red || e.code === null || e.code === 'kiju_ocupada' || deLaWeb(e)) throw e;
      if (EDITADA.has(e.code)) c.divergido = true;
      else c.fallo = e.message;
    }
  }
  return out;
}
async function deshacerItem(t: Pick<Turno, 'ctx'>, it: WebRunItem, by: string): Promise<boolean> {
  const cambios = await deshacerCambios(t, it, it.changes as unknown as Hecho[]);
  const bien = cambios.every((c) => c.deshecho);
  // La página ha vuelto y un enlace ya corregido se queda apuntando a donde no hay nada.
  const suelto = cambios.some((c) => c.op === 'contenido.mudar' && c.deshecho) && cambios.some((c) => c.op === 'enlace.editar' && !c.deshecho);
  await guarda(it.id, { changes: cambios as Record<string, unknown>[], decidedBy: by, decidedAt: new Date(), ...(bien ? { status: 'deshecho', reason: 'Se ha dejado como estaba.' } : { status: 'falta', reason: suelto ? 'La página ha vuelto a su dirección, pero un enlace quedó en la que ya no existe. Corrígelo a mano en WordPress.' : cambios.some((c) => c.divergido) ? 'Alguien ha editado esa parte después: deshazlo a mano en WordPress.' : `No se ha podido deshacer. ${cambios.find((c) => c.fallo)?.fallo ?? ''}`.trim() }) });
  return bien;
}
const conCambios = (i: WebRunItem) => (i.changes as unknown as Hecho[]).some((c) => !c.deshecho);
const porDeshacer = (i: WebRunItem) => (i.changes as unknown as Hecho[]).some((c) => !c.deshecho && !c.divergido);

async function tramoDeshacer(t: Turno, fin: number): Promise<{ sigue: boolean; estado: string }> {
  const { run } = t;
  const quien = run.reviewedBy ?? run.requestedBy;
  // Lo primero: lo que no se llegó a publicar ya no se publica, pase lo que pase después.
  await db.update(webRunItems).set({ status: 'descartado', updatedAt: new Date() }).where(and(eq(webRunItems.runId, run.id), inArray(webRunItems.status, ['pendiente', 'preparado'])));
  // Lo que se quedó a medias pudo llegar a la web: repetir su clave dice qué cambió, para poder deshacerlo.
  for (const it of (await leerItems(run.id)).filter((i) => i.status === 'aplicando' || (i.payload as Guardado).aMedias)) {
    if (!(await t.sigue())) return { sigue: false, estado: 'cortado' };
    await aplicar(t, it).catch((e) => {
      if (!(e instanceof ConectorError) || e.red || e.code === 'kiju_ocupada' || deLaWeb(e)) throw e;
      return falloDePagina(it, e, true);
    });
  }
  const pendientes = (await leerItems(run.id)).filter(porDeshacer).reverse();
  for (const it of pendientes) {
    if (Date.now() > fin) return { sigue: true, estado: 'deshaciendo' };
    if (!(await t.sigue())) return { sigue: false, estado: 'cortado' };
    try {
      await deshacerItem(t, it, quien);
    } catch (e) {
      if (e instanceof ConectorError && e.code === 'kiju_ocupada') return parar(run, ocupada(it.url, true));
      throw e;
    }
  }
  const items = await leerItems(run.id);
  const sinPoder = items.filter(porDeshacer).length;
  if (sinPoder) return parar(run, `${sinPoder === 1 ? 'Una página no se ha podido deshacer' : `${sinPoder} páginas no se han podido deshacer`}. Pulsa «Seguir» para intentarlo otra vez.`);
  const quedan = items.filter(conCambios).length;
  await mover(run, 'deshecha', { driftAt: null, error: quedan ? `${quedan === 1 ? 'Una página se editó' : `${quedan} páginas se editaron`} después y no se ha podido deshacer.` : null });
  return { sigue: false, estado: 'deshecha' };
}

// --- Lo que decide una persona --------------------------------------------------------------------------------------------

export class RunError extends WebError {}
const NO_ESTA = 'Ese trabajo ya no está en ese estado. Recarga la página.';
async function exigir(tenantId: string, id: string, estados: ExecState[]): Promise<WebRun> {
  const r = await leerRun(tenantId, id);
  if (!r || !estados.includes(r.status as ExecState)) throw new RunError(NO_ESTA);
  return r;
}
async function pasar(run: WebRun, a: ExecState, patch: Partial<typeof webRuns.$inferInsert>, by: ExecBy): Promise<WebRun> {
  const r = await mover(run, a, patch, by);
  if (!r) throw new RunError(NO_ESTA);
  if ((EN_MARCHA as string[]).includes(a)) await encolar(r);
  return r;
}
const firma = (by: ExecBy) => ({ approvedBy: by.name.slice(0, 120), approvedByUserId: by.userId, approvedAt: new Date() });

/** «Publicar»: aprueba justo lo que se ha enseñado. `quitar`: páginas que la persona no quiere. */
export async function aprobar(tenantId: string, id: string, huella: string, quitar: string[], by: ExecBy): Promise<void> {
  const run = await exigir(tenantId, id, ['lista']);
  const items = await leerItems(run.id);
  if (huellaPlan(items) !== huella) throw new RunError('Lo que ibas a aprobar ha cambiado. Recarga la página y vuelve a mirarlo.');
  const fuera = items.filter((i) => i.status === 'preparado' && quitar.includes(i.id)).map((i) => i.id);
  if (fuera.length === items.filter((i) => i.status === 'preparado').length) throw new RunError('Has quitado todas las páginas. Si no quieres nada, cancela el trabajo.');
  await apuntar(run, items.filter((i) => fuera.includes(i.id)), 'quitado', by);
  if (fuera.length) await db.update(webRunItems).set({ status: 'descartado', reason: 'Quitada antes de publicar.', decidedBy: by.name.slice(0, 120), decidedAt: new Date(), updatedAt: new Date() }).where(inArray(webRunItems.id, fuera));
  await pasar(run, 'aplicando', { ...firma(by), planHash: huella, error: null }, by);
}

/** «Seguir»: tras una pausa. Lo que falló se queda para revisar; se continúa con el resto. */
export async function seguir(tenantId: string, id: string, by: ExecBy): Promise<void> {
  const run = await exigir(tenantId, id, ['pausada']);
  const items = await leerItems(run.id);
  // Si se estaba deshaciendo, seguir es seguir deshaciendo: nunca publicar lo que quedaba.
  if (run.input.deshaciendo) return void (await pasar(run, 'deshaciendo', { error: null }, by));
  const antes = veAntes(run);
  const aprobada = !antes || Boolean(run.approvedByUserId);
  const alTope = run.error?.startsWith(TOPE_ALCANZADO);
  await pasar(run, aprobada ? 'aplicando' : 'preparando', { error: null, failures: 0, input: { ...run.input, desde: resultados(items).length, ...(alTope ? { topeUsd: Math.ceil(Number(run.costUsd)) + TOPE_TRABAJO_USD } : {}) }, ...(antes ? {} : firma(by)) }, by);
}
export async function pausar(tenantId: string, id: string, by: ExecBy): Promise<void> {
  const run = await exigir(tenantId, id, ['aplicando', 'preparando']);
  await pasar(run, 'pausada', { error: `Parado por ${by.name}.` }, by);
}
/** Con algo ya puesto no se cancela: se revisa o se deshace. */
export async function cancelar(tenantId: string, id: string, by: ExecBy): Promise<void> {
  const run = await exigir(tenantId, id, ['programada', 'lista', 'pausada', 'preparando']);
  const items = await leerItems(run.id);
  const aMedias = items.filter((i) => i.status === 'aplicando');
  if (aMedias.length || items.some(conCambios)) {
    for (const i of aMedias) await dejarAMedias(i, 'La web se cortó mientras Brain la cambiaba.');
    return void (await pasar(run, 'por_revisar', { error: null, input: { ...run.input, deshaciendo: false }, driftAt: new Date(Date.now() + 86_400_000) }, by));
  }
  await pasar(run, 'cancelada', { error: null }, by);
}
export async function deshacerTodo(tenantId: string, id: string, by: ExecBy): Promise<void> {
  const run = await exigir(tenantId, id, ['por_revisar', 'aceptada', 'pausada']);
  await apuntar(run, (await leerItems(run.id)).filter(conCambios), 'deshecho', by);
  await pasar(run, 'deshaciendo', { reviewedBy: by.name.slice(0, 120), reviewedAt: new Date(), error: null, input: { ...run.input, deshaciendo: true } }, by);
}

/** Lo que dice una persona de lo que hizo la habilidad. Es material para mejorarla; si no se puede guardar, el trabajo sigue. */
async function apuntar(run: WebRun, items: WebRunItem[], kind: 'aprobado' | 'corregido' | 'deshecho' | 'quitado', by: ExecBy, nota: string | null = null): Promise<void> {
  if (!items.length) return;
  const vista = (i: WebRunItem) => (i.payload as Guardado).vista ?? [];
  const junta = (v: (string | null)[]) => v.filter(Boolean).join('\n').slice(0, 4000) || null;
  await db.insert(webSkillNotes).values(items.map((i) => ({ tenantId: run.tenantId, siteId: run.siteId, runId: run.id, skill: run.recipe, skillVersion: run.recipeVersion, kind, url: i.url, note: nota, before: junta(vista(i).map((v) => v.antes)), proposed: junta(vista(i).map((v) => v.despues)), byName: by.name.slice(0, 120) }))).catch(aviso('apuntar la corrección'));
}

/** Cuántas de las que han ido bien hay que abrir antes de aceptar el resto. */
export const MUESTRA = 5;
export function muestraDe(run: Pick<WebRun, 'id'>, items: Pick<WebRunItem, 'id' | 'status' | 'doubtful' | 'changes'>[]): string[] {
  const buenas = items.filter((i) => i.status === 'comprobado' && !i.doubtful && i.changes.length).map((i) => i.id);
  // Al azar, pero siempre las mismas para el mismo trabajo.
  const peso = (s: string) => [...`${run.id}${s}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  return buenas.sort((a, b) => peso(a) - peso(b)).slice(0, MUESTRA);
}

/** «Está bien»: cierra la revisión. Exige haber decidido los dudosos y mirado la muestra. */
export async function aceptar(tenantId: string, id: string, vistos: string[], by: ExecBy): Promise<void> {
  const run = await exigir(tenantId, id, ['por_revisar']);
  const items = await leerItems(run.id);
  if (items.some((i) => i.status === 'aplicando')) throw new RunError('Hay una página a medias. Espera a que termine o deshaz el trabajo.');
  const capturas = await capturasDe(run.id);
  const seVe = new Map(items.filter((i) => i.status === 'comprobado').map((i) => [i.id, vistaDe(capturas, i)]));
  if ([...seVe.values()].some((v) => v?.mirando)) throw new RunError('Brain todavía está mirando cómo ha quedado. Espera un momento.');
  const obligatorios = [...new Set([...muestraDe(run, items), ...items.filter((i) => i.status === 'comprobado' && (i.doubtful || seVe.get(i.id)?.mirar)).map((i) => i.id)])];
  const faltan = obligatorios.filter((x) => !vistos.includes(x)).length;
  if (faltan) throw new RunError(faltan === 1 ? 'Queda un cambio por mirar.' : `Quedan ${faltan} cambios por mirar.`);
  const quien = by.name.slice(0, 120);
  await apuntar(run, items.filter((i) => i.status === 'comprobado' && i.changes.length), 'aprobado', by);
  await db.update(webRunItems).set({ status: 'aceptado', decidedBy: quien, decidedAt: new Date(), updatedAt: new Date() }).where(and(eq(webRunItems.runId, run.id), eq(webRunItems.status, 'comprobado')));
  await pasar(run, 'aceptada', { reviewedBy: quien, reviewedAt: new Date() }, by);
}

async function contextoSuelto(run: WebRun, deps: Deps): Promise<Pick<Turno, 'ctx'>> {
  const site = await getSite(run.tenantId, run.siteId);
  const conn = site && connectorFor(site);
  const c = await connection(run.tenantId);
  const http = deps.http ?? (c.mode === 'real' ? c.http : null);
  if (!conn || !http) throw new RunError('La web no está conectada.');
  const origen = deps.origen ?? conn.origin;
  const sitio = { ...conn, origin: origen };
  return { ctx: { ...miradas(deps.fetcher ?? safeFetcher, http, sitio), puede: () => true, http, sitio, origen, q: { tenantId: run.tenantId, projectId: run.projectId }, gasto: () => undefined, nota: null, conocido: '' } };
}
async function unItem(tenantId: string, id: string, itemId: string, estados: ExecState[]): Promise<{ run: WebRun; it: WebRunItem }> {
  const run = await exigir(tenantId, id, estados);
  const it = (await leerItems(run.id)).find((i) => i.id === itemId);
  if (!it) throw new RunError('Ese cambio ya no está.');
  return { run, it };
}
const diFallo = (e: unknown): never => { throw e instanceof ConectorError ? new RunError(e.message) : e; };
/** Deshacer una sola página. */
export async function deshacerUno(tenantId: string, id: string, itemId: string, by: ExecBy, deps: Deps = {}): Promise<boolean> {
  const { run, it } = await unItem(tenantId, id, itemId, ['por_revisar', 'pausada']);
  if (!conCambios(it)) throw new RunError('En esa página no hay nada que deshacer.');
  await apuntar(run, [it], 'deshecho', by);
  const bien = await deshacerItem(await contextoSuelto(run, deps), it, by.name.slice(0, 120)).catch(diFallo);
  if (mudanzasDe([it]).length) await avisar(run, by);
  return bien;
}
/** «Repetir con mi indicación»: deja la página como estaba y Brain lo vuelve a intentar. */
export async function corregir(tenantId: string, id: string, itemId: string, nota: string, by: ExecBy, deps: Deps = {}): Promise<void> {
  const limpia = nota.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (limpia.length < 2) throw new RunError('Escribe qué quieres cambiar.');
  const { run, it } = await unItem(tenantId, id, itemId, ['por_revisar', 'lista']);
  if (it.attempts >= 5) throw new RunError('Ya se ha repetido cinco veces. Hazlo a mano en WordPress.');
  if (conCambios(it)) {
    const bien = await deshacerItem(await contextoSuelto(run, deps), it, by.name.slice(0, 120)).catch(diFallo);
    // Antes de vaciar lo hecho: quien guarda direcciones tiene que saber que la página ha vuelto.
    if (mudanzasDe([it]).length) await avisar(run, by);
    if (!bien) throw new RunError('No se ha podido dejar esa página como estaba: cámbiala a mano en WordPress.');
  }
  const antes = veAntes(run);
  const previa = (it.payload as Guardado).espera ?? (it.payload as Guardado).previa;
  await apuntar(run, [it], 'corregido', by, limpia);
  // Lo que contesta cuando Brain se lo pide sigue valiendo después, al elegir otra opción. «Quita lo de las 24 horas» no es un dato.
  if ((it.payload as Guardado).elige) await guarda(it.id, { input: { ...it.input, contesta: limpia } });
  if (run.status === 'lista') {
    // Se rehace solo esa y se vuelve a enseñar todo.
    await guarda(it.id, { status: 'pendiente', note: limpia, attempts: it.attempts + 1, payload: previa ? { previa } : {}, reason: null, doubtful: false });
    const [r] = await db.update(webRuns).set({ status: 'preparando', planHash: null, updatedAt: new Date() }).where(and(eq(webRuns.id, run.id), eq(webRuns.status, 'lista'))).returning();
    if (r) await encolar(r);
    return;
  }
  await guarda(it.id, { status: 'pendiente', note: limpia, attempts: it.attempts + 1, payload: previa ? { previa } : {}, changes: [], reason: null, doubtful: false, verify: null });
  await pasar(run, antes ? 'preparando' : 'aplicando', { error: null, input: { ...run.input, desde: resultados(await leerItems(run.id)).length }, ...(antes ? { approvedBy: null, approvedByUserId: null, approvedAt: null } : firma(by)) }, by);
}

// --- Pasada cada 5 minutos -----------------------------------------------------------------------------------------------

export async function pasada(tenantId: string, deps: Deps = {}): Promise<{ arrancados: number; vigilados: number }> {
  const ahora = deps.now?.() ?? new Date();
  await vaciarVistas(tenantId, ahora).catch(aviso('vaciar capturas'));
  const vence = await db.select().from(webRuns).where(and(eq(webRuns.tenantId, tenantId), or(
    and(eq(webRuns.status, 'programada'), lte(webRuns.runAt, ahora)),
    and(inArray(webRuns.status, [...EN_MARCHA]), or(isNull(webRuns.leaseUntil), lte(webRuns.leaseUntil, ahora)), lte(webRuns.updatedAt, new Date(ahora.getTime() - 60_000))),
    and(eq(webRuns.status, 'aceptada'), isNotNull(webRuns.revertAt), lte(webRuns.revertAt, ahora))
  ))).limit(20);
  for (const r of vence) {
    if (r.status === 'programada') {
      const s = await mover(r, veAntes(r) ? 'preparando' : 'aplicando');
      if (s) await encolar(s);
    } else if (r.status === 'aceptada') {
      const s = await mover(r, 'deshaciendo', { revertAt: null, input: { ...r.input, deshaciendo: true } });
      if (s) await encolar(s);
    } else await encolar(r);
  }
  const caducan = await db.select().from(webRuns).where(and(eq(webRuns.tenantId, tenantId), eq(webRuns.status, 'lista'), lte(webRuns.updatedAt, new Date(ahora.getTime() - CADUCA_MS)), sql`${webRuns.input}->>'piloto' = 'true'`)).limit(20);
  for (const r of caducan) await mover(r, 'cancelada', { error: 'Nadie lo aprobó en siete días.', input: { ...r.input, caducada: true } });
  // A las 24 h y luego cada semana durante un mes: ¿sigue puesto?
  const mirar = await db.select().from(webRuns).where(and(eq(webRuns.tenantId, tenantId), inArray(webRuns.status, ['por_revisar', 'aceptada']), lte(webRuns.driftAt, ahora))).orderBy(asc(webRuns.driftAt)).limit(5);
  for (const r of mirar) await vigilar(r, deps, ahora).catch(aviso(`vigilar ${r.id}`));
  return { arrancados: vence.length, vigilados: mirar.length };
}
async function vigilar(run: WebRun, deps: Deps, ahora: Date): Promise<void> {
  // Un borrador está para que lo retoquen: que cambie no es que se haya perdido.
  if (RECETAS[run.recipe]?.borrador) return void (await db.update(webRuns).set({ driftAt: null }).where(eq(webRuns.id, run.id)));
  const viejo = ahora.getTime() - run.createdAt.getTime() > 30 * 86_400_000;
  await db.update(webRuns).set({ driftAt: viejo ? null : new Date(ahora.getTime() + 7 * 86_400_000) }).where(eq(webRuns.id, run.id));
  const items = (await leerItems(run.id)).filter(conCambios);
  if (!items.length) return;
  const { ctx } = await contextoSuelto(run, deps);
  const de = new Map(items.flatMap((i) => (i.changes as unknown as Hecho[]).filter((c) => !c.deshecho).map((c) => [String(c.id), i] as const)));
  const ids = [...de.keys()];
  const perdidos = new Map<string, WebRunItem>();
  for (let i = 0; i < ids.length; i += 200) for (const r of await comprobarCambios(ctx.http, ctx.sitio, ids.slice(i, i + 200))) if (r.estado !== 'vigente') { const it = de.get(String(r.id)); if (it) perdidos.set(it.id, it); }
  for (const it of perdidos.values()) if (!it.verify?.deriva) await guarda(it.id, { verify: { ...(it.verify ?? {}), deriva: ahora.toISOString() } });
  if (perdidos.size) await logOperation(run.tenantId, run.siteId, { kind: 'vigilar', status: 'aviso', summary: `${perdidos.size === 1 ? 'Un cambio de Brain ya no está' : `${perdidos.size} cambios de Brain ya no están`} como se dejaron: «${run.title}».`.slice(0, 500), detail: { runId: run.id, urls: [...perdidos.values()].map((i) => i.url) }, by: 'Brain' });
}

/** Trabajos abiertos y recientes, para la pantalla. */
/** Los que se encargan a mano en una web de pruebas (runs/ensayos.ts). */
const ES_ENSAYO = sql`(${webRuns.originKind} = 'panel' and ${webRuns.input}->>'soloPruebas' = 'true')`;
export async function listarRuns(tenantId: string, f: { siteId?: string; projectId?: string; abiertos?: boolean; /** Solo ensayos, o todo menos ellos. */ ensayos?: boolean; limite?: number } = {}): Promise<(WebRun & { sitio: string })[]> {
  const rows = await db.select({ r: webRuns, sitio: webSites.name }).from(webRuns).innerJoin(webSites, eq(webSites.id, webRuns.siteId)).where(and(eq(webRuns.tenantId, tenantId), f.siteId ? eq(webRuns.siteId, f.siteId) : undefined, f.projectId ? eq(webRuns.projectId, f.projectId) : undefined, f.abiertos ? inArray(webRuns.status, [...EXEC_OPEN]) : undefined, f.ensayos === undefined ? undefined : f.ensayos ? ES_ENSAYO : sql`not coalesce(${ES_ENSAYO}, false)`)).orderBy(desc(webRuns.updatedAt)).limit(f.limite ?? 50);
  return rows.map((x) => ({ ...x.r, sitio: x.sitio }));
}
