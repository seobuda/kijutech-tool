import 'server-only';

// SEO · webs que pueden enlazar al cliente (2 ene 2027; docs/web/habilidades/PLAN-IA-Y-AUTORIDAD.md, I3). Brain abre la web, decide si
// tiene sentido, escribe el mensaje y comprueba si el enlace aparece. Enviarlo es siempre de una persona. Solo se miran la página
// indicada y la portada: no se rastrea la web de otros.
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientCompetitors, projects, seoContentPages, seoLinkSnapshots, seoLinkTargets, tenants, type SeoLinkTarget } from '@/lib/db/schema';
import { registerScheduled, serpSource } from '@/lib/core/capabilities';
import { enqueueJob, registerJobKind } from '@/lib/core/jobs';
import { fetchPublic, readCapped } from '@/lib/core/net';
import { isBudgetError } from '@/lib/ai/budget';
import { COSTE_PAGINA, spend } from '@/lib/seo/autoridad/autoridad';
import { host } from '@/lib/seo/expediente/rules';
import { pageName } from '@/lib/seo/inventario/vista';
import { paginasQueSobran } from '@/lib/seo/paginas/datos';
import { urlKey } from '@/lib/seo/inventario/rules';
import { getAiPanelView } from '@/lib/seo/panel-ia/panel';
import { negocioDe } from '@/lib/seo/prepara/datos';
import { deFuera, delNegocio, escribir, type Quien } from '@/lib/seo/prepara/ia';
import { sinPersonales } from '@/lib/seo/prepara/rules';
import { projectBasics } from '@/lib/seo/posiciones/posiciones';
import { contactoDe, enlaceA, EN_MARCHA, fallosEnlace, MAX_EN_MARCHA, montar, mejorOrigen, mejorPrimero, noSeEscribe, porQueNo, PROMPT_ENLACE, recordatorio, textoDe, tocaCerrar, tocaRecordar, vendeEnlaces, type Mensaje, type Origen } from '@/lib/seo/enlaces/rules';

export const ENLACE_JOB = 'seo.enlace';
const UA = 'Mozilla/5.0 (compatible; KijutechBot/1.0; +https://kijutech.com)';
const SIN_TOPE = `Ya hay ${MAX_EN_MARCHA} webs en marcha. Termina o descarta alguna.`;
type Res = { ok: true; message?: string } | { ok: false; error: string };

async function bajar(url: string): Promise<{ url: string; html: string } | null> {
  try {
    const r = await fetchPublic(url, { headers: { 'user-agent': UA, accept: 'text/html,*/*;q=0.5' }, signal: AbortSignal.timeout(15_000) });
    if ('error' in r) return null;
    if (!r.res.ok) void r.res.body?.cancel().catch(() => undefined);
    if (r.res.status === 404 || r.res.status === 410) return { url: r.url, html: '' }; // esa página ya no existe
    return r.res.ok ? { url: r.url, html: new TextDecoder('utf-8').decode(await readCapped(r.res, 800_000)) } : null;
  } catch {
    return null;
  }
}
const portada = (u: string) => new URL('/', u).href;
/** La página indicada y la portada, sin repetir. */
async function mirar(url: string): Promise<{ url: string; html: string }[]> {
  const a = await bajar(url);
  const b = url === portada(url) ? null : await bajar(portada(url));
  return [a, b].filter((x): x is { url: string; html: string } => Boolean(x));
}
const mia = (t: Pick<SeoLinkTarget, 'id' | 'tenantId'>) => and(eq(seoLinkTargets.id, t.id), eq(seoLinkTargets.tenantId, t.tenantId));
/** Solo si sigue en el estado en que se leyó: una persona puede descartarla mientras Brain la mira. */
const pon = async (t: Pick<SeoLinkTarget, 'id' | 'tenantId' | 'status'>, set: Partial<typeof seoLinkTargets.$inferInsert>): Promise<boolean> =>
  (await db.update(seoLinkTargets).set({ ...set, updatedAt: new Date() }).where(and(mia(t), eq(seoLinkTargets.status, t.status))).returning({ id: seoLinkTargets.id })).length > 0;

