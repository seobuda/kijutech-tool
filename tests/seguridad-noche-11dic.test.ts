// Arreglos [FUERA] de la auditoría de seguridad de la noche del 11 dic 2026 (docs/AUDITORIA-SEGURIDAD-11DIC.md).
// Una prueba por hallazgo arreglado. Usa los usuarios de prueba de `fixtures.ts` (prefijo seg-test-, se borran al final)
// y la base de datos de desarrollo; nada llama a Telegram, ClickUp ni a un cliente.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, projects, seoKwClusterKeywords, seoKwClusters } from '@/lib/db/schema';
import { cleanupFixtures, createFixtures, loginAs, PREFIX, type Fixtures } from './fixtures';
import { AUTOMATIONS, DEF, previewHtml, renderPreview, validateTemplate } from '@/lib/operaciones/automations';
import { previewTemplateAction } from '@/lib/operaciones/automation-actions';
import { addClusterKeyword, createKwCluster, updateClusterKeyword, updateKwCluster } from '@/lib/seo/kw-actions';
import { createRequest } from '@/lib/operaciones/request-actions';
import { mustApprove } from '@/lib/core/comms-rules';
import { newWebhookSecret, webhookSecret, webhookSecretMatches, webhookUrlFor } from '@/lib/operaciones/telegram-config';
import { POST as telegramWebhookPost } from '@/app/api/telegram/webhook/route';

const ROOT = path.resolve(__dirname, '..');
const src = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

let fx: Fixtures;

beforeAll(async () => {
  fx = await createFixtures();
});

afterAll(async () => {
  await loginAs(null);
  await cleanupFixtures();
});

// =====================================================================================================================
describe('A1: plantillas de Automatizaciones sin XSS', () => {
  const ATTACK = 'Hola <b onmouseover=alert(document.domain) style=position:fixed;inset:0 {detalle}';
  const withDetalle = AUTOMATIONS.find((d) => d.template?.placeholders.some((p) => p.name === 'detalle'))!;

  it('validateTemplate rechaza una etiqueta sin cerrar y los «<» o «>» sueltos', () => {
    expect(withDetalle).toBeTruthy();
    expect(validateTemplate(withDetalle, ATTACK)).toMatch(/suelto|mal escrita/);
    expect(validateTemplate(withDetalle, '<b>Hola</b> {detalle} <a href="https://x.com" onclick="y">z</a>')).not.toBeNull();
    expect(validateTemplate(withDetalle, 'Hola {detalle} > 3')).not.toBeNull();
    expect(validateTemplate(withDetalle, '<b>Hola</b> <i>{detalle}</i> <a href="https://kijutech.com">web</a>')).toBeNull();
  });

  it('todas las plantillas por defecto siguen siendo válidas', () => {
    for (const d of AUTOMATIONS) if (d.template) expect(validateTemplate(d, d.template.default), d.key).toBeNull();
  });

  it('la vista previa escapa todo salvo las etiquetas exactas (también una plantilla guardada antes del arreglo)', () => {
    const html = renderPreview(withDetalle, ATTACK);
    expect(html).not.toMatch(/<b\s/i);
    expect(html).toContain('&lt;b onmouseover');
    expect(html).toContain('<b>'); // la muestra conserva su negrita
    expect(previewHtml('<a href="javascript:alert(1)">x</a><img src=x onerror=alert(1)>')).not.toMatch(/<(a|img)\s/i);
    expect(previewHtml('<a href="https://kijutech.com">x</a>')).toContain('<a href="https://kijutech.com" target="_blank" rel="noopener noreferrer">');
  });

  it('previewTemplateAction devuelve error para la plantilla del ataque', async () => {
    await loginAs(fx.users.admin);
    const r = await previewTemplateAction(withDetalle.key, ATTACK);
    expect(r.ok).toBe(false);
    const ok = await previewTemplateAction(withDetalle.key, DEF.get(withDetalle.key)!.template!.default);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.html).not.toMatch(/<\w+\s+on\w+=/i);
  });
});

