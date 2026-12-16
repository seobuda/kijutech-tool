import 'server-only';

// «Investigar en internet» en la ficha del cliente (11 dic 2026, docs/DISENO-INVESTIGAR-FICHA.md), lado de Operaciones.
// La investigación la hace el módulo Agentes en un trabajo en cola («agt.ficha_investigar»): aquí solo se encola por su
// nombre (sin importar ese módulo), se lee el resultado del trabajo y se convierte en una propuesta de las de siempre
// (planClientChange → vista previa → «Aplicar»), quedándose SOLO con lo que la ficha no tiene: lo escrito por una persona
// no se toca.
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { jobs } from '@/lib/db/schema';
import { enqueueJob } from '@/lib/core/jobs';
import { domainOf, normalizeUrl } from '@/lib/core/client-rules';
import { isPublicUrl } from '@/lib/core/net';
import type { ClientSheet } from '@/lib/core/clients';
import { normText } from '@/lib/operaciones/clients';
import { PLATFORM_KINDS, sameUrl, type AgentClientInput } from '@/lib/operaciones/client-write';

/** Mismo nombre que registra Agentes (lib/agentes/ficha-research.ts); una prueba comprueba que coinciden. */
export const RESEARCH_JOB_KIND = 'agt.ficha_investigar';
const dedupe = (clientId: string) => `${RESEARCH_JOB_KIND}:${clientId}`;

/** Clave de la propuesta → columna de la ficha (solo textos). */
const TEXT_KEYS: [keyof AgentClientInput, keyof ClientSheet['client']][] = [
  ['sector', 'sector'],
  ['descripcion', 'summary'],
  ['negocio', 'business'],
  ['productos_servicios', 'offerings'],
  ['publico', 'audience'],
  ['zona', 'area'],
  ['tipo_negocio', 'businessType'],
  ['propuesta_valor', 'valueProposition'],
  ['tono_marca', 'brandTone'],
  ['objetivos', 'goals'],
  ['notas', 'notes'],
  ['razon_social', 'legalName'],
  ['cif', 'taxId'],
  ['direccion_fiscal', 'fiscalAddress']
];

/** Tipos de cuenta que la investigación puede proponer (nunca Search Console, Analytics, Google Ads, CRM…). */
const RESEARCH_ASSET_KINDS = new Set(['web', 'tienda', 'business_profile', 'instagram', 'meta', 'tiktok', 'linkedin', 'youtube', 'otro']);
const nn = (v: string | null | undefined) => normText(v ?? '').replace(/[^a-z0-9 ]/g, '').trim();
const filled = (v: unknown) => typeof v === 'string' && v.trim() !== '';

/**
 * Lo investigado → propuesta que SOLO rellena huecos. Nunca nombre, estado, contactos, servicios, nivel, contrato ni
 * «quitar» (la investigación lee webs de fuera: lo que no es un dato de la ficha no entra por aquí).
 */
