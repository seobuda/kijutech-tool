// Módulo Web con base de datos y simulador (11 dic 2026): herramientas del agente, líneas rojas de aprobación, creación
// de una web Astro de punta a punta y edición de WordPress con verificación. Nada sale a internet (modo simulado).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { tenants, webOperations, webSites } from '@/lib/db/schema';
import { availableTools, changeExecutor, getTool, type ToolContext } from '@/lib/core/capabilities';
import { registerWebCapabilities, WEB_TOOLS } from '@/lib/web/register';
import { applyPatchVerified, readPageSchema, runProvision, checkDeployment, restoreBackup, listBackups } from '@/lib/web/service';
import { connection, createSite, getSite, listOperations, rotateConnectorSecret, saveCredential, saveWebSettings, listCredentialViews } from '@/lib/web/store';
import { processSimulator } from '@/lib/web/sim';

let tenantId = '';
const RUN = Date.now().toString(36);
const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({ tenantId, agentKey: 'desarrollador_web', channel: 'panel' as ToolContext['channel'], conversationId: null, actor: { name: 'Prueba', isOwner: true, clickupUserId: null }, ...over });

beforeAll(async () => {
  registerWebCapabilities();
  const [t] = await db.insert(tenants).values({ name: 'Pruebas módulo Web', slug: `web-test-${RUN}` }).returning();
  tenantId = t.id;
});
afterAll(async () => {
  if (tenantId) await db.delete(tenants).where(eq(tenants.id, tenantId));
});

describe('módulo Web: apagado de serie', () => {
  it('sin encender, el agente no ve ninguna herramienta web', async () => {
    expect(await availableTools(tenantId, [...WEB_TOOLS])).toEqual([]);
    await saveWebSettings(tenantId, { enabled: true });
    expect((await availableTools(tenantId, [...WEB_TOOLS])).map((t) => t.name).sort()).toEqual([...WEB_TOOLS].sort());
  });

  it('en modo simulado usa el simulador y nunca los tokens guardados', async () => {
    await saveCredential(tenantId, 'github', 'ghp_' + 'a'.repeat(36));
    const views = await listCredentialViews(tenantId);
    expect(views[0].hint).toBe('••••aaaa');
    expect(JSON.stringify(views)).not.toContain('a'.repeat(10));
    const c = await connection(tenantId);
    expect(c.mode).toBe('simulado');
    expect(c.github).toBe('sim_github_token');
  });
});

describe('módulo Web: crear una web Astro', () => {
  it('la herramienta mira el DNS y se niega si el nombre ya sirve otra cosa', async () => {
    const r = await getTool('web_crear_sitio')!.run(ctx(), { dominio: 'kijutech.com', nombre: 'Kijutech', propia: true });
    expect(r.ok).toBe(false);
    expect(r.content).toMatch(/No se puede usar kijutech\.com/);
  });

  it('crear nunca es autónomo: si el propio agente intenta ejecutarla, se niega', async () => {
    // Sin motor de propuestas (pruebas), proposeChange ejecuta directamente como «Agente (…)»: el ejecutor lo rechaza.
    const r = await getTool('web_crear_sitio')!.run(ctx(), { dominio: `landing-${RUN}.kijutech.com`, nombre: 'Landing', propia: true });
    expect(r.ok).toBe(false);
    expect(r.content).toMatch(/aprobación de una persona/);
    expect(await db.select().from(webSites).where(eq(webSites.tenantId, tenantId))).toHaveLength(0);
  });

  it('aprobada por una persona: repo desde la plantilla, archivos ajustados, tareas humanas y comprobación', async () => {
    const domain = `fisio-${RUN}.kijutech.com`;
    const r = await changeExecutor('web_crear_sitio')!(tenantId, { domain, name: 'Fisio Sabadell', ownership: 'propia', clientId: null, brief: { siteName: 'Fisio Sabadell', heroTitle: 'Fisioterapia en Sabadell' } }, 'Enric');
    expect(r.ok, r.content).toBe(true);
    expect(r.content).toMatch(/MODO SIMULADO/);
    const [site] = await db.select().from(webSites).where(eq(webSites.domain, domain));
    expect(site.status).toBe('desplegando');
    expect(site.repo).toBe(`seobuda/web-${domain.replace(/\./g, '-')}`);
    const repo = processSimulator().github.repos.get(site.repo!)!;
    expect(repo.get('astro.config.mjs')!.text).toContain(`https://${domain}`);
    expect(repo.get('wrangler.jsonc')!.text).toContain(`"pattern": "${domain}"`);
    expect(repo.get('src/content/home.json')!.text).toContain('Fisioterapia en Sabadell');
    // La plantilla no se toca.
    expect(processSimulator().github.repos.get('seobuda/kijutech-web')!.get('astro.config.mjs')!.text).toContain('https://kijutech.com');
    expect((site.provision as { humanTasks: unknown[] }).humanTasks.length).toBeGreaterThan(0);
    // Reanudar no repite nada.
    const again = await runProvision(tenantId, site.id, 'Enric');
    expect(again.ok).toBe(true);
    // Aún no publicada; tras el build (simulado) pasa a activa.
    expect((await checkDeployment(tenantId, site.id, 'Enric')).ok).toBe(false);
    processSimulator().finishBuild(site.repo!, domain);
    expect((await checkDeployment(tenantId, site.id, 'Enric')).ok).toBe(true);
    expect((await getSite(tenantId, site.id))!.status).toBe('activa');
    expect((await listOperations(tenantId, site.id)).length).toBeGreaterThan(3);
  });
});

