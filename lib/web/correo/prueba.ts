import 'server-only';

// Módulo Web · la prueba de correo de cada web (1 ene 2027). La web manda un código a un buzón de Kijutech y Brain espera a verlo.
// No usa IA, no rellena formularios y no escribe a nadie más. El estado va en web_sites.env.correo, sin tabla nueva.
import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, webSites, type WebSite } from '@/lib/db/schema';
import { mailSender, registerInboundProbe } from '@/lib/core/capabilities';
import { syncFindings } from '@/lib/core/findings';
import { registerJobKind, registerProcess } from '@/lib/core/jobs';
import type { HttpFn } from '@/lib/web/http';
import { connection, connectorFor, getSite, getWebSettings, WebError } from '@/lib/web/store';
import { ConectorError, leerSitio, llamar, sabe } from '@/lib/web/runs/protocolo';
import { ASUNTO, BUZON, CADUCA_H, CLASES, codigoDe, esBuzon, esperando, queToca, type EstadoCorreo } from './reglas';

export const CORREO = 'web.correo';
const NO_LLEGA = 'web.correo_no_llega';

export const correoDe = (s: Pick<WebSite, 'env'>): EstadoCorreo => ((s.env as Record<string, unknown> | null)?.correo as EstadoCorreo | undefined) ?? {};
export const puedeProbar = (s: Pick<WebSite, 'env'>): boolean => sabe(((s.env as Record<string, unknown> | null)?.capacidades as string[] | undefined) ?? [], ['correo.probar']);

/** Funde unas claves dentro de env.correo sin pisar lo que otro proceso haya escrito en las demás. */
const poner = (id: string, c: Partial<EstadoCorreo>, si = sql`true`) =>
  db.update(webSites).set({ env: sql`jsonb_set(coalesce(${webSites.env}, '{}'::jsonb), '{correo}', coalesce(${webSites.env}->'correo', '{}'::jsonb) || ${JSON.stringify(c)}::jsonb)` }).where(and(eq(webSites.id, id), si)).returning({ id: webSites.id });

/** Abre o cierra el fallo. Sin proyecto no hay dónde apuntarlo: se ve en la tarjeta de la web. */
async function apuntar(site: Pick<WebSite, 'id' | 'tenantId' | 'projectId'>, mal: EstadoCorreo['clase'] | false): Promise<void> {
  if (!site.projectId) return;
  await syncFindings(site.tenantId, site.projectId, CORREO, mal === false ? [] : [{ kind: NO_LLEGA, dedupeKey: NO_LLEGA, url: null, value: null, evidence: { motivo: mal ? (CLASES[mal] ?? CLASES.otro) : 'sale de la web y no llega' } }], [NO_LLEGA]);
}

/** Pide la prueba a la web. El código se guarda antes: el correo puede llegar antes que la respuesta. */
export async function enviarPrueba(site: WebSite, http: HttpFn): Promise<{ sale: boolean; clase: string | null }> {
  const conn = connectorFor(site);
  if (!conn) throw new WebError('La web no está conectada.');
  const codigo = randomBytes(16).toString('hex');
  const ahora = new Date().toISOString();
  // Se añade en la propia base de datos: el botón y la pasada pueden coincidir y ninguno debe borrar el código del otro.
  const lista = sql`coalesce(${webSites.env}->'correo'->'codigos', '[]'::jsonb)`;
  const [fila] = await db.update(webSites).set({
    env: sql`jsonb_set(coalesce(${webSites.env}, '{}'::jsonb), '{correo}', coalesce(${webSites.env}->'correo', '{}'::jsonb) || jsonb_build_object('pedida', ${ahora}::text, 'codigos', (CASE WHEN jsonb_array_length(${lista}) >= 4 THEN ${lista} - 0 ELSE ${lista} END) || to_jsonb(${codigo}::text)))`
  }).where(eq(webSites.id, site.id)).returning();
  if (!fila) throw new WebError('Esa web no existe.');
  const c = correoDe(fila);
  const intento = (esperando(c) ? (c.intento ?? 0) : 0) + 1;
  const r = await llamar<{ sale?: boolean; clase?: string | null }>(http, conn, '/correo', { codigo }, 90_000).catch(async (e) => {
    // Se acabó el tiempo y la web contesta a lo demás: el colgado es su correo. Un cortafuegos contesta otra cosa.
    if (e instanceof ConectorError && [0, 502, 504, 524].includes(e.status) && (await leerSitio(http, conn).then(() => true, () => false))) return { sale: false, clase: 'conexion' };
    if (e instanceof ConectorError && e.code) await db.update(webSites).set({ env: sql`jsonb_set(${webSites.env}, '{correo,codigos}', ${lista} - ${codigo}::text)` }).where(eq(webSites.id, site.id));
    throw e;
  });
  const clase = r.sale ? null : String(r.clase ?? 'otro').replace(/[^a-z]/g, '').slice(0, 20) || 'otro';
  // Si ya ha llegado mientras tanto, esa noticia manda.
  await poner(site.id, { enviada: ahora, intento, clase }, sql`coalesce(${webSites.env}->'correo'->'codigos', '[]'::jsonb) ? ${codigo}`);
  return { sale: Boolean(r.sale), clase };
}

