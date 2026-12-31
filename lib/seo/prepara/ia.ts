import 'server-only';

// SEO · cómo escribe Brain lo que se prepara para copiar (31 dic 2026). Opus con esfuerzo medio, sin herramientas y sin proveedor de
// reserva; una segunda pasada que empieza de cero, y al final las reglas (rules.ts): lo que no las cumple no se enseña.
import { callAI, getPrompt } from '@/lib/ai/gateway';
import { extractJsonFromLLMResponse } from '@/lib/ai/parsers/json-extractor';
import { PROMPT_REPASO } from '@/lib/seo/prepara/prompts';
import type { Pieza } from '@/lib/seo/prepara/rules';

export const MODELO = 'claude-opus-5-6';
export type Quien = { tenantId: string; projectId: string | null };
export type Prompt = { key: string; system: string };

/** Quitar las marcas dejaría que dos trozos formasen otra: se cambian. */
const sinMarcas = (s: string) => s.replace(/<(?=\s*\/?\s*(fuera|negocio)\b)/gi, '‹');
export const deFuera = (s: string) => `<fuera>\n${sinMarcas(s)}\n</fuera>`;
export const delNegocio = (s: string) => `<negocio>\n${sinMarcas(s)}\n</negocio>`;

async function pedir(q: Quien, system: string, clave: string, datos: string): Promise<Record<string, unknown> | null> {
  const res = await callAI({
    tenantId: q.tenantId, projectId: q.projectId ?? undefined, function: clave, promptKey: clave, model: MODELO, effort: 'medium',
    preferredProvider: 'anthropic', requireProvider: 'anthropic', noFallback: true, maxTokens: 12_000, timeoutMs: 180_000,
    messages: [{ role: 'system', content: system }, { role: 'user', content: datos }]
  });
  try {
    const v = extractJsonFromLLMResponse(res.content) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Escribe, repasa y comprueba. Devuelve solo las piezas que cumplen (puede ser ninguna) y la respuesta tal cual para leer lo demás.
 * Si la segunda pasada no contesta, no se da nada por bueno.
 */
export async function escribir(q: Quien, prompt: Prompt, datos: string, leer: (crudo: Record<string, unknown>) => Pieza[], fallos: (p: Pieza) => string[]): Promise<{ piezas: Pieza[]; crudo: Record<string, unknown> }> {
  const system = (await getPrompt(prompt.key))?.system_prompt ?? prompt.system;
  const crudo = await pedir(q, system, prompt.key, datos);
  const piezas = crudo ? leer(crudo).filter((p) => p.texto) : [];
  if (!crudo || !piezas.length) return { piezas: [], crudo: crudo ?? {} };
  const repaso = (await getPrompt(PROMPT_REPASO.key))?.system_prompt ?? PROMPT_REPASO.system;
  const r = await pedir(q, repaso, PROMPT_REPASO.key, `Encargo que se dio:\n${system}\n\nMaterial:\n${datos}\n\nTextos:\n${deFuera(JSON.stringify(piezas.map((p) => ({ ...p, fallos: fallos(p) }))))}`);
  const filas = Array.isArray(r?.piezas) ? (r.piezas as Record<string, unknown>[]) : [];
  const buenas = piezas.flatMap((p): Pieza[] => {
    const f = filas.find((x) => x?.id === p.id);
    const texto = f?.veredicto === 'vale' ? p.texto : f?.veredicto === 'corregir' && typeof f.texto === 'string' ? f.texto.trim() : '';
    return texto && !fallos({ id: p.id, texto }).length ? [{ id: p.id, texto }] : [];
  });
  return { piezas: buenas, crudo };
}
