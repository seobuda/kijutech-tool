import 'server-only';

// SEO · lo que Brain prepara y una persona copia (31 dic 2026): respuestas a reseñas, publicación de la ficha y revisión de tres meses.
// Va en la cola (dos pasadas de IA tardan) y el resultado queda en el propio trabajo: no hay tabla nueva. Nada se envía ni se publica.
// También el informe mensual solo: deja el borrador en la bandeja que ya existe, con su aprobación. Apagado hasta que alguien lo enciende.
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientMessages, jobs, projects } from '@/lib/db/schema';
import { isBudgetError } from '@/lib/ai/budget';
import { canReach } from '@/lib/core/comms';
import { disableSchedule, enqueueJob, ensureScheduleIfMissing, listSchedulesForScope, pauseSchedule, registerJobKind, registerProcess } from '@/lib/core/jobs';
import { datosTrimestre, negocioDe, paginasDeVenta, textoDePagina } from '@/lib/seo/prepara/datos';
import { deFuera, delNegocio, escribir, type Quien } from '@/lib/seo/prepara/ia';
import { PROMPT_PUBLICACION, PROMPT_RESENA, PROMPT_TRIMESTRE } from '@/lib/seo/prepara/prompts';
import { componeTrimestre, esDelicada, fallosParrafo, fallosPublicacion, fallosRespuesta, fraseCifra, llamadaDe, type DatosTrimestre, type Estado, type Pieza, type Preparado, type Tipo } from '@/lib/seo/prepara/rules';
import { madridToday } from '@/lib/seo/tareas/rules';
import { draftMonthlyReport, reportKey } from '@/lib/seo/vivo/vivo';

export const PREPARA_JOB = 'seo.prepara';
export const INFORME_KEY = 'seo.informe';
/** Preparaciones al día por proyecto: un tope de sentido común, aparte del de gasto de la cuenta. */
export const MAX_AL_DIA = 20;
/** Google cierra el mes con unos días de retraso. */
export const DIA_INFORME = 5;

const texto = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const NO_SALE = 'Lo que ha escrito Brain no pasa el control. Prueba otra vez.';

export async function responder(q: Quien, negocio: string, i: { texto: string; nota: number }): Promise<Preparado> {
  const { piezas, crudo } = await escribir(
    q, PROMPT_RESENA, `${delNegocio(negocio)}\n\nNota: ${i.nota} de 5.\nReseña:\n${deFuera(i.texto)}`,
    (r) => (Array.isArray(r.respuestas) ? r.respuestas : []).slice(0, 2).map((x, k) => ({ id: `r${k + 1}`, texto: texto(x) })),
    (p) => fallosRespuesta(p.texto, i.texto, negocio)
  );
  const respuestas = [...new Set(piezas.map((p) => p.texto))];
  return respuestas.length ? { ok: true, tipo: 'resena', para: i.texto.slice(0, 160), respuestas, delicada: crudo.delicada === true || esDelicada(i.texto) } : { ok: false, error: NO_SALE };
}

export async function publicar(q: Quien, negocio: string, de: string, enlace: string): Promise<Preparado> {
  const { piezas, crudo } = await escribir(
    q, PROMPT_PUBLICACION, `${delNegocio(negocio)}\n\nLa página:\n${deFuera(de)}`,
    (r) => [{ id: 'texto', texto: texto(r.texto) }, { id: 'foto', texto: texto(r.foto) }],
    (p) => fallosPublicacion(p, `${negocio}\n${de}`)
  );
  const pieza = (id: string) => piezas.find((p) => p.id === id)?.texto;
  const [t, foto] = [pieza('texto'), pieza('foto')];
  return t && foto ? { ok: true, tipo: 'publicacion', texto: t, foto, llamada: llamadaDe(crudo.llamada), enlace } : { ok: false, error: NO_SALE };
}

