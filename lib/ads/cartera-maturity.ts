import { maturePeriod } from '@/lib/ads/periodo';
import type { MaturePeriod, RawPeriodQuery } from '@/lib/ads/periodo';
import type { Period } from '@/lib/ads/datos';
// Solo tipo: no crea dependencia en ejecución con la cartera.
import type { CarteraRange } from '@/lib/ads/cartera-rules';

/**
 * - `empty`: no hay cuentas.
 * - `ready`: todas tienen cifras maduras (los rangos pueden ser distintos entre sí).
 * - `mixed`: unas sí y otras todavía no.
 * - `pending`: ninguna tiene aún un día maduro en lo pedido.
 */
export type CarteraMaturityStatus = 'empty' | 'ready' | 'mixed' | 'pending';

export type CarteraMaturity = {
  /** Lo pedido visto con la fecha de la agencia. Solo sirve para rotular: no decide `status`. */
  agency: MaturePeriod;
  /** Lo pedido resuelto con la fecha local de cada cuenta, igual que en su ficha. */
  accounts: Map<string, MaturePeriod>;
  /** Rangos consultables; las cuentas pendientes no aparecen. */
  readyRanges: Map<string, CarteraRange>;
  pendingIds: string[];
  /** Envolvente de las cuentas listas, con su comparación si se pidió; null si no hay ninguna. */
  span: { from: string; to: string } | null;
  /** Periodo único, solo si todas están listas y coinciden en fechas y comparación. */
  commonEffective: Period | null;
  status: CarteraMaturityStatus;
};

function samePeriod(a: Period, b: Period): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.compare === b.compare &&
    a.prevFrom === b.prevFrom &&
    a.prevTo === b.prevTo
  );
}

/** Amplía el tramo para que incluya `from`–`to`. Las fechas AAAA-MM-DD se ordenan igual como texto que como fecha. */
function extendSpan(
  current: { from: string; to: string } | null,
  from: string,
  to: string,
): { from: string; to: string } {
  if (!current) return { from, to };
  return {
    from: current.from < from ? current.from : from,
    to: current.to > to ? current.to : to,
  };
}

/**
 * Aplica la regla de cifras maduras a toda la cartera: la misma consulta, resuelta por cada
 * cuenta con su propia fecha local (`todayOf`: id de cuenta → AAAA-MM-DD).
 */
export function carteraMaturity(
  q: RawPeriodQuery,
  agencyToday: string,
  todayOf: Map<string, string>,
  defaultDays = 30,
): CarteraMaturity {
  const accounts = new Map<string, MaturePeriod>();
  const readyRanges = new Map<string, CarteraRange>();
  const pendingIds: string[] = [];
  const ready: Period[] = [];
  let span: { from: string; to: string } | null = null;

  for (const [id, today] of Array.from(todayOf)) {
    const period = maturePeriod(q, today, defaultDays);
    accounts.set(id, period);

    const effective = period.effective;
    if (period.status !== 'ready' || !effective) {
      pendingIds.push(id);
      continue;
    }

    ready.push(effective);
    readyRanges.set(id, effective);
    span = extendSpan(span, effective.compare ? effective.prevFrom : effective.from, effective.to);
  }

  let status: CarteraMaturityStatus;
  if (accounts.size === 0) status = 'empty';
  else if (pendingIds.length === 0) status = 'ready';
  else if (ready.length === 0) status = 'pending';
  else status = 'mixed';

  const commonEffective =
    status === 'ready' && ready.every((period) => samePeriod(period, ready[0])) ? ready[0] : null;

  return {
    agency: maturePeriod(q, agencyToday, defaultDays),
    accounts,
    readyRanges,
    pendingIds,
    span,
    commonEffective,
    status,
  };
}
