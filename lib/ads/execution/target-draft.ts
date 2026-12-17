// Borradores simulados de mutateOperations (Google Ads REST). Sin I/O ni credenciales: no aplica cambios reales.
export type Op = Record<string, unknown>;
export type Day = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';
export type Slot = { day: Day; start: number; end: number; bidModifier?: number };
export type Target = {
  customerId: string; campaignId: string; manualCpc: boolean;
  device?: 'MOBILE'|'DESKTOP'|'TABLET'; criterionId?: string; geoTargetId?: string; currentModifier?: number; bidModifier?: number;
  previousSchedule?: (Slot & { criterionId: string })[]; desiredSchedule?: Slot[];
};

const DAYS: Day[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const SUPPORTED = new Set([1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 24, 25, 26, 27, 28]);
const DEVICE_CRITERION: Record<number, string> = { 24: 'MOBILE', 25: 'DESKTOP', 26: 'TABLET' };
const isId = (s: unknown): s is string => typeof s === 'string' && /^[1-9]\d{0,18}$/.test(s);
const fail = (m: string): never => { throw new Error(`Bloqueado: ${m}`); };

function hours(slots: Slot[]): Set<string> {
  const h = new Set<string>();
  for (const s of slots) for (let i = s.start; i < s.end; i++) h.add(`${s.day}:${i}`);
  return h;
}
const allHours = () => hours(DAYS.map(day => ({ day, start: 0, end: 24 })));
const subset = (a: Set<string>, b: Set<string>) => [...a].every(x => b.has(x));

function validateSchedule(slots: Slot[], label: string, manualCpc: boolean): void {
  if (!Array.isArray(slots) || slots.length === 0) fail(`${label}: horario vacío`);
  const perDay = new Map<Day, Slot[]>();
  for (const s of slots) {
    if (!s || !DAYS.includes(s.day)) fail(`${label}: día inválido`);
    if (!Number.isInteger(s.start) || !Number.isInteger(s.end) || s.start < 0 || s.end > 24 || s.start >= s.end)
      fail(`${label}: franja inválida en ${s.day}`);
    if (s.bidModifier !== undefined) {
      if (!Number.isFinite(s.bidModifier) || s.bidModifier < 0.1 || s.bidModifier > 10) fail(`${label}: modificador inválido`);
      if (!manualCpc && s.bidModifier !== 1) fail(`${label}: ajuste horario incompatible con puja automatizada`);
    }
    perDay.set(s.day, [...(perDay.get(s.day) ?? []), s]);
  }
  for (const [day, list] of perDay) {
    if (list.length > 6) fail(`${label}: más de 6 franjas en ${day}`);
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) if (list[i].start < list[i - 1].end) fail(`${label}: solape en ${day}`);
  }
}

function checkModifier(ctx: Target, dir: -1 | 0 | 1): number {
  if (!ctx.manualCpc) fail('ajuste de puja incompatible con puja automatizada');
  const m = ctx.bidModifier as number, c = ctx.currentModifier ?? 1;
  if (!Number.isFinite(m) || !Number.isFinite(c) || c <= 0 || m < 0.1 || m > 10) fail('modificador inválido');
  const r = m / c - 1;
  if (Math.abs(r) > 0.2 + 1e-9) fail('cambio de modificador superior al 20%');
  if (Math.abs(r) < 1e-9) fail('modificador sin cambio');
  if ((dir < 0 && r > 0) || (dir > 0 && r < 0)) fail('dirección contraria a la operación');
  return Math.round(m * 100) / 100;
}

