import 'server-only';

// Módulo Web · ensayos: encargar cualquier trabajo a una web de pruebas y ver cuánto cuesta cada habilidad. Nunca en la web de un cliente.
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webRunItems, webRuns, webSites } from '@/lib/db/schema';
import type { ExecBy } from '@/lib/core/executions';
import { crearRun } from '@/lib/web/runs/motor';
import { RECETAS } from '@/lib/web/runs/recetas';
import { disponible } from '@/lib/web/runs/register';
import { getSite, WebError } from '@/lib/web/store';

export const websDePrueba = (tenantId: string) => db.select({ id: webSites.id, nombre: webSites.name, dominio: webSites.domain }).from(webSites).where(and(eq(webSites.tenantId, tenantId), eq(webSites.testSite, true))).orderBy(asc(webSites.name));

const DEL_MOTOR = ['topeUsd', 'copia', 'desde', 'deshaciendo'];
export async function ensayar(tenantId: string, siteId: string, recipe: string, datos: string, by: ExecBy): Promise<string> {
  const site = await getSite(tenantId, siteId);
  if (!site?.testSite || !site.projectId) throw new WebError('Solo se ensaya en una web marcada como de pruebas y con proyecto.');
  if (!Object.hasOwn(RECETAS, recipe)) throw new WebError('Elige un trabajo.');
  let input: unknown;
  try { input = JSON.parse(datos.slice(0, 20_000)); } catch { throw new WebError('Los datos no están bien escritos: revisa comillas y llaves.'); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new WebError('Los datos tienen que ir entre llaves.');
  // Lo que el motor guarda para sí (el tope, la copia hecha…) no se escribe a mano.
  for (const k of DEL_MOTOR) delete (input as Record<string, unknown>)[k];
  if (!RECETAS[recipe].entradas(input as Record<string, unknown>).length) throw new WebError('Esos datos no son los que pide este trabajo.');
  const d = await disponible(tenantId, { projectId: site.projectId, clientId: site.clientId, webUrl: `https://${site.domain}/`, recipe }, {});
  if (!d.ok) throw new WebError(d.message);
  if (d.siteId !== site.id) throw new WebError('El proyecto de esa web apunta a otra web.');
  // `soloPruebas` lo para si la web deja de ser de pruebas; `verAntes`, para mirar siempre lo que va a hacer.
  const run = await crearRun(tenantId, { siteId: site.id, projectId: site.projectId, clientId: site.clientId, recipe, title: `Ensayo: ${RECETAS[recipe].accion}`, origin: { kind: 'panel', ref: null }, input: { ...input, soloPruebas: true, verAntes: true }, by });
  return run.id;
}

export type CosteHabilidad = { recipe: string; trabajos: number; filas: number; usd: number };
/** Lo gastado en las webs de pruebas, por habilidad. */
export async function costesDeEnsayos(tenantId: string): Promise<CosteHabilidad[]> {
  const filas = sql<number>`(select count(*)::int from ${webRunItems} i where i.run_id = ${webRuns.id})`;
  const rows = await db.select({ recipe: webRuns.recipe, trabajos: sql<number>`count(*)::int`, filas: sql<number>`sum(${filas})::int`, usd: sql<number>`sum(${webRuns.costUsd})::float` }).from(webRuns).innerJoin(webSites, eq(webSites.id, webRuns.siteId)).where(and(eq(webRuns.tenantId, tenantId), eq(webSites.testSite, true))).groupBy(webRuns.recipe).orderBy(asc(webRuns.recipe));
  return rows.map((r) => ({ recipe: r.recipe, trabajos: Number(r.trabajos), filas: Number(r.filas), usd: Number(r.usd) }));
}
