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

/**
 * Tipos que pueden ser un HECHO (pasa o no pasa): la cuenta no sirve, rechazo con gasto, página caída y, del 4, solo el cero
 * de verdad (A2, plan del 29 nov: lo deducido de impresiones o de gasto es estadística sin calibrar). Que un hallazgo concreto
 * lo sea lo decide `isFactFinding` con su canal, su confianza y su evidencia.
 */
export const FACT_KINDS: FindingKind[] = ['cuenta_no_sirve', 'rechazo_con_gasto', 'landing_caida', 'campana_parada_desbocada'];
/** Urgentes sin ser hechos: el lanzamiento que no arranca sigue urgente, pero su tarea pasa por aprobación hasta calibrar. */
export const URGENT_ONLY_KINDS: FindingKind[] = ['lanzamiento'];
export const TECH_KINDS: FindingKind[] = ['fuente_sin_datos'];
export const KIND_GROUPS: { key: 'hechos' | 'estadisticos' | 'tecnicos'; label: string; help: string; kinds: FindingKind[] }[] = [
  {
    key: 'hechos',
    label: 'Hechos',
    help: 'Pasa o no pasa (1, 2, 3 y, del 4, solo una campaña con cero impresiones de verdad): son los únicos que admiten tarea automática. Lo rebajado (festivo, confianza media o al parte) pasa por aprobación.',
    kinds: FACT_KINDS
  },
  {
    key: 'estadisticos',
    label: 'Estadísticos y de revisión',
    help: 'Dependen de umbrales y pueden ser falsas alarmas: tarea solo con aprobación hasta que la tasa de avisos útiles lo avale. El 14 (lanzamiento) sale urgente si alguien lo recibe.',
    kinds: (Object.keys(KIND_INFO) as FindingKind[]).filter((k) => !FACT_KINDS.includes(k) && !TECH_KINDS.includes(k)).sort((a, b) => KIND_INFO[a].n - KIND_INFO[b].n)
  },
  { key: 'tecnicos', label: 'Técnicos', help: 'Nuestra fuente sin datos: al dueño va por el bot de Sistema, también en modo sombra. Nunca tarea.', kinds: TECH_KINDS }
];
export const ALL_KINDS: FindingKind[] = KIND_GROUPS.flatMap((g) => g.kinds);
export const isKind = (v: unknown): v is FindingKind => typeof v === 'string' && (ALL_KINDS as string[]).includes(v);

/** Lo que hace falta de un hallazgo para saber si es un hecho y si es urgente. */
export type FactInput = { kind: string; causeKey: string; channel: string; confidence: string | null; evidence?: Record<string, unknown> | null };

/** Del 4, el cero de verdad: ayer, día completo, ni una impresión (rama «dia» de la parada con 0). */
export function isTrueZero(f: Pick<FactInput, 'kind' | 'causeKey' | 'evidence'>): boolean {
  if (f.kind !== 'campana_parada_desbocada' || !f.causeKey.startsWith('parada:')) return false;
  const d = ((f.evidence as { data?: { branch?: unknown; yesterday?: unknown } } | null | undefined)?.data ?? {}) as { branch?: unknown; yesterday?: unknown };
  return d.branch === 'dia' && d.yesterday === 0;
}

/** E2: la rama horaria de «la cuenta no sirve» (sin impresiones desde una hora de hoy), deducida del dato horario. */
export const isHourlyNoImpressions = (f: Pick<FactInput, 'kind' | 'causeKey'>): boolean => f.kind === 'cuenta_no_sirve' && f.causeKey.endsWith(':sin_impresiones');

/**
 * ¿Es un HECHO? Tipo que puede serlo, canal «interrupción» y confianza alta (lo rebajado por festivo, con pocas semanas de
 * referencia o al parte no lo es). Del 4, solo el cero de verdad. Los hechos no cuentan para el tope ni se agrupan nunca.
 */
