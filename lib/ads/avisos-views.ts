import 'server-only';

// Módulo Google Ads · Avisos y tareas: lo que pintan las pantallas (Ajustes → Avisos y tareas, «Tareas por aprobar» y el
// filtro «lo mío» de Hoy). Funciones internas: quien las llama ya ha comprobado el permiso. Nada llama a ClickUp (las
// opciones de encargo salen de la caché de Operaciones por taskOptions).
import { getTenantRoleNames, roleAllows } from '@/lib/auth/permissions';
import { teamDirectory } from '@/lib/core/capabilities';
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';
import { listFindings } from '@/lib/ads/findings-store';
import { clientNames, getSettingsRow, listAccounts } from '@/lib/ads/store';
import {
  autoBlockedReason,
  channelsText,
  columnPeople,
  KIND_GROUPS,
  TELEGRAM_KINDS,
  missingParts,
  parseChannels,
  personCan,
  PROPOSAL_LABEL,
  resolveRecipients,
  routesFor,
  type Channels,
  type ChannelsText
} from '@/lib/ads/avisos-rules';
import { listOpenProposals, recentDeliveries } from '@/lib/ads/avisos-store';
import { routingContext, targetOfUser } from '@/lib/ads/avisos';

/** Aprobar tareas: el dueño (el de «Mi bandeja») o un administrador. Comprobado siempre en el servidor. */
export async function canApproveAdsTasks(user: { id: number; tenantId: string }): Promise<boolean> {
  if (roleAllows(await getTenantRoleNames(user.id), 'admin')) return true;
  const dir = teamDirectory();
  return dir ? await dir.isOwnerUser(user.tenantId, user.id).catch(() => false) : false;
}

export type AvisosColumn = { target: string; name: string; type: 'dueno' | 'gestor' | 'persona'; missing: string[]; can: Channels };
export type AvisosAdminView = {
  hasDirectory: boolean;
  shadow: boolean;
  simulated: boolean;
  columns: AvisosColumn[];
  groups: { key: string; label: string; help: string; kinds: { kind: string; label: string; /** Uno de los que van a Telegram de partida. */ urgente: boolean; autoBlocked: string | null; warning: string | null }[] }[];
  routes: Record<string, Record<string, ChannelsText>>;
  parte: Record<string, ChannelsText>;
  tasks: Record<string, { mode: string; assignee: string; dueDays: string }>;
  assignees: { value: string; label: string }[];
  preview: { target: string; name: string; interrupciones: number; correos: number; parte: number; fellBack: number; sent: number; failed: number }[];
  me: { target: string; name: string } | null;
  /** Personas que reciben el parte también sin nada que decidir (el dueño lo recibe siempre). */
  emptyParte: string[];
  /** A9: cuentas seguidas cuyo «gestor de la cuenta» no se puede resolver (sin cliente o sin responsable del servicio). */
  noGestor: { accountId: string; name: string; clientId: string | null; clientName: string | null; reason: string }[];
};

