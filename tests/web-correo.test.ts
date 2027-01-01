// Módulo Web · ¿llegan los avisos de los formularios? Reglas, recorrido de la prueba de correo y buzón.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, findings, opsInboundEmails, projects, tenants, webSites } from '@/lib/db/schema';
import { mailSender, registerMailSender } from '@/lib/core/capabilities';
import { ingestInboundEmail } from '@/lib/operaciones/inbound-email';
import { validateInboundPayload } from '@/lib/operaciones/inbound-email-rules';
import { aCiegas, avisosFallan, diagnosticar, dominiosDe, mirados, type Salud } from '@/lib/web/diagnostico/reglas';
import { registerWebDiagnostico } from '@/lib/web/diagnostico/motor';
import { recibe, type Dns } from '@/lib/web/correo/dominios';
import { correoDe, enviarPrueba, pasadaCorreo, recibir, registerWebCorreo } from '@/lib/web/correo/prueba';
import { ASUNTO, BUZON, codigoDe, esBuzon, queToca, resumen, type EstadoCorreo } from '@/lib/web/correo/reglas';
import type { HttpFn } from '@/lib/web/http';
import { banco } from './web-hab-banco';

const AHORA = new Date('2027-01-10T12:00:00Z');
const hace = (h: number) => new Date(AHORA.getTime() - h * 3_600_000).toISOString();

describe('reglas de la prueba de correo', () => {
  it('reconoce su buzón y su código, y nada más', () => {
    const c = 'a'.repeat(32);
    expect(codigoDe(`${ASUNTO} ${c}`)).toBe(c);
    for (const x of [`${ASUNTO} ${c}b`, `${ASUNTO} `, `Hola ${c}`, `${ASUNTO} ${c} y más`]) expect(codigoDe(x)).toBeNull();
    expect(esBuzon(`Prueba <${BUZON.toUpperCase()}>`)).toBe(true);
    expect(esBuzon('agente@equipo.kijutech.com')).toBe(false);
  });
  it('espera, repite, se controla a sí mismo y solo entonces avisa', () => {
    const v = (c: EstadoCorreo) => queToca(c, AHORA);
    expect(v({})).toBe('enviar');
    expect(v({ enviada: hace(4), intento: 1 })).toBe('esperar');
    expect(v({ enviada: hace(6), intento: 1 })).toBe('enviar');
    expect(v({ enviada: hace(6), intento: 2 })).toBe('control');
    expect(v({ enviada: hace(6), intento: 2, control: { codigo: 'x', at: hace(40) } })).toBe('control');
    expect(v({ enviada: hace(6), intento: 2, control: { codigo: 'x', at: hace(1) } })).toBe('esperar');
    expect(v({ enviada: hace(60), intento: 2, control: { codigo: 'x', at: hace(30) } })).toBe('control');
    expect(v({ enviada: hace(6), intento: 2, control: { codigo: 'x', at: hace(1), llega: hace(1) } })).toBe('no_llega');
    expect(v({ enviada: hace(6), intento: 2, clase: 'clave' })).toBe('no_llega');
    expect(v({ enviada: hace(48), ultima: { at: hace(47), ok: true } })).toBe('esperar');
    expect(v({ enviada: hace(160), ultima: { at: hace(160), ok: true } })).toBe('enviar');
    expect(v({ enviada: hace(21), ultima: { at: hace(10), ok: false } })).toBe('enviar');
  });
  it('la línea de la tarjeta', () => {
    expect(resumen({})).toBeNull();
    expect(resumen({ enviada: hace(1) })?.texto).toBe('Correo: prueba enviada el 10 ene');
    expect(resumen({ enviada: hace(1), ultima: { at: hace(1), ok: true } })).toEqual({ tono: 'success', texto: 'Correo: llegó el 10 ene' });
    expect(resumen({ enviada: hace(9), ultima: { at: hace(1), ok: false } })?.tono).toBe('danger');
  });
});

