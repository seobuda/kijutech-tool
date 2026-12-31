import 'server-only';

// Módulo Web · operaciones con efectos (11 dic 2026). Las usan las herramientas del agente (lib/web/register.ts) y las
// acciones del panel (lib/web/actions.ts), que ya comprobaron permisos. Cada operación queda en web_operations.
import { cloudflareVerify, cloudflareWorkerDomains } from '@/lib/web/cloudflare';
import { githubWhoAmI } from '@/lib/web/github';
import { wpBackups, wpPageSchema, wpPatch, wpRestore, wpSiteInfo, type PageSchema, type PatchResponse } from '@/lib/web/connector';
import { provisionAstroSite, checkDomainDns, type HumanTask, type ProvisionState } from '@/lib/web/provision';
import { cacheBust, checkChange, executorAllowed, stylesheetUrls, type DnsCheck, type Ownership } from '@/lib/web/rules';
import { WebHttpError } from '@/lib/web/http';
import type { DecidedBy } from '@/lib/core/decided-by';
import { publicError } from '@/lib/errors';
import { db } from '@/lib/db/drizzle';
import { webSites } from '@/lib/db/schema';
import { and, eq, lt, ne, or } from 'drizzle-orm';
import type { PatchOp } from '@/lib/web/page-schema';
import { connection, connectorFor, getSite, logOperation, markCredential, setSiteStatus, WebError, type Provider } from '@/lib/web/store';
import type { WebSite } from '@/lib/db/schema';
import { refrescar } from '@/lib/web/runs/entorno';

/** Mensaje para el usuario: los nuestros tal cual; el resto, genérico (publicError) y el detalle a los logs. */
const msg = (e: unknown, fallback: string) => (e instanceof WebError ? e.userMessage : e instanceof WebHttpError ? e.message.slice(0, 300) : publicError(e, fallback));

/** Candado de creación: pasa a «creando» solo si no lo estaba ya (o lleva más de 15 min, un intento colgado). Atómico. */
const PROVISION_LOCK_MS = 15 * 60_000;
async function takeProvisionLock(tenantId: string, siteId: string): Promise<boolean> {
  const stale = new Date(Date.now() - PROVISION_LOCK_MS);
  const rows = await db
    .update(webSites)
    .set({ status: 'creando', updatedAt: new Date() })
    .where(and(eq(webSites.tenantId, tenantId), eq(webSites.id, siteId), or(ne(webSites.status, 'creando'), lt(webSites.updatedAt, stale))))
    .returning({ id: webSites.id });
  return rows.length === 1;
}

export async function testCredential(tenantId: string, provider: Provider): Promise<string> {
  const c = await connection(tenantId);
  try {
    if (provider === 'github') {
      if (!c.github) throw new WebError('Falta el token de GitHub.');
      const who = await githubWhoAmI(c.http, c.github);
      if (c.mode === 'real') await markCredential(tenantId, provider, true);
      return `GitHub: conectado como ${who}${c.mode === 'simulado' ? ' (simulado)' : ''}.`;
    }
    if (!c.cloudflare) throw new WebError('Falta el token de Cloudflare.');
    const st = await cloudflareVerify(c.http, c.cloudflare);
    if (c.mode === 'real') await markCredential(tenantId, provider, true);
    return `Cloudflare: token ${st}${c.mode === 'simulado' ? ' (simulado)' : ''}.`;
  } catch (e) {
    if (c.mode === 'real') await markCredential(tenantId, provider, false, msg(e, 'error'));
    throw e;
  }
}

/** Mira el DNS de un dominio sin tocar nada (para enseñarlo en la propuesta antes del OK). */
export async function previewDomain(tenantId: string, domain: string): Promise<{ zone: string | null; check: DnsCheck; mode: string }> {
  const c = await connection(tenantId);
  if (!c.cloudflare) throw new WebError('Falta el token de Cloudflare (Clientes → Webs gestionadas → Conexiones).');
  const r = await checkDomainDns(c.http, c.cloudflare, c.settings.cloudflareAccountId, domain);
  return { ...r, mode: c.mode };
}

export type ProvisionSummary = { ok: boolean; text: string; humanTasks: HumanTask[]; urls: { site: string; keystatic: string; repo: string | null } };

/** Crea (o reanuda) una web Astro registrada. Idempotente: si falló a medias, salta lo hecho. */
export async function runProvision(tenantId: string, siteId: string, by: string): Promise<ProvisionSummary> {
  const site = await getSite(tenantId, siteId);
  if (!site || site.kind !== 'astro') throw new WebError('Esa web no existe o no es una web Astro.');
  const c = await connection(tenantId);
  if (!c.github || !c.cloudflare) throw new WebError('Faltan los tokens de GitHub y Cloudflare (Conexiones).');
  if (!(await takeProvisionLock(tenantId, siteId))) throw new WebError('Esa web ya se está creando: espera a que termine.');
  try {
    return await provisionLocked(tenantId, siteId, by, site, c);
  } catch (e) {
    // Si algo lanza a medias, el candado no puede quedar puesto 15 minutos: la web pasa a «error» y se puede reanudar.
    await setSiteStatus(tenantId, siteId, 'error', { lastError: msg(e, 'La creación se interrumpió.') }).catch(() => undefined);
    throw e;
  }
}

