// Módulo Google Ads · ensayo de cambios (ADS-17-EXECUI). Puro, sin base de datos ni red: convierte lo leído de una cuenta
// (o el ejemplo ficticio) en (1) la foto y el ámbito que usa el motor de vista previa, que se quedan en el servidor, y (2)
// el paquete público para la pantalla, con referencias opacas en lugar de ids. También traduce la petición del navegador
// a cambios del motor validando cada referencia contra ESA foto, y aplica cambios a una foto para ensayar la vuelta atrás.
import { DAYS_OF_WEEK, type AccountSnapshot, type DayOfWeek, type DesiredChange, type DeviceKind, type ExecLimits, type ExecScope, type GeoTargetType, type ScheduleSlot, type SnapCampaign } from '@/lib/ads/execution/contract';
import {
  MAX_EVIDENCE_LINES,
  REAL_UNSUPPORTED,
  REHEARSAL_TECHNIQUES,
  TECHNIQUE_FORM,
  TECHNIQUES_FOR_CAPABILITY,
  type DayPreset,
  type RehearsalAdGroup,
  type RehearsalBundle,
  type RehearsalCampaign,
  type RehearsalProposal,
  type RehearsalRequest,
  type RehearsalSource,
  type RehearsalTechnique
} from '@/lib/ads/preview/contract';

// --- Entrada cruda (la llena el cargador del servidor o el ejemplo) ------------------------------------------------------

export type RawSlot = { day: string; startHour: number; startMinute?: number; endHour: number; endMinute?: number; bidModifier?: number | null; criterionId?: string };

export type RawCampaign = {
  nativeId: string;
  name: string | null;
  status: string | null;
  channelType: string | null;
  biddingStrategyType: string | null;
  portfolio: boolean;
  budgetNativeId: string | null;
  targetCpa: number | null;
  schedule: RawSlot[] | null;
  lockedUntil?: string | null;
  /** Solo si se conocen de verdad (el ejemplo). En la cuenta real no se guardan. */
  networks?: { googleSearch: boolean; searchPartners: boolean; display: boolean };
  geoTargetType?: GeoTargetType | null;
  devices?: { criterionId: string; device: DeviceKind; bidModifier: number | null }[];
};

export type RawBudget = { nativeId: string; amount: number | null; period: string | null; shared: boolean };
export type RawAdGroup = { nativeId: string; campaignNativeId: string; name: string | null; status: string | null; cpcBid: number | null };
export type RawProposal = { id: string; capability: string; capLabel: string; title: string; risk: string; status: string; lines: string[]; campaignNativeIds: string[] };

export type RawAccount = {
  source: RehearsalSource;
  simulated: boolean;
  scope: { tenantId: string; clientId: string | null; accountId: string; customerId: string };
  currency: string | null;
  capturedAt: string;
  live: boolean;
  campaigns: RawCampaign[];
  budgets: RawBudget[];
  adGroups: RawAdGroup[];
  proposals: RawProposal[];
  limits: ExecLimits;
};

/** Lo que se queda en el servidor: foto, ámbito y tablas de referencias. Nunca se serializa hacia el navegador. */
export type RehearsalContext = {
  source: RehearsalSource;
  scope: ExecScope;
  snapshot: AccountSnapshot;
  limits: ExecLimits;
  bundle: RehearsalBundle;
  campaignRefs: Map<string, string>;
  adGroupRefs: Map<string, string>;
  proposals: Map<string, RehearsalProposal>;
  /** Campañas cuya programación se reconstruyó sin los ids reales de las franjas (o con minutos): el horario va a mano. */
  scheduleUnreliable: Set<string>;
};

// --- Etiquetas ---------------------------------------------------------------------------------------------------------

