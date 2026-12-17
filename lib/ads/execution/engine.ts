// Módulo Google Ads · motor de ejecución (ADS-17-EXEC, 17 dic 2026). Previsualización: valida lo pedido contra la foto
// de la cuenta, aplica las guardas (compatibilidad, límites del acuerdo, paso máximo, manos quietas, aislamiento), calcula
// el antes/después, genera las operaciones v26, decide el modo (api, manual, bloqueado, sin cambios) y prepara la vuelta
// atrás. Puro: no lee la base de datos ni habla con Google; quien llama le pasa la foto y los límites ya leídos.
import { hashOperations as hashOps, sha256 as sha } from '@/lib/ads/execution/hash';
import { MAX_STEP_PCT, TECHNIQUES } from '@/lib/ads/execution/catalog';
import {
  DAYS_OF_WEEK,
  DEFAULT_EXEC_COMPAT,
  EXEC_API_VERSION,
  EXEC_SNAPSHOT_MAX_AGE_MINUTES,
  type AccountSnapshot,
  type DayOfWeek,
  type DesiredChange,
  type DeviceKind,
  type DiffRow,
  type ExecCompat,
  type ExecIssue,
  type ExecLimits,
  type ExecMode,
  type ExecPurpose,
  type ExecScope,
  type ExecTechnique,
  type ExecutionPreview,
  type GeneratedOperation,
  type PreviewInput,
  type RevertPlan,
  type ScheduleSlot,
  type SnapCampaign
} from '@/lib/ads/execution/contract';
import { buildOp, checkExecOperations, isCustomerId, isNativeId, MAX_EXEC_CAMPAIGNS, modifierOk, shapeOf } from '@/lib/ads/execution/operations';
import { DAY_LABEL, DEVICE_LABEL, fmtModifier, fmtMoney, fmtSlot } from '@/lib/ads/execution/format';

/** Días medios por mes con los que Google reparte el presupuesto diario [30,4; criterio de Google, sin verificar]. */
export const MONTH_DAYS = 30.4;
const SMART = new Set(['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE', 'TARGET_CPA', 'TARGET_ROAS']);

const deltaPct = (before: number, after: number) => (before > 0 ? Math.round(((after - before) / before) * 1000) / 10 : null);
const slotKey = (s: ScheduleSlot) => `${s.day}|${s.startHour}|${s.endHour}|${s.bidModifier ?? ''}`;
const sortSlots = (slots: ScheduleSlot[]) => [...slots].sort((a, b) => DAYS_OF_WEEK.indexOf(a.day) - DAYS_OF_WEEK.indexOf(b.day) || a.startHour - b.startHour);

// --- Lectura de valores de la foto (para el antes/después y la deriva) ---------------------------------------------------

/** Valor canónico de una clave tocada en la foto, o null si la entidad no está. */
export function readKey(s: AccountSnapshot, key: string): string | null {
  const [entity, id, field, extra] = key.split(':');
  if (entity === 'budget') {
    const b = s.budgets.find((x) => x.id === id);
    return b ? String(b.amount) : null;
  }
  if (entity === 'adgroup') {
    const g = s.adGroups.find((x) => x.id === id);
    return g ? `${g.status}|${g.cpcBid ?? ''}` : null;
  }
  if (entity === 'conversion') {
    const c = s.conversionActions.find((x) => x.id === id);
    return c ? `${c.status}|${c.primaryForGoal}` : null;
  }
  if (entity !== 'campaign') return null;
  const c = s.campaigns.find((x) => x.id === id);
  if (!c) return null;
  switch (field) {
    case 'status':
      return c.status;
    case 'networks':
      return `${c.networks.searchPartners}|${c.networks.display}`;
    case 'geotype':
      return c.geoTargetType ?? '';
    case 'locations':
      return [...c.locations.map((l) => l.geoTargetConstantId)].sort().join(',');
    case 'schedule':
      return sortSlots(c.schedule).map(slotKey).join(',');
    case 'targetcpa':
      return `${c.biddingStrategyType}|${c.targetCpa ?? ''}`;
    case 'device':
      return String(c.devices.find((d) => d.device === extra)?.bidModifier ?? '');
    default:
      return null;
  }
}

// --- Contexto de la previsualización ---------------------------------------------------------------------------------------

type Ctx = {
  scope: ExecScope;
  snap: AccountSnapshot;
  limits: ExecLimits;
  purpose: ExecPurpose;
  technique: ExecTechnique;
  now: Date;
  issues: ExecIssue[];
  diffs: DiffRow[];
  ops: GeneratedOperation[];
  steps: string[];
  touched: Set<string>;
  revert: DesiredChange[];
  previousSchedules: ExecutionPreview['previousSchedules'];
  campaigns: Set<string>;
};

const err = (ctx: Ctx, code: string, message: string) => ctx.issues.push({ code, severity: 'error', message });
const manual = (ctx: Ctx, code: string, message: string) => ctx.issues.push({ code, severity: 'manual', message });
const warn = (ctx: Ctx, code: string, message: string) => ctx.issues.push({ code, severity: 'aviso', message });

