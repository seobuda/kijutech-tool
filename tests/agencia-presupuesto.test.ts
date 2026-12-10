// Agencia autónoma, G4: tope DURO de gasto de IA (11 dic 2026; docs/DISENO-AGENCIA-AUTONOMA.md «Auditoría»).
// 1. Barrera estática: ningún archivo llama a un proveedor de IA sin pasar por assertBudget (lista cerrada de excepciones,
//    cada una con su motivo).
// 2. Reglas puras: coste NULL estimado (nunca cero), veredicto del tope, topes por defecto.
// 3. Apagado = idéntico (siempre deja pasar, aunque el gasto sea enorme) y encendido corta callAI sin crear el trabajo
//    ni usar la IA de reserva, y el motor de agentes responde sin llamar a la IA. Cuenta de prueba propia que se borra.
//    Sin IA real: en el tope no se llega a llamar a ningún proveedor.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { aiJobs, tenants, type AgtAgent } from '@/lib/db/schema';
import { setSwitchReader } from '@/lib/core/capabilities';
import {
  _resetBudgetCache,
  AIBudgetError,
  assertBudget,
  BUDGET_DEFAULTS,
  budgetVerdict,
  capsFromCfg,
  checkBudget,
  estimateJobUsd,
  getSpend,
  isBudgetError,
  UNPRICED_CALL_USD
} from '@/lib/ai/budget';
import { callAI } from '@/lib/ai/gateway';
import { runAgent } from '@/lib/agentes/engine';
import { AUTOMATIONS, OWNER_ONLY_AUTOMATIONS } from '@/lib/operaciones/automations';

const ROOT = path.resolve(__dirname, '..');

// --- 1. Barrera estática ------------------------------------------------------------------------------------------------

