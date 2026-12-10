// Módulo Web · reglas puras (11 dic 2026; docs/web/DISENO-AGENTE-WEB.md). Sin base de datos ni red: las prueba
// tests/web-reglas.test.ts. Dominio y nombre del repositorio, análisis de DNS (nunca se borra nada), cambios en los
// archivos de la plantilla, autonomía según la web sea propia o de un cliente, tareas humanas y la verificación del HTML.

import { isIdentifiedPerson, type DecidedBy } from '@/lib/core/decided-by';

export type Ownership = 'propia' | 'cliente';
export type SiteKind = 'astro' | 'wordpress';

// --- Dominio y repositorio ----------------------------------------------------------------------------------------

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Normaliza un dominio o subdominio («https://Fisio.Kijutech.com/» → «fisio.kijutech.com»). null si no vale. */
export function normalizeDomain(raw: string): string | null {
  let s = String(raw ?? '').trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (!s || s.length > 253 || s.includes('..') || /[^a-z0-9.-]/.test(s)) return null;
  const parts = s.split('.');
  if (parts.length < 2 || !parts.every((p) => LABEL.test(p))) return null;
  if (!/^[a-z]{2,63}$/.test(parts[parts.length - 1])) return null;
  return s;
}

/**
 * Zona (dominio registrado) de un nombre, eligiendo la más larga de las zonas que existen en la cuenta de Cloudflare.
 * Sin la lista de zonas no se adivina (los «.com.es» y compañía engañan): null.
 */
export function zoneFor(domain: string, zones: string[]): string | null {
  const d = normalizeDomain(domain);
  if (!d) return null;
  const match = zones.map((z) => z.toLowerCase()).filter((z) => d === z || d.endsWith(`.${z}`));
  return match.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** Nombre del repositorio y del Worker a partir del dominio: «fisio.kijutech.com» → «web-fisio-kijutech-com». */
export function repoNameFor(domain: string): string {
  const base = `web-${domain.replace(/\./g, '-')}`.replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
  return base.slice(0, 63).replace(/-$/, '');
}

// --- DNS: qué hay y qué se rompería ---------------------------------------------------------------------------------

export type DnsRecord = { type: string; name: string; content: string; proxied?: boolean };
export type DnsCheck = {
  /** Se puede asignar el dominio al Worker sin tocar ningún registro existente. */
  ok: boolean;
  blockers: string[];
  warnings: string[];
  /** Registros de correo que hay en la zona (no se tocan; se enseñan para que conste). */
  mail: string[];
};

const MAIL_TXT = /^"?v=(spf1|DMARC1|DKIM1)/i;

/**
 * Antes de asignar un dominio propio a un Worker (RUNBOOK §4): Cloudflare crea él mismo el registro del nombre, así que si
 * ya hay un A, AAAA o CNAME en ese nombre exacto, hoy sirve otra cosa (una web, un servicio): se BLOQUEA y decide una
 * persona. Nunca se borra un registro. El correo (MX, SPF, DKIM, DMARC) no se toca con un dominio de Worker, pero se
 * avisa si está en el mismo nombre para que conste.
 */
export function analyzeDns(hostname: string, records: DnsRecord[]): DnsCheck {
  const host = hostname.toLowerCase();
  const blockers: string[] = [];
  const warnings: string[] = [];
  const mail: string[] = [];
  for (const r of records) {
    const name = r.name.toLowerCase().replace(/\.$/, '');
    const type = r.type.toUpperCase();
    if (type === 'MX' || (type === 'TXT' && MAIL_TXT.test(r.content)) || (type === 'TXT' && /(^|\.)_dmarc\.|_domainkey\./.test(name))) {
      mail.push(`${type} ${name} → ${r.content.slice(0, 80)}`);
      continue;
    }
    if (name !== host) continue;
    if (type === 'A' || type === 'AAAA' || type === 'CNAME') {
      blockers.push(`Ya hay un registro ${type} en ${name} (→ ${r.content.slice(0, 80)}): hoy sirve otra cosa. No se borra nada: decide una persona si se cambia.`);
    } else if (type === 'NS') {
      blockers.push(`${name} está delegado a otros servidores DNS (NS): no se puede asignar desde esta zona.`);
    } else if (type === 'CAA' && !/letsencrypt|pki\.goog|digicert|sectigo|comodo|ssl\.com/i.test(r.content)) {
      warnings.push(`Hay un registro CAA en ${name} que podría impedir el certificado: revísalo.`);
    }
  }
  if (mail.some((m) => m.split(' ')[1] === host)) warnings.push(`${host} tiene correo (MX/SPF). El dominio del Worker no lo toca, pero no cambies los servidores DNS sin copiarlos antes.`);
  return { ok: blockers.length === 0, blockers, warnings, mail };
}

// --- Plantilla: archivos que se ajustan por la API de contenidos ----------------------------------------------------

export type SiteBrief = { siteName: string; tagline?: string; email?: string; heroTitle?: string; heroText?: string };

const TEMPLATE_REPO = 'seobuda/kijutech-web';

/** Literal seguro para una cadena entre comillas simples: sin comillas, barras ni caracteres de control. */
const safeLiteral = (v: string, max = 120) => v.replace(/[\u0000-\u001f\u007f'\\`]/g, '').trim().slice(0, max);

/**
 * keystatic.config.ts: el repositorio de Keystatic y la marca del panel. Solo cadenas literales conocidas. El reemplazo va
 * con función: un «$'» o «$&» en la marca no se interpreta como patrón de String.replace.
 */
export function patchKeystaticConfig(src: string, repo: string, brand: string): { out: string; changed: boolean } {
  const r = safeLiteral(repo, 140);
  const b = safeLiteral(brand);
  const out = src.replace(/repo:\s*'[^']*'/, () => `repo: '${r}'`).replace(/brand:\s*\{\s*name:\s*'[^']*'\s*\}/, () => `brand: { name: '${b}' }`);
  return { out, changed: out !== src };
}

/** astro.config.mjs: el dominio oficial (canonical, sitemap y robots.txt). */
export function patchAstroConfig(src: string, domain: string): { out: string; changed: boolean } {
  const out = src.replace(/site:\s*'https:\/\/[^']*'/, `site: 'https://${domain}'`);
  return { out, changed: out !== src };
}

/**
 * wrangler.jsonc: nombre del Worker y dominio propio. Las URLs de vista previa quedan activas hasta que el dominio
 * responda (RUNBOOK §4.3: se apagan después, a mano). Se trabaja sobre el texto para no perder los comentarios.
 */
export function patchWrangler(src: string, workerName: string, domain: string): { out: string; changed: boolean } {
  const routes = `"routes": [{ "pattern": "${domain}", "custom_domain": true }]`;
  let out = src.replace(/"name":\s*"[^"]*"/, () => `"name": "${workerName}"`);
  if (/"routes":\s*\[[^\]]*\]/.test(out)) out = out.replace(/"routes":\s*\[[^\]]*\]/, () => routes);
  // Sin «routes»: se añade antes de la última llave (respetando una coma final). Si el archivo acaba en un comentario u otra
  // forma rara, no se adivina: la comprobación de abajo lo detecta y el paso falla en vez de quedar en verde.
  else out = out.replace(/,?\s*\}\s*$/, () => `,\n  ${routes}\n}\n`);
  if (!out.includes(routes) || !out.includes(`"name": "${workerName}"`) || /,\s*,/.test(out)) throw new Error('No se pudo poner el dominio propio en wrangler.jsonc: revísalo a mano.');
  return { out, changed: out !== src };
}