/** Busca la campaña y aplica las guardas comunes: existe, no está eliminada, no está en manos quietas (salvo volver atrás). */
function campaignFor(ctx: Ctx, id: string): SnapCampaign | null {
  if (!isNativeId(id)) {
    err(ctx, 'id_no_valido', 'Identificador de campaña no válido.');
    return null;
  }
  const c = ctx.snap.campaigns.find((x) => x.id === id);
  if (!c) {
    err(ctx, 'campana_ajena', `La campaña ${id} no está en esta cuenta.`);
    return null;
  }
  ctx.campaigns.add(c.id);
  ctx.touched.add(`campaign:${c.id}:status`);
  if (c.status === 'REMOVED') err(ctx, 'campana_eliminada', `«${c.name}» está eliminada.`);
  lockGuard(ctx, c);
  return c;
}

function lockGuard(ctx: Ctx, c: SnapCampaign) {
  if (ctx.purpose !== 'aplicar' || !c.lockedUntil) return;
  const until = new Date(c.lockedUntil);
  const risk = TECHNIQUES[ctx.technique].risk;
  if (Number.isFinite(until.getTime()) && until > ctx.now && (risk === 'R2' || risk === 'R3')) err(ctx, 'manos_quietas', `«${c.name}» está en manos quietas hasta el ${c.lockedUntil.slice(0, 10)}: espera a evaluar el cambio anterior.`);
}

function stepGuard(ctx: Ctx, label: string, before: number | null, after: number) {
  if (ctx.purpose !== 'aplicar' || before === null || before <= 0) return;
  const max = TECHNIQUES[ctx.technique].maxStepPct ?? MAX_STEP_PCT;
  const pct = Math.abs(((after - before) / before) * 100);
  if (pct > max + 1e-9) err(ctx, 'paso_maximo', `${label}: un cambio del ${String(Math.round(pct * 10) / 10).replace('.', ',')} % supera el ±${max} % por paso.`);
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

// --- Manejadores por tipo de cambio ----------------------------------------------------------------------------------------

function onBudget(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'presupuesto' }>, next: Map<string, number>) {
  const b = ctx.snap.budgets.find((x) => x.id === ch.budgetId);
  if (!isNativeId(ch.budgetId) || !b) return err(ctx, 'presupuesto_ajeno', `El presupuesto ${ch.budgetId} no está en esta cuenta.`);
  if (!positive(ch.amount)) return err(ctx, 'importe_no_valido', 'El importe tiene que ser mayor que cero.');
  const camps = b.campaignIds.map((id) => campaignFor(ctx, id)).filter((c): c is SnapCampaign => Boolean(c));
  const name = camps.map((c) => c.name).join(', ') || `presupuesto ${b.id}`;
  ctx.touched.add(`budget:${b.id}:amount`);
  if (Math.abs(ch.amount - b.amount) < 0.005) return;
  if (b.shared || b.campaignIds.length > 1) manual(ctx, 'presupuesto_compartido', `El presupuesto de «${name}» es compartido: cambiarlo mueve ${b.campaignIds.length} campañas.`);
  stepGuard(ctx, `Presupuesto de «${name}»`, b.amount, ch.amount);
  next.set(b.id, ch.amount);
  const c = ctx.snap.currency;
  ctx.diffs.push({ entity: 'presupuesto', entityId: b.id, entityName: name, field: 'amount', fieldLabel: 'Presupuesto diario', before: fmtMoney(b.amount, c), after: fmtMoney(ch.amount, c), deltaPct: deltaPct(b.amount, ch.amount) });
  ctx.ops.push(buildOp.budgetAmount(ctx.scope.customerId, b.id, ch.amount));
  ctx.steps.push(`Presupuestos → «${name}»: cambia el diario de ${fmtMoney(b.amount, c)} a ${fmtMoney(ch.amount, c)}.`);
  ctx.revert.push({ kind: 'presupuesto', budgetId: b.id, amount: b.amount });
}

/** Tras todos los presupuestos: la inversión total no sube sin acuerdo ni por encima del máximo acordado. */
function budgetTotals(ctx: Ctx, next: Map<string, number>) {
  if (!next.size) return;
  const before = ctx.snap.budgets.reduce((s, b) => s + b.amount, 0);
  const after = ctx.snap.budgets.reduce((s, b) => s + (next.get(b.id) ?? b.amount), 0);
  const c = ctx.snap.currency;
  if (after > before + 0.005) {
    if (!ctx.limits.agreed || ctx.limits.monthlyBudgetMax === null) return err(ctx, 'sin_acuerdo', 'Sin presupuesto acordado con el cliente no se sube la inversión: es decisión del cliente.');
    if (after * MONTH_DAYS > ctx.limits.monthlyBudgetMax + 0.005)
      return err(ctx, 'supera_acuerdo', `El total pasaría a unos ${fmtMoney(after * MONTH_DAYS, c)} al mes, por encima del máximo acordado (${fmtMoney(ctx.limits.monthlyBudgetMax, c)}).`);
  }
  if (ctx.technique === 'T16' && after > before + 0.005) warn(ctx, 'mas_inversion', 'Esto sube la inversión total, no solo la mueve: confírmalo con el acuerdo.');
}