async function rivales(tenantId: string, projectId: string): Promise<Set<string>> {
  const rows = await db.select({ d: clientCompetitors.domain }).from(clientCompetitors).innerJoin(projects, eq(projects.clientId, clientCompetitors.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId), eq(clientCompetitors.status, 'confirmado')));
  return new Set(rows.map((r) => host(r.d)).filter((x): x is string => Boolean(x)));
}
async function enMarcha(tenantId: string, projectId: string): Promise<number> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(seoLinkTargets).where(and(eq(seoLinkTargets.tenantId, tenantId), eq(seoLinkTargets.projectId, projectId), inArray(seoLinkTargets.status, EN_MARCHA)));
  return Number(n);
}
const encolar = (tenantId: string, projectId: string, id: string) => enqueueJob({ tenantId, kind: ENLACE_JOB, payload: { projectId, id }, scopeType: 'proyecto', scopeId: projectId, priority: 4, dedupeKey: `${ENLACE_JOB}:${id}` });

export async function anadir(tenantId: string, projectId: string, url: string, relacion: string, by: string): Promise<Res> {
  const u = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
  const d = URL.canParse(u) ? host(u) : null;
  if (!d || !d.includes('.')) return { ok: false, error: 'Escribe la dirección de la web. Por ejemplo, gremiodepintores.es.' };
  const basics = await projectBasics(tenantId, projectId);
  if (!basics?.domain) return { ok: false, error: 'El proyecto no tiene web. Ponla en la ficha del cliente.' };
  if (d === basics.domain) return { ok: false, error: 'Esa es la web del cliente.' };
  if ((await rivales(tenantId, projectId)).has(d)) return { ok: false, error: 'Es competencia confirmada del cliente.' };
  if ((await enMarcha(tenantId, projectId)) >= MAX_EN_MARCHA) return { ok: false, error: SIN_TOPE };
  const [r] = await db.insert(seoLinkTargets).values({ tenantId, projectId, domain: d, origin: 'mano', theirUrl: u.slice(0, 2000), note: relacion.trim().slice(0, 300) || null, createdBy: by }).onConflictDoNothing().returning({ id: seoLinkTargets.id });
  if (!r) return { ok: false, error: `${d} ya está en la lista.` };
  await encolar(tenantId, projectId, r.id);
  return { ok: true, message: 'Brain está mirando esa web.' };
}

/** Elige webs de lo que ya se sabe: enlazan a la competencia o las citan los asistentes de IA. Como mucho cinco cada vez. */
export async function buscar(tenantId: string, projectId: string, by: string): Promise<Res> {
  const caben = Math.min(5, MAX_EN_MARCHA - (await enMarcha(tenantId, projectId)));
  if (caben <= 0) return { ok: false, error: SIN_TOPE };
  const [[foto], ia, fuera, ya, basics] = await Promise.all([
    db.select({ gap: seoLinkSnapshots.gap }).from(seoLinkSnapshots).where(and(eq(seoLinkSnapshots.tenantId, tenantId), eq(seoLinkSnapshots.projectId, projectId), eq(seoLinkSnapshots.isClient, true))).orderBy(desc(seoLinkSnapshots.month)).limit(1),
    getAiPanelView(tenantId, projectId),
    rivales(tenantId, projectId),
    db.select({ d: seoLinkTargets.domain }).from(seoLinkTargets).where(and(eq(seoLinkTargets.tenantId, tenantId), eq(seoLinkTargets.projectId, projectId))),
    projectBasics(tenantId, projectId)
  ]);
  if (!basics?.domain) return { ok: false, error: 'El proyecto no tiene web. Ponla en la ficha del cliente.' };
  const no = new Set([...fuera, ...ya.map((x) => x.d), basics.domain]);
  const salen: { d: string; origin: Origen }[] = [];
  for (const x of [...[...(foto?.gap ?? [])].sort(mejorPrimero).map((g) => ({ d: g.domain, origin: 'competencia' as const })), ...ia.citadas.map((c) => ({ d: c.web, origin: 'ia' as const }))]) {
    if (salen.length >= caben) break;
    if (no.has(x.d) || noSeEscribe(x.d)) continue;
    no.add(x.d);
    salen.push(x);
  }
  if (!salen.length) return { ok: false, error: 'No hay webs nuevas que mirar. Enciende Autoridad, activa preguntas en Asistentes de IA o añade una a mano.' };
  const filas = await db.insert(seoLinkTargets).values(salen.map((s) => ({ tenantId, projectId, domain: s.d, origin: s.origin, theirUrl: `https://${s.d}/`, createdBy: by }))).onConflictDoNothing().returning({ id: seoLinkTargets.id });
  for (const f of filas) await encolar(tenantId, projectId, f.id);
  return { ok: true, message: filas.length === 1 ? 'Brain está mirando una web.' : `Brain está mirando ${filas.length} webs.` };
}

