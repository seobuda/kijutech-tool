import { describe, expect, it } from 'vitest';
import { createWebSimulator } from '@/lib/web/sim';
import { provisionAstroSite, type ProvisionInput } from '@/lib/web/provision';
import { wpBackups, wpPageSchema, wpPatch, wpRestore, wpSiteInfo } from '@/lib/web/connector';
import { checkChange } from '@/lib/web/rules';

// Flujo completo contra el SIMULADOR (nunca sale a internet): crear una web con la plantilla y editar un WordPress con el
// conector firmado.

function setup() {
  const sim = createWebSimulator();
  sim.github.validTokens.add('gh_ok');
  sim.cloudflare.validTokens.add('cf_ok');
  sim.addZone('kijutech.com', [
    { type: 'A', name: 'kijutech.com', content: '192.0.2.10' },
    { type: 'MX', name: 'kijutech.com', content: 'smtp.google.com' },
    { type: 'TXT', name: 'kijutech.com', content: 'v=spf1 include:_spf.google.com ~all' },
    { type: 'CNAME', name: 'tienda.kijutech.com', content: 'shops.example.net' }
  ]);
  const input = (over: Partial<ProvisionInput> = {}): ProvisionInput => ({
    domain: 'fisio.kijutech.com',
    brief: { siteName: 'Fisio Sabadell', tagline: 'Fisioterapia deportiva', email: 'hola@fisio.es', heroTitle: 'Vuelve a moverte sin dolor', heroText: 'Fisioterapia deportiva en Sabadell.' },
    owner: 'seobuda',
    templateRepo: 'seobuda/kijutech-web',
    accountId: sim.cloudflare.accountId,
    githubToken: 'gh_ok',
    cloudflareToken: 'cf_ok',
    buildsApi: false,
    state: {},
    sleep: async () => undefined,
    ...over
  });
  return { sim, input };
}

describe('crear una web nueva (plantilla Astro + Keystatic + Cloudflare)', () => {
  it('crea el repo desde la plantilla, ajusta los archivos y deja las tareas humanas claras', async () => {
    const { sim, input } = setup();
    const out = await provisionAstroSite(input(), sim.http);
    expect(out.ok).toBe(true);
    expect(out.steps.map((s) => `${s.step}:${s.status}`)).toEqual(['dns:ok', 'repo:ok', 'archivos:ok', 'despliegue:aviso', 'keystatic:aviso']);
    const repo = sim.github.repos.get('seobuda/web-fisio-kijutech-com')!;
    expect(repo.get('keystatic.config.ts')!.text).toContain("repo: 'seobuda/web-fisio-kijutech-com'");
    expect(repo.get('astro.config.mjs')!.text).toContain("site: 'https://fisio.kijutech.com'");
    expect(repo.get('wrangler.jsonc')!.text).toContain('"pattern": "fisio.kijutech.com", "custom_domain": true');
    expect(JSON.parse(repo.get('src/content/home.json')!.text).heroTitle).toBe('Vuelve a moverte sin dolor');
    expect(JSON.parse(repo.get('src/content/settings.json')!.text).siteName).toBe('Fisio Sabadell');
    // La plantilla no se toca.
    expect(sim.github.repos.get('seobuda/kijutech-web')!.get('keystatic.config.ts')!.text).toContain("repo: 'seobuda/kijutech-web'");
    expect(out.humanTasks.map((t) => t.title)).toEqual(['Conectar seobuda/web-fisio-kijutech-com con Workers Builds', 'Activar Keystatic en fisio.kijutech.com']);
    expect(out.humanTasks[1].steps.join(' ')).toMatch(/SECRET \(no Text\)/);
    expect(out.urls).toEqual({ site: 'https://fisio.kijutech.com', keystatic: 'https://fisio.kijutech.com/keystatic', repo: 'https://github.com/seobuda/web-fisio-kijutech-com' });
    // Nunca escribe DNS ni sale del simulador.
    expect(sim.log.some((r) => r.url.includes('dns_records') && r.method !== 'GET')).toBe(false);
    expect(sim.log.every((r) => r.url.startsWith('https://api.github.com/') || r.url.startsWith('https://api.cloudflare.com/client/v4/'))).toBe(true);
  });

  it('con «buildsApi» conecta Workers Builds por API (sin verificar con una cuenta real)', async () => {
    const { sim, input } = setup();
    const out = await provisionAstroSite(input({ buildsApi: true }), sim.http);
    expect(out.steps.find((s) => s.step === 'despliegue')?.status).toBe('ok');
    expect(sim.cloudflare.triggers).toHaveLength(1);
    expect(out.humanTasks.map((t) => t.title)).toEqual(['Activar Keystatic en fisio.kijutech.com']);
  });

  it('si el nombre ya sirve otra cosa (CNAME), se para ANTES de crear nada', async () => {
    const { sim, input } = setup();
    const out = await provisionAstroSite(input({ domain: 'tienda.kijutech.com' }), sim.http);
    expect(out.ok).toBe(false);
    expect(out.steps).toEqual([expect.objectContaining({ step: 'dns', status: 'error' })]);
    expect(out.steps[0].detail).toMatch(/CNAME/);
    expect(sim.github.repos.has('seobuda/web-tienda-kijutech-com')).toBe(false);
  });

  it('dominio fuera de la cuenta de Cloudflare: se para y lo dice', async () => {
    const { sim, input } = setup();
    const out = await provisionAstroSite(input({ domain: 'cliente-nuevo.es' }), sim.http);
    expect(out.ok).toBe(false);
    expect(out.steps[0].detail).toMatch(/no está en la cuenta de Cloudflare/);
  });

  it('es idempotente: repetir tras un fallo salta lo hecho y no duplica el repo', async () => {
    const { sim, input } = setup();
    const first = await provisionAstroSite(input(), sim.http);
    const again = await provisionAstroSite(input({ state: first.state }), sim.http);
    expect(again.ok).toBe(true);
    expect(again.steps.map((s) => `${s.step}:${s.status}`)).toEqual(['dns:ok', 'repo:saltado', 'archivos:saltado', 'despliegue:aviso', 'keystatic:aviso']);
  });

  it('un repo con ese nombre que no creó este proceso no se toca', async () => {
    const { sim, input } = setup();
    sim.github.repos.set('seobuda/web-fisio-kijutech-com', new Map());
    const out = await provisionAstroSite(input(), sim.http);
    expect(out.ok).toBe(false);
    expect(out.steps.at(-1)?.detail).toMatch(/no se toca/);
  });

  it('token de GitHub malo: error claro, sin seguir', async () => {
    const { sim, input } = setup();
    const out = await provisionAstroSite(input({ githubToken: 'malo' }), sim.http);
    expect(out.ok).toBe(false);
    expect(out.steps.at(-1)).toMatchObject({ step: 'repo', status: 'error' });
    expect(out.steps.at(-1)?.detail).toMatch(/token de GitHub no es válido/);
  });
});

