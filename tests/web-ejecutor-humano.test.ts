// Tanda 2 (informe de la noche del 11 dic, punto 9): el ejecutor de las webs de cliente ya no se fía solo del nombre de
// quien decide. El motor de propuestas (decideAgentTool) y el registro de aprobaciones (fuente ops.agent_tool) le pasan
// quién decidió: una persona identificada (id de usuario o id de ClickUp del miembro de Telegram), el plazo o el sistema.
// De punta a punta, con el simulador del módulo Web (nada sale a internet).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { opsAgentActions, tenants, webSites } from '@/lib/db/schema';
import { isIdentifiedPerson } from '@/lib/core/capabilities';
import { registerWebCapabilities } from '@/lib/web/register';
import { readPageSchema } from '@/lib/web/service';
import { rotateConnectorSecret, saveWebSettings } from '@/lib/web/store';
import { decideAgentTool, OPS_AGENT_TOOL_SOURCE } from '@/lib/operaciones/agent-capabilities';

let T = '';
let siteId = '';
const RUN = Date.now().toString(36);

/** Una propuesta pendiente del agente para cambiar el primer nodo de la página 30 de la web de cliente. */
async function propose(value: string): Promise<string> {
  const n = (await readPageSchema(T, siteId, 30)).nodes[0];
  const data = { siteId, pageId: 30, ownership: 'cliente', ops: [{ id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: value }] };
  const [a] = await db
    .insert(opsAgentActions)
    .values({ tenantId: T, kind: 'agent_tool', status: 'propuesto', autonomy: 'aprobacion', summary: 'Cambiar texto', proposal: { tool: 'web_wp_proponer_parche', data, agent: 'desarrollador_web', untrusted: true }, dedupeKey: `t2:${RUN}:${value}`, tool: 'web_wp_proponer_parche', agentKey: 'desarrollador_web', actionClass: 'enviar' })
    .returning({ id: opsAgentActions.id });
  return a.id;
}
const firstText = async () => (await readPageSchema(T, siteId, 30)).nodes[0].texto;

beforeAll(async () => {
  registerWebCapabilities();
  const [t] = await db.insert(tenants).values({ name: 'Pruebas ejecutor humano', slug: `web-ejecutor-${RUN}` }).returning();
  T = t.id;
  await saveWebSettings(T, { enabled: true });
  const [row] = await db.insert(webSites).values({ tenantId: T, name: 'WP cliente', kind: 'wordpress', ownership: 'cliente', domain: `wp-ejecutor-${RUN}.example.com` }).returning();
  siteId = row.id;
  await rotateConnectorSecret(T, siteId);
});
afterAll(async () => {
  if (T) await db.delete(tenants).where(eq(tenants.id, T));
});

describe('núcleo: persona identificada', () => {
  it('solo «persona» con un id de usuario o de ClickUp', () => {
    expect(isIdentifiedPerson({ kind: 'persona', userId: 7, clickupUserId: null })).toBe(true);
    expect(isIdentifiedPerson({ kind: 'persona', userId: null, clickupUserId: '123' })).toBe(true);
    expect(isIdentifiedPerson({ kind: 'persona', userId: null, clickupUserId: null })).toBe(false);
    expect(isIdentifiedPerson({ kind: 'plazo' })).toBe(false);
    expect(isIdentifiedPerson({ kind: 'agente' })).toBe(false);
    expect(isIdentifiedPerson(undefined)).toBe(false);
  });
});

describe('web de cliente: el ejecutor exige la persona identificada que le pasa el motor', () => {
  it('aprobada sin dato de quién decidió (nombre humano, nada más): no se aplica', async () => {
    const before = await firstText();
    const id = await propose('<p>Sin dato</p>');
    const r = await decideAgentTool(T, id, true, 'Enric', 'telegram');
    expect(r.line).toMatch(/^⚠️/);
    expect(await firstText()).toBe(before);
  });

  it('aprobada por el plazo vencido a través del registro de aprobaciones: no se aplica', async () => {
    const before = await firstText();
    const id = await propose('<p>Plazo</p>');
    // Aunque la fuente reciba un decidedBy de persona, con how «plazo» manda el plazo.
    const r = await OPS_AGENT_TOOL_SOURCE.decide(T, id, { decision: 'aprobar', byName: 'Laura', via: 'plazo', how: 'plazo', decidedBy: { kind: 'persona', userId: 3, clickupUserId: null } });
    expect(r.ok).toBe(true); // la propuesta queda decidida…
    expect(r.message).not.toMatch(/Comprobado/);
    expect(await firstText()).toBe(before); // …pero la web no cambia
  });

  it('aprobada por el dueño por Telegram (id de ClickUp del miembro): se aplica', async () => {
    const id = await propose('<p>Por Telegram</p>');
    const r = await decideAgentTool(T, id, true, 'Enric', 'telegram', { decidedBy: { kind: 'persona', userId: null, clickupUserId: '900' } });
    expect(r.line, r.line).toMatch(/^✅/);
    expect(await firstText()).toBe('<p>Por Telegram</p>');
  });

  it('aprobada en el panel (id de usuario) a través del registro de aprobaciones: se aplica', async () => {
    const id = await propose('<p>Por el panel</p>');
    const r = await OPS_AGENT_TOOL_SOURCE.decide(T, id, { decision: 'aprobar', byName: 'Enric', via: 'panel', how: 'dueno', decidedBy: { kind: 'persona', userId: 1, clickupUserId: null } });
    expect(r.ok, r.message).toBe(true);
    expect(await firstText()).toBe('<p>Por el panel</p>');
  });

  it('segunda capa: con dato de persona pero nombre de ejecutor automático, no se aplica', async () => {
    const before = await firstText();
    const id = await propose('<p>Nombre raro</p>');
    const r = await decideAgentTool(T, id, true, 'Agente (desarrollador_web)', 'panel', { decidedBy: { kind: 'persona', userId: 1, clickupUserId: null } });
    expect(r.line).toMatch(/^⚠️/);
    expect(await firstText()).toBe(before);
  });
});
