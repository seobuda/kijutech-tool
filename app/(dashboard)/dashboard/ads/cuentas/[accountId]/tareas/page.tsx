import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { latestGoal } from '@/lib/ads/findings-store';
import { day } from '@/lib/ads/format';
import { hasPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { VERDICT_LABEL } from '@/lib/ads/plan-labels';
import { checkpointLabel } from '@/lib/ads/optimization-results';
import { planView } from '@/lib/ads/plan-views';
import { reglasEnLinea } from '@/lib/ads/reglas-cliente';
import { reviewInbox } from '@/lib/ads/review-requests';
import { direccionesDe } from '@/lib/ads/tarea-contexto';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { hrefTarea } from '@/lib/ads/tarea-respuesta';
import { deCuenta, sinTareas } from '@/lib/ads/tareas-v2';
import { accountDetail, type FindingView } from '@/lib/ads/views';
import { Fold } from '../../../fold';
import { abrirDe } from '../../../_mi-dia/abrir';
import { CabeceraQueHacer, ListaYPanel } from '../../../_tarea/marco';
import { PanelTarea } from '../../../_tarea/panel';
import { TareaAviso } from '../../../_ui/tarea-respuestas';
import { TareaVista } from '../../../_ui/tarea';
import { Aviso, boton, Caja, Fallo, Pantalla, TituloSeccion, Vacio } from '../../../_ui/v2';
import { Oportunidades } from './oportunidades';

export const dynamic = 'force-dynamic';

const aislada = <T,>(que: string, p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    console.error(`[ads] Qué hacer: ${que}`, e instanceof Error ? e.message : e);
    return null;
  });

