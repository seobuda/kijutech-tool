import 'server-only';

// SEO · contexto del proyecto y qué hacer con cada página (30 dic 2026; docs/seo/CONTEXTO-Y-PAGINAS.md). Aquí está la IA (leer el
// contexto y juzgar títulos), lo que corrige una persona y el encargo. El veredicto lo calcula el mapa (inventario.ts) con reglas.
// Nada de esto toca la web del cliente: lo más que hace es crear un encargo, y solo cuando dirección lo pide.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoContentPages, seoDossierFacts, seoPlanItems } from '@/lib/db/schema';
import { registerJobKind } from '@/lib/core/jobs';
import { enqueueInventory } from '@/lib/seo/inventario/inventario';
import { CASO, cleanTitle, lugarDe } from '@/lib/seo/inventario/rules';
import { valueContext } from '@/lib/seo/mapa/mapa';
import { guardar, huellaDe, leerGuardado, quitarClave, type ContextoView, type TextoGuardado } from '@/lib/seo/paginas/datos';
import { CAMPO_CONTEXTO, CAMPO_JUICIOS, JUICIOS_JOB, lineaDestino, MAX_CONTEXTO, MAX_ENCARGO, ofertaDeLaWeb, PROMPT_CONTEXTO, PROMPT_JUICIOS, TECNICA, textoContexto, textoJuicios, validaContexto, validaJuicios, type Contexto, type Juicio, type PorJuzgar } from '@/lib/seo/paginas/rules';
import { approvePlanItem, PlanError } from '@/lib/seo/plan/plan';
import { techniqueHours, techniqueRecipe } from '@/lib/seo/plan/rules';

export class PaginasError extends Error {
  constructor(public userMessage: string) {
    super(userMessage);
  }
}
const MODELO_CONTEXTO = 'claude-sonnet-5-5';
const MODELO_JUICIOS = 'claude-haiku-5-5';
const LOTE = 40;
/** Encargadas para quitar: abiertas o hechas hace menos de un mes (el mapa puede tardar en dejar de verlas). */
const encargada = () => and(inArray(seoPlanItems.technique, Object.values(TECNICA)), or(inArray(seoPlanItems.status, ['pendiente', 'aprobada']), and(eq(seoPlanItems.status, 'hecha'), sql`${seoPlanItems.updatedAt} > now() - interval '30 days'`)));
/** Páginas por pasada: lo que falte lo recoge la siguiente. */
const MAX_LOTES = 12;

