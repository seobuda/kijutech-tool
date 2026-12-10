// Módulo Web · creación de una web nueva con la plantilla Astro + Keystatic + Cloudflare (11 dic 2026;
// docs/web/DISENO-AGENTE-WEB.md §Creación). Orquestador SIN base de datos: recibe el encargo, los tokens y el transporte
// (simulador o real) y devuelve qué pasos se hicieron, el estado para reanudar y las tareas humanas. Cada paso es
// idempotente (si se repite tras un fallo, salta lo ya hecho). Lo prueba tests/web-creacion.test.ts contra el simulador.
//
// Orden: 1) DNS primero (si el dominio no se puede usar, no se crea nada) · 2) repositorio desde la plantilla ·
// 3) archivos (repo de Keystatic, dominio, Worker y textos base) · 4) despliegue con Workers Builds (por API solo si se
// activa «buildsApi», sin verificar; si no, tarea humana) · 5) Keystatic: tarea humana (la GitHub App se crea a mano).
// Nunca compila en nuestro servidor, nunca toca registros DNS y nunca guarda secretos de Cloudflare en el repositorio.
import { cloudflareConnectBuilds, cloudflareDnsRecords, cloudflareZones } from '@/lib/web/cloudflare';
import { githubCreateFromTemplate, githubGetFile, githubPutFile, githubRepoExists } from '@/lib/web/github';
import type { HttpFn } from '@/lib/web/http';
import {
  analyzeDns,
  buildsHumanTask,
  keystaticHumanTask,
  patchAstroConfig,
  patchContentJson,
  patchKeystaticConfig,
  patchWrangler,
  repoNameFor,
  zoneFor,
  type DnsCheck,
  type SiteBrief
} from '@/lib/web/rules';

export type StepName = 'dns' | 'repo' | 'archivos' | 'despliegue' | 'keystatic';
export type StepResult = { step: StepName; status: 'ok' | 'error' | 'aviso' | 'saltado'; detail: string };
export type HumanTask = { title: string; steps: string[] };
export type ProvisionState = { done?: Partial<Record<StepName, string>>; repo?: string; workerName?: string; zone?: string; dns?: DnsCheck };
export type ProvisionInput = {
  domain: string;
  brief: SiteBrief;
  owner: string;
  templateRepo: string;
  accountId: string | null;
  githubToken: string;
  cloudflareToken: string;
  buildsApi: boolean;
  state: ProvisionState;
  /** Espera entre reintentos (GitHub crea el repo de la plantilla en segundo plano). En las pruebas, sin espera. */
  sleep?: (ms: number) => Promise<void>;
};
export type ProvisionOutput = {
  ok: boolean;
  steps: StepResult[];
  state: ProvisionState;
  humanTasks: HumanTask[];
  urls: { site: string; keystatic: string; repo: string | null };
};

const TEMPLATE_PATHS = ['keystatic.config.ts', 'astro.config.mjs', 'wrangler.jsonc', 'src/content/settings.json', 'src/content/home.json'] as const;

/** Precomprobación de DNS (también la usa la propuesta antes de pedir el OK, para enseñar lo que hay). */
export async function checkDomainDns(http: HttpFn, token: string, accountId: string | null, domain: string): Promise<{ zone: string | null; check: DnsCheck }> {
  const zones = await cloudflareZones(http, token, accountId);
  const zone = zoneFor(domain, zones.map((z) => z.name));
  if (!zone) return { zone: null, check: { ok: false, blockers: [`El dominio ${domain} no está en la cuenta de Cloudflare de la agencia (sin zona). Hay que darlo de alta antes.`], warnings: [], mail: [] } };
  const zoneId = zones.find((z) => z.name === zone)!.id;
  return { zone, check: analyzeDns(domain, await cloudflareDnsRecords(http, token, zoneId)) };
}

