// Módulo Web · cliente mínimo de la API de Cloudflare (11 dic 2026). Solo LECTURA de zonas, DNS y dominios de Workers,
// más la conexión con Workers Builds (opcional, sin verificar: ver docs/web/DISENO-AGENTE-WEB.md). No hay ninguna función
// que cree, cambie o borre registros DNS: el dominio del Worker lo asigna `wrangler deploy` con «custom_domain» en
// wrangler.jsonc, y Cloudflare crea él mismo su registro (y se niega si ya hay otro en ese nombre).
import { CLOUDFLARE_API, WebHttpError, parseJson, type HttpFn } from '@/lib/web/http';
import type { DnsRecord } from '@/lib/web/rules';

type CfEnvelope<T> = { success?: boolean; result?: T; errors?: { code?: number; message?: string }[]; result_info?: { total_pages?: number } };

async function cf<T>(http: HttpFn, token: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: CfEnvelope<T> | null }> {
  const res = await http({
    method,
    url: `${CLOUDFLARE_API}${path}`,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, data: parseJson<CfEnvelope<T>>(res.body) };
}

function explain(status: number, what: string, data: CfEnvelope<unknown> | null): WebHttpError {
  const msg = data?.errors?.[0]?.message;
  const why = status === 401 ? 'el token de Cloudflare no es válido' : status === 403 ? 'el token no tiene ese permiso' : (msg ?? `respuesta ${status}`);
  return new WebHttpError(status, `Cloudflare, ${what}: ${String(why).slice(0, 160)}.`);
}

export async function cloudflareVerify(http: HttpFn, token: string): Promise<string> {
  const r = await cf<{ status?: string }>(http, token, 'GET', '/user/tokens/verify');
  if (r.status !== 200 || !r.data?.success) throw explain(r.status, 'comprobar el token', r.data);
  return r.data.result?.status ?? 'active';
}

export async function cloudflareZones(http: HttpFn, token: string, accountId: string | null): Promise<{ id: string; name: string }[]> {
  const out: { id: string; name: string }[] = [];
  for (let page = 1; page <= 10; page++) {
    const q = `?per_page=50&page=${page}${accountId ? `&account.id=${encodeURIComponent(accountId)}` : ''}`;
    const r = await cf<{ id: string; name: string }[]>(http, token, 'GET', `/zones${q}`);
    if (r.status !== 200 || !r.data?.success) throw explain(r.status, 'listar las zonas', r.data);
    out.push(...(r.data.result ?? []).map((z) => ({ id: z.id, name: z.name })));
    if (page >= (r.data.result_info?.total_pages ?? 1)) break;
  }
  return out;
}

export async function cloudflareDnsRecords(http: HttpFn, token: string, zoneId: string): Promise<DnsRecord[]> {
  if (!/^[a-f0-9]{32}$/.test(zoneId)) throw new WebHttpError(400, 'Zona no válida.');
  const out: DnsRecord[] = [];
  for (let page = 1; page <= 10; page++) {
    const r = await cf<{ type: string; name: string; content: string; proxied?: boolean }[]>(http, token, 'GET', `/zones/${zoneId}/dns_records?per_page=100&page=${page}`);
    if (r.status !== 200 || !r.data?.success) throw explain(r.status, 'leer los DNS', r.data);
    out.push(...(r.data.result ?? []).map((x) => ({ type: x.type, name: x.name, content: x.content, proxied: x.proxied })));
    if (page >= (r.data.result_info?.total_pages ?? 1)) break;
  }
  return out;
}

/** Dominios propios asignados a Workers en la cuenta, filtrados por nombre (comprobar que el despliegue lo enganchó). */
export async function cloudflareWorkerDomains(http: HttpFn, token: string, accountId: string, hostname: string): Promise<{ hostname: string; service: string }[]> {
  if (!/^[a-f0-9]{32}$/.test(accountId)) throw new WebHttpError(400, 'Cuenta de Cloudflare no válida.');
  const r = await cf<{ hostname: string; service: string }[]>(http, token, 'GET', `/accounts/${accountId}/workers/domains?hostname=${encodeURIComponent(hostname)}`);
  if (r.status !== 200 || !r.data?.success) throw explain(r.status, 'consultar los dominios de Workers', r.data);
  return (r.data.result ?? []).map((d) => ({ hostname: d.hostname, service: d.service }));
}

/**
 * Conectar el repositorio con Workers Builds por API. [NO VERIFICADO: rutas y cuerpo según la referencia de Workers Builds,
 * sin probar con una cuenta real.] Por eso está detrás del ajuste «buildsApi» (apagado): sin él, este paso es una tarea
 * humana de dos minutos (RUNBOOK §3.5). Devuelve false si Cloudflare no lo acepta, para caer en la tarea humana.
 */
export async function cloudflareConnectBuilds(http: HttpFn, token: string, accountId: string, input: { repo: string; workerName: string; branch: string }): Promise<boolean> {
  if (!/^[a-f0-9]{32}$/.test(accountId)) return false;
  const [owner, name] = input.repo.split('/');
  const conn = await cf<{ repo_connection_uuid?: string }>(http, token, 'PUT', `/accounts/${accountId}/builds/repos/connections`, {
    provider_type: 'github',
    provider_account_name: owner,
    repo_name: name
  });
  const uuid = conn.data?.result?.repo_connection_uuid;
  if (conn.status !== 200 || !uuid) return false;
  const trig = await cf<unknown>(http, token, 'POST', `/accounts/${accountId}/builds/triggers`, {
    external_script_id: input.workerName,
    repo_connection_uuid: uuid,
    trigger_name: 'Producción',
    build_command: 'npm run build',
    deploy_command: 'npx wrangler deploy',
    branch_includes: [input.branch],
    root_directory: '/'
  });
  return trig.status === 200 || trig.status === 201;
}
