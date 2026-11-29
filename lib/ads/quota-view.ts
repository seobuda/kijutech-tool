import 'server-only';

// Módulo Google Ads · lote 3A: lo que enseña Ajustes del cupo (quien llama ya comprobó el permiso admin). Lo medido (por
// clase y por tipo de trabajo, y lo aplazado) y la previsión del día [estimación], para el día de la cuenta real.
import { activationCost, CLASS_LABEL, DEFAULT_HISTORY_OPS_PER_DAY, classTotal, forecastDay, KIND_LABEL, QUOTA_CLASSES, type DayForecast, type QuotaClass, type QuotaKind } from '@/lib/ads/quota';
import { addDays, pacificDay } from '@/lib/ads/rules';
import { getSettingsRow, getUsage, listAccounts, listSyncStates, usageHistory } from '@/lib/ads/store';
import { minimalQueriesView } from '@/lib/ads/compat';
import { lagSummary, pushLagSample, type LagSummary } from '@/lib/ads/hourly-lag';
import { HOURLY_LAG_HOURS } from '@/lib/ads/findings';

export type QuotaView = {
  forecast: DayForecast;
  classes: { cls: QuotaClass; label: string; used: number; cap: number; kinds: { kind: QuotaKind; label: string; n: number }[] }[];
  deferred: { kind: QuotaKind; label: string; n: number }[];
  /** Últimos 7 días de cupo (el de hoy incluido). */
  days: { day: string; operations: number; vigilancia: number; diaria: number; fondo: number; deferred: number }[];
  tracked: number;
  activation: { today: number; regime: number; deferrable: number };
  /** Cuentas seguidas con el histórico antiguo aún por bajar. */
  historyPending: number;
  historyOpsPerDay: number;
  minimalQueries: Record<string, string>;
  /** E9: retraso medido del dato horario en las cuentas seguidas (null sin lecturas todavía). */
  hourlyLag?: LagSummary | null;
};

export async function quotaView(tenantId: string, now = new Date()): Promise<QuotaView> {
  const row = await getSettingsRow(tenantId);
  const budget = row?.dailyOpsBudget ?? 2500;
  const simulated = row?.authMode === 'sim';
  const day = pacificDay(now);
  const usage = await getUsage(tenantId, day);
  const tracked = (await listAccounts(tenantId, { trackedOnly: true })).filter((a) => a.simulated === simulated);
  const forecast = forecastDay({ now, budget, used: usage.operations, byKind: usage.byKind, trackedAccounts: tracked.length });
  const kindsOf = (m: Partial<Record<QuotaKind, number>> | undefined) =>
    (Object.entries(m ?? {}) as [QuotaKind, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([kind, n]) => ({ kind, label: KIND_LABEL[kind], n }));
  const ids = new Set(tracked.map((a) => a.id));
  const states = await listSyncStates(tenantId);
  const historyPending = states.filter((s) => s.source === 'historico' && s.accountId && ids.has(s.accountId) && !(s.cursor as { done?: boolean }).done).length;
  // E9: las lecturas del retraso del dato horario de todas las cuentas seguidas.
  const lagSamples = states.filter((s) => s.source === 'latido' && s.accountId && ids.has(s.accountId)).flatMap((s) => pushLagSample((s.cursor as { lagSamples?: unknown } | null)?.lagSamples, { now, queryHour: 0, lastHour: null }));
  const hist = await usageHistory(tenantId, addDays(day, -6));
  const opsPerDay = Number((row?.state as { historyOpsPerDay?: number } | undefined)?.historyOpsPerDay) || DEFAULT_HISTORY_OPS_PER_DAY;
  return {
    forecast,
    classes: QUOTA_CLASSES.map((cls) => ({ cls, label: CLASS_LABEL[cls], used: classTotal(usage.byKind, cls), cap: forecast.caps[cls], kinds: kindsOf(usage.byKind[cls]) })),
    deferred: kindsOf(usage.byKind.aplazadas),
    days: hist.map((h) => ({ day: h.day, operations: h.operations, vigilancia: classTotal(h.byKind, 'vigilancia'), diaria: classTotal(h.byKind, 'diaria'), fondo: classTotal(h.byKind, 'fondo'), deferred: classTotal(h.byKind, 'aplazadas') })),
    tracked: tracked.length,
    activation: activationCost(row?.historyMonths ?? 37),
    historyPending,
    historyOpsPerDay: opsPerDay,
    minimalQueries: await minimalQueriesView(tenantId),
    hourlyLag: lagSummary(lagSamples, HOURLY_LAG_HOURS)
  };
}