export async function provisionAstroSite(input: ProvisionInput, http: HttpFn): Promise<ProvisionOutput> {
  const state: ProvisionState = { ...input.state, done: { ...(input.state.done ?? {}) } };
  const done = state.done!;
  const steps: StepResult[] = [];
  const humanTasks: HumanTask[] = [];
  const repoName = repoNameFor(input.domain);
  const repo = state.repo ?? `${input.owner}/${repoName}`;
  const workerName = state.workerName ?? repoName;
  state.repo = repo;
  state.workerName = workerName;
  const urls = { site: `https://${input.domain}`, keystatic: `https://${input.domain}/keystatic`, repo: `https://github.com/${repo}` };
  const sleep = input.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const stop = (step: StepName, detail: string): ProvisionOutput => {
    steps.push({ step, status: 'error', detail });
    return { ok: false, steps, state, humanTasks, urls: { ...urls, repo: done.repo ? urls.repo : null } };
  };

  // 1. DNS: siempre se vuelve a mirar (puede haber cambiado desde la propuesta).
  try {
    const { zone, check } = await checkDomainDns(http, input.cloudflareToken, input.accountId, input.domain);
    state.zone = zone ?? undefined;
    state.dns = check;
    if (!check.ok) return stop('dns', check.blockers.join(' '));
    done.dns = new Date().toISOString();
    steps.push({ step: 'dns', status: check.warnings.length ? 'aviso' : 'ok', detail: [`Zona ${zone}: el nombre está libre.`, ...check.warnings, check.mail.length ? `Correo en la zona (no se toca): ${check.mail.length} registro(s).` : ''].filter(Boolean).join(' ') });
  } catch (e) {
    return stop('dns', e instanceof Error ? e.message : 'No se pudo leer el DNS.');
  }

  // 2. Repositorio desde la plantilla.
  if (done.repo) steps.push({ step: 'repo', status: 'saltado', detail: `${repo} ya estaba creado.` });
  else {
    try {
      if (await githubRepoExists(http, input.githubToken, repo)) return stop('repo', `Ya existe un repositorio ${repo} que no creó este proceso: no se toca. Elige otro dominio o revísalo a mano.`);
      await githubCreateFromTemplate(http, input.githubToken, input.templateRepo, input.owner, repoName, `Web ${input.brief.siteName} (${input.domain}), creada por Kijutech desde ${input.templateRepo}`);
      done.repo = new Date().toISOString();
      steps.push({ step: 'repo', status: 'ok', detail: `Creado ${repo} (privado) desde ${input.templateRepo}.` });
    } catch (e) {
      return stop('repo', e instanceof Error ? e.message : 'No se pudo crear el repositorio.');
    }
  }

  // 3. Archivos: repo de Keystatic, dominio, nombre del Worker y textos base. Si la plantilla aún no está copiada, reintenta.
  if (done.archivos) steps.push({ step: 'archivos', status: 'saltado', detail: 'Los archivos ya estaban ajustados.' });
  else {
    try {
      const changed: string[] = [];
      for (const path of TEMPLATE_PATHS) {
        let file = await githubGetFile(http, input.githubToken, repo, path);
        for (let i = 0; !file && i < 5; i++) {
          await sleep(2000);
          file = await githubGetFile(http, input.githubToken, repo, path);
        }
        if (!file) return stop('archivos', `No aparece ${path} en ${repo} (¿la plantilla cambió?).`);
        const b = input.brief;
        const patched =
          path === 'keystatic.config.ts'
            ? patchKeystaticConfig(file.text, repo, b.siteName)
            : path === 'astro.config.mjs'
              ? patchAstroConfig(file.text, input.domain)
              : path === 'wrangler.jsonc'
                ? patchWrangler(file.text, workerName, input.domain)
                : path === 'src/content/settings.json'
                  ? patchContentJson(file.text, { siteName: b.siteName, tagline: b.tagline, email: b.email })
                  : patchContentJson(file.text, { heroTitle: b.heroTitle, heroText: b.heroText });
        if (!patched.changed) continue;
        await githubPutFile(http, input.githubToken, repo, path, patched.out, file.sha, `Kijutech: ajustar ${path} para ${input.domain}`);
        changed.push(path);
      }
      done.archivos = new Date().toISOString();
      steps.push({ step: 'archivos', status: 'ok', detail: changed.length ? `Ajustados: ${changed.join(', ')}.` : 'No hacía falta cambiar nada.' });
    } catch (e) {
      return stop('archivos', e instanceof Error ? e.message : 'No se pudieron ajustar los archivos.');
    }
  }

  // 4. Despliegue con Workers Builds (Cloudflare compila y despliega; el dominio lo engancha wrangler con custom_domain).
  if (done.despliegue) steps.push({ step: 'despliegue', status: 'saltado', detail: 'El despliegue ya estaba conectado.' });
  else {
    let connected = false;
    if (input.buildsApi && input.accountId) {
      try {
        connected = await cloudflareConnectBuilds(http, input.cloudflareToken, input.accountId, { repo, workerName, branch: 'main' });
      } catch {
        connected = false;
      }
    }
    if (connected) {
      done.despliegue = new Date().toISOString();
      steps.push({ step: 'despliegue', status: 'ok', detail: `Workers Builds conectado a ${repo} (rama main). El primer build tarda uno o dos minutos.` });
    } else {
      humanTasks.push(buildsHumanTask({ repo, workerName }));
      steps.push({ step: 'despliegue', status: 'aviso', detail: 'Conectar el repositorio con Workers Builds queda como tarea humana (dos minutos).' });
    }
  }

  // 5. Keystatic: la GitHub App solo se crea bajo Node y se instala por repositorio. Siempre tarea humana.
  humanTasks.push(keystaticHumanTask({ repo, domain: input.domain, workerName }));
  steps.push({ step: 'keystatic', status: 'aviso', detail: 'Crear la GitHub App de Keystatic y sus 4 secretos queda como tarea humana.' });

  return { ok: true, steps, state, humanTasks, urls };
}