export type Encargo = { negocio: string; cliente: string; agencia: string; relacion: string | null; /** Su página ya enlaza a la competencia: a quién y con qué texto. */ enlaza?: { a: string; texto: string | null } | null; suya: { url: string; texto: string }[]; nuestras: { url: string; titulo: string }[] };
/** La parte con IA, sin base de datos: así se examina con casos fijos. */
export async function redactar(q: Quien, e: Encargo): Promise<{ no: string } | { ourUrl: string; reason: string; draft: Mensaje }> {
  const datos = [
    delNegocio(`Agencia que escribe: ${e.agencia}\n${e.negocio}${e.relacion ? `\nRelación con la otra web, según la agencia: ${e.relacion}` : ''}`),
    `Páginas del cliente:\n${deFuera(e.nuestras.map((p, i) => `${i + 1}. ${p.titulo}`).join('\n'))}`,
    ...(e.enlaza ? [`La primera página de la otra web ya enlaza a ${e.enlaza.a}, una web parecida a la del cliente.${e.enlaza.texto ? ` Texto de ese enlace:\n${deFuera(e.enlaza.texto.slice(0, 200))}` : ''}`] : []),
    ...e.suya.map((s) => `La otra web, ${s.url}:\n${deFuera(s.texto)}`)
  ].join('\n\n');
  const { piezas, crudo } = await escribir(
    q, PROMPT_ENLACE, datos,
    (r) => (porQueNo(r) ? [] : [{ id: 'asunto', texto: String(r.asunto ?? '').trim() }, { id: 'mensaje', texto: String(r.mensaje ?? '').trim() }]),
    (p) => fallosEnlace(p, datos, [e.agencia, e.cliente])
  );
  if (!Object.keys(crudo).length) throw new Error('La IA no ha devuelto una respuesta que se pueda leer');
  const no = porQueNo(crudo);
  if (no) return { no };
  const nuestra = e.nuestras[Number(crudo.pagina) - 1];
  const [asunto, mensaje] = ['asunto', 'mensaje'].map((id) => piezas.find((p) => p.id === id)?.texto);
  if (!nuestra || !asunto || !mensaje) return { no: 'El mensaje que ha escrito Brain no pasa el control. Prueba otra vez.' };
  const ca = crudo.idioma === 'ca';
  return { ourUrl: nuestra.url, reason: String(crudo.motivo ?? '').trim().slice(0, 300), draft: { asunto, texto: montar(mensaje, nuestra.url, e.agencia, e.cliente, ca), ...(ca ? { ca } : {}) } };
}

