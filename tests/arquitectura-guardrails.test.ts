import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Barreras de arquitectura: reglas de CLAUDE.md que antes solo se cumplían porque quien programa las recordaba.
 * Leen el código fuente y fallan si alguien las incumple, así que un despliegue con una infracción no sale
 * (deploy.sh pasa toda la batería sobre el commit exacto).
 *
 * Cada excepción lleva su motivo. Si una regla necesita una excepción nueva, se añade aquí con el porqué:
 * es una decisión consciente, no un atajo.
 */
const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', '.next', '.git', 'backups', 'docs', '.pnpm-store', '.claude']);

function walk(dir: string, filter: (f: string) => boolean, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, filter, out);
    else if (filter(full)) out.push(full);
  }
  return out;
}
const rel = (f: string) => path.relative(ROOT, f).replace(/\\/g, '/');
const read = (f: string) => fs.readFileSync(f, 'utf8');
const codeFiles = (dir = ROOT) => walk(dir, (f) => /\.(ts|tsx|js|mjs)$/.test(f));
// Las pruebas pueden importar cualquier cosa para probarla: las reglas son para el código de la aplicación.
const appCode = () => codeFiles().filter((f) => !rel(f).startsWith('tests/'));

// ---------------------------------------------------------------------------------------------------------------
// 1. Núcleo y módulos
// ---------------------------------------------------------------------------------------------------------------

// Módulos: cada uno es dueño de sus datos y no conoce a los demás; se hablan a través del núcleo.
// 'ads' (Google Ads, desde el 28 nov 2026): registrado antes de existir para que SEO y Ads no se importen entre sí.
// 'web' (agente de Desarrollo web, 11 dic 2026): módulo propio; habla con los agentes y el motor de propuestas por el núcleo.
const MODULES = ['operaciones', 'agentes', 'estrategia', 'rendimiento', 'seo', 'ads', 'web'];
// Núcleo e infraestructura común: cualquiera puede usarlos, pero ellos no dependen de ningún módulo.
const CORE = ['core', 'auth', 'db', 'ai', 'projects', 'errors.ts', 'utils.ts'];
// Capa de aplicación: une varios módulos a propósito (arranque, vistas que leen de varios, el Mapa Visual).
// Puede importar módulos, pero ni el núcleo ni los módulos pueden importarla a ella.
const APP_LAYER = ['app-wiring.ts', 'equipo', 'inicio', 'architecture-map'];

// Excepciones conocidas, una por una (origen → destino). Una nueva hace fallar la prueba.
const KNOWN_IMPORT_EXCEPTIONS = new Map([
  // Estas acciones llaman a wireApp() para tener el registro de capacidades cargado en el contexto de la acción.
  // De forma indirecta el módulo carga todos los demás: pendiente de sacar ese arranque a la capa de aplicación
  // (ESTADO §16). Mientras tanto, solo estas tres.
  ['lib/agentes/actions.ts → lib/app-wiring', 'wireApp() en las acciones'],
  ['lib/estrategia/actions.ts → lib/app-wiring', 'wireApp() en las acciones'],
  ['lib/rendimiento/actions.ts → lib/app-wiring', 'wireApp() en las acciones'],
  ['lib/seo/jefe-actions.ts → lib/app-wiring', 'wireApp() en las acciones (chat con el Jefe SEO por la capacidad agentChat, D3)']
]);

type Zone = { kind: 'module' | 'core' | 'app' | 'outside'; name: string };

function zoneOf(absPath: string): Zone {
  const r = rel(absPath);
  if (!r.startsWith('lib/')) return { kind: 'outside', name: r.split('/')[0] };
  // Un import llega sin extensión (`@/lib/app-wiring`) y el archivo con ella: se comparan sin extensión.
  const name = r.split('/')[1].replace(/\.(ts|tsx)$/, '');
  const has = (list: string[]) => list.some((n) => n.replace(/\.(ts|tsx)$/, '') === name);
  if (has(MODULES)) return { kind: 'module', name };
  if (has(CORE)) return { kind: 'core', name };
  if (has(APP_LAYER)) return { kind: 'app', name };
  return { kind: 'outside', name };
}

// Todo lo que carga otro archivo: import estático, `export … from`, import() dinámico y require().
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;