export async function revisar(q: Quien, d: DatosTrimestre): Promise<Preparado> {
  if (!d.cifras.length && !d.trabajos.length) return { ok: false, error: 'Aún no hay trabajos ni cifras de esos tres meses.' };
  const datos = [
    `Periodo: ${d.periodo}`, 'Trabajos terminados:', ...(d.trabajos.length ? d.trabajos.map((t) => `- ${t.que}${t.notas.length ? ` (${t.notas.join('; ')})` : ''}`) : ['- ninguno']),
    'Cifras (clave: frase que pondrá el programa):', ...(d.cifras.length ? d.cifras.map((c) => `- ${c.clave}: ${fraseCifra(c)}${c.foto ? ' (dato de ese día, sin comparación)' : ''}`) : ['- ninguna']),
    'Próximos trabajos:', ...(d.siguiente.length ? d.siguiente.map((s) => `- ${s}`) : ['- sin decidir'])
  ].join('\n');
  // Sin redacción, el documento sigue valiendo: las listas y las cifras las pone el código.
  let piezas: Pieza[] = [];
  try {
    piezas = (await escribir(q, PROMPT_TRIMESTRE, `${delNegocio(`Nombre: ${d.cliente}`)}\n\nMaterial:\n${deFuera(datos)}`, (r) => ['resumen', 'cambios', 'siguiente'].map((id) => ({ id, texto: texto(r[id]) })), (p) => fallosParrafo(p.texto, d.cifras))).piezas;
  } catch (e) {
    console.error('[seo] revisión de tres meses, redacción:', e instanceof Error ? e.message : e);
  }
  const usadas = new Set<string>();
  const parrafos = Object.fromEntries(piezas.filter((p) => {
    if (fallosParrafo(p.texto, d.cifras, usadas).length) return false;
    for (const m of p.texto.matchAll(/\[\[([^\]]*)\]\]/g)) usadas.add(m[1].trim());
    return true;
  }).map((p) => [p.id, p.texto]));
  return { ok: true, tipo: 'trimestre', texto: componeTrimestre(d, parrafos), redactado: Object.keys(parrafos).length === 3 };
}

export type Encargo = { tipo: 'resena'; texto: string; nota: number } | { tipo: 'publicacion'; url: string } | { tipo: 'trimestre' };
export async function preparar(tenantId: string, projectId: string, e: Encargo, now = new Date()): Promise<Preparado> {
  const q = { tenantId, projectId };
  const noEsta: Preparado = { ok: false, error: 'Proyecto no encontrado.' };
  try {
    if (e.tipo === 'trimestre') {
      const d = await datosTrimestre(tenantId, projectId, now);
      return d ? await revisar(q, d) : noEsta;
    }
    const n = await negocioDe(tenantId, projectId);
    if (!n) return noEsta;
    if (e.tipo === 'resena') return await responder(q, n.texto, e);
    const pagina = (await paginasDeVenta(tenantId, projectId)).find((p) => p.url === e.url);
    return pagina ? await publicar(q, n.texto, await textoDePagina(tenantId, projectId, pagina), pagina.url) : { ok: false, error: 'Esa página ya no está entre las de servicios.' };
  } catch (err) {
    if (isBudgetError(err)) return { ok: false, error: 'Se ha llegado al tope de gasto de IA. Prueba más tarde.' };
    throw err;
  }
}

const delProyecto = (tenantId: string, projectId: string) => and(eq(jobs.tenantId, tenantId), eq(jobs.kind, PREPARA_JOB), eq(jobs.scopeId, projectId));
/** Pone el encargo en la cola. Uno abierto por tipo y proyecto. */
export async function encargar(tenantId: string, projectId: string, e: Encargo): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(jobs).where(and(delProyecto(tenantId, projectId), gte(jobs.createdAt, new Date(Date.now() - 86_400_000))));
  if (Number(n) >= MAX_AL_DIA) return { ok: false, error: 'Ya se han preparado muchos textos hoy en este proyecto. Sigue mañana.' };
  const r = await enqueueJob({ tenantId, kind: PREPARA_JOB, payload: { projectId, ...e }, scopeType: 'proyecto', scopeId: projectId, priority: 2, dedupeKey: `${PREPARA_JOB}:${e.tipo}:${projectId}` });
  return r.created ? { ok: true, id: r.id } : { ok: false, error: 'Ya hay uno en marcha. Espera a que termine.' };
}

function estadoDe(r: typeof jobs.$inferSelect): Estado {
  const abierto = r.status === 'pendiente' || r.status === 'en_curso';
  // El detalle de un fallo no va al navegador: queda en el registro de errores.
  return { id: r.id, estado: abierto ? 'en_curso' : 'hecho', el: (r.finishedAt ?? r.createdAt).toISOString(), resultado: abierto ? null : r.status === 'hecho' ? (r.result as unknown as Preparado) : { ok: false, error: 'No se ha podido preparar. Prueba otra vez.' } };
}
export async function estadoDeEncargo(tenantId: string, projectId: string, id: string): Promise<Estado | null> {
  const [r] = await db.select().from(jobs).where(and(delProyecto(tenantId, projectId), eq(jobs.id, id))).limit(1);
  return r ? estadoDe(r) : null;
}
/** Lo último que se preparó de un tipo, para no perderlo al salir de la pantalla. */
export async function ultimo(tenantId: string, projectId: string, tipo: Tipo): Promise<Estado | null> {
  const [r] = await db.select().from(jobs).where(and(delProyecto(tenantId, projectId), sql`${jobs.payload}->>'tipo' = ${tipo}`)).orderBy(desc(jobs.createdAt)).limit(1);
  return r ? estadoDe(r) : null;
}

