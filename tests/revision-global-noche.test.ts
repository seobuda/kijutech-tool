// Revisión global de la rama de la noche del 11 dic 2026 (Sonnet): una prueba por hallazgo arreglado que no tiene ya la
// suya en otro archivo (vídeos → kb-videos.test.ts; módulo Web apagado → seguridad.test.ts).
//  2. Módulo Web: las herramientas que devuelven texto de la web remota marcan el turno como no fiable (M7).
//  3. Motor de agentes: el tope duro de gasto se comprueba en cada vuelta, no solo antes del bucle.
//  4. Aprobaciones delegadas: si no se puede avisar al delegado y se escala, el dueño recibe UN solo aviso.
// La IA (Anthropic), el tope de gasto, el dueño y la cola de avisos se simulan; la base es la de desarrollo, con una
// cuenta de prueba propia que se borra al terminar. Nada sale a Telegram ni a internet (Web en modo simulado).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';

const h = vi.hoisted(() => ({
  script: [] as unknown[],
  calls: 0,
  budgetChecks: 0,
  /** Número de comprobaciones del tope que pasan antes de que empiece a cortar (null = nunca corta). */
  budgetOkChecks: null as number | null,
  notices: [] as { dedupeKey: string; toOwner: boolean }[],
  noOwner: false
}));

vi.mock('@anthropic-ai/sdk', () => {
  class Anthropic {
    messages = {
      create: async () => {
        h.calls++;
        return h.script.shift() ?? { content: [{ type: 'text', text: 'Vale.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } };
      }
    };
  }
  return { default: Anthropic };
});
vi.mock('@/lib/ai/gateway', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/gateway')>()),
  resolveActiveProvider: async () => ({ provider: 'anthropic', model: 'claude-sonnet-4-6', apiKey: 'test', keyMode: 'platform' }),
  getModelPricing: async () => ({ inputCostPer1k: '0.003', outputCostPer1k: '0.015' })
}));
vi.mock('@/lib/ai/budget', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/budget')>();
  return {
    ...m,
    assertBudget: async () => {
      h.budgetChecks++;
      if (h.budgetOkChecks !== null && h.budgetChecks > h.budgetOkChecks) throw new m.AIBudgetError('Se ha llegado al tope duro de gasto de IA de hoy (prueba).', 'dia', 8, 8);
    }
  };
});
vi.mock('@/lib/operaciones/telegram-config', async (orig) => ({
  ...(await orig<typeof import('@/lib/operaciones/telegram-config')>()),
  getOwnerMember: async () => (h.noOwner ? null : { id: 'dueno-prueba', clickupUserId: '900000099', username: 'Enric', telegramChatId: 777 })
}));
vi.mock('@/lib/operaciones/notifications', async (orig) => ({
  ...(await orig<typeof import('@/lib/operaciones/notifications')>()),
  enqueueNotification: async (n: { dedupeKey: string; payload: { toOwner?: boolean } }) => {
    h.notices.push({ dedupeKey: n.dedupeKey, toOwner: n.payload.toOwner === true });
    return true;
  }
}));

import { db } from '@/lib/db/drizzle';
import { aiJobs, opsAgentActions, opsApprovalAssignments, opsApprovalPolicies, tenants, type AgtAgent } from '@/lib/db/schema';
import { getTool, registerTools, setSwitchReader, type AgentTool, type ToolContext } from '@/lib/core/capabilities';
import { runAgent } from '@/lib/agentes/engine';
import { registerOperacionesCapabilities, setToolAutonomy } from '@/lib/operaciones/agent-capabilities';
import { registerWebCapabilities } from '@/lib/web/register';
import { createSite, rotateConnectorSecret, saveWebSettings } from '@/lib/web/store';

registerOperacionesCapabilities();
registerWebCapabilities();
const probe: AgentTool = {
  name: 'prueba_revision_global',
  module: 'pruebas',
  title: 'Prueba',
  description: 'Devuelve un dato de prueba.',
  risk: 'lectura',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async () => ({ ok: true, content: 'dato' })
};
registerTools([probe]);