const SMART = new Set(['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE', 'TARGET_CPA', 'TARGET_ROAS']);
const BIDDING_LABEL: Record<string, string> = {
  MANUAL_CPC: 'CPC manual',
  MAXIMIZE_CONVERSIONS: 'Maximizar conversiones',
  MAXIMIZE_CONVERSION_VALUE: 'Maximizar valor',
  TARGET_CPA: 'CPA objetivo',
  TARGET_ROAS: 'ROAS objetivo',
  MAXIMIZE_CLICKS: 'Maximizar clics',
  TARGET_SPEND: 'Maximizar clics',
  TARGET_IMPRESSION_SHARE: 'Cuota de impresiones'
};
const STATUS_LABEL: Record<string, string> = { ENABLED: 'Activa', PAUSED: 'En pausa' };
const DAY_SHORT: Record<DayOfWeek, string> = { MONDAY: 'lun', TUESDAY: 'mar', WEDNESDAY: 'mié', THURSDAY: 'jue', FRIDAY: 'vie', SATURDAY: 'sáb', SUNDAY: 'dom' };
const pad = (h: number) => String(h).padStart(2, '0');

export function scheduleText(slots: ScheduleSlot[]): string {
  if (!slots.length) return 'todo el día';
  return DAYS_OF_WEEK.filter((d) => slots.some((s) => s.day === d))
    .map((d) => `${DAY_SHORT[d]} ${slots.filter((s) => s.day === d).sort((a, b) => a.startHour - b.startHour).map((s) => `${pad(s.startHour)}-${pad(s.endHour)}`).join(', ')}`)
    .join(' · ');
}

const ID = /^\d{1,19}$/;
const isDay = (d: string): d is DayOfWeek => (DAYS_OF_WEEK as readonly string[]).includes(d);
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// --- Construcción ------------------------------------------------------------------------------------------------------

