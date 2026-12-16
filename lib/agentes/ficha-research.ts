import 'server-only';

// Agentes · «Investigar en internet» para la ficha del cliente (11 dic 2026, docs/DISENO-INVESTIGAR-FICHA.md).
// Un trabajo en cola (tarda 1-3 min): lee la ficha actual (núcleo), y el motor de agentes investiga con búsqueda web, lectura
// de webs y la ficha de Google (DataForSEO, capacidad businessSource del núcleo). Devuelve un JSON con las claves de la
// propuesta de ficha; NO guarda nada en la ficha: Operaciones lo pasa por su validación y una persona lo aplica.
// La «habilidad» (cómo investigar) es el prompt agt_ficha_investigar (IA → Prompts) o, sin él, el texto de ficha-skill.ts.
import { getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { businessSource, registerTools, type AgentTool } from '@/lib/core/capabilities';
import { ASSET_KIND_LABEL, type AssetKind } from '@/lib/core/client-rules';
import { getClientSheet, type ClientSheet } from '@/lib/core/clients';
import { registerJobKind } from '@/lib/core/jobs';
import { reportError } from '@/lib/core/errors';
import { isConnected } from '@/lib/agentes/integrations';
import { runAgent } from '@/lib/agentes/engine';
import { FICHA_SKILL_KEY, FICHA_SKILL_SYSTEM } from '@/lib/agentes/ficha-skill';
import { db } from '@/lib/db/drizzle';
import { aiJobs, type AgtAgent } from '@/lib/db/schema';

/** Tipo de trabajo (Operaciones lo encola por este nombre, sin importar este archivo). */
export const FICHA_RESEARCH_JOB = 'agt.ficha_investigar';
const AGENT_KEY = 'ficha_investigar';
const GOOGLE_TOOL = 'ficha_google_negocio';
/** Tope de consultas de ficha de Google por investigación (~0,005 $ cada una). */
const MAX_GOOGLE_LOOKUPS = 6;

const PROFILE_FIELDS: [keyof ClientSheet['client'], string][] = [
  ['sector', 'Sector'],
  ['summary', 'Resumen'],
  ['business', 'Negocio'],
  ['offerings', 'Qué vende u ofrece'],
  ['audience', 'Público'],
  ['area', 'Zona'],
  ['businessType', 'Tipo de negocio'],
  ['valueProposition', 'Propuesta de valor'],
  ['brandTone', 'Tono y marca'],
  ['goals', 'Objetivos'],
  ['strategy', 'Estrategia'],
  ['notes', 'Notas'],
  ['legalName', 'Razón social'],
  ['taxId', 'CIF'],
  ['fiscalAddress', 'Dirección fiscal']
];

/** La ficha actual para la IA: lo que tiene y lo que falta. Sin contactos, contrato ni memoria (no hacen falta). */
export function researchBrief(sheet: ClientSheet, today: string): string {
  const c = sheet.client;
  const val = (k: keyof ClientSheet['client']) => {
    const v = c[k];
    return typeof v === 'string' ? v.trim() : '';
  };
  const filled = PROFILE_FIELDS.filter(([k]) => val(k)).map(([k, l]) => `- ${l}: ${val(k).slice(0, 600)}`);
  const empty = PROFILE_FIELDS.filter(([k]) => !val(k)).map(([, l]) => l);
  return [
    `Hoy es ${today}. Investiga a este cliente de la agencia y propone cómo completar su ficha.`,
    `Nombre en la ficha: ${c.name}`,
    c.aliases.length ? `Otros nombres: ${c.aliases.join(', ')}` : '',
    filled.length ? `Ya tiene (NO lo propongas otra vez):\n${filled.join('\n')}` : 'Los textos de la ficha están vacíos.',
    empty.length ? `Le falta: ${empty.join(', ')}.` : '',
    sheet.locations.length ? `Locales ya puestos:\n${sheet.locations.map((l) => `- ${[l.name, l.address, l.postalCode, l.city].filter(Boolean).join(', ')}`).join('\n')}` : 'Locales: ninguno.',
    sheet.assets.length
      ? `Webs y cuentas ya puestas:\n${sheet.assets.map((a) => `- ${ASSET_KIND_LABEL[a.kind as AssetKind] ?? a.kind}${a.label ? ` «${a.label}»` : ''}${a.value ? `: ${a.value}` : ''}`).join('\n')}`
      : 'Webs y cuentas: ninguna.'
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Agente efímero (no está en el organigrama: es una habilidad, no un agente nuevo). Su gasto queda en ai_jobs como agt_ficha_investigar. */
function researchAgent(tenantId: string, instructions: string): AgtAgent {
  const now = new Date();
  return {
    id: '00000000-0000-0000-0000-000000000000',
    tenantId,
    key: AGENT_KEY,
    name: 'Investigador de fichas',
    kind: 'subagente',
    role: 'Investiga en internet a un cliente de la agencia y propone cómo rellenar su ficha.',
    instructions,
    tools: ['web_search', 'web_fetch', GOOGLE_TOOL, DELIVER_TOOL],
    model: null,
    voice: null,
    monthlyBudgetUsd: null,
    departmentKey: null,
    active: true,
    createdAt: now,
    updatedAt: now
  };
}

/**
 * Lo que devolvió la ficha de Google, anotado por el CÓDIGO (no lo que la IA diga que vio). Operaciones lo usa para
 * comprobar la identidad del cliente antes de rellenar nada solo (lote de fichas, 16 dic 2026).
 */
export type GoogleEvidence = { busqueda: string; titulo: string; dominio: string | null; cid: string | null; direccion: string | null; telefono: string | null; categoria: string | null };

/** Evidencia de una consulta (pura): textos recortados y solo un dominio con forma de dominio y un cid numérico. */
export function googleEvidence(q: string, i: { title?: string | null; domain?: string | null; cid?: string | number | null; address?: string | null; phone?: string | null; category?: string | null }): GoogleEvidence {
  const t = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const dom = t(i.domain, 200).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#:\s]/)[0];
  const cid = String(i.cid ?? '').trim();
  return {
    busqueda: t(q, 200),
    titulo: t(i.title, 255),
    dominio: /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(dom) ? dom : null,
    cid: /^\d{1,30}$/.test(cid) ? cid : null,
    direccion: t(i.address, 500) || null,
    telefono: t(i.phone, 40) || null,
    categoria: t(i.category, 120) || null
  };
}

// Herramienta: la ficha de Google de un negocio (DataForSEO). Solo para el investigador (no se da a otros agentes).
const lookups = new Map<string, number>();
const seen = new Map<string, GoogleEvidence[]>();
const GOOGLE_TOOL_DEF: AgentTool = {
  name: GOOGLE_TOOL,
  module: 'agentes',
  title: 'Ficha de Google de un negocio',
  description:
    'Datos de la ficha de Google (Business Profile) de un negocio: nombre, categoría, dirección, teléfono, web, horario, valoración y enlace de Maps. Busca por «nombre del negocio + población» (p. ej. «DYM Sitges») o por el dominio de su web. Una consulta por local.',
  risk: 'lectura',
  // Trae texto de fuera (la ficha la escribe cualquiera): tras usarla, nada se ejecuta solo.
  external: true,
  inputSchema: {
    type: 'object',
    properties: { busqueda: { type: 'string', description: 'Nombre del negocio y población, o su dominio' } },
    required: ['busqueda']
  },
  available: async (tenantId) => Boolean(businessSource()) && (await isConnected(tenantId, 'dataforseo')),
  run: async (ctx, input) => {
    const q = String(input.busqueda ?? '').trim().slice(0, 200);
    if (!q) return { ok: false, content: 'Falta la búsqueda (nombre y población).' };
    const key = ctx.conversationId ?? ctx.tenantId;
    const n = lookups.get(key) ?? 0;
    if (n >= MAX_GOOGLE_LOOKUPS) return { ok: false, content: `Ya has hecho ${MAX_GOOGLE_LOOKUPS} consultas de ficha en esta investigación: sigue con lo que tienes.` };
    lookups.set(key, n + 1);
    const src = businessSource();
    if (!src) return { ok: false, content: 'La consulta de fichas de Google no está disponible.' };
    const r = await src.info(ctx.tenantId, { keyword: q, location: 'Spain', language: 'es' });
    // El gasto de DataForSEO cuenta como el del investigador (vigía de IA y presupuesto), igual que las demás herramientas.
    if (r.costUsd > 0)
      await db
        .insert(aiJobs)
        .values({ tenantId: ctx.tenantId, function: `agt_${ctx.agentKey}`.slice(0, 50), status: 'completed', provider: 'dataforseo', model: GOOGLE_TOOL, input: { tool: GOOGLE_TOOL }, estimatedCost: r.costUsd.toFixed(6), completedAt: new Date() })
        .catch(() => undefined);
    const i = r.info;
    if (!i) return { ok: true, content: `Sin ficha de Google para «${q}». Prueba con otro nombre o la población.` };
    seen.set(key, [...(seen.get(key) ?? []), googleEvidence(q, i)].slice(0, MAX_GOOGLE_LOOKUPS));
    const maps = i.cid ? `https://www.google.com/maps?cid=${i.cid}` : null;
    const hours = i.hours ? Object.entries(i.hours).map(([d, h]) => `${d}: ${h || 'cerrado'}`).join('; ') : null;
    return {
      ok: true,
      content: [
        `Ficha de Google: ${i.title}`,
        i.category ? `Categoría: ${i.category}${i.additionalCategories.length ? ` (también ${i.additionalCategories.join(', ')})` : ''}` : '',
        i.address ? `Dirección: ${i.address}` : 'Sin dirección visible (zona de servicio)',
        i.phone ? `Teléfono: ${i.phone}` : '',
        i.domain ? `Web: ${i.domain}` : '',
        hours ? `Horario: ${hours}` : '',
        i.rating != null ? `Valoración: ${i.rating} (${i.votes ?? 0} reseñas)` : '',
        i.status && i.status !== 'abierta' ? `Estado: ${i.status}` : '',
        maps ? `Enlace de Maps: ${maps}` : ''
      ]
        .filter(Boolean)
        .join('\n')
    };
  }
};

/** `lote`: id del lote de fichas que la lanzó (Operaciones, «Completar fichas desde internet»); solo para seguirlo. */
export type FichaResearchPayload = { clientId: string; actor: string; lote?: string };

/**
 * Lo que se pide además de la propuesta (16 dic 2026): con qué web y ficha de Google se ha identificado al cliente y de
 * dónde sale cada dato. Va en código (no en el prompt editable) para que el lote pueda comprobarlo siempre.
 */
export const EVIDENCE_RULES = [
  'Además de las claves de la ficha, entrega:',
  '- «identidad»: {"confirmada": true|false, "web_oficial": "https://… (la web del propio negocio, no un directorio)", "motivo": "cómo lo has comprobado"}. «confirmada» = true SOLO si la web y la ficha de Google (o la web que ya tiene la ficha) son sin duda del mismo negocio; si hay homónimos o dudas, false.',
  '- «procedencia»: un objeto {clave: URL} con la página exacta de la que sale cada dato que propones (p. ej. {"cif": "https://…/aviso-legal", "locales": "https://www.google.com/maps?cid=…"}). Lo que no tenga procedencia no se usará.',
  '«productos_servicios» es lo que VENDE el cliente a sus propios clientes. Los servicios que el cliente contrata a la agencia no se investigan ni se deducen de su web.'
].join('\n');

/** Claves que la investigación puede proponer. Todo lo demás (nombre, estado, contactos, servicios, nivel, contrato, quitar…) se descarta. */
export const RESEARCH_KEYS = [
  'sector',
  'alias',
  'descripcion',
  'negocio',
  'productos_servicios',
  'publico',
  'zona',
  'tipo_negocio',
  'propuesta_valor',
  'tono_marca',
  'objetivos',
  'notas',
  'razon_social',
  'cif',
  'direccion_fiscal',
  'locales',
  'activos'
] as const;
// business_profile: el enlace de Maps; Operaciones lo guarda como «Otro» (la «Ficha de Google» es el id de Business Profile).
const ASSET_TYPES = new Set(['web', 'tienda', 'business_profile', 'instagram', 'meta', 'tiktok', 'linkedin', 'youtube', 'otro']);

/** Texto de una web que intenta dar órdenes a una IA (se descarta: la ficha la leen otros agentes). */
export function looksLikeInstruction(s: string): boolean {
  return /\b(ignora|ignore|olvida|disregard)\b[^.]{0,40}\b(instrucciones|instructions|anteriores|previous)\b|\b(eres|you are) (un|una|an?) (asistente|ia|ai|modelo|agente|assistant)\b|\b(system prompt|prompt del sistema)\b|<\/?(system|instructions?)>/i.test(s);
}

export type ResearchIdentity = { confirmada: boolean; web_oficial: string; motivo: string };

/** Se queda solo con lo permitido y con forma válida (lo que viene de la IA no se da por bueno). */
export function sanitizeResearch(raw: unknown): {
  input: Record<string, unknown>;
  dudas: string[];
  fuentes: string[];
  identidad: ResearchIdentity | null;
  procedencia: Record<string, string>;
} {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const input: Record<string, unknown> = {};
  for (const k of RESEARCH_KEYS) {
    const v = o[k];
    if (k === 'alias') {
      const list = Array.isArray(v) ? v.map((x) => str(x, 120)).filter(Boolean).slice(0, 10) : [];
      if (list.length) input.alias = list;
    } else if (k === 'locales') {
      const list = (Array.isArray(v) ? v : []).slice(0, 10).flatMap((l) => {
        if (!l || typeof l !== 'object') return [];
        const x = l as Record<string, unknown>;
        const item = {
          nombre: str(x.nombre, 255),
          direccion: str(x.direccion, 500),
          codigo_postal: str(x.codigo_postal, 20),
          ciudad: str(x.ciudad, 120),
          provincia: str(x.provincia, 120),
          pais: str(x.pais, 80),
          telefono: str(x.telefono, 40),
          horario: str(x.horario, 1000),
          principal: x.principal === true
        };
        return item.nombre || item.direccion ? [item] : [];
      });
      if (list.length) input.locales = list;
    } else if (k === 'activos') {
      const list = (Array.isArray(v) ? v : []).slice(0, 15).flatMap((a) => {
        if (!a || typeof a !== 'object') return [];
        const x = a as Record<string, unknown>;
        const tipo = str(x.tipo, 30);
        const url = str(x.url, 500);
        // Solo enlaces web públicos (nada de javascript:, data:, correos…).
        if (!ASSET_TYPES.has(tipo) || !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url)) return [];
        return [{ tipo, url, nombre: str(x.nombre, 255), nota: str(x.nota, 1000), principal: x.principal === true }];
      });
      if (list.length) input.activos = list;
    } else {
      // Textos cortos (lo que entra en la ficha lo leen después otros agentes): sin aspecto de órdenes a una IA.
      const s = str(v, k === 'notas' ? 1500 : 1200);
      if (s && !looksLikeInstruction(s)) input[k] = s;
    }
  }
  const list = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => str(x, 400)).filter(Boolean).slice(0, n) : []);
  const webUrl = (v: unknown) => {
    const u = str(v, 500);
    return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u) ? u : '';
  };
  // Identidad: solo un «true» literal cuenta como confirmada (un «sí», «probablemente»… no).
  const id = o.identidad && typeof o.identidad === 'object' && !Array.isArray(o.identidad) ? (o.identidad as Record<string, unknown>) : null;
  const identidad: ResearchIdentity | null = id ? { confirmada: id.confirmada === true, web_oficial: webUrl(id.web_oficial), motivo: str(id.motivo, 400) } : null;
  // Procedencia: solo claves de la ficha y una URL web por clave.
  const procedencia: Record<string, string> = {};
  const pr = o.procedencia && typeof o.procedencia === 'object' && !Array.isArray(o.procedencia) ? (o.procedencia as Record<string, unknown>) : {};
  for (const k of RESEARCH_KEYS) {
    const u = webUrl(pr[k]);
    if (u) procedencia[k] = u;
  }
  return { input, dudas: list(o.dudas, 10), fuentes: list(o.fuentes, 20), identidad, procedencia };
}

