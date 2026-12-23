import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { CrumbLabel } from '@/components/app-shell/crumb-label';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { datosHref } from '@/lib/ads/datos';
import { hallazgoView } from '@/lib/ads/diagnosis-views';
import { latestGoal } from '@/lib/ads/findings-store';
import { day } from '@/lib/ads/format';
import { SAFETY_NOTE } from '@/lib/ads/glossary';
import { reglasEnLinea } from '@/lib/ads/reglas-cliente';
import { reviewInbox } from '@/lib/ads/review-requests';
import { addDays } from '@/lib/ads/rules';
import { direccionesDe } from '@/lib/ads/tarea-contexto';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { deCuenta, tablero as haceTablero, type Bandeja, type Tarea } from '@/lib/ads/tareas-v2';
import type { FindingView } from '@/lib/ads/views';
import { AccountIdCopy } from '../../account-id-copy';
import { FindingCard } from '../../finding-card';
import { Fold } from '../../fold';
import { abrirDe } from '../../_mi-dia/abrir';
import { CabeceraQueHacer, ListaYPanel } from '../../_tarea/marco';
import { PanelTarea } from '../../_tarea/panel';
import { TareaAviso } from '../../_ui/tarea-respuestas';
import { Aviso, boton, Pantalla, Titulo } from '../../_ui/v2';
import { OpenFoldOnHash } from '../../cuentas/[accountId]/account-actions';
import { Diagnostico } from './diagnostico';

export const dynamic = 'force-dynamic';

const aislada = <T,>(que: string, p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    console.error(`[ads] Tarea: ${que}`, e instanceof Error ? e.message : e);
    return null;
  });