// =====================================================================================================================
describe('M2: clusters sin asignación masiva de projectId', () => {
  let ownProjectId: string;
  let ownClientId: string;

  beforeAll(async () => {
    const [c] = await db.insert(clients).values({ tenantId: fx.otherTenantId, name: `${PREFIX}cliente-otra` }).returning();
    ownClientId = c.id;
    const [p] = await db.insert(projects).values({ tenantId: fx.otherTenantId, name: `${PREFIX}proyecto-otra`, clientId: c.id, createdBy: fx.users.otraCuenta.id }).returning();
    ownProjectId = p.id;
  });

  afterAll(async () => {
    await db.delete(projects).where(eq(projects.id, ownProjectId));
    await db.delete(clients).where(eq(clients.id, ownClientId));
  });

  it('un projectId ajeno dentro de data no mueve la fila al proyecto de otra cuenta', async () => {
    await loginAs(fx.users.otraCuenta);
    const base = { title: 'Cluster de prueba M2', targetUrl: null, difficulty: null, priority: 1, notes: null, clientNote: null };
    const created = await createKwCluster(ownProjectId, { ...base, projectId: fx.kijutechProjectId, id: crypto.randomUUID() } as never);
    expect(created.projectId).toBe(ownProjectId);
    const inKiju = await db.select().from(seoKwClusters).where(eq(seoKwClusters.projectId, fx.kijutechProjectId));
    expect(inKiju.some((c) => c.title === 'Cluster de prueba M2')).toBe(false);

    const updated = await updateKwCluster(created.id, { ...base, title: 'Cluster M2 editado', projectId: fx.kijutechProjectId } as never);
    expect(updated.projectId).toBe(ownProjectId);

    const kw = await addClusterKeyword(created.id, { keyword: 'palabra m2', monthlyVolume: 10, isPrimary: false });
    const [kijuCluster] = await db.insert(seoKwClusters).values({ projectId: fx.kijutechProjectId, title: `${PREFIX}cluster-kiju` }).returning();
    try {
      await updateClusterKeyword(kw.id, { keyword: 'palabra m2', monthlyVolume: 10, isPrimary: false, clusterId: kijuCluster.id } as never);
      const [after] = await db.select().from(seoKwClusterKeywords).where(eq(seoKwClusterKeywords.id, kw.id));
      expect(after.clusterId).toBe(created.id);
    } finally {
      await db.delete(seoKwClusters).where(eq(seoKwClusters.id, kijuCluster.id));
    }
  });
});

// =====================================================================================================================
describe('M5: createRequest valida el listId', () => {
  const input = (listId: string) => ({ listId, title: 'Encargo de prueba M5', request: 'Prueba de seguridad' });

  it('rechaza un listId no numérico (no llega a la ruta de ClickUp)', async () => {
    await loginAs(fx.users.editor);
    const r = await createRequest(input('../team/123/space?'));
    expect(r.ok).toBe(false);
  });

  it('rechaza un listId numérico que no está en la caché de la cuenta', async () => {
    await loginAs(fx.users.editor);
    const r = await createRequest(input('99999999999999999999'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/lista/);
  });
});

// =====================================================================================================================
describe('M4: los tres envíos a clientes con texto libre fuerzan la aprobación', () => {
  it('lista de leads, aviso de medición y preguntas llevan forceApproval: true', () => {
    const calls = [
      ['lib/ads/lead-store.ts', 'ads-leads:lista:'],
      ['lib/ads/lead-measure.ts', 'ads-medicion:aviso:'],
      ['lib/core/questions.ts', 'cq:${clientId}']
    ] as const;
    for (const [file, key] of calls) {
      const line = src(file).split('\n').find((l) => l.includes('createClientMessage(') && l.includes(key));
      expect(line, file).toBeTruthy();
      expect(line, file).toMatch(/forceApproval:\s*true/);
    }
  });

  it('con forceApproval una persona no puede saltarse la aprobación aunque la política sea «nunca»', () => {
    expect(mustApprove('persona', true, false)).toBe(true);
  });
});

// =====================================================================================================================
describe('M1: webhook de Telegram con BASE_URL y secreto rotatorio', () => {
  const T = '11111111-2222-3333-4444-555555555555';

  it('la dirección sale de BASE_URL y solo si es https pública', () => {
    expect(webhookUrlFor('https://equipo.kijutech.com/', T)).toBe(`https://equipo.kijutech.com/api/telegram/webhook?t=${T}`);
    expect(webhookUrlFor('http://equipo.kijutech.com', T)).toBeNull();
    expect(webhookUrlFor('https://127.0.0.1:3000', T)).toBeNull();
    expect(webhookUrlFor('https://user:pw@evil.example', T)).toBeNull();
    expect(webhookUrlFor(undefined, T)).toBeNull();
  });

  it('activateWebhook ya no recibe la dirección del navegador', () => {
    expect(src('lib/operaciones/telegram-actions.ts')).toMatch(/export async function activateWebhook\(\)/);
  });

  it('el secreto es aleatorio, se compara por su huella y el antiguo deja de valer al reactivar', () => {
    const a = newWebhookSecret();
    const b = newWebhookSecret();
    expect(a.secret).not.toBe(b.secret);
    expect(a.secret).toMatch(/^[A-Za-z0-9_-]{1,256}$/);
    expect(webhookSecretMatches({ tenantId: T, webhookSecretHash: a.hash }, a.secret)).toBe(true);
    expect(webhookSecretMatches({ tenantId: T, webhookSecretHash: a.hash }, b.secret)).toBe(false);
    expect(webhookSecretMatches({ tenantId: T, webhookSecretHash: a.hash }, webhookSecret(T))).toBe(false);
    // Activado antes del arreglo (sin huella): se sigue aceptando el antiguo hasta reactivar.
    expect(webhookSecretMatches({ tenantId: T, webhookSecretHash: null }, webhookSecret(T))).toBe(true);
    expect(webhookSecretMatches({ tenantId: T, webhookSecretHash: null }, 'otro')).toBe(false);
  });

  it('una cuenta que no es un UUID da 404, no 500', async () => {
    const res = await telegramWebhookPost(new Request('https://x.test/api/telegram/webhook?t=no-es-uuid', { method: 'POST', body: '{}' }));
    expect(res.status).toBe(404);
  });
});