/** El trabajo. Devuelve { input, dudas, fuentes, costUsd } o { error }. */
export async function runFichaResearch(tenantId: string, p: FichaResearchPayload, jobId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const sheet = await getClientSheet(tenantId, p.clientId);
  if (!sheet) return { error: 'La ficha no existe.' };
  const prompt = await getPrompt(FICHA_SKILL_KEY).catch(() => null);
  const instructions = prompt?.system_prompt?.trim() || FICHA_SKILL_SYSTEM;
  const today = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  lookups.delete(jobId);
  delivered.delete(jobId);
  seen.delete(jobId);
  let run: Awaited<ReturnType<typeof runAgent>>;
  let google: GoogleEvidence[] = [];
  try {
    run = await runAgent({
      tenantId,
      agent: researchAgent(tenantId, instructions),
      // conversationId = el trabajo: así el tope de consultas de ficha es por investigación.
      ctx: { tenantId, agentKey: AGENT_KEY, channel: 'job', conversationId: jobId, actor: { name: p.actor.slice(0, 120), isOwner: false, clickupUserId: null } },
      userText: researchBrief(sheet, today),
      extraSystem: `Al terminar, entrega el objeto descrito en tus instrucciones llamando UNA vez a la herramienta ${DELIVER_TOOL} (argumento «propuesta»), no como texto. Aquí no se escribe un informe.\n\n${EVIDENCE_RULES}`,
      maxTokens: 12_000,
      // Pocas vueltas: cada una puede hacer varias búsquedas y lecturas (topes del motor por petición).
      maxIterations: 8
    });
  } finally {
    lookups.delete(jobId);
    google = seen.get(jobId) ?? [];
    seen.delete(jobId);
  }
  const handed = delivered.get(jobId);
  delivered.delete(jobId);
  // Páginas que el motor leyó de verdad (no las que la IA dice haber leído): el lote solo acepta procedencia de estas.
  const leidas = run.fetchedUrls ?? [];
  if (handed && typeof handed === 'object') {
    const { input, dudas, fuentes, identidad, procedencia } = sanitizeResearch(handed);
    return { input, dudas, fuentes, identidad, procedencia, google, leidas, costUsd: run.costUsd, searches: run.toolCalls.length };
  }
  if (signal?.aborted) return { error: 'La investigación tardó demasiado.', costUsd: run.costUsd };
  if (run.error && !run.text.trim().startsWith('{')) return { error: run.text.slice(0, 300) || 'La IA falló.', costUsd: run.costUsd };
  let raw: unknown;
  try {
    raw = extractJsonFromLLMResponse(run.text);
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') {
    reportError({ message: 'La investigación de la ficha no devolvió un JSON válido', source: 'agentes', area: 'investigar ficha', tenantId, severity: 'aviso', context: { clientId: p.clientId, texto: run.text.slice(0, 500) } });
    return { error: 'La IA no devolvió una propuesta válida. Prueba otra vez.', costUsd: run.costUsd };
  }
  const { input, dudas, fuentes, identidad, procedencia } = sanitizeResearch(raw);
  return { input, dudas, fuentes, identidad, procedencia, google, leidas, costUsd: run.costUsd, searches: run.toolCalls.length };
}