export async function avisosAdminView(tenantId: string, userId: number): Promise<AvisosAdminView> {
  const [ctx, settings] = await Promise.all([routingContext(tenantId), getSettingsRow(tenantId)]);
  const dir = teamDirectory();
  const peopleCols = columnPeople([...ctx.people.values()], process.env.OPS_TEST_EMAIL);
  const columns: AvisosColumn[] = [
    {
      target: 'dueno',
      name: ctx.owner ? `Dueño (${ctx.owner.name})` : 'Dueño',
      type: 'dueno',
      missing: ctx.owner ? [...(ctx.owner.telegramLinked ? [] : ['sin Telegram vinculado']), ...(ctx.owner.email ? [] : ['sin correo'])] : ['sin configurar (conexión de ClickUp)'],
      can: { telegram: Boolean(ctx.owner), email: Boolean(ctx.owner?.email) }
    },
    { target: 'gestor', name: 'Gestor de la cuenta', type: 'gestor', missing: [], can: { telegram: true, email: true } },
    ...peopleCols.map((p) => ({ target: `p:${p.profileId}`, name: p.name, type: 'persona' as const, missing: missingParts(p), can: personCan(p) }))
  ];
  const routes: Record<string, Record<string, ChannelsText>> = {};
  const groups = KIND_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    help: g.help,
    kinds: g.kinds.map((kind) => {
      routes[kind] = Object.fromEntries(columns.map((c) => [c.target, '' as ChannelsText]));
      for (const r of routesFor(kind, ctx.cfg.routes)) if (r.target in routes[kind]) routes[kind][r.target] = channelsText(r.channels);
      // ¿Quién lo recibiría con una cuenta sin responsable? Si nadie, va al dueño.
      const res = resolveRecipients(kind, ctx.cfg.routes, { people: ctx.people, owner: ctx.owner, gestorClickupId: null });
      const viaGestor = routesFor(kind, ctx.cfg.routes).some((r) => r.target === 'gestor' && (r.channels.telegram || r.channels.email));
      const warning = res.muted ? 'En «Nada»: solo en Hoy, no avisa a nadie.' : res.fellBack ? (viaGestor ? 'Solo el gestor: en una cuenta sin responsable del servicio, va al dueño.' : 'Sin destinatario válido: va al dueño por Telegram.') : res.problems.length ? res.problems.join(' · ') : null;
      return { kind, label: `${KIND_INFO[kind].n}. ${KIND_INFO[kind].label}`, urgente: TELEGRAM_KINDS.includes(kind), autoBlocked: autoBlockedReason(kind), warning };
    })
  }));
  const parte: Record<string, ChannelsText> = {};
  for (const c of columns.filter((x) => x.type !== 'gestor')) {
    const row = ctx.cfg.people.find((p) => p.target === c.target);
    parte[c.target] = row ? channelsText(parseChannels(row.parteChannels)) : 'telegram';
  }
  const tasks: AvisosAdminView['tasks'] = {};
  for (const g of KIND_GROUPS) for (const k of g.kinds) {
    const t = ctx.cfg.tasks.find((x) => x.kind === k);
    tasks[k] = { mode: t?.mode ?? 'no', assignee: t?.assignee ?? 'gestor', dueDays: t?.dueDays ? String(t.dueDays) : '' };
  }
  const assignees = [
    { value: 'gestor', label: 'Gestor de la cuenta' },
    ...(ctx.owner ? [{ value: 'dueno', label: `Dueño (${ctx.owner.name})` }] : []),
    ...peopleCols.filter((p) => p.clickupUserId).map((p) => ({ value: `p:${p.profileId}`, label: p.name }))
  ];

  // Vista previa: qué le habría llegado a cada uno con el reparto ACTUAL en la última semana (sin enviar nada), y lo que
  // de verdad salió (entregas guardadas).
  const since = new Date(Date.now() - 7 * 86_400_000);
  const simulated = settings?.authMode === 'sim';
  const recent = (await listFindings(tenantId, { includeClosedDays: 7 })).filter((f) => (f.episodeStartedAt >= since || f.firstSeenAt >= since) && Boolean(f.simulated) === simulated && (f.channel === 'interrupcion' || f.channel === 'parte'));
  const acc = new Map<string, AvisosAdminView['preview'][number]>();
  const row = (target: string, name: string) => {
    if (!acc.has(target)) acc.set(target, { target, name, interrupciones: 0, correos: 0, parte: 0, fellBack: 0, sent: 0, failed: 0 });
    return acc.get(target)!;
  };
  for (const c of columns.filter((x) => x.type !== 'gestor')) row(c.target, c.name);
  for (const f of recent) {
    const res = await ctx.resolve({ kind: f.kind, clientId: f.clientId });
    for (const r of res.recipients) {
      const e = row(r.target, r.target === 'dueno' ? columns[0].name : r.name);
      if (f.channel === 'parte') e.parte++;
      else {
        if (r.channels.telegram) e.interrupciones++;
        if (r.channels.email) e.correos++;
      }
      if (res.fellBack) e.fellBack++;
    }
  }
  for (const d of await recentDeliveries(tenantId, since)) {
    if (!acc.has(d.target)) continue;
    const e = acc.get(d.target)!;
    if (d.status === 'enviado') e.sent++;
    if (d.status === 'fallido') e.failed++;
  }
  const me = await targetOfUser(tenantId, userId, ctx);
  const st = (settings?.state ?? {}) as { avisosParteVacio?: unknown };
  const emptyParte = (Array.isArray(st.avisosParteVacio) ? st.avisosParteVacio : []).filter((t): t is string => typeof t === 'string' && peopleCols.some((p) => `p:${p.profileId}` === t));
  // A9: sin gestor, lo que va al «gestor de la cuenta» cae al dueño. Se dice cuenta por cuenta, con el motivo (de la caché).
  const accounts = (await listAccounts(tenantId, { trackedOnly: true, simulated })).filter((a) => a.simulated === simulated);
  const names = await clientNames(tenantId, accounts.map((a) => a.clientId).filter((x): x is string => Boolean(x)));
  const noGestor: AvisosAdminView['noGestor'] = [];
  if (!simulated) {
    for (const a of accounts) {
      const opts = await ctx.options(a.clientId);
      if (opts?.defaults.assigneeId) continue;
      noGestor.push({ accountId: a.id, name: a.name ?? a.customerId, clientId: a.clientId, clientName: a.clientId ? (names.get(a.clientId) ?? null) : null, reason: !a.clientId ? 'sin cliente vinculado' : 'su servicio de Google Ads no tiene responsable' });
    }
  }
  return { hasDirectory: Boolean(dir), shadow: !settings?.alertsEnabled, simulated, columns, groups, routes, parte, tasks, assignees, preview: [...acc.values()], me, emptyParte, noGestor };
}

