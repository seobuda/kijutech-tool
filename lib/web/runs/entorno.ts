import 'server-only';

// Módulo Web · lo que declara el plugin de cada web (31 dic 2026). El plugin se actualiza solo y sus permisos se cambian en
// WordPress: Brain vuelve a preguntar cada pocas horas, y también antes de decir que una web no puede hacer algo.
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites, type WebSite } from '@/lib/db/schema';
import type { HttpFn } from '@/lib/web/http';
import { leerSitio, type Entorno } from '@/lib/web/runs/protocolo';
import { connection, connectorFor, getWebSettings } from '@/lib/web/store';

export const envDe = (e: Entorno): Record<string, unknown> => ({ version: e.version, wp: e.wp, php: e.php, nombre: e.nombre, capacidades: e.capacidades, soloLectura: e.solo_lectura, ...e.entorno, vistoAt: new Date().toISOString() });

/** Pregunta al plugin qué sabe hacer y lo guarda. Si no contesta, se queda lo que había. */
export async function refrescar(tenantId: string, site: WebSite, http?: HttpFn): Promise<WebSite> {
  const conn = connectorFor(site);
  if (!conn || !site.checkedAt || site.status === 'pausada') return site;
  const c = http ? null : await connection(tenantId);
  if (c && c.mode !== 'real') return site;
  const e = await leerSitio(http ?? c!.http, conn).catch(() => null);
  const nuevo = e && Number(e.protocolo) >= 2 && Array.isArray(e.capacidades) ? envDe(e) : { vistoAt: new Date().toISOString() };
  const [r] = await db.update(webSites).set({ env: sql`coalesce(${webSites.env}, '{}'::jsonb) || ${JSON.stringify(nuevo)}::jsonb` }).where(and(eq(webSites.id, site.id), eq(webSites.tenantId, tenantId))).returning();
  return r ?? site;
}

const CADA_H = 6;
/** Unas pocas por pasada: las que hace más que no se miran. */
export async function refrescarViejas(tenantId: string, http?: HttpFn): Promise<number> {
  if (!http && !(await getWebSettings(tenantId)).enabled) return 0;
  const visto = sql`(${webSites.env}->>'vistoAt')`;
  const rows = await db.select().from(webSites).where(and(eq(webSites.tenantId, tenantId), eq(webSites.kind, 'wordpress'), isNotNull(webSites.checkedAt), isNotNull(webSites.connectorSecret), sql`${webSites.status} <> 'pausada'`, sql`(${visto} IS NULL OR ${visto}::timestamptz < now() - make_interval(hours => ${CADA_H}))`)).orderBy(asc(sql`coalesce(${visto}, '')`)).limit(5);
  for (const s of rows) await refrescar(tenantId, s, http);
  return rows.length;
}