/** Textos base de la web (Ajustes del sitio y Home de Keystatic). Se respetan los campos que no vienen en el encargo. */
export function patchContentJson(src: string, values: Record<string, string | undefined>): { out: string; changed: boolean } {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(src) as Record<string, unknown>;
  } catch {
    return { out: src, changed: false };
  }
  for (const [k, v] of Object.entries(values)) if (typeof v === 'string' && v.trim()) data[k] = v.trim().slice(0, 300);
  const out = `${JSON.stringify(data, null, 2)}\n`;
  return { out, changed: out !== src };
}

export function isTemplateRepo(repo: string): boolean {
  return repo.toLowerCase() === TEMPLATE_REPO;
}

// --- Autonomía: webs propias frente a webs de clientes ------------------------------------------------------------

/**
 * LÍNEA ROJA (CLAUDE.md, «publicar en la web de un cliente»): en una web de cliente, cada parche necesita aprobación
 * humana explícita, diga lo que diga el ajuste de autonomía de la herramienta. En una web propia las herramientas de
 * cambio también piden aprobación (son de clase «enviar» y el tope por clase no las deja en autónomo); aquí solo se decide
 * si además se marca como no fiable y el ejecutor exige una persona.
 */
export function mustAskHuman(ownership: Ownership): boolean {
  return ownership !== 'propia';
}

