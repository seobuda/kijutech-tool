// ADS-17-EXEC (17 dic 2026): motor de ejecución de Google Ads. Vista previa, guardas, antes/después, operaciones v26,
// vuelta atrás y vista para la pantalla. Datos SINTÉTICOS: ninguna cuenta real, ninguna llamada a Google.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkExecOperations,
  detectDrift,
  EXEC_TECHNIQUES,
  fmtModifier,
  fmtMoney,
  LIVE_TRANSPORT_AUTHORIZED,
  MAX_EXEC_OPS,
  OPERATION_SHAPES,
  prepareRevert,
  previewChange,
  scheduleProblem,
  shapeOf,
  TECHNIQUES,
  toMicros,
  toPreviewView,
  type AccountSnapshot,
  type DesiredChange,
  type ExecCompat,
  type ExecLimits,
  type ExecTechnique,
  type PreviewInput,
  type ScheduleSlot
} from '@/lib/ads/execution';

const NOW = new Date('2026-12-17T10:00:00Z');
const CID = '1234567890';
const scope = { tenantId: 'tenant-secreto-a', clientId: 'cliente-secreto-a', accountId: 'cuenta-interna-a', customerId: CID };
const VERIFIED: ExecCompat = { apiVersion: 'v26', verifiedShapes: OPERATION_SHAPES };
const LIMITS: ExecLimits = { agreed: true, monthlyBudgetMax: 4000, cplMax: 40 };
const WEEK: ScheduleSlot['day'][] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];

function snap(): AccountSnapshot {
  return {
    customerId: CID,
    currency: 'EUR',
    capturedAt: '2026-12-17T09:55:00Z',
    live: true,
    campaigns: [
      {
        id: '111',
        name: 'Búsqueda Fontanería',
        status: 'ENABLED',
        channelType: 'SEARCH',
        biddingStrategyType: 'MAXIMIZE_CONVERSIONS',
        portfolioStrategy: false,
        budgetId: '501',
        networks: { googleSearch: true, searchPartners: true, display: false },
        geoTargetType: 'PRESENCE_OR_INTEREST',
        targetCpa: 30,
        locations: [
          { criterionId: '9001', geoTargetConstantId: '1005402' },
          { criterionId: '9002', geoTargetConstantId: '1005424' }
        ],
        devices: [
          { criterionId: '30000', device: 'DESKTOP', bidModifier: null },
          { criterionId: '30001', device: 'MOBILE', bidModifier: null },
          { criterionId: '30002', device: 'TABLET', bidModifier: null }
        ],
        schedule: WEEK.map((day, i) => ({ criterionId: String(7001 + i), day, startHour: 8, endHour: 20, bidModifier: null })),
        lockedUntil: null
      },
      {
        id: '222',
        name: 'Urgencias CPC manual',
        status: 'ENABLED',
        channelType: 'SEARCH',
        biddingStrategyType: 'MANUAL_CPC',
        portfolioStrategy: false,
        budgetId: '502',
        networks: { googleSearch: true, searchPartners: false, display: false },
        geoTargetType: 'PRESENCE',
        targetCpa: null,
        locations: [{ criterionId: '9101', geoTargetConstantId: '1005402' }],
        devices: [
          { criterionId: '30000', device: 'DESKTOP', bidModifier: null },
          { criterionId: '30001', device: 'MOBILE', bidModifier: null }
        ],
        schedule: []
      },
      {
        id: '333',
        name: 'PMax servicios',
        status: 'ENABLED',
        channelType: 'PERFORMANCE_MAX',
        biddingStrategyType: 'MAXIMIZE_CONVERSIONS',
        portfolioStrategy: false,
        budgetId: '503',
        networks: { googleSearch: true, searchPartners: false, display: true },
        geoTargetType: 'PRESENCE',
        targetCpa: null,
        locations: [{ criterionId: '9201', geoTargetConstantId: '1005402' }],
        devices: [],
        schedule: []
      }
    ],
    budgets: [
      { id: '501', amount: 50, shared: false, campaignIds: ['111'] },
      { id: '502', amount: 20, shared: false, campaignIds: ['222'] },
      { id: '503', amount: 30, shared: false, campaignIds: ['333'] }
    ],
    adGroups: [
      { id: '801', campaignId: '222', name: 'Urgencias', status: 'ENABLED', cpcBid: 1.5 },
      { id: '802', campaignId: '111', name: 'Grupo smart', status: 'ENABLED', cpcBid: null }
    ],
    conversionActions: [
      { id: '61', name: 'Formulario enviado', primaryForGoal: true, status: 'ENABLED' },
      { id: '62', name: 'Clic en WhatsApp', primaryForGoal: true, status: 'ENABLED' }
    ]
  };
}