function onCpc(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'cpc_grupo' }>) {
  const g = ctx.snap.adGroups.find((x) => x.id === ch.adGroupId);
  if (!isNativeId(ch.adGroupId) || !g) return err(ctx, 'grupo_ajeno', `El grupo ${ch.adGroupId} no está en esta cuenta.`);
  const c = campaignFor(ctx, g.campaignId);
  if (!c) return;
  if (g.status === 'REMOVED') return err(ctx, 'grupo_eliminado', `El grupo «${g.name}» está eliminado.`);
  if (!positive(ch.cpcBid)) return err(ctx, 'importe_no_valido', 'El CPC tiene que ser mayor que cero.');
  ctx.touched.add(`adgroup:${g.id}:cpc`);
  if (g.cpcBid !== null && Math.abs(ch.cpcBid - g.cpcBid) < 0.005) return;
  if (c.biddingStrategyType !== 'MANUAL_CPC') manual(ctx, 'cpc_en_estrategia', `«${c.name}» puja con ${c.biddingStrategyType}: el tope de CPC está en la estrategia, no en el grupo.`);
  if (g.cpcBid === null) manual(ctx, 'cpc_sin_base', `El grupo «${g.name}» no tiene CPC propio: no hay base para medir el paso.`);
  stepGuard(ctx, `CPC de «${g.name}»`, g.cpcBid, ch.cpcBid);
  const cur = ctx.snap.currency;
  ctx.diffs.push({ entity: 'grupo', entityId: g.id, entityName: `${c.name} › ${g.name}`, field: 'cpcBid', fieldLabel: 'CPC máximo', before: g.cpcBid === null ? 'sin CPC propio' : fmtMoney(g.cpcBid, cur), after: fmtMoney(ch.cpcBid, cur), deltaPct: g.cpcBid === null ? null : deltaPct(g.cpcBid, ch.cpcBid) });
  ctx.ops.push(buildOp.adGroupCpc(ctx.scope.customerId, g.id, ch.cpcBid));
  ctx.steps.push(`Grupos de anuncios → «${g.name}»: pon el CPC máximo en ${fmtMoney(ch.cpcBid, cur)}.`);
  if (g.cpcBid !== null) ctx.revert.push({ kind: 'cpc_grupo', adGroupId: g.id, cpcBid: g.cpcBid });
}

function onNetworks(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'redes' }>) {
  const c = campaignFor(ctx, ch.campaignId);
  if (!c) return;
  if (c.channelType !== 'SEARCH') return err(ctx, 'no_busqueda', `«${c.name}» no es de Búsqueda: las redes solo se tocan en Búsqueda.`);
  ctx.touched.add(`campaign:${c.id}:networks`);
  const partners = ch.searchPartners ?? c.networks.searchPartners;
  const display = ch.display ?? c.networks.display;
  const yes = (v: boolean) => (v ? 'activadas' : 'desactivadas');
  if (partners !== c.networks.searchPartners) ctx.diffs.push({ entity: 'campana', entityId: c.id, entityName: c.name, field: 'searchPartners', fieldLabel: 'Socios de búsqueda', before: yes(c.networks.searchPartners), after: yes(partners), deltaPct: null });
  if (display !== c.networks.display) ctx.diffs.push({ entity: 'campana', entityId: c.id, entityName: c.name, field: 'display', fieldLabel: 'Display dentro de Búsqueda', before: yes(c.networks.display), after: yes(display), deltaPct: null });
  if (partners === c.networks.searchPartners && display === c.networks.display) return;
  ctx.ops.push(buildOp.networks(ctx.scope.customerId, c.id, partners, display));
  ctx.steps.push(`«${c.name}» → Configuración → Redes: socios de búsqueda ${partners ? 'sí' : 'no'}, Display ${display ? 'sí' : 'no'}.`);
  ctx.revert.push({ kind: 'redes', campaignId: c.id, searchPartners: c.networks.searchPartners, display: c.networks.display });
}

function onDevice(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'dispositivo' }>, after: Map<string, Map<DeviceKind, number | null>>) {
  const c = campaignFor(ctx, ch.campaignId);
  if (!c) return;
  if (ch.bidModifier !== null && !modifierOk(ch.bidModifier)) return err(ctx, 'ajuste_fuera_rango', 'El ajuste tiene que ser −100 % o estar entre −90 % y +900 %.');
  const d = c.devices.find((x) => x.device === ch.device);
  ctx.touched.add(`campaign:${c.id}:device:${ch.device}`);
  if (!d || !isNativeId(d.criterionId)) return manual(ctx, 'sin_criterio_dispositivo', `No se ve el criterio de ${DEVICE_LABEL[ch.device]} en «${c.name}».`);
  const norm = (m: number | null) => (m === null || m === 1 ? null : m);
  if (norm(d.bidModifier) === norm(ch.bidModifier)) return;
  if (SMART.has(c.biddingStrategyType) && ch.bidModifier !== 0 && ch.bidModifier !== null) return err(ctx, 'smart_ajuste', `«${c.name}» usa Smart Bidding: el ajuste por dispositivo solo sirve como −100 %. Mejor un objetivo distinto por dispositivo.`);
  const map = after.get(c.id) ?? new Map(c.devices.map((x) => [x.device, x.bidModifier] as const));
  map.set(ch.device, ch.bidModifier);
  after.set(c.id, map);
  if ([...map.values()].every((m) => m === 0)) err(ctx, 'sin_dispositivos', `«${c.name}» se quedaría sin ningún dispositivo.`);
  ctx.diffs.push({ entity: 'campana', entityId: c.id, entityName: c.name, field: `device.${ch.device}`, fieldLabel: `Ajuste en ${DEVICE_LABEL[ch.device]}`, before: fmtModifier(d.bidModifier), after: fmtModifier(ch.bidModifier), deltaPct: null });
  ctx.ops.push(buildOp.deviceModifier(ctx.scope.customerId, c.id, d.criterionId, ch.bidModifier));
  ctx.steps.push(`«${c.name}» → Dispositivos → ${DEVICE_LABEL[ch.device]}: ajuste ${fmtModifier(ch.bidModifier)}.`);
  ctx.revert.push({ kind: 'dispositivo', campaignId: c.id, device: ch.device, bidModifier: d.bidModifier });
}