export function isFactFinding(f: FactInput): boolean {
  if (f.channel !== 'interrupcion' || f.confidence !== 'alta') return false;
  // E2 (revisión de la tanda 3): «la cuenta no tiene impresiones desde las HH:00» se deduce del dato horario con la misma
  // estadística que la parada por horas (un retraso del informe horario de Google lo dispara): no es un hecho. Sigue
  // urgente (como el lanzamiento), pero sin tarea automática.
  if (isHourlyNoImpressions(f)) return false;
  if (f.kind === 'campana_parada_desbocada') return isTrueZero(f);
  return (FACT_KINDS as string[]).includes(f.kind);
}
/** Urgente (no espera a «Empiezo» ni a la comida): los hechos y el lanzamiento con canal «interrupción» y confianza alta. */
export function isUrgentFinding(f: FactInput): boolean {
  if (isFactFinding(f)) return true;
  if (isHourlyNoImpressions(f)) return f.channel === 'interrupcion' && f.confidence === 'alta';
  return (URGENT_ONLY_KINDS as string[]).includes(f.kind) && f.channel === 'interrupcion' && f.confidence === 'alta';
}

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

/**
 * Lo único que va a Telegram sin reparto guardado (Enric, 24 dic 2026): la cuenta que no puede servir, la campaña parada,
 * el gasto disparado, el rechazo con gasto y la cuenta sin conversiones (de la medición, solo esa rama interrumpe; el resto
 * va al parte). Lo demás se queda en el panel hasta que un administrador marque a quién va. El técnico va aparte, por el
 * bot de Sistema.
 */
export const TELEGRAM_KINDS: FindingKind[] = ['cuenta_no_sirve', 'campana_parada_desbocada', 'rechazo_con_gasto', 'medicion_rota'];
/** Tipos que nunca se callan: en «Nada» en todas las casillas, van igualmente al dueño (regla dura). */
export const PROTECTED_KINDS: FindingKind[] = ['cuenta_no_sirve', 'campana_parada_desbocada', 'rechazo_con_gasto', ...TECH_KINDS];
export const isProtectedKind = (kind: string): boolean => (PROTECTED_KINDS as string[]).includes(kind);

/** Filas de un tipo. Sin ninguna (reparto nunca guardado): `TELEGRAM_KINDS` y el técnico, al dueño por Telegram; el resto, nada. */
export function routesFor(kind: string, routes: RouteRow[]): { target: Target; channels: Channels }[] {
  const own = routes.filter((r) => r.kind === kind && isTarget(r.target));
  if (!own.length) return ([...TELEGRAM_KINDS, ...TECH_KINDS] as string[]).includes(kind) ? [{ target: 'dueno', channels: { telegram: true, email: false } }] : [];
  return own.map((r) => ({ target: r.target as Target, channels: parseChannels(r.channels) }));
}

/** ¿Está el tipo en «Nada», a propósito o de partida? Se decide con las filas (ninguna casilla con canal), nunca con «nadie lo recibe». */
export function isMutedKind(kind: string, routes: RouteRow[]): boolean {
  return !isProtectedKind(kind) && !routesFor(kind, routes).some((r) => r.channels.telegram || r.channels.email);
}

export type Recipient = { target: PersonTarget; name: string; clickupUserId: string | null; email: string | null; channels: Channels };
/** `muted`: el tipo está en «Nada» (solo en Hoy, sin avisar a nadie); no es un aviso perdido ni cae al dueño. */
export type Resolution = { recipients: Recipient[]; fellBack: boolean; problems: string[]; muted?: boolean };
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
  // «Nada», a propósito o de partida: silencio (solo en Hoy). La regla dura sigue para «había a quién, pero no se le puede
  // entregar» y para los tipos protegidos, que nunca se callan.
  if (isMutedKind(kind, routes)) return { recipients: [], fellBack: false, problems: [], muted: true };
  if (isProtectedKind(kind) && !routesFor(kind, routes).some((r) => r.channels.telegram || r.channels.email)) problems.push('en «Nada»: este tipo no se puede callar, va al dueño');
  // Regla dura: nunca se pierde un aviso.
  return { recipients: ctx.owner ? [{ target: 'dueno', name: ctx.owner.name, clickupUserId: ctx.owner.clickupUserId, email: ctx.owner.email, channels: { telegram: true, email: false } }] : [], fellBack: true, problems };
}

