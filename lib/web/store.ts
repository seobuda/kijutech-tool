import 'server-only';

// Módulo Web · datos (11 dic 2026): ajustes, tokens cifrados, webs gestionadas y registro de operaciones. Tablas web_*
// (migración 0109). Los secretos se guardan con AES-256-GCM (lib/ai/encryption) y nunca salen de aquí sin máscara.
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, webCredentials, webOperations, webRuns, webSettings, webSites, type WebOperation, type WebSettingsRow, type WebSite } from '@/lib/db/schema';
import { EXEC_OPEN } from '@/lib/core/executions';
import { decrypt, encrypt } from '@/lib/ai/encryption';
import { newConnectorSecret } from '@/lib/web/hmac';
import { realHttp, type HttpFn } from '@/lib/web/http';
import { normalizeDomain, type Ownership, type SiteKind } from '@/lib/web/rules';
import { processSimulator, SIM_CLOUDFLARE_TOKEN, SIM_GITHUB_TOKEN } from '@/lib/web/sim';
import type { ConnectorSite } from '@/lib/web/connector';

export class WebError extends Error {
  constructor(public readonly userMessage: string) {
    super(userMessage);
  }
}

export type Provider = 'github' | 'cloudflare';
export type WebSettings = Pick<WebSettingsRow, 'enabled' | 'mode' | 'githubOwner' | 'templateRepo' | 'cloudflareAccountId'> & { buildsApi: boolean };

const DEFAULTS: WebSettings = { enabled: false, mode: 'simulado', githubOwner: 'seobuda', templateRepo: 'seobuda/kijutech-web', cloudflareAccountId: null, buildsApi: false };

export async function getWebSettings(tenantId: string): Promise<WebSettings> {
  const [r] = await db.select().from(webSettings).where(eq(webSettings.tenantId, tenantId)).limit(1);
  // «buildsApi» (conectar Workers Builds por API, sin verificar) no tiene columna: se queda apagado hasta probarlo con
  // una cuenta real. Cuando se active, será una columna aditiva.
  return r ? { enabled: r.enabled, mode: r.mode === 'real' ? 'real' : 'simulado', githubOwner: r.githubOwner, templateRepo: r.templateRepo, cloudflareAccountId: r.cloudflareAccountId, buildsApi: false } : DEFAULTS;
}

export async function saveWebSettings(tenantId: string, s: Partial<Omit<WebSettings, 'buildsApi'>>): Promise<void> {
  const cur = await getWebSettings(tenantId);
  const next = { ...cur, ...s };
  if (!/^[A-Za-z0-9-]{1,100}$/.test(next.githubOwner)) throw new WebError('Usuario u organización de GitHub no válido.');
  if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(next.templateRepo)) throw new WebError('Plantilla no válida (formato propietario/repositorio).');
  if (next.cloudflareAccountId && !/^[a-f0-9]{32}$/.test(next.cloudflareAccountId)) throw new WebError('El id de la cuenta de Cloudflare son 32 caracteres hexadecimales.');
  const values = { enabled: next.enabled, mode: next.mode, githubOwner: next.githubOwner, templateRepo: next.templateRepo, cloudflareAccountId: next.cloudflareAccountId || null, updatedAt: new Date() };
  await db.insert(webSettings).values({ tenantId, ...values }).onConflictDoUpdate({ target: webSettings.tenantId, set: values });
}

// --- Tokens ------------------------------------------------------------------------------------------------------

export const seal = (s: string) => JSON.stringify(encrypt(s));
const unseal = (s: string | null | undefined): string | null => {
  if (!s) return null;
  try {
    const { encrypted, iv } = JSON.parse(s) as { encrypted: string; iv: string };
    return decrypt(encrypted, iv);
  } catch {
    return null;
  }
};
export const maskHint = (s: string) => (s.length <= 4 ? '••••' : `••••${s.slice(-4)}`);

