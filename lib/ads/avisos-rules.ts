// Módulo Google Ads · Avisos y tareas: reglas puras (29 nov 2026; docs/ads/DISENO-AVISOS-TAREAS.md, «Decisión final (v2)»).
// Sin base de datos ni red: quién recibe cada aviso y por dónde (con la caída al dueño), qué tramo le falta a cada
// persona, el parte por persona a su hora, las claves con el hash de la causa y si un hallazgo puede tener tarea.
import { KIND_INFO, type FindingKind } from '@/lib/ads/finding-rules';

export type Channels = { telegram: boolean; email: boolean };
export type ChannelsText = '' | 'telegram' | 'email' | 'telegram,email';
export const CHANNEL_OPTIONS: { value: ChannelsText; label: string }[] = [
  { value: '', label: 'Nada' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'email', label: 'Correo' },
  { value: 'telegram,email', label: 'Los dos' }
];

export function parseChannels(v: string | null | undefined): Channels {
  const parts = String(v ?? '').split(',').map((x) => x.trim());
  return { telegram: parts.includes('telegram'), email: parts.includes('email') };
}
export function channelsText(c: Channels): ChannelsText {
  return c.telegram && c.email ? 'telegram,email' : c.telegram ? 'telegram' : c.email ? 'email' : '';
}
export const isChannelsText = (v: unknown): v is ChannelsText => typeof v === 'string' && CHANNEL_OPTIONS.some((o) => o.value === v);

/** Destinos: el dueño, el gestor de la cuenta (dinámico) o una ficha de equipo. */
export type Target = 'dueno' | 'gestor' | `p:${string}`;
/** Destino de una entrega: siempre una persona concreta (el gestor ya resuelto). */
export type PersonTarget = 'dueno' | `p:${string}`;
export const PROFILE_TARGET_RE = /^p:[0-9a-f-]{36}$/;
export const isTarget = (v: unknown): v is Target => v === 'dueno' || v === 'gestor' || (typeof v === 'string' && PROFILE_TARGET_RE.test(v));
export const isPersonTarget = (v: unknown): v is PersonTarget => v === 'dueno' || (typeof v === 'string' && PROFILE_TARGET_RE.test(v));
export const profileTarget = (profileId: string): PersonTarget => `p:${profileId}`;

// --- Grupos de tipos (filas de la matriz) --------------------------------------------------------------------------------

/** Hechos: la cuenta no sirve, rechazo con gasto, página caída, campaña parada o desbocada y lanzamiento que no arranca. */
export const FACT_KINDS: FindingKind[] = ['cuenta_no_sirve', 'rechazo_con_gasto', 'landing_caida', 'campana_parada_desbocada', 'lanzamiento'];
export const TECH_KINDS: FindingKind[] = ['fuente_sin_datos'];
export const KIND_GROUPS: { key: 'hechos' | 'estadisticos' | 'tecnicos'; label: string; help: string; kinds: FindingKind[] }[] = [
  { key: 'hechos', label: 'Hechos', help: 'Pasa o no pasa (1, 2, 3, 4 y 14): salen como urgentes y son los únicos que admiten tarea automática.', kinds: FACT_KINDS },
  {
    key: 'estadisticos',
    label: 'Estadísticos y de revisión',
    help: 'Dependen de umbrales y pueden ser falsas alarmas: tarea solo con aprobación hasta que la tasa de avisos útiles lo avale.',
    kinds: (Object.keys(KIND_INFO) as FindingKind[]).filter((k) => !FACT_KINDS.includes(k) && !TECH_KINDS.includes(k)).sort((a, b) => KIND_INFO[a].n - KIND_INFO[b].n)
  },
  { key: 'tecnicos', label: 'Técnicos', help: 'Nuestra fuente sin datos: al dueño va por el bot de Sistema. Nunca tarea.', kinds: TECH_KINDS }
];
export const ALL_KINDS: FindingKind[] = KIND_GROUPS.flatMap((g) => g.kinds);
export const isKind = (v: unknown): v is FindingKind => typeof v === 'string' && (ALL_KINDS as string[]).includes(v);
/** Avisos de hechos: urgentes (no esperan a «Empiezo» ni a la comida). */
export const isUrgentKind = (k: string) => (FACT_KINDS as string[]).includes(k);

