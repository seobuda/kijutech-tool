import 'server-only';

// Módulo Web · diagnóstico semanal de las webs conectadas (31 dic 2026). Mira hasta 12 páginas y lo que cuenta el plugin, y lo
// deja como fallos del núcleo: de ahí salen las tareas de siempre, sin otra lista. No usa IA ni cambia nada en la web.
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlPages, findings, projects, webSites, type WebSite } from '@/lib/db/schema';
import { registerFindingKind, syncFindings } from '@/lib/core/findings';
import { lastCrawl, safeFetcher, type Fetcher } from '@/lib/core/crawler';
import { registerJobKind, registerProcess } from '@/lib/core/jobs';
import type { HttpFn } from '@/lib/web/http';
import { connection, connectorFor, getWebSettings } from '@/lib/web/store';
import { llamar } from '@/lib/web/runs/protocolo';
import { diagnosticar, mirados, TIPOS, type PaginaWeb, type Salud } from './reglas';
import { elegirPaginas } from './paginas';

export const DIAGNOSTICO = 'web.diagnostico';
const CADA_MS = 6.5 * 86_400_000;

/** Los plugins anteriores al 2.1 no saben contar cómo está la web. */
export const cuentaSalud = (v: unknown): boolean => { const [a, m] = String(v ?? '').split('.').map(Number); return a > 2 || (a === 2 && m >= 1); };
/** Baja las páginas de una en una y despacio: es la web de un cliente en marcha. */
async function bajar(urls: { url: string; vende: boolean }[], fetcher: Fetcher, signal?: AbortSignal): Promise<{ paginas: PaginaWeb[]; /** También las que ya no existen: su fallo se ha ido con ellas. */ vistas: Set<string> }> {
  const out: PaginaWeb[] = [];
  const vistas = new Set<string>();
  for (const { url, vende } of urls) {
    if (signal?.aborted) break;
    const r = await fetcher(url).catch(() => null);
    if (r?.status === 200 && r.body && /html/i.test(r.contentType ?? 'html')) { out.push({ url, vende, html: r.body }); vistas.add(url); }
    else if (r && r.status >= 300 && r.status < 500 && r.status !== 403 && r.status !== 429) vistas.add(url);
    await new Promise((s) => setTimeout(s, 400));
  }
  return { paginas: out, vistas };
}

export async function diagnosticarWeb(tenantId: string, site: WebSite, dep: { fetcher?: Fetcher; http?: HttpFn; hoy?: Date; signal?: AbortSignal } = {}): Promise<{ paginas: number; salud: boolean; fallos: number } | null> {
  if (!site.projectId) return null;
  const run = await lastCrawl(site.projectId);
  const filas = run ? await db.select({ url: crawlPages.url, statusCode: crawlPages.statusCode, title: crawlPages.title, wordCount: crawlPages.wordCount, depth: crawlPages.depth, robotsMeta: crawlPages.robotsMeta }).from(crawlPages).where(eq(crawlPages.runId, run.id)) : [];
  const elegidas = elegirPaginas(`https://${site.domain}/`, filas);
  // Donde ya había un fallo se vuelve siempre: si no, nadie sabría que se ha arreglado.
  const con = await db.selectDistinct({ url: findings.url }).from(findings).where(and(eq(findings.projectId, site.projectId), eq(findings.source, DIAGNOSTICO), eq(findings.status, 'abierto'), isNotNull(findings.url))).limit(12);
  const vende = new Map(elegirPaginas(`https://${site.domain}/`, filas, 500).map((p) => [p.url, p.vende]));
  for (const { url } of con) if (url && !elegidas.some((p) => p.url === url)) elegidas.push({ url, vende: vende.get(url) ?? true });
  const { paginas, vistas } = await bajar(elegidas, dep.fetcher ?? safeFetcher, dep.signal);
  if (dep.signal?.aborted) return null;
  // Con media web sin contestar no se puede decir que algo se haya arreglado.
  const fiables = paginas.length > 0 && paginas.length >= elegidas.length * 0.7;
  let salud: Salud | null = null;
  const conn = connectorFor(site);
  if (conn && cuentaSalud(site.env?.version)) salud = await llamar<Salud>(dep.http ?? (await connection(tenantId)).http, conn, '/salud', {}).catch(() => null);
  if (!fiables && !salud) return { paginas: 0, salud: false, fallos: 0 };
  const fallos = diagnosticar(fiables ? paginas : [], salud, dep.hoy ?? new Date());
  await syncFindings(tenantId, site.projectId, DIAGNOSTICO, fallos, mirados(fiables, salud), (f) => !f.url || vistas.has(f.url));
  return { paginas: paginas.length, salud: Boolean(salud), fallos: fallos.length };
}

const anotar = (id: string) => db.update(webSites).set({ env: sql`coalesce(${webSites.env}, '{}'::jsonb) || jsonb_build_object('diagnostico', ${new Date().toISOString()}::text)` }).where(eq(webSites.id, id));

export async function diagnosticoSemanal(tenantId: string, latido: () => Promise<unknown>, signal?: AbortSignal): Promise<{ webs: number; fallos: number; sinMirar: number }> {
  const r = { webs: 0, fallos: 0, sinMirar: 0 };
  const s = await getWebSettings(tenantId);
  if (!s.enabled || s.mode !== 'real') return r;
  const rows = await db.select({ site: webSites }).from(webSites).innerJoin(projects, eq(projects.id, webSites.projectId)).where(and(eq(webSites.tenantId, tenantId), eq(projects.tenantId, tenantId), eq(webSites.kind, 'wordpress'), isNotNull(webSites.checkedAt)));
  for (const { site } of rows) {
    if (signal?.aborted) break;
    const ultimo = Date.parse(String((site.env as Record<string, unknown> | null)?.diagnostico ?? ''));
    if (ultimo > Date.now() - CADA_MS) continue;
    await latido();
    const d = await diagnosticarWeb(tenantId, site, { signal }).catch((e) => (console.error('[web.diagnostico]', site.domain, e instanceof Error ? e.message : e), null));
    if (!d || (!d.paginas && !d.salud)) { r.sinMirar++; continue; }
    await anotar(site.id);
    r.webs++;
    r.fallos += d.fallos;
  }
  return r;
}

let hecho = false;
export function registerWebDiagnostico(): void {
  if (hecho) return;
  hecho = true;
  for (const t of TIPOS) registerFindingKind({ kind: t.kind, title: t.title, explain: t.explain, severityDefault: t.severity });
  registerJobKind({ kind: DIAGNOSTICO, timeoutS: 900, maxConcurrent: 1, maxAttempts: 1, run: async (ctx) => diagnosticoSemanal(ctx.tenantId, () => ctx.heartbeat().catch(() => undefined), ctx.signal) });
  // Pasa cada día y mira solo las webs que llevan una semana sin mirarse.
  registerProcess({ key: DIAGNOSTICO, scopeType: 'cuenta', label: 'Diagnóstico de las webs conectadas', defaultEveryMinutes: 1440, enqueue: () => ({ kind: DIAGNOSTICO, priority: 8 }) });
}