export async function saveCredential(tenantId: string, provider: Provider, token: string): Promise<void> {
  const t = token.trim();
  if (t.length < 20 || t.length > 400 || /\s/.test(t)) throw new WebError('El token no tiene el formato esperado.');
  const values = { secret: seal(t), hint: maskHint(t), status: 'sin_probar', lastError: null, updatedAt: new Date() };
  await db.insert(webCredentials).values({ tenantId, provider, ...values }).onConflictDoUpdate({ target: [webCredentials.tenantId, webCredentials.provider], set: values });
}

export async function markCredential(tenantId: string, provider: Provider, ok: boolean, error?: string): Promise<void> {
  await db
    .update(webCredentials)
    .set(ok ? { status: 'conectada', lastOkAt: new Date(), lastError: null, updatedAt: new Date() } : { status: 'error', lastError: (error ?? 'error').slice(0, 300), updatedAt: new Date() })
    .where(and(eq(webCredentials.tenantId, tenantId), eq(webCredentials.provider, provider)));
}

export async function deleteCredential(tenantId: string, provider: Provider): Promise<void> {
  await db.delete(webCredentials).where(and(eq(webCredentials.tenantId, tenantId), eq(webCredentials.provider, provider)));
}

export type CredentialView = { provider: Provider; hint: string; status: string; lastError: string | null; lastOkAt: string | null };
export async function listCredentialViews(tenantId: string): Promise<CredentialView[]> {
  const rows = await db.select().from(webCredentials).where(eq(webCredentials.tenantId, tenantId));
  return rows.map((r) => ({ provider: r.provider as Provider, hint: r.hint, status: r.status, lastError: r.lastError, lastOkAt: r.lastOkAt?.toISOString() ?? null }));
}

/** Transporte y tokens según el modo. En «simulado» NUNCA se usan los tokens reales ni se sale a internet. */
export async function connection(tenantId: string): Promise<{ http: HttpFn; mode: 'simulado' | 'real'; github: string | null; cloudflare: string | null; settings: WebSettings }> {
  const settings = await getWebSettings(tenantId);
  if (settings.mode !== 'real') {
    const sim = processSimulator();
    return { http: sim.http, mode: 'simulado', github: SIM_GITHUB_TOKEN, cloudflare: SIM_CLOUDFLARE_TOKEN, settings: { ...settings, cloudflareAccountId: settings.cloudflareAccountId ?? sim.cloudflare.accountId } };
  }
  const rows = await db.select().from(webCredentials).where(eq(webCredentials.tenantId, tenantId));
  const tok = (p: Provider) => unseal(rows.find((r) => r.provider === p)?.secret);
  return { http: realHttp, mode: 'real', github: tok('github'), cloudflare: tok('cloudflare'), settings };
}

// --- Webs gestionadas ---------------------------------------------------------------------------------------------

export type SiteInput = { name: string; kind: SiteKind; ownership: Ownership; domain: string; clientId: string | null; notes?: string | null };

function cleanSite(input: SiteInput): SiteInput {
  const name = input.name.trim().slice(0, 160);
  const domain = normalizeDomain(input.domain);
  if (!name) throw new WebError('Pon un nombre a la web.');
  if (!domain) throw new WebError('El dominio no es válido (p. ej. fisio.kijutech.com).');
  if (input.kind !== 'astro' && input.kind !== 'wordpress') throw new WebError('Tipo de web no válido.');
  if (input.ownership !== 'propia' && input.ownership !== 'cliente') throw new WebError('Indica si la web es propia o de un cliente.');
  if (input.ownership === 'cliente' && !input.clientId) throw new WebError('Una web de cliente necesita su cliente.');
  return { ...input, name, domain, notes: input.notes?.trim().slice(0, 2000) || null };
}

/** El cliente tiene que ser de la misma cuenta (un id de otra cuenta no se acepta). */
async function assertClientInTenant(tenantId: string, clientId: string | null): Promise<void> {
  if (!clientId) return;
  const [c] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.tenantId, tenantId), eq(clients.id, clientId))).limit(1);
  if (!c) throw new WebError('Ese cliente no existe en esta cuenta.');
}