/** Lo que cuenta como «llamar a un proveedor de IA». */
const PROVIDER_CALL = [
  /api\.anthropic\.com/,
  /api\.openai\.com/,
  /generativelanguage\.googleapis\.com/,
  /api\.voyageai\.com/,
  /api\.deepseek\.com/,
  /from '@anthropic-ai\/sdk'/,
  /from 'openai'/,
  /\.sendMessage\(/,
  /\bembedTexts\(/,
  /\bembedKeywords\(/
];

/**
 * Excepciones: archivos que tocan un proveedor sin assertBudget, cada uno con su motivo. Añadir una aquí es una decisión
 * (CLAUDE.md: «una excepción nueva se añade con su motivo, nunca en silencio»).
 */
const EXEMPT: Record<string, string> = {
  'lib/ai/adapters/anthropic.ts': 'Adaptador: solo se llega por sendMessage, y la barrera exige el tope en quien lo llama.',
  'lib/ai/adapters/openai.ts': 'Adaptador: solo se llega por sendMessage, y la barrera exige el tope en quien lo llama.',
  'lib/ai/adapters/gemini.ts': 'Adaptador: solo se llega por sendMessage, y la barrera exige el tope en quien lo llama.',
  'lib/ai/adapters/deepseek.ts': 'Adaptador: solo se llega por sendMessage, y la barrera exige el tope en quien lo llama.',
  'lib/ai/clustering/layers/1-embeddings.ts': 'Capa baja de embeddings: solo se llega por embedTexts/embedKeywords, y la barrera exige el tope en cada archivo que las llama.',
  'lib/ai/actions.ts': 'Probar una clave nueva al guardarla (super_admin, «di solo: ok»): con el tope cortando hay que poder comprobar una clave.',
  'lib/operaciones/ai-watch.ts': 'Informe de costes de la API de administración de Anthropic: lee el gasto, no llama a ningún modelo.'
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(rel);
  }
  return out;
}

describe('G4 · barrera: toda llamada a un proveedor pasa por el tope', () => {
  const files = [...sourceFiles('lib'), ...sourceFiles('app'), ...sourceFiles('components'), 'instrumentation.ts'].filter((f) => fs.existsSync(path.join(ROOT, f)));
  const callers = files.filter((f) => {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    return PROVIDER_CALL.some((re) => re.test(src));
  });

  it('encuentra los puntos conocidos (la barrera no está ciega)', () => {
    for (const f of ['lib/ai/gateway.ts', 'lib/agentes/engine.ts', 'lib/agentes/voice.ts', 'lib/operaciones/transcribe.ts', 'lib/ai/clustering/pipeline.ts', 'lib/core/knowledge.ts', 'lib/seo/mapa/mapa.ts']) {
      expect(callers, f).toContain(f);
    }
  });

  it('cada archivo que llama a un proveedor llama a assertBudget (o es una excepción con motivo)', () => {
    const missing = callers.filter((f) => !EXEMPT[f] && !fs.readFileSync(path.join(ROOT, f), 'utf8').includes('assertBudget('));
    expect(missing, `Archivos que llaman a un proveedor de IA sin el tope duro (assertBudget de lib/ai/budget.ts): ${missing.join(', ')}`).toEqual([]);
  });

  it('las excepciones siguen existiendo y siguen tocando un proveedor (no quedan excepciones muertas)', () => {
    for (const f of Object.keys(EXEMPT)) {
      expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
      expect(callers, f).toContain(f);
    }
  });

  it('callAI comprueba el tope antes de crear el trabajo y fuera del try (sin IA de reserva)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'lib/ai/gateway.ts'), 'utf8');
    const body = src.slice(src.indexOf('export async function callAI('));
    const iBudget = body.indexOf('await assertBudget(tenantId)');
    expect(iBudget).toBeGreaterThan(0);
    expect(iBudget).toBeLessThan(body.indexOf('.insert(aiJobs)'));
    expect(iBudget).toBeLessThan(body.indexOf('try {'));
  });

  it('el motor de agentes comprueba el tope antes de crear el cliente de Anthropic', () => {
    const src = fs.readFileSync(path.join(ROOT, 'lib/agentes/engine.ts'), 'utf8');
    const run = src.slice(src.indexOf('export async function runAgent('), src.indexOf('export async function summarize('));
    expect(run.indexOf('assertBudget(tenantId)')).toBeGreaterThan(0);
    expect(run.indexOf('assertBudget(tenantId)')).toBeLessThan(run.indexOf('new Anthropic('));
    const sum = src.slice(src.indexOf('export async function summarize('));
    expect(sum.indexOf('assertBudget(tenantId)')).toBeGreaterThan(0);
    expect(sum.indexOf('assertBudget(tenantId)')).toBeLessThan(sum.indexOf('new Anthropic('));
  });
});

// --- 2. Reglas puras ----------------------------------------------------------------------------------------------------

describe('G4 · reglas puras', () => {
  it('el coste NULL nunca suma cero', () => {
    expect(estimateJobUsd({ estimatedCost: '0.120000', inputTokens: 1000, outputTokens: 1000, status: 'completed' })).toBeCloseTo(0.12);
    expect(estimateJobUsd({ estimatedCost: null, inputTokens: 1000, outputTokens: 1000, status: 'completed' })).toBeCloseTo(0.03);
    expect(estimateJobUsd({ estimatedCost: null, inputTokens: null, outputTokens: null, status: 'completed' })).toBe(UNPRICED_CALL_USD);
    expect(estimateJobUsd({ estimatedCost: null, inputTokens: 0, outputTokens: 0, status: 'failed' })).toBe(0);
    expect(estimateJobUsd({ estimatedCost: null, inputTokens: 200, outputTokens: 0, status: 'failed' })).toBeGreaterThan(0);
  });

  it('llegar al tope ya corta, primero el del día', () => {
    const caps = { dailyUsd: 8, monthlyUsd: 120 };
    expect(budgetVerdict({ dayUsd: 7.99, monthUsd: 50 }, caps).ok).toBe(true);
    const d = budgetVerdict({ dayUsd: 8, monthUsd: 200 }, caps);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.scope).toBe('dia');
    const m = budgetVerdict({ dayUsd: 1, monthUsd: 120 }, caps);
    expect(m.ok).toBe(false);
    if (!m.ok) {
      expect(m.scope).toBe('mes');
      expect(m.reason).toMatch(/tope duro de gasto de IA del mes/);
    }
  });

  it('topes por defecto si la configuración falta o es inválida', () => {
    expect(capsFromCfg({})).toEqual({ dailyUsd: BUDGET_DEFAULTS.hardDailyUsd, monthlyUsd: BUDGET_DEFAULTS.hardMonthlyUsd });
    expect(capsFromCfg({ hardDailyUsd: 3, hardMonthlyUsd: 'x' })).toEqual({ dailyUsd: 3, monthlyUsd: BUDGET_DEFAULTS.hardMonthlyUsd });
  });

  it('el interruptor nace apagado, enlaza a la tarjeta de gasto y solo lo cambia el dueño', () => {
    const def = AUTOMATIONS.find((a) => a.key === 'agencia_presupuesto');
    expect(def?.defaultEnabled).toBe(false);
    expect(def?.link?.href).toBe('/dashboard/operaciones/gasto-ia');
    expect(OWNER_ONLY_AUTOMATIONS.has('agencia_presupuesto')).toBe(true);
    expect(AUTOMATIONS.find((a) => a.key === 'ai_budget')?.what).toMatch(/Agencia: tope duro de gasto de IA/);
  });
});

