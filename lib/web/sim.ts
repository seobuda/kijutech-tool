// Módulo Web · simulador de GitHub, Cloudflare y del conector de WordPress (11 dic 2026). Es el transporte del modo
// «simulado» (el de serie) y el de las pruebas: responde como las APIs reales a las rutas que usa el módulo y NUNCA sale a
// internet. Guarda el estado en memoria (un simulador por proceso en modo simulado; uno nuevo en cada prueba).
import { createHash } from 'crypto';
import { verifySignature } from '@/lib/web/hmac';
import { CLOUDFLARE_API, GITHUB_API, parseJson, type HttpFn, type HttpRequest, type HttpResponse } from '@/lib/web/http';
import { applyPatch, detectBuilder, extractNodes, type PatchOp } from '@/lib/web/page-schema';
import type { DnsRecord } from '@/lib/web/rules';

// Copias mínimas de los archivos de la plantilla seobuda/kijutech-web que el módulo ajusta (las líneas que cuentan son
// las mismas que en la plantilla real).
export const TEMPLATE_FILES: Record<string, string> = {
  'keystatic.config.ts': `import { config } from '@keystatic/core';\nexport default config({\n  storage: {\n    kind: 'github',\n    repo: 'seobuda/kijutech-web',\n  },\n  ui: { brand: { name: 'Kijutech' } },\n});\n`,
  'astro.config.mjs': `import { defineConfig } from 'astro/config';\nexport default defineConfig({\n  site: 'https://kijutech.com',\n  session: false,\n});\n`,
  'wrangler.jsonc': `{\n  "name": "kijutech-web-v2",\n  "keep_vars": true,\n  "workers_dev": true,\n  "preview_urls": true,\n  // Dominio propio\n  "routes": [{ "pattern": "kijutech.com", "custom_domain": true }]\n}\n`,
  'src/content/settings.json': `{\n  "siteName": "Kijutech",\n  "tagline": "Agencia digital",\n  "email": "hola@kijutech.com"\n}\n`,
  'src/content/home.json': `{\n  "heroTitle": "Webs rápidas que convierten",\n  "heroText": "En Kijutech diseñamos y desarrollamos sitios web.",\n  "ctaLabel": "Hablemos"\n}\n`
};

type SimPage = { title: string; path: string; content: string; elementorData: string | null; editMode: string | null };
type SimWp = {
  keyId: string;
  secret: string;
  nonces: Set<string>;
  pages: Map<number, SimPage>;
  backups: Map<number, { id: string; fecha: string; autor: string; builder: string; page: SimPage }[]>;
  purges: number[];
  /** El caché de la web «no se purga»: el HTML servido se queda viejo (para probar la verificación). */
  staleCache: boolean;
  served: Map<number, string>;
};

export type WebSimulator = {
  http: HttpFn;
  log: { method: string; url: string }[];
  github: { repos: Map<string, Map<string, { sha: string; text: string }>>; validTokens: Set<string> };
  cloudflare: { accountId: string; zones: { id: string; name: string }[]; dns: Map<string, DnsRecord[]>; workerDomains: { hostname: string; service: string }[]; triggers: unknown[]; validTokens: Set<string> };
  addZone: (name: string, records?: DnsRecord[]) => string;
  addWordPress: (origin: string, keyId: string, secret: string, pages?: Record<number, SimPage>) => SimWp;
  wordpress: Map<string, SimWp>;
  /** Simula que el build de Cloudflare terminó: el Worker responde en su dominio. */
  finishBuild: (repo: string, hostname: string) => void;
};

const sha = (s: string) => createHash('sha1').update(s).digest('hex');
const json = (status: number, data: unknown): HttpResponse => ({ status, body: JSON.stringify(data) });
const cfOk = (result: unknown, totalPages = 1) => json(200, { success: true, errors: [], result, result_info: { total_pages: totalPages } });
const zoneId = (name: string) => createHash('md5').update(`zona:${name}`).digest('hex');

