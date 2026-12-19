import type { PpcInput, PpcInventory } from '@/lib/ads/ppc-types';

type X = PpcInput & { target?: string; second?: string; start?: string; end?: string; evidence?: string };
type Action = { id: string; name: string; category: string; origin: string; primary: boolean; counting: string; recent: number };
type V = PpcInventory & {
  today?: string; subs?: string[]; actions?: Action[];
  goals?: { category: string; origin: string; biddable: boolean }[]; outages?: { id: string; start: string; end: string }[];
};
type Out = { operations: Record<string, unknown>[]; description: string };

const CID = /^(?!0{10}$)\d{10}$/, NID = /^[1-9]\d{0,18}$/, ENUM = /^[A-Z][A-Z_]{1,60}$/;
const LEAD = new Set(['SUBMIT_LEAD_FORM', 'IMPORTED_LEAD', 'QUALIFIED_LEAD', 'CONVERTED_LEAD', 'CONTACT', 'BOOK_APPOINTMENT', 'REQUEST_QUOTE', 'PHONE_CALL_LEAD', 'SIGNUP']);
const DAY_MS = 86_400_000;
const fail = (m: string): never => { throw new Error(`Bloqueado: ${m}`); };
const day = (s: unknown): number => {
  const m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return fail('fecha inválida');
  const t = Date.UTC(+m![1], +m![2] - 1, +m![3]), d = new Date(t);
  if (d.getUTCFullYear() !== +m![1] || d.getUTCMonth() !== +m![2] - 1 || d.getUTCDate() !== +m![3]) fail('fecha inexistente');
  return t;
};
const recent = (a: Action) => Number.isFinite(a.recent) && a.recent > 0;

export function signalPlan(customer: string, x: PpcInput, v: PpcInventory): Out {
  const i = x as X, inv = v as V;
  if (typeof customer !== 'string' || !CID.test(customer) || typeof i?.campaignId !== 'string' || !NID.test(i.campaignId)) fail('ids inválidos');
  const ev = typeof i.evidence === 'string' ? i.evidence.trim() : '';
  if (ev.length < 12 || ev.length > 300) fail('falta evidencia documental');
  const c = `customers/${customer}`, actions = Array.isArray(inv.actions) ? inv.actions : [];
  const action = (id: unknown) => (typeof id === 'string' && NID.test(id) ? actions.find(a => a.id === id) : undefined) ?? fail('acción no encontrada');

  switch (i.op) {
    case 32: {
      const t = i.target;
      if (typeof t !== 'string' || !ENUM.test(t) || !(inv.subs ?? []).includes(t)) fail('tipo de recomendación no habilitado');
      return { operations: [{ recommendationSubscriptionOperation: { update: { resourceName: `${c}/recommendationSubscriptions/${t}`, status: 'PAUSED' }, updateMask: 'status' } }],
        description: `Pausar la aplicación automática de recomendaciones de tipo ${t}.` };
    }
    case 59: {
      const a = action(i.target);
      if (!LEAD.has(a.category)) fail('solo acciones de lead');
      if (a.counting !== 'MANY_PER_CLICK') fail('la acción no cuenta todas');
      return { operations: [{ conversionActionOperation: { update: { resourceName: `${c}/conversionActions/${a.id}`, countingType: 'ONE_PER_CLICK' }, updateMask: 'countingType' } }],
        description: `Contar una conversión por clic en «${a.name}». No corrige duplicados causados por dos etiquetas distintas.` };
    }
    case 60: {
      const weak = action(i.target), strong = action(i.second);
      if (weak.id === strong.id || !weak.primary || strong.primary) fail('combinación de acciones no válida');
      if (weak.category !== strong.category || weak.origin !== strong.origin) fail('categoría u origen distintos');
      if (!recent(strong)) fail('la nueva acción no tiene datos en 7 días');
      return { operations: [
        { conversionActionOperation: { update: { resourceName: `${c}/conversionActions/${strong.id}`, primaryForGoal: true }, updateMask: 'primaryForGoal' } },
        { conversionActionOperation: { update: { resourceName: `${c}/conversionActions/${weak.id}`, primaryForGoal: false }, updateMask: 'primaryForGoal' } },
      ], description: `«${strong.name}» pasa a principal y «${weak.name}» a secundaria. Afecta a todas las campañas que usan este objetivo.` };
    }
    case 65: {
      const [category, origin, extra] = typeof i.target === 'string' ? i.target.split('~') : [];
      if (extra !== undefined || (category !== 'QUALIFIED_LEAD' && category !== 'CONVERTED_LEAD') || !ENUM.test(origin ?? '')) fail('objetivo no permitido');
      const goal = (inv.goals ?? []).find(g => g.category === category && g.origin === origin);
      if (!goal || goal.biddable !== false) fail('objetivo inexistente o ya activo');
      if (!actions.some(a => a.category === category && a.origin === origin && a.primary && recent(a))) fail('sin acción principal con datos recientes');
      return { operations: [{ campaignConversionGoalOperation: { update: {
        resourceName: `${c}/campaignConversionGoals/${i.campaignId}~${category}~${origin}`, biddable: true }, updateMask: 'biddable' } }],
        description: `Usar ${category} (${origin}) para pujar en la campaña ${i.campaignId}. Incluye todas sus acciones principales; no cambia valores.` };
    }
    case 61: {
      const s = day(i.start), e = day(i.end), today = day(inv.today);
      if (e <= s || e > today || (e - s) / DAY_MS > 14) fail('periodo no permitido');
      for (const o of inv.outages ?? []) if (s < day(o.end) && day(o.start) < e) fail('solapa con otra exclusión');
      return { operations: [{ biddingDataExclusionOperation: { create: {
        name: `Exclusión ${i.start} a ${i.end}`, scope: 'CAMPAIGN', campaigns: [`${c}/campaigns/${i.campaignId}`],
        startDateTime: `${i.start} 00:00:00`, endDateTime: `${i.end} 00:00:00` } } }],
        description: `Excluir de la puja los datos de la campaña ${i.campaignId} desde ${i.start} hasta ${i.end} (este día no incluido).` };
    }
  }
  return fail('operación no soportada');
}
