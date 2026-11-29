// Google Ads · Cartera · resumen de la semana (INF-02; paso 7): por cuenta, solo las que tienen algo que decir (urgentes,
// leads que se mueven, cambios ajenos, peticiones al cliente vencidas, riesgo de baja); el resto en una línea. Es un
// bloque de la pantalla, no 25 textos. El mismo resumen va al informe semanal de Operaciones (sin datos simulados).
import Link from 'next/link';
import { Badge, Section } from '@/components/ui/page';
import { weekData } from '@/lib/ads/revision';

const day = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

export async function WeekSummary({ tenantId }: { tenantId: string }) {
  const w = await weekData(tenantId);
  if (!w.accounts.length) return null;
  const withNews = w.accounts.filter((a) => w.lines.some((l) => l.startsWith(`${a.name}:`)));
  const risky = w.accounts.filter((a) => a.churn !== 'verde');
  return (
    <Section title={`Resumen de la semana (${day(w.from)} a ${day(w.to)})`} description="Solo las cuentas con algo que decir. Riesgo de baja: semáforo con señales sencillas (CPL alto dos meses, leads a la baja, presupuesto tocado por el cliente, usuario nuevo, peticiones vencidas, informe sin enviar).">
      {withNews.length ? (
        <ul className="-m-5 divide-y text-sm">
          {withNews.map((a) => (
            <li key={a.accountId} className="px-5 py-2">
              <Link className="font-medium underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.accountId}`}>
                {a.name}
              </Link>{' '}
              {a.churn !== 'verde' && <Badge tone={a.churn === 'rojo' ? 'danger' : 'warning'}>{a.churn === 'rojo' ? 'riesgo de baja' : 'vigilar'}</Badge>}
              <span className="block text-muted-foreground">{w.lines.find((l) => l.startsWith(`${a.name}:`))?.slice(a.name.length + 2)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Ninguna cuenta con novedades esta semana.</p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        {w.quiet ? `${w.quiet} cuenta(s) sin novedad.` : ''} {risky.length ? `Con señales de riesgo de baja: ${risky.map((a) => a.name).join(', ')}.` : 'Ninguna con señales de riesgo de baja.'}
      </p>
    </Section>
  );
}