/** Desde qué página enlaza a la competencia: se juzga esa, no la portada. Si no se sabe o no cabe en el tope, se sigue con la portada. */
async function desdeDonde(t: SeoLinkTarget): Promise<{ url: string; enlaza: { a: string; texto: string | null } | null; suyos: string[] } | null> {
  const pagesFrom = serpSource()?.links?.pagesFrom;
  if (t.origin !== 'competencia') return null;
  const [foto] = await db.select({ gap: seoLinkSnapshots.gap }).from(seoLinkSnapshots).where(and(eq(seoLinkSnapshots.tenantId, t.tenantId), eq(seoLinkSnapshots.projectId, t.projectId), eq(seoLinkSnapshots.isClient, true))).orderBy(desc(seoLinkSnapshots.month)).limit(1);
  const suyos = (foto?.gap ?? []).find((g) => g.domain === t.domain)?.linksTo.slice(0, 2) ?? [];
  // Mirada otra vez: la página ya se sabe y no se paga de nuevo. A quién enlaza se ve al abrirla.
  if (t.theirUrl !== portada(t.theirUrl)) return { url: t.theirUrl, enlaza: null, suyos };
  if (!pagesFrom) return null;
  for (const a of suyos) {
    const r = await spend(t.tenantId, t.projectId, `página de ${t.domain}`, COSTE_PAGINA, () => pagesFrom(t.tenantId, a, t.domain)).catch((e) => { console.error('[seo] página que enlaza:', t.domain, e instanceof Error ? e.message : e); return null; });
    const p = r && mejorOrigen(r.pages, t.domain);
    if (p) return { url: p.url.slice(0, 2000), enlaza: { a, texto: p.anchor }, suyos };
  }
  return null;
}

async function preparar(tenantId: string, projectId: string, id: string): Promise<Record<string, unknown>> {
  const [t] = await db.select().from(seoLinkTargets).where(and(eq(seoLinkTargets.id, id), eq(seoLinkTargets.tenantId, tenantId), eq(seoLinkTargets.projectId, projectId))).limit(1);
  if (!t || t.status !== 'mirando') return { skipped: true };
  const descarta = async (reason: string) => { await pon(t, { status: 'descartada', reason, draft: null }); return { descartada: reason }; };
  if (noSeEscribe(t.domain)) return descarta('Es un medio muy grande o una administración: un mensaje así no funciona.');
  const origen = await desdeDonde(t);
  if (origen) await pon(t, { theirUrl: origen.url });
  const [basics, negocio, abiertas, [agencia], sobran] = await Promise.all([
    projectBasics(tenantId, projectId), negocioDe(tenantId, projectId), mirar(origen?.url ?? t.theirUrl),
    db.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1), paginasQueSobran(tenantId, projectId)
  ]);
  if (!basics?.domain || !negocio) return descarta('El proyecto no tiene web o cliente.');
  const vistas = abiertas.filter((v) => v.html);
  if (!vistas.length) return descarta('Su web no se abre o no deja leerse.');
  for (const v of vistas) {
    const ya = enlaceA(v.html, v.url, basics.domain);
    if (ya) { await pon(t, { status: 'conseguida', foundUrl: v.url, nofollow: ya.nofollow, checkedAt: new Date(), reason: 'Ya enlazaba al cliente.' }); return { conseguida: v.url }; }
  }
  const suya = origen && vistas[0].url !== portada(vistas[0].url) ? vistas[0] : null;
  const visto = suya && !origen!.enlaza ? origen!.suyos.find((a) => enlaceA(suya.html, suya.url, a)) : null;
  const enlaza = suya ? (origen!.enlaza ?? (visto ? { a: visto, texto: null } : null)) : null;
  const textos = vistas.map((v) => ({ url: v.url, texto: sinPersonales(textoDe(v.html).slice(0, 9000), '').slice(0, 7000) }));
  if (textos.some((x) => vendeEnlaces(x.texto))) return descarta('Vende enlaces a la vista, y Google lo penaliza.');
  const paginas = await db.select({ url: seoContentPages.url, title: seoContentPages.title, h1: seoContentPages.h1 }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true))).orderBy(sql`${seoContentPages.impressions} desc nulls last`, asc(seoContentPages.url)).limit(150);
  const nuestras = paginas.filter((p) => !sobran.has(urlKey(p.url))).map((p) => ({ url: p.url, titulo: pageName(p).slice(0, 120) }));
  if (!nuestras.length) return descarta('Falta el mapa de contenidos del cliente. Actualízalo y prueba otra vez.');
  try {
    const r = await redactar({ tenantId, projectId }, { negocio: negocio.texto, cliente: negocio.nombre, agencia: agencia?.name ?? 'Kijutech', relacion: t.note, enlaza, suya: textos, nuestras });
    if ('no' in r) return descarta(r.no);
    await pon(t, { status: 'lista', ...r, contactUrl: vistas.map((v) => contactoDe(v.html, v.url)).find(Boolean) ?? null });
    return { lista: r.ourUrl };
  } catch (e) {
    await descarta(isBudgetError(e) ? 'Se ha llegado al tope de gasto de IA. Prueba más tarde.' : 'No se ha podido preparar. Prueba otra vez.');
    throw e;
  }
}

