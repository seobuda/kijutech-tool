import Link from 'next/link';
import { Briefcase, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { portfolioView } from '@/lib/ads/views';
import { portfolioShares } from '@/lib/ads/share-views';
import { CarteraTable } from './cartera-table';
import { WeekSummary } from './week-summary';

export const dynamic = 'force-dynamic';

// Google Ads · Cartera (paso 2; diseño §7): una fila por cuenta seguida para ver de un vistazo cómo va cada una sin entrar
// en las 25. Lo no comprobado sale en gris; el CPL se compara con el objetivo o, sin él, con su línea base (avisando de que
// no es un objetivo de negocio). Sin llamadas a Google.
export default async function AdsCarteraPage() {
  const user = await requirePagePermission('view');
  const [{ rows, coverage, currencies, freshness }, isAdmin] = await Promise.all([portfolioView(user.tenantId), checkPermission('admin').then((r) => r.ok)]);
  // Tanda 6.2: la columna «Sale en». Si falla, la Cartera se enseña igual (la columna sale con «—»).
  const shares = await portfolioShares(
    user.tenantId,
    rows.map((r) => r.accountId)
  ).catch((e) => {
    console.error('[ads] cartera · sale en:', e instanceof Error ? e.message : e);
    return {};
  });
  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Briefcase}
        title="Google Ads · Cartera"
        description={
          <>
            Todas las cuentas seguidas en una tabla. Busca o filtra arriba de la tabla, pulsa una columna para ordenar y una cuenta para abrir su ficha.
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
        <Section title={`${rows.length} cuenta${rows.length > 1 ? 's' : ''}`} description={`${coverage.headline}${currencies.length > 1 ? ` Hay cuentas en ${currencies.join(', ')}: cada cifra va en la moneda de su cuenta y no se suman.` : ''} Ritmo: proyección a fin de mes frente al presupuesto acordado o, sin acuerdo, la suma de presupuestos diarios. «Sale en»: de cada 100 búsquedas en las que la cuenta podía salir en Búsqueda (30 días), en cuántas salió.`}>
          <CarteraTable rows={rows} shares={shares} />
        </Section>
      )}
      {/* Paso 7: resumen de la semana (INF-02) y riesgo de baja (AGE-02). */}
      {rows.length > 0 && <WeekSummary tenantId={user.tenantId} />}
    </PageContainer>
  );
}