/** ¿Es un correo de prueba? Todo lo que va a ese buzón se queda aquí: si el código no vale, se tira sin guardar nada. */
export async function recibir(tenantId: string, m: { to: string; subject: string }): Promise<boolean> {
  if (!esBuzon(m.to)) return false;
  const codigo = codigoDe(m.subject);
  if (!codigo) return true;
  const correo = sql`${webSites.env}->'correo'`;
  const ahora = new Date().toISOString();
  const suya = eq(webSites.tenantId, tenantId);
  const viva = sql`coalesce((${correo}->>'pedida')::timestamptz, now()) > now() - make_interval(hours => ${CADUCA_H})`;
  const [site] = await db.update(webSites)
    .set({ env: sql`jsonb_set(${webSites.env}, '{correo}', ${correo} || ${JSON.stringify({ codigos: [], enviada: ahora, intento: 0, clase: null, control: null, ultima: { at: ahora, ok: true } })}::jsonb)` })
    .where(and(suya, sql`${correo}->'codigos' ? ${codigo}`, viva)).returning();
  if (site) { await apuntar(site, false); return true; }
  await db.update(webSites).set({ env: sql`jsonb_set(${webSites.env}, '{correo,control,llega}', to_jsonb(${ahora}::text))` }).where(and(suya, sql`${correo}->'control'->>'codigo' = ${codigo}`));
  return true;
}

/** Brain se escribe a sí mismo: si esto tampoco llega, el que falla es su buzón y no la web. */
async function mandarControl(tenantId: string, siteId: string): Promise<boolean> {
  const mail = mailSender();
  if (!mail) return false;
  const codigo = randomBytes(16).toString('hex');
  await poner(siteId, { control: { codigo, at: new Date().toISOString() } });
  await mail.send(tenantId, { to: [{ email: BUZON, name: 'Prueba' }], cc: [], subject: `${ASUNTO} ${codigo}`, text: 'Control automático de Brain.', messageId: `<${codigo}@${await mail.domain(tenantId)}>`, idempotencyKey: `web-correo-${codigo}` });
  return true;
}

export async function pasadaCorreo(tenantId: string, dep: { http?: HttpFn; ahora?: Date; latido?: () => Promise<unknown>; signal?: AbortSignal } = {}): Promise<{ enviadas: number; fallan: number }> {
  const r = { enviadas: 0, fallan: 0 };
  const s = await getWebSettings(tenantId);
  if (!dep.http && (!s.enabled || s.mode !== 'real')) return r;
  const http = dep.http ?? (await connection(tenantId)).http;
  const ahora = dep.ahora ?? new Date();
  const sites = await db.select({ id: webSites.id }).from(webSites).where(and(eq(webSites.tenantId, tenantId), eq(webSites.kind, 'wordpress'), isNotNull(webSites.checkedAt), isNotNull(webSites.connectorSecret), sql`${webSites.status} <> 'pausada'`));
  for (const { id } of sites) {
    if (dep.signal?.aborted || r.enviadas >= 20) break;
    // Se vuelve a leer: con varias webs, la prueba puede haber llegado o alguien haber pulsado el botón.
    const site = await getSite(tenantId, id);
    if (!site || !puedeProbar(site)) continue;
    await dep.latido?.();
    try {
      const c = correoDe(site);
      const toca = queToca(c, ahora);
      if (toca === 'enviar') {
        await enviarPrueba(site, http);
        r.enviadas++;
      } else if (toca === 'control') {
        if (c.control && Date.parse(c.control.at) > Date.parse(c.enviada!)) console.error('[web.correo] el buzón de pruebas de Brain no recibe');
        await mandarControl(tenantId, site.id);
      } else if (toca === 'no_llega') {
        // Solo si sigue esperando: puede haber llegado hace un segundo.
        const [suya] = await poner(site.id, { ultima: { at: ahora.toISOString(), ok: false, clase: c.clase ?? null } }, sql`${webSites.env}->'correo'->>'enviada' = ${c.enviada!}`);
        if (suya) { await apuntar(site, c.clase ?? null); r.fallan++; }
      }
    } catch (e) {
      console.error('[web.correo]', site.domain, e instanceof Error ? e.message : e);
    }
  }
  return r;
}

/** El botón «Probar el correo». */
export async function probarAhora(tenantId: string, siteId: string): Promise<string> {
  const site = await getSite(tenantId, siteId);
  if (!site) throw new WebError('Esa web no existe.');
  if (!puedeProbar(site)) throw new WebError('Enciende «Correo» en WordPress → Ajustes → Kijutech Connector y pulsa «Probar conexión».');
  const { http, mode } = await connection(tenantId);
  if (mode !== 'real') throw new WebError('Las webs están en modo simulado: no se envía nada.');
  const r = await enviarPrueba(site, http).catch((e) => {
    throw e instanceof ConectorError ? new WebError(e.code === 'kiju_ocupada' ? 'Ya se ha enviado una prueba hace poco. Espera diez minutos.' : e.message) : e;
  });
  if (!r.sale) throw new WebError(`La prueba no ha salido: ${CLASES[r.clase ?? 'otro'] ?? CLASES.otro}. Revisa el plugin de envío de correo en WordPress.`);
  return 'Prueba enviada. Si llega, lo verás aquí en unos minutos. Si no, Brain lo dirá mañana.';
}

let hecho = false;
export function registerWebCorreo(): void {
  if (hecho) return;
  hecho = true;
  registerInboundProbe('web.correo', recibir);
  registerJobKind({ kind: CORREO, timeoutS: 900, maxConcurrent: 1, maxAttempts: 1, run: async (ctx) => pasadaCorreo(ctx.tenantId, { latido: () => ctx.heartbeat().catch(() => undefined), signal: ctx.signal }) });
  registerProcess({ key: CORREO, scopeType: 'cuenta', label: 'Prueba de correo de las webs conectadas', defaultEveryMinutes: 180, enqueue: () => ({ kind: CORREO, priority: 8 }) });
}
