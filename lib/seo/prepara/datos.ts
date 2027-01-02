import 'server-only';

// SEO · lo que consta de un negocio y de sus tres últimos meses, para lo que Brain prepara (31 dic 2026). Solo lee tablas propias.
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clients, crawlPages, crawlRuns, interventions, projects, seoContentPages, seoDossierFacts } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { techniqueLabel } from '@/lib/core/techniques';
import { display } from '@/lib/seo/expediente/rules';
import { valueContext } from '@/lib/seo/mapa/mapa';
import { leerGuardado, paginasQueSobran } from '@/lib/seo/paginas/datos';
import { urlKey } from '@/lib/seo/inventario/rules';
import { fotoVale, mesesTrimestre, sumaMeses, type CifraTrimestre, type DatosTrimestre } from '@/lib/seo/prepara/rules';
import { getReviewProgram } from '@/lib/seo/resenas/programa';
import { madridToday } from '@/lib/seo/tareas/rules';
import { cubre } from '@/lib/seo/vivo/month-rules';
import { fraseDe } from '@/lib/seo/vivo/para-cliente';
import { contactosHasta, getLiveView, kpiPeriodos, nextWork } from '@/lib/seo/vivo/vivo';

export type Negocio = { nombre: string; texto: string };
export async function negocioDe(tenantId: string, projectId: string): Promise<Negocio | null> {
  const [p] = await db.select({ clientId: projects.clientId, project: projects.name, name: clients.name, business: clients.business, offerings: clients.offerings }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, tenantId))).limit(1);
  if (!p) return null;
  const [v, g, zonas] = await Promise.all([
    valueContext(tenantId, projectId, p.clientId, p.offerings),
    leerGuardado(tenantId, projectId),
    db.select({ value: seoDossierFacts.value }).from(seoDossierFacts).where(and(eq(seoDossierFacts.tenantId, tenantId), eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.field, 'zona'), eq(seoDossierFacts.status, 'confirmado'))).limit(1)
  ]);
  const nombre = p.name ?? p.project;
  const noVende = g.contexto?.vigente?.noVende.map((x) => x.texto) ?? [];
  return {
    nombre,
    texto: [`Nombre: ${nombre}`, p.business && `A qué se dedica: ${p.business}`, v.services.length && `Servicios: ${v.services.join('; ')}`, zonas[0] && `Zona: ${display('zona', zonas[0].value)}`, noVende.length && `No vende: ${noVende.join('; ')}`, v.avoid.length && `No mencionar: ${v.avoid.join('; ')}`].filter(Boolean).join('\n').slice(0, 6000)
  };
}

export type PaginaVenta = { url: string; titulo: string };
/** Páginas de servicio o producto publicadas, de más a menos visitas. Sin las que conviene quitar. */
export async function paginasDeVenta(tenantId: string, projectId: string): Promise<PaginaVenta[]> {
  const [rows, sobran] = await Promise.all([
    db.select({ url: seoContentPages.url, title: seoContentPages.title, h1: seoContentPages.h1 }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), eq(seoContentPages.active, true), eq(seoContentPages.indexable, true), eq(seoContentPages.pageType, 'transaccional'))).orderBy(sql`coalesce(${seoContentPages.clicks}, 0) DESC`, seoContentPages.url).limit(60),
    paginasQueSobran(tenantId, projectId)
  ]);
  return rows.filter((r) => !sobran.has(urlKey(r.url))).map((r) => ({ url: r.url, titulo: (r.h1 || r.title || r.url).slice(0, 120) }));
}
/** Lo que se sabe de una página por el último rastreo: títulos y descripción. El texto entero no se guarda. */
export async function textoDePagina(tenantId: string, projectId: string, p: PaginaVenta): Promise<string> {
  const [run] = await db.select({ id: crawlRuns.id }).from(crawlRuns).where(and(eq(crawlRuns.tenantId, tenantId), eq(crawlRuns.projectId, projectId), eq(crawlRuns.target, 'propio'), eq(crawlRuns.status, 'hecho'))).orderBy(desc(crawlRuns.finishedAt)).limit(1);
  const [c] = run ? await db.select({ title: crawlPages.title, meta: crawlPages.metaDescription, headings: crawlPages.headings }).from(crawlPages).where(and(eq(crawlPages.runId, run.id), eq(crawlPages.urlHash, sha1(p.url)))).limit(1) : [];
  const h = (c?.headings ?? {}) as { h2?: string[]; h3?: string[] };
  return [`Página: ${p.titulo}`, c?.title && `Título: ${c.title}`, c?.meta && `Descripción: ${c.meta}`, ...[...(h.h2 ?? []), ...(h.h3 ?? [])].slice(0, 40).map((x) => `- ${x}`)].filter(Boolean).join('\n').slice(0, 5000);
}

