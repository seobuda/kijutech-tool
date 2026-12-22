import 'server-only';
// Google Ads v2 · «Otras mejoras posibles» dentro de Qué hacer: las oportunidades de la antigua pestaña Optimización, con la
// misma carga y la misma pieza. Va en <Suspense>: es lo más lento de la pantalla y las tareas no esperan por ello.
import { detectAccount } from '@/lib/ads/detect-account';
import { auditView } from '@/lib/ads/audit-views';
import { datosView } from '@/lib/ads/datos-views';
import { parsePeriod } from '@/lib/ads/datos';
import { hasPeriod, periodQuery, type RawPeriodQuery } from '@/lib/ads/periodo';
import { planView } from '@/lib/ads/plan-views';
import { resumenPanel } from '@/lib/ads/resumen-panel';
import { zonedDay } from '@/lib/ads/rules';
import { accountSignalsView } from '@/lib/ads/signals';
import { pendingTermBatch } from '@/lib/ads/term-store';
import type { accountDetail } from '@/lib/ads/views';
import { PeriodPicker } from '../../../_ui/period-picker';
import { AccountOpportunities } from '../account-opportunities';

export async function Oportunidades({ tenantId: t, d, query }: { tenantId: string; d: NonNullable<Awaited<ReturnType<typeof accountDetail>>>; query: RawPeriodQuery }) {
  const accountId = d.account.id;
  const now = new Date(), today = zonedDay(now, d.account.timeZone || 'Europe/Madrid'), pq = periodQuery(query, 30);
  const [panel, datos, plan, audit, signals, batch] = await Promise.all([
    resumenPanel(t, accountId, now, hasPeriod(query) ? pq : undefined).catch(() => null),
    datosView(t, accountId, { ...pq, comparar: undefined }, now).catch(() => null),
    planView(t, accountId, true).catch(() => null),
    auditView(t, accountId, now).catch(() => null),
    accountSignalsView(t, accountId, now).catch(() => null),
    pendingTermBatch(t, accountId).catch(() => undefined)
  ]);
  const detected = await detectAccount(t, d, now, d.row?.measurement === 'sana' && !!plan?.checks && !plan.checks.measurementIssue, signals).catch(() => ({ rows: [], missing: ['detección adicional'] }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">El selector cambia el rendimiento. Cada técnica usa su propio periodo.</span>
        <PeriodPicker period={parsePeriod({ ...pq, comparar: undefined }, today)} today={today} compare={false} drop={['paginaMejoras']} />
      </div>
      <AccountOpportunities sources={[d, panel, datos, audit, signals, pq]} plan={plan} detected={detected} batch={batch} mode="opportunities" />
    </div>
  );
}
