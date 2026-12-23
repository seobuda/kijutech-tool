import Link from 'next/link';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { accountViewsCached } from '@/lib/ads/views';
import { palabras } from '@/lib/ads/cuenta-v2';
import { juicio, MIN_CLICS_FAMILIA, porMoneda } from '@/lib/ads/familias';
import { familiasCartera } from '@/lib/ads/familias-datos';
import { day, money, num, plural } from '@/lib/ads/format';
import { maturePeriod } from '@/lib/ads/periodo';
import { zonedParts } from '@/lib/ads/rules';
import { Aviso, boton, Caja, Fallo, Pantalla, Titulo, TituloSeccion, Vacio } from '../_ui/v2';
import { AvisosFamilias } from '../cuentas/[accountId]/busquedas/familia-acciones';
import { FamiliaTarjeta } from '../cuentas/[accountId]/busquedas/familia-tarjeta';
import { Fold } from '../fold';

export const dynamic = 'force-dynamic';

const AQUI = '/dashboard/ads/busquedas';
type AccountView = Awaited<ReturnType<typeof accountViewsCached>>[number];
const nombre = (a: AccountView | undefined) => a?.name ?? a?.customerIdLabel ?? 'Cuenta sin nombre';
const nombres = (xs: string[]) => `${xs.slice(0, 3).join(', ')}${xs.length > 3 ? '…' : ''}`;