/**
 * Ejecutores que NO son una persona identificada: el propio agente («Agente (<clave>)»), el plazo vencido del registro de
 * aprobaciones y cualquier marca de sistema. En una web de cliente solo vale una persona. Los delegados no llegan aquí en
 * webs de cliente: la propuesta se marca como no fiable y el registro de aprobaciones la hace no delegable (solo el dueño).
 */
const AUTOMATED_EXECUTOR = /^(agente\b|agent\b|plazo\b|sistema\b|system\b|autom[aá]tic|delegad|planificador|simulaci)/i;
export function isHumanExecutor(by: string): boolean {
  const b = by.trim();
  return b.length >= 2 && b.length <= 120 && !AUTOMATED_EXECUTOR.test(b);
}

/**
 * ¿Puede ejecutar este cambio? En una web de cliente, solo una persona identificada: el núcleo tiene que decir que decidió
 * una persona con su identificador (decidedBy, tanda 2) Y el nombre no puede ser el de un ejecutor automático (segunda
 * capa). Si la propuesta guardó de quién era la web al proponerse y ahora es otra cosa (p. ej. se pasó de «propia» a
 * «cliente»), se niega: lo aprobado ya no es lo mismo.
 */
export function executorAllowed(ownership: Ownership, by: string, proposedOwnership?: string | null, decidedBy?: DecidedBy | null): boolean {
  if (proposedOwnership != null && proposedOwnership !== ownership) return false;
  return !mustAskHuman(ownership) || (isIdentifiedPerson(decidedBy) && isHumanExecutor(by));
}

// --- Tareas humanas (lo que no se puede automatizar) ------------------------------------------------------------------

export function keystaticHumanTask(input: { repo: string; domain: string; workerName: string }): { title: string; steps: string[] } {
  return {
    title: `Activar Keystatic en ${input.domain}`,
    steps: [
      `Clonar el repositorio ${input.repo} en un equipo con Node (no en el servidor) y ejecutar «npm install» y «npm run dev».`,
      'Abrir http://127.0.0.1:4321/keystatic y pulsar «Create GitHub App» (Keystatic solo la crea bajo Node, no en workerd).',
      `Instalar la GitHub App SOLO en el repositorio ${input.repo}, con permiso «Contents: read & write».`,
      `En la GitHub App, añadir la Callback URL https://${input.domain}/api/keystatic/github/oauth/callback (y la de *.workers.dev mientras se pruebe).`,
      `En Cloudflare → Workers → ${input.workerName} → Settings → Variables and Secrets, crear como SECRET (no Text) KEYSTATIC_GITHUB_CLIENT_ID, KEYSTATIC_GITHUB_CLIENT_SECRET, KEYSTATIC_SECRET y PUBLIC_KEYSTATIC_GITHUB_APP_SLUG.`,
      'Dar acceso de escritura en el repositorio a cada editor (con su cuenta de GitHub).',
      `Comprobar: entrar en https://${input.domain}/keystatic, editar, guardar, esperar el build y ver el cambio publicado.`
    ]
  };
}

export function buildsHumanTask(input: { repo: string; workerName: string }): { title: string; steps: string[] } {
  return {
    title: `Conectar ${input.repo} con Workers Builds`,
    steps: [
      'Cloudflare → Workers & Pages → Create → Import a repository → elegir el repositorio.',
      `Nombre del Worker: ${input.workerName}. Build: «npm run build». Deploy: «npx wrangler deploy». Rama de producción: main.`,
      'Guardar y esperar el primer build. Si falla, revisar el registro en Worker → Deployments.'
    ]
  };
}