const prev = (technique: ExecTechnique, changes: DesiredChange[], over: Partial<PreviewInput> = {}) =>
  previewChange({ scope, technique, changes, snapshot: snap(), limits: LIMITS, compat: VERIFIED, now: NOW, ...over });
const codes = (p: { issues: { code: string }[] }) => p.issues.map((i) => i.code);

describe('ADS-17-EXEC · catálogo y contrato', () => {
  it('cubre las técnicas del encargo, con riesgo y tipos de cambio', () => {
    expect([...EXEC_TECHNIQUES].sort()).toEqual(['T01', 'T03', 'T05', 'T13', 'T13bis', 'T15', 'T16', 'T18', 'T34', 'T35', 'T36', 'T37', 'T43', 'T47'].sort());
    for (const t of EXEC_TECHNIQUES) {
      expect(TECHNIQUES[t].id).toBe(t);
      expect(TECHNIQUES[t].kinds.length).toBeGreaterThan(0);
    }
    for (const t of ['T01', 'T03', 'T05', 'T13bis', 'T34'] as const) expect(TECHNIQUES[t].apiEligible, t).toBe(false);
  });

  it('la conexión viva no está autorizada', () => {
    expect(LIVE_TRANSPORT_AUTHORIZED).toBe(false);
  });

  it('formato en castellano', () => {
    expect(fmtMoney(1234.5, 'EUR')).toBe('1234,50 EUR');
    expect(fmtMoney(12345.5, 'EUR')).toBe('12.345,50 EUR');
    expect(fmtModifier(null)).toBe('sin ajuste');
    expect(fmtModifier(0)).toBe('−100 % (excluido)');
    expect(fmtModifier(1.2)).toBe('+20 %');
    expect(fmtModifier(0.85)).toBe('−15 %');
    expect(toMicros(1.75)).toBe('1750000');
  });
});

describe('ADS-17-EXEC · degradar a manual lo no verificable', () => {
  it('sin formas verificadas (por defecto) todo sale en manual, con las operaciones como borrador', () => {
    const p = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { compat: undefined });
    expect(p.mode).toBe('manual');
    expect(p.reasons.join(' ')).toMatch(/sin verificar en v26: presupuesto\.importe/);
    expect(p.operations).toHaveLength(1);
    expect(p.manualSteps[0]).toMatch(/50,00 EUR a 55,00 EUR/);
  });

  it('con la forma verificada, foto viva y reciente: modo api', () => {
    const p = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }]);
    expect(p.mode).toBe('api');
    expect(p.diffs).toEqual([{ entity: 'presupuesto', entityId: '501', entityName: 'Búsqueda Fontanería', field: 'amount', fieldLabel: 'Presupuesto diario', before: '50,00 EUR', after: '55,00 EUR', deltaPct: 10 }]);
    expect(p.operations[0].operation).toEqual({ campaignBudgetOperation: { update: { resourceName: `customers/${CID}/campaignBudgets/501`, amountMicros: '55000000' }, updateMask: 'amountMicros' } });
    expect(p.opsHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('foto vieja, foto no leída en vivo u otra versión de la API: manual', () => {
    const old = snap();
    old.capturedAt = '2026-12-17T08:00:00Z';
    expect(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { snapshot: old }).mode).toBe('manual');
    const stored = snap();
    stored.live = false;
    expect(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { snapshot: stored }).reasons.join(' ')).toMatch(/lo guardado/);
    expect(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { compat: { apiVersion: 'v25', verifiedShapes: OPERATION_SHAPES } }).mode).toBe('manual');
  });

  it('presupuesto compartido: manual', () => {
    const s = snap();
    s.budgets[0] = { ...s.budgets[0], shared: true };
    const p = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { snapshot: s });
    expect(p.mode).toBe('manual');
    expect(codes(p)).toContain('presupuesto_compartido');
  });

  it('lo pedido ya está así: sin cambios', () => {
    const p = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 50 }]);
    expect(p.mode).toBe('sin_cambios');
    expect(p.operations).toEqual([]);
  });
});