const candado = (tx: Parameters<Parameters<typeof db.transaction>[0]>[0], projectId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`seo.paginas:${projectId}`}))`);

// --- Contexto ----------------------------------------------------------------------------------------------------------

async function leerConIA(tenantId: string, projectId: string, texto: string): Promise<Contexto> {
  const prompt = await getPrompt(PROMPT_CONTEXTO.key);
  const res = await callAI({
    tenantId, projectId, function: PROMPT_CONTEXTO.key, promptKey: PROMPT_CONTEXTO.key, model: MODELO_CONTEXTO, preferredProvider: 'anthropic', maxTokens: 8000,
    messages: [{ role: 'system', content: prompt?.system_prompt ?? PROMPT_CONTEXTO.system }, { role: 'user', content: textoContexto(texto) }]
  });
  const c = validaContexto(extractJsonFromLLMResponse(res.content), texto);
  if (!c) throw new Error('El modelo no devolvió un contexto válido');
  return c;
}

/** Guarda el texto. Los cinco anteriores se conservan. Vacío: se quita el contexto. Devuelve si ha cambiado. */
export async function guardarTexto(tenantId: string, projectId: string, crudo: string, by: string): Promise<boolean> {
  const texto = crudo.replace(/\r\n/g, '\n').trim();
  if (texto.length > MAX_CONTEXTO) throw new PaginasError(`Es demasiado largo: caben ${MAX_CONTEXTO.toLocaleString('es-ES')} letras.`);
  if (texto && texto.length < 20) throw new PaginasError('Cuenta un poco más: con tan poco Brain no puede entenderlo.');
  return db.transaction(async (tx) => {
    await candado(tx, projectId);
    const [row] = await tx.select().from(seoDossierFacts).where(and(eq(seoDossierFacts.tenantId, tenantId), eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.field, CAMPO_CONTEXTO), eq(seoDossierFacts.source, 'persona'))).limit(1);
    const old = row?.value as TextoGuardado | undefined;
    if ((old?.texto ?? '') === texto) return false;
    const anteriores = [...(old?.texto ? [{ texto: old.texto, por: row!.decidedBy, hasta: new Date().toISOString() }] : []), ...(old?.anteriores ?? [])].slice(0, 5);
    await guardar(tx, { tenantId, projectId, field: CAMPO_CONTEXTO, source: 'persona', value: { texto, anteriores } satisfies TextoGuardado, by });
    return true;
  });
}

/** El contexto ya entendido. Si el texto está sin leer, lo lee ahora. Un fallo de la IA no tira nada: queda sin leer. */
export async function entenderContexto(tenantId: string, projectId: string): Promise<{ contexto: ContextoView | null; fallo: boolean }> {
  const { contexto } = await leerGuardado(tenantId, projectId);
  if (!contexto || contexto.entendido) return { contexto, fallo: false };
  try {
    const c = await leerConIA(tenantId, projectId, contexto.texto);
    // Va con la huella del texto que se leyó: si alguien lo cambió mientras tanto, no se usa.
    await guardar(db, { tenantId, projectId, field: CAMPO_CONTEXTO, source: 'ia', value: { h: huellaDe(contexto.texto), c } });
    return { contexto: { ...contexto, entendido: c, vigente: c }, fallo: false };
  } catch (e) {
    console.error('[seo] contexto del proyecto:', projectId, e instanceof Error ? e.message : e);
    return { contexto, fallo: true };
  }
}

// --- Juicio de cada artículo -------------------------------------------------------------------------------------------

/** Cambia cuando cambia lo que se le cuenta a la IA: así se vuelve a mirar todo una vez. Los títulos no entran, que cambian a menudo. */
const CON_PAGINAS = 'con-paginas-1';
/** Juzga los artículos nuevos o cambiados. Si algo ha cambiado, pide rehacer el mapa, que es quien decide. */
export async function juzgarPaginas(tenantId: string, projectId: string): Promise<{ mirados: number; cambian: number; quedan: number } | { skipped: string }> {
  const [p] = await db.select({ clientId: projects.clientId, business: clients.business, offerings: clients.offerings }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return { skipped: 'sin proyecto' };
  const [{ contexto }, value] = await Promise.all([entenderContexto(tenantId, projectId), valueContext(tenantId, projectId, p.clientId, p.offerings)]);
  const c = contexto?.entendido ?? null;
  if (!value.services.length && !c) return { skipped: 'no se sabe qué vende el cliente' };
  const [pages, guardado] = await Promise.all([
    db.select({ id: seoContentPages.id, title: seoContentPages.title, h1: seoContentPages.h1, mainQuery: seoContentPages.mainQuery }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true), eq(seoContentPages.pageType, 'articulo'))).orderBy(sql`coalesce(${seoContentPages.clicks}, 0) DESC`, asc(seoContentPages.id)),
    leerGuardado(tenantId, projectId)
  ]);
  // La ficha se queda corta: si la web tiene página de «locales comerciales», también se venden.
  const comerciales = await db.select({ url: seoContentPages.url, title: seoContentPages.title, h1: seoContentPages.h1 }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true), eq(seoContentPages.pageType, 'transaccional'))).orderBy(sql`coalesce(${seoContentPages.clicks}, 0) DESC`, asc(seoContentPages.id));
  const noVende = c?.noVende.map((x) => x.texto) ?? [];
  const paginas = ofertaDeLaWeb(comerciales.filter((x) => !CASO.test(x.url)).map((x) => ({ titulo: cleanTitle(x), lugar: lugarDe(cleanTitle(x), value.services) })), noVende);
  const cliente = { servicios: value.services, paginas, negocio: p.business, contexto: c };
  // Sin las búsquedas: cambian cada día y una página no puede cambiar de juicio por eso.
  const base = JSON.stringify([CON_PAGINAS, value.services, c ? [c.resumen, c.vende, c.noVende, c.publico, c.hecho, c.prioridades] : null]);
  const lista = pages.flatMap((x) => {
    const titulo = cleanTitle(x);
    const h = huellaDe(`${base}|${titulo}`);
    // Sin título solo quedaría la dirección, que es poco para juzgar.
    return titulo.length < 4 || guardado.juicios[x.id]?.h === h ? [] : [{ id: x.id, titulo, busquedas: x.mainQuery ? [x.mainQuery] : [], h }];
  });
  const prompt = await getPrompt(PROMPT_JUICIOS.key);
  let mirados = 0;
  let cambian = 0;
  for (let i = 0; i < lista.length && i < LOTE * MAX_LOTES; i += LOTE) {
    const lote = lista.slice(i, i + LOTE);
    const res = await callAI({
      tenantId, projectId, function: PROMPT_JUICIOS.key, promptKey: PROMPT_JUICIOS.key, model: MODELO_JUICIOS, preferredProvider: 'anthropic', maxTokens: 8000,
      messages: [{ role: 'system', content: prompt?.system_prompt ?? PROMPT_JUICIOS.system }, { role: 'user', content: textoJuicios(cliente, lote as PorJuzgar[]) }]
    });
    const r = validaJuicios(extractJsonFromLLMResponse(res.content), lote, [...value.services, ...paginas], noVende);
    const nuevos: Record<string, Juicio> = {};
    for (const x of lote) {
      const j = r.get(x.id)!;
      nuevos[x.id] = { ...j, h: x.h };
      if (guardado.juicios[x.id]?.q !== j.q) cambian++;
    }
    // Lote a lote: si el siguiente falla, lo pagado no se pierde.
    await guardar(db, { tenantId, projectId, field: CAMPO_JUICIOS, source: 'ia', value: nuevos, sumar: true });
    mirados += lote.length;
  }
  // Con su propia clave: si el mapa se está haciendo ahora mismo, este va después y ya ve los juicios.
  // También si el contexto es posterior al último mapa: puede pedir respetar páginas o dejar de vender algo sin cambiar ningún juicio.
  const contextoEl = [guardado.leidoEl, guardado.textoEl].filter((x): x is string => Boolean(x)).sort().at(-1);
  if (cambian || (contextoEl && contextoEl > (guardado.calculado ?? ''))) await enqueueInventory(tenantId, projectId, 'juicios');
  return { mirados, cambian, quedan: Math.max(0, lista.length - mirados) };
}

let registrado = false;
export function registerPaginasJobs(): void {
  if (registrado) return;
  registrado = true;
  registerJobKind({ kind: JUICIOS_JOB, timeoutS: 600, maxConcurrent: 1, maxAttempts: 2, run: async (ctx, payload) => juzgarPaginas(ctx.tenantId, String(payload.projectId ?? '')) });
}

// --- Lo que decide una persona -----------------------------------------------------------------------------------------

/** «Interesa» o «No interesa»: manda sobre el juicio de Brain. Nulo lo deshace. */
export async function corregirPagina(tenantId: string, projectId: string, pageId: string, d: 'si' | 'no' | null, by: string): Promise<void> {
  const [p] = await db.select({ id: seoContentPages.id }).from(seoContentPages).where(and(eq(seoContentPages.id, pageId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.tenantId, tenantId))).limit(1);
  if (!p) throw new PaginasError('Esa página ya no está en el mapa. Recarga la página.');
  if (d) await guardar(db, { tenantId, projectId, field: CAMPO_JUICIOS, source: 'persona', value: { [pageId]: { d, by: by.slice(0, 120), at: new Date().toISOString() } }, by, sumar: true });
  else await quitarClave(db, tenantId, projectId, CAMPO_JUICIOS, 'persona', pageId);
  await enqueueInventory(tenantId, projectId, 'juicios');
}

/**
 * Encarga retirar o redirigir unas páginas. Va en un solo paso, con la lista delante: no pasa por la cola de Arreglos, donde se
 * podría aprobar en bloque sin verla. Se vuelve a comprobar cada página con lo último que se sabe.
 */
export async function encargarPaginas(tenantId: string, projectId: string, accion: 'retirar' | 'redirigir', ids: string[], by: string): Promise<{ ok: boolean; message: string }> {
  const pedidas = [...new Set(ids)];
  if (!pedidas.length) throw new PaginasError('Elige al menos una página.');
  if (pedidas.length > MAX_ENCARGO) throw new PaginasError(`Como mucho ${MAX_ENCARGO} páginas por encargo: así se ve el efecto antes de seguir.`);
  const tecnica = TECNICA[accion];
  const item = await db.transaction(async (tx) => {
    await candado(tx, projectId);
    const g = await leerGuardado(tenantId, projectId, tx);
    // Puede pedir que no se toquen justo estas.
    if (g.contexto && !g.contexto.entendido) throw new PaginasError('Brain aún no ha leído el contexto del proyecto. Pulsa «Leerlo ahora» en Estrategia.');
    const vigentes = pedidas.filter((id) => g.veredictos[id]?.a === accion && g.correcciones[id]?.d !== 'si');
    const destinos = vigentes.flatMap((id) => g.veredictos[id].to ?? []);
    const rows = vigentes.length ? await tx.select({ id: seoContentPages.id, url: seoContentPages.url, active: seoContentPages.active, indexable: seoContentPages.indexable }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), inArray(seoContentPages.id, [...vigentes, ...destinos]))) : [];
    const viva = new Map(rows.filter((r) => r.active).map((r) => [r.id, r]));
    const lineas = vigentes.flatMap((id) => {
      const de = viva.get(id);
      const a = accion === 'redirigir' ? viva.get(g.veredictos[id].to ?? '') : null;
      return !de || (accion === 'redirigir' && !a?.indexable) ? [] : [{ url: de.url, linea: a ? lineaDestino(de.url, a.url) : `- ${de.url}` }];
    });
    if (lineas.length !== pedidas.length) throw new PaginasError('Alguna de esas páginas ha cambiado. Recarga la página y vuelve a elegir.');
    const urls = lineas.map((l) => l.url);
    const abiertos = await tx.select({ urls: seoPlanItems.urls }).from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), encargada()));
    if (abiertos.some((x) => x.urls.some((u) => urls.includes(u)))) throw new PaginasError('Alguna de esas páginas ya está encargada. Recarga la página.');
    const n = urls.length;
    const [row] = await tx
      .insert(seoPlanItems)
      .values({
        tenantId, projectId, technique: tecnica, planKey: `paginas:${randomUUID()}`, origin: 'persona', urls, priority: 2, score: 0,
        title: accion === 'retirar' ? `Retirar ${n === 1 ? '1 página' : `${n} páginas`} que no aportan` : `Redirigir ${n === 1 ? '1 página' : `${n} páginas`} a su equivalente`,
        description: [techniqueRecipe(tecnica) ?? '', '', '**Páginas:**', ...lineas.map((l) => l.linea)].join('\n'),
        estHours: techniqueHours(tecnica, n).toFixed(1),
        hypothesis: { verify: { check: 'reauditoria', checkAfterDays: 7, how: accion === 'retirar' ? 'Brain abre cada dirección: ya no debe existir (404 o 410) o debe llevar a otra página.' : 'Brain abre cada dirección: debe llevar a la página indicada.' } }
      })
      .returning({ id: seoPlanItems.id });
    return row;
  });
  let r: { ok: boolean; message: string };
  try {
    r = await approvePlanItem(tenantId, projectId, item.id, by);
  } catch (e) {
    r = { ok: false, message: e instanceof PlanError ? e.userMessage : 'No se pudo crear el encargo.' };
    if (!(e instanceof PlanError)) console.error('[seo] encargar páginas:', projectId, e instanceof Error ? e.message : e);
  }
  // Si no salió, no se queda pendiente en Arreglos, donde se podría aprobar sin ver la lista.
  await db.update(seoPlanItems).set({ status: 'caducada', updatedAt: new Date() }).where(and(eq(seoPlanItems.id, item.id), eq(seoPlanItems.status, 'pendiente')));
  return r;
}

// --- Pantalla ----------------------------------------------------------------------------------------------------------

export type FilaPagina = { id: string; nombre: string; url: string; clicks: number | null; position: number | null; motivo: string; destino: { nombre: string; url: string } | null };
export type QueHacerView = {
  retirar: FilaPagina[];
  redirigir: FilaPagina[];
  reescribir: FilaPagina[];
  /** No venden, pero traen gente: se dejan. */
  visitas: FilaPagina[];
  esperar: FilaPagina[];
  mantener: FilaPagina[];
  corregidas: { id: string; nombre: string; url: string; d: 'si' | 'no'; by: string }[];
  /** Ya encargadas y sin hacer. */
  encargadas: number;
  /** Artículos que Brain todavía no ha mirado. */
  sinMirar: number;
  servicios: boolean;
};
export async function getQueHacer(tenantId: string, projectId: string): Promise<QueHacerView> {
  const [g, rows, orders, [p]] = await Promise.all([
    leerGuardado(tenantId, projectId),
    db.select({ id: seoContentPages.id, url: seoContentPages.url, title: seoContentPages.title, h1: seoContentPages.h1, clicks: seoContentPages.clicks, position: seoContentPages.position, pageType: seoContentPages.pageType, indexable: seoContentPages.indexable }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true))),
    db.select({ urls: seoPlanItems.urls, status: seoPlanItems.status }).from(seoPlanItems).where(and(eq(seoPlanItems.tenantId, tenantId), eq(seoPlanItems.projectId, projectId), encargada())),
    db.select({ clientId: projects.clientId, offerings: clients.offerings }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1)
  ]);
  const by = new Map(rows.map((r) => [r.id, r]));
  const encargadas = new Set(orders.flatMap((o) => o.urls));
  const enMarcha = new Set(orders.filter((o) => o.status !== 'hecha').flatMap((o) => o.urls));
  const nombre = (r: (typeof rows)[number]) => cleanTitle(r) || r.url;
  const de = (a: string): FilaPagina[] =>
    Object.entries(g.veredictos)
      .flatMap(([id, v]) => {
        const r = by.get(id);
        // Lo que se acaba de encargar o de corregir no espera a que se rehaga el mapa para salir de la lista.
        if (!r || v.a !== a || encargadas.has(r.url) || g.correcciones[id]) return [];
        const to = by.get(v.to ?? '');
        if (a === 'redirigir' && !to) return [];
        return [{ id, nombre: nombre(r), url: r.url, clicks: r.clicks, position: r.position, motivo: v.m, destino: to ? { nombre: nombre(to), url: to.url } : null }];
      })
      .sort((x, y) => (a === 'retirar' || a === 'redirigir' ? (x.clicks ?? 0) - (y.clicks ?? 0) : (y.clicks ?? 0) - (x.clicks ?? 0)) || x.nombre.localeCompare(y.nombre, 'es'));
  // Lo que una persona dijo que no interesa sigue su camino con las cifras: aparece aquí en cuanto se rehace el mapa.
  const noInteresa = (a: 'retirar' | 'redirigir') => Object.entries(g.veredictos).filter(([id, v]) => v.a === a && g.correcciones[id]?.d === 'no').flatMap(([id, v]) => {
    const r = by.get(id);
    const to = by.get(v.to ?? '');
    return r && !encargadas.has(r.url) && (a === 'retirar' || to) ? [{ id, nombre: nombre(r), url: r.url, clicks: r.clicks, position: r.position, motivo: v.m, destino: to ? { nombre: nombre(to), url: to.url } : null }] : [];
  });
  const services = p ? (await valueContext(tenantId, projectId, p.clientId, p.offerings)).services : [];
  return {
    retirar: [...noInteresa('retirar'), ...de('retirar')], redirigir: [...noInteresa('redirigir'), ...de('redirigir')], reescribir: de('reescribir'), visitas: de('visitas'), esperar: de('esperar'), mantener: de('mantener'),
    corregidas: Object.entries(g.correcciones).flatMap(([id, c]) => {
      const r = by.get(id);
      return r ? [{ id, nombre: nombre(r), url: r.url, d: c.d, by: c.by }] : [];
    }),
    encargadas: rows.filter((r) => enMarcha.has(r.url)).length,
    sinMirar: rows.filter((r) => r.pageType === 'articulo' && r.indexable && cleanTitle(r).length >= 4 && !g.juicios[r.id]).length,
    servicios: services.length > 0 || Boolean(g.contexto?.entendido)
  };
}
export const getContexto = async (tenantId: string, projectId: string): Promise<ContextoView | null> => (await leerGuardado(tenantId, projectId)).contexto;