/** Parte de la mañana de cada destino. Sin fila: el dueño por Telegram; una persona, por Telegram. */
export function parteChannels(target: PersonTarget, prefs: { target: string; parteChannels: string }[]): Channels {
  const row = prefs.find((p) => p.target === target);
  const c = row ? parseChannels(row.parteChannels) : { telegram: true, email: false };
  // B3 (revisión de la tanda 3): el parte del dueño lleva el estado de la herramienta (R6a): con los dos canales
  // apagados, Telegram; si no, el «Nada» anularía en silencio la única señal de que la herramienta está ciega.
  return target === 'dueno' && !c.telegram && !c.email ? { telegram: true, email: false } : c;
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

/**
 * Por qué un tipo (o un hallazgo concreto, si se pasa) no admite la tarea automática; null = la admite. Además del tipo
 * (A2), cuentan el canal y la confianza del hallazgo (revisor de la tanda 2): lo que va al parte o con confianza media
 * (festivo, pocas semanas de referencia, la desbocada del mes) nunca se crea solo. Del 4, solo el cero de verdad.
 */
export function autoBlockedReason(kind: string, f?: Omit<FactInput, 'kind'> | null): string | null {
  if ((TECH_KINDS as string[]).includes(kind)) return 'Técnico: nunca crea tarea.';
  if (!(FACT_KINDS as string[]).includes(kind)) return 'Solo los hechos (1, 2, 3 y el cero de verdad del 4): los estadísticos esperan a que la tasa de avisos útiles lo avale.';
  if (!f) return null;
  if (f.channel !== 'interrupcion' || f.confidence !== 'alta') return 'no es un aviso urgente';
  if (isHourlyNoImpressions({ kind, causeKey: f.causeKey })) return 'deducido del dato horario (puede ser un retraso del informe de Google): no es un hecho comprobado';
  if (!isFactFinding({ kind, ...f })) return 'estadístico: del 4 solo es un hecho una campaña con cero impresiones de verdad';
  return null;
}

export type TaskRuleLite = { mode: string; assignee: string | null; dueDays: number | null };
export type TaskCase = {
  kind: string;
  rule: TaskRuleLite | null;
  simulated: boolean;
  hasClient: boolean;
  shadow: boolean;
  hasUsualList: boolean;
  /** Del hallazgo: sin ellos se trata como no urgente (nunca automática). */
  channel?: string | null;
  confidence?: string | null;
  causeKey?: string;
  evidence?: Record<string, unknown> | null;
};
export type TaskDecision = { propose: false; reason: string } | { propose: true; mode: 'aprobacion' | 'automatica'; note: string | null };

/**
 * ¿Este hallazgo tiene propuesta de tarea, y en qué modo? Nunca con el tipo 15 ni sin cliente. La automática solo en los
 * hechos (canal «interrupción», confianza alta y, del 4, el cero de verdad), con cuenta real, fuera del modo sombra y con
 * lista habitual del cliente; si no, pasa a «con aprobación» con el motivo.
 */
export function taskDecision(c: TaskCase): TaskDecision {
  if (!c.rule || c.rule.mode === 'no' || !isTaskMode(c.rule.mode)) return { propose: false, reason: 'sin tarea para este tipo' };
  if ((TECH_KINDS as string[]).includes(c.kind)) return { propose: false, reason: 'técnico: nunca tarea' };
  if (!c.hasClient) return { propose: false, reason: 'la cuenta no tiene cliente: vincula el cliente o crea la tarea a mano' };
  if (c.rule.mode === 'aprobacion') return { propose: true, mode: 'aprobacion', note: c.simulated ? 'cuenta simulada: al aprobar no se crea nada real' : null };
  const blocked = autoBlockedReason(c.kind, { channel: c.channel ?? '', confidence: c.confidence ?? null, causeKey: c.causeKey ?? '', evidence: c.evidence ?? null });
  const kindBlocked = autoBlockedReason(c.kind);
  const why = c.simulated ? 'cuenta simulada' : c.shadow ? 'modo sombra' : kindBlocked ? 'tipo estadístico' : blocked ? blocked : !c.hasUsualList ? 'el cliente no tiene lista habitual' : null;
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

// --- Tanda 3B «Avisos que llegan bien» (29 nov 2026; docs/ads/PLAN-HASTA-CUENTA-REAL.md §2.2 y R6) -------------------------

const SEV_RANK: Record<string, number> = { alta: 0, media: 1, baja: 2 };
/** Orden antes de cortar por el tope (A1): gravedad, dinero expuesto y antigüedad. */
export function rankForCap<T extends { severity: string; exposure: number | null; firstSeenAt: Date }>(xs: T[]): T[] {
  return [...xs].sort((x, y) => (SEV_RANK[x.severity] ?? 1) - (SEV_RANK[y.severity] ?? 1) || (y.exposure ?? 0) - (x.exposure ?? 0) || x.firstSeenAt.getTime() - y.firstSeenAt.getTime());
}

/** ¿Han pasado `minutes` desde el último envío agrupado? (sin envío previo, sí). */
export function groupDue(lastAt: Date | null, now: Date, minutes: number): boolean {
  return !lastAt || now.getTime() - lastAt.getTime() >= minutes * 60_000;
}

export const GROUP_EVERY_MINUTES = 120;
export type PlanItem = { severity: string; exposure: number | null; firstSeenAt: Date; urgent: boolean };

/**
 * A1 · Plan de Telegram de UNA persona. Lo urgente (hechos y lanzamiento) sale siempre, solo y con su detalle: no cuenta
 * para el tope ni se agrupa. El resto se ordena por gravedad y exposición y salen los que quepan en el tope del día; los
 * demás van juntos en un mensaje como mucho cada 2 horas (`hold`: esperan al siguiente tramo y se acumulan).
 */
export function interruptionPlan<T extends PlanItem>(items: T[], o: { sentToday: number; max: number; lastGroupAt: Date | null; now: Date; groupEveryMinutes?: number }): { send: T[]; group: T[]; hold: T[] } {
  const urgent = items.filter((x) => x.urgent);
  const rest = rankForCap(items.filter((x) => !x.urgent));
  const room = Math.max(0, o.max - o.sentToday);
  const over = rest.slice(room);
  const due = groupDue(o.lastGroupAt, o.now, o.groupEveryMinutes ?? GROUP_EVERY_MINUTES);
  return { send: [...urgent, ...rest.slice(0, room)], group: due ? over : [], hold: due ? [] : over };
}

export const MAIL_WINDOW_MINUTES = 15;
export const MAIL_CAP_PER_DAY = 6;
/**
 * A6 · Plan de correo de UNA persona. Lo urgente va en su propio correo al momento. El resto, juntos en un correo como
 * mucho cada 15 minutos; pasado el tope de correos del día, como mucho cada 2 horas (nada se pierde: solo se espacia).
 */
export function mailPlan<T extends { urgent: boolean }>(items: T[], o: { lastMailAt: Date | null; mailsToday: number; now: Date }): { single: T[]; group: T[]; hold: T[]; windowMinutes: number } {
  const windowMinutes = o.mailsToday >= MAIL_CAP_PER_DAY ? GROUP_EVERY_MINUTES : MAIL_WINDOW_MINUTES;
  const rest = items.filter((x) => !x.urgent);
  const due = groupDue(o.lastMailAt, o.now, windowMinutes);
  return { single: items.filter((x) => x.urgent), group: due ? rest : [], hold: due ? [] : rest, windowMinutes };
}

// --- G8 · causa común entre cuentas ---------------------------------------------------------------------------------------

export const COMMON_CAUSE_WINDOW_HOURS = 6;
/** Minutos que espera un aviso que podría ser de causa común antes de salir (para que dé tiempo a juntarlo). */
export const COMMON_CAUSE_HOLD_MINUTES = 10;
/** E4: horas tras abrirse el común en las que un hallazgo nuevo todavía se junta con él. */
export const COMMON_CAUSE_JOIN_HOURS = 24;
/** E4: horas abierto tras las que el común se cierra y sus miembros avisan por su cuenta. */
export const COMMON_CAUSE_MAX_OPEN_HOURS = 48;
/** E4: horas desde que se vio la cuenta por primera vez antes de que sus hallazgos cuenten para la causa común. */
export const COMMON_CAUSE_NEW_ACCOUNT_HOURS = 48;
/** Lo que puede ser una incidencia de Google (entrega o medición): cuenta sin impresiones, campaña parada, medición rota. */
export function commonCauseEligible(f: { kind: string; causeKey: string; confidence?: string | null; evidence?: unknown }): boolean {
  if (f.causeKey.startsWith('comun:')) return false;
  // Revisor de la tanda 3: solo suma lo que la regla afirma con confianza alta. Lo rebajado a propósito (parada tras un
  // festivo o tras un cambio propio, medición en sospecha) o la etiqueta desaparecida sola no puede abrir un aviso urgente
  // de agencia: el día después de un festivo nacional varias cuentas caen a la vez y no es Google.
  if (f.confidence !== undefined && f.confidence !== null && f.confidence !== 'alta') return false;
  const data = (f.evidence as { data?: { branch?: string; level?: string; holiday?: unknown; ownChange?: unknown; silence?: unknown; reachable?: unknown } } | null | undefined)?.data;
  if (data && (data.branch === 'etiqueta' || data.level === 'sospecha' || data.holiday || data.ownChange)) return false;
  if (f.kind === 'cuenta_no_sirve') return f.causeKey.endsWith(':sin_impresiones');
  if (f.kind === 'campana_parada_desbocada') return f.causeKey.startsWith('parada:');
  // De la medición, solo la cuenta sin conversiones que avisa: lo demás es del panel y no abre un aviso de agencia.
  return f.kind === 'medicion_rota' && data?.silence === true && data.reachable !== false;
}
/** Cuántas cuentas a la vez hacen sospechar de Google: 3 o el 20 % de las seguidas, lo que sea mayor. */
export const commonCauseThreshold = (tracked: number) => Math.max(3, Math.ceil(0.2 * Math.max(0, tracked)));
export const commonCauseKey = (kind: string) => `comun:${kind}`;

/**
 * Grupos de causa común: por tipo, los hallazgos vivos de cuenta que empezaron dentro de la ventana (desde el inicio del
 * episodio común ya abierto menos 6 h, o desde ahora menos 6 h) y que suman al menos el umbral de cuentas distintas.
 * Devuelve solo los tipos que llegan.
 */
export function commonCauseGroups<T extends { kind: string; causeKey: string; accountId: string | null; episodeStartedAt: Date }>(
  live: T[],
  tracked: number,
  now: Date,
  openSince: Map<string, Date> = new Map(),
  accountFirstSeen: Map<string, Date | null> = new Map()
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  const need = commonCauseThreshold(tracked);
  const byKind = new Map<string, T[]>();
  const H = 3_600_000;
  for (const f of live) {
    if (!f.accountId || !commonCauseEligible(f)) continue;
    // E4 (revisión de la tanda 3): una cuenta recién conectada abre de golpe sus hallazgos viejos (el episodio empieza en su
    // primera evaluación); al conectar por tandas eso parecería una causa común.
    const seen = accountFirstSeen.get(f.accountId);
    if (seen && now.getTime() - seen.getTime() < COMMON_CAUSE_NEW_ACCOUNT_HOURS * H) continue;
    const since = openSince.get(f.kind);
    // E4: un común que lleva más de 48 h abierto se cierra y suelta a sus miembros (vuelven a avisar por su cuenta).
    if (since && now.getTime() - since.getTime() > COMMON_CAUSE_MAX_OPEN_HOURS * H) continue;
    const from = new Date((since ?? now).getTime() - COMMON_CAUSE_WINDOW_HOURS * H);
    if (f.episodeStartedAt < from) continue;
    // E4: la ventana de un común abierto tiene final (24 h tras abrirse): no se traga lo que empiece semanas después.
    if (since && f.episodeStartedAt.getTime() > since.getTime() + COMMON_CAUSE_JOIN_HOURS * H) continue;
    byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), f]);
  }
  for (const [kind, xs] of byKind) if (new Set(xs.map((x) => x.accountId)).size >= need) out.set(kind, xs);
  return out;
}