const NOTA: Record<string, string> = { funciono: 'ha funcionado', no_funciono: 'no ha mejorado lo que buscaba', no_concluyente: 'aún sin datos suficientes' };
const nombreMes = (m: string, conAno: boolean) => new Intl.DateTimeFormat('es-ES', { month: 'long', ...(conAno ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(new Date(`${m}-15T12:00:00Z`));

export async function datosTrimestre(tenantId: string, projectId: string, now = new Date()): Promise<DatosTrimestre | null> {
  const v = await getLiveView(tenantId, projectId);
  if (!v) return null;
  const hoy = madridToday(now);
  const { ahora, antes } = mesesTrimestre(hoy);
  const fin = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).toISOString().slice(0, 10);
  const [desde, hasta, previo] = [`${ahora[0]}-01`, fin(ahora[2]), { from: `${antes[0]}-01`, to: fin(antes[2]) }];
  const [hechos, siguiente, resenas, llamadas] = await Promise.all([
    db.select({ technique: interventions.technique, outcome: interventions.outcome }).from(interventions).where(and(eq(interventions.tenantId, tenantId), eq(interventions.projectId, projectId), eq(interventions.status, 'hecha'), sql`(${interventions.doneAt} AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Madrid')::date BETWEEN ${desde}::date AND ${hasta}::date`)),
    nextWork(tenantId, projectId),
    getReviewProgram(tenantId, projectId, now).catch(() => null),
    v.clientId ? kpiPeriodos(tenantId, v.clientId, 'gbp_calls', { from: desde, to: hasta }, previo).catch(() => [null, null]) : [null, null]
  ]);
  const cifras: CifraTrimestre[] = [];
  const pon = (clave: string, etiqueta: string, unidad: string, a: number | null, b: number | null) => { if (a !== null) cifras.push({ clave, etiqueta, unidad, ahora: a, antes: b }); };
  const clics = v.gscMonthly.map((m) => ({ month: m.month, n: m.clicks }));
  // Un periodo que la fuente no cubre de punta a punta no se da ni se compara.
  pon('visitas', 'Visitas desde Google', 'visitas desde Google', cubre(v.gscCobertura, desde, hasta) ? sumaMeses(clics, ahora) : null, cubre(v.gscCobertura, previo.from, hasta) ? sumaMeses(clics, antes) : null);
  // De los contactos no se guarda desde qué día se descargan: el mes del primero puede estar a medias.
  const primero = v.leads?.byMonth[0]?.month;
  if (primero && primero < ahora[0] && contactosHasta(v.leads, hasta)) {
    const filas = [...antes, ...ahora].map((month) => ({ month, n: v.leads!.byMonth.find((x) => x.month === month)?.total ?? 0 }));
    pon('contactos', 'Contactos por formularios', 'contactos por los formularios', sumaMeses(filas, ahora), primero < antes[0] ? sumaMeses(filas, antes) : null);
  }
  pon('llamadas', 'Llamadas desde la ficha de Google', 'llamadas desde la ficha de Google', llamadas[0] ?? null, llamadas[1] ?? null);
  const lectura = resenas?.now;
  if (lectura?.votes != null && fotoVale(lectura.asOf, hoy)) cifras.push({ clave: 'resenas', etiqueta: 'Reseñas', unidad: 'reseñas en Google', ahora: lectura.votes, antes: null, foto: lectura.asOf });
  if (v.positions?.tracked && fotoVale(v.positions.asOf, hoy)) cifras.push({ clave: 'primera_pagina', etiqueta: 'Primera página', unidad: `búsquedas en la primera página, de las ${v.positions.tracked} que seguimos`, ahora: v.positions.top10, antes: null, foto: v.positions.asOf });
  const trabajos = new Map<string, { que: string; n: number; notas: string[] }>();
  for (const h of hechos) {
    const que = fraseDe(h.technique, techniqueLabel(h.technique));
    if (!que) continue;
    const t = trabajos.get(h.technique) ?? { que, n: 0, notas: [] };
    const nota = NOTA[(h.outcome as { verdict?: string } | null)?.verdict ?? ''];
    trabajos.set(h.technique, { ...t, n: t.n + 1, notas: nota && !t.notas.includes(nota) ? [...t.notas, nota] : t.notas });
  }
  return { cliente: v.clientName, periodo: `${nombreMes(ahora[0], ahora[0].slice(0, 4) !== ahora[2].slice(0, 4))} a ${nombreMes(ahora[2], true)}`, cifras, trabajos: [...trabajos.values()].sort((a, b) => b.n - a.n), siguiente };
}