// Google Ads v2 · Tarea (ESPECIFICACION 5.2). La dirección lleva el id de uno de sus avisos; si la tarea agrupa más, se responde
// a todos. También sirve para un diagnóstico en pruebas (id de ads_diagnoses), que no es una tarea. Sin llamadas a Google.
export default async function AdsTareaPage({ params }: { params: Promise<{ findingId: string }> }) {
  const user = await requirePagePermission('view');
  const { findingId } = await params;
  const [view, canEdit, isAdmin] = await Promise.all([hallazgoView(user.tenantId, findingId, user.id), checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  if (!view) notFound();
  const { finding: f, diagnosis: d, meta, account } = view;

  const enGoogle = view.links.length > 0 && (
    <Fold title="En Google Ads" summary="Enlaces para mirar, con el número de cuenta">
      <p className="mb-3 text-sm text-muted-foreground">{SAFETY_NOTE} Google puede abrir la última cuenta que usaste: comprueba el número arriba.</p>
      {account && <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">Número de esta cuenta: <AccountIdCopy label={account.customerIdLabel} /></p>}
      <ul className="flex flex-wrap gap-2">
        {view.links.map((l) => (
          <li key={l.url} className="min-w-0 max-w-full">
            <a href={l.url} target="_blank" rel="noreferrer" className={boton('borde', 'max-w-full whitespace-normal py-2 text-left')}>
              <ExternalLink className="size-4 shrink-0" aria-hidden /> {l.label}
            </a>
          </li>
        ))}
      </ul>
    </Fold>
  );

  // Diagnóstico en pruebas: no hay aviso ni tarea detrás.
  if (!f) {
    return (
      <Pantalla>
        <CrumbLabel label={d?.title ?? 'Hallazgo'} />
        <Titulo contexto={account ? `${account.name} · ${account.customerIdLabel}${meta ? ` · diagnóstico del ${day(meta.asOf, { year: true })}` : ''}` : undefined} acciones={<Link href="/dashboard/ads/hallazgos" className={boton('borde')}>Volver al diagnóstico</Link>}>
          {d?.title ?? 'Hallazgo'}
        </Titulo>
        {account?.simulated && <Aviso titulo="SIMULADO.">Cuenta y cifras inventadas.</Aviso>}
        {meta?.shadow && (
          <Aviso titulo="En pruebas.">
            {meta.wouldAlert ? 'Habría salido como «Caída de leads», pero no se ha avisado a nadie.' : 'No habría avisado: se guarda para ver qué ha mirado el diagnóstico.'} Puntúalo abajo para decidir cuándo encenderlo.
          </Aviso>
        )}
        <Diagnostico view={view} canEdit={canEdit} />
        {account && meta && <Link href={datosHref(account.id, { from: addDays(meta.asOf, -13), to: meta.asOf })} className={boton('secundario', 'self-start')}>Ver estos datos</Link>}
        {enGoogle}
      </Pantalla>
    );
  }

  const { tablero, view: hoy, full } = await cargaTablero(user.tenantId);
  const { tarea: t, bandeja } = tareaDelAviso(tablero, f, full.accounts);
  const unaCuenta = t.accountIds.length === 1 ? t.accountIds[0] : null;
  const cuenta = unaCuenta ? full.accounts.find((a) => a.id === unaCuenta) : undefined;
  const clientes = new Set(t.accountIds.map((id) => full.accounts.find((a) => a.id === id)?.clientId ?? null));
  const clientId = clientes.size === 1 ? [...clientes][0] : null;
  const [goal, direcciones, requests] = await Promise.all([
    clientId ? aislada('reglas del cliente', latestGoal(user.tenantId, clientId)) : null,
    aislada('dirección de la página', direccionesDe(user.tenantId, t.avisoIds)),
    canEdit ? aislada('peticiones de ayuda', reviewInbox(user, false)) : []
  ]);
  // Los avisos de la tarea tal como están ahora (abiertos o ya respondidos).
  const vivos = new Map<string, FindingView>([...hoy.urgent, ...hoy.overdue, ...hoy.decide.decisions, ...hoy.decide.fyi, ...hoy.decide.below, ...hoy.lots, ...hoy.waiting, ...hoy.following, ...hoy.technical].map((x) => [x.id, x]));
  const otros = t.avisoIds.filter((id) => id !== f.id).map((id) => vivos.get(id)).filter((x): x is FindingView => Boolean(x));
  const pedida = (requests ?? []).find((r) => !r.closed && r.kind === 'hallazgo' && t.avisoIds.includes(r.source));
  const lista = (b: Bandeja) => (unaCuenta ? deCuenta(tablero[b], unaCuenta) : tablero[b]);
  const [hacer, duda, espera] = [lista('hacer'), lista('duda'), lista('espera')];

  return (
    <Pantalla>
      <CrumbLabel label={t.titulo} />
      {/* Quien llega con #avisos (historial, preparar un cambio) lo encuentra abierto. */}
      <OpenFoldOnHash accountId={unaCuenta ?? ''} vista="estado" />
      <CabeceraQueHacer
        contexto={
          <>
            {unaCuenta ? <Link href={`/dashboard/ads/cuentas/${unaCuenta}`} className="font-medium text-foreground hover:underline">{t.ambito}</Link> : t.ambito}
            {cuenta && ` · ${cuenta.customerIdLabel}`}
            {clientId && ` · reglas del cliente: ${reglasEnLinea(goal?.rules)}`}
          </>
        }
        base={unaCuenta ? `/dashboard/ads/cuentas/${unaCuenta}/tareas` : '/dashboard/ads'}
        hacer={hacer.length}
        espera={espera.length}
      />
      {t.simulada && <Aviso titulo="SIMULADO.">Cuenta y cifras inventadas; nada de esto es real.</Aviso>}
      <TareaAviso />
      <ListaYPanel hacer={hacer} duda={duda} activa={t.id} sinAmbito={Boolean(unaCuenta)}>
        <PanelTarea t={t} avisos={[f, ...otros]} abrir={abrirDe(t, direcciones ?? {}, cuenta?.customerId)} marcaGoogle={t.avisoIds.some((id) => direcciones?.[id]?.marcaGoogle)} canEdit={canEdit} isAdmin={isAdmin} ayudaPedida={pedida ? { desde: pedida.created } : null} />
      </ListaYPanel>

      {bandeja === 'cambios' && <p className="text-sm text-muted-foreground">Este aviso se revisa en <Link href="/dashboard/ads/cambios" className="font-medium text-brand underline underline-offset-2">Cambios por revisar</Link>.</p>}
      {d && (
        <Fold title="El diagnóstico completo" summary={`${plural2(d.causes.length)} · ${d.coverage.checked} de ${d.coverage.total} comprobaciones hechas`}>
          <Diagnostico view={view} canEdit={canEdit} />
        </Fold>
      )}
      <Fold id="avisos" initiallyOpen={otros.length > 0} title={otros.length ? `Los ${otros.length + 1} avisos, uno a uno` : 'El aviso con su historial'} summary="Datos, respuestas anteriores, preparar un cambio y preguntar a la IA">
        <div className="space-y-3">
          <FindingCard f={f} canEdit={canEdit} guideOpen />
          {otros.map((x) => <FindingCard key={x.id} f={x} canEdit={canEdit} compact />)}
        </div>
      </Fold>
      {enGoogle}
    </Pantalla>
  );
}

const plural2 = (n: number) => (n === 0 ? 'Sin causa clara' : n === 1 ? '1 causa posible' : `${n} causas posibles`);

/** La tarea a la que pertenece un aviso. Un aviso cerrado ya no está en el tablero: se pinta solo, con las mismas reglas. */
function tareaDelAviso(t: Record<Bandeja, Tarea[]>, f: FindingView, cuentas: Parameters<typeof haceTablero>[1]): { tarea: Tarea; bandeja: Bandeja } {
  const busca = (x: Record<Bandeja, Tarea[]>) => {
    for (const b of Object.keys(x) as Bandeja[]) {
      const tarea = x[b].find((y) => y.avisoIds.includes(f.id));
      if (tarea) return { tarea, bandeja: b };
    }
    return null;
  };
  const suelta = { urgent: [f], overdue: [], decide: { decisions: [], fyi: [], below: [] }, waiting: [], following: [], technical: [], lots: [] };
  return busca(t) ?? busca(haceTablero(suelta, cuentas))!;
}
