import Link from 'next/link';
import { Briefcase, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page';
import { PaginaAds } from '../_ui/pagina';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { portfolioView } from '@/lib/ads/views';
import { portfolioShares } from '@/lib/ads/share-views';
import { carteraPeriod, carteraPeriodOf, carteraToday } from '@/lib/ads/cartera-periodo';
import type { CarteraMaturity } from '@/lib/ads/cartera-maturity';
import { periodShort } from '@/lib/ads/cartera-rules';
import { dayRange } from '@/lib/ads/format';
import { matureComparisonLabel, maturePeriodLabel, SIN_REGLA_LABEL } from '@/lib/ads/period-labels';
import { periodParams, periodQuery, type RawPeriodQuery } from '@/lib/ads/periodo';
import { PeriodPicker } from '../_ui/period-picker';
import { CarteraPanel } from './cartera-panel';
import { CarteraTable } from './cartera-table';
import { WeekSummary } from './week-summary';

export const dynamic = 'force-dynamic';

/**
 * Cómo se rotula el periodo maduro de la cartera: sale de TODAS las cuentas, no de la fecha de la agencia (que puede estar
 * pendiente cuando las cuentas ya no lo están). `range` son las fechas para la tabla.
 */
function maturityLabels(maturity: CarteraMaturity | undefined): { context: { label: string; comparison: string | null }; range: string } | null {
  if (!maturity || maturity.status === 'empty') return null;
  if (maturity.status === 'pending') return { context: { label: 'Sin días maduros', comparison: null }, range: 'Sin días maduros' };
  const common = maturity.commonEffective;
  // Con periodo común, todas las cuentas se rotulan igual: vale la primera.
  const first = common ? Array.from(maturity.accounts.values())[0] : undefined;
  if (common && first) {
    return {
      context: { label: maturePeriodLabel(first), comparison: matureComparisonLabel(first) ?? 'sin comparar' },
      range: dayRange(common.from, common.to)
    };
  }
  return { context: { label: 'Cifras maduras por cuenta, sin los 2 últimos días', comparison: null }, range: 'Fechas por cuenta' };
}

// Google Ads · Cartera (paso 2; diseño §7; panel del 4 dic 2026). Pregunta: «¿cómo va la cartera y cada cuenta en este
// periodo?». Arriba, el selector de fechas común (de partida, los últimos 30 días frente a los 30 anteriores); debajo, el
// panel de la cartera (tira de cifras por moneda y tres tarjetas: salud, qué cuentas han cambiado más y ritmo del mes) y la
// tabla, una fila por cuenta seguida, con las cifras del periodo elegido y una fila de totales por moneda. La salud, el
// ritmo, los hallazgos y «Sale en» son el estado de hoy: no dependen del periodo. Lo que no se pudo comprobar sale en gris; el CPL se
// compara con el objetivo o, sin él, con su línea base. Sin llamadas a Google.
export default async function AdsCarteraPage({ searchParams }: { searchParams?: Promise<RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  const now = new Date();
  const period = carteraPeriodOf(periodQuery(sp, 30), now);
  const today = carteraToday(now);
  const [{ rows, coverage, freshness }, isAdmin] = await Promise.all([portfolioView(user.tenantId, now), checkPermission('admin').then((r) => r.ok)]);
  const ids = rows.map((r) => r.accountId);
  // Las cifras del periodo (dos consultas agrupadas para toda la cartera) y «Sale en» (tanda 6.2), cada una aislada: si una
  // falla, la Cartera se enseña igual (sus columnas salen con «—» y el panel lo dice).
  const [figures, shares] = await Promise.all([
    carteraPeriod(
      user.tenantId,
      period,
      rows.map((r) => ({ id: r.accountId, currency: r.currency, timeZone: r.timeZone })),
      now
    ).catch((e) => {
      console.error('[ads] cartera · cifras del periodo:', e instanceof Error ? e.message : e);
      return null;
    }),
    portfolioShares(user.tenantId, ids).catch((e) => {
      console.error('[ads] cartera · sale en:', e instanceof Error ? e.message : e);
      return {};
    })
  ]);
  // Si la carga de cifras falló no hay regla que rotular: se dice que incluye días que aún no cuentan.
  const mature = maturityLabels(figures?.maturity);
  return (
    <PaginaAds className="space-y-6">
      <PageHeader
        icon={Briefcase}
        title="Google Ads · Cartera"
        // U12: de cuándo son los datos, a la vista y una vez (tanda 2: antes iba escondida en el «(?)» del título).
        actions={rows.length > 0 ? <span className="text-xs text-muted-foreground">{freshness.text}</span> : undefined}
      />
      {coverage.mode === 'sim' && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cuentas y cifras inventadas; no generan avisos.
        </div>
      )}
      {!rows.length ? (
        <EmptyState
          icon={Megaphone}
          title="Aún no hay cuentas seguidas"
          description={coverage.configured ? 'Cuando la descarga traiga las cuentas elegidas aparecerán aquí, una por fila.' : 'Google Ads aún no está conectado: conéctalo con Google.'}
          action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes/conexion">{coverage.configured ? 'Revisar la conexión' : 'Conectar con Google'}</Link></Button> : <Button asChild variant="outline"><Link href="/dashboard/ads">Volver a Hoy</Link></Button>}
        />
      ) : (
        <>
          {/* Selector de fechas común (4 dic 2026): manda en la tira de cifras, en «Qué cuentas han cambiado más» y en las
              columnas de cifras de la tabla. Elige lo pedido (fecha de la agencia); cada cuenta lo resuelve con su «hoy». */}
          <PeriodPicker period={period} periodContext={mature?.context} today={today} />
          <CarteraPanel rows={rows} figures={figures} period={period} today={today} />
          <div id="cuentas" className="scroll-mt-24">
            <Section
              title={`${rows.length} cuenta${rows.length > 1 ? 's' : ''}`}
              description={`${coverage.headline} Las cifras son del periodo elegido; el resto de columnas, de hoy. «Sale en»: cuota de impresiones de Búsqueda, 30 días · ${SIN_REGLA_LABEL}`}
            >
              <CarteraTable rows={rows} shares={shares} periods={figures?.periods ?? null} period={{ label: periodShort(period), range: mature?.range ?? `${dayRange(period.from, period.to)} · ${SIN_REGLA_LABEL}`, compare: period.compare, q: periodParams(period) }} />
            </Section>
          </div>
        </>
      )}
      {/* Paso 7: resumen de la semana (INF-02) y riesgo de baja (AGE-02). */}
      {rows.length > 0 && <WeekSummary tenantId={user.tenantId} />}
    </PaginaAds>
  );
}