export function onlyEmpty(
  raw: Record<string, unknown>,
  sheet: ClientSheet,
  /** `strict` (lote automático, 16 dic 2026): ni se añade a unas notas que ya tienen texto ni se proponen alias. */
  opts: { strict?: boolean } = {}
): AgentClientInput {
  const c = sheet.client;
  const out: AgentClientInput = { nombre: c.name };
  for (const [k, col] of TEXT_KEYS) {
    const v = raw[k];
    if (typeof v !== 'string' || !v.trim()) continue;
    if (!filled(c[col])) (out as Record<string, unknown>)[k] = v.trim();
    // Las notas se AÑADEN a las que haya (fuente y fecha incluidas); el resto de textos con valor no se tocan.
    else if (k === 'notas' && !opts.strict && !String(c.notes).includes(v.trim())) out.notas = `${String(c.notes).trim()}\n\n${v.trim()}`;
  }
  if (Array.isArray(raw.alias) && !opts.strict) {
    const have = new Set([c.name, ...c.aliases].map(nn));
    const add = raw.alias.filter((a): a is string => typeof a === 'string' && a.trim() !== '' && !have.has(nn(a)));
    if (add.length) out.alias = add;
  }

  // Locales: uno nuevo se añade; si ya existe (mismo nombre o dirección), solo se completan sus huecos.
  const locales: NonNullable<AgentClientInput['locales']> = [];
  for (const l of Array.isArray(raw.locales) ? (raw.locales as NonNullable<AgentClientInput['locales']>) : []) {
    const ex = sheet.locations.find((x) => (l.nombre && x.name && nn(x.name) === nn(l.nombre)) || (l.direccion && x.address && nn(x.address) === nn(l.direccion)));
    if (!ex) {
      locales.push({ ...l, principal: sheet.locations.length === 0 && locales.length === 0 });
      continue;
    }
    // Se identifica igual que lo hará planClientChange (nombre o dirección): si el local no tiene nombre, va su
    // dirección actual y el nombre investigado entra como un hueco más.
    const keep: NonNullable<AgentClientInput['locales']>[number] = filled(ex.name) ? { nombre: ex.name! } : { nombre: l.nombre, direccion: ex.address ?? undefined };
    let any = !filled(ex.name) && filled(l.nombre);
    const pairs: [keyof typeof l, keyof typeof ex][] = [
      ['direccion', 'address'],
      ['codigo_postal', 'postalCode'],
      ['ciudad', 'city'],
      ['provincia', 'region'],
      ['pais', 'country'],
      ['telefono', 'phone'],
      ['horario', 'hours']
    ];
    for (const [k, col] of pairs) {
      if (filled(l[k]) && !filled(ex[col])) {
        (keep as Record<string, unknown>)[k] = l[k];
        any = true;
      }
    }
    if (any) locales.push(keep);
  }
  if (locales.length) out.locales = locales;

  // Webs y cuentas: solo las que no están (misma URL; o mismo dominio si es una web propia, no una plataforma).
  const activos: NonNullable<AgentClientInput['activos']> = [];
  for (const a of Array.isArray(raw.activos) ? (raw.activos as NonNullable<AgentClientInput['activos']>) : []) {
    // Solo webs y redes. «Ficha de Google» (business_profile) es el identificador de Business Profile del que salen las
    // métricas: un enlace de Maps ahí la taparía. El enlace se guarda como «Otro».
    const tipo = a.tipo ?? '';
    if (!RESEARCH_ASSET_KINDS.has(tipo)) continue;
    const kind = tipo === 'business_profile' ? 'otro' : tipo;
    if (tipo === 'business_profile') a.nombre = `Ficha de Google (Maps)${a.nombre ? `: ${a.nombre}` : ''}`;
    const url = a.url ? normalizeUrl(a.url) : '';
    // Viene de webs de fuera y otros procesos la leerán después (rastreador SEO, páginas de destino): solo webs públicas,
    // nunca la red interna (SSRF), una IP privada ni una URL con usuario y contraseña.
    if (!url || !isPublicUrl(url) || /^[a-z]+:\/\/[^/]*@/i.test(url)) continue;
    const dom = domainOf(url);
    // Redes y enlaces de Maps (todos en google.com) solo casan por la misma URL; las webs propias, por dominio.
    const byUrlOnly = PLATFORM_KINDS.has(kind) || tipo === 'business_profile' || kind === 'otro';
    const exists = sheet.assets.some((x) => x.kind === kind && x.value && (sameUrl(x.value, url) || (!byUrlOnly && dom && domainOf(x.value) === dom)));
    if (exists || activos.some((x) => x.tipo === kind && x.url && sameUrl(x.url, url))) continue;
    const firstOfKind = !sheet.assets.some((x) => x.kind === kind) && !activos.some((x) => x.tipo === kind);
    activos.push({ tipo: kind, url, nombre: a.nombre, nota: a.nota, principal: firstOfKind });
  }
  if (activos.length) out.activos = activos;
  return out;
}

export type ResearchState =
  | { status: 'ninguna' }
  | { status: 'en_curso'; jobId: string; since: string }
  | { status: 'fallida'; jobId: string; error: string }
  | { status: 'lista'; jobId: string; finishedAt: string; raw: Record<string, unknown>; dudas: string[]; fuentes: string[]; costUsd: number | null };

