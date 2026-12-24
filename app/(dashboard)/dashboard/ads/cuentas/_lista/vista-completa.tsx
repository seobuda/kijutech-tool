import 'server-only';
// Google Ads v2 · «Vista completa» de Todas las cuentas: el panel, la tabla de 17 columnas y el resumen de la semana de la
// antigua Cartera, con sus mismas piezas. Va plegado y en <Suspense>.
import { carteraToday } from '@/lib/ads/cartera-periodo';
import { periodShort, type CarteraFigures } from '@/lib/ads/cartera-rules';
import type { Period } from '@/lib/ads/datos';
import { periodParams } from '@/lib/ads/periodo';
import { portfolioShares } from '@/lib/ads/share-views';
import type { PortfolioRow } from '@/lib/ads/views';
import { CarteraPanel } from '../../cartera/cartera-panel';
import { CarteraTable } from '../../cartera/cartera-table';
import { WeekSummary } from '../../cartera/week-summary';
import { PeriodPicker } from '../../_ui/period-picker';

export async function VistaCompleta({ tenantId, rows, figures, period, contexto, rango, cobertura }: { tenantId: string; rows: PortfolioRow[]; figures: CarteraFigures | null; period: Period; contexto?: { label: string; comparison: string | null }; rango: string; cobertura: string }) {
  const today = carteraToday();
  const shares = await portfolioShares(tenantId, rows.map((r) => r.accountId)).catch((e) => {
    console.error('[ads] cuentas · sale en:', e instanceof Error ? e.message : e);
    return {};
  });
  return (
    <div className="space-y-6">
      <PeriodPicker period={period} periodContext={contexto} today={today} />
      <CarteraPanel rows={rows} figures={figures} period={period} today={today} />
      <p className="text-sm text-muted-foreground">{cobertura} Las cifras son del periodo elegido; el resto de columnas, de hoy. «Sale en»: últimos 30 días, incluidos los que aún no cuentan.</p>
      <CarteraTable rows={rows} shares={shares} periods={figures?.periods ?? null} period={{ label: periodShort(period), range: rango, compare: period.compare, q: periodParams(period) }} />
      <WeekSummary tenantId={tenantId} />
    </div>
  );
}