describe('editar un WordPress con el conector firmado (simulador)', () => {
  const ELEMENTOR = JSON.stringify([{ id: 'h1', elType: 'widget', widgetType: 'heading', settings: { title: 'Fisioterapia en Sabadell' }, elements: [] }]);
  function wp() {
    const sim = createWebSimulator();
    const site = sim.addWordPress('https://web-propia.example.com', 'kiju_test', 's'.repeat(64), {
      10: { title: 'Inicio', path: '/', content: '', elementorData: ELEMENTOR, editMode: 'builder' }
    });
    return { sim, site, conn: { origin: 'https://web-propia.example.com', keyId: 'kiju_test', secret: 's'.repeat(64) } };
  }

  it('lee la información y el esquema, simula, aplica con copia previa, verifica y restaura', async () => {
    const { sim, site, conn } = wp();
    expect((await wpSiteInfo(sim.http, conn)).connector).toBe('1.0.0');
    const schema = await wpPageSchema(sim.http, conn, 10);
    expect(schema.builder).toBe('elementor');
    const node = schema.nodes[0];
    const ops = [{ id: node.id, campo: node.campo, hash_anterior: node.hash, valor_nuevo: 'Fisioterapia deportiva en Sabadell' }];

    const dry = await wpPatch(sim.http, conn, 10, ops, true);
    expect(dry).toMatchObject({ ok: true, simulado: true });
    expect(site.pages.get(10)!.elementorData).toBe(ELEMENTOR);

    const applied = await wpPatch(sim.http, conn, 10, ops, false);
    expect(applied.ok).toBe(true);
    expect(applied.copia_id).toMatch(/^copia_/);
    expect(site.purges).toContain(10);
    const html = (await sim.http({ method: 'GET', url: 'https://web-propia.example.com/', headers: {} })).body;
    expect(checkChange(html, applied.cambios).ok).toBe(true);

    // El mismo parche otra vez ya no vale (el hash cambió).
    await expect(wpPatch(sim.http, conn, 10, ops, false)).rejects.toThrow(/422/);

    const { copias } = await wpBackups(sim.http, conn, 10);
    expect(copias).toHaveLength(1);
    await wpRestore(sim.http, conn, 10, copias[0].id);
    expect(site.pages.get(10)!.elementorData).toBe(ELEMENTOR);
  });

  it('una firma con otro secreto se rechaza', async () => {
    const { sim, conn } = wp();
    await expect(wpSiteInfo(sim.http, { ...conn, secret: 'x'.repeat(64) })).rejects.toThrow(/rechazó la firma/);
  });

  it('si la caché no se purga, la verificación lo detecta', async () => {
    const { sim, site, conn } = wp();
    site.staleCache = true;
    await sim.http({ method: 'GET', url: 'https://web-propia.example.com/', headers: {} });
    const node = (await wpPageSchema(sim.http, conn, 10)).nodes[0];
    const applied = await wpPatch(sim.http, conn, 10, [{ id: node.id, campo: node.campo, hash_anterior: node.hash, valor_nuevo: 'Texto nuevo de la portada' }], false);
    const html = (await sim.http({ method: 'GET', url: 'https://web-propia.example.com/', headers: {} })).body;
    expect(checkChange(html, applied.cambios).ok).toBe(false);
  });
});