async function provisionLocked(tenantId: string, siteId: string, by: string, site: WebSite, c: Awaited<ReturnType<typeof connection>>): Promise<ProvisionSummary> {
  if (!c.github || !c.cloudflare) throw new WebError('Faltan los tokens de GitHub y Cloudflare (Conexiones).');
  const brief = site.brief as { siteName?: string; tagline?: string; email?: string; heroTitle?: string; heroText?: string };
  const out = await provisionAstroSite(
    {
      domain: site.domain,
      brief: { siteName: brief.siteName || site.name, tagline: brief.tagline, email: brief.email, heroTitle: brief.heroTitle, heroText: brief.heroText },
      owner: c.settings.githubOwner,
      templateRepo: c.settings.templateRepo,
      accountId: c.settings.cloudflareAccountId,
      githubToken: c.github,
      cloudflareToken: c.cloudflare,
      buildsApi: c.settings.buildsApi,
      // Un estado de una pasada en otro modo (simulado frente a real) no vale: se empieza de cero.
      state: ((site.provision as { mode?: string } | null)?.mode === c.mode ? site.provision : {}) as ProvisionState
    },
    c.http
  );
  const simulated = c.mode === 'simulado';
  for (const s of out.steps) {
    if (s.status === 'saltado') continue;
    await logOperation(tenantId, siteId, { kind: `crear:${s.step}`, status: simulated ? 'simulado' : s.status === 'ok' ? 'ok' : s.status === 'aviso' ? 'aviso' : 'error', summary: s.detail, detail: { step: s.step, mode: c.mode }, by });
  }
  const provision = { ...out.state, humanTasks: out.humanTasks, urls: out.urls, mode: c.mode } as unknown as Record<string, unknown>;
  await setSiteStatus(tenantId, siteId, out.ok ? 'desplegando' : 'error', { provision, repo: out.state.done?.repo ? out.state.repo ?? null : null, workerName: out.state.workerName ?? null, lastError: out.ok ? null : (out.steps.at(-1)?.detail ?? 'Error') });
  const lines = out.steps.map((s) => `${s.status === 'ok' ? '✅' : s.status === 'error' ? '❌' : s.status === 'saltado' ? '↪️' : '⚠️'} ${s.step}: ${s.detail}`);
  const text = [
    simulated ? 'MODO SIMULADO: no se ha creado nada real.' : '',
    ...lines,
    out.ok ? `Web: ${out.urls.site} · Keystatic: ${out.urls.keystatic}${out.urls.repo ? ` · Repo: ${out.urls.repo}` : ''}` : '',
    out.humanTasks.length ? `Tareas humanas: ${out.humanTasks.map((t) => t.title).join(' · ')} (pasos en Clientes → Webs gestionadas).` : ''
  ]
    .filter(Boolean)
    .join('\n');
  return { ok: out.ok, text, humanTasks: out.humanTasks, urls: out.urls };
}

/** ¿Está publicada? Dominio enganchado al Worker y la web responde 200. Si sí, pasa a «activa». */
export async function checkDeployment(tenantId: string, siteId: string, by: string): Promise<{ ok: boolean; text: string }> {
  const site = await getSite(tenantId, siteId);
  if (!site || site.kind !== 'astro') throw new WebError('Esa web no existe o no es una web Astro.');
  const c = await connection(tenantId);
  const notes: string[] = [];
  let attached = false;
  if (c.cloudflare && c.settings.cloudflareAccountId) {
    try {
      const d = await cloudflareWorkerDomains(c.http, c.cloudflare, c.settings.cloudflareAccountId, site.domain);
      attached = d.some((x) => x.hostname === site.domain);
      notes.push(attached ? `Dominio enganchado al Worker ${d[0]?.service}.` : 'El dominio aún no está enganchado a ningún Worker (¿falta el primer build?).');
      if (!attached) {
        // Entre el alta y el primer build alguien pudo crear un registro en ese nombre: se vuelve a mirar (sin tocar nada).
        const dns = await checkDomainDns(c.http, c.cloudflare, c.settings.cloudflareAccountId, site.domain);
        if (!dns.check.ok) notes.push(`Ojo: el nombre ya no está libre (${dns.check.blockers.join(' ')}). No lo enganches hasta revisarlo.`);
      }
    } catch (e) {
      notes.push(msg(e, 'No se pudo consultar Cloudflare.'));
    }
  }
  const res = await c.http({ method: 'GET', url: cacheBust(`https://${site.domain}/`), headers: { 'User-Agent': 'kijutech-tool' } }).catch(() => ({ status: 0, body: '' }));
  const live = res.status === 200;
  notes.push(live ? `La web responde (200).` : `La web aún no responde (${res.status || 'sin conexión'}).`);
  const ok = attached && live;
  if (ok && site.status !== 'activa') await setSiteStatus(tenantId, siteId, 'activa', { lastError: null });
  await logOperation(tenantId, siteId, { kind: 'comprobar', status: c.mode === 'simulado' ? 'simulado' : ok ? 'ok' : 'aviso', summary: notes.join(' '), by });
  return { ok, text: notes.join(' ') };
}