// Google Ads v2 · Búsquedas de todas las cuentas (ESPECIFICACION §5.6; BusquedasTodas.dc.html). Se decide por familias y de
// una en una: ningún botón aprueba varias a la vez (R6). Una lectura agrupada para toda la cartera; sin llamadas a Google.
export default async function BusquedasTodasPage() {
  const user = await requirePagePermission('view');
  const now = new Date();
  const r = maturePeriod({ p: '30' }, zonedParts(now, 'Europe/Madrid').date).effective;
  const [cuentas, d, canEdit, esAdmin] = await Promise.all([
    accountViewsCached(user.tenantId),
    r ? familiasCartera(user.tenantId, r, now).catch((e: unknown) => { console.error('[ads] búsquedas de todas:', e instanceof Error ? e.message : e); return null; }) : null,
    checkPermission('edit').then((x) => x.ok),
    checkPermission('admin').then((x) => x.ok)
  ]);
  const de = new Map(cuentas.map((c) => [c.id, c]));
  const todas = (d?.familias ?? []).map((f) => {
    const c = de.get(f.accountId);
    return { f, c, j: juicio(f, d!.medias.get(f.accountId)?.porResultado ?? null, palabras(c?.accountType), c?.currency ?? null) };
  });
  const decidir = todas.filter((x) => x.j.valor !== 'sin_pruebas');
  // Los gastos de monedas distintas no se comparan: cada moneda va en su grupo.
  const grupos = porMoneda(decidir, (x) => x.c?.currency ?? null);
  const espera = [...new Set(todas.filter((x) => x.j.valor === 'sin_pruebas').map((x) => x.f.accountId))];
  const tarjeta = ({ f, c }: (typeof todas)[number], compacta = false) => (
    <FamiliaTarjeta key={f.clave} f={f} medias={d!.medias.get(f.accountId) ?? null} tipo={c?.accountType ?? null} moneda={c?.currency ?? null} cuenta={nombre(c)} canEdit={canEdit} esAdmin={esAdmin} aplicarHref={`/dashboard/ads/cuentas/${f.accountId}/busquedas#aplicar`} compacta={compacta} />
  );
  const focos = (d?.dinero ?? []).map((x) => ({ ...x, c: de.get(x.accountId) }));

  return (
    <Pantalla>
      <Titulo contexto={r ? `Todas las cuentas · ${day(r.from)} → ${day(r.to)} · sin los 2 últimos días` : undefined} bajada="Lo que la gente escribe en Google antes de pinchar un anuncio. Se decide por familias y con pruebas.">Búsquedas</Titulo>
      <Aviso titulo="Regla:">Brain no propone excluir una familia hasta que suma {MIN_CLICS_FAMILIA} clics (provisional). Decidir aquí solo lo anota: en Google Ads nada cambia hasta que una persona lo aplica.</Aviso>
      {!d ? (
        <Fallo que="las búsquedas de la cartera" href={AQUI} />
      ) : (
        <>
          {focos.map((foco, i) => (
            <Caja key={foco.accountId} tono={i === 0 ? 'foco' : 'normal'} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-brand">Donde está el dinero de verdad{focos.length > 1 ? ` · ${foco.moneda ?? 'sin moneda'}` : ''}</p>
                <p className="text-base font-semibold">En {nombre(foco.c)}, {foco.cuantas === 1 ? '1 búsqueda general suma' : `${num(foco.cuantas)} búsquedas generales suman`} {money(foco.gasto, foco.c?.currency)} sin {palabras(foco.c?.accountType).muchas}</p>
                {foco.propuesto > 0 && <p className="text-sm text-muted-foreground">Lo que Brain proponía excluir en esa cuenta suma {money(foco.propuesto, foco.c?.currency)}.</p>}
              </div>
              <Link href={`/dashboard/ads/cuentas/${foco.accountId}/busquedas`} className={boton('secundario')}>Ver en {nombre(foco.c)} →</Link>
            </Caja>
          ))}
          <AvisosFamilias>
          <section className="flex flex-col gap-3">
            <TituloSeccion nota={canEdit && !esAdmin && decidir.length > 0 ? 'Si estás de acuerdo con excluir una, no pulses nada: la confirma tu responsable.' : undefined}>Familias para decidir · {num(decidir.length)}</TituloSeccion>
            {decidir.length === 0 && <Vacio titulo="Ninguna familia tiene pruebas suficientes" accion={<Link href="/dashboard/ads/cuentas" className={boton('secundario')}>Ver todas las cuentas</Link>}>Brain las enseñará aquí cuando sumen clics.</Vacio>}
            {grupos.map((g) => <Grupo key={g.moneda ?? 'sin'} titulo={grupos.length > 1 ? `Cuentas en ${g.moneda ?? 'moneda sin identificar'}` : null} grandes={g.lista.filter((x) => x.j.valor !== 'por_comprobar').map((x) => (compacta: boolean) => tarjeta(x, compacta))} menores={g.lista.filter((x) => x.j.valor === 'por_comprobar').map((x) => () => tarjeta(x, true))} />)}
          </section>
          </AvisosFamilias>
          {espera.length > 0 && <Caja tono="duda" className="py-4 text-sm"><h2 className="font-semibold">Todavía sin pruebas suficientes · {plural(espera.length, 'cuenta')}</h2><p className="text-muted-foreground">{nombres(espera.map((id) => nombre(de.get(id))))}. Brain espera a tener más clics antes de pedirte nada.</p></Caja>}
          {d.sinBusquedas.length > 0 && <Caja tono="duda" className="py-4 text-sm"><h2 className="font-semibold">Sin búsquedas descargadas · {plural(d.sinBusquedas.length, 'cuenta')}</h2><p className="text-muted-foreground">{nombres(d.sinBusquedas.map((id) => nombre(de.get(id))))}. De estas no se sabe nada todavía.</p></Caja>}
        </>
      )}
    </Pantalla>
  );
}

/** Las familias de una moneda: las de más gasto enteras, las que hay que comprobar de dos en dos y el resto plegado. */
function Grupo({ titulo, grandes, menores }: { titulo: string | null; grandes: ((compacta: boolean) => React.ReactNode)[]; menores: (() => React.ReactNode)[] }) {
  const resto = Math.max(0, grandes.length - 6) + Math.max(0, menores.length - 6);
  return (
    <>
      {titulo && <h3 className="text-base font-semibold">{titulo}</h3>}
      {grandes.slice(0, 6).map((pinta) => pinta(false))}
      {menores.length > 0 && <div className="grid items-start gap-3 md:grid-cols-2">{menores.slice(0, 6).map((pinta) => pinta())}</div>}
      {resto > 0 && (
        <Fold title={`Otras ${num(resto)} familias`} summary="Las que menos gastan.">
          <div className="flex flex-col gap-3">{grandes.slice(6).map((pinta) => pinta(true))}{menores.slice(6).map((pinta) => pinta())}</div>
        </Fold>
      )}
    </>
  );
}