function onGeoType(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'tipo_geo' }>) {
  const c = campaignFor(ctx, ch.campaignId);
  if (!c) return;
  if (ch.geoTargetType !== 'PRESENCE' && ch.geoTargetType !== 'PRESENCE_OR_INTEREST') return err(ctx, 'tipo_no_valido', 'Tipo de segmentación de zona no admitido.');
  ctx.touched.add(`campaign:${c.id}:geotype`);
  if (c.geoTargetType === ch.geoTargetType) return;
  const label = (t: string | null) => (t === 'PRESENCE' ? 'presencia' : t === 'PRESENCE_OR_INTEREST' ? 'presencia o interés' : 'sin leer');
  if (c.geoTargetType === null) manual(ctx, 'geo_sin_leer', `No se leyó el tipo de zona actual de «${c.name}».`);
  if (ch.geoTargetType === 'PRESENCE_OR_INTEREST') warn(ctx, 'interes', 'Presencia o interés abre la campaña a gente fuera de la zona: apunta el motivo.');
  ctx.diffs.push({ entity: 'campana', entityId: c.id, entityName: c.name, field: 'geoTargetType', fieldLabel: 'Segmentación de zona', before: label(c.geoTargetType), after: label(ch.geoTargetType), deltaPct: null });
  ctx.ops.push(buildOp.geoType(ctx.scope.customerId, c.id, ch.geoTargetType));
  ctx.steps.push(`«${c.name}» → Configuración → Ubicaciones → Opciones: ${label(ch.geoTargetType)}.`);
  if (c.geoTargetType) ctx.revert.push({ kind: 'tipo_geo', campaignId: c.id, geoTargetType: c.geoTargetType });
}

function onZones(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'zonas' }>) {
  const c = campaignFor(ctx, ch.campaignId);
  if (!c) return;
  ctx.touched.add(`campaign:${c.id}:locations`);
  const ids = [...ch.add, ...ch.remove];
  if (ids.some((x) => !/^\d{1,12}$/.test(x))) return err(ctx, 'zona_no_valida', 'Identificador de zona no válido.');
  const current = new Map(c.locations.map((l) => [l.geoTargetConstantId, l.criterionId] as const));
  const add = [...new Set(ch.add)].filter((g) => {
    if (current.has(g)) warn(ctx, 'zona_ya_esta', `La zona ${g} ya está en «${c.name}».`);
    return !current.has(g);
  });
  const remove = [...new Set(ch.remove)];
  for (const g of remove) if (!current.has(g)) return err(ctx, 'zona_no_esta', `La zona ${g} no está en «${c.name}».`);
  if (add.some((g) => remove.includes(g))) return err(ctx, 'zona_contradictoria', 'Una zona no se puede añadir y quitar a la vez.');
  if (!add.length && !remove.length) return;
  const afterCount = c.locations.length - remove.length + add.length;
  if (afterCount <= 0) return err(ctx, 'sin_zonas', `«${c.name}» se quedaría sin zonas, es decir, abierta a todo el mundo.`);
  ctx.diffs.push({
    entity: 'campana',
    entityId: c.id,
    entityName: c.name,
    field: 'locations',
    fieldLabel: 'Zonas',
    before: `${c.locations.length} zonas`,
    after: `${afterCount} zonas (${add.length ? `+${add.join(', +')}` : ''}${add.length && remove.length ? '; ' : ''}${remove.length ? `−${remove.join(', −')}` : ''})`,
    deltaPct: null
  });
  for (const g of add) ctx.ops.push(buildOp.locationCreate(ctx.scope.customerId, c.id, g));
  for (const g of remove) {
    const crit = current.get(g)!;
    if (!isNativeId(crit)) return err(ctx, 'criterio_no_valido', 'Criterio de zona no válido en la foto.');
    ctx.ops.push(buildOp.criterionRemove(ctx.scope.customerId, c.id, crit, 'criterio.zona.quitar'));
  }
  ctx.steps.push(`«${c.name}» → Ubicaciones: ${add.length ? `añade ${add.join(', ')}` : ''}${add.length && remove.length ? ' y ' : ''}${remove.length ? `quita ${remove.join(', ')}` : ''}.`);
  ctx.revert.push({ kind: 'zonas', campaignId: c.id, add: remove, remove: add });
}

/** Franjas válidas: horas enteras 0-24, inicio < fin, días válidos, sin solaparse en el mismo día. */
export function scheduleProblem(slots: ScheduleSlot[]): string | null {
  if (slots.length > 6 * 7) return 'como mucho 6 franjas por día';
  const byDay = new Map<DayOfWeek, ScheduleSlot[]>();
  for (const s of slots) {
    if (!DAYS_OF_WEEK.includes(s.day)) return 'día no válido';
    if (!Number.isInteger(s.startHour) || !Number.isInteger(s.endHour) || s.startHour < 0 || s.endHour > 24 || s.startHour >= s.endHour) return 'franja con horas no válidas';
    if (s.bidModifier !== null && !modifierOk(s.bidModifier)) return 'ajuste de franja fuera de rango';
    byDay.set(s.day, [...(byDay.get(s.day) ?? []), s]);
  }
  for (const [day, list] of byDay) {
    if (list.length > 6) return `más de 6 franjas el ${DAY_LABEL[day]}`;
    const sorted = [...list].sort((a, b) => a.startHour - b.startHour);
    for (let i = 1; i < sorted.length; i++) if (sorted[i].startHour < sorted[i - 1].endHour) return `franjas solapadas el ${DAY_LABEL[day]}`;
  }
  return null;
}