export type TaskProposalView = {
  id: string;
  status: string;
  statusLabel: string;
  kindLabel: string;
  findingId: string;
  findingTitle: string;
  accountId: string | null;
  accountName: string | null;
  clientName: string | null;
  mode: string;
  simulated: boolean;
  listId: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  message: string | null;
  lists: { id: string; name: string }[];
  members: { id: string; name: string }[];
};

/** «Tareas por aprobar» de Hoy: las abiertas (y las que se están creando) con las listas y personas del cliente. */
export async function tasksTodayView(tenantId: string): Promise<TaskProposalView[]> {
  const rows = await listOpenProposals(tenantId);
  if (!rows.length) return [];
  const ctx = await routingContext(tenantId);
  const out: TaskProposalView[] = [];
  for (const p of rows) {
    const opts = p.simulated ? null : await ctx.options(p.clientId);
    out.push({
      id: p.id,
      status: p.status,
      statusLabel: PROPOSAL_LABEL[p.status] ?? p.status,
      kindLabel: KIND_INFO[p.kind as FindingKind]?.label ?? p.kind,
      findingId: p.findingId,
      findingTitle: p.findingTitle,
      accountId: p.accountId,
      accountName: p.accountName,
      clientName: p.clientName,
      mode: p.mode,
      simulated: p.simulated,
      listId: p.listId,
      assigneeId: p.assigneeId,
      assigneeName: p.assigneeName,
      dueDate: p.dueDate ? String(p.dueDate).slice(0, 10) : null,
      message: p.message,
      lists: opts?.lists ?? [],
      members: opts?.members ?? []
    });
  }
  return out;
}

/** Filtro «lo mío» de Hoy: los hallazgos cuyo aviso le toca a este usuario con el reparto actual. */
export async function myFindingIds(tenantId: string, userId: number): Promise<{ target: string | null; name: string | null; ids: Set<string> }> {
  const ctx = await routingContext(tenantId);
  const me = await targetOfUser(tenantId, userId, ctx);
  const ids = new Set<string>();
  if (!me) return { target: null, name: null, ids };
  for (const f of await listFindings(tenantId)) {
    const res = await ctx.resolve({ kind: f.kind, clientId: f.clientId });
    // Lo de un tipo en «Nada» no es de nadie: lo ve el dueño (si no, nadie lo encontraría con el filtro).
    if (res.recipients.some((r) => r.target === me.target) || (res.muted && me.target === 'dueno')) ids.add(f.id);
  }
  return { target: me.target, name: me.name, ids };
}

/** Aplica el filtro «lo mío» a la vista de Hoy (mismas listas, solo los hallazgos que le tocan). */
export function filterTodayView<V extends { urgent: { id: string }[]; overdue: { id: string }[]; waiting: { id: string }[]; following: { id: string }[]; technical: { id: string }[]; lots: { id: string }[]; decide: { decisions: { id: string }[]; fyi: { id: string }[]; below: { id: string }[] } }>(v: V, ids: Set<string>): V {
  const keep = <T extends { id: string }>(xs: T[]) => xs.filter((x) => ids.has(x.id));
  return { ...v, urgent: keep(v.urgent), overdue: keep(v.overdue), waiting: keep(v.waiting), following: keep(v.following), technical: keep(v.technical), lots: keep(v.lots), decide: { ...v.decide, decisions: keep(v.decide.decisions), fyi: keep(v.decide.fyi), below: keep(v.decide.below) } };
}