/** Construye el contexto privado y el paquete público a partir de lo leído. No lanza: lo que no cuadra, se deja fuera. */
export function buildRehearsal(raw: RawAccount): RehearsalContext {
  const currency = raw.currency && /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : 'EUR';
  const scheduleUnreliable = new Set<string>();
  const campaignRefs = new Map<string, string>();
  const adGroupRefs = new Map<string, string>();
  const budgetsById = new Map(raw.budgets.filter((b) => ID.test(b.nativeId)).map((b) => [b.nativeId, b] as const));

  // Solo campañas activas o en pausa con id válido; las eliminadas no se ensayan.
  const camps = raw.campaigns.filter((c) => ID.test(c.nativeId) && (c.status === 'ENABLED' || c.status === 'PAUSED'));
  const snapCampaigns: SnapCampaign[] = [];
  const publicCampaigns: RehearsalCampaign[] = [];
  let synthetic = 900_000_000;
  camps.forEach((c, i) => {
    const ref = `C${i + 1}`;
    campaignRefs.set(ref, c.nativeId);
    const slots: (ScheduleSlot & { criterionId: string })[] = [];
    for (const s of c.schedule ?? []) {
      if (!isDay(s.day) || !finite(s.startHour) || !finite(s.endHour)) {
        scheduleUnreliable.add(c.nativeId);
        continue;
      }
      const start = Math.floor(s.startHour);
      const end = Math.min(24, Math.ceil(s.endHour + ((s.endMinute ?? 0) > 0 ? 1 : 0)));
      if ((s.startMinute ?? 0) !== 0 || (s.endMinute ?? 0) !== 0) scheduleUnreliable.add(c.nativeId);
      const hasId = typeof s.criterionId === 'string' && ID.test(s.criterionId);
      if (!hasId) scheduleUnreliable.add(c.nativeId);
      slots.push({ day: s.day, startHour: start, endHour: end, bidModifier: finite(s.bidModifier) ? s.bidModifier : null, criterionId: hasId ? s.criterionId! : String(synthetic++) });
    }
    const b = c.budgetNativeId ? budgetsById.get(c.budgetNativeId) : undefined;
    const dailyBudget = b && finite(b.amount) && b.amount > 0 && (b.period === null || b.period === 'DAILY') ? b.amount : null;
    const shareCount = c.budgetNativeId ? camps.filter((x) => x.budgetNativeId === c.budgetNativeId).length : 0;
    const strategy = c.biddingStrategyType ?? 'UNKNOWN';
    const lockedUntil = c.lockedUntil && /^\d{4}-\d{2}-\d{2}/.test(c.lockedUntil) ? c.lockedUntil : null;
    snapCampaigns.push({
      id: c.nativeId,
      name: c.name ?? ref,
      status: c.status as 'ENABLED' | 'PAUSED',
      channelType: c.channelType ?? 'UNKNOWN',
      biddingStrategyType: strategy,
      portfolioStrategy: c.portfolio,
      budgetId: dailyBudget !== null ? c.budgetNativeId : null,
      networks: c.networks ?? { googleSearch: true, searchPartners: false, display: false },
      geoTargetType: c.geoTargetType ?? null,
      targetCpa: finite(c.targetCpa) ? c.targetCpa : null,
      locations: [],
      devices: c.devices ?? [],
      schedule: slots,
      lockedUntil
    });
    publicCampaigns.push({
      ref,
      name: c.name ?? ref,
      statusLabel: STATUS_LABEL[c.status ?? ''] ?? 'Desconocido',
      biddingLabel: BIDDING_LABEL[strategy] ?? 'Otra estrategia',
      smartBidding: SMART.has(strategy),
      portfolio: c.portfolio,
      budget: dailyBudget,
      budgetShared: Boolean(b?.shared) || shareCount > 1,
      targetCpa: finite(c.targetCpa) ? c.targetCpa : null,
      scheduleText: scheduleText(slots),
      lockedUntil: lockedUntil ? lockedUntil.slice(0, 10) : null,
      ...(c.networks ? { networks: { searchPartners: c.networks.searchPartners, display: c.networks.display } } : {}),
      ...(c.geoTargetType !== undefined ? { geoTargetType: c.geoTargetType } : {})
    });
  });

  const nativeCamps = new Set(snapCampaigns.map((c) => c.id));
  const usedBudgets = new Set(snapCampaigns.map((c) => c.budgetId).filter((x): x is string => Boolean(x)));
  const snapBudgets = [...usedBudgets].map((id) => {
    const b = budgetsById.get(id)!;
    return { id, amount: b.amount as number, shared: b.shared, campaignIds: snapCampaigns.filter((c) => c.budgetId === id).map((c) => c.id) };
  });

  const groups = raw.adGroups.filter((g) => ID.test(g.nativeId) && nativeCamps.has(g.campaignNativeId) && (g.status === 'ENABLED' || g.status === 'PAUSED'));
  const refOfCampaign = new Map([...campaignRefs].map(([ref, id]) => [id, ref] as const));
  const publicGroups: RehearsalAdGroup[] = groups.map((g, i) => {
    const ref = `G${i + 1}`;
    adGroupRefs.set(ref, g.nativeId);
    return { ref, campaignRef: refOfCampaign.get(g.campaignNativeId)!, name: g.name ?? ref, cpc: finite(g.cpcBid) ? g.cpcBid : null };
  });

  const snapshot: AccountSnapshot = {
    customerId: raw.scope.customerId,
    currency,
    capturedAt: raw.capturedAt,
    live: raw.live,
    campaigns: snapCampaigns,
    budgets: snapBudgets,
    adGroups: groups.map((g) => ({ id: g.nativeId, campaignId: g.campaignNativeId, name: g.name ?? g.nativeId, status: g.status as 'ENABLED' | 'PAUSED', cpcBid: finite(g.cpcBid) ? g.cpcBid : null })),
    conversionActions: []
  };

  // Técnicas disponibles con estos datos.
  const unsupported: RehearsalBundle['unsupported'] = [];
  const techniques = REHEARSAL_TECHNIQUES.filter((t) => {
    if (raw.source === 'real' && REAL_UNSUPPORTED[t]) {
      unsupported.push({ technique: t, reason: REAL_UNSUPPORTED[t] });
      return false;
    }
    return true;
  });

  // Propuestas de la revisión con técnica ensayable (solo las «que mirar»), con su evidencia ya visible en la fila.
  const proposals = new Map<string, RehearsalProposal>();
  for (const p of raw.proposals) {
    if (proposals.size >= 20) break;
    if (p.status !== 'mal') continue;
    const tech = (TECHNIQUES_FOR_CAPABILITY[p.capability] ?? []).filter((t) => techniques.includes(t));
    if (!tech.length) continue;
    const ref = `P${proposals.size + 1}`;
    proposals.set(ref, {
      ref,
      title: clip(p.title, 160),
      capLabel: clip(p.capLabel, 80),
      risk: /^(R[0-3]|RC)$/.test(p.risk) ? p.risk : 'R2',
      techniques: [...tech],
      campaignRefs: p.campaignNativeIds.map((id) => refOfCampaign.get(String(id))).filter((x): x is string => Boolean(x)),
      evidence: p.lines.slice(0, MAX_EVIDENCE_LINES).map((l) => clip(String(l), 300))
    });
  }

  const unavailable = !raw.scope.clientId
    ? 'La cuenta no está enlazada a un cliente: sin cliente no hay acuerdo con el que comprobar el cambio.'
    : !snapCampaigns.length
      ? 'No hay campañas activas o en pausa guardadas de esta cuenta.'
      : null;

  const bundle: RehearsalBundle = {
    source: raw.source,
    simulatedAccount: raw.simulated,
    currency,
    snapshotAt: raw.capturedAt,
    campaigns: publicCampaigns,
    adGroups: publicGroups,
    proposals: [...proposals.values()],
    techniques: [...techniques],
    unsupported,
    limits: { agreed: raw.limits.agreed, monthlyBudgetMax: raw.limits.monthlyBudgetMax, cplMax: raw.limits.cplMax },
    unavailable
  };

  return {
    source: raw.source,
    scope: { tenantId: raw.scope.tenantId, clientId: raw.scope.clientId ?? '', accountId: raw.scope.accountId, customerId: raw.scope.customerId },
    snapshot,
    limits: raw.limits,
    bundle,
    campaignRefs,
    adGroupRefs,
    proposals,
    scheduleUnreliable
  };
}