const daySummary = (slots: ScheduleSlot[], day: DayOfWeek) => {
  const list = sortSlots(slots.filter((s) => s.day === day));
  return list.length ? list.map(fmtSlot).join(', ') : 'sin anuncios';
};

function onSchedule(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'horario' }>) {
  const c = campaignFor(ctx, ch.campaignId);
  if (!c) return;
  const problem = scheduleProblem(ch.slots);
  if (problem) return err(ctx, 'horario_no_valido', `Horario de «${c.name}»: ${problem}.`);
  ctx.touched.add(`campaign:${c.id}:schedule`);
  const before = c.schedule.map(({ day, startHour, endHour, bidModifier }) => ({ day, startHour, endHour, bidModifier }));
  const beforeKeys = new Set(before.map(slotKey));
  const afterKeys = new Set(ch.slots.map(slotKey));
  const toRemove = c.schedule.filter((s) => !afterKeys.has(slotKey(s)));
  const toCreate = ch.slots.filter((s) => !beforeKeys.has(slotKey(s)));
  if (!toRemove.length && !toCreate.length) return;
  if (SMART.has(c.biddingStrategyType) && ch.slots.some((s) => s.bidModifier !== null && s.bidModifier !== 1))
    return err(ctx, 'smart_franja', `«${c.name}» usa Smart Bidding: el horario solo sirve para excluir franjas, sin ajustes de puja.`);
  if (!ch.slots.length) warn(ctx, 'sin_franjas', `Sin franjas, «${c.name}» se anuncia a todas horas.`);
  if (before.length === 0 && ch.slots.length) warn(ctx, 'primer_horario', `«${c.name}» no tenía programación: lo que quede fuera de las franjas deja de anunciarse.`);
  ctx.previousSchedules.push({ campaignId: c.id, campaignName: c.name, slots: sortSlots(before) });
  for (const day of DAYS_OF_WEEK) {
    const b = daySummary(before.length ? before : [], day);
    const a = daySummary(ch.slots, day);
    const beforeText = before.length ? b : 'todo el día';
    const afterText = ch.slots.length ? a : 'todo el día';
    if (beforeText !== afterText) ctx.diffs.push({ entity: 'campana', entityId: c.id, entityName: c.name, field: `schedule.${day}`, fieldLabel: `Horario del ${DAY_LABEL[day]}`, before: beforeText, after: afterText, deltaPct: null });
  }
  for (const s of toRemove) {
    if (!isNativeId(s.criterionId)) return err(ctx, 'criterio_no_valido', 'Criterio de franja no válido en la foto.');
    ctx.ops.push(buildOp.criterionRemove(ctx.scope.customerId, c.id, s.criterionId, 'criterio.horario.quitar'));
  }
  for (const s of toCreate) ctx.ops.push(buildOp.scheduleCreate(ctx.scope.customerId, c.id, s));
  ctx.steps.push(`«${c.name}» → Programación de anuncios: apunta la programación anterior (está en la copia de abajo) y deja solo las franjas nuevas.`);
  if (ctx.technique === 'T13') ctx.steps.push('Antes, comprueba el recurso de llamada fuera del horario de la ficha: los formularios nocturnos pueden ser leads baratos.');
  ctx.revert.push({ kind: 'horario', campaignId: c.id, slots: sortSlots(before) });
}

function onTargetCpa(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'objetivo_cpa' }>) {
  const c = campaignFor(ctx, ch.campaignId);
  if (!c) return;
  if (!positive(ch.targetCpa)) return err(ctx, 'importe_no_valido', 'El objetivo tiene que ser mayor que cero.');
  ctx.touched.add(`campaign:${c.id}:targetcpa`);
  if (c.targetCpa !== null && Math.abs(c.targetCpa - ch.targetCpa) < 0.005) return;
  const cur = ctx.snap.currency;
  if (ctx.limits.cplMax !== null && ch.targetCpa > ctx.limits.cplMax + 0.005) return err(ctx, 'supera_cpl', `El objetivo (${fmtMoney(ch.targetCpa, cur)}) supera el CPL máximo acordado (${fmtMoney(ctx.limits.cplMax, cur)}).`);
  const strategy = c.biddingStrategyType;
  if (strategy !== 'MAXIMIZE_CONVERSIONS' && strategy !== 'TARGET_CPA') manual(ctx, 'otra_estrategia', `«${c.name}» puja con ${strategy}: poner objetivo de CPA es cambiar de estrategia y se hace a mano.`);
  if (c.portfolioStrategy) manual(ctx, 'cartera', `«${c.name}» usa una estrategia de cartera: el objetivo afecta a otras campañas.`);
  if (c.targetCpa === null) manual(ctx, 'sin_objetivo_previo', `«${c.name}» no tenía objetivo: añadir el primero cambia lo que aprende la puja.`);
  stepGuard(ctx, `Objetivo de CPA de «${c.name}»`, c.targetCpa, ch.targetCpa);
  ctx.diffs.push({ entity: 'campana', entityId: c.id, entityName: c.name, field: 'targetCpa', fieldLabel: 'Objetivo de CPA', before: c.targetCpa === null ? 'sin objetivo' : fmtMoney(c.targetCpa, cur), after: fmtMoney(ch.targetCpa, cur), deltaPct: c.targetCpa === null ? null : deltaPct(c.targetCpa, ch.targetCpa) });
  if (strategy === 'MAXIMIZE_CONVERSIONS' || strategy === 'TARGET_CPA') ctx.ops.push(buildOp.targetCpa(ctx.scope.customerId, c.id, strategy, ch.targetCpa));
  ctx.steps.push(`«${c.name}» → Configuración → Puja: objetivo de CPA ${fmtMoney(ch.targetCpa, cur)}.`);
  if (c.targetCpa !== null) ctx.revert.push({ kind: 'objetivo_cpa', campaignId: c.id, targetCpa: c.targetCpa });
}