// --- R6 · lo que ve el dueño si algo se rompe ------------------------------------------------------------------------------

/**
 * ¿El error es de credencial, permiso o token? (R6c). Solo los códigos de Google y de OAuth: una palabra suelta («token» de
 * paginación) no basta (revisor de la tanda 3B). B2 (revisión de la tanda 3): lo que se guarda en `last_error` es
 * `[familia.VALOR]` de la respuesta (`client.ts` `translateApiError`), con la familia en minúscula inicial
 * (`authenticationError.NOT_ADS_USER`, `authorizationError.USER_PERMISSION_DENIED`, `oauth.invalid_grant`).
 */
export function isCredentialError(msg: string | null | undefined): boolean {
  return /UNAUTHENTICATED|PERMISSION_DENIED|authenticationError\.|authorizationError\.|oauth\.|DEVELOPER_TOKEN_[A-Z_]+|invalid_grant|invalid_client|unauthorized_client|\[http\.401\]/.test(String(msg ?? ''));
}

/**
 * B2 · ¿El error es de la clave o del token (falla igual en todas las cuentas)? A diferencia de un permiso denegado en
 * una cuenta (lo normal cuando un cliente se desvincula de la MCC) o de una cuenta que ya no existe.
 */
export function isKeyError(msg: string | null | undefined): boolean {
  return /UNAUTHENTICATED|oauth\.|DEVELOPER_TOKEN_[A-Z_]+|invalid_grant|invalid_client|unauthorized_client|\[http\.401\]|authenticationError\.(?!CUSTOMER_NOT_FOUND)/.test(String(msg ?? ''));
}