// Google Ads v2 · Qué hacer de una cuenta (ESPECIFICACION 5.2 y 5.10): las tareas de Mi día que la afectan, lo que espera
// respuesta, lo hecho con su resultado medido y, plegadas, las oportunidades de la antigua Optimización. Sin llamadas a Google.
export default async function QueHacerPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<RawPeriodQuery & { aviso?: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[a-f0-9-]{36}$/i.test(accountId)) notFound();
  const t = user.tenantId;
  const [d, carga, sp, canEdit, isAdmin] = await Promise.all([accountDetail(t, accountId), cargaTablero(t), searchParams, checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  if (!d) notFound();
  const { tablero, view, full } = carga;
  const [hacer, duda, espera] = (['hacer', 'duda', 'espera'] as const).map((b) => deCuenta(tablero[b], accountId));
  const elegida = typeof sp.aviso === 'string' ? [...hacer, ...duda, ...espera].find((x) => x.avisoIds.includes(sp.aviso!)) : undefined;
  const abierta = elegida ?? hacer[0] ?? duda[0] ?? null;
  const cuenta = full.accounts.find((a) => a.id === accountId);
  const [goal, plan, direcciones, requests] = await Promise.all([
    cuenta?.clientId ? aislada('reglas del cliente', latestGoal(t, cuenta.clientId)) : null,
    aislada('resultados', planView(t, accountId, false, true)),
    abierta ? aislada('dirección de la página', direccionesDe(t, abierta.avisoIds)) : null,
    canEdit ? aislada('peticiones de ayuda', reviewInbox(user, false)) : []
  ]);
  const vivos = new Map<string, FindingView>([...view.urgent, ...view.overdue, ...view.decide.decisions, ...view.decide.fyi, ...view.decide.below, ...view.waiting, ...view.following].map((x) => [x.id, x]));
  const avisos = abierta ? abierta.avisoIds.map((id) => vivos.get(id)).filter((x): x is FindingView => Boolean(x)) : [];
  const pedida = abierta ? (requests ?? []).find((r) => !r.closed && r.kind === 'hallazgo' && abierta.avisoIds.includes(r.source)) : undefined;
  const base = `/dashboard/ads/cuentas/${accountId}`;
  const resultados = plan?.outcomes ?? [];
  const simulada = d.simulatedMode || d.account.simulated;

  const comprobada = Boolean(full.coverage.accounts.find((a) => a.accountId === accountId)?.checked);
  return (
    <Pantalla>
      <CabeceraQueHacer
        contexto={`${d.account.name ?? d.account.customerIdLabel} · reglas del cliente: ${reglasEnLinea(goal?.rules)}`}
        base={`${base}/tareas`}
        hacer={hacer.length}
        espera={espera.length}
        hecho={plan ? resultados.length : null}
      />
      {simulada && <Aviso titulo="SIMULADO.">Cuenta y cifras inventadas; nada de esto es real.</Aviso>}
      <TareaAviso />
      {abierta ? (
        <ListaYPanel hacer={hacer} duda={duda} activa={abierta.id} sinAmbito enCuenta={`${base}/tareas`}>
          <PanelTarea key={abierta.id} t={abierta} avisos={avisos} abrir={abrirDe(abierta, direcciones ?? {}, cuenta?.customerId)} marcaGoogle={abierta.avisoIds.some((id) => direcciones?.[id]?.marcaGoogle)} canEdit={canEdit} isAdmin={isAdmin} ayudaPedida={pedida ? { desde: pedida.created } : null} />
          <p className="mt-3 text-sm"><Link href={`${hrefTarea(abierta)}#avisos`} className="font-medium text-brand underline underline-offset-2">Datos, respuestas anteriores y preparar un cambio</Link></p>
        </ListaYPanel>
      ) : (
        <Vacio titulo={comprobada ? 'No hay tareas en esta cuenta' : 'Todavía no se sabe si hay tareas'} accion={<Link href="/dashboard/ads" className={boton('secundario')}>Volver a Mi día</Link>}>
          {sinTareas(Boolean(cuenta), comprobada)}
        </Vacio>
      )}

      <Caja id="esperando" className="scroll-mt-24">
        <TituloSeccion nota="Vuelven solas a la lista si llega la fecha y siguen igual.">Esperando · {espera.length}</TituloSeccion>
        {espera.length ? <div className="mt-2 divide-y">{espera.map((x) => <TareaVista key={x.id} t={x} modo="duda" sinAmbito enCuenta={`${base}/tareas`} acciones={<Link href={`${base}/tareas?aviso=${x.avisoIds[0]}`} className={boton('borde')}>Ver</Link>} />)}</div> : <p className="mt-1.5 text-sm text-muted-foreground">Nada esperando al cliente ni al equipo.</p>}
      </Caja>

      <Caja id="hecho" className="scroll-mt-24">
        <TituloSeccion nota="Compara el coste por conversión antes y después. Otros cambios también pueden influir." accion={<Link prefetch={false} href={`${base}/planificacion?vista=resultados`} className="text-sm font-medium underline underline-offset-2">Seguimiento y experimentos</Link>}>
          Hecho y su resultado{plan ? ` · ${resultados.length}` : ''}
        </TituloSeccion>
        {!plan ? (
          <div className="mt-3"><Fallo que="los resultados" href={`${base}/tareas#hecho`} /></div>
        ) : !resultados.length ? (
          <p className="mt-1.5 text-sm text-muted-foreground">Todavía no hay cambios con su resultado medido.</p>
        ) : (
          <ul className="mt-2 divide-y text-sm">
            {resultados.map((o) => (
              <li key={o.id} className="space-y-1 py-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <strong className="min-w-0 [overflow-wrap:anywhere]">{o.title}</strong>
                  <span className={o.verdict === 'funciono' ? 'text-success' : o.verdict === 'perjudico' ? 'text-destructive' : 'text-muted-foreground'}>{o.verdict ? (VERDICT_LABEL[o.verdict] ?? 'Revisar el resultado') : o.status === 'sin_datos' ? 'Faltan datos' : `Se mide el ${day(o.evalOn)}`}</span>
                </div>
                <p className="text-muted-foreground">Aplicado el {day(o.appliedOn)} · <Link prefetch={false} href={`${base}/planificacion?vista=resultados&resultado=${o.id}#resultado-${o.id}`} className="underline underline-offset-2">Revisar resultado</Link></p>
                {o.points?.length ? (
                  <details>
                    <summary className="cursor-pointer">Ver evolución</summary>
                    {o.points.map((p) => <p key={p.day}>Día {p.day} · {checkpointLabel(p, d.account.currency)}</p>)}
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {plan?.checksFailed && <p role="alert" className="mt-2 text-sm text-warning-strong">No se pudo comprobar la evolución del coste.</p>}
      </Caja>

      {canEdit && !simulada ? (
        <Fold title="Otras mejoras posibles" summary="Oportunidades que Brain detecta en esta cuenta. No son tareas." initiallyOpen={hasPeriod(sp)}>
          <Suspense fallback={<p className="text-sm text-muted-foreground" aria-busy="true">Buscando mejoras en los datos de la cuenta.</p>}>
            <Oportunidades tenantId={t} d={d} query={sp} />
          </Suspense>
        </Fold>
      ) : (
        <p className="text-sm text-muted-foreground">Las mejoras que detecta Brain solo salen en cuentas reales y con permiso de edición.</p>
      )}
    </Pantalla>
  );
}
