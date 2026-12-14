import { notFound } from 'next/navigation';
import { listConnections } from '@/lib/core/connections';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { db } from '@/lib/db/drizzle';
import { adsAccounts, estClientSettings, estDirections, estObjectives, estPlans, opsClientActivity, opsRequests, projects } from '@/lib/db/schema';
import type { ClientSetupView } from './tab-servicios';
import { completeness } from '@/lib/core/client-rules';
import { clientHistory, getClientSheet } from '@/lib/core/clients';
import { contactsForRouting } from '@/lib/core/comms';
import { clientQuestionsView } from '@/lib/core/questions';
import { tenants } from '@/lib/db/schema';
import { getStructure, selectedSpaces } from '@/lib/operaciones/structure';
import { evaluateClient, getLevels, getServices, listClients } from '@/lib/operaciones/clients';
import { isConnected } from '@/lib/agentes/integrations';
import { CrumbLabel } from '@/components/app-shell/crumb-label';
import { FichaView, type FichaData } from './ficha-view';
import type { ProjectView, RequestView } from './tab-trabajo';

export const dynamic = 'force-dynamic';

// Ficha del cliente (NÚCLEO, 14 nov 2026): pestañas Resumen, Encargos, Rendimiento, Estrategia y SEO, y en «Ficha y
// ajustes» Empresa y negocio, Contactos, Webs y cuentas, Competencia, Memoria y Operaciones (fase 4 UX, 21 nov). El contrato (cuota y fechas) solo llega al navegador de un administrador.
// Desde el 25 nov, pestaña Preguntas: lo que hay que preguntarle (por sus servicios), su envío y sus respuestas.
export default async function FichaClientePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission('edit');
  const { id } = await params;
  const sheet = await getClientSheet(user.tenantId, id);
  // Qué recibe cada contacto y la política de la cuenta (cimientos, 23 nov 2026).
  const [routing, [tenantRow]] = sheet
    ? await Promise.all([contactsForRouting(user.tenantId, id), db.select({ commsApprovalDefault: tenants.commsApprovalDefault }).from(tenants).where(eq(tenants.id, user.tenantId)).limit(1)])
    : [[], [undefined]];
  if (!sheet) notFound();

  const [isAdmin, levels, services, structure, opsList, activity, google, dataforseo] = await Promise.all([
    checkPermission('admin').then((r) => r.ok),
    getLevels(user.tenantId),
    getServices(user.tenantId),
    getStructure(user.tenantId),
    listClients(user.tenantId),
    db.select().from(opsClientActivity).where(and(eq(opsClientActivity.tenantId, user.tenantId), eq(opsClientActivity.clientId, id))).limit(1),
    isConnected(user.tenantId, 'google').catch(() => false),
    isConnected(user.tenantId, 'dataforseo').catch(() => false)
  ]);
  const ops = opsList.find((c) => c.id === id)!;
  const act = activity[0] ?? null;
  const ev = evaluateClient(ops, act, levels, Date.now());
  const c = sheet.client;
  const comp = completeness(sheet);
  const options = new Map<string, string>();
  for (const f of Object.values(structure.clientFields)) for (const o of f.options) options.set(o.id, o.label);

  const data: FichaData = {
    client: {
      id: c.id,
      name: c.name,
      aliases: c.aliases,
      status: c.status,
      sector: c.sector ?? '',
      summary: c.summary ?? '',
      logoUrl: c.logoUrl ?? '',
      businessType: c.businessType ?? '',
      legalName: c.legalName ?? '',
      taxId: c.taxId ?? '',
      fiscalAddress: c.fiscalAddress ?? '',
      business: c.business ?? '',
      offerings: c.offerings ?? '',
      area: c.area ?? '',
      audience: c.audience ?? '',
      valueProposition: c.valueProposition ?? '',
      brandTone: c.brandTone ?? '',
      goals: c.goals ?? '',
      strategy: c.strategy ?? '',
      notes: c.notes ?? '',
      startedAt: c.startedAt ?? '',
      endedAt: c.endedAt ?? '',
      endReason: c.endReason ?? '',
      updatedAt: c.updatedAt.toISOString()
    },
    contract: isAdmin
      ? { contractServices: c.contractServices ?? '', monthlyFee: c.monthlyFee != null ? Number(c.monthlyFee) : null, contractStart: c.contractStart ?? '', contractRenewal: c.contractRenewal ?? '' }
      : null,
    contacts: sheet.contacts.map((x) => ({ id: x.id, name: x.name, jobTitle: x.jobTitle ?? '', role: x.role, email: x.email ?? '', phone: x.phone ?? '', whatsapp: x.whatsapp ?? '', preferredChannel: x.preferredChannel ?? '', isPrimary: x.isPrimary, notes: x.notes ?? '', active: x.active, receives: (routing.find((r) => r.id === x.id)?.subscriptions ?? []).filter((s) => s.projectId === null).map((s) => s.kind) })),
    comms: { approval: c.commsApproval, tenantDefault: tenantRow?.commsApprovalDefault ?? 'siempre' },
    locations: sheet.locations.map((x) => ({ id: x.id, name: x.name ?? '', address: x.address ?? '', city: x.city ?? '', postalCode: x.postalCode ?? '', region: x.region ?? '', country: x.country ?? '', phone: x.phone ?? '', hours: x.hours ?? '', isPrimary: x.isPrimary, notes: x.notes ?? '' })),
    assets: sheet.assets.map((x) => ({ id: x.id, kind: x.kind, label: x.label ?? '', value: x.value ?? '', access: x.access, accessNotes: x.accessNotes ?? '', isPrimary: x.isPrimary, recognizeEmails: Boolean(x.emailDomain), emailDomain: x.emailDomain ?? '', notes: x.notes ?? '' })),
    competitors: sheet.competitors.map((x) => ({ id: x.id, name: x.name, domain: x.domain ?? '', notes: x.notes ?? '', source: x.source })),
    completeness: comp,
    integrations: { google, dataforseo },
    connections: await listConnections(user.tenantId, id).catch(() => []),
    ops: {
      clickupOptionId: ops.clickupOptionId ?? '',
      clickupOptionLabel: ops.clickupOptionLabel ?? '',
      usualSpaceId: ops.usualSpaceId ?? '',
      usualListIds: ops.usualListIds,
      level: ops.level,
      deliveryDays: ops.deliveryDays,
      inactivityDays: ops.inactivityDays,
      planningDays: ops.planningDays,
      alertsEnabled: ops.alertsEnabled,
      monthlyHours: ops.monthlyHours != null ? Number(ops.monthlyHours) : null,
      workDays: ops.workDays ? ops.workDays.split(',').map(Number).filter((d) => d >= 1 && d <= 7) : [],
      services: ops.services.map((s) => ({ key: s.serviceKey, responsibleClickupId: s.responsibleClickupId ?? '' }))
    },
    alert: {
      state: ev.state,
      note: ev.note,
      lastActivityDays: act?.lastActivityMs ? Math.floor((Date.now() - act.lastActivityMs) / 86_400_000) : null,
      hasData: Boolean(act),
      windowDays: act?.windowDays ?? 0,
      hoursMonth: act ? Number(act.hoursMonth) : 0,
      completedMonth: act?.completedMonth ?? 0,
      upcoming: act?.upcomingTasks ?? 0,
      horizonDays: act?.horizonDays ?? 0
    },
    levels,
    services,
    members: structure.members.map((m) => ({ id: m.id, username: m.username })),
    spaces: selectedSpaces(structure).map((s) => ({ id: s.id, name: s.name, lists: s.lists.map((l) => ({ id: l.id, name: l.folder ? `${l.folder} / ${l.name}` : l.name })) })),
    options: [...options].map(([oid, label]) => ({ id: oid, label })).sort((a, b) => a.label.localeCompare(b.label, 'es')),
    isAdmin,
    history: isAdmin ? await clientHistory(user.tenantId, id).catch(() => []) : [],
    work: await clientWork(user.tenantId, id, ops.clickupOptionId, [c.name, ...c.aliases]),
    questions: await clientQuestionsView(user.tenantId, id),
    setup: await clientSetup(user.tenantId, id)
  };
  return (
    <>
      <CrumbLabel label={data.client.name} />
      <FichaView data={data} />
    </>
  );
}