// --- Verificación tras un cambio (sin navegador) ------------------------------------------------------------------

const decodeEntities = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;|&rsquo;|&#8217;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)));

/** Texto visible aproximado de un HTML (sin scripts, estilos ni etiquetas), con espacios normalizados. */
export function visibleText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function stylesheetUrls(html: string, pageUrl: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi)) {
    const href = /href=["']([^"']+)["']/i.exec(m[0])?.[1];
    if (!href) continue;
    try {
      out.push(new URL(decodeEntities(href), pageUrl).toString());
    } catch {
      /* enlace roto: no cuenta */
    }
  }
  return [...new Set(out)];
}

export type VerifyOutcome = { ok: boolean; problems: string[]; checked: { newPresent: string[]; oldAbsent: string[] } };

/**
 * ¿Se ve el cambio? El texto nuevo aparece y el viejo ya no (comparando texto visible, no el HTML: un `<strong>` en medio no
 * debe dar un falso negativo). Los textos muy cortos o que siguen en otra parte de la página no se pueden juzgar: se avisa.
 */
/** Un campo que guarda una URL (link.url, image.url, button_url, href:n…): no es texto visible, se busca en href/src. */
export function isUrlField(campo: string): boolean {
  return /(^|[.:_])url$/i.test(campo) || /^href:/i.test(campo);
}

function urlsInHtml(html: string): string[] {
  return [...html.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1]).trim());
}

export function checkChange(html: string, changes: { antes: string; despues: string; campo?: string }[], pageUrl?: string): VerifyOutcome {
  const text = visibleText(html).toLowerCase();
  // También las URL de fondos CSS (url(...)), y todas resueltas contra la página: «/contacto» y su forma absoluta son la misma.
  const abs = (u: string) => {
    try {
      return pageUrl ? new URL(u, pageUrl).toString() : u;
    } catch {
      return u;
    }
  };
  const norm = (u: string) => abs(u.trim()).replace(/\/$/, '');
  const urls = [...urlsInHtml(html), ...[...html.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)].map((m) => decodeEntities(m[1]).trim())].map(norm);
  const sameUrl = (a: string, b: string) => a === norm(b);
  const problems: string[] = [];
  const newPresent: string[] = [];
  const oldAbsent: string[] = [];
  for (const c of changes) {
    if (c.campo && isUrlField(c.campo)) {
      const now = c.despues.trim();
      const before = c.antes.trim();
      if (now) {
        if (urls.some((u) => sameUrl(u, now))) newPresent.push(now.slice(0, 60));
        else problems.push(`No aparece el enlace nuevo «${now.slice(0, 60)}».`);
      }
      if (before && before !== now) {
        if (!urls.some((u) => sameUrl(u, before))) oldAbsent.push(before.slice(0, 60));
        else problems.push(`Sigue apareciendo el enlace anterior «${before.slice(0, 60)}» (¿caché o se repite en otra parte?).`);
      }
      continue;
    }
    const now = visibleText(c.despues).toLowerCase();
    const before = visibleText(c.antes).toLowerCase();
    if (now.length >= 3) {
      if (text.includes(now)) newPresent.push(now.slice(0, 60));
      else problems.push(`No aparece el texto nuevo «${now.slice(0, 60)}».`);
    }
    if (before.length >= 3 && !now.includes(before)) {
      if (!text.includes(before)) oldAbsent.push(before.slice(0, 60));
      else problems.push(`Sigue apareciendo el texto anterior «${before.slice(0, 60)}» (¿caché o se repite en otra parte?).`);
    }
  }
  return { ok: problems.length === 0, problems, checked: { newPresent, oldAbsent } };
}

/** Parámetro anticaché para la descarga de comprobación. */
export function cacheBust(url: string, now = Date.now()): string {
  const u = new URL(url);
  u.searchParams.set('kiju_verify', String(now));
  return u.toString();
}
