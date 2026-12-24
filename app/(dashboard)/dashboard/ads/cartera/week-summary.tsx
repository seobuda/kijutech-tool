// Google Ads · Cartera · resumen de la semana (INF-02; paso 7): por cuenta, solo las que tienen algo que decir (urgentes,
// leads que se mueven, cambios ajenos, peticiones al cliente vencidas, riesgo de baja); el resto en una línea. Es un
// bloque de la pantalla, no 25 textos. El mismo resumen va al informe semanal de Operaciones (sin datos simulados).
// P3 (revisión del 29 nov): el texto de cada cuenta sale de SU fila (`weekSummaryRows`), no de buscar la línea que empieza
// por su nombre: dos cuentas con el mismo nombre o prefijo ya no se mezclan.
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { Badge } from '@/components/ui/page';
import { weekData } from '@/lib/ads/revision';
import { weekSummaryRows } from '@/lib/ads/hoy-cartera';
import { day as fmtDay } from '@/lib/ads/format';

const day = (ymd: string) => fmtDay(ymd);

export async function WeekSummary({ tenantId }: { tenantId: string }) {
  const w = await weekData(tenantId);
  if (!w.accounts.length) return null;
  const { rows, quiet, risky } = weekSummaryRows(w.accounts);
  // Tanda 2 del recorte (12 dic): plegado, con el recuento en el título (la vista pasaba de 600 palabras con él abierto).
  // Las cuentas con riesgo ya salen en su fila con insignia: abajo solo se nombran las que no tienen fila (máximo 5).
  // Auditoría UX: «riesgo de baja» solo para las rojas (como su insignia); las ámbar, «a vigilar».
  const red = w.accounts.filter((a) => a.churn === 'rojo').length;
  const amber = w.accounts.filter((a) => a.churn !== 'rojo' && a.churn !== 'verde').length;
  const loose = risky.filter((a) => !rows.some((r) => r.accountId === a.accountId));
  const tail = [quiet ? `${quiet} sin novedad` : null, loose.length ? `a vigilar sin novedad: ${loose.slice(0, 5).map((a) => a.name).join(', ')}${loose.length > 5 ? ` y ${loose.length - 5} más` : ''}` : null].filter(Boolean).join(' · ');
  return (
    <details className="group rounded-xl border bg-card shadow-xs">
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-2 px-5 py-3 text-sm">
        <ChevronDown className="size-4 shrink-0 -rotate-90 self-center text-muted-foreground transition-transform group-open:rotate-0" aria-hidden />
        <span className="font-semibold">Resumen de la semana ({day(w.from)} a {day(w.to)})</span>
        <span className="text-muted-foreground">
          · {rows.length} con novedades{red ? ` · ${red} con riesgo de baja` : ''}{amber ? ` · ${amber} a vigilar` : ''}
        </span>
      </summary>
      <div className="border-t px-5 py-3">
        <p className="mb-2 text-xs text-muted-foreground">Riesgo de baja: CPL alto dos meses, leads o ventas a la baja, presupuesto tocado por el cliente, usuario nuevo, peticiones vencidas o informe sin enviar.</p>
        <p className="mb-2 text-xs text-muted-foreground">Incidencias, cambios y peticiones: de la semana indicada. Cifras de cada cuenta: solo días maduros (sin los 2 últimos días, que aún reciben leads o ventas), comparados con los mismos días de la semana anterior.</p>
        {rows.length ? (
          <ul className="-mx-5 divide-y text-sm">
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
        {tail && <p className="mt-3 text-xs text-muted-foreground">{tail}</p>}
      </div>
    </details>
  );
}
