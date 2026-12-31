import 'server-only';

// Módulo Web · productos agotados: los que llevan un aviso de Brain que ya sobra y los que siguen saliendo en Google. Sus páginas
// se abren aparte: si entraran con las del diagnóstico, cambiarían lo que se deduce de toda la web.
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { crawlPages, findings } from '@/lib/db/schema';
import type { FindingInput } from '@/lib/core/findings';
import { sameSite } from '@/lib/core/crawl-extract';
import { gscPropertiesForProject } from '@/lib/core/gsc';
import { mismaUrl } from '@/lib/web/runs/rules';
import { productoAgotado, type PaginaWeb } from './reglas';

export const DE_MAS = 'web.aviso_agotado_de_mas';
export const EN_GOOGLE = 'web.agotado_en_google';
const AVISOS_MAX = 20;
const GOOGLE_MAX = 8;
const SEMANA = 7 * 86_400_000;

/** Los productos con el aviso puesto: lo último que hizo Brain en cada uno, si no fue quitarlo. */
async function conAviso(tenantId: string, siteId: string, casa: string): Promise<{ id: string; url: string }[]> {
  const rows = (await db.execute(sql`
    SELECT DISTINCT ON (i.url) i.id, i.url, coalesce(i.payload->'espera'->>'quita', '') AS quita
    FROM web_run_items i JOIN web_runs r ON r.id = i.run_id
    WHERE r.recipe = 'agotados' AND r.tenant_id = ${tenantId} AND r.site_id = ${siteId} AND i.status IN ('comprobado', 'aceptado') AND i.url IS NOT NULL
    ORDER BY i.url, i.created_at DESC, i.id`)) as unknown as { id: string; url: string; quita: string }[];
  return rows.filter((r) => r.quita !== 'true' && URL.canParse(r.url) && sameSite(r.url, casa)).map(({ id, url }) => ({ id, url }));
}
/** Productos agotados en el último repaso que la gente sigue viendo en Google. Null: sin repaso o sin Search Console. */
async function enGoogle(tenantId: string, projectId: string, runId: string | null): Promise<{ url: string; impresiones: number }[] | null> {
  const props = (await gscPropertiesForProject(tenantId, projectId)).filter((p) => p.lastDate).map((p) => p.id);
  if (!props.length || !runId) return null;
  // Search Console llega con unos tres días de retraso.
  const rows = (await db.execute(sql`
    SELECT c.url, c.canonical, concat(c.robots_meta, ' ', c.x_robots) AS robots, max(t.n)::int AS impresiones
    FROM ${crawlPages} c JOIN (
      SELECT p.url_hash, sum(d.impressions) AS n FROM gsc_daily d JOIN gsc_pages p ON p.id = d.page_id
      WHERE d.property_id IN (${sql.join(props.map((x) => sql`${x}`), sql`, `)}) AND d.search_type = 1 AND d.date >= current_date - 31
      GROUP BY d.property_id, p.url_hash HAVING sum(d.impressions) >= 10
    ) t ON t.url_hash = c.url_hash
    WHERE c.run_id = ${runId} AND c.status_code = 200 AND c.jsonld::text ~ '(OutOfStock|SoldOut)'
    GROUP BY 1, 2, 3 ORDER BY 4 DESC`)) as unknown as { url: string; canonical: string | null; robots: string; impresiones: number }[];
  return rows.filter((r) => !/noindex|none/i.test(r.robots) && (!r.canonical || mismaUrl(r.canonical, r.url))).map((r) => ({ url: r.url, impresiones: Number(r.impresiones) }));
}
/** Veinte por semana, y cada semana las siguientes. */
export function turno<T>(xs: T[], hoy: Date, max = AVISOS_MAX): T[] {
  if (xs.length <= max) return xs;
  const desde = (Math.floor(hoy.getTime() / SEMANA) * max) % xs.length;
  return [...xs, ...xs].slice(desde, desde + max);
}

type Bajar = (urls: { url: string; vende: boolean }[]) => Promise<{ paginas: PaginaWeb[]; vistas: Set<string> }>;
/** `resuelto`: si un aviso que ya no sale se puede dar por arreglado. */
export async function mirarAgotados(o: { tenantId: string; projectId: string; siteId: string; casa: string; runId: string | null; hoy: Date; bajar: Bajar }): Promise<{ fallos: FindingInput[]; resuelto: (kind: string, url: string | null) => boolean }> {
  const avisos = await conAviso(o.tenantId, o.siteId, o.casa);
  const google = await enGoogle(o.tenantId, o.projectId, o.runId);
  const tocan = turno(avisos, o.hoy);
  // Las que ya tienen el aviso abierto se vuelven a mirar aunque hayan salido del repaso.
  const abiertas = google ? (await db.select({ url: findings.url }).from(findings).where(and(eq(findings.tenantId, o.tenantId), eq(findings.projectId, o.projectId), inArray(findings.kind, [EN_GOOGLE]), eq(findings.status, 'abierto'))).orderBy(findings.lastSeen).limit(GOOGLE_MAX)).flatMap((f) => f.url ?? []) : [];
  const miradas = [...new Set([...abiertas, ...(google ?? []).slice(0, GOOGLE_MAX).map((g) => g.url)])];
  const { paginas, vistas } = await o.bajar([...new Set([...tocan.map((a) => a.url), ...miradas])].map((url) => ({ url, vende: false })));
  const como = new Map(paginas.map((p) => [p.url, productoAgotado(p)]));
  const fallos: FindingInput[] = [];
  // Con el trabajo de Brain en la clave: si se agota y se repone otra vez, es un aviso nuevo.
  for (const a of tocan) if (como.get(a.url) === 'aviso_de_mas') fallos.push({ kind: DE_MAS, dedupeKey: `${DE_MAS}:${a.id}`, url: a.url, value: null, evidence: {} });
  for (const url of miradas) if (como.get(url) === 'sin_alternativa') { const n = google!.find((g) => g.url === url)?.impresiones ?? null; fallos.push({ kind: EN_GOOGLE, dedupeKey: `${EN_GOOGLE}:${url}`.slice(0, 500), url, value: n, evidence: { impresiones: n } }); }
  const claro = (url: string) => vistas.has(url) && como.get(url) !== 'no_se';
  return { fallos, resuelto: (kind, url) => Boolean(url) && (kind === DE_MAS ? !avisos.some((a) => a.url === url) || claro(url!) : google !== null && claro(url!)) };
}