// --- Petición → cambios del motor -----------------------------------------------------------------------------------------

const PRESET_DAYS: Record<DayPreset, readonly DayOfWeek[]> = {
  todos: DAYS_OF_WEEK,
  laborables: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'],
  finde: ['SATURDAY', 'SUNDAY']
};
const MAX_AMOUNT = 10_000_000;
const okAmount = (n: unknown): n is number => finite(n) && n > 0 && n <= MAX_AMOUNT;
const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * Valida la petición (que llega del navegador y no es de fiar) contra ESTE contexto y la traduce a cambios del motor.
 * Toda referencia tiene que existir en la foto de la cuenta; lo demás se rechaza sin pistas sobre otras cuentas.
 */
export function requestToChanges(ctx: RehearsalContext, req: unknown): { ok: true; request: RehearsalRequest; campaignId: string; changes: DesiredChange[] } | { ok: false; error: string } {
  if (!isObj(req) || !isObj(req.values)) return { ok: false, error: 'Petición no válida.' };
  if (req.source !== ctx.source) return { ok: false, error: 'La petición no corresponde a estos datos.' };
  const technique = req.technique as RehearsalTechnique;
  if (!(REHEARSAL_TECHNIQUES as readonly string[]).includes(String(technique))) return { ok: false, error: 'Técnica no admitida en el ensayo.' };
  if (!ctx.bundle.techniques.includes(technique)) return { ok: false, error: `Con estos datos no se ensaya: ${REAL_UNSUPPORTED[technique] ?? 'falta información'}. Hazlo a mano.` };
  if (ctx.bundle.unavailable) return { ok: false, error: ctx.bundle.unavailable };
  const campaignId = typeof req.campaignRef === 'string' ? ctx.campaignRefs.get(req.campaignRef) : undefined;
  if (!campaignId) return { ok: false, error: 'Esa campaña no está en esta cuenta.' };
  let proposalRef: string | null = null;
  if (req.proposalRef !== null && req.proposalRef !== undefined) {
    const p = typeof req.proposalRef === 'string' ? ctx.proposals.get(req.proposalRef) : undefined;
    if (!p) return { ok: false, error: 'Esa propuesta no está en la revisión de esta cuenta.' };
    if (!p.techniques.includes(technique)) return { ok: false, error: 'Esa técnica no corresponde a la propuesta elegida.' };
    proposalRef = p.ref;
  }
  const v = req.values;
  const form = TECHNIQUE_FORM[technique];
  if (v.form !== form) return { ok: false, error: 'Los valores no corresponden a la técnica.' };
  const camp = ctx.snapshot.campaigns.find((c) => c.id === campaignId)!;
  let changes: DesiredChange[];
  let values: RehearsalRequest['values'];
  switch (form) {
    case 'presupuesto': {
      if (!okAmount(v.amount)) return { ok: false, error: 'El presupuesto tiene que ser un importe mayor que cero.' };
      if (!camp.budgetId) return { ok: false, error: 'No se leyó un presupuesto diario de esa campaña: hazlo a mano.' };
      changes = [{ kind: 'presupuesto', budgetId: camp.budgetId, amount: round2(v.amount) }];
      values = { form, amount: round2(v.amount) };
      break;
    }
    case 'objetivo_cpa': {
      if (!okAmount(v.targetCpa)) return { ok: false, error: 'El objetivo tiene que ser un importe mayor que cero.' };
      changes = [{ kind: 'objetivo_cpa', campaignId, targetCpa: round2(v.targetCpa) }];
      values = { form, targetCpa: round2(v.targetCpa) };
      break;
    }
    case 'cpc_grupo': {
      const gid = typeof v.adGroupRef === 'string' ? ctx.adGroupRefs.get(v.adGroupRef) : undefined;
      const g = gid ? ctx.snapshot.adGroups.find((x) => x.id === gid) : undefined;
      if (!g || g.campaignId !== campaignId) return { ok: false, error: 'Ese grupo no está en la campaña elegida.' };
      if (!okAmount(v.cpc)) return { ok: false, error: 'El CPC tiene que ser un importe mayor que cero.' };
      changes = [{ kind: 'cpc_grupo', adGroupId: g.id, cpcBid: round2(v.cpc) }];
      values = { form, adGroupRef: v.adGroupRef as string, cpc: round2(v.cpc) };
      break;
    }
    case 'horario': {
      const allDay = v.allDay === true;
      const days = v.days as DayPreset;
      if (!(days in PRESET_DAYS)) return { ok: false, error: 'Días no válidos.' };
      const start = v.startHour;
      const end = v.endHour;
      if (!allDay && (!Number.isInteger(start) || !Number.isInteger(end) || (start as number) < 0 || (end as number) > 24 || (start as number) >= (end as number)))
        return { ok: false, error: 'La franja necesita una hora de inicio anterior a la de fin, en horas enteras.' };
      const slots: ScheduleSlot[] = allDay ? [] : PRESET_DAYS[days].map((day) => ({ day, startHour: start as number, endHour: end as number, bidModifier: null }));
      changes = [{ kind: 'horario', campaignId, slots }];
      values = { form, allDay, days, startHour: allDay ? 0 : (start as number), endHour: allDay ? 24 : (end as number) };
      break;
    }
    case 'redes': {
      if (typeof v.searchPartners !== 'boolean' || typeof v.display !== 'boolean') return { ok: false, error: 'Redes no válidas.' };
      changes = [{ kind: 'redes', campaignId, searchPartners: v.searchPartners, display: v.display }];
      values = { form, searchPartners: v.searchPartners, display: v.display };
      break;
    }
    case 'dispositivo': {
      if (v.device !== 'MOBILE' && v.device !== 'DESKTOP' && v.device !== 'TABLET') return { ok: false, error: 'Dispositivo no válido.' };
      const pct = v.modifierPct;
      if (pct !== null && (!finite(pct) || pct < -100 || pct > 900)) return { ok: false, error: 'El ajuste va de −100 % a +900 %.' };
      const modifier = pct === null || pct === 0 ? null : pct === -100 ? 0 : Math.round((1 + pct / 100) * 100) / 100;
      changes = [{ kind: 'dispositivo', campaignId, device: v.device, bidModifier: modifier }];
      values = { form, device: v.device, modifierPct: pct === null ? null : pct };
      break;
    }
    case 'tipo_geo': {
      if (v.geoTargetType !== 'PRESENCE' && v.geoTargetType !== 'PRESENCE_OR_INTEREST') return { ok: false, error: 'Tipo de zona no válido.' };
      changes = [{ kind: 'tipo_geo', campaignId, geoTargetType: v.geoTargetType }];
      values = { form, geoTargetType: v.geoTargetType };
      break;
    }
  }
  return { ok: true, request: { source: ctx.source, proposalRef, technique, campaignRef: req.campaignRef as string, values }, campaignId, changes };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// --- Aplicar cambios a una foto (para ensayar la vuelta atrás sin red) ------------------------------------------------------

/** Copia de la foto con los cambios aplicados. Lo que no sabe aplicar lo deja igual. No muta la entrada. */
export function applyChanges(snapshot: AccountSnapshot, changes: DesiredChange[]): AccountSnapshot {
  const s: AccountSnapshot = JSON.parse(JSON.stringify(snapshot));
  let nextId = 800_000_000;
  for (const ch of changes) {
    switch (ch.kind) {
      case 'presupuesto': {
        const b = s.budgets.find((x) => x.id === ch.budgetId);
        if (b) b.amount = ch.amount;
        break;
      }
      case 'cpc_grupo': {
        const g = s.adGroups.find((x) => x.id === ch.adGroupId);
        if (g) g.cpcBid = ch.cpcBid;
        break;
      }
      case 'redes': {
        const c = s.campaigns.find((x) => x.id === ch.campaignId);
        if (c) c.networks = { ...c.networks, searchPartners: ch.searchPartners ?? c.networks.searchPartners, display: ch.display ?? c.networks.display };
        break;
      }
      case 'dispositivo': {
        const d = s.campaigns.find((x) => x.id === ch.campaignId)?.devices.find((x) => x.device === ch.device);
        if (d) d.bidModifier = ch.bidModifier;
        break;
      }
      case 'tipo_geo': {
        const c = s.campaigns.find((x) => x.id === ch.campaignId);
        if (c) c.geoTargetType = ch.geoTargetType;
        break;
      }
      case 'zonas': {
        const c = s.campaigns.find((x) => x.id === ch.campaignId);
        if (c) {
          c.locations = c.locations.filter((l) => !ch.remove.includes(l.geoTargetConstantId));
          for (const g of ch.add) if (!c.locations.some((l) => l.geoTargetConstantId === g)) c.locations.push({ criterionId: String(nextId++), geoTargetConstantId: g });
        }
        break;
      }
      case 'horario': {
        const c = s.campaigns.find((x) => x.id === ch.campaignId);
        if (c) c.schedule = ch.slots.map((x) => ({ ...x, criterionId: String(nextId++) }));
        break;
      }
      case 'objetivo_cpa': {
        const c = s.campaigns.find((x) => x.id === ch.campaignId);
        if (c) c.targetCpa = ch.targetCpa;
        break;
      }
      case 'conversion_principal': {
        const a = s.conversionActions.find((x) => x.id === ch.conversionActionId);
        if (a) a.primaryForGoal = ch.primaryForGoal;
        break;
      }
      default:
        break;
    }
  }
  return s;
}
