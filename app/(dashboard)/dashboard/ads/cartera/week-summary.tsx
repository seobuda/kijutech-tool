// Google Ads · Cartera · resumen de la semana (INF-02; paso 7): por cuenta, solo las que tienen algo que decir (urgentes,
// leads que se mueven, cambios ajenos, peticiones al cliente vencidas, riesgo de baja); el resto en una línea. Es un
// bloque de la pantalla, no 25 textos. El mismo resumen va al informe semanal de Operaciones (sin datos simulados).
// P3 (revisión del 29 nov): el texto de cada cuenta sale de SU fila (`weekSummaryRows`), no de buscar la línea que empieza
// por su nombre: dos cuentas con el mismo nombre o prefijo ya no se mezclan.
import Link from 'next/link';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { weekData } from '@/lib/ads/revision';
import { weekSummaryRows } from '@/lib/ads/hoy-cartera';
import { day as fmtDay } from '@/lib/ads/format';

const day = (ymd: string) => fmtDay(ymd);

export async function WeekSummary({ tenantId }: { tenantId: string }) {
  const w = await weekData(tenantId);
  if (!w.accounts.length) return null;
  const { rows, quiet, risky } = weekSummaryRows(w.accounts);
  return (
    <Section title={`Resumen de la semana (${day(w.from)} a ${day(w.to)})`} description="Solo las cuentas con algo que decir. Riesgo de baja: semáforo con señales sencillas (CPL alto dos meses, leads a la baja, presupuesto tocado por el cliente, usuario nuevo, peticiones vencidas, informe sin enviar).">
      {rows.length ? (
        <ul className="-m-5 divide-y text-sm">
          {rows.map((a) => (
            <li key={a.accountId} className="px-5 py-2">
              <Link className="font-medium underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.accountId}`}>
                {a.name}
              </Link>{' '}
              {a.churn !== 'verde' && <Badge tone={a.churn === 'rojo' ? 'danger' : 'warning'}>{a.churn === 'rojo' ? 'riesgo de baja' : 'vigilar'}</Badge>}
              <span className="block text-muted-foreground">{a.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Ninguna cuenta con novedades esta semana.</p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {quiet ? `${quiet} cuenta(s) sin novedad.` : ''} {risky.length ? `Con señales de riesgo de baja: ${risky.map((a) => a.name).join(', ')}.` : 'Ninguna con señales de riesgo de baja.'}
      </p>
    </Section>
  );
}