describe('si un dominio recibe correo', () => {
  const no = (code: string) => () => Promise.reject(Object.assign(new Error(code), { code }));
  const r = (x: Partial<Dns>): Dns => ({ resolveMx: no('ENODATA'), resolve4: no('ENODATA'), resolve6: no('ENODATA'), ...x });
  it('solo dice que no con respuestas definitivas', async () => {
    expect(await recibe('a.es', r({ resolveMx: async () => [{ exchange: 'mx.a.es' }] }), 0)).toBe(true);
    expect(await recibe('a.es', r({ resolve4: async () => ['1.2.3.4'] }), 0)).toBe(true);
    expect(await recibe('a.es', r({}), 0)).toBe(false);
    expect(await recibe('a.es', r({ resolveMx: async () => [{ exchange: '' }], resolve4: async () => ['1.2.3.4'] }), 0)).toBe(false);
    expect(await recibe('a.es', r({ resolveMx: no('ETIMEOUT') }), 0)).toBeNull();
    expect(await recibe('a.es', r({ resolve6: no('ESERVFAIL') }), 0)).toBeNull();
    // Dos veces: la segunda dice otra cosa.
    let n = 0;
    expect(await recibe('a.es', r({ resolveMx: () => (n++ ? Promise.resolve([{ exchange: 'mx.a.es' }]) : no('ENODATA')()) }), 0)).toBe(true);
  });
});

describe('lo que cuenta el plugin de los avisos', () => {
  const envios = { bien_30: 10, mal_30: 0, ultimo_bien: hace(2), ultimo_mal: null, clase: null };
  it('un fallo suelto ya superado o un correo mal escrito no cuentan', () => {
    expect(avisosFallan(envios)).toBe(false);
    expect(avisosFallan({ ...envios, mal_30: 1, ultimo_mal: hace(5), clase: 'conexion' })).toBe(false);
    expect(avisosFallan({ ...envios, mal_30: 1, ultimo_mal: hace(1), clase: 'conexion' })).toBe(true);
    expect(avisosFallan({ ...envios, mal_30: 1, ultimo_mal: hace(1), clase: 'direccion' })).toBe(false);
    expect(avisosFallan({ ...envios, mal_30: 4, ultimo_mal: hace(5), clase: 'conexion' })).toBe(true);
  });
  const f = (x: object) => ({ plugin: 'Contact Form 7', id: '5', nombre: 'Contacto', destino: 'fijo' as const, destino_oculto: 'i…@a.es', paginas: ['/contacto/'], ...x });
  const ver = (salud: Salud, mas = {}) => diagnosticar([], salud, AHORA, mas).map((x) => x.kind);
  it('destino vacío o que no recibe', () => {
    const correo = { plugin_smtp: 'WP Mail SMTP', envios };
    expect(dominiosDe('i…@A.es, x…@b.com')).toEqual(['a.es', 'b.com']);
    expect(ver({ correo, formularios: [f({})] }, { destinos: new Map([['a.es', true]]) })).toEqual([]);
    expect(ver({ correo, formularios: [f({})] }, { destinos: new Map([['a.es', null]]) })).toEqual([]);
    expect(ver({ correo, formularios: [f({})] }, { destinos: new Map([['a.es', false]]) })).toEqual(['web.destino_no_recibe']);
    expect(ver({ correo, formularios: [f({ destino: 'no_avisa' })] }, { destinos: new Map([['a.es', false]]) })).toEqual([]);
    expect(ver({ correo, formularios: [f({ destino: 'vacio', destino_oculto: null })] })).toEqual(['web.formulario_sin_destino']);
    expect(ver({ correo, formularios: [f({ destino: 'vacio', destino_oculto: null, paginas: [] }), f({ destino: 'dinamico', destino_oculto: null }), f({ destino: undefined, destino_oculto: null })] })).toEqual([]);
  });
  it('sin plugin de correo solo se sospecha si la prueba no ha llegado', () => {
    const s: Salud = { correo: { plugin_smtp: null }, formularios: [f({})] };
    expect(ver(s)).toEqual(['web.correo_sin_configurar']);
    expect(ver(s, { correoLlega: true })).toEqual([]);
    expect(ver({ ...s, correo: { plugin_smtp: null, sustituido: true, envios: null } })).toEqual([]);
  });
  it('lo que no se ha podido mirar no se da por arreglado', () => {
    const conFallo = (ultimo_bien: string | null) => mirados(false, { correo: { envios: { bien_30: 0, mal_30: 0, ultimo_bien, ultimo_mal: hace(900), clase: 'clave' } } });
    expect(conFallo(null)).not.toContain('web.avisos_fallan');
    expect(conFallo(hace(1000))).not.toContain('web.avisos_fallan');
    expect(conFallo(hace(800))).toContain('web.avisos_fallan');
    const viejo = mirados(false, { correo: { plugin_smtp: null }, formularios: [f({ destino: undefined })] });
    expect(viejo).not.toContain('web.avisos_fallan');
    expect(viejo).not.toContain('web.formulario_sin_destino');
    expect(viejo).not.toContain('web.correo_no_llega');
    expect(mirados(false, { correo: { plugin_smtp: null, envios }, formularios: [f({})] })).toEqual(expect.arrayContaining(['web.avisos_fallan', 'web.formulario_sin_destino', 'web.destino_no_recibe']));
    expect(aCiegas({ destinos: new Map([['a.es', null]]) })).toContain('web.destino_no_recibe');
    expect(aCiegas({})).toContain('web.destino_no_recibe');
    expect(aCiegas({ destinos: new Map([['a.es', true]]) })).not.toContain('web.destino_no_recibe');
  });
});