// --- Personas ------------------------------------------------------------------------------------------------------------

export type PersonLite = {
  profileId: string;
  name: string;
  userId: number | null;
  userEmail: string | null;
  userDeleted: boolean;
  clickupUserId: string | null;
  email: string | null;
  telegramLinked: boolean;
  timezone: string;
  workStart: string;
  workDays: number[];
  isOwner: boolean;
};
export type OwnerLite = { name: string; clickupUserId: string; email: string | null; telegramLinked: boolean; userId: number | null } | null;

/** Columnas de la matriz: fichas activas, sin el dueño (tiene su columna), sin usuarios borrados ni el usuario de pruebas. */
export function columnPeople<T extends PersonLite>(people: T[], testEmail: string | null | undefined): T[] {
  const test = (testEmail ?? '').trim().toLowerCase();
  return people.filter((p) => !p.isOwner && !p.userDeleted && !(test && (p.userEmail ?? '').toLowerCase() === test));
}

/** Qué tramo le falta a una persona para recibir y aprobar. */
export function missingParts(p: Pick<PersonLite, 'userId' | 'clickupUserId' | 'telegramLinked' | 'email'>): string[] {
  const out: string[] = [];
  if (!p.userId) out.push('sin usuario');
  if (!p.clickupUserId) out.push('sin miembro de ClickUp');
  else if (!p.telegramLinked) out.push('sin Telegram vinculado');
  if (!p.email) out.push('sin correo');
  return out;
}
export const personCan = (p: Pick<PersonLite, 'clickupUserId' | 'telegramLinked' | 'email'>): Channels => ({ telegram: Boolean(p.clickupUserId && p.telegramLinked), email: Boolean(p.email) });

// --- Reparto ---------------------------------------------------------------------------------------------------------------

export type RouteRow = { kind: string; target: string; channels: string };
/** Filas de un tipo; sin ninguna, al dueño por Telegram (como antes). */
export function routesFor(kind: string, routes: RouteRow[]): { target: Target; channels: Channels }[] {
  const own = routes.filter((r) => r.kind === kind && isTarget(r.target));
  if (!own.length) return [{ target: 'dueno', channels: { telegram: true, email: false } }];
  return own.map((r) => ({ target: r.target as Target, channels: parseChannels(r.channels) }));
}

export type Recipient = { target: PersonTarget; name: string; clickupUserId: string | null; email: string | null; channels: Channels };
export type Resolution = { recipients: Recipient[]; fellBack: boolean; problems: string[] };
export type ResolveCtx = { people: Map<string, PersonLite>; owner: OwnerLite; /** Miembro de ClickUp del responsable del servicio de la cuenta (null = sin cliente o sin responsable). */ gestorClickupId: string | null };

/**
 * Destinatarios de un aviso de un tipo. Regla dura: si nadie lo puede recibir por ningún canal, va al dueño por Telegram
 * (`fellBack`) y `problems` dice por qué. El gestor es el responsable del servicio de Google Ads del cliente; si es el dueño,
 * cuenta como el dueño. Varias filas que acaban en la misma persona suman canales.
 */
