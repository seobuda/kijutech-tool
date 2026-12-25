// Google Ads v2 · «casi todas bajan a la vez», con lo que hicieron hace un año. Presentación pura: lo usan Mi día (una frase) y
// Todas las cuentas (con los nombres). `ano: null` = no se pudo leer, y se dice.
import Link from 'next/link';
import type { RecuentoAno } from '@/lib/ads/ano-pasado';
import type { BajadaCartera } from '@/lib/ads/cartera-aviso';
import { pct } from '@/lib/ads/format';
import { Aviso } from '../../_ui/v2';

const RUTA = '/dashboard/ads/cuentas';
const ANCLA = 'hace-un-ano';
/** Hasta aquí los nombres van en la frase; si son más, todos en un plegado. */
const NOMBRES = 5;
const enlace = 'font-medium text-brand underline underline-offset-2';

export function AvisoBajada({ bajada, ano, nombres }: { bajada: BajadaCartera; ano: RecuentoAno | null; nombres: ReadonlyMap<string, string> }) {
  const { tambien = [], no = [], sinComparar = [] } = ano ?? {};
  const comparadas = tambien.length + no.length;
  const cuenta = (id: string) => <Link href={`${RUTA}/${id}`} className={enlace}>{nombres.get(id) ?? 'Cuenta sin nombre'}</Link>;
  return (
    <div id={ANCLA} className="scroll-mt-20">
      <Aviso titulo={`${bajada.bajan} de ${bajada.comparables} cuentas bajan a la vez; la mitad, un ${pct(bajada.mediana)} o más.`}>
        {!ano ? 'Lo de hace un año no se pudo leer.' : comparadas === 0 ? 'Hace un año: sin datos para comparar.' : (
          <>
            {tambien.length > 0
              ? `Hace un año también ${tambien.length === 1 ? 'bajó' : 'bajaron'} ${tambien.length} de esas ${bajada.bajan}.`
              : sinComparar.length === 0 ? `Hace un año no bajó ninguna de esas ${bajada.bajan}.`
              : comparadas === 1 ? 'Hace un año no bajó la única que se puede comparar.' : `Hace un año no bajó ninguna de las ${comparadas} que se pueden comparar.`}
            {tambien.length > 0 && no.length > 0 && no.length <= NOMBRES && (
              <> {no.length === 1 ? 'La que no' : `Las ${no.length} que no`}: {no.map((id, i) => <span key={id}>{i > 0 && ', '}{cuenta(id)}</span>)}.</>
            )}
            {sinComparar.length > 0 && ` Sin datos de entonces, o muy pocos: ${sinComparar.length}.`}
            {tambien.length > 0 && no.length > NOMBRES && (
              <details className="mt-1">
                <summary className={`inline-flex min-h-11 cursor-pointer items-center ${enlace}`}>Ver las {no.length} que no</summary>
                <ul className="space-y-1">{no.map((id) => <li key={id}>{cuenta(id)}</li>)}</ul>
              </details>
            )}
          </>
        )}
      </Aviso>
    </div>
  );
}

export function AvisoBajadaDia({ bajada, ano }: { bajada: BajadaCartera; ano: RecuentoAno | null }) {
  const no = ano?.tambien.length ? ano.no.length : 0;
  // Sin esto parecería que las que no se pueden comparar no bajaron.
  const sin = ano?.sinComparar.length ? ` (${ano.sinComparar.length} sin datos suficientes)` : '';
  const entonces = !ano ? 'lo de hace un año no se pudo leer'
    : ano.tambien.length ? `hace un año, ${ano.tambien.length} también${sin}`
    : !ano.no.length ? 'de hace un año no hay datos para comparar'
    : `hace un año no bajó ninguna${sin}`;
  return (
    <Aviso titulo={`${bajada.bajan} de ${bajada.comparables} cuentas con menos leads o ventas que los 30 días anteriores; ${entonces}.`}>
      <Link href={no ? `${RUTA}#${ANCLA}` : RUTA} className={enlace}>{no === 0 ? 'Ver las cuentas' : no === 1 ? 'Ver la que no' : `Ver las ${no} que no`}</Link>
    </Aviso>
  );
}