/**
 * B2 · Alcance de un error de credencial o permiso: «global» (la clave, el token o el acceso a la MCC: todas las cuentas
 * ciegas) si falla la lista de la MCC con ese error, si el error es de la clave o del token, o si lo tienen la mitad de las
 * cuentas seguidas o más (mínimo 2). Si no, son las cuentas sueltas que ya no son accesibles (¿desvinculadas?).
 * null si no hay ninguno.
 */
export function credentialScope(input: { mccError: string | null; accounts: { name: string; errors: (string | null)[] }[]; total: number }): { global: boolean; accounts: string[] } | null {
  const hit = input.accounts.filter((a) => a.errors.some(isCredentialError));
  const mcc = isCredentialError(input.mccError);
  if (!mcc && !hit.length) return null;
  const key = isKeyError(input.mccError) || hit.some((a) => a.errors.some(isKeyError));
  const global = mcc || key || hit.length >= Math.max(2, Math.ceil(input.total / 2));
  return { global, accounts: hit.map((a) => a.name) };
}

/**
 * B2 · «Media cartera ciega» (crítico): la mitad de las cuentas o más sin comprobar con 4 o más cuentas; con 2 o 3, solo si
 * lo están todas (la fase que empieza: 2 de 2 sin comprobar no puede ser un aviso silencioso). Una sola cuenta, nunca.
 */