// --- Informe mensual, solo ----------------------------------------------------------------------------------------------

export async function informeSolo(tenantId: string, projectId: string): Promise<boolean> {
  return (await listSchedulesForScope(tenantId, projectId)).some((r) => r.processKey === INFORME_KEY && r.enabled);
}
export async function ponInformeSolo(tenantId: string, projectId: string, on: boolean): Promise<void> {
  if (!on) return disableSchedule(tenantId, INFORME_KEY, projectId);
  if (!(await ensureScheduleIfMissing(tenantId, INFORME_KEY, projectId, 1440, new Date(Date.now() + 60_000)))) await pauseSchedule(tenantId, INFORME_KEY, projectId, { enabled: true, pausedUntil: null });
}
export type Falta = { que: string; href: string; enlace: string };
/** Lo que impide preparar el informe del mes, solo o a mano, y dónde se arregla. Nulo: nada. */
export async function faltaParaInforme(tenantId: string, projectId: string): Promise<Falta | null> {
  const [p] = await db.select({ clientId: projects.clientId, status: projects.status, service: projects.service }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const proyecto = `/dashboard/projects/${projectId}/edit`;
  if (!p.clientId) return { que: 'Este proyecto no tiene cliente.', href: proyecto, enlace: 'Elegir cliente' };
  if (p.status !== 'active' || p.service !== 'seo') return { que: 'El proyecto de SEO no está activo.', href: proyecto, enlace: 'Abrir el proyecto' };
  return (await canReach(tenantId, p.clientId, 'informes', projectId)) ? null : { que: 'Ningún contacto con correo recibe los informes.', href: `/dashboard/clientes/${p.clientId}?tab=contactos`, enlace: 'Ir a Contactos' };
}
/** Mira cada día si toca. Uno por proyecto y mes: la clave del mensaje es la misma que la del botón. Si alguien lo descarta, no vuelve. */
export async function runInforme(tenantId: string, projectId: string, now = new Date()): Promise<{ status: 'ok' | 'omitido' | 'aviso'; summary: string }> {
  const [p] = await db.select({ status: projects.status, service: projects.service }).from(projects).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (p?.status !== 'active' || p.service !== 'seo') return { status: 'omitido', summary: 'El proyecto de SEO no está activo.' };
  if (Number(madridToday(now).slice(8)) < DIA_INFORME) return { status: 'omitido', summary: `Se prepara a partir del día ${DIA_INFORME}.` };
  const [ya] = await db.select({ id: clientMessages.id }).from(clientMessages).where(and(eq(clientMessages.tenantId, tenantId), eq(clientMessages.dedupeKey, reportKey(projectId, now)))).limit(1);
  if (ya) return { status: 'omitido', summary: 'El de este mes ya está preparado.' };
  const r = await draftMonthlyReport(tenantId, projectId, 'sistema', now);
  return r.ok ? { status: 'ok', summary: 'Borrador preparado: espera aprobación en Para ti.' } : { status: 'aviso', summary: r.error };
}

let registrado = false;
export function registerPreparaJobs(): void {
  if (registrado) return;
  registrado = true;
  // Un intento: repetir solo volvería a gastar sin que nadie lo pida.
  registerJobKind({ kind: PREPARA_JOB, timeoutS: 420, maxConcurrent: 2, maxAttempts: 1, run: async (ctx, { projectId, ...e }) => preparar(ctx.tenantId, String(projectId ?? ''), e as unknown as Encargo) });
  registerJobKind({ kind: INFORME_KEY, timeoutS: 120, maxConcurrent: 1, maxAttempts: 2, run: async (ctx, payload) => runInforme(ctx.tenantId, String(payload.projectId ?? '')) });
  registerProcess({ key: INFORME_KEY, scopeType: 'proyecto', label: 'SEO: informe mensual del cliente (borrador)', defaultEveryMinutes: 1440, enqueue: (_t, scopeId) => ({ kind: INFORME_KEY, payload: { projectId: scopeId }, priority: 7 }) });
}