describe('ADS-17-EXEC · límites, acuerdo y manos quietas', () => {
  it('T47: más del ±20 % por paso se bloquea; volver atrás no tiene límite de paso', () => {
    const p = prev('T47', [{ kind: 'presupuesto', budgetId: '501', amount: 70 }]);
    expect(p.mode).toBe('bloqueado');
    expect(codes(p)).toContain('paso_maximo');
    expect(p.operations).toEqual([]);
    const r = prev('T47', [{ kind: 'presupuesto', budgetId: '501', amount: 70 }], { purpose: 'revertir' });
    expect(r.mode).toBe('api');
  });

  it('subir inversión sin acuerdo se bloquea; bajarla no', () => {
    const noDeal: ExecLimits = { agreed: false, monthlyBudgetMax: null, cplMax: null };
    expect(codes(prev('T47', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { limits: noDeal }))).toContain('sin_acuerdo');
    expect(prev('T47', [{ kind: 'presupuesto', budgetId: '501', amount: 45 }], { limits: noDeal }).mode).toBe('api');
  });

  it('por encima del máximo mensual acordado se bloquea', () => {
    const p = prev('T47', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { limits: { ...LIMITS, monthlyBudgetMax: 3100 } });
    expect(codes(p)).toContain('supera_acuerdo');
  });

  it('T16: mover presupuesto sin subir el total no necesita acuerdo', () => {
    const p = prev(
      'T16',
      [
        { kind: 'presupuesto', budgetId: '501', amount: 55 },
        { kind: 'presupuesto', budgetId: '503', amount: 25 }
      ],
      { limits: { agreed: false, monthlyBudgetMax: null, cplMax: null } }
    );
    expect(p.mode).toBe('api');
    expect(p.diffs).toHaveLength(2);
  });

  it('manos quietas: bloquea al aplicar, no al volver atrás', () => {
    const s = snap();
    s.campaigns[0].lockedUntil = '2026-12-24';
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { snapshot: s }))).toContain('manos_quietas');
    expect(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { snapshot: s, purpose: 'revertir' }).mode).toBe('api');
  });

  it('campaña eliminada, importe no válido, cambio repetido o de otro tipo: bloqueado', () => {
    const s = snap();
    s.campaigns[0].status = 'REMOVED';
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { snapshot: s }))).toContain('campana_eliminada');
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: -5 }]))).toContain('importe_no_valido');
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: Number.NaN }]))).toContain('importe_no_valido');
    expect(
      codes(
        prev('T16', [
          { kind: 'presupuesto', budgetId: '501', amount: 55 },
          { kind: 'presupuesto', budgetId: '501', amount: 56 }
        ])
      )
    ).toContain('cambio_repetido');
    expect(codes(prev('T16', [{ kind: 'redes', campaignId: '111', searchPartners: false }]))).toContain('cambio_no_admitido');
    expect(prev('T16', []).mode).toBe('bloqueado');
  });
});

describe('ADS-17-EXEC · aislamiento de organización, cliente y cuenta', () => {
  it('una foto de otra cuenta o un ámbito incompleto se bloquean', () => {
    const other = snap();
    other.customerId = '9999999999';
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { snapshot: other }))).toEqual(['foto_ajena']);
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { scope: { ...scope, tenantId: '' } }))).toEqual(['ambito']);
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { scope: { ...scope, clientId: '' } }))).toEqual(['ambito']);
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { scope: { ...scope, customerId: '123-456-7890' } }))).toEqual(['ambito']);
  });

  it('entidades que no están en la foto de la cuenta se bloquean', () => {
    expect(codes(prev('T16', [{ kind: 'presupuesto', budgetId: '777', amount: 55 }]))).toContain('presupuesto_ajeno');
    expect(codes(prev('T35', [{ kind: 'redes', campaignId: '999', searchPartners: false }]))).toContain('campana_ajena');
    expect(codes(prev('T35', [{ kind: 'redes', campaignId: '../111', searchPartners: false }]))).toContain('id_no_valido');
    expect(codes(prev('T18', [{ kind: 'cpc_grupo', adGroupId: '888', cpcBid: 2 }]))).toContain('grupo_ajeno');
    expect(codes(prev('T01', [{ kind: 'conversion_principal', conversionActionId: '69', primaryForGoal: false }]))).toContain('conversion_ajena');
  });

  it('las operaciones solo nombran recursos de la cuenta del ámbito', () => {
    const p = prev('T37', [{ kind: 'zonas', campaignId: '111', add: ['1005500'], remove: ['1005402'] }]);
    for (const o of p.operations) expect(JSON.stringify(o.operation)).not.toMatch(/customers\/(?!1234567890)\d+/);
  });
});

