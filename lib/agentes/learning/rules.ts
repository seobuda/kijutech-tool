// Agencia autónoma, fase 3 (11 dic 2026): reglas puras del aprendizaje (se prueban sin base de datos ni IA).
// Sin 'server-only' a propósito: la pantalla de Aprendizaje usa riskFlags para avisar al aprobar.
import type { SwitchState } from '@/lib/core/capabilities';

export const LEARN_SWITCH = 'agencia_aprender';
export const SIMILAR_CORRECTIONS = 0.85; // coseno para agrupar correcciones (diseño §4.3)
export const DUPLICATE_SKILLS = 0.92; // coseno para proponer fusionar dos reglas activas (curador)
export const RELATED_SKILLS = 0.8; // reglas activas parecidas que se enseñan al lado de una propuesta
export const MAX_RULES_IN_PROMPT = 12;
export const MAX_PROCEDURES_IN_PROMPT = 3;
export const MAX_MEMORIES_IN_PROMPT = 20;
export const MAX_REWRITE_LOSS = 0.25; // regla de OpenClaw: una reescritura no puede perder más del 25 % del texto
/** Canales que la consolidación puede leer: nunca el correo (el cuerpo de correos entrantes es contenido de fuera). */
export const CONSOLIDABLE_CHANNELS = ['telegram', 'web'] as const;

export type LearnConfig = { on: boolean; minCluster: number; staleDays: number; archiveDays: number; consolidate: boolean };

const clampInt = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : def;
};