const SW: Record<string, { on: boolean; cfg: Record<string, unknown> }> = {};
const SLUG = 'revision-global-noche-test';
const RUN = Date.now().toString(36);
let T = '';
const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({ tenantId: T, agentKey: 'desarrollador_web', channel: 'web', conversationId: null, actor: { name: 'Prueba', isOwner: true, clickupUserId: null }, ...over });
const agentWith = (tools: string[]) => ({ key: 'desarrollador_web', name: 'Prueba', role: 'Prueba', instructions: '', model: null, tools, monthlyBudgetUsd: null }) as unknown as AgtAgent;
const toolUse = (id: string, name: string, input: Record<string, unknown>) => ({ content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use', usage: { input_tokens: 100, output_tokens: 10 } });
const endText = (text: string) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 100, output_tokens: 10 } });
const ausencia = (motivo: string, dia: string) => ({ tipo: 'festivo', desde: dia, hasta: dia, motivo });
const actionsOf = async () => db.select().from(opsAgentActions).where(eq(opsAgentActions.tenantId, T));

const cleanup = async () => {
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, SLUG));
  if (t) await db.delete(aiJobs).where(eq(aiJobs.tenantId, t.id));
  await db.delete(tenants).where(eq(tenants.slug, SLUG));
};

beforeAll(async () => {
  // Después del lector de Operaciones: los interruptores los decide la prueba.
  setSwitchReader(async (_t, key) => SW[key] ?? { on: false, cfg: {} });
  await cleanup();
  const [t] = await db.insert(tenants).values({ name: 'Prueba revisión global', slug: SLUG }).returning();
  T = t.id;
});
afterAll(async () => {
  await cleanup();
  for (const k of Object.keys(SW)) delete SW[k];
});
beforeEach(() => {
  h.script.length = 0;
  h.calls = 0;
  h.budgetChecks = 0;
  h.budgetOkChecks = null;
  h.notices.length = 0;
});

// =====================================================================================================================
describe('2 · módulo Web: lo que viene de la web remota marca el turno como no fiable (M7)', () => {
  let domain = '';
  beforeAll(async () => {
    await saveWebSettings(T, { enabled: true });
    domain = `wp-rg-${RUN}.example.com`;
    const site = await createSite(T, { name: 'WP propia', kind: 'wordpress', ownership: 'propia', domain, clientId: null }, 'Prueba');
    await rotateConnectorSecret(T, site.id);
  });

  it('esquema, simulación del parche, copias y restaurar están marcadas external', () => {
    for (const name of ['web_wp_esquema', 'web_wp_proponer_parche', 'web_wp_copias', 'web_wp_restaurar']) expect(getTool(name)?.external, name).toBe(true);
    // Las que no traen texto de la web remota no se marcan.
    expect(getTool('web_listar_sitios')?.external).toBeFalsy();
  });

  it('control: sin tocar la web, una herramienta «interno» en autónomo se ejecuta sola', async () => {
    await setToolAutonomy(T, 'apuntar_ausencia', 'autonomo');
    h.script.push(toolUse('a1', 'apuntar_ausencia', ausencia('Control', '2026-12-24')), endText('Hecho.'));
    const run = await runAgent({ tenantId: T, agent: agentWith(['apuntar_ausencia']), ctx: ctx(), userText: 'apunta el 24' });
    expect(run.toolCalls[0]).toMatchObject({ name: 'apuntar_ausencia', ok: true });
    expect((await actionsOf()).map((a) => a.status)).toEqual(['auto']);
  });

  it('tras leer las copias de la web, la misma herramienta en autónomo pasa a aprobación en el mismo turno', async () => {
    await setToolAutonomy(T, 'apuntar_ausencia', 'autonomo');
    h.script.push(toolUse('w1', 'web_wp_copias', { sitio: domain, pagina_id: 10 }), toolUse('a2', 'apuntar_ausencia', ausencia('Tras la web', '2026-12-31')), endText('Te lo propongo.'));
    const c = ctx();
    const run = await runAgent({ tenantId: T, agent: agentWith(['web_wp_copias', 'apuntar_ausencia']), ctx: c, userText: 'mira las copias y apunta el 31' });
    expect(run.toolCalls.map((x) => x.name)).toEqual(['web_wp_copias', 'apuntar_ausencia']);
    expect(c.untrustedInput).toBe(true);
    const mine = (await actionsOf()).filter((a) => (a.proposal as { data?: { entry?: { name?: string } } }).data?.entry?.name === 'Tras la web');
    expect(mine).toHaveLength(1);
    expect(mine[0].status).toBe('propuesto');
    expect((mine[0].proposal as { untrusted?: boolean }).untrusted).toBe(true);
  });
});