// --- WordPress -------------------------------------------------------------------------------------------------------

async function wpContext(tenantId: string, siteId: string): Promise<{ site: WebSite; conn: NonNullable<ReturnType<typeof connectorFor>>; http: Awaited<ReturnType<typeof connection>>['http']; mode: string }> {
  const site = await getSite(tenantId, siteId);
  if (!site || site.kind !== 'wordpress') throw new WebError('Esa web no existe o no es WordPress.');
  // En pausa no se toca nada: hasta el 30 dic 2026 los parches entraban igual.
  if (site.status === 'pausada') throw new WebError('Esa web está en pausa.');
  const conn = connectorFor(site);
  if (!conn) throw new WebError('Esa web aún no tiene la clave del conector (Generar clave del conector).');
  const c = await connection(tenantId);
  return { site, conn, http: c.http, mode: c.mode };
}

export async function testConnector(tenantId: string, siteId: string, by: string): Promise<string> {
  const { site, conn, http, mode } = await wpContext(tenantId, siteId);
  const info = await wpSiteInfo(http, conn);
  const text = `Conector ${info.connector} en «${info.name}» (WordPress ${info.wp}, PHP ${info.php}). Maquetadores: ${info.builders.join(', ')}. Caché: ${info.cache.join(', ') || 'ninguna detectada'}.`;
  await logOperation(tenantId, site.id, { kind: 'probar', status: mode === 'simulado' ? 'simulado' : 'ok', summary: text, by });
  if (site.status === 'borrador' || site.status === 'error') await setSiteStatus(tenantId, site.id, 'activa', { lastError: null });
  if (mode === 'real') await refrescar(tenantId, site, http);
  return text;
}

export async function readPageSchema(tenantId: string, siteId: string, pageId: number): Promise<PageSchema> {
  const { conn, http } = await wpContext(tenantId, siteId);
  return wpPageSchema(http, conn, pageId);
}

/** Simulación del parche en la propia web (valida hashes y campos sin guardar nada). */
export async function previewPatch(tenantId: string, siteId: string, pageId: number, ops: PatchOp[]): Promise<PatchResponse> {
  const { conn, http } = await wpContext(tenantId, siteId);
  return wpPatch(http, conn, pageId, ops, true);
}

export type ApplyOutcome = { ok: boolean; text: string; operationId: string | null };

/**
 * Aplica un parche YA APROBADO y lo comprueba descargando la página (texto nuevo presente, viejo ausente, CSS 200).
 * Defensa en profundidad de la línea roja: en una web de cliente, si quien ejecuta es el propio agente, se niega.
 */