export function resolveRecipients(kind: string, routes: RouteRow[], ctx: ResolveCtx): Resolution {
  const byTarget = new Map<PersonTarget, Recipient>();
  const problems: string[] = [];
  const add = (r: Recipient) => {
    const prev = byTarget.get(r.target);
    byTarget.set(r.target, prev ? { ...prev, channels: { telegram: prev.channels.telegram || r.channels.telegram, email: prev.channels.email || r.channels.email } } : r);
  };
  const ownerRecipient = (want: Channels) => {
    if (!ctx.owner) {
      problems.push('el dueño no está configurado (conexión de ClickUp)');
      return;
    }
    const ch = { telegram: want.telegram, email: want.email && Boolean(ctx.owner.email) };
    if (want.email && !ctx.owner.email) problems.push('el dueño no tiene correo');
    if (ch.telegram || ch.email) add({ target: 'dueno', name: ctx.owner.name, clickupUserId: ctx.owner.clickupUserId, email: ctx.owner.email, channels: ch });
  };
  const personRecipient = (p: PersonLite, want: Channels) => {
    if (p.isOwner) return ownerRecipient(want);
    const can = personCan(p);
    const ch = { telegram: want.telegram && can.telegram, email: want.email && can.email };
    if (want.telegram && !can.telegram) problems.push(`${p.name}: ${p.clickupUserId ? 'sin Telegram vinculado' : 'sin miembro de ClickUp'}`);
    if (want.email && !can.email) problems.push(`${p.name}: sin correo`);
    if (ch.telegram || ch.email) add({ target: profileTarget(p.profileId), name: p.name, clickupUserId: p.clickupUserId, email: p.email, channels: ch });
  };
  for (const r of routesFor(kind, routes)) {
    if (!r.channels.telegram && !r.channels.email) continue;
    if (r.target === 'dueno') ownerRecipient(r.channels);
    else if (r.target === 'gestor') {
      if (!ctx.gestorClickupId) {
        problems.push('gestor de la cuenta: la cuenta no tiene cliente o su servicio de Google Ads no tiene responsable');
        continue;
      }
      if (ctx.owner && ctx.gestorClickupId === ctx.owner.clickupUserId) {
        ownerRecipient(r.channels);
        continue;
      }
      const p = [...ctx.people.values()].find((x) => x.clickupUserId === ctx.gestorClickupId);
      if (!p) problems.push('gestor de la cuenta: el responsable no tiene ficha de equipo activa');
      else personRecipient(p, r.channels);
    } else {
      const p = ctx.people.get(r.target.slice(2));
      if (!p) problems.push('una persona del reparto ya no tiene ficha activa');
      else personRecipient(p, r.channels);
    }
  }
  const recipients = [...byTarget.values()];
  if (recipients.length) return { recipients, fellBack: false, problems };
  // Regla dura: nunca se pierde un aviso.
  return { recipients: ctx.owner ? [{ target: 'dueno', name: ctx.owner.name, clickupUserId: ctx.owner.clickupUserId, email: ctx.owner.email, channels: { telegram: true, email: false } }] : [], fellBack: true, problems };
}

/** Parte de la mañana de cada destino. Sin fila: el dueño por Telegram; una persona, por Telegram. */
export function parteChannels(target: PersonTarget, prefs: { target: string; parteChannels: string }[]): Channels {
  const row = prefs.find((p) => p.target === target);
  return row ? parseChannels(row.parteChannels) : { telegram: true, email: false };
}

/** ¿Toca el parte ahora? Día laborable de la persona y desde su hora de inicio hasta 6 horas después (en su zona). */
export function parteDue(local: { hour: number; minute: number; weekday: number }, workStart: string, workDays: number[]): boolean {
  const iso = local.weekday === 0 ? 7 : local.weekday;
  if (!workDays.includes(iso)) return false;
  const m = String(workStart).match(/^(\d{2}):(\d{2})$/);
  const start = m ? Number(m[1]) * 60 + Number(m[2]) : 9 * 60;
  const now = local.hour * 60 + local.minute;
  return now >= start && now < start + 360;
}

// --- Claves -----------------------------------------------------------------------------------------------------------------

/**
 * Hash corto y estable de la causa (las causas pueden medir 300 caracteres y la cola corta a 200). Dos FNV-1a de 32 bits
 * con semillas distintas (64 bits): sin dependencias de Node, para que este archivo sirva también en el navegador.
 */