describe('ADS-17-EXEC · técnicas', () => {
  it('T18: CPC de grupo con CPC manual (api) y en una campaña de Smart Bidding (manual)', () => {
    const p = prev('T18', [{ kind: 'cpc_grupo', adGroupId: '801', cpcBid: 1.75 }]);
    expect(p.mode).toBe('api');
    expect(p.operations[0].operation).toEqual({ adGroupOperation: { update: { resourceName: `customers/${CID}/adGroups/801`, cpcBidMicros: '1750000' }, updateMask: 'cpcBidMicros' } });
    expect(p.revert).toMatchObject({ kind: 'cambios', changes: [{ kind: 'cpc_grupo', adGroupId: '801', cpcBid: 1.5 }] });
    const smart = prev('T18', [{ kind: 'cpc_grupo', adGroupId: '802', cpcBid: 2 }]);
    expect(smart.mode).toBe('manual');
    expect(codes(smart)).toEqual(expect.arrayContaining(['cpc_en_estrategia', 'cpc_sin_base']));
    expect(codes(prev('T18', [{ kind: 'cpc_grupo', adGroupId: '801', cpcBid: 2.5 }]))).toContain('paso_maximo');
  });

  it('T35: socios de búsqueda solo en Búsqueda', () => {
    const p = prev('T35', [{ kind: 'redes', campaignId: '111', searchPartners: false }]);
    expect(p.mode).toBe('api');
    expect(p.diffs).toEqual([expect.objectContaining({ fieldLabel: 'Socios de búsqueda', before: 'activadas', after: 'desactivadas' })]);
    expect(p.operations[0].operation).toEqual({
      campaignOperation: {
        update: { resourceName: `customers/${CID}/campaigns/111`, networkSettings: { targetSearchNetwork: false, targetContentNetwork: false } },
        updateMask: 'networkSettings.targetSearchNetwork,networkSettings.targetContentNetwork'
      }
    });
    expect(codes(prev('T35', [{ kind: 'redes', campaignId: '333', display: false }]))).toContain('no_busqueda');
  });

  it('T36: con Smart Bidding solo −100 %; nunca sin dispositivos; rango', () => {
    expect(codes(prev('T36', [{ kind: 'dispositivo', campaignId: '111', device: 'MOBILE', bidModifier: 0.8 }]))).toContain('smart_ajuste');
    const ex = prev('T36', [{ kind: 'dispositivo', campaignId: '111', device: 'MOBILE', bidModifier: 0 }]);
    expect(ex.mode).toBe('api');
    expect(ex.diffs[0]).toMatchObject({ fieldLabel: 'Ajuste en móvil', before: 'sin ajuste', after: '−100 % (excluido)' });
    expect(ex.operations[0].operation).toEqual({ campaignCriterionOperation: { update: { resourceName: `customers/${CID}/campaignCriteria/111~30001`, bidModifier: 0 }, updateMask: 'bidModifier' } });
    const all = prev('T36', [
      { kind: 'dispositivo', campaignId: '111', device: 'MOBILE', bidModifier: 0 },
      { kind: 'dispositivo', campaignId: '111', device: 'DESKTOP', bidModifier: 0 },
      { kind: 'dispositivo', campaignId: '111', device: 'TABLET', bidModifier: 0 }
    ]);
    expect(codes(all)).toContain('sin_dispositivos');
    expect(prev('T36', [{ kind: 'dispositivo', campaignId: '222', device: 'MOBILE', bidModifier: 1.3 }]).diffs[0].after).toBe('+30 %');
    expect(codes(prev('T36', [{ kind: 'dispositivo', campaignId: '222', device: 'MOBILE', bidModifier: 12 }]))).toContain('ajuste_fuera_rango');
    expect(codes(prev('T36', [{ kind: 'dispositivo', campaignId: '222', device: 'TABLET', bidModifier: 0 }]))).toContain('sin_criterio_dispositivo');
  });

  it('T37: tipo de zona y zonas con su vuelta atrás; nunca sin zonas', () => {
    const t = prev('T37', [{ kind: 'tipo_geo', campaignId: '111', geoTargetType: 'PRESENCE' }]);
    expect(t.mode).toBe('api');
    expect(t.diffs[0]).toMatchObject({ before: 'presencia o interés', after: 'presencia' });
    const z = prev('T37', [{ kind: 'zonas', campaignId: '111', add: ['1005500'], remove: ['1005402'] }]);
    expect(z.operations.map((o) => o.operation)).toEqual([
      { campaignCriterionOperation: { create: { campaign: `customers/${CID}/campaigns/111`, location: { geoTargetConstant: 'geoTargetConstants/1005500' } } } },
      { campaignCriterionOperation: { remove: `customers/${CID}/campaignCriteria/111~9001` } }
    ]);
    expect(z.revert).toMatchObject({ kind: 'cambios', changes: [{ kind: 'zonas', campaignId: '111', add: ['1005402'], remove: ['1005500'] }] });
    expect(codes(prev('T37', [{ kind: 'zonas', campaignId: '222', add: [], remove: ['1005402'] }]))).toContain('sin_zonas');
    expect(codes(prev('T37', [{ kind: 'zonas', campaignId: '111', add: [], remove: ['4444'] }]))).toContain('zona_no_esta');
    expect(codes(prev('T37', [{ kind: 'zonas', campaignId: '111', add: ['abc'], remove: [] }]))).toContain('zona_no_valida');
  });

  it('T15: horario con copia de la programación anterior, sin ajustes con Smart Bidding y sin solapes', () => {
    const slots: ScheduleSlot[] = WEEK.flatMap((day) => [
      { day, startHour: 8, endHour: 14, bidModifier: null },
      { day, startHour: 16, endHour: 20, bidModifier: null }
    ]);
    const p = prev('T15', [{ kind: 'horario', campaignId: '111', slots }]);
    expect(p.mode).toBe('api');
    expect(p.previousSchedules).toEqual([{ campaignId: '111', campaignName: 'Búsqueda Fontanería', slots: WEEK.map((day) => ({ day, startHour: 8, endHour: 20, bidModifier: null })) }]);
    expect(p.operations.filter((o) => o.shape === 'criterio.horario.quitar')).toHaveLength(5);
    expect(p.operations.filter((o) => o.shape === 'criterio.horario.crear')).toHaveLength(10);
    expect(p.diffs).toHaveLength(5);
    expect(p.diffs[0]).toMatchObject({ fieldLabel: 'Horario del lunes', before: '08-20 h', after: '08-14 h, 16-20 h' });
    expect(p.revert).toMatchObject({ kind: 'cambios', technique: 'T15', changes: [{ kind: 'horario', campaignId: '111' }] });
    const withMod = slots.map((s) => ({ ...s, bidModifier: 1.2 }));
    expect(codes(prev('T15', [{ kind: 'horario', campaignId: '111', slots: withMod }]))).toContain('smart_franja');
    expect(codes(prev('T15', [{ kind: 'horario', campaignId: '111', slots: [...slots, { day: 'MONDAY', startHour: 13, endHour: 15, bidModifier: null }] }]))).toContain('horario_no_valido');
    expect(scheduleProblem([{ day: 'MONDAY', startHour: 20, endHour: 8, bidModifier: null }])).toMatch(/horas no válidas/);
    expect(scheduleProblem([{ day: 'FUNDAY' as never, startHour: 1, endHour: 2, bidModifier: null }])).toMatch(/día no válido/);
  });

  it('T15: volver atrás sobre la foto posterior recrea la programación copiada', () => {
    const slots: ScheduleSlot[] = WEEK.map((day) => ({ day, startHour: 8, endHour: 14, bidModifier: null }));
    const p = prev('T15', [{ kind: 'horario', campaignId: '111', slots }]);
    const after = snap();
    after.campaigns[0].schedule = slots.map((s, i) => ({ ...s, criterionId: String(7101 + i) }));
    const r = prepareRevert(p, after, LIMITS, NOW, VERIFIED)!;
    expect(r.purpose).toBe('revertir');
    expect(r.mode).toBe('api');
    expect(r.operations.filter((o) => o.shape === 'criterio.horario.crear').map((o) => (o.operation.campaignCriterionOperation as { create: { adSchedule: { endHour: number } } }).create.adSchedule.endHour)).toEqual([20, 20, 20, 20, 20]);
  });

  it('T13: madrugada en una campaña sin programación previa avisa y recuerda el recurso de llamada', () => {
    const slots: ScheduleSlot[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'].map((day) => ({ day: day as ScheduleSlot['day'], startHour: 7, endHour: 24, bidModifier: null }));
    const p = prev('T13', [{ kind: 'horario', campaignId: '222', slots }]);
    expect(p.mode).toBe('api');
    expect(codes(p)).toContain('primer_horario');
    expect(p.diffs[0]).toMatchObject({ before: 'todo el día', after: '07-24 h' });
    expect(p.manualSteps.join(' ')).toMatch(/recurso de llamada/);
    expect(p.previousSchedules[0].slots).toEqual([]);
  });

  it('T43: objetivo de CPA con paso máximo, CPL acordado y degradación por estrategia', () => {
    const p = prev('T43', [{ kind: 'objetivo_cpa', campaignId: '111', targetCpa: 33 }]);
    expect(p.mode).toBe('api');
    expect(p.risk).toBe('R3');
    expect(p.operations[0].operation).toEqual({ campaignOperation: { update: { resourceName: `customers/${CID}/campaigns/111`, maximizeConversions: { targetCpaMicros: '33000000' } }, updateMask: 'maximizeConversions.targetCpaMicros' } });
    expect(codes(prev('T43', [{ kind: 'objetivo_cpa', campaignId: '111', targetCpa: 45 }]))).toContain('supera_cpl');
    expect(codes(prev('T43', [{ kind: 'objetivo_cpa', campaignId: '111', targetCpa: 38 }]))).toContain('paso_maximo');
    const manualCpc = prev('T43', [{ kind: 'objetivo_cpa', campaignId: '222', targetCpa: 20 }]);
    expect(manualCpc.mode).toBe('manual');
    expect(manualCpc.operations).toEqual([]);
    const s = snap();
    s.campaigns[0].portfolioStrategy = true;
    expect(prev('T43', [{ kind: 'objetivo_cpa', campaignId: '111', targetCpa: 33 }], { snapshot: s }).mode).toBe('manual');
  });

  it('T01 y T05: conversiones siempre a mano y nunca sin principal', () => {
    const p = prev('T05', [{ kind: 'conversion_principal', conversionActionId: '62', primaryForGoal: false }]);
    expect(p.mode).toBe('manual');
    expect(p.operations[0].shape).toBe('conversion.principal');
    expect(p.diffs[0]).toMatchObject({ entityName: 'Clic en WhatsApp', before: 'principal', after: 'secundaria' });
    expect(p.revert).toMatchObject({ kind: 'cambios', changes: [{ kind: 'conversion_principal', conversionActionId: '62', primaryForGoal: true }] });
    const none = prev('T01', [
      { kind: 'conversion_principal', conversionActionId: '61', primaryForGoal: false },
      { kind: 'conversion_principal', conversionActionId: '62', primaryForGoal: false }
    ]);
    expect(codes(none)).toContain('sin_principal');
  });

  it('T03: exclusión de datos a mano y sin vuelta atrás; fechas comprobadas', () => {
    const p = prev('T03', [{ kind: 'exclusion_datos', campaignIds: ['111', '222'], startDateTime: '2026-12-01 00:00:00', endDateTime: '2026-12-04 23:59:59' }]);
    expect(p.mode).toBe('manual');
    expect(p.revert.kind).toBe('no_reversible');
    expect(p.operations[0].shape).toBe('exclusion_datos.crear');
    expect(codes(prev('T03', [{ kind: 'exclusion_datos', campaignIds: ['111'], startDateTime: '2026-12-04 00:00:00', endDateTime: '2026-12-01 00:00:00' }]))).toContain('fechas_no_validas');
    expect(codes(prev('T03', [{ kind: 'exclusion_datos', campaignIds: ['111'], startDateTime: '2026-11-01 00:00:00', endDateTime: '2026-12-01 00:00:00' }]))).toContain('exclusion_larga');
  });

  it('T34 y T13bis: sin operaciones, a mano', () => {
    const a = prev('T34', [{ kind: 'automatismo', campaignId: null, item: 'autoaplicadas', enabled: false }]);
    expect(a.mode).toBe('manual');
    expect(a.operations).toEqual([]);
    expect(a.manualSteps[0]).toMatch(/Aplicar automáticamente/);
    const r = prev('T13bis', [{ kind: 'revision', campaignId: '111', note: 'Martes 15-18 h convierte la mitad de lo esperado.' }]);
    expect(r.mode).toBe('manual');
    expect(r.operations).toEqual([]);
    expect(r.revert.kind).toBe('no_reversible');
    expect(r.manualSteps.join(' ')).toMatch(/otro periodo/);
  });
});

describe('ADS-17-EXEC · deriva, huellas y vuelta atrás', () => {
  it('la deriva detecta lo que cambió en los valores tocados', () => {
    const p = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }]);
    expect(detectDrift(p, snap())).toEqual([]);
    const moved = snap();
    moved.budgets[0].amount = 52;
    expect(detectDrift(p, moved)).toEqual(['budget:501:amount']);
    const paused = snap();
    paused.campaigns[0].status = 'PAUSED';
    expect(detectDrift(p, paused)).toEqual(['campaign:111:status']);
  });

  it('la misma entrada da la misma huella; otra entrada, otra', () => {
    const a = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }]);
    const b = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }]);
    const c = prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 56 }]);
    expect(a.previewHash).toBe(b.previewHash);
    expect(a.previewHash).not.toBe(c.previewHash);
    expect(prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }], { scope: { ...scope, clientId: 'otro' } }).previewHash).not.toBe(a.previewHash);
  });

  it('volver atrás de un presupuesto: otra vista previa con su antes/después', () => {
    const p = prev('T47', [{ kind: 'presupuesto', budgetId: '501', amount: 60 }]);
    const after = snap();
    after.budgets[0].amount = 60;
    const r = prepareRevert(p, after, LIMITS, NOW, VERIFIED)!;
    expect(r.diffs[0]).toMatchObject({ before: '60,00 EUR', after: '50,00 EUR' });
    expect(r.mode).toBe('api');
    expect(prepareRevert(prev('T03', [{ kind: 'exclusion_datos', campaignIds: ['111'], startDateTime: '2026-12-01 00:00:00', endDateTime: '2026-12-02 00:00:00' }]), snap(), LIMITS, NOW)).toBeNull();
  });
});