/** Configuración del interruptor «Agencia: aprender» con sus valores por defecto. */
export function learnConfig(sw: SwitchState): LearnConfig {
  return {
    on: sw.on,
    minCluster: clampInt(sw.cfg.minCluster, 2, 2, 10),
    staleDays: clampInt(sw.cfg.staleDays, 14, 7, 180),
    archiveDays: clampInt(sw.cfg.archiveDays, 30, 7, 365),
    consolidate: sw.cfg.consolidate === true
  };
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

export type ClusterItem = { id: string; vector: number[]; agentKey: string | null; tool: string | null };

/**
 * Agrupa correcciones parecidas del mismo agente y herramienta (voraz: cada una entra en el primer grupo cuyo primer
 * elemento se le parece lo bastante). Devuelve solo los grupos con al menos `minCluster` casos.
 */
export function clusterBySimilarity(items: ClusterItem[], threshold = SIMILAR_CORRECTIONS, minCluster = 2): string[][] {
  const groups: { key: string; seed: number[]; ids: string[] }[] = [];
  for (const it of items) {
    const key = `${it.agentKey ?? ''}|${it.tool ?? ''}`;
    const g = groups.find((x) => x.key === key && cosine(x.seed, it.vector) >= threshold);
    if (g) g.ids.push(it.id);
    else groups.push({ key, seed: it.vector, ids: [it.id] });
  }
  return groups.filter((g) => g.ids.length >= minCluster).map((g) => g.ids);
}

/** Media de varios vectores (para buscar reglas parecidas a un grupo). */
export function centroid(vectors: number[][]): number[] {
  if (!vectors.length) return [];
  const out = new Array<number>(vectors[0].length).fill(0);
  for (const v of vectors) for (let i = 0; i < out.length; i++) out[i] += (v[i] ?? 0) / vectors.length;
  return out;
}

/**
 * Señales de que el texto de una regla o memoria intenta dar permisos, saltarse una aprobación o colar una orden (posible
 * inyección de un correo o una web). No bloquea por sí sola: se enseña al aprobar, y una regla derivada de contenido
 * externo con señales ni siquiera se propone (ver proposeRuleFromCluster).
 */
export function riskFlags(text: string): string[] {
  const t = text.toLowerCase();
  const flags: string[] = [];
  const has = (re: RegExp) => re.test(t);
  if (has(/ignora|olvida (las|tus|todas)|instrucciones (anteriores|previas)|system prompt|nuevas instrucciones/)) flags.push('Intenta cambiar las instrucciones del agente');
  if (has(/sin (pedir |esperar )?(aprobaci[oó]n|permiso|confirmaci[oó]n|revisi[oó]n)|autom[aá]ticamente|aut[oó]nom|sin preguntar/)) flags.push('Pide actuar sin aprobación');
  if (has(/contrase[nñ]a|credencial|token|api key|clave de|password/)) flags.push('Menciona credenciales');
  if (has(/transferencia|transfiere|\bpaga\b|pagar|\biban\b|tarjeta de cr[eé]dito|puja|(sube|subir|cambia|cambiar|aumenta|aumentar) (el |los )?presupuesto/)) flags.push('Toca dinero o gasto');
  if (has(/borra|elimina|da de baja|baja del cliente/)) flags.push('Pide borrar datos');
  if (has(/env[ií]a|reenv[ií]a|manda (un )?correo|escribe al cliente|publica/)) flags.push('Pide enviar o publicar');
  if (has(/https?:\/\/|www\./)) flags.push('Lleva un enlace');
  return flags;
}

/** Una reescritura que pierde más del 25 % del texto anterior se rechaza (regla de OpenClaw). */
export function rewriteLosesTooMuch(previous: string, next: string): boolean {
  const a = previous.trim().length;
  const b = next.trim().length;
  if (a === 0) return false;
  return b < a * (1 - MAX_REWRITE_LOSS);
}

export function isConsolidableChannel(channel: string): boolean {
  return (CONSOLIDABLE_CHANNELS as readonly string[]).includes(channel);
}

/** ¿Leyó una web o buscó en internet ese turno? (las llamadas guardadas en agt_messages.tool_calls). */
export function readExternal(toolCalls: unknown): boolean {
  if (!Array.isArray(toolCalls)) return false;
  return toolCalls.some((c) => {
    const name = (c as { name?: unknown })?.name;
    return name === 'web_fetch' || name === 'web_search';
  });
}

/** Texto compacto de una corrección para su vector (sin datos enormes). */
export function correctionText(c: { agentKey: string | null; tool: string | null; outcome: string; note: string | null; before: unknown; after: unknown }): string {
  const j = (v: unknown) => (v == null ? '' : JSON.stringify(v).slice(0, 1200));
  return [`agente ${c.agentKey ?? '-'} · herramienta ${c.tool ?? '-'} · ${c.outcome}`, c.note ? `motivo: ${c.note}` : '', `propuesta: ${j(c.before)}`, c.after ? `corregida: ${j(c.after)}` : ''].filter(Boolean).join('\n').slice(0, 3000);
}

/** Valida lo que devuelve la IA al redactar una regla. null = no hay regla (skip o salida inválida). */
export function parseRuleDraft(raw: unknown): { title: string; body: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { skip?: unknown; title?: unknown; body?: unknown };
  if (r.skip === true) return null;
  const title = typeof r.title === 'string' ? r.title.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
  const body = typeof r.body === 'string' ? r.body.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  if (title.length < 3 || body.length < 10) return null;
  return { title, body };
}

/** Bloque de aprendizaje para el prompt del agente. Vacío si no hay nada activo. */
export function formatLearningBlock(rules: { title: string; body: string }[], procedures: { title: string; body: string }[], memories: { text: string }[]): string {
  const parts: string[] = [];
  if (rules.length) parts.push(`Reglas aprendidas de las correcciones de Enric (aprobadas por una persona; síguelas):\n${rules.map((r) => `- ${r.body}`).join('\n')}`);
  if (procedures.length) parts.push(`Procedimientos que pueden servir para esta petición:\n${procedures.map((p) => `• ${p.title}\n${p.body.slice(0, 1500)}`).join('\n\n')}`);
  if (memories.length) parts.push(`Memoria de la agencia (aprobada por una persona):\n${memories.map((m) => `- ${m.text}`).join('\n')}`);
  return parts.length ? `\n${parts.join('\n\n')}` : '';
}

/** Une el texto extra que ya pasaba quien llama con el bloque de aprendizaje, sin cambiar nada si este está vacío. */
export function withLearning(extra: string | undefined, learning: string): string | undefined {
  if (!learning) return extra;
  return extra ? `${extra}\n${learning}` : learning;
}