/**
 * Puesta en marcha (14 dic 2026): lo que hace falta para la pestaña Servicios y la tarjeta de pasos. Se leen tablas de
 * varios módulos desde la página (capa app), sin que un módulo importe a otro. Si algo falla, el paso sale como pendiente.
 */
async function clientSetup(tenantId: string, clientId: string): Promise<ClientSetupView> {
  const [ads, tracking, objectives, direction, settings] = await Promise.all([
    db
      .select({ id: adsAccounts.id, name: adsAccounts.name, customerId: adsAccounts.customerId })
      .from(adsAccounts)
      .where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.clientId, clientId), eq(adsAccounts.simulated, false), eq(adsAccounts.isTest, false), eq(adsAccounts.tracked, true)))
      .catch(() => []),
    db
      .select({ planName: estPlans.name, pausedUntil: estClientSettings.pausedUntil, overrides: estClientSettings.overrides, processes: estPlans.processes })
      .from(estClientSettings)
      .innerJoin(estPlans, eq(estPlans.id, estClientSettings.planId))
      .where(and(eq(estClientSettings.tenantId, tenantId), eq(estClientSettings.clientId, clientId)))
      .limit(1)
      .catch(() => []),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(estObjectives)
      .where(and(eq(estObjectives.tenantId, tenantId), eq(estObjectives.clientId, clientId), eq(estObjectives.status, 'activo')))
      .catch(() => [{ n: 0 }]),
    db
      .select({ status: estDirections.status })
      .from(estDirections)
      .where(and(eq(estDirections.tenantId, tenantId), eq(estDirections.clientId, clientId), inArray(estDirections.status, ['aprobada', 'propuesta', 'preparando'])))
      .catch(() => []),
    Promise.resolve(null)
  ]);
  void settings;
  const t = tracking[0];
  const today = new Date().toISOString().slice(0, 10);
  const eff = (k: string) => (t ? ((t.overrides as Record<string, { on: boolean }>)?.[k] ?? (t.processes as Record<string, { on: boolean }>)?.[k]) : undefined);
  const dir = eff('director');
  const st = direction.map((d) => d.status);
  return {
    adsAccounts: ads.map((a) => ({ id: a.id, name: a.name ?? '', customerId: a.customerId })),
    tracking: t ? { planName: t.planName, paused: Boolean(t.pausedUntil && t.pausedUntil >= today) } : null,
    objectives: objectives[0]?.n ?? 0,
    direction: st.includes('aprobada') ? 'aprobada' : st.includes('propuesta') ? 'propuesta' : st.includes('preparando') ? 'preparando' : null,
    directorOn: Boolean(dir?.on),
    objectivesOn: Boolean(eff('objetivos')?.on)
  };
}