describe('revisión Sonnet: candado de creación y cliente de otra cuenta', () => {
  it('una creación en marcha no se pisa con otra', async () => {
    const site = await createSite(tenantId, { name: 'Candado', kind: 'astro', ownership: 'propia', domain: `candado-${RUN}.kijutech.com`, clientId: null }, 'Prueba');
    await db.update(webSites).set({ status: 'creando', updatedAt: new Date() }).where(eq(webSites.id, site.id));
    await expect(runProvision(tenantId, site.id, 'Enric')).rejects.toThrow(/ya se está creando/);
    // Un candado de hace más de 15 minutos (intento colgado) sí deja reanudar.
    await db.update(webSites).set({ updatedAt: new Date(Date.now() - 16 * 60_000) }).where(eq(webSites.id, site.id));
    expect((await runProvision(tenantId, site.id, 'Enric')).ok).toBe(true);
  });

  it('si la creación lanza a medias, no deja el candado puesto (pasa a «error»)', async () => {
    const site = await createSite(tenantId, { name: 'Falla', kind: 'astro', ownership: 'propia', domain: `falla-${RUN}.kijutech.com`, clientId: null }, 'Prueba');
    // Un brief JSON null (no NULL de SQL) hace fallar la creación antes de terminar.
    await db.update(webSites).set({ brief: sql`'null'::jsonb` }).where(eq(webSites.id, site.id));
    await expect(runProvision(tenantId, site.id, 'Enric')).rejects.toThrow();
    expect((await getSite(tenantId, site.id))!.status).toBe('error');
  });

  it('no acepta un cliente que no es de la cuenta', async () => {
    await expect(createSite(tenantId, { name: 'X', kind: 'wordpress', ownership: 'cliente', domain: `otro-${RUN}.example.com`, clientId: '00000000-0000-0000-0000-000000000000' }, 'Prueba')).rejects.toThrow(/no existe en esta cuenta/);
  });
});