/** ¿Está ya el enlace? Si su web no se abre, no se saca ninguna conclusión. */
export async function comprobar(t: SeoLinkTarget): Promise<'conseguida' | 'no' | 'sin_ver'> {
  const basics = await projectBasics(t.tenantId, t.projectId);
  const vistas = basics?.domain ? await mirar(t.foundUrl ?? t.theirUrl) : [];
  for (const v of vistas) {
    const l = enlaceA(v.html, v.url, basics!.domain!);
    if (l) { await pon(t, { status: 'conseguida', foundUrl: v.url, nofollow: l.nofollow, checkedAt: new Date() }); return 'conseguida'; }
  }
  // Un enlace que estaba solo se da por perdido si se ha podido abrir la página donde estaba.
  const perdida = t.status === 'conseguida' && vistas.some((v) => urlKey(v.url) === urlKey(t.foundUrl ?? ''));
  await pon(t, { checkedAt: new Date(), ...(perdida ? { status: 'perdida' } : tocaCerrar(t) ? { status: 'descartada', reason: 'Sin respuesta en 45 días.' } : {}) });
  return vistas.some((v) => v.html) ? 'no' : 'sin_ver';
}

async function una(tenantId: string, projectId: string, id: string): Promise<SeoLinkTarget | null> {
  const [t] = await db.select().from(seoLinkTargets).where(and(eq(seoLinkTargets.id, id), eq(seoLinkTargets.tenantId, tenantId), eq(seoLinkTargets.projectId, projectId))).limit(1);
  return t ?? null;
}
export type Paso = 'enviada' | 'recordada' | 'descartar' | 'repetir' | 'comprobar';
const NO_ESTA: Res = { ok: false, error: 'Esa web ya no está en la lista.' };
const CAMBIO: Res = { ok: false, error: 'Ha cambiado mientras tanto. Actualiza la página.' };
export async function dar(tenantId: string, projectId: string, id: string, paso: Paso, donde?: string): Promise<Res> {
  const t = await una(tenantId, projectId, id);
  if (!t) return NO_ESTA;
  if (paso === 'enviada') {
    if (t.status !== 'lista') return CAMBIO;
    if (!(await pon(t, { status: 'enviada', sentAt: new Date(), remindedAt: null }))) return CAMBIO;
    return { ok: true, message: 'Apuntado. Brain mirará cada semana si aparece el enlace.' };
  }
  if (paso === 'recordada') {
    if (!tocaRecordar(t)) return CAMBIO;
    if (!(await pon(t, { remindedAt: new Date() }))) return CAMBIO;
    return { ok: true, message: 'Apuntado. No se le escribe más.' };
  }
  if (paso === 'descartar') {
    if (!EN_MARCHA.includes(t.status as never)) return CAMBIO;
    if (!(await pon(t, { status: 'descartada', reason: 'La descartó una persona.' }))) return CAMBIO;
    return { ok: true };
  }
  if (paso === 'repetir') {
    if (t.status !== 'descartada' && t.status !== 'perdida') return CAMBIO;
    if (t.sentAt && t.status === 'descartada') return { ok: false, error: 'Ya se le escribió: no se insiste.' };
    if ((await enMarcha(tenantId, projectId)) >= MAX_EN_MARCHA) return { ok: false, error: SIN_TOPE };
    if (!(await pon(t, { status: 'mirando', reason: null, draft: null, foundUrl: null, nofollow: null, sentAt: null, remindedAt: null }))) return CAMBIO;
    await encolar(tenantId, projectId, id);
    return { ok: true, message: 'Brain la está mirando otra vez.' };
  }
  if (t.status !== 'enviada' && t.status !== 'lista') return CAMBIO;
  const url = donde?.trim();
  if (url) {
    if (!URL.canParse(url) || host(url) !== t.domain) return { ok: false, error: `Pega una dirección de ${t.domain}.` };
    if (!(await pon(t, { theirUrl: url.slice(0, 2000) }))) return CAMBIO;
    t.theirUrl = url;
  }
  const r = await comprobar(t);
  return r === 'conseguida' ? { ok: true, message: 'Ya enlaza al cliente.' } : { ok: false, error: r === 'no' ? 'Todavía no hay ningún enlace en esa página ni en su portada.' : 'Su web no se abre ahora. Prueba más tarde.' };
}