export async function applyPatchVerified(tenantId: string, siteId: string, pageId: number, ops: PatchOp[], by: string, opts: { proposedOwnership?: string | null; decidedBy?: DecidedBy | null } = {}): Promise<ApplyOutcome> {
  const { site, conn, http, mode } = await wpContext(tenantId, siteId);
  if (!executorAllowed(site.ownership as Ownership, by, opts.proposedOwnership, opts.decidedBy)) {
    await logOperation(tenantId, site.id, { kind: 'parche', status: 'error', summary: 'Bloqueado: en una web de cliente cada parche necesita la aprobación de una persona.', detail: { pageId, ops }, by });
    return { ok: false, text: 'En una web de cliente cada cambio necesita la aprobación de una persona: no se ha aplicado.', operationId: null };
  }
  let res: PatchResponse;
  try {
    res = await wpPatch(http, conn, pageId, ops, false);
  } catch (e) {
    const text = msg(e, 'El conector no aplicó el parche.');
    await logOperation(tenantId, site.id, { kind: 'parche', status: 'error', summary: text, detail: { pageId, ops }, by });
    return { ok: false, text, operationId: null };
  }
  // El cambio YA está en la web: pase lo que pase con la comprobación o el registro, se registra y se informa.
  const sim = mode === 'simulado' ? 'MODO SIMULADO (no se ha cambiado la web real). ' : '';
  const copy = res.copia_id ?? null;
  let verify: Awaited<ReturnType<typeof verifyPage>>;
  try {
    verify = await verifyPage(http, res.url ?? `https://${site.domain}/`, res.cambios);
  } catch (e) {
    verify = { ok: false, text: `No se pudo comprobar la página: ${msg(e, 'error')}`, problems: [], css: [] };
  }
  let operationId: string | null = null;
  try {
    const op = await logOperation(tenantId, site.id, {
      kind: 'parche',
      status: mode === 'simulado' ? 'simulado' : verify.ok ? 'ok' : 'aviso',
      summary: `${res.cambios.length} cambio(s) en la página ${pageId}. ${verify.text}`,
      detail: { pageId, cambios: res.cambios, copia: copy, purgado: res.purgado ?? [], verificacion: verify },
      by
    });
    operationId = op.id;
  } catch (e) {
    console.error('[web] no se pudo registrar el parche aplicado', e);
  }
  // Si la comprobación falla, NO es «hecho»: el cambio se guardó (con copia) pero hay que mirarlo o restaurarlo.
  if (!verify.ok) return { ok: false, text: `${sim}Aplicado con avisos (${res.cambios.length} cambio(s)). ${verify.text}${copy ? ` Si algo está mal, restaura la copia ${copy} (web_wp_restaurar o Copias en el panel).` : ''}`, operationId };
  return { ok: true, text: `${sim}Aplicado (${res.cambios.length} cambio(s), copia ${copy ?? '—'}). ${verify.text}`, operationId };
}

async function verifyPage(http: Awaited<ReturnType<typeof connection>>['http'], url: string, cambios: { antes: string; despues: string; campo?: string }[]): Promise<{ ok: boolean; text: string; problems: string[]; css: { url: string; status: number }[] }> {
  const page = await http({ method: 'GET', url: cacheBust(url), headers: { 'User-Agent': 'kijutech-tool', 'Cache-Control': 'no-cache' } }).catch(() => ({ status: 0, body: '' }));
  if (page.status !== 200) return { ok: false, text: `No se pudo descargar la página para comprobarla (${page.status || 'sin conexión'}).`, problems: [], css: [] };
  const r = checkChange(page.body, cambios, url);
  // La hoja de estilos tiene que responder 200 y con contenido (mirar solo «?ver=» da falsos positivos).
  const css: { url: string; status: number }[] = [];
  for (const u of stylesheetUrls(page.body, url).slice(0, 3)) {
    const c = await http({ method: 'GET', url: u, headers: { 'User-Agent': 'kijutech-tool' } }).catch(() => ({ status: 0, body: '' }));
    css.push({ url: u, status: c.status === 200 && c.body.trim() ? 200 : c.status || 0 });
  }
  const badCss = css.filter((c) => c.status !== 200);
  const problems = [...r.problems, ...badCss.map((c) => `La hoja de estilos ${c.url} no responde bien (${c.status}).`)];
  return { ok: problems.length === 0, text: problems.length ? `Comprobación: ${problems.join(' ')}` : 'Comprobado: el texto nuevo se ve, el anterior ya no y el CSS responde.', problems, css };
}

export async function listBackups(tenantId: string, siteId: string, pageId: number) {
  const { conn, http } = await wpContext(tenantId, siteId);
  return (await wpBackups(http, conn, pageId)).copias;
}

export async function restoreBackup(tenantId: string, siteId: string, pageId: number, backupId: string, by: string, opts: { proposedOwnership?: string | null; decidedBy?: DecidedBy | null } = {}): Promise<ApplyOutcome> {
  const { site, conn, http, mode } = await wpContext(tenantId, siteId);
  if (!executorAllowed(site.ownership as Ownership, by, opts.proposedOwnership, opts.decidedBy)) return { ok: false, text: 'En una web de cliente restaurar necesita la aprobación de una persona.', operationId: null };
  try {
    await wpRestore(http, conn, pageId, backupId);
  } catch (e) {
    const text = msg(e, 'No se pudo restaurar.');
    await logOperation(tenantId, site.id, { kind: 'restaurar', status: 'error', summary: text, detail: { pageId, backupId }, by });
    return { ok: false, text, operationId: null };
  }
  const op = await logOperation(tenantId, site.id, { kind: 'restaurar', status: mode === 'simulado' ? 'simulado' : 'ok', summary: `Página ${pageId} restaurada a la copia ${backupId}.`, detail: { pageId, backupId }, by }).catch((e) => {
    console.error('[web] no se pudo registrar la restauración', e);
    return null;
  });
  return { ok: true, text: `${mode === 'simulado' ? 'MODO SIMULADO (no se ha cambiado la web real). ' : ''}Restaurada la página ${pageId} a la copia ${backupId}.`, operationId: op?.id ?? null };
}