export function isHalfBlind(total: number, blind: number): boolean {
  return blind >= Math.ceil(total / 2) && (total >= 4 || (total >= 2 && blind === total));
}

/**
 * R6d · desde cuándo lleva cada regla sin poder comprobarse (`<cuenta>|<regla>` → día). Se borra la que ya se comprobó y
 * se añade con el día de hoy la que acaba de quedarse ciega.
 */
export function updateBlindSince(prev: Record<string, string>, runs: { key: string; outcome: string }[], today: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of runs) if (r.outcome === 'no_comprobado') out[r.key] = prev[r.key] ?? today;
  return out;
}
/** Reglas que llevan más de `days` días ciegas, y en cuántas cuentas. */
export function blindSummary(since: Record<string, string>, today: string, days = 7): { rules: number; accounts: number } {
  const old = Object.entries(since)
    .filter(([, d]) => daysBetweenYmd(d, today) > days)
    .map(([k]) => k);
  return { rules: new Set(old.map((k) => k.split('|')[1])).size, accounts: new Set(old.map((k) => k.split('|')[0])).size };
}
function daysBetweenYmd(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/**
 * R6a · primera línea fija del parte del dueño: cuántas cuentas se comprobaron, si los datos están completos y el cupo.
 * B3 (revisión de la tanda 3): el parte sale a las 09:00 de Madrid, cuando el día de cupo (Pacífico) acaba de empezar, así
 * que la cifra es la del día de cupo que acaba de cerrar («cupo de ayer»), con las operaciones de vigilancia que se
 * aplazaron por cupo; y `checked` lo calcula quien llama como «fuentes sanas y ayer completo».
 */
export function statusLine(s: { syncEnabled: boolean; total: number; checked: number; completeYesterday: number; opsPctYesterday: number; deferredWatch?: number }): string {
  if (!s.syncEnabled) return 'La descarga está apagada: no se comprueba ninguna cuenta.';
  if (!s.total) return 'Aún no hay cuentas descargadas de la MCC.';
  const data = s.completeYesterday >= s.total ? 'datos cerrados hasta ayer' : `datos cerrados hasta ayer en ${s.completeYesterday} de ${s.total}`;
  const deferred = s.deferredWatch ? ` · ${s.deferredWatch} de vigilancia aplazada${s.deferredWatch === 1 ? '' : 's'} por cupo` : '';
  return `Comprobadas ${s.checked} de ${s.total} cuentas · ${data} · cupo de ayer al ${Math.round(s.opsPctYesterday)} %${deferred}`;
}

/** Línea del parte cuando no se pudo calcular el estado (B3: nunca sale sin decirlo). */
export const STATUS_LINE_FAILED = 'No se pudo calcular el estado de la herramienta: mira Salud.';

/**
 * P1-4 (revisión de la tanda 3) · en modo sombra, la cifra que invita a abrir Hoy y marcar útil o ruido: hallazgos que
 * empezaron en las últimas 24 h y cuántos habrían sido interrupción (también cuando son cero: lo dice).
 */
export function shadowCountsLine(rows: { episodeStartedAt: Date; channel: string }[], now: Date): string {
  const since = now.getTime() - 24 * 3_600_000;
  const fresh = rows.filter((r) => r.episodeStartedAt.getTime() > since && r.episodeStartedAt.getTime() <= now.getTime());
  if (!fresh.length) return 'En las últimas 24 h no salió ningún hallazgo nuevo.';
  const ints = fresh.filter((r) => r.channel === 'interrupcion').length;
  return `En las últimas 24 h: ${fresh.length} hallazgo${fresh.length === 1 ? '' : 's'} nuevo${fresh.length === 1 ? '' : 's'} en Hoy; ${ints} habría${ints === 1 ? '' : 'n'} sido interrupción.`;
}

// --- A3 y A7 · enlaces, botones y contexto ---------------------------------------------------------------------------------

/** 1234567890 → 123-456-7890 (como lo enseña Google Ads, para buscar la cuenta en la MCC). */
export function formatCustomerId(id: string | null | undefined): string | null {
  const d = String(id ?? '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d || null;
}
/** Enlace al hallazgo en la herramienta (null si no hay dirección pública configurada). */
export function findingUrl(baseUrl: string | null | undefined, id: string): string | null {
  const b = String(baseUrl ?? '').replace(/\/+$/, '');
  return b && /^https?:\/\//.test(b) ? `${b}/dashboard/ads/hallazgos/${id}` : null;
}

/** Botones de respuesta rápida de un aviso: «Ya está», «Lo hago yo» y «Mañana» (x:ads:r:<h|y|m>:<hallazgo>). */
export const RESPONSE_BUTTONS: { code: 'h' | 'y' | 'm'; text: string; response: 'hecho' | 'lo_hago_yo' | 'posponer' }[] = [
  { code: 'h', text: '✅ Ya está', response: 'hecho' },
  { code: 'y', text: '🙋 Lo hago yo', response: 'lo_hago_yo' },
  { code: 'm', text: '⏰ Mañana', response: 'posponer' }
];
export const RESPONSE_BUTTON_RE = /^r:(h|y|m):([0-9a-f-]{36})$/;
export function responseButtons(findingId: string): { text: string; data: string }[][] {
  return [RESPONSE_BUTTONS.map((b) => ({ text: b.text, data: `x:ads:r:${b.code}:${findingId}` }))];
}

const TODO_RE = /^(Mira|Revisa|Abre|Comprueba|Pide|Pon|Quita|Sube|Baja|Cambia|Añade|Vincula|Llama|Habla|Confirma|Corrige|Activa|Desactiva|Espera)\b/;
/** Separa la evidencia de lo que la regla dice que hay que hacer (líneas en imperativo). */
export function splitTodo(lines: string[]): { evidence: string[]; todo: string[] } {
  return { evidence: lines.filter((l) => !TODO_RE.test(l.trim())), todo: lines.filter((l) => TODO_RE.test(l.trim())) };
}

/** A7 · descripción de la tarea en ClickUp: cuenta, campaña, enlace al hallazgo, evidencia y «Qué hacer». */
export function taskDescription(x: { title: string; kindLabel: string; accountName: string | null; customerId: string | null; campaignName: string | null; lines: string[]; url: string | null }): string {
  const { evidence, todo } = splitTodo(x.lines);
  const cid = formatCustomerId(x.customerId);
  const account = [x.accountName, cid ? `(${cid})` : null].filter(Boolean).join(' ');
  return [
    x.title,
    '',
    `Tipo: ${x.kindLabel}`,
    account ? `Cuenta: ${account}` : null,
    x.campaignName ? `Campaña: ${x.campaignName}` : null,
    x.url ? `Hallazgo en la herramienta: ${x.url}` : null,
    '',
    ...(evidence.length ? ['Lo que ve la herramienta:', ...evidence.map((l) => `- ${l}`), ''] : []),
    'Qué hacer:',
    ...(todo.length ? todo.map((l) => `- ${l}`) : ['- Revisa la cuenta en Google Ads con lo de arriba y corrígelo allí.']),
    '- Cuando esté, márcalo en la herramienta («Ya está») o cierra esta tarea.',
    '',
    'La herramienta no cambia nada en Google Ads: el cambio se hace a mano.'
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}

/** A7 · comentario en la tarea cuando los datos ya no ven el hallazgo (nunca se cierra la tarea sola). */
export function resolvedTaskComment(day: string): string {
  return `La herramienta ya no ve este problema desde el ${day}. Comprueba en Google Ads que está bien y cierra la tarea.`;
}

// --- E3 · al encender los avisos (feature/ads-final-avisos2) ----------------------------------------------------------------

/** Horas hacia atrás en las que un aviso urgente acumulado en sombra todavía sale al encender. */
export const SWITCH_ON_FRESH_HOURS = 24;
export type BacklogRow = FactInput & { id: string; status: string; recipient: string; notifyState: string | null; episodeStartedAt: Date };

/**
 * E3 (revisión de la tanda 3 y veredicto final): qué pasa con lo acumulado en modo sombra al encender. Solo sale lo nuevo:
 *  - `keep`: lo urgente (hechos, lanzamiento y el aviso de causa común) que empezó en las últimas 24 h: sigue su curso;
 *  - `mark`: todo lo demás que aún no había avisado (abierto o silenciado, de gestor, sin estado o retenido por la causa
 *    común) pasa a `notify_state` «sombra»: se queda en Hoy y no se envía nunca (tampoco al vencer un silencio);
 *  - `oldUrgent`: los urgentes de `mark`, que el mensaje al dueño nombra uno a uno (una página caída hace 30 h que sigue
 *    caída no puede quedarse en una cifra).
 * Los técnicos no se tocan (ya se marcaban también en sombra). Un tipo que no avisa a nadie (`muted`) nunca es urgente aquí.
 */
export function switchOnBacklog<T extends BacklogRow>(rows: T[], now: Date, muted: (kind: string) => boolean = () => false): { keep: T[]; mark: T[]; oldUrgent: T[] } {
  const cut = now.getTime() - SWITCH_ON_FRESH_HOURS * 3_600_000;
  const urgent = (f: T) => !muted(f.kind) && (isUrgentFinding(f) || f.causeKey.startsWith('comun:'));
  const cand = rows.filter((f) => (f.status === 'abierto' || f.status === 'silenciado') && f.channel === 'interrupcion' && f.recipient === 'gestor' && (f.notifyState === null || f.notifyState === 'comun'));
  const keep = cand.filter((f) => f.status === 'abierto' && urgent(f) && f.episodeStartedAt.getTime() >= cut && f.episodeStartedAt.getTime() <= now.getTime());
  const mark = cand.filter((f) => !keep.includes(f));
  return { keep, mark, oldUrgent: mark.filter((f) => f.status === 'abierto' && urgent(f)) };
}

/** Mensaje único al dueño al encender: cuántos quedan en Hoy y los urgentes antiguos, uno a uno (texto plano: lo escapa quien envía). */
export function switchOnLines(o: { marked: number; kept: number; oldUrgent: { accountName: string | null; title: string; url: string | null }[] }): string[] {
  const out = ['Avisos de Google Ads encendidos. Solo sale lo nuevo desde ahora.'];
  out.push(o.marked ? `${o.marked} aviso${o.marked === 1 ? '' : 's'} abierto${o.marked === 1 ? '' : 's'} de antes de encender no se envía${o.marked === 1 ? '' : 'n'}: siguen en Google Ads → Hoy.` : 'No había avisos acumulados en modo sombra.');
  if (o.kept) out.push(`${o.kept} urgente${o.kept === 1 ? '' : 's'} de las últimas 24 h sale${o.kept === 1 ? '' : 'n'} ahora con normalidad.`);
  if (o.oldUrgent.length) {
    out.push('Urgentes de hace más de 24 h que siguen abiertos (míralos o pásalos a quien toque):');
    for (const f of o.oldUrgent.slice(0, 15)) out.push(`• ${f.accountName ?? 'Varias cuentas'}: ${f.title}${f.url ? ` (${f.url})` : ''}`);
    if (o.oldUrgent.length > 15) out.push(`…y ${o.oldUrgent.length - 15} más en Hoy.`);
  }
  return out;
}