describe('ADS-17-EXEC · lista blanca de operaciones', () => {
  it('rechaza lo que no genera el motor', () => {
    const bad: unknown[] = [
      { campaignOperation: { update: { resourceName: `customers/${CID}/campaigns/1`, status: 'PAUSED' }, updateMask: 'status' } },
      { campaignOperation: { create: { name: 'nueva' } } },
      { adGroupCriterionOperation: { create: { keyword: { text: 'x', matchType: 'BROAD' } } } },
      { campaignBudgetOperation: { update: { resourceName: `customers/9999999999/campaignBudgets/1`, amountMicros: '1000000' }, updateMask: 'amountMicros' } },
      { campaignBudgetOperation: { update: { resourceName: `customers/${CID}/campaignBudgets/1`, amountMicros: '1000000', deliveryMethod: 'ACCELERATED' }, updateMask: 'amountMicros' } },
      { campaignBudgetOperation: { update: { resourceName: `customers/${CID}/campaignBudgets/1`, amountMicros: '0' }, updateMask: 'amountMicros' } },
      { campaignCriterionOperation: { update: { resourceName: `customers/${CID}/campaignCriteria/1~2`, bidModifier: 50 }, updateMask: 'bidModifier' } },
      { campaignCriterionOperation: { remove: `customers/9999999999/campaignCriteria/1~2` } },
      { conversionActionOperation: { update: { resourceName: `customers/${CID}/conversionActions/1`, primaryForGoal: 'sí' }, updateMask: 'primaryForGoal' } },
      { biddingDataExclusionOperation: { create: { name: 'otra', scope: 'CAMPAIGN', campaigns: [`customers/${CID}/campaigns/1`], startDateTime: '2026-12-01 00:00:00', endDateTime: '2026-12-02 00:00:00' } } },
      { customerUserAccessOperation: { remove: 'x' } },
      { a: {}, b: {} }
    ];
    for (const op of bad) expect('error' in shapeOf(CID, op), JSON.stringify(op)).toBe(true);
    expect('error' in shapeOf('123', {})).toBe(true);
  });

  it('repetidas, vacías o demasiadas: rechazadas', () => {
    const op = { campaignBudgetOperation: { update: { resourceName: `customers/${CID}/campaignBudgets/1`, amountMicros: '1000000' }, updateMask: 'amountMicros' } };
    expect(checkExecOperations(CID, [op])).toBeNull();
    expect(checkExecOperations(CID, [op, op])).toBe('operación repetida');
    expect(checkExecOperations(CID, [])).toBe('sin operaciones');
    const many = Array.from({ length: MAX_EXEC_OPS + 1 }, (_, i) => ({ campaignBudgetOperation: { update: { resourceName: `customers/${CID}/campaignBudgets/${i + 1}`, amountMicros: '1000000' }, updateMask: 'amountMicros' } }));
    expect(checkExecOperations(CID, many)).toMatch(/demasiadas/);
  });

  it('todo lo que generan los constructores pasa su propia lista blanca', () => {
    const all = [
      prev('T16', [{ kind: 'presupuesto', budgetId: '501', amount: 55 }]),
      prev('T18', [{ kind: 'cpc_grupo', adGroupId: '801', cpcBid: 1.75 }]),
      prev('T35', [{ kind: 'redes', campaignId: '111', searchPartners: false }]),
      prev('T36', [{ kind: 'dispositivo', campaignId: '111', device: 'MOBILE', bidModifier: 0 }]),
      prev('T37', [{ kind: 'zonas', campaignId: '111', add: ['1005500'], remove: ['1005402'] }]),
      prev('T43', [{ kind: 'objetivo_cpa', campaignId: '111', targetCpa: 33 }]),
      prev('T05', [{ kind: 'conversion_principal', conversionActionId: '62', primaryForGoal: false }]),
      prev('T03', [{ kind: 'exclusion_datos', campaignIds: ['111'], startDateTime: '2026-12-01 00:00:00', endDateTime: '2026-12-02 00:00:00' }])
    ];
    for (const p of all) {
      expect(p.mode, p.technique).not.toBe('bloqueado');
      expect(checkExecOperations(CID, p.operations.map((o) => o.operation)), p.technique).toBeNull();
    }
  });
});