describe('módulo Web: WordPress con el conector', () => {
  async function wpSite(ownership: 'propia' | 'cliente') {
    const site = await createSite(tenantId, { name: `WP ${ownership}`, kind: 'wordpress', ownership, domain: `wp-${ownership}-${RUN}.example.com`, clientId: null }, 'Prueba').catch(async (e) => {
      // Una web de cliente necesita cliente en el formulario; para la prueba se crea directa en la tabla.
      if (ownership !== 'cliente') throw e;
      const [row] = await db.insert(webSites).values({ tenantId, name: 'WP cliente', kind: 'wordpress', ownership: 'cliente', domain: `wp-cliente-${RUN}.example.com` }).returning();
      return row;
    });
    await rotateConnectorSecret(tenantId, site.id);
    return site;
  }

  it('lee el esquema, aplica un parche y lo comprueba descargando la página', async () => {
    const site = await wpSite('propia');
    const s = await readPageSchema(tenantId, site.id, 10);
    expect(s.builder).toBe('elementor');
    const h1 = s.nodes.find((n) => n.campo === 'title')!;
    const r = await applyPatchVerified(tenantId, site.id, 10, [{ id: h1.id, campo: h1.campo, hash_anterior: h1.hash, valor_nuevo: 'Fisioterapia deportiva' }], 'Enric');
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/Comprobado/);
    const [op] = await db.select().from(webOperations).where(eq(webOperations.id, r.operationId!));
    expect(op.by).toBe('Enric');
    expect((await readPageSchema(tenantId, site.id, 10)).nodes.find((n) => n.campo === 'title')!.texto).toBe('Fisioterapia deportiva');
    // Restaurar la copia previa deja el texto como estaba.
    const [copy] = await listBackups(tenantId, site.id, 10);
    expect((await restoreBackup(tenantId, site.id, 10, copy.id, 'Enric')).ok).toBe(true);
    expect((await readPageSchema(tenantId, site.id, 10)).nodes.find((n) => n.campo === 'title')!.texto).toBe('Bienvenido a nuestra clínica');
  });

  it('si la caché no se purga, la comprobación lo detecta (aviso, no «hecho»)', async () => {
    const site = await wpSite('propia').catch(async () => (await db.select().from(webSites).where(eq(webSites.domain, `wp-propia-${RUN}.example.com`)))[0]);
    const wp = processSimulator().wordpress.get(`https://${site.domain}`)!;
    await connection(tenantId).then((c) => c.http({ method: 'GET', url: `https://${site.domain}/servicios/`, headers: {} }));
    wp.staleCache = true;
    const s = await readPageSchema(tenantId, site.id, 20);
    const n = s.nodes.find((x) => x.texto.includes('Masaje'))!;
    const r = await applyPatchVerified(tenantId, site.id, 20, [{ id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: 'Fisioterapia invasiva' }], 'Enric');
    wp.staleCache = false;
    const [op] = await db.select().from(webOperations).where(eq(webOperations.id, r.operationId!));
    expect(['aviso', 'simulado']).toContain(op.status);
    expect(r.text).toMatch(/Comprobación:/);
    // Revisión Sonnet: si la comprobación falla, no es «hecho» (ok false) y se ofrece restaurar la copia.
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Aplicado con avisos.*restaura la copia/);
  });

  it('LÍNEA ROJA: en una web de cliente el agente nunca aplica solo, ni con la herramienta en autónomo', async () => {
    const site = await wpSite('cliente');
    const s = await readPageSchema(tenantId, site.id, 30);
    const n = s.nodes[0];
    const tool = getTool('web_wp_proponer_parche')!;
    const r = await tool.run(ctx(), { sitio: site.domain, pagina_id: 30, motivo: 'prueba', cambios: [{ id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: '<p>Cambiado</p>' }] });
    expect(r.ok).toBe(false);
    expect(r.content).toMatch(/aprobación de una persona/);
    expect((await readPageSchema(tenantId, site.id, 30)).nodes[0].texto).toBe(n.texto);
    // Tanda 2: con un nombre de persona pero sin que el núcleo diga quién decidió, no se aplica.
    const noWho = await changeExecutor('web_wp_proponer_parche')!(tenantId, { siteId: site.id, pageId: 30, ops: [{ id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: '<p>Cambiado</p>' }] }, 'Enric');
    expect(noWho.ok).toBe(false);
    expect((await readPageSchema(tenantId, site.id, 30)).nodes[0].texto).toBe(n.texto);
    // Aprobada por una persona identificada sí se aplica.
    const ok = await changeExecutor('web_wp_proponer_parche')!(tenantId, { siteId: site.id, pageId: 30, ops: [{ id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: '<p>Cambiado</p>' }] }, 'Enric', { kind: 'persona', userId: 1, clickupUserId: null });
    expect(ok.ok, ok.content).toBe(true);
    expect((await readPageSchema(tenantId, site.id, 30)).nodes[0].texto).toBe('<p>Cambiado</p>');
    // Revisión Sonnet: el plazo vencido nunca aplica en una web de cliente.
    const n2 = (await readPageSchema(tenantId, site.id, 30)).nodes[0];
    const late = await changeExecutor('web_wp_proponer_parche')!(tenantId, { siteId: site.id, pageId: 30, ownership: 'cliente', ops: [{ id: n2.id, campo: n2.campo, hash_anterior: n2.hash, valor_nuevo: '<p>Otra</p>' }] }, 'Plazo vencido');
    expect(late.ok).toBe(false);
    expect((await readPageSchema(tenantId, site.id, 30)).nodes[0].texto).toBe('<p>Cambiado</p>');
  });

  it('revisión Sonnet: lo propuesto sobre una web propia no se aplica si la web pasó a ser de un cliente', async () => {
    const [site] = await db.select().from(webSites).where(eq(webSites.domain, `wp-propia-${RUN}.example.com`));
    const n = (await readPageSchema(tenantId, site.id, 10)).nodes.find((x) => x.campo === 'title')!;
    const data = { siteId: site.id, pageId: 10, ownership: 'propia', ops: [{ id: n.id, campo: n.campo, hash_anterior: n.hash, valor_nuevo: 'Cambio' }] };
    await db.update(webSites).set({ ownership: 'cliente' }).where(eq(webSites.id, site.id));
    try {
      const r = await changeExecutor('web_wp_proponer_parche')!(tenantId, data, 'Enric');
      expect(r.ok).toBe(false);
      expect((await readPageSchema(tenantId, site.id, 10)).nodes.find((x) => x.campo === 'title')!.texto).toBe(n.texto);
    } finally {
      await db.update(webSites).set({ ownership: 'propia' }).where(eq(webSites.id, site.id));
    }
  });

  it('leer una web marca el turno como entrada no fiable (ningún cambio posterior se ejecuta solo)', async () => {
    const [site] = await db.select().from(webSites).where(eq(webSites.domain, `wp-propia-${RUN}.example.com`));
    const c = ctx();
    const r = await getTool('web_wp_esquema')!.run(c, { sitio: site.domain, pagina_id: 20 });
    expect(r.ok).toBe(true);
    expect(r.content).toMatch(/^<datos_web>/);
    expect(c.untrustedInput).toBe(true);
  });

  it('un parche con el hash viejo se rechaza en la simulación (alguien editó entre medias)', async () => {
    const [site] = await db.select().from(webSites).where(eq(webSites.domain, `wp-cliente-${RUN}.example.com`));
    const r = await getTool('web_wp_proponer_parche')!.run(ctx(), { sitio: site.domain, pagina_id: 30, motivo: 'x', cambios: [{ id: 'd4:3', campo: 'contenido', hash_anterior: '0000000000000000', valor_nuevo: 'x' }] });
    expect(r.ok).toBe(false);
    expect(r.content).toMatch(/rechazó/);
  });
});