// Herramienta de entrega (11 dic 2026, primera prueba real): el JSON escrito como respuesta final pasaba por el retoque
// de texto del canal «job» (pensado para informes) y llegaba roto. Entregado como argumento de una herramienta llega
// como datos, sin retoques ni cortes de texto.
const delivered = new Map<string, unknown>();
const DELIVER_TOOL = 'ficha_entregar';
const DELIVER_TOOL_DEF: AgentTool = {
  name: DELIVER_TOOL,
  module: 'agentes',
  title: 'Entregar la propuesta de la ficha',
  description:
    'Entrega el resultado de la investigación (las claves descritas en tus instrucciones: sector, descripcion, negocio, ..., locales, activos, dudas, fuentes). Llámala UNA vez al terminar; después responde solo «Entregado».',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: { propuesta: { type: 'object', description: 'El objeto con las claves de la ficha' } }, required: ['propuesta'] },
  // Solo tiene sentido dentro de una investigación (el agente efímero la lleva en su lista; otros no la ven útil).
  run: async (ctx, input) => {
    const key = ctx.conversationId;
    if (!key || ctx.agentKey !== AGENT_KEY) return { ok: false, content: 'Solo se usa dentro de una investigación de ficha.' };
    const p = input.propuesta && typeof input.propuesta === 'object' ? input.propuesta : input;
    delivered.set(key, p);
    return { ok: true, content: 'Recibido. Responde solo «Entregado».' };
  }
};

let registered = false;
export function registerFichaResearch(): void {
  if (registered) return;
  registered = true;
  registerTools([GOOGLE_TOOL_DEF, DELIVER_TOOL_DEF]);
  registerJobKind({
    kind: FICHA_RESEARCH_JOB,
    // Hasta 8 vueltas con la IA (120 s cada una como mucho); un solo intento (reintentar cobraría dos veces).
    timeoutS: 900,
    maxConcurrent: 1,
    maxAttempts: 1,
    run: async (ctx, payload) => runFichaResearch(ctx.tenantId, payload as unknown as FichaResearchPayload, ctx.job.id, ctx.signal)
  });
}