describe('ADS-17-EXEC · vista para la pantalla', () => {
  it('no lleva organización, cliente, cuenta, nombres de recurso ni operaciones', () => {
    const p = prev('T37', [{ kind: 'zonas', campaignId: '111', add: ['1005500'], remove: ['1005402'] }]);
    const v = toPreviewView(p);
    const json = JSON.stringify(v);
    for (const secret of ['tenant-secreto-a', 'cliente-secreto-a', 'cuenta-interna-a', CID, 'customers/', 'resourceName', 'Operation']) expect(json, secret).not.toContain(secret);
    expect(v).toMatchObject({ technique: 'T37', mode: 'api', canConfirm: true, operationsCount: 2, modeLabel: 'Se puede aplicar tras confirmar' });
  });

  it('una vista manual no se puede confirmar y lleva los pasos y la copia del horario', () => {
    const slots: ScheduleSlot[] = [{ day: 'MONDAY', startHour: 9, endHour: 13, bidModifier: null }];
    const v = toPreviewView(prev('T15', [{ kind: 'horario', campaignId: '111', slots }], { compat: undefined }));
    expect(v.canConfirm).toBe(false);
    expect(v.manualSteps.length).toBeGreaterThan(0);
    expect(v.previousSchedules[0].slots[0]).toBe('lunes 08-20 h');
  });
});