export async function listSites(tenantId: string): Promise<WebSite[]> {
  return db.select().from(webSites).where(eq(webSites.tenantId, tenantId)).orderBy(desc(webSites.updatedAt));
}

export async function getSite(tenantId: string, id: string): Promise<WebSite | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(webSites).where(and(eq(webSites.tenantId, tenantId), eq(webSites.id, id))).limit(1);
  return r ?? null;
}

export async function findSiteByDomain(tenantId: string, domain: string): Promise<WebSite | null> {
  const d = normalizeDomain(domain);
  if (!d) return null;
  const [r] = await db.select().from(webSites).where(and(eq(webSites.tenantId, tenantId), eq(webSites.domain, d))).limit(1);
  return r ?? null;
}

export async function createSite(tenantId: string, input: SiteInput, by: string, extra: { brief?: Record<string, unknown>; status?: WebSite['status'] } = {}): Promise<WebSite> {
  const s = cleanSite(input);
  await assertClientInTenant(tenantId, s.clientId);
  if (await findSiteByDomain(tenantId, s.domain)) throw new WebError('Ya hay una web con ese dominio.');
  const [row] = await db
    .insert(webSites)
    .values({ tenantId, name: s.name, kind: s.kind, ownership: s.ownership, domain: s.domain, clientId: s.clientId, notes: s.notes ?? null, createdBy: by.slice(0, 120), brief: extra.brief ?? {}, status: extra.status ?? 'borrador' })
    .returning();
  return row;
}

export async function updateSite(tenantId: string, id: string, input: SiteInput): Promise<void> {
  const cur = await getSite(tenantId, id);
  if (!cur) throw new WebError('Esa web ya no existe.');
  const s = cleanSite(input);
  await assertClientInTenant(tenantId, s.clientId);
  // El tipo y el dominio de una web Astro ya creada no se cambian aquí (su repositorio y su Worker dependen de ellos).
  if (cur.kind === 'astro' && cur.repo && (s.domain !== cur.domain || s.kind !== cur.kind)) throw new WebError('El dominio y el tipo de una web ya creada no se cambian desde aquí.');
  if (s.domain !== cur.domain && (await findSiteByDomain(tenantId, s.domain))) throw new WebError('Ya hay una web con ese dominio.');
  await db
    .update(webSites)
    .set({ name: s.name, kind: s.kind, ownership: s.ownership, domain: s.domain, clientId: s.clientId, notes: s.notes ?? null, updatedAt: new Date() })
    .where(and(eq(webSites.tenantId, tenantId), eq(webSites.id, id)));
}

export async function setSiteStatus(tenantId: string, id: string, status: WebSite['status'], patch: { lastError?: string | null; provision?: Record<string, unknown>; repo?: string | null; workerName?: string | null } = {}): Promise<void> {
  await db
    .update(webSites)
    .set({ status, updatedAt: new Date(), ...(patch.lastError !== undefined ? { lastError: patch.lastError?.slice(0, 1000) ?? null } : {}), ...(patch.provision ? { provision: patch.provision } : {}), ...(patch.repo !== undefined ? { repo: patch.repo } : {}), ...(patch.workerName !== undefined ? { workerName: patch.workerName } : {}) })
    .where(and(eq(webSites.tenantId, tenantId), eq(webSites.id, id)));
}

/** Borra el registro de la web en la herramienta (y su historial). No toca el repositorio, el Worker ni la web real. */
export async function deleteSite(tenantId: string, id: string): Promise<void> {
  const [abierto] = await db.select({ id: webRuns.id }).from(webRuns).where(and(eq(webRuns.tenantId, tenantId), eq(webRuns.siteId, id), inArray(webRuns.status, [...EXEC_OPEN]))).limit(1);
  if (abierto) throw new WebError('Brain tiene un trabajo abierto en esta web. Revísalo o cancélalo antes de borrarla.');
  await db.delete(webSites).where(and(eq(webSites.tenantId, tenantId), eq(webSites.id, id)));
}