export function causeHash(causeKey: string): string {
  const fnv = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < causeKey.length; i++) {
      h ^= causeKey.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return fnv(0x811c9dc5) + fnv(0x9747b28c);
}
/** Clave de una entrega: tipo, causa (hash), episodio, destino y canal. */
export function deliveryKey(f: { kind: string; causeKey: string; episodeStartedAt: Date }, target: PersonTarget, channel: 'telegram' | 'email'): string {
  return `ads:${KIND_INFO[f.kind as FindingKind]?.n ?? f.kind}:${causeHash(f.causeKey)}:${f.episodeStartedAt.getTime()}:${target}:${channel}`;
}

// --- Tareas ----------------------------------------------------------------------------------------------------------------

export type TaskMode = 'no' | 'aprobacion' | 'automatica';
export const TASK_MODES: { value: TaskMode; label: string }[] = [
  { value: 'no', label: 'No' },
  { value: 'aprobacion', label: 'Con aprobación' },
  { value: 'automatica', label: 'Automática' }
];
export const isTaskMode = (v: unknown): v is TaskMode => v === 'no' || v === 'aprobacion' || v === 'automatica';

/** Por qué un tipo no admite la tarea automática (null = la admite). */
export function autoBlockedReason(kind: string): string | null {
  if ((TECH_KINDS as string[]).includes(kind)) return 'Técnico: nunca crea tarea.';
  if (!isUrgentKind(kind)) return 'Solo los hechos (1, 2, 3, 4 y 14): los estadísticos esperan a que la tasa de avisos útiles lo avale.';
  return null;
}

export type TaskRuleLite = { mode: string; assignee: string | null; dueDays: number | null };
export type TaskCase = { kind: string; rule: TaskRuleLite | null; simulated: boolean; hasClient: boolean; shadow: boolean; hasUsualList: boolean };
export type TaskDecision = { propose: false; reason: string } | { propose: true; mode: 'aprobacion' | 'automatica'; note: string | null };

/**
 * ¿Este hallazgo tiene propuesta de tarea, y en qué modo? Nunca con el tipo 15 ni sin cliente. La automática solo en los
 * hechos, con cuenta real, fuera del modo sombra y con lista habitual del cliente (si no, pasa a «con aprobación»).
 */
export function taskDecision(c: TaskCase): TaskDecision {
  if (!c.rule || c.rule.mode === 'no' || !isTaskMode(c.rule.mode)) return { propose: false, reason: 'sin tarea para este tipo' };
  if ((TECH_KINDS as string[]).includes(c.kind)) return { propose: false, reason: 'técnico: nunca tarea' };
  if (!c.hasClient) return { propose: false, reason: 'la cuenta no tiene cliente: vincula el cliente o crea la tarea a mano' };
  if (c.rule.mode === 'aprobacion') return { propose: true, mode: 'aprobacion', note: c.simulated ? 'cuenta simulada: al aprobar no se crea nada real' : null };
  const why = c.simulated ? 'cuenta simulada' : c.shadow ? 'modo sombra' : autoBlockedReason(c.kind) ? 'tipo estadístico' : !c.hasUsualList ? 'el cliente no tiene lista habitual' : null;
  return why ? { propose: true, mode: 'aprobacion', note: `pasa por aprobación: ${why}` } : { propose: true, mode: 'automatica', note: null };
}

/** Fecha de entrega: los días de la regla, si no los del cliente, si no 7. */
export function dueDays(rule: TaskRuleLite | null, clientDays: number | null): number {
  const d = rule?.dueDays ?? clientDays ?? 7;
  return Math.min(60, Math.max(1, Math.round(d)));
}

/** Estados de una propuesta que aún se pueden decidir. */
export const OPEN_PROPOSAL = ['pendiente', 'fallida'] as const;
export const PROPOSAL_LABEL: Record<string, string> = {
  pendiente: 'Por aprobar',
  creando: 'Creándose',
  creada: 'Tarea creada',
  anotada: 'Anotada sin tarea',
  enlazada: 'Enlazada a una tarea abierta',
  descartada: 'Descartada',
  caducada: 'Caducada (el hallazgo se cerró)',
  fallida: 'Falló al crearla'
};
