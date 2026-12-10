import Link from 'next/link';
import { Briefcase, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { portfolioView } from '@/lib/ads/views';
import { portfolioShares } from '@/lib/ads/share-views';
import { carteraPeriod, carteraPeriodOf, carteraToday } from '@/lib/ads/cartera-periodo';
import { periodShort } from '@/lib/ads/cartera-rules';
import { dayRange } from '@/lib/ads/format';
import { periodParams, periodQuery, type RawPeriodQuery } from '@/lib/ads/periodo';
import { PeriodPicker } from '../_ui/period-picker';
import { CarteraPanel } from './cartera-panel';
import { CarteraTable } from './cartera-table';
import { WeekSummary } from './week-summary';

export const dynamic = 'force-dynamic';

// Google Ads · Cartera (paso 2; diseño §7; panel del 4 dic 2026). Pregunta: «¿cómo va la cartera y cada cuenta en este
// periodo?». Arriba, el selector de fechas común (de partida, los últimos 30 días frente a los 30 anteriores); debajo, el
// panel de la cartera (tira de cifras por moneda y tres tarjetas: salud, qué cuentas han cambiado más y ritmo del mes) y la
// tabla, una fila por cuenta seguida, con las cifras del periodo elegido y una fila de totales por moneda. La salud, el
// ritmo, los hallazgos y «Sale en» son el estado de hoy: no dependen del periodo. Lo no comprobado sale en gris; el CPL se
// compara con el objetivo o, sin él, con su línea base. Sin llamadas a Google.
export default async function AdsCarteraPage({ searchParams }: { searchParams?: Promise<RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  const now = new Date();
  const period = carteraPeriodOf(periodQuery(sp, 30), now);
  const today = carteraToday(now);
  const [{ rows, coverage, currencies, freshness }, isAdmin] = await Promise.all([portfolioView(user.tenantId, now), checkPermission('admin').then((r) => r.ok)]);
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
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Briefcase}
        title="Google Ads · Cartera"
        description={
          <>
            Cómo va la cartera y cada cuenta en el periodo que elijas arriba. Busca o filtra encima de la tabla, pulsa una columna para ordenar y una cuenta para abrir su ficha con el mismo periodo.
            {/* U12: de cuándo son los datos. */}
            {rows.length > 0 && <span className="mt-1 block font-medium text-foreground">{freshness.text}.</span>}
          </>
        }
      />
      {coverage.mode === 'sim' && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cuentas y cifras inventadas: no tienen cliente ni objetivo, y el CPL se compara con su línea base.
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
              columnas de cifras de la tabla. */}
          <PeriodPicker period={period} today={today} note="la salud, el ritmo del mes, los hallazgos y «Sale en» son de hoy, no del periodo" />
          <CarteraPanel rows={rows} figures={figures} period={period} today={today} />
          <div id="cuentas" className="scroll-mt-24">
            <Section
              title={`${rows.length} cuenta${rows.length > 1 ? 's' : ''}`}
              description={`${coverage.headline}${currencies.length > 1 ? ` Hay cuentas en ${currencies.join(', ')}: cada cifra va en la moneda de su cuenta y los totales van por moneda (no se suman entre sí).` : ''} Las columnas de cifras (gasto, impresiones, clics, CTR, CPC medio, conversiones y CPL) son del periodo elegido arriba (${dayRange(period.from, period.to)}). Lo demás es el estado de hoy y no cambia con el periodo: salud, ritmo del mes (proyección a fin de mes frente al presupuesto acordado o, sin acuerdo, la suma de presupuestos diarios), medición, hallazgos, auditoría, revisiones y «Sale en» (de cada 100 búsquedas en las que la cuenta podía salir en Búsqueda, en 30 días, en cuántas salió).`}
            >
              <CarteraTable rows={rows} shares={shares} periods={figures?.periods ?? null} period={{ label: periodShort(period), range: dayRange(period.from, period.to), compare: period.compare, q: periodParams(period) }} />
            </Section>
          </div>
        </>
      )}
      {/* Paso 7: resumen de la semana (INF-02) y riesgo de baja (AGE-02). */}
      {rows.length > 0 && <WeekSummary tenantId={user.tenantId} />}
    </PageContainer>
  );
}