/** Clave nueva del conector de WordPress. El secreto se devuelve UNA vez (para pegarlo en el plugin) y se guarda cifrado. */
export async function rotateConnectorSecret(tenantId: string, id: string): Promise<{ keyId: string; secret: string }> {
  const site = await getSite(tenantId, id);
  if (!site || site.kind !== 'wordpress') throw new WebError('Solo las webs WordPress usan el conector.');
  const k = newConnectorSecret();
  await db.update(webSites).set({ connectorKeyId: k.keyId, connectorSecret: seal(k.secret), updatedAt: new Date() }).where(and(eq(webSites.tenantId, tenantId), eq(webSites.id, id)));
  const settings = await getWebSettings(tenantId);
  // En modo simulado, el simulador «instala» el plugin en una web de ejemplo con esa clave (páginas de Elementor, Gutenberg y Divi).
  if (settings.mode !== 'real') registerDemoWordPress(`https://${site.domain}`, k.keyId, k.secret);
  return k;
}

export function connectorFor(site: WebSite): ConnectorSite | null {
  const secret = unseal(site.connectorSecret);
  if (site.kind !== 'wordpress' || !site.connectorKeyId || !secret) return null;
  return { origin: `https://${site.domain}`, keyId: site.connectorKeyId, secret };
}

function registerDemoWordPress(origin: string, keyId: string, secret: string): void {
  const sim = processSimulator();
  sim.addWordPress(origin, keyId, secret, {
    10: {
      title: 'Inicio',
      path: '/',
      content: '',
      editMode: 'builder',
      elementorData: JSON.stringify([
        { id: 'h1demo1', elType: 'widget', widgetType: 'heading', settings: { title: 'Bienvenido a nuestra clínica' }, elements: [] },
        { id: 'tx1demo', elType: 'widget', widgetType: 'text-editor', settings: { editor: '<p>Fisioterapia y rehabilitación en el centro.</p>' }, elements: [] }
      ])
    },
    20: { title: 'Servicios', path: '/servicios/', content: '<!-- wp:heading -->\n<h2 class="wp-block-heading">Nuestros servicios</h2>\n<!-- /wp:heading -->\n\n<!-- wp:paragraph -->\n<p>Masaje deportivo y punción seca.</p>\n<!-- /wp:paragraph -->', elementorData: null, editMode: null },
    30: { title: 'Contacto', path: '/contacto/', content: '[et_pb_section][et_pb_row][et_pb_column type="4_4"][et_pb_text]<p>Llámanos de lunes a viernes.</p>[/et_pb_text][/et_pb_column][/et_pb_row][/et_pb_section]', elementorData: null, editMode: null }
  });
}

// --- Registro de operaciones -------------------------------------------------------------------------------------

export async function logOperation(tenantId: string, siteId: string, op: { kind: string; status: 'ok' | 'error' | 'aviso' | 'simulado'; summary: string; detail?: Record<string, unknown>; by: string }): Promise<WebOperation> {
  const [row] = await db
    .insert(webOperations)
    .values({ tenantId, siteId, kind: op.kind.slice(0, 24), status: op.status, summary: op.summary.slice(0, 2000), detail: op.detail ?? {}, by: op.by.slice(0, 120) })
    .returning();
  return row;
}

export async function listOperations(tenantId: string, siteId: string, limit = 50): Promise<WebOperation[]> {
  return db.select().from(webOperations).where(and(eq(webOperations.tenantId, tenantId), eq(webOperations.siteId, siteId))).orderBy(desc(webOperations.createdAt)).limit(limit);
}

export async function getOperation(tenantId: string, id: string): Promise<WebOperation | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await db.select().from(webOperations).where(and(eq(webOperations.tenantId, tenantId), eq(webOperations.id, id))).limit(1);
  return r ?? null;
}