function onConversion(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'conversion_principal' }>, primaryAfter: Map<string, boolean>) {
  const a = ctx.snap.conversionActions.find((x) => x.id === ch.conversionActionId);
  if (!isNativeId(ch.conversionActionId) || !a) return err(ctx, 'conversion_ajena', `La acción de conversión ${ch.conversionActionId} no está en esta cuenta.`);
  if (a.status === 'REMOVED') return err(ctx, 'conversion_eliminada', `«${a.name}» está eliminada.`);
  ctx.touched.add(`conversion:${a.id}:primary`);
  if (a.primaryForGoal === ch.primaryForGoal) return;
  primaryAfter.set(a.id, ch.primaryForGoal);
  const lbl = (p: boolean) => (p ? 'principal' : 'secundaria');
  ctx.diffs.push({ entity: 'conversion', entityId: a.id, entityName: a.name, field: 'primaryForGoal', fieldLabel: 'Tipo de acción', before: lbl(a.primaryForGoal), after: lbl(ch.primaryForGoal), deltaPct: null });
  ctx.ops.push(buildOp.conversionPrimary(ctx.scope.customerId, a.id, ch.primaryForGoal));
  ctx.steps.push(`Objetivos → Conversiones → «${a.name}»: márcala como ${lbl(ch.primaryForGoal)}. Avisa al cliente antes.`);
  ctx.revert.push({ kind: 'conversion_principal', conversionActionId: a.id, primaryForGoal: a.primaryForGoal });
}

const DATE_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function onExclusion(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'exclusion_datos' }>) {
  const camps = [...new Set(ch.campaignIds)].map((id) => campaignFor(ctx, id)).filter((c): c is SnapCampaign => Boolean(c));
  if (!ch.campaignIds.length) return err(ctx, 'sin_campanas', 'La exclusión necesita al menos una campaña afectada.');
  if (camps.length !== new Set(ch.campaignIds).size) return;
  if (!DATE_TIME.test(ch.startDateTime) || !DATE_TIME.test(ch.endDateTime) || ch.startDateTime >= ch.endDateTime) return err(ctx, 'fechas_no_validas', 'Fechas de la exclusión no válidas (AAAA-MM-DD HH:MM:SS, inicio antes del fin).');
  const days = (Date.parse(ch.endDateTime.replace(' ', 'T') + 'Z') - Date.parse(ch.startDateTime.replace(' ', 'T') + 'Z')) / 86_400_000;
  if (days > 14) warn(ctx, 'exclusion_larga', `La exclusión dura ${Math.round(days)} días: Google la recomienda para periodos cortos.`);
  const names = camps.map((c) => c.name).join(', ');
  ctx.diffs.push({ entity: 'cuenta', entityId: ctx.scope.customerId, entityName: names, field: 'dataExclusion', fieldLabel: 'Exclusión de datos', before: 'ninguna', after: `del ${ch.startDateTime.slice(0, 16)} al ${ch.endDateTime.slice(0, 16)}`, deltaPct: null });
  ctx.ops.push(buildOp.dataExclusion(ctx.scope.customerId, camps.map((c) => c.id), ch.startDateTime, ch.endDateTime));
  ctx.steps.push(`Herramientas → Estrategias de puja → Exclusiones de datos: crea una del ${ch.startDateTime} al ${ch.endDateTime} solo en ${names}.`);
}

const AUTO_LABEL = { autoaplicadas: 'recomendaciones autoaplicadas', ai_max: 'AI Max', textos_automaticos: 'textos automáticos' } as const;

function onAutomation(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'automatismo' }>) {
  const c = ch.campaignId === null ? null : campaignFor(ctx, ch.campaignId);
  if (ch.campaignId !== null && !c) return;
  if (!(ch.item in AUTO_LABEL)) return err(ctx, 'automatismo_no_valido', 'Automatismo no admitido.');
  const where = c ? `«${c.name}»` : 'la cuenta';
  if (ch.enabled && ch.item === 'ai_max') warn(ctx, 'ai_max', 'AI Max solo como experimento, nunca por defecto.');
  ctx.diffs.push({ entity: c ? 'campana' : 'cuenta', entityId: c?.id ?? ctx.scope.customerId, entityName: c?.name ?? 'Cuenta', field: ch.item, fieldLabel: AUTO_LABEL[ch.item], before: 'sin leer', after: ch.enabled ? 'activado' : 'desactivado', deltaPct: null });
  ctx.steps.push(
    ch.item === 'autoaplicadas'
      ? `Recomendaciones → Aplicar automáticamente: ${ch.enabled ? 'activa' : 'desactiva'} las que tocan gasto en ${where}.`
      : `${where} → Configuración: ${ch.enabled ? 'activa' : 'desactiva'} ${AUTO_LABEL[ch.item]}.`
  );
}