export type EnlaceVista = Pick<SeoLinkTarget, 'id' | 'domain' | 'origin' | 'status' | 'theirUrl' | 'ourUrl' | 'reason' | 'draft' | 'contactUrl' | 'foundUrl' | 'nofollow'> & { enviadaEl: string | null; /** El recordatorio, si toca. */ recordatorio: string | null };
export async function listar(tenantId: string, projectId: string): Promise<EnlaceVista[]> {
  const rows = await db.select().from(seoLinkTargets).where(and(eq(seoLinkTargets.tenantId, tenantId), eq(seoLinkTargets.projectId, projectId))).orderBy(desc(seoLinkTargets.updatedAt)).limit(200);
  if (!rows.length) return [];
  const [negocio, [agencia]] = await Promise.all([rows.some((r) => tocaRecordar(r)) ? negocioDe(tenantId, projectId) : null, db.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, tenantId)).limit(1)]);
  return rows.map((t) => ({
    id: t.id, domain: t.domain, origin: t.origin, status: t.status, theirUrl: t.theirUrl, ourUrl: t.ourUrl, reason: t.reason, draft: t.draft, contactUrl: t.contactUrl, foundUrl: t.foundUrl, nofollow: t.nofollow,
    enviadaEl: t.sentAt?.toISOString() ?? null,
    recordatorio: tocaRecordar(t) && t.draft && t.ourUrl && negocio ? recordatorio({ ca: t.draft.ca, url: t.ourUrl, agencia: agencia?.name ?? 'Kijutech', cliente: negocio.nombre }) : null
  }));
}

/** Cada semana las enviadas y cada mes las conseguidas, pocas por pasada. */
export async function repasar(tenantId: string, now = Date.now()): Promise<number> {
  const hace = (d: number) => new Date(now - d * 86_400_000);
  // Si el servidor se reinicia a medias, la web no se queda «mirando» para siempre.
  await db.update(seoLinkTargets).set({ status: 'descartada', reason: 'No se ha podido preparar. Prueba otra vez.', updatedAt: new Date() }).where(and(eq(seoLinkTargets.tenantId, tenantId), eq(seoLinkTargets.status, 'mirando'), lt(seoLinkTargets.updatedAt, new Date(now - 3 * 3_600_000))));
  const vieja = (d: number) => or(isNull(seoLinkTargets.checkedAt), lt(seoLinkTargets.checkedAt, hace(d)));
  const rows = await db.select().from(seoLinkTargets).where(and(eq(seoLinkTargets.tenantId, tenantId), or(and(eq(seoLinkTargets.status, 'enviada'), vieja(7)), and(eq(seoLinkTargets.status, 'conseguida'), vieja(30))))).orderBy(sql`${seoLinkTargets.checkedAt} asc nulls first`).limit(3);
  for (const t of rows) await comprobar(t);
  return rows.length;
}

let registrado = false;
export function registerEnlaces(): void {
  if (registrado) return;
  registrado = true;
  // Un intento: repetir volvería a gastar sin que nadie lo pida.
  registerJobKind({ kind: ENLACE_JOB, timeoutS: 420, maxConcurrent: 2, maxAttempts: 1, run: async (ctx, p) => preparar(ctx.tenantId, String(p.projectId ?? ''), String(p.id ?? '')) });
  registerScheduled('seo: comprobar si ya enlazan al cliente', async (tenantId) => { await repasar(tenantId); });
}