/** La última investigación de la ficha (sin las ya aplicadas o descartadas). */
export async function latestResearch(tenantId: string, clientId: string): Promise<ResearchState> {
  const [j] = await db
    .select({ id: jobs.id, status: jobs.status, result: jobs.result, lastError: jobs.lastError, createdAt: jobs.createdAt, finishedAt: jobs.finishedAt })
    .from(jobs)
    .where(and(eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeType, 'cliente'), eq(jobs.scopeId, clientId)))
    .orderBy(desc(jobs.createdAt))
    .limit(1);
  if (!j) return { status: 'ninguna' };
  if (j.status === 'pendiente' || j.status === 'en_curso') return { status: 'en_curso', jobId: j.id, since: j.createdAt.toISOString() };
  const r = (j.result ?? {}) as Record<string, unknown>;
  if (r.visto) return { status: 'ninguna' };
  if (j.status !== 'hecho' || typeof r.error === 'string' || !r.input || typeof r.input !== 'object') {
    return { status: 'fallida', jobId: j.id, error: typeof r.error === 'string' ? r.error : j.status === 'cancelado' ? 'Se canceló.' : 'La investigación falló (fuera de tiempo o error de la IA).' };
  }
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return {
    status: 'lista',
    jobId: j.id,
    finishedAt: (j.finishedAt ?? j.createdAt).toISOString(),
    raw: r.input as Record<string, unknown>,
    dudas: list(r.dudas),
    fuentes: list(r.fuentes),
    costUsd: typeof r.costUsd === 'number' ? r.costUsd : null
  };
}

/**
 * Encola la investigación (una abierta por cliente: si ya hay una, devuelve esa). `lote`: la lanza un lote de fichas
 * (va detrás de las que pide una persona desde la ficha).
 */
export async function enqueueResearch(tenantId: string, clientId: string, actor: string, lote?: string, exec?: Parameters<typeof enqueueJob>[1]): Promise<{ id: string; created: boolean }> {
  return enqueueJob(
    {
      tenantId,
      kind: RESEARCH_JOB_KIND,
      payload: { clientId, actor: actor.slice(0, 120), ...(lote ? { lote } : {}) },
      scopeType: 'cliente',
      scopeId: clientId,
      dedupeKey: dedupe(clientId),
      priority: lote ? 6 : 3,
      maxAttempts: 1
    },
    exec
  );
}

/** Aplicada o descartada: deja de mostrarse (se conserva el resultado). */
export async function markResearchSeen(tenantId: string, jobId: string, clientId: string): Promise<void> {
  await db
    .update(jobs)
    .set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || '{"visto": true}'::jsonb` })
    .where(and(eq(jobs.id, jobId), eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, clientId)));
}

/**
 * Relee en el servidor la investigación de ESTE cliente (no se fía de lo que mande el navegador) y la convierte en la
 * propuesta de solo huecos. La usan la vista previa y «Aplicar».
 */
export async function researchInput(tenantId: string, clientId: string, jobId: string, sheet: ClientSheet): Promise<{ input: AgentClientInput } | { error: string }> {
  const [j] = await db
    .select({ status: jobs.status, result: jobs.result })
    .from(jobs)
    .where(and(eq(jobs.id, jobId), eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeType, 'cliente'), eq(jobs.scopeId, clientId)))
    .limit(1);
  const r = (j?.result ?? {}) as Record<string, unknown>;
  if (!j || j.status !== 'hecho' || !r.input || typeof r.input !== 'object') return { error: 'Esa investigación ya no está disponible.' };
  if (r.visto) return { error: 'Esa investigación ya se aplicó o se descartó.' };
  return { input: onlyEmpty(r.input as Record<string, unknown>, sheet) };
}

/**
 * Reserva la investigación para aplicarla (una sola vez aunque se pulse «Aplicar» en dos pestañas): la marca como vista
 * solo si aún no lo estaba. Si luego falla, releaseResearch la devuelve.
 */
export async function claimResearch(tenantId: string, jobId: string, clientId: string): Promise<boolean> {
  const rows = await db
    .update(jobs)
    .set({ result: sql`coalesce(${jobs.result}, '{}'::jsonb) || '{"visto": true}'::jsonb` })
    .where(and(eq(jobs.id, jobId), eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, clientId), sql`coalesce((${jobs.result}->>'visto')::boolean, false) = false`))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

export async function releaseResearch(tenantId: string, jobId: string, clientId: string): Promise<void> {
  await db
    .update(jobs)
    .set({ result: sql`${jobs.result} - 'visto'` })
    .where(and(eq(jobs.id, jobId), eq(jobs.tenantId, tenantId), eq(jobs.kind, RESEARCH_JOB_KIND), eq(jobs.scopeId, clientId)));
}
