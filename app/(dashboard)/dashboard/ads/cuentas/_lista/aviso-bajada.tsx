// Google Ads v2 · «casi todas bajan a la vez», con lo que hicieron hace un año. Presentación pura: lo usan Mi día (una frase) y
// Todas las cuentas (con los nombres). `ano: null` = no se pudo leer; no se dice nada de entonces.
import Link from 'next/link';
import type { RecuentoAno } from '@/lib/ads/ano-pasado';
import type { BajadaCartera } from '@/lib/ads/cartera-aviso';
import { pct } from '@/lib/ads/format';
import { Aviso } from '../../_ui/v2';

const RUTA = '/dashboard/ads/cuentas';
const NOMBRES = 5;
const enlace = 'font-medium text-brand underline underline-offset-2';

export function AvisoBajada({ bajada, ano, nombres }: { bajada: BajadaCartera; ano: RecuentoAno | null; nombres: ReadonlyMap<string, string> }) {
  const { tambien = [], no = [], sinComparar = [] } = ano ?? {};
  const mas = no.length - NOMBRES;
  return (
    <Aviso titulo={`${bajada.bajan} de ${bajada.comparables} cuentas bajan a la vez; la mitad, un ${pct(bajada.mediana)} o más.`}>
      {ano && (tambien.length + no.length === 0 ? 'Hace un año: sin datos para comparar.' : (
        <>
          Hace un año también {tambien.length === 1 ? 'bajó' : 'bajaron'} {tambien.length} de esas {bajada.bajan}.
          {no.length > 0 && (
            <>
              {' '}{no.length === 1 ? 'La que no' : `Las ${no.length} que no`}:{' '}
              {no.slice(0, NOMBRES).map((id, i) => <span key={id}>{i > 0 && ', '}<Link href={`${RUTA}/${id}`} className={enlace}>{nombres.get(id) ?? 'Cuenta sin nombre'}</Link></span>)}
              {mas > 0 && ` y ${mas} más`}.
            </>
          )}
          {sinComparar.length > 0 && ` Sin datos de entonces, o muy pocos: ${sinComparar.length}.`}
        </>
      ))}
    </Aviso>
  );
}

export function AvisoBajadaDia({ bajada, ano }: { bajada: BajadaCartera; ano: RecuentoAno | null }) {
  const comparadas = ano ? ano.tambien.length + ano.no.length : 0;
  const entonces = !ano ? '' : !comparadas ? '; de hace un año no hay datos para comparar' : `; hace un año, ${ano.tambien.length || 'ninguna'} de ellas también`;
  const no = ano?.no.length ?? 0;
  return (
    <Aviso titulo={`Bajan ${bajada.bajan} de ${bajada.comparables} cuentas${entonces.replace('ninguna de ellas también', 'ninguna de ellas')}.`}>
      <Link href={RUTA} className={enlace}>{no === 0 ? 'Ver las cuentas' : no === 1 ? 'Ver la que no' : `Ver las ${no} que no`}</Link>
    </Aviso>
  );
}