describe('ADS-17-EXEC · barreras del código', () => {
  const DIR = join(process.cwd(), 'lib/ads/execution');
  const files = readdirSync(DIR).filter((f) => f.endsWith('.ts'));
  const read = (f: string) => readFileSync(join(DIR, f), 'utf8');

  it('no habla con Google, ni con la base de datos, ni lee secretos', () => {
    for (const f of files) {
      const src = read(f);
      expect(src, f).not.toMatch(/@\/lib\/ads\/(client|writes|write-actions|write-confirm|write-ticket|settings|oauth)['"]/);
      expect(src, f).not.toMatch(/@\/lib\/db\b|drizzle-orm|process\.env|(?<![\w.])fetch\(|googleapis/);
      expect(src, f).not.toMatch(/from '\./);
    }
  });

  it('el contrato, la vista, el formato y el catálogo se pueden importar desde la pantalla (sin Node)', () => {
    for (const f of ['contract.ts', 'view.ts', 'format.ts', 'catalog.ts']) {
      expect(read(f), f).not.toMatch(/from 'node:|server-only/);
      const deps = [...read(f).matchAll(/from '@\/([^']+)'/g)].map((m) => m[1]);
      for (const d of deps) expect(['lib/ads/execution/contract', 'lib/ads/execution/catalog', 'lib/ads/execution/format']).toContain(d);
    }
  });
});