describe('recorrido con la base de datos', { timeout: 60_000 }, () => {
  const b = banco('web-correo-test');
  const limpiar = async () => {
    const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, 'web-correo-test'));
    if (t) {
      await db.delete(opsInboundEmails).where(eq(opsInboundEmails.tenantId, t.id));
      await db.delete(projects).where(eq(projects.tenantId, t.id));
    }
    await b.limpiar();
  };
  const antes = mailSender();
  const controles: { to: { email: string }[]; subject: string }[] = [];
  const pedidos: string[] = [];
  let falla: { status: number; body: string } | null = null;
  let sale: { sale: boolean; clase: string | null } = { sale: true, clase: null };
  const http: HttpFn = async (q) => {
    if (decodeURIComponent(q.url).endsWith('/sitio')) return { status: 200, body: JSON.stringify({ protocolo: 2 }) };
    expect(decodeURIComponent(q.url)).toContain('/kijutech/v2/correo');
    if (falla) return falla;
    pedidos.push(JSON.parse(q.body!).codigo);
    return { status: 200, body: JSON.stringify(sale) };
  };
  const web = async () => (await db.select().from(webSites).where(eq(webSites.id, b.site.id)))[0];
  const correo = async () => correoDe(await web());
  const abierto = async () => (await db.select({ s: findings.status, e: findings.evidence }).from(findings).where(and(eq(findings.projectId, (await web()).projectId!), eq(findings.kind, 'web.correo_no_llega'))))[0];
  const llega = (codigo: string, para = BUZON, tenant = b.tenantId) => recibir(tenant, { to: para, subject: `${ASUNTO} ${codigo}` });
  const pasar = (horas: number) => pasadaCorreo(b.tenantId, { http, ahora: new Date(Date.now() + horas * 3_600_000) });

  beforeAll(async () => {
    registerWebDiagnostico();
    registerWebCorreo();
    await limpiar();
    await b.montar();
    registerMailSender({ send: async (_t, m) => { controles.push(m); return { providerId: 'x' }; }, domain: async () => 'equipo.kijutech.com' });
    const [c] = await db.insert(clients).values({ tenantId: b.tenantId, name: 'Cliente (prueba)' }).returning();
    const [p] = await db.insert(projects).values({ tenantId: b.tenantId, name: 'Correo (prueba)', clientId: c.id, createdBy: b.by.userId, service: 'seo' }).returning();
    await db.update(webSites).set({ projectId: p.id, checkedAt: new Date() }).where(eq(webSites.id, b.site.id));
  });
  beforeEach(async () => {
    await db.update(webSites).set({ env: { capacidades: ['correo.probar'], otra: 1 } }).where(eq(webSites.id, b.site.id));
    controles.length = pedidos.length = 0;
    sale = { sale: true, clase: null };
    falla = null;
  });
  afterAll(async () => {
    if (antes) registerMailSender(antes);
    await limpiar();
  });

  it('llega: lo apunta, el código no vale dos veces y no toca lo demás de la web', async () => {
    expect(await pasar(0)).toEqual({ enviadas: 1, fallan: 0 });
    expect((await correo()).codigos).toEqual(pedidos);
    expect(await llega(pedidos[0])).toBe(true);
    const c = await correo();
    expect(c).toMatchObject({ codigos: [], ultima: { ok: true } });
    expect((await web()).env).toMatchObject({ otra: 1 });
    await db.update(webSites).set({ env: { capacidades: ['correo.probar'], correo: { ...c, ultima: { at: c.ultima!.at, ok: false } } } }).where(eq(webSites.id, b.site.id));
    await llega(pedidos[0]);
    expect((await correo()).ultima?.ok).toBe(false);
  });
  it('si llega antes de que la web conteste, esa noticia manda', async () => {
    await enviarPrueba(await web(), async (q) => { await llega(JSON.parse(q.body!).codigo); return { status: 200, body: JSON.stringify({ sale: true }) }; });
    expect((await correo()).ultima?.ok).toBe(true);
    expect(await pasar(1)).toEqual({ enviadas: 0, fallan: 0 });
  });
  it('sale y no llega: repite, comprueba su propio buzón y solo entonces avisa; al llegar, se cierra solo', async () => {
    await pasar(0);
    expect(await pasar(2)).toEqual({ enviadas: 0, fallan: 0 });
    expect((await pasar(6)).enviadas).toBe(1);
    expect(await pasar(12)).toEqual({ enviadas: 0, fallan: 0 });
    expect(controles).toHaveLength(1);
    expect(controles[0].to).toEqual([{ email: BUZON, name: 'Prueba' }]);
    // Sin el control no se culpa a la web.
    expect((await pasar(13)).fallan).toBe(0);
    expect(await abierto()).toBeUndefined();
    await llega(codigoDe(controles[0].subject)!);
    expect((await correo()).ultima).toBeUndefined();
    expect((await pasar(13)).fallan).toBe(1);
    expect(await abierto()).toMatchObject({ s: 'abierto' });
    // Uno atrasado también vale.
    await llega(pedidos[0]);
    expect((await abierto()).s).toBe('resuelto');
    expect((await correo()).ultima?.ok).toBe(true);
  });
  it('si la web dice dos veces que no sale, avisa sin control y con el motivo', async () => {
    sale = { sale: false, clase: 'clave' };
    await pasar(0);
    await pasar(6);
    expect((await pasar(12)).fallan).toBe(1);
    expect(controles).toHaveLength(0);
    expect((await abierto()).e).toEqual({ motivo: 'la contraseña del correo no vale' });
  });
  it('si el correo se queda colgado y la web contesta a lo demás, es un fallo', async () => {
    falla = { status: 504, body: '' };
    await pasar(0);
    expect(await correo()).toMatchObject({ intento: 1, clase: 'conexion' });
    await pasar(6);
    expect((await pasar(12)).fallan).toBe(1);
    expect((await abierto()).e).toEqual({ motivo: 'la web no conecta con su servidor de correo' });
  });
  it('un cortafuegos que no deja pasar la petición no es un correo que falla', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    falla = { status: 403, body: '<html>Forbidden</html>' };
    expect(await pasar(0)).toEqual({ enviadas: 0, fallan: 0 });
    expect((await correo()).intento).toBeUndefined();
    error.mockRestore();
  });
  it('una prueba rechazada no estropea la que está en camino', async () => {
    await pasar(0);
    falla = { status: 409, body: JSON.stringify({ code: 'kiju_ocupada' }) };
    for (let i = 0; i < 5; i++) await expect(enviarPrueba(b.site, http)).rejects.toThrow();
    expect((await correo()).codigos).toEqual([pedidos[0]]);
    await llega(pedidos[0]);
    expect((await correo()).ultima?.ok).toBe(true);
  });
  it('una web que no contesta no cuenta como correo que falla', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await pasadaCorreo(b.tenantId, { http: async () => ({ status: 503, body: '' }) });
    expect(r).toEqual({ enviadas: 0, fallan: 0 });
    expect((await correo()).enviada).toBeUndefined();
    error.mockRestore();
  });
  it('sin permiso en el plugin, nada; y la web de otra cuenta no se entera', async () => {
    await pasar(0);
    await llega(pedidos[0], BUZON, '00000000-0000-4000-8000-000000000000');
    expect((await correo()).codigos).toHaveLength(1);
    await db.update(webSites).set({ env: { capacidades: [] } }).where(eq(webSites.id, b.site.id));
    expect(await pasar(0)).toEqual({ enviadas: 0, fallan: 0 });
  });
  it('el correo de prueba no se guarda ni cuenta; los demás siguen entrando igual', async () => {
    await pasar(0);
    const mail = (to: string, subject: string) => {
      const r = validateInboundPayload({ messageId: `<${subject.slice(-8)}@x>`, from: 'wordpress@web-de-cliente.es', to, subject, text: 'Hola' });
      if (!r.ok) throw new Error(r.error);
      return r.value;
    };
    expect(await ingestInboundEmail(b.tenantId, mail(BUZON, `${ASUNTO} ${pedidos[0]}`), 'resend')).toMatchObject({ ok: true, status: 'prueba' });
    expect((await correo()).ultima?.ok).toBe(true);
    expect(await ingestInboundEmail(b.tenantId, mail(BUZON, 'Spam cualquiera'), 'resend')).toMatchObject({ status: 'prueba' });
    expect(await db.select().from(opsInboundEmails).where(eq(opsInboundEmails.tenantId, b.tenantId))).toHaveLength(0);
    await ingestInboundEmail(b.tenantId, mail('agente@equipo.kijutech.com', 'Consulta'), 'resend');
    expect(await db.select().from(opsInboundEmails).where(eq(opsInboundEmails.tenantId, b.tenantId))).toHaveLength(1);
  });
});
