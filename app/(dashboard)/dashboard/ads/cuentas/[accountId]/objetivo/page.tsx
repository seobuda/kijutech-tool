import { notFound } from 'next/navigation';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { money, plural } from '@/lib/ads/format';
import { faltaRestar, FORMULA, respuestasDe, type TipoObjetivo } from '@/lib/ads/objetivo-rapido';
import { objetivoDatos } from '@/lib/ads/objetivo-datos';
import { palabras } from '@/lib/ads/palabras-tipo';
import { Fold } from '../../../fold';
import { Aviso, Caja, Pantalla, Titulo, Vacio, boton } from '../../../_ui/v2';
import { AgreementFormView } from '../acuerdo/agreement-form';
import { VersionesAcuerdo } from '../acuerdo/versiones';
import { Rapido } from './rapido';

export const dynamic = 'force-dynamic';

const TIPO = { tienda: 'tienda online', contactos: 'capta contactos' } as const;
const POR_QUE: Record<TipoObjetivo, string> = {
  tienda: 'Sin un máximo pactado, Brain solo puede comparar con la media de la cuenta. Eso no dice si el cliente gana dinero con cada venta.',
  contactos: 'Sin un máximo pactado, Brain solo puede comparar con la media de la cuenta. Eso no dice si el cliente gana dinero con cada contacto.'
};

// Google Ads v2 · Objetivo rápido (Objetivo.dc.html). Preparar: quien edita. Pactar: solo el responsable, con confirmación. El
// acuerdo completo de antes sigue entero, plegado al final.
export default async function ObjetivoPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const [canEdit, isAdmin] = await Promise.all([checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  const d = await objetivoDatos(user.tenantId, accountId, isAdmin);
  if (!d) notFound();
  const { vista: v, tipo } = d;
  const w = palabras(tipo);
  const version = v.versions[0]?.version ?? null;
  const pactado = v.hasCurrent && v.currentKind === 'acordado';
  const estado = pactado ? `máximo pactado: ${money(v.breakdown.cplMax, v.currency)}` : v.currentKind === 'provisional' ? 'objetivo provisional, sin pactar' : 'sin objetivo pactado';
  const contexto = [v.accountName, tipo ? TIPO[tipo] : 'tipo sin elegir', estado].join(' · ');
  return (
    <Pantalla>
      <Titulo contexto={contexto} bajada={`Tres preguntas al cliente. Con ellas Brain calcula cuánto puede costar, como máximo, conseguir ${w.costeUno}. Lo demás (reglas, calendario, capacidad) se puede añadir más adelante.`}>
        Objetivo rápido
      </Titulo>
      {v.simulated && <Aviso titulo="Cuenta simulada.">Puedes probar el cálculo, pero no se guarda.</Aviso>}
      {pactado && v.triggers.length > 0 && <Aviso titulo="Toca revisar el objetivo.">{v.triggers.map((t) => t.label).join(' ')}</Aviso>}
      {d.otroTipo.length > 0 && <Aviso titulo="Este objetivo es de todo el cliente.">También se compararía con él {d.otroTipo.join(', ')}, que {d.otroTipo.length === 1 ? 'es' : 'son'} de otro tipo. Un coste por venta no sirve para medir contactos, ni al revés.</Aviso>}
      {tipo === null ? (
        <Vacio
          titulo="Primero hay que decir qué quiere conseguir esta cuenta"
          accion={isAdmin ? <a className={boton('principal')} href={`/dashboard/ads/alta?cuenta=${accountId}`}>Elegir el tipo de cuenta</a> : undefined}
        >
          Las tres preguntas cambian si vende en su tienda o si busca que le contacten. {!isAdmin && 'Lo elige tu responsable.'}
        </Vacio>
      ) : (
        <Rapido
          accountId={accountId} cuenta={v.accountName} tipo={tipo} base={v.form} inicial={respuestasDe(v.form, tipo)} moneda={v.currency} leadsPorMes={v.leadsPerMonth}
          canEdit={canEdit} isAdmin={isAdmin} noSePuede={v.cannotSave} necesitaMotivo={v.versions.length > 0} hoy={d.hoy} faltaCuota={v.feeHidden && v.hasFee} version={version} completo={pactado && respuestasDe(v.form, tipo) === null}
          ahora={d.ahora} media90={d.media90}
          lateral={
            <>
              <Caja tono="duda" className="p-4 text-sm">
                <h2 className="font-semibold">Cómo se calcula</h2>
                <p>{FORMULA[tipo].texto}</p>
                <p className="text-muted-foreground">Ejemplo con números inventados: {FORMULA[tipo].ejemplo}</p>
                {faltaRestar(tipo, { hay: v.hasFee, oculta: v.feeHidden }).map((x) => <p key={x} className="mt-2">{x}</p>)}
              </Caja>
              <Caja tono="duda" className="p-4 text-sm">
                <h2 className="font-semibold">Por qué hace falta</h2>
                <p>
                  {d.provisionales
                    ? `Los objetivos provisionales de Brain no sirven todavía: los incumplen ${d.provisionales.incumplen} de las ${plural(d.provisionales.total, 'cuenta', 'cuentas')} que tienen uno. Si casi todas suspenden, falla la vara de medir.`
                    : POR_QUE[tipo]}
                </p>
              </Caja>
              <Caja tono="duda" className="p-4 text-sm">
                <h2 className="font-semibold">{tipo === 'tienda' ? 'En un negocio que capta contactos' : 'En una tienda online'}</h2>
                <p>Las tres preguntas cambian: {tipo === 'tienda' ? 'cuánto deja un cliente, cuántos de cada 10 contactos acaban comprando y qué parte acepta gastar.' : 'cuánto paga en su primer pedido, cuántos pedidos hace y qué parte acepta gastar.'}</p>
              </Caja>
            </>
          }
        />
      )}
      {canEdit && (
        <Fold id="completo" title="Acuerdo completo" summary="Varios servicios, presupuesto, capacidad, calendario y reglas del cliente">
          <AgreementFormView
            accountId={v.accountId} initial={v.form} currency={v.currency} leadsPerMonth={v.leadsPerMonth} canSave={v.canSave && isAdmin}
            cannotSave={v.cannotSave ?? (isAdmin ? null : 'Pactarlo lo hace tu responsable.')} feeHidden={v.feeHidden} needsReason={v.versions.length > 0} baseVersion={version} storedCplMax={v.breakdown.cplMax} collapsed
          />
        </Fold>
      )}
      <Fold id="versiones" title="Versiones" summary={v.versions.length ? `${plural(v.versions.length, 'versión', 'versiones')} · quién lo pactó, cuándo y por qué` : 'Ninguna todavía'}>
        <VersionesAcuerdo v={v} />
      </Fold>
    </Pantalla>
  );
}