function onReview(ctx: Ctx, ch: Extract<DesiredChange, { kind: 'revision' }>) {
  if (ch.campaignId !== null && !campaignFor(ctx, ch.campaignId)) return;
  const note = String(ch.note ?? '').trim().slice(0, 300);
  if (note) ctx.steps.push(note);
  ctx.steps.push('Valida la franja en otro periodo antes de tocar nada.', 'Comprueba el retardo de conversión y la calidad de los leads de esas horas.', 'Si hace falta cambiar la programación, prepárala como T15.');
}

// --- Previsualización ---------------------------------------------------------------------------------------------------

function minutesOld(iso: string, now: Date): number | null {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? (now.getTime() - t) / 60_000 : null;
}

/** Prepara la vista previa completa de un cambio. No escribe nada en ningún sitio. */
export function previewChange(input: PreviewInput): ExecutionPreview {
  const purpose: ExecPurpose = input.purpose === 'revertir' ? 'revertir' : 'aplicar';
  const compat: ExecCompat = input.compat ?? DEFAULT_EXEC_COMPAT;
  const spec = TECHNIQUES[input.technique];
  const ctx: Ctx = {
    scope: input.scope,
    snap: input.snapshot,
    limits: input.limits,
    purpose,
    technique: input.technique,
    now: input.now,
    issues: [],
    diffs: [],
    ops: [],
    steps: [],
    touched: new Set(),
    revert: [],
    previousSchedules: [],
    campaigns: new Set()
  };

  // Aislamiento: ámbito completo y foto de ESA cuenta.
  const s = input.scope;
  const scopeOk = Boolean(spec) && typeof s?.tenantId === 'string' && s.tenantId.length > 0 && typeof s.clientId === 'string' && s.clientId.length > 0 && typeof s.accountId === 'string' && s.accountId.length > 0 && isCustomerId(s.customerId);
  if (!spec) err(ctx, 'tecnica_desconocida', 'Técnica desconocida.');
  else if (!scopeOk) err(ctx, 'ambito', 'Falta la organización, el cliente o la cuenta.');
  else if (input.snapshot?.customerId !== s.customerId) err(ctx, 'foto_ajena', 'La foto es de otra cuenta.');
  else if (!Array.isArray(input.changes) || !input.changes.length) err(ctx, 'sin_cambios_pedidos', 'No hay nada que previsualizar.');
  else {
    const nextBudgets = new Map<string, number>();
    const devicesAfter = new Map<string, Map<DeviceKind, number | null>>();
    const primaryAfter = new Map<string, boolean>();
    for (const ch of input.changes) {
      if (!spec.kinds.includes(ch.kind)) {
        err(ctx, 'cambio_no_admitido', `${spec.id} no admite cambios de tipo «${ch.kind}».`);
        continue;
      }
      switch (ch.kind) {
        case 'presupuesto':
          onBudget(ctx, ch, nextBudgets);
          break;
        case 'cpc_grupo':
          onCpc(ctx, ch);
          break;
        case 'redes':
          onNetworks(ctx, ch);
          break;
        case 'dispositivo':
          onDevice(ctx, ch, devicesAfter);
          break;
        case 'tipo_geo':
          onGeoType(ctx, ch);
          break;
        case 'zonas':
          onZones(ctx, ch);
          break;
        case 'horario':
          onSchedule(ctx, ch);
          break;
        case 'objetivo_cpa':
          onTargetCpa(ctx, ch);
          break;
        case 'conversion_principal':
          onConversion(ctx, ch, primaryAfter);
          break;
        case 'exclusion_datos':
          onExclusion(ctx, ch);
          break;
        case 'automatismo':
          onAutomation(ctx, ch);
          break;
        case 'revision':
          onReview(ctx, ch);
          break;
      }
    }
    budgetTotals(ctx, nextBudgets);
    if (primaryAfter.size) {
      const anyPrimary = input.snapshot.conversionActions.filter((a) => a.status !== 'REMOVED').some((a) => primaryAfter.get(a.id) ?? a.primaryForGoal);
      if (!anyPrimary) err(ctx, 'sin_principal', 'La cuenta se quedaría sin ninguna conversión principal: primero la señal nueva, después se degrada la vieja.');
    }
    if (ctx.campaigns.size > MAX_EXEC_CAMPAIGNS) err(ctx, 'demasiadas_campanas', `Como mucho ${MAX_EXEC_CAMPAIGNS} campañas por cambio.`);
    const dupKeys = new Set<string>();
    for (const ch of input.changes) {
      const k = `${ch.kind}:${'budgetId' in ch ? ch.budgetId : 'adGroupId' in ch ? ch.adGroupId : 'conversionActionId' in ch ? ch.conversionActionId : 'campaignId' in ch ? ch.campaignId : ''}:${'device' in ch ? ch.device : 'item' in ch ? ch.item : ''}`;
      if (dupKeys.has(k) && ch.kind !== 'exclusion_datos' && ch.kind !== 'revision') err(ctx, 'cambio_repetido', 'El mismo elemento aparece dos veces en el cambio.');
      dupKeys.add(k);
    }
  }

  // Lista blanca y coherencia de las formas declaradas.
  const operations = ctx.ops;
  if (operations.length) {
    const refused = checkExecOperations(s.customerId, operations.map((o) => o.operation));
    if (refused) err(ctx, 'lista_blanca', `Operación rechazada: ${refused}.`);
    for (const o of operations) {
      const r = shapeOf(s.customerId, o.operation);
      const same = 'shape' in r && (r.shape === o.shape || (r.shape.endsWith('.quitar') && o.shape.endsWith('.quitar')));
      if (!same) err(ctx, 'forma_incoherente', 'Una operación no corresponde a su forma declarada.');
    }
  }

  // Modo.
  const hasErrors = ctx.issues.some((i) => i.severity === 'error');
  const reasons: string[] = [];
  let mode: ExecMode;
  const infoOnly = input.changes?.some?.((c) => c.kind === 'revision' || c.kind === 'automatismo');
  if (hasErrors) {
    mode = 'bloqueado';
    reasons.push(...ctx.issues.filter((i) => i.severity === 'error').map((i) => i.message));
  } else if (!ctx.diffs.length && !operations.length && !infoOnly) {
    mode = 'sin_cambios';
    reasons.push('Lo pedido ya es lo que hay en la cuenta.');
  } else {
    const why: string[] = [];
    if (!spec.apiEligible) why.push(`Se hace a mano: ${spec.manualReason ?? 'no se aplica desde la herramienta'}.`);
    if (compat.apiVersion !== EXEC_API_VERSION) why.push(`La compatibilidad comprobada es de ${compat.apiVersion}, no de ${EXEC_API_VERSION}.`);
    const unverified = [...new Set(operations.map((o) => o.shape).filter((sh) => !compat.verifiedShapes.includes(sh)))];
    if (unverified.length) why.push(`Operación sin verificar en ${EXEC_API_VERSION}: ${unverified.join(', ')}.`);
    if (!operations.length && spec.apiEligible) why.push('No hay operación que la herramienta pueda generar para esto.');
    if (!input.snapshot.live) why.push('La foto sale de lo guardado, no de una lectura en vivo.');
    const age = minutesOld(input.snapshot.capturedAt, input.now);
    if (age === null || age > EXEC_SNAPSHOT_MAX_AGE_MINUTES) why.push(`La foto de la cuenta tiene más de ${EXEC_SNAPSHOT_MAX_AGE_MINUTES} minutos.`);
    if (age !== null && age < -5) why.push('La foto tiene una fecha futura.');
    why.push(...ctx.issues.filter((i) => i.severity === 'manual').map((i) => i.message));
    mode = why.length ? 'manual' : 'api';
    reasons.push(...(why.length ? why : ['Todo comprobado: se puede aplicar tras confirmar.']));
  }

  // Vuelta atrás.
  let revert: RevertPlan;
  if (input.technique === 'T03') revert = { kind: 'no_reversible', note: 'Una exclusión de datos no se deshace: si el periodo estaba mal, se corrige su fecha.' };
  else if (input.technique === 'T13bis') revert = { kind: 'no_reversible', note: 'No cambia nada: no hay vuelta atrás.' };
  else if (input.technique === 'T34') revert = { kind: 'manual', steps: ctx.diffs.map((d) => `Deja «${d.fieldLabel}» como estaba en ${d.entityName}.`), note: 'El estado anterior no se lee: apúntalo antes de cambiarlo.' };
  else if (ctx.revert.length) revert = { kind: 'cambios', technique: input.technique, changes: ctx.revert, note: `Se prepara como otro cambio con su vista previa y su confirmación. ${spec?.id === 'T47' || spec?.id === 'T16' ? 'Volver al presupuesto anterior.' : 'Volver al valor anterior.'}` };
  else revert = { kind: 'manual', steps: ['Devuelve en Google Ads los valores del «antes» de esta vista previa.'], note: 'Sin valor anterior completo para prepararla sola.' };

  const touched = [...ctx.touched].sort().map((key) => ({ key, value: readKey(input.snapshot, key) ?? '' }));
  const rawOps = operations.map((o) => o.operation);
  const oh = hashOps(rawOps);
  const preparedAt = input.now.toISOString();
  const previewHash = sha({ scope: input.scope, technique: input.technique, purpose, ops: rawOps, touched, snapshotAt: input.snapshot?.capturedAt ?? '', mode });
  return {
    previewHash,
    opsHash: oh,
    scope: input.scope,
    technique: input.technique,
    purpose,
    risk: spec?.risk ?? 'R3',
    mode,
    reasons,
    issues: ctx.issues,
    diffs: ctx.diffs,
    operations: mode === 'bloqueado' ? [] : operations,
    manualSteps: ctx.steps,
    revert,
    previousSchedules: ctx.previousSchedules,
    touched,
    snapshotAt: input.snapshot?.capturedAt ?? '',
    preparedAt
  };
}

/** ¿Qué ha cambiado en la cuenta desde la vista previa? Lista de claves con valor distinto (vacía = nada). */
export function detectDrift(preview: Pick<ExecutionPreview, 'touched'>, current: AccountSnapshot): string[] {
  return preview.touched.filter((t) => (readKey(current, t.key) ?? '') !== t.value).map((t) => t.key);
}

/** Prepara la vuelta atrás como una vista previa nueva sobre la foto ACTUAL (sin límite de paso; con todas las demás guardas). */
export function prepareRevert(preview: ExecutionPreview, snapshot: AccountSnapshot, limits: ExecLimits, now: Date, compat?: ExecCompat): ExecutionPreview | null {
  if (preview.revert.kind !== 'cambios') return null;
  return previewChange({ scope: preview.scope, technique: preview.revert.technique, purpose: 'revertir', changes: preview.revert.changes, snapshot, limits, compat, now });
}
