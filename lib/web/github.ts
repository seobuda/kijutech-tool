// Módulo Web · cliente mínimo de la API de GitHub (11 dic 2026). Solo lo necesario para crear una web desde la plantilla:
// comprobar el token, crear el repositorio a partir de la plantilla y leer/escribir archivos con la API de contenidos.
// Nada de borrar repositorios ni de tocar ajustes: no está en la lista. Todo va por el HttpFn que le pasen (simulador o real).
import { GITHUB_API, WebHttpError, parseJson, type HttpFn } from '@/lib/web/http';

const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const PATH_RE = /^[A-Za-z0-9_./-]{1,200}$/;

function headers(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'kijutech-tool',
    'Content-Type': 'application/json'
  };
}

async function gh<T>(http: HttpFn, token: string, method: string, path: string, body?: unknown): Promise<{ status: number; data: T | null }> {
  const res = await http({ method, url: `${GITHUB_API}${path}`, headers: headers(token), body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: parseJson<T>(res.body) };
}

function explain(status: number, what: string): WebHttpError {
  const why =
    status === 401
      ? 'el token de GitHub no es válido o caducó'
      : status === 403
        ? 'el token no tiene permiso (hace falta crear repositorios y escribir contenidos)'
        : status === 404
          ? 'no existe o el token no lo ve'
          : status === 422
            ? 'GitHub rechazó los datos (¿ya existe un repositorio con ese nombre?)'
            : `respuesta ${status}`;
  return new WebHttpError(status, `GitHub, ${what}: ${why}.`);
}

export async function githubWhoAmI(http: HttpFn, token: string): Promise<string> {
  const r = await gh<{ login?: string }>(http, token, 'GET', '/user');
  if (r.status !== 200 || !r.data?.login) throw explain(r.status, 'comprobar el token');
  return r.data.login;
}

/** Crea `owner/name` a partir de la plantilla (POST /repos/{plantilla}/generate). Privado de serie. */
export async function githubCreateFromTemplate(http: HttpFn, token: string, template: string, owner: string, name: string, description: string): Promise<{ fullName: string; url: string }> {
  if (!REPO_RE.test(template) || !REPO_RE.test(`${owner}/${name}`)) throw new WebHttpError(400, 'Nombre de repositorio no válido.');
  const r = await gh<{ full_name?: string; html_url?: string }>(http, token, 'POST', `/repos/${template}/generate`, {
    owner,
    name,
    description: description.slice(0, 200),
    private: true,
    include_all_branches: false
  });
  if (r.status !== 201 || !r.data?.full_name) throw explain(r.status, `crear ${owner}/${name} desde la plantilla`);
  return { fullName: r.data.full_name, url: r.data.html_url ?? `https://github.com/${r.data.full_name}` };
}

export async function githubRepoExists(http: HttpFn, token: string, repo: string): Promise<boolean> {
  if (!REPO_RE.test(repo)) return false;
  const r = await gh<unknown>(http, token, 'GET', `/repos/${repo}`);
  if (r.status === 200) return true;
  if (r.status === 404) return false;
  throw explain(r.status, `consultar ${repo}`);
}

export async function githubGetFile(http: HttpFn, token: string, repo: string, path: string): Promise<{ sha: string; text: string } | null> {
  if (!REPO_RE.test(repo) || !PATH_RE.test(path) || path.includes('..')) throw new WebHttpError(400, 'Ruta no válida.');
  const r = await gh<{ sha?: string; content?: string; encoding?: string }>(http, token, 'GET', `/repos/${repo}/contents/${path}`);
  if (r.status === 404) return null;
  if (r.status !== 200 || !r.data?.sha) throw explain(r.status, `leer ${path}`);
  const text = r.data.encoding === 'base64' ? Buffer.from(String(r.data.content ?? '').replace(/\n/g, ''), 'base64').toString('utf8') : String(r.data.content ?? '');
  return { sha: r.data.sha, text };
}

export async function githubPutFile(http: HttpFn, token: string, repo: string, path: string, text: string, sha: string | null, message: string): Promise<void> {
  if (!REPO_RE.test(repo) || !PATH_RE.test(path) || path.includes('..')) throw new WebHttpError(400, 'Ruta no válida.');
  const r = await gh<unknown>(http, token, 'PUT', `/repos/${repo}/contents/${path}`, {
    message: message.slice(0, 200),
    content: Buffer.from(text, 'utf8').toString('base64'),
    ...(sha ? { sha } : {})
  });
  if (r.status !== 200 && r.status !== 201) throw explain(r.status, `escribir ${path}`);
}