/**
 * El trabajo del cliente para su ficha (fase 4 UX, 21 nov 2026):
 * - encargos: por su opción de ClickUp (si está vinculado) o por el nombre de cliente guardado en el encargo;
 * - proyectos SEO: por su id o, como el formulario de proyectos solo guarda el nombre, por su nombre o sus alias.
 */
async function clientWork(tenantId: string, clientId: string, optionId: string | null, names: string[]): Promise<FichaData['work']> {
  const lower = [...new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean))];
  const byName = (col: typeof opsRequests.clientName | typeof projects.clientName) => (lower.length ? inArray(sql<string>`lower(${col})`, lower) : sql`false`);
  const [reqs, projs] = await Promise.all([
    db
      .select({
        id: opsRequests.id,
        title: opsRequests.title,
        assigneeName: opsRequests.assigneeName,
        dueDate: opsRequests.dueDate,
        workStatus: opsRequests.workStatus,
        syncStatus: opsRequests.status,
        url: opsRequests.clickupTaskUrl,
        createdAt: opsRequests.createdAt
      })
      .from(opsRequests)
      .where(and(eq(opsRequests.tenantId, tenantId), or(optionId ? eq(opsRequests.clientOptionId, optionId) : sql`false`, byName(opsRequests.clientName))))
      .orderBy(desc(opsRequests.createdAt))
      .limit(150),
    db
      .select({ id: projects.id, name: projects.name, status: projects.status, createdAt: projects.createdAt, clientId: projects.clientId, monthlyHours: projects.monthlyHours })
      .from(projects)
      .where(and(eq(projects.tenantId, tenantId), ne(projects.status, 'archived'), or(eq(projects.clientId, clientId), byName(projects.clientName))))
      .orderBy(desc(projects.createdAt))
  ]);
  const requests: RequestView[] = reqs.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  const projectViews: ProjectView[] = projs.map((p) => ({ id: p.id, name: p.name, status: p.status, createdAt: p.createdAt.toISOString(), linkedById: p.clientId === clientId, monthlyHours: p.monthlyHours != null ? Number(p.monthlyHours) : null }));
  return { requests, projects: projectViews };
}
