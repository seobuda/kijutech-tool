import 'server-only';

// Módulo Web · ejecuciones en el núcleo (30 dic 2026): el trabajo de la cola, la pasada y el puerto por el que otros módulos piden.
import { and, eq, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { webSites, type WebSite } from '@/lib/db/schema';
import { registerExecutionProvider, type ExecAvailability, type ExecState } from '@/lib/core/executions';
import { registerJobKind, registerProcess } from '@/lib/core/jobs';
import type { HttpFn } from '@/lib/web/http';
import { normalizeDomain } from '@/lib/web/rules';
import { findSiteByDomain, getWebSettings, WebError } from '@/lib/web/store';
import { avanzar, crearRun, deEstreno, encolar, huecoPiloto, leerItems, leerRun, pasada, RUN_JOB, RUN_TICK, webLista } from '@/lib/web/runs/motor';
import { esWordPress } from '@/lib/web/runs/detectar';
import { refrescar, refrescarViejas } from '@/lib/web/runs/entorno';
import { sabe } from '@/lib/web/runs/protocolo';
import { RECETAS } from '@/lib/web/runs/recetas';
import { contar, cuentaEnlaces } from '@/lib/web/runs/rules';
import { ver, VER_JOB } from '@/lib/web/runs/ver';

const sinW = (d: string | null) => (d ?? '').replace(/^www\./, '');
/** La web conectada de un proyecto: la que tenga asignada o la del mismo dominio. */
export async function webDeProyecto(tenantId: string, projectId: string, webUrl: string | null): Promise<WebSite | null> {
  const dominio = sinW(normalizeDomain(webUrl ?? ''));
  const rows = await db.select().from(webSites).where(and(eq(webSites.tenantId, tenantId), eq(webSites.kind, 'wordpress'), or(eq(webSites.projectId, projectId), dominio ? eq(webSites.domain, dominio) : undefined, dominio ? eq(webSites.domain, `www.${dominio}`) : undefined)));
  // El dominio manda siempre: una web asignada por error a otro proyecto no se toca.
  const valen = rows.filter((r) => !dominio || sinW(r.domain) === dominio);
  return valen.find((r) => r.projectId === projectId) ?? valen[0] ?? null;
}
export const capacidadesDe = (s: Pick<WebSite, 'env'>): string[] => (Array.isArray(s.env?.capacidades) ? (s.env.capacidades as string[]) : []);

const OLVIDA_MS = 3 * 60_000;
const preguntando = new Set<string>();
/** Quien acaba de actualizar el plugin no espera a la siguiente pasada: se pregunta por detrás, sin frenar la pantalla. */
function preguntarLuego(tenantId: string, site: WebSite) {
  const visto = Date.parse(String(site.env?.vistoAt ?? ''));
  if (!(Date.now() - visto > OLVIDA_MS) || preguntando.has(site.id)) return;
  preguntando.add(site.id);
  void refrescar(tenantId, site).catch(() => undefined).finally(() => preguntando.delete(site.id));
}

/** `http`: preguntar al plugin antes de decir que no puede. Solo al encargar: al pintar una pantalla no se llama a la web. */
export async function disponible(tenantId: string, q: { projectId: string; clientId: string | null; webUrl: string | null; recipe: string }, alEncargar: false | { http?: HttpFn } = false): Promise<ExecAvailability & { site?: WebSite }> {
  const receta = RECETAS[q.recipe];
  if (!receta) return { ok: false, reason: 'no_sabe', message: 'Brain todavía no sabe hacer esto.' };
  const s = await getWebSettings(tenantId);
  if (!s.enabled || s.mode !== 'real') return { ok: false, reason: 'apagado', message: 'Los trabajos en webs están apagados.' };
  let site = await webDeProyecto(tenantId, q.projectId, q.webUrl);
  // Antes que «conéctala»: conectar la web de un cliente no serviría de nada.
  if (receta.fase === 'en_prueba' && !site?.testSite) return { ok: false, reason: 'no_sabe', message: 'Brain todavía está aprendiendo a hacer esto: de momento, a mano.' };
  if (!site) {
    // «sin_web»: no hay nada que conectar, así que nadie tiene que esperar a que se conecte.
    const dominio = sinW(normalizeDomain(q.webUrl ?? ''));
    if (!dominio) return { ok: false, reason: 'sin_web', message: 'El proyecto no tiene web: ponla en Editar proyecto.' };
    const otra = (await findSiteByDomain(tenantId, dominio)) ?? (await findSiteByDomain(tenantId, `www.${dominio}`));
    if (otra || (await esWordPress(q.webUrl!)) === false) return { ok: false, reason: 'sin_web', message: 'La web no es WordPress: esto se hace a mano.' };
  }
  if (site?.env?.noEsWordPress === true) return { ok: false, reason: 'sin_web', message: 'La web no es WordPress: esto se hace a mano.', href: `/dashboard/webs/conectar?proyecto=${q.projectId}`, enlace: 'Ver la conexión' };
  if (!site || !site.connectorSecret || !site.checkedAt) return { ok: false, reason: 'sin_conectar', message: 'Conecta la web para que lo haga Brain.', href: `/dashboard/webs/conectar?proyecto=${q.projectId}` };
  if (site.clientId && q.clientId && site.clientId !== q.clientId) return { ok: false, reason: 'sin_web', message: 'Esa web está asignada a otro cliente en Webs.' };
  const no = await webLista(tenantId, site, q.recipe);
  if (no) return { ok: false, reason: 'pausada', message: no, site };
  if (alEncargar && !sabe(capacidadesDe(site), receta.necesita)) site = await refrescar(tenantId, site, alEncargar.http);
  if (!sabe(capacidadesDe(site), receta.necesita)) {
    if (!alEncargar) preguntarLuego(tenantId, site);
    return { ok: false, reason: 'no_sabe', message: 'El plugin no puede hacer esto en esta web. Mira en WordPress, en Ajustes → Kijutech, si está al día y con los permisos marcados. Si acabas de actualizarlo, vuelve a abrir esto en un minuto. Si sigue igual, hazlo a mano.' };
  }
  return { ok: true, siteId: site.id, antes: receta.antes || (await deEstreno(tenantId, site.id, receta)), pruebas: site.testSite, site };
}

let hecho = false;
export function registerWebRuns(): void {
  if (hecho) return;
  hecho = true;
  // Prioridad peor que la de SEO: un trabajo largo no retrasa lo demás. Varias webs a la vez, y dentro de cada una de uno en uno.
  registerJobKind({
    kind: RUN_JOB, timeoutS: 900, maxConcurrent: 3, maxAttempts: 1,
    run: async (ctx, p) => {
      const latido = setInterval(() => void ctx.heartbeat().catch(() => undefined), 20_000);
      try {
        const r = await avanzar(ctx.tenantId, String(p.runId ?? ''), {}, ctx.signal);
        if (r.sigue) await encolar({ id: String(p.runId), tenantId: ctx.tenantId }, r.estado === 'reintento' ? 60_000 : r.estado === 'mirando' ? 10_000 : 2_000);
        return { estado: r.estado };
      } finally {
        clearInterval(latido);
      }
    }
  });
  // Google tarda hasta un minuto en abrir una página: aparte, para no tener parado el trabajo de la web.
  registerJobKind({ kind: VER_JOB, timeoutS: 130, maxConcurrent: 2, maxAttempts: 1, run: async (ctx, p) => ver(ctx.tenantId, String(p.shotId ?? '')) });
  registerJobKind({ kind: RUN_TICK, timeoutS: 120, maxConcurrent: 1, maxAttempts: 1, run: async (ctx) => { const r = await pasada(ctx.tenantId); return { ...r, preguntadas: await refrescarViejas(ctx.tenantId) }; } });
  registerProcess({ key: RUN_TICK, scopeType: 'cuenta', label: 'Trabajos de Brain en las webs', defaultEveryMinutes: 5, enqueue: () => ({ kind: RUN_TICK, priority: 6 }) });
  registerExecutionProvider('web', {
    availability: async (tenantId, q) => {
      const { site: _site, ...r } = await disponible(tenantId, q);
      return r as ExecAvailability;
    },
    request: async (tenantId, r) => {
      const d = await disponible(tenantId, { projectId: r.projectId, clientId: r.clientId, webUrl: r.webUrl, recipe: r.recipe }, {});
      // Un tipo de trabajo apagado en la web no impide los demás.
      if (!d.ok) {
        const deLaReceta = d.reason === 'no_sabe' || Boolean(d.site?.recipesOff.includes(r.recipe));
        return { ok: false, error: d.message, parar: !deLaReceta, deLaReceta };
      }
      const crear = () => crearRun(tenantId, { siteId: d.siteId, projectId: r.projectId, clientId: r.clientId, recipe: r.recipe, title: r.title, origin: r.origin, input: r.input, by: r.by, runAt: r.runAt, revertAt: r.revertAt });
      try {
        if (r.input.piloto !== true) return { ok: true, id: (await crear()).id };
        // Mirar si hay hueco y crear, sin que otra vuelta se cuele en medio.
        return await db.transaction(async (tx) => {
          const [c] = (await tx.execute(sql`SELECT pg_try_advisory_xact_lock(hashtext('web_piloto'), hashtext(${d.siteId})) AS libre`)) as unknown as { libre: boolean }[];
          const no = c.libre ? await huecoPiloto(tenantId, d.siteId, r.recipe, r.input) : { error: 'Brain ya está eligiendo un trabajo para esta web.', parar: true };
          return no ? { ok: false as const, ...no } : { ok: true as const, id: (await crear()).id };
        });
      } catch (e) {
        if (e instanceof WebError) return { ok: false, error: e.userMessage };
        throw e;
      }
    },
    summary: async (tenantId, id) => {
      const r = await leerRun(tenantId, id);
      if (!r) return null;
      const items = await leerItems(r.id);
      return { id: r.id, state: r.status as ExecState, recipe: r.recipe, title: r.title, counts: contar(items), cambiado: r.recipe === 'cadenas' ? cuentaEnlaces(items) : null, error: r.error, updatedAt: r.updatedAt.toISOString() };
    }
  });
}