function scheduleOps(id: number, ctx: Target, campaign: string, critBase: string): Op[] {
  const prev = ctx.previousSchedule ?? [], desired = ctx.desiredSchedule ?? [];
  if (prev.length) validateSchedule(prev, 'previo', true);
  validateSchedule(desired, 'deseado', ctx.manualCpc);
  if (prev.some(p => !isId(p.criterionId))) fail('criterionId previo inválido');
  const before = prev.length ? hours(prev) : allHours(), after = hours(desired);
  const same = before.size === after.size && subset(after, before);
  const daysOf = (h: Set<string>) => new Set([...h].map(x => x.split(':')[0]));
  if (id !== 6 && same) fail('horario deseado idéntico al previo');
  if ([1, 2, 3].includes(id) && !subset(after, before)) fail('la exclusión no puede ampliar horas');
  if (id === 1 && [...after].some(x => Number(x.split(':')[1]) < 7)) fail('sigue activa la madrugada 00-07');
  if (id === 2 && daysOf(after).size !== daysOf(before).size) fail('excluir franja no debe eliminar días');
  if (id === 3 && daysOf(after).size >= daysOf(before).size) fail('no se excluye ningún día completo');
  const modifier = (list: Slot[], key: string) => {
    const [day, hour] = key.split(':');
    return list.find(s => s.day === day && s.start <= +hour && +hour < s.end)?.bidModifier ?? 1;
  };
  if (new Set(prev.map(s => s.criterionId)).size !== prev.length) fail('criterio repetido');
  const changes = [...after].map(key => modifier(desired,key) / modifier(prev,key) - 1);
  if (id !== 6 && changes.some(n => n !== 0)) fail('se alterarían pujas al programar');
  if (id === 6) {
    if (!changes.some(n => n !== 0) || changes.some(n => Math.abs(n)>0.200000001)) fail('revisar ajuste horario');
    if (!ctx.manualCpc) fail('puja por hora incompatible con puja automatizada');
    if (!same) fail('la puja por hora no debe cambiar las horas activas');
    if (desired.some(s => s.bidModifier !== undefined && Math.abs(s.bidModifier - 1) > 0.2 + 1e-9)) fail('ajuste horario superior al 20%');
  }
  const removes = prev.map(p => ({ campaignCriterionOperation: { remove: `${critBase}${p.criterionId}` } }));
  const creates = desired.map(s => ({ campaignCriterionOperation: { create: {
    campaign, adSchedule: { dayOfWeek: s.day, startHour: s.start, startMinute: 'ZERO', endHour: s.end, endMinute: 'ZERO' },
    ...(s.bidModifier !== undefined ? { bidModifier: Math.round(s.bidModifier * 100) / 100 } : {}) } } }));
  return [...removes, ...creates];
}

export function targeting(id: number, ctx: Target): Op[] {
  if (!Number.isInteger(id) || !SUPPORTED.has(id)) fail(`operación ${id} no soportada`);
  if (!ctx || typeof ctx.customerId !== 'string' || !/^\d{10}$/.test(ctx.customerId) || !isId(ctx.campaignId)) fail('ids inválidos');
  if (typeof ctx.manualCpc !== 'boolean') fail('tipo de puja desconocido');
  const campaign = `customers/${ctx.customerId}/campaigns/${ctx.campaignId}`;
  const critBase = `customers/${ctx.customerId}/campaignCriteria/${ctx.campaignId}~`;
  const crit = () => isId(ctx.criterionId) ? `${critBase}${ctx.criterionId}` : fail('criterionId inválido');
  const geo = () => isId(ctx.geoTargetId) ? `geoTargetConstants/${ctx.geoTargetId}` : fail('geoTargetId inválido');
  const campUpdate = (update: Op, updateMask: string): Op[] =>
    [{ campaignOperation: { update: { resourceName: campaign, ...update }, updateMask } }];
  const critUpdate = (bidModifier: number): Op[] =>
    [{ campaignCriterionOperation: { update: { resourceName: crit(), bidModifier }, updateMask: 'bidModifier' } }];
  if (id <= 6) return scheduleOps(id, ctx, campaign, critBase);
  if (id >= 24 && id <= 26 && ctx.device !== DEVICE_CRITERION[id]) fail('criterio de dispositivo no corresponde');
  switch (id) {
    case 7: return campUpdate({ geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE' } }, 'geoTargetTypeSetting.positiveGeoTargetType');
    case 8: return [{ campaignCriterionOperation: { remove: crit() } }];
    case 9: return [{ campaignCriterionOperation: { create: { campaign, location: { geoTargetConstant: geo() }, negative: true } } }];
    case 10: return [{ campaignCriterionOperation: { create: { campaign, location: { geoTargetConstant: geo() } } } }];
    case 11: return critUpdate(checkModifier(ctx, 0));
    case 24: return critUpdate(checkModifier(ctx, -1));
    case 25: return critUpdate(checkModifier(ctx, 1));
    case 26: return critUpdate(0);
    case 27: return campUpdate({ networkSettings: { targetSearchNetwork: false } }, 'networkSettings.targetSearchNetwork');
    case 28: return campUpdate({ networkSettings: { targetContentNetwork: false } }, 'networkSettings.targetContentNetwork');
  }
  return fail(`operación ${id} no soportada`);
}