function importsOf(file: string): string[] {
  const out: string[] = [];
  for (const m of read(file).matchAll(SPECIFIER)) {
    const spec = m[1];
    if (spec.startsWith('@/')) out.push(path.join(ROOT, spec.slice(2)));
    else if (spec.startsWith('.')) out.push(path.resolve(path.dirname(file), spec));
  }
  return out;
}

describe('barreras de arquitectura: núcleo y módulos', () => {
  const libFiles = codeFiles(path.join(ROOT, 'lib'));

  it('toda carpeta de lib/ está clasificada como núcleo, módulo o capa de aplicación', () => {
    // Una carpeta nueva sin clasificar quedaría fuera de las reglas: obliga a decidir dónde va.
    const sinClasificar = fs
      .readdirSync(path.join(ROOT, 'lib'))
      .filter((n) => zoneOf(path.join(ROOT, 'lib', n)).kind === 'outside');
    expect(sinClasificar).toEqual([]);
  });

  it('el núcleo no importa ningún módulo ni la capa de aplicación', () => {
    const fallos: string[] = [];
    for (const f of libFiles) {
      if (zoneOf(f).kind !== 'core') continue;
      for (const target of importsOf(f)) {
        const z = zoneOf(target);
        if (z.kind === 'module' || z.kind === 'app') fallos.push(`${rel(f)} → ${rel(target)}`);
      }
    }
    expect(fallos).toEqual([]);
  });

  it('un módulo no importa a otro módulo ni a la capa de aplicación', () => {
    const fallos: string[] = [];
    for (const f of libFiles) {
      const from = zoneOf(f);
      if (from.kind !== 'module') continue;
      for (const target of importsOf(f)) {
        const z = zoneOf(target);
        const edge = `${rel(f)} → ${rel(target)}`;
        if (((z.kind === 'module' && z.name !== from.name) || z.kind === 'app') && !KNOWN_IMPORT_EXCEPTIONS.has(edge)) {
          fallos.push(edge);
        }
      }
    }
    expect(fallos).toEqual([]);
  });

  it('las excepciones conocidas siguen existiendo (si se arregla una, se quita de la lista)', () => {
    // Evita que la lista crezca con restos: una excepción que ya no hace falta es un agujero abierto sin motivo.
    const edges = new Set<string>();
    for (const f of libFiles) for (const t of importsOf(f)) edges.add(`${rel(f)} → ${rel(t)}`);
    expect([...KNOWN_IMPORT_EXCEPTIONS.keys()].filter((e) => !edges.has(e))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 2 y 3. ClickUp: un solo cliente con contador, y los cambios por la bandeja de salida
// ---------------------------------------------------------------------------------------------------------------

const CLICKUP_CLIENT = 'lib/operaciones/clickup.ts';
// Cambios en ClickUp que disparan el flujo de Telegram: solo la bandeja de salida (clave única y reintentos).
const CLICKUP_MUTATIONS = ['updateTaskStatus', 'updateTaskDue', 'updateTaskAssignees', 'addTaskComment'];
const MUTATION_ALLOWED = new Map([
  ['lib/operaciones/outbox.ts', 'la bandeja de salida es el único camino previsto'],
  [
    'lib/operaciones/sim/scenarios-clickup.ts',
    'escenario externo que comprueba el ClickUp real en la lista de pruebas; no entra en el despliegue'
  ]
]);

describe('barreras de arquitectura: ClickUp', () => {
  it('solo el cliente con contador habla con la API de ClickUp', () => {
    // Sin el cliente no hay contador de 100 peticiones por minuto, ni espera ante el límite, ni reintento ante 429.
    const fallos = appCode()
      .filter((f) => rel(f) !== CLICKUP_CLIENT && /api\.clickup\.com/i.test(read(f)))
      .map(rel);
    expect(fallos).toEqual([]);
  });

  it('los cambios de estado, fecha, responsable y comentarios solo salen de la bandeja de salida', () => {
    const names = CLICKUP_MUTATIONS.join('|');
    const imported = new RegExp(`import\\s*(?:type\\s*)?\\{[^}]*\\b(${names})\\b[^}]*\\}\\s*from\\s*['"][^'"]*clickup['"]`);
    const dynamic = new RegExp(`import\\(\\s*['"][^'"]*operaciones/clickup['"]\\s*\\)`);
    const called = new RegExp(`(?<!function\\s)\\b(${names})\\s*\\(`);
    const fallos: string[] = [];
    for (const f of appCode()) {
      const r = rel(f);
      if (r === CLICKUP_CLIENT || MUTATION_ALLOWED.has(r)) continue;
      const src = read(f);
      if (imported.test(src)) fallos.push(`${r}: importa una función de cambio de ClickUp`);
      else if (dynamic.test(src) && called.test(src)) fallos.push(`${r}: carga el cliente de ClickUp y llama a una función de cambio`);
    }
    expect(fallos).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 3b. Google Ads: un solo cliente de la API (28 nov 2026)
// ---------------------------------------------------------------------------------------------------------------

const ADS_CLIENT = 'lib/ads/client.ts';

describe('barreras de arquitectura: Google Ads', () => {
  it('solo el cliente de Ads habla con la API de Google Ads', () => {
    // El cliente lleva el contador del cupo diario, los reintentos y los errores en español, y no tiene ninguna función
    // de escritura: cualquier otro camino a la API se saltaría todo eso.
    expect(read(path.join(ROOT, ADS_CLIENT))).toMatch(/googleads\.googleapis\.com/);
    const fallos = appCode()
      .filter((f) => rel(f) !== ADS_CLIENT && /googleads\.googleapis\.com/i.test(read(f)))
      .map(rel);
    expect(fallos).toEqual([]);
  });

  it('el cliente de Ads solo escribe por la vía acotada del paquete C (lista blanca), nunca sube conversiones', () => {
    // Excepción con motivo (29 nov 2026): Enric aprobó el paquete C (decisiones 9 y 10a). La única escritura es
    // `googleAds:mutate` dentro de `runMutate`, que pasa SIEMPRE por la lista blanca `checkMutateOperations`
    // (lib/ads/write-rules.ts): listas «[Kijutech]» de negativas, sus negativas y el estado de una campaña. Subir
    // conversiones o leads (paquete D) sigue prohibido.
    const src = read(path.join(ROOT, ADS_CLIENT));
    expect(src).not.toMatch(/uploadClickConversions|uploadCallConversions|uploadConversionAdjustments|offlineUserDataJobs|userLists/);
    const endpoints = [...src.matchAll(/\/([A-Za-z]+):mutate/g)].map((m) => m[1]);
    expect([...new Set(endpoints)]).toEqual(['googleAds']);
    // El tipo de ensayo solo se obtiene de la prueba interna creada al consumir el billete.
    expect(src).toMatch(/const fixture = FIXTURES\.get\(proof\);\s*const refused = checkMutateOperations\(customerId, operations, fixture, ppc\);\s*if \(refused\) throw/);
    expect(src).toContain('const ppc=PPC.get(proof)');
    expect(src).toContain('!PPC_VALIDATED.has(proof)');
    // Nadie más llama a runMutate que el módulo de escrituras.
    const callers = appCode()
      .filter((f) => rel(f) !== ADS_CLIENT && /\brunMutate\(/.test(read(f)))
      .map(rel);
    expect(callers).toEqual(['lib/ads/writes.ts']);
  });

  // --- 30 nov 2026: «Conectar con Google» (OAuth) y bloqueo de escrituras sin confirmación humana (diseño «Conexión OAuth
  // y bloqueo de escrituras», auditoría Opus). Enric: «la IA nunca; de momento solo humanos modifican».

  it('I1: un único fetch en el cliente de Ads, con la lista exacta de destinos; la prueba y el token no se exportan', () => {
    const src = read(path.join(ROOT, ADS_CLIENT));
    // Un solo `fetch(` (dentro de `adsFetch`): todo lo demás sale por ese envoltorio.
    expect([...src.matchAll(/(?<![\w.])fetch\(/g)].length).toBe(1);
    expect(src).toMatch(/async function adsFetch\(/);
    const allowed = src.slice(src.indexOf('const ALLOWED'), src.indexOf('export const ADS_ALLOWED_DESTINATIONS'));
    expect([...allowed.matchAll(/re: \//g)].length).toBe(4);
    for (const dest of ['googleAds:searchStream', 'customers:listAccessibleCustomers', 'googleAds:mutate', 'oauth2\\.googleapis\\.com']) expect(allowed).toContain(dest);
    // `mutate` solo con una prueba que fabrica `consumeWriteTicket` (clase privada en un WeakSet), nunca un booleano.
    expect(src).toMatch(/^class WriteProof \{/m);
    expect(src).not.toMatch(/export (default )?class WriteProof/);
    expect(src).toMatch(/new WeakSet<WriteProof>\(\)/);
    expect(src).toMatch(/rule\.kind === 'escribir' && !\(proof instanceof WriteProof && PROOFS\.has\(proof\)\)/);
    // La función que da el token de acceso NO se exporta.
    expect(src).not.toMatch(/export (async )?function (oauthAccessToken|serviceAccountToken|authorization)\b/);
  });

  it('I1: nadie fuera del cliente y de los ajustes lee el refresh token de Ads ni llama a oauth2 para Ads', () => {
    const readers = appCode()
      .filter((f) => /oauthRefreshToken|oauth_refresh_token/.test(read(f)))
      .map(rel)
      .sort();
    // schema.ts declara la columna; settings.ts la cifra, la descifra para montar la conexión y la revoca. Excepción con
    // motivo (M9, auditoría de seguridad del 11 dic): el script de rotación de AI_ENCRYPTION_KEY la recifra con la clave
    // nueva sin usarla para nada (no llama a Google).
    expect(readers).toEqual(['lib/ads/settings.ts', 'lib/db/schema.ts', 'scripts/rotate-encryption-key.js']);
    // En el módulo Ads y sus rutas, solo client.ts habla con oauth2.googleapis.com. Excepción con motivo: rules.ts solo
    // comprueba que el token_uri de una clave JSON es de Google (no hace ninguna petición).
    const callers = appCode()
      .filter((f) => /^(lib\/ads|app\/api\/ads)\//.test(rel(f)) && /oauth2\.googleapis\.com/.test(read(f)))
      .map(rel)
      .sort();
    expect(callers).toEqual(['lib/ads/client.ts', 'lib/ads/rules.ts']);
  });

  // --- Grafo de importaciones de TODO el código de la aplicación (Fable, 30 nov): `from`, `export … from`, `import()`
  // dinámico y `require()`, con rutas '@/…' o relativas, y comillas simples, dobles o invertidas.
  const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)(['"`])([^'"`\n]+)\1/gm;
  const resolveImport = (from: string, spec: string): string | null => {
    let base: string;
    if (spec.startsWith('@/')) base = spec.slice(2);
    else if (spec.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    else return null;
    for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`, `${base}/index.tsx`]) {
      const full = path.join(ROOT, c);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return c;
    }
    return null;
  };
  const importsOf = (file: string): string[] => [...read(path.join(ROOT, file)).matchAll(IMPORT_RE)].map((m) => resolveImport(file, m[2])).filter((x): x is string => Boolean(x));
  const importersOf = (target: string) =>
    appCode()
      .map(rel)
      .filter((f) => f !== target && importsOf(f).includes(target))
      .sort();
  const namedIn = (re: RegExp) =>
    appCode()
      .map(rel)
      .filter((f) => re.test(read(path.join(ROOT, f))))
      .sort();

  it('el resolutor de importaciones ve también rutas relativas, comillas dobles e import() dinámico', () => {
    expect(resolveImport('lib/ads/x.ts', './writes')).toBe('lib/ads/writes.ts');
    expect(resolveImport('lib/core/x.ts', '../ads/writes')).toBe('lib/ads/writes.ts');
    const sample = `import a from "@/lib/ads/writes";\nconst b = await import('../ads/write-actions');\nconst c = require(\`./write-confirm\`);\nexport { d } from './write-ticket';`;
    const found = [...sample.matchAll(IMPORT_RE)].map((m) => resolveImport('lib/ads/y.ts', m[2]));
    expect(found).toEqual(['lib/ads/writes.ts', 'lib/ads/write-actions.ts', 'lib/ads/write-confirm.ts', 'lib/ads/write-ticket.ts']);
  });

  it('lib/ads no usa importaciones relativas (todas por «@/…», que las barreras leen sin ambigüedad)', () => {
    const fallos = appCode()
      .map(rel)
      .filter((f) => f.startsWith('lib/ads/') && [...read(path.join(ROOT, f)).matchAll(IMPORT_RE)].some((m) => m[2].startsWith('.')));
    expect(fallos).toEqual([]);
  });

  it('G2: lista blanca GLOBAL de quién importa, llama o nombra lo que escribe en Google Ads (ni con «import * as»)', () => {
    // Cualquier aparición del nombre cuenta (también `c.consumeWriteTicket` tras `import * as c`). process-map.ts solo los
    // nombra en el texto del Mapa Visual.
    expect(namedIn(/\bcreateWritePlan\b/)).toEqual(['lib/ads/process-map.ts', 'lib/ads/write-actions.ts', 'lib/ads/write-confirm.ts']);
    expect(namedIn(/\bconsumeConfirmation\b/)).toEqual(['lib/ads/client.ts', 'lib/ads/process-map.ts', 'lib/ads/write-ticket.ts']);
    expect(namedIn(/\bconsumeWriteTicket\b/)).toEqual(['lib/ads/client.ts', 'lib/ads/process-map.ts', 'lib/ads/writes.ts']);
    expect(namedIn(/\bexecuteConfirmed\b/)).toEqual(['lib/ads/process-map.ts', 'lib/ads/write-actions.ts', 'lib/ads/writes.ts']);
    expect(namedIn(/\bWriteProof\b/)).toEqual(['lib/ads/client.ts']);
    // La tabla de los planes: el esquema, quien crea planes, quien gasta billetes, la limpieza de caducados de write-store.ts
    // (solo pasa «pendiente» a «caducada») y el texto del mapa.
    expect(namedIn(/\badsWriteConfirmations\b|\bads_write_confirmations\b/)).toEqual(['lib/ads/process-map.ts', 'lib/ads/write-confirm.ts', 'lib/ads/write-store.ts', 'lib/ads/write-ticket.ts', 'lib/db/schema.ts']);
    // Quién importa cada pieza (por el grafo, sea cual sea la forma de importar).
    expect(importersOf('lib/ads/write-ticket.ts')).toEqual(['lib/ads/client.ts']);
    // write-plan.tsx solo importa el TIPO del plan (para pintarlo).
    expect(importersOf('lib/ads/write-confirm.ts')).toEqual(['app/(dashboard)/dashboard/ads/write-plan.tsx', 'lib/ads/write-actions.ts', 'lib/ads/writes.ts']);
    expect(importersOf('lib/ads/write-actions.ts')).toEqual(['app/(dashboard)/dashboard/ads/ajustes/escrituras-view.tsx', 'app/(dashboard)/dashboard/ads/cuentas/[accountId]/planificacion/ppc-panel.tsx', 'app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/apply-section.tsx', 'app/(dashboard)/dashboard/ads/write-plan.tsx']);
    // Las pantallas que leen la vista de escrituras (y sus tipos) y las acciones; nadie más.
    expect(importersOf('lib/ads/writes.ts')).toEqual([
      'app/(dashboard)/dashboard/ads/ajustes/escrituras-view.tsx',
      'app/(dashboard)/dashboard/ads/ajustes/page.tsx',
      'app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/apply-section.tsx',
      'app/(dashboard)/dashboard/ads/cuentas/[accountId]/terminos/page.tsx',
      'lib/ads/write-actions.ts'
    ]);
  });

  it('I5: ni las rutas de API, ni el arranque, ni el planificador, ni la IA, ni los avisos, ni el bot llegan (ni de lejos) a lo que escribe', () => {
    const FORBIDDEN = ['lib/ads/writes.ts', 'lib/ads/write-actions.ts', 'lib/ads/write-confirm.ts'];
    const reach = (start: string): Set<string> => {
      const seen = new Set<string>([start]);
      const queue = [start];
      while (queue.length) for (const d of importsOf(queue.shift()!)) if (!seen.has(d)) (seen.add(d), queue.push(d));
      return seen;
    };
    const ads = (f: string) => /^lib\/ads\/(register|pause-proposals|alerts|avisos[\w-]*|plan-tool|[\w-]*-ai|[\w-]*-evals)\.ts$/.test(f);
    const entries = appCode()
      .map(rel)
      .filter((f) => /^lib\/(ai|agentes|operaciones|core)\//.test(f) || /^app\/api\//.test(f) || ['instrumentation.ts', 'lib/app-wiring.ts'].includes(f) || ads(f) || (/^lib\//.test(f) && /x:ads:/.test(read(path.join(ROOT, f)))));
    for (const must of ['lib/ads/register.ts', 'lib/ads/pause-proposals.ts', 'instrumentation.ts', 'lib/app-wiring.ts', 'app/api/ads/google/callback/route.ts']) expect(entries).toContain(must);
    const fallos: string[] = [];
    for (const e of entries) {
      const r = reach(e);
      for (const f of FORBIDDEN) if (r.has(f)) fallos.push(`${e} → ${f}`);
    }
    expect(fallos).toEqual([]);
  });

  it('I1: nadie fuera del cliente construye la dirección de la API de Google Ads (en ninguna forma)', () => {
    const fallos = appCode()
      .map(rel)
      .filter((f) => f !== ADS_CLIENT && /googleads|GOOGLEADS|Googleads|['"`]google['"`]\s*\+\s*['"`]ads|['"`]ads['"`]\s*\+\s*['"`]\.googleapis/i.test(read(path.join(ROOT, f)).replace(/[gG]oogleAds/g, '')));
    expect(fallos).toEqual([]);
  });

  it('G1: Integraciones de Agentes no pide include_granted_scopes y rechaza un token con el permiso de Google Ads; Ads tampoco lo pide', () => {
    const integ = read(path.join(ROOT, 'lib/agentes/integrations.ts'));
    expect(integ).not.toMatch(/include_granted_scopes['"]?\s*[:,=]/);
    // Definida y usada al canjear el código y al renovar el acceso.
    expect([...integ.matchAll(/hasForbiddenScope\(/g)].length).toBeGreaterThanOrEqual(3);
    expect(read(path.join(ROOT, 'lib/ads/oauth.ts'))).not.toMatch(/include_granted_scopes['"]?\s*[:,=]/);
  });

  it('M5: la subida de conversiones (Data Manager) nunca usa la conexión OAuth de Ads', () => {
    // Su credencial es otra cuenta de servicio (lead-store); nunca la conexión de Google Ads ni su asa OAuth.
    for (const f of ['lib/ads/datamanager.ts', 'lib/ads/lead-upload.ts']) expect(read(path.join(ROOT, f)), f).not.toMatch(/oauthHandle|oauthRefresh|oauthEmail|connectionFor|ADWORDS_SCOPE|from '@\/lib\/ads\/(client|settings|oauth)'/);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 3c. Data Manager API: un solo cliente para subir conversiones de leads (29 nov 2026, paso leads)
// ---------------------------------------------------------------------------------------------------------------

const DM_CLIENT = 'lib/ads/datamanager.ts';

describe('barreras de arquitectura: Data Manager API', () => {
  it('solo lib/ads/datamanager.ts habla con datamanager.googleapis.com', () => {
    // Es otra API (subida de conversiones; no puede tocar campañas). Su cliente lleva la credencial aparte, una cuenta por
    // lote, el transactionId y el modo simulado sin red: cualquier otro camino se saltaría todo eso.
    expect(read(path.join(ROOT, DM_CLIENT))).toMatch(/datamanager\.googleapis\.com/);
    const fallos = appCode()
      .filter((f) => rel(f) !== DM_CLIENT && /datamanager\.googleapis\.com/i.test(read(f)))
      .map(rel);
    expect(fallos).toEqual([]);
  });

  it('el cliente de la Data Manager API no sube correo ni teléfono (solo identificador de clic)', () => {
    expect(read(path.join(ROOT, DM_CLIENT))).not.toMatch(/emailAddress|phoneNumber|hashedEmail|hashedPhone|userIdentifiers/);
  });

  it('solo la subida de leads usa el cliente de la Data Manager API', () => {
    const fallos = appCode()
      .filter((f) => ![DM_CLIENT, 'lib/ads/lead-upload.ts', 'lib/ads/lead-manual.ts'].includes(rel(f)) && /from '@\/lib\/ads\/datamanager'/.test(read(f)))
      .map(rel);
    expect(fallos).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 4. Archivos 'use server'
// ---------------------------------------------------------------------------------------------------------------

describe('barreras de arquitectura: acciones del servidor', () => {
  it('ningún archivo «use server» reexporta tipos (rompe las acciones en ejecución con Turbopack)', () => {
    // Sí vale `export type X = …` en línea; lo que rompe es `export type { X }` o `export { type X }`.
    const fallos = appCode()
      .filter((f) => /^\s*['"]use server['"];?/m.test(read(f).slice(0, 200)))
      .filter((f) => /^\s*export\s+(?:type\s*\{|\{[^}]*\btype\s+\w)/m.test(read(f)))
      .map(rel);
    expect(fallos).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 5. Tablas con el prefijo de su módulo
// ---------------------------------------------------------------------------------------------------------------

// Prefijos de módulo y de las piezas del núcleo que tienen familia propia (IA, conocimiento, errores).
const TABLE_PREFIXES = ['ops_', 'seo_', 'ads_', 'ai_', 'agt_', 'kb_', 'perf_', 'est_', 'sys_', 'web_'];
// Tablas del núcleo sin prefijo. Añadir una aquí es decidir que es núcleo (y el núcleo necesita aprobación).
const CORE_TABLES = new Set([
  'tenants', 'users', 'roles', 'user_roles', 'projects', 'modules', 'project_modules', 'auth_login_attempts',
  'clients', 'client_contacts', 'client_locations', 'client_assets', 'client_competitors', 'client_memory',
  // Cimientos de la plataforma (23 nov 2026, migración 0060, aprobados por Enric): los usan SEO y después Ads.
  'project_assets', 'project_page_moves', 'client_contact_subscriptions', 'client_messages', 'jobs', 'job_schedules',
  'gsc_properties', 'gsc_queries', 'gsc_pages', 'gsc_daily', 'gsc_daily_totals', 'gsc_daily_country', 'gsc_monthly',
  // Lo último que dijo Google de cada página (1 ene 2027): dato de la propiedad, lo leen SEO y Web.
  'gsc_inspections',
  'crawl_runs', 'crawl_pages', 'crawl_links', 'findings',
  // Hito 1 SEO (23 nov 2026, migración 0061, aprobado por Enric): registro de intervenciones (técnica + hipótesis de cada
  // encargo), común a SEO, Estrategia y Ads. La bitácora de I+D va en kb_ (familia de la base de conocimiento).
  'interventions',
  // Preguntas al cliente (25 nov 2026, migración 0064, aprobado por Enric): banco por servicio, preguntas de cada cliente,
  // cuestionario en línea y textos de los correos. Comunes a todos los departamentos (SEO, Ads, Web…).
  'client_question_templates', 'client_questions', 'client_questionnaires', 'client_comms_templates',
  // Conexiones del cliente y sus leads (27 nov 2026, migración 0075; Enric eligió «WordPress en el núcleo»): WordPress
  // para borradores y GoHighLevel para leads; los usarán también Webs y Ads.
  'client_connections', 'client_leads',
  // Uso de las pantallas (27 nov 2026, migración 0077; plan de UX del SEO v2 aprobado por Enric): línea base del rediseño.
  'app_usage_events',
  // Restos de la plantilla, pendientes de borrar con una migración (ESTADO §16).
  'teams', 'team_members', 'invitations', 'activity_logs'
]);
const tableOk = (t: string) => CORE_TABLES.has(t) || TABLE_PREFIXES.some((p) => t.startsWith(p));

describe('barreras de arquitectura: tablas', () => {
  it('toda tabla del esquema lleva el prefijo de su módulo o es del núcleo', () => {
    const schema = read(path.join(ROOT, 'lib/db/schema.ts'));
    const tables = [...schema.matchAll(/pgTable\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    // Si el extractor se queda corto la barrera no vería nada: tiene que encontrar todas las declaraciones.
    expect(tables.length).toBe((schema.match(/pgTable\(/g) ?? []).length);
    expect(tables.length).toBeGreaterThan(50);
    expect(tables.filter((t) => !tableOk(t))).toEqual([]);
  });

  it('las migraciones escritas a mano tampoco crean tablas sin prefijo', () => {
    const dir = path.join(ROOT, 'lib/db/migrations');
    const fallos: string[] = [];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.sql'))) {
      for (const m of read(path.join(dir, f)).matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?/gi)) {
        if (!tableOk(m[1].toLowerCase())) fallos.push(`${f}: ${m[1]}`);
      }
    }
    expect(fallos).toEqual([]);
  });
});