// =====================================================================================================================
describe('3 · motor de agentes: el tope duro se comprueba en cada vuelta', () => {
  it('si el tope salta a mitad del turno, no se vuelve a llamar a la IA y se anota lo ya gastado', async () => {
    h.budgetOkChecks = 1; // pasa la comprobación de antes del bucle; corta en la segunda vuelta
    h.script.push(toolUse('p1', 'prueba_revision_global', {}), endText('No debería llegar aquí.'));
    const before = (await db.select({ id: aiJobs.id }).from(aiJobs).where(eq(aiJobs.tenantId, T))).length;
    const run = await runAgent({ tenantId: T, agent: agentWith(['prueba_revision_global']), ctx: ctx({ agentKey: 'prueba' }), userText: 'hola' });
    expect(h.calls).toBe(1);
    expect(h.budgetChecks).toBe(2);
    expect(run.error).toBe('tope duro de gasto');
    expect(run.text).toMatch(/tope duro de gasto de IA de hoy/);
    expect(run.toolCalls).toEqual([expect.objectContaining({ name: 'prueba_revision_global', ok: true })]);
    expect(run.costUsd).toBeGreaterThan(0);
    const after = await db.select().from(aiJobs).where(eq(aiJobs.tenantId, T));
    expect(after.length).toBe(before + 1); // la vuelta ya pagada queda anotada
  });

  it('sin tope, el turno sigue igual que antes', async () => {
    h.script.push(toolUse('p2', 'prueba_revision_global', {}), endText('Listo.'));
    const run = await runAgent({ tenantId: T, agent: agentWith(['prueba_revision_global']), ctx: ctx({ agentKey: 'prueba' }), userText: 'hola' });
    expect(run.text).toBe('Listo.');
    expect(h.calls).toBe(2);
    expect(run.error).toBeNull();
  });
});

// =====================================================================================================================
describe('4 · aprobaciones delegadas: sin aviso doble al escalar', () => {
  beforeAll(async () => {
    SW.agencia_aprobaciones = { on: true, cfg: { syncEveryMin: 2, defaultHours: 24 } };
    await db.insert(opsApprovalPolicies).values({ tenantId: T, sourceKey: 'ops.agent_tool', scopeKey: '*', stages: [{ type: 'persona', key: '700000009', name: 'Delegado', hours: 4 }], defaultAction: 'escalar' });
  });
  afterAll(() => {
    delete SW.agencia_aprobaciones;
  });

  it('si no se puede avisar al delegado, pasa al dueño con UN solo aviso', async () => {
    await setToolAutonomy(T, 'apuntar_ausencia', 'aprobacion');
    const r = await getTool('apuntar_ausencia')!.run(ctx({ agentKey: 'principal' }), ausencia('Delegada', '2026-12-26'));
    expect(r.ok).toBe(true);
    expect(r.proposed).toBe(true);
    expect(r.content).toMatch(/Enric/);
    const [action] = (await actionsOf()).filter((a) => (a.proposal as { data?: { entry?: { name?: string } } }).data?.entry?.name === 'Delegada');
    const [a] = await db.select().from(opsApprovalAssignments).where(and(eq(opsApprovalAssignments.tenantId, T), eq(opsApprovalAssignments.itemId, action.id)));
    expect(a.assigneeType).toBe('dueno');
    const toOwner = h.notices.filter((n) => n.toOwner);
    expect(toOwner).toHaveLength(1);
    expect(toOwner[0].dedupeKey).toMatch(/^dl:n:/); // el del escalado; ya no llega además el «at:prop:»
  });

  it('si tampoco hay dueño con Telegram, no da la propuesta por enviada', async () => {
    h.noOwner = true;
    try {
      const r = await getTool('apuntar_ausencia')!.run(ctx({ agentKey: 'principal' }), ausencia('Sin dueño', '2026-12-27'));
      expect(r.ok).toBe(false);
      expect(r.content).toMatch(/No hay dueño con Telegram/);
      expect(h.notices).toHaveLength(0);
    } finally {
      h.noOwner = false;
    }
  });
});