/** HTML aproximado de una página (lo que vería un visitante), para la verificación tras el parche. */
export function renderSimPage(p: SimPage): string {
  const nodes = extractNodes({ content: p.content, elementorData: p.elementorData, editMode: p.editMode });
  const body =
    detectBuilder({ content: p.content, elementorData: p.elementorData, editMode: p.editMode }) === 'elementor'
      ? nodes.filter((n) => !n.campo.includes('url')).map((n) => `<div class="el">${n.texto}</div>`).join('\n')
      : p.content.replace(/<!--[\s\S]*?-->/g, '').replace(/\[\/?et_pb_[^\]]*\]/g, ' ');
  return `<!doctype html><html><head><title>${p.title}</title><link rel="stylesheet" href="/wp-content/uploads/style.css?ver=1"></head><body><h1>${p.title}</h1>${body}</body></html>`;
}

export function createWebSimulator(opts: { accountId?: string } = {}): WebSimulator {
  const log: { method: string; url: string }[] = [];
  const repos = new Map<string, Map<string, { sha: string; text: string }>>();
  const template = new Map(Object.entries(TEMPLATE_FILES).map(([p, t]) => [p, { sha: sha(t), text: t }]));
  repos.set('seobuda/kijutech-web', template);
  const githubTokens = new Set<string>();
  const cloudflare: WebSimulator['cloudflare'] = { accountId: opts.accountId ?? 'a'.repeat(32), zones: [], dns: new Map(), workerDomains: [], triggers: [], validTokens: new Set() };
  const wordpress = new Map<string, SimWp>();
  const liveWorkers = new Set<string>();

  const github = async (req: HttpRequest, path: string): Promise<HttpResponse> => {
    const token = req.headers.Authorization?.replace(/^Bearer /, '') ?? '';
    if (!githubTokens.has(token)) return json(401, { message: 'Bad credentials' });
    const body = parseJson<Record<string, unknown>>(req.body ?? '') ?? {};
    if (req.method === 'GET' && path === '/user') return json(200, { login: 'seobuda' });
    let m = /^\/repos\/([^/]+\/[^/]+)\/generate$/.exec(path);
    if (m && req.method === 'POST') {
      const tpl = repos.get(m[1]);
      if (!tpl) return json(404, { message: 'Not Found' });
      const full = `${String(body.owner)}/${String(body.name)}`;
      if (repos.has(full)) return json(422, { message: 'Repository creation failed: name already exists' });
      repos.set(full, new Map([...tpl.entries()].map(([p, f]) => [p, { ...f }])));
      return json(201, { full_name: full, html_url: `https://github.com/${full}`, private: body.private === true });
    }
    m = /^\/repos\/([^/]+\/[^/]+)$/.exec(path);
    if (m && req.method === 'GET') return repos.has(m[1]) ? json(200, { full_name: m[1] }) : json(404, { message: 'Not Found' });
    m = /^\/repos\/([^/]+\/[^/]+)\/contents\/(.+)$/.exec(path);
    if (m) {
      const repo = repos.get(m[1]);
      if (!repo) return json(404, { message: 'Not Found' });
      const file = repo.get(m[2]);
      if (req.method === 'GET') return file ? json(200, { sha: file.sha, encoding: 'base64', content: Buffer.from(file.text).toString('base64') }) : json(404, { message: 'Not Found' });
      if (req.method === 'PUT') {
        if (file && body.sha !== file.sha) return json(409, { message: 'sha mismatch' });
        const text = Buffer.from(String(body.content ?? ''), 'base64').toString('utf8');
        repo.set(m[2], { sha: sha(text), text });
        return json(file ? 200 : 201, { content: { sha: sha(text) } });
      }
    }
    return json(404, { message: 'Not Found' });
  };

  const cf = async (req: HttpRequest, path: string): Promise<HttpResponse> => {
    const token = req.headers.Authorization?.replace(/^Bearer /, '') ?? '';
    if (!cloudflare.validTokens.has(token)) return json(401, { success: false, errors: [{ code: 1000, message: 'Invalid API Token' }] });
    const url = new URL(`https://x${path}`);
    if (url.pathname === '/user/tokens/verify') return cfOk({ status: 'active' });
    if (url.pathname === '/zones' && req.method === 'GET') return cfOk(cloudflare.zones);
    let m = /^\/zones\/([a-f0-9]{32})\/dns_records$/.exec(url.pathname);
    if (m && req.method === 'GET') return cfOk(cloudflare.dns.get(m[1]) ?? []);
    if (m) return json(405, { success: false, errors: [{ message: 'El simulador no admite escribir DNS (el módulo nunca lo hace).' }] });
    m = /^\/accounts\/([a-f0-9]{32})\/workers\/domains$/.exec(url.pathname);
    if (m && req.method === 'GET') {
      const host = url.searchParams.get('hostname');
      return cfOk(cloudflare.workerDomains.filter((d) => !host || d.hostname === host));
    }
    m = /^\/accounts\/([a-f0-9]{32})\/builds\/repos\/connections$/.exec(url.pathname);
    if (m && req.method === 'PUT') return cfOk({ repo_connection_uuid: '00000000-0000-4000-8000-000000000001' });
    m = /^\/accounts\/([a-f0-9]{32})\/builds\/triggers$/.exec(url.pathname);
    if (m && req.method === 'POST') {
      cloudflare.triggers.push(parseJson(req.body ?? ''));
      return cfOk({ trigger_uuid: '00000000-0000-4000-8000-000000000002' });
    }
    return json(404, { success: false, errors: [{ message: 'No encontrado' }] });
  };

  const wp = async (req: HttpRequest, site: SimWp, origin: string): Promise<HttpResponse> => {
    const u = new URL(req.url);
    const route = u.searchParams.get('rest_route');
    if (!route) {
      // Página pública o su hoja de estilos.
      if (u.pathname.startsWith('/wp-content/')) return { status: 200, body: 'body{margin:0}' };
      for (const [id, p] of site.pages) {
        if (p.path === u.pathname) {
          if (site.staleCache && site.served.has(id)) return { status: 200, body: site.served.get(id)! };
          const html = renderSimPage(p);
          site.served.set(id, html);
          return { status: 200, body: html };
        }
      }
      return { status: 404, body: 'Not found' };
    }
    const v = verifySignature({ headers: req.headers, method: req.method, route, body: req.body ?? '', keyId: site.keyId, secret: site.secret, seenNonce: (n) => (site.nonces.has(n) ? true : (site.nonces.add(n), false)) });
    if (!v.ok) return json(401, { code: `kiju_${v.reason}`, message: 'Firma no válida' });
    const body = parseJson<Record<string, unknown>>(req.body ?? '') ?? {};
    if (route === '/kijutech/v1/sitio') return json(200, { wp: '6.9', php: '8.2', builders: ['elementor', 'divi', 'gutenberg'], cache: ['wp-rocket'], connector: '1.0.0', name: 'Web simulada', url: origin });
    if (route === '/kijutech/v1/cache/purgar') {
      site.purges.push(Number(body.pagina));
      return json(200, { purgado: ['elementor', 'wp-rocket'] });
    }
    const m = /^\/kijutech\/v1\/pagina\/(\d+)\/(esquema|parche|copias|restaurar)$/.exec(route);
    const page = m ? site.pages.get(Number(m[1])) : undefined;
    if (!m || !page) return json(404, { code: 'kiju_no_page', message: 'No existe esa página' });
    const id = Number(m[1]);
    const input = { content: page.content, elementorData: page.elementorData, editMode: page.editMode };
    const builder = detectBuilder(input);
    if (m[2] === 'esquema') return json(200, { page_id: id, title: page.title, url: `${origin}${page.path}`, builder, nodes: extractNodes(input, builder) });
    if (m[2] === 'copias') return json(200, { copias: (site.backups.get(id) ?? []).map(({ page: _p, ...b }) => b) });
    if (m[2] === 'restaurar') {
      const b = (site.backups.get(id) ?? []).find((x) => x.id === body.copia);
      if (!b) return json(404, { code: 'kiju_no_backup', message: 'No existe esa copia' });
      site.pages.set(id, { ...b.page });
      site.served.delete(id);
      return json(200, { ok: true, url: `${origin}${page.path}` });
    }
    const ops = (Array.isArray(body.cambios) ? body.cambios : []) as PatchOp[];
    const r = applyPatch(input, ops, builder);
    if (!r.ok) return json(422, { ok: false, simulado: Boolean(body.simular), cambios: [], errores: r.errores });
    if (body.simular) return json(200, { ok: true, simulado: true, cambios: r.cambios });
    const backups = site.backups.get(id) ?? [];
    const backupId = `copia_${Date.now().toString(36)}_${backups.length}`;
    backups.unshift({ id: backupId, fecha: new Date().toISOString(), autor: 'kijutech-agent', builder, page: { ...page } });
    site.backups.set(id, backups.slice(0, 10));
    site.pages.set(id, { ...page, ...(r.output.content !== undefined ? { content: r.output.content } : {}), ...(r.output.elementorData !== undefined ? { elementorData: r.output.elementorData } : {}) });
    if (!site.staleCache) site.served.delete(id);
    site.purges.push(id);
    return json(200, { ok: true, simulado: false, cambios: r.cambios, copia_id: backupId, url: `${origin}${page.path}`, purgado: ['elementor', 'wp-rocket'] });
  };

  const http: HttpFn = async (req) => {
    log.push({ method: req.method, url: req.url });
    if (req.url.startsWith(`${GITHUB_API}/`)) return github(req, req.url.slice(GITHUB_API.length));
    if (req.url.startsWith(`${CLOUDFLARE_API}/`)) return cf(req, req.url.slice(CLOUDFLARE_API.length));
    let origin: string;
    try {
      origin = new URL(req.url).origin;
    } catch {
      return { status: 0, body: 'URL no válida' };
    }
    const site = wordpress.get(origin);
    if (site) return wp(req, site, origin);
    const host = new URL(req.url).hostname;
    if (liveWorkers.has(host)) return { status: 200, body: `<!doctype html><html><head><title>${host}</title></head><body>Web simulada de ${host}</body></html>` };
    return { status: 0, body: 'Simulador: destino desconocido (no sale a internet).' };
  };

  return {
    http,
    log,
    github: { repos, validTokens: githubTokens },
    cloudflare,
    wordpress,
    addZone(name, records = []) {
      const id = zoneId(name);
      cloudflare.zones.push({ id, name });
      cloudflare.dns.set(id, records);
      return id;
    },
    addWordPress(origin, keyId, secret, pages = {}) {
      const site: SimWp = { keyId, secret, nonces: new Set(), pages: new Map(Object.entries(pages).map(([k, v]) => [Number(k), v])), backups: new Map(), purges: [], staleCache: false, served: new Map() };
      wordpress.set(origin, site);
      return site;
    },
    finishBuild(repo, hostname) {
      const name = repo.split('/')[1];
      if (!cloudflare.workerDomains.some((d) => d.hostname === hostname)) cloudflare.workerDomains.push({ hostname, service: name });
      liveWorkers.add(hostname);
    }
  };
}

// Simulador del modo «simulado» de la herramienta: uno por proceso, con una zona de ejemplo y tokens de prueba.
const G = globalThis as unknown as { __kijuWebSim?: WebSimulator };
export const SIM_GITHUB_TOKEN = 'sim_github_token';
export const SIM_CLOUDFLARE_TOKEN = 'sim_cloudflare_token';
export function processSimulator(): WebSimulator {
  if (!G.__kijuWebSim) {
    const s = createWebSimulator();
    s.github.validTokens.add(SIM_GITHUB_TOKEN);
    s.cloudflare.validTokens.add(SIM_CLOUDFLARE_TOKEN);
    s.addZone('kijutech.com', [
      { type: 'A', name: 'kijutech.com', content: '192.0.2.10', proxied: true },
      { type: 'MX', name: 'kijutech.com', content: 'smtp.google.com' },
      { type: 'TXT', name: 'kijutech.com', content: 'v=spf1 include:_spf.google.com ~all' }
    ]);
    G.__kijuWebSim = s;
  }
  return G.__kijuWebSim;
}