// --- 3. Con base de datos -----------------------------------------------------------------------------------------------

const SLUG = 'test-agencia-presupuesto';
const SW: Record<string, { on: boolean; cfg: Record<string, unknown> }> = {};

describe('G4 · apagado = idéntico; encendido corta', () => {
  let T = '';
  const cleanup = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
    if (t) await db.delete(aiJobs).where(eq(aiJobs.tenantId, t.id));
    await db.delete(tenants).where(eq(tenants.slug, SLUG));
  };
  beforeAll(async () => {
    setSwitchReader(async (_t, key) => SW[key] ?? { on: false, cfg: {} });
    await cleanup();
    const [t] = await db.insert(tenants).values({ name: 'Prueba tope de gasto', slug: SLUG }).returning();
    T = t.id;
    // Gasto de hoy: 9 $ con precio y una llamada SIN precio con tokens (se estima, no suma cero).
    await db.insert(aiJobs).values([
      { tenantId: T, function: 'prueba', status: 'completed', estimatedCost: '9.000000', inputTokens: 10, outputTokens: 10, completedAt: new Date() },
      { tenantId: T, function: 'prueba_sin_precio', status: 'completed', estimatedCost: null, inputTokens: 100_000, outputTokens: 0, completedAt: new Date() }
    ]);
    _resetBudgetCache();
  });
  afterAll(async () => {
    await cleanup();
    for (const k of Object.keys(SW)) delete SW[k];
    _resetBudgetCache();
  });

  it('suma el gasto del día con el coste NULL estimado', async () => {
    const s = await getSpend(T);
    expect(s.dayUsd).toBeCloseTo(9.5, 2); // 9 + 100.000 tokens × 0,005 / 1.000
    expect(s.estimatedCalls).toBe(1);
  });

  it('apagado: deja pasar siempre, aunque el gasto pase de cualquier tope', async () => {
    _resetBudgetCache();
    delete SW.agencia_presupuesto;
    expect(await checkBudget(T)).toEqual({ ok: true });
    await expect(assertBudget(T)).resolves.toBeUndefined();
    SW.agencia_presupuesto = { on: false, cfg: { hardDailyUsd: 1, hardMonthlyUsd: 5 } };
    _resetBudgetCache();
    await expect(assertBudget(T)).resolves.toBeUndefined();
  });

  it('encendido por debajo del tope deja pasar', async () => {
    SW.agencia_presupuesto = { on: true, cfg: { hardDailyUsd: 50, hardMonthlyUsd: 500 } };
    _resetBudgetCache();
    await expect(assertBudget(T)).resolves.toBeUndefined();
  });

  it('encendido en el tope: callAI lanza AIBudgetError sin crear el trabajo ni llamar a ningún proveedor', async () => {
    SW.agencia_presupuesto = { on: true, cfg: { hardDailyUsd: 8, hardMonthlyUsd: 500 } };
    _resetBudgetCache();
    const before = (await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.tenantId, T))).length;
    const err = await callAI({ tenantId: T, function: 'prueba_tope', messages: [{ role: 'user', content: 'hola' }] }).catch((e) => e);
    expect(err).toBeInstanceOf(AIBudgetError);
    expect(isBudgetError(err)).toBe(true);
    expect((err as AIBudgetError).scope).toBe('dia');
    const after = (await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.tenantId, T))).length;
    expect(after).toBe(before);
  });

  it('encendido en el tope: el motor de agentes responde con el aviso, sin llamar a la IA', async () => {
    SW.agencia_presupuesto = { on: true, cfg: { hardDailyUsd: 8, hardMonthlyUsd: 500 } };
    _resetBudgetCache();
    const agent = { key: 'prueba', name: 'Prueba', model: null, tools: [], monthlyBudgetUsd: null } as unknown as AgtAgent;
    const run = await runAgent({ tenantId: T, agent, ctx: { tenantId: T, channel: 'web', actor: { name: 'Prueba' } } as never, userText: 'hola' });
    expect(run.error).toBe('tope duro de gasto');
    expect(run.text).toMatch(/tope duro de gasto de IA de hoy/);
    expect(run.costUsd).toBe(0);
  });

  it('el tope del mes también corta', async () => {
    SW.agencia_presupuesto = { on: true, cfg: { hardDailyUsd: 500, hardMonthlyUsd: 9 } };
    _resetBudgetCache();
    const v = await checkBudget(T);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.scope).toBe('mes');
  });
});
