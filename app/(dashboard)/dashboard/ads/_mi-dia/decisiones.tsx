import 'server-only';
// Google Ads v2 · Mi día · «Por aprobar y revisar»: lo que la pantalla anterior ofrecía y el diseño nuevo no dibuja (tareas de
// ClickUp por aprobar, piloto, lotes aprobados sin aplicar, revisiones pedidas, resultados por medir, supervisión y
// diagnóstico). Va plegado al final, con su recuento. Cada lectura va aislada: un fallo se dice, nunca sale como un cero.
import { canApproveAdsTasks, tasksTodayView } from '@/lib/ads/avisos-views';
import { shadowBadge } from '@/lib/ads/diagnosis-views';
import { mineLots, routedTo } from '@/lib/ads/hoy-cartera';
import { routingContext } from '@/lib/ads/avisos';
import { plural } from '@/lib/ads/format';
import { GLOSSARY, SAFETY_NOTE } from '@/lib/ads/glossary';
import { approvedUnappliedLots, mergeLotApply, parsePilotPage, pilotHref, type LotApply } from '@/lib/ads/pilot-inbox';
import { reviewQueue } from '@/lib/ads/pilot-reviews';
import { exceptions } from '@/lib/ads/pilot-supervision';
import { reviewInbox } from '@/lib/ads/review-requests';
import type { cargaTablero } from '@/lib/ads/tareas-datos';
import { Fold } from '../fold';
import { ActividadView, EsperaView, HacerView } from '../hoy-views';
import { loadPilot, type PilotResult } from '../_piloto/pilot-data';
import { LoadError, PilotInbox } from '../_piloto/pilot-inbox';
import { RequestInbox } from '../_piloto/request-inbox';

type Carga = Awaited<ReturnType<typeof cargaTablero>>;
type Persona = { id: number; tenantId: string; name: string | null; email: string };
type Opciones = { isAdmin: boolean; canEdit: boolean; mio: boolean; pa?: string; pv?: string };

const aislada = <T,>(que: string, p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    console.error(`[ads] Mi día: ${que}`, e instanceof Error ? e.message : e);
    return null;
  });

export async function cargaDecisiones(user: Parameters<typeof canApproveAdsTasks>[0] & Persona, c: Carga, o: Opciones) {
  const { full, view, mine, portfolio } = c;
  const pa = parsePilotPage(o.pa), pv = parsePilotPage(o.pv);
  const [todas, canApprove, diag, requests, lotes] = await Promise.all([
    aislada('tareas por aprobar', tasksTodayView(user.tenantId)),
    o.canEdit ? canApproveAdsTasks(user) : false,
    aislada('diagnóstico', shadowBadge(user.tenantId, user.id)),
    o.canEdit || o.isAdmin ? aislada('revisiones', reviewInbox(user, o.isAdmin && !mine)) : [],
    !mine || o.canEdit ? aislada('lotes por aplicar', approvedUnappliedLots(user.tenantId)) : []
  ]);
  const pilotRes: PilotResult = (await aislada('piloto', loadPilot(user, { isAdmin: o.isAdmin, canEdit: o.canEdit, mine: Boolean(mine), proposalsActionable: canApprove, pa, pv }))) ?? (o.canEdit ? { kind: 'error' } : { kind: 'hidden' });
  const pilot = pilotRes.kind === 'ok' ? pilotRes.data : null;
  const esPiloto = Boolean(mine) && pilot !== null && !pilot.unassigned;
  let lotRows: LotApply[] | null = lotes;
  if (mine && lotRows?.length) {
    let cuentas: Set<string> | null = new Set<string>();
    if (!esPiloto && mine.target) {
      const filas = lotRows;
      cuentas = await aislada('reparto de lotes', (async () => {
        const rctx = await routingContext(user.tenantId);
        const cliente = new Map(full.accounts.map((a) => [a.id, a.clientId]));
        const hits = await Promise.all(filas.map(async (r) => (routedTo(await rctx.resolve({ kind: 'lote_terminos', clientId: cliente.get(r.accountId) ?? null }), mine.target) ? r.accountId : null)));
        return new Set(hits.filter((x): x is string => x !== null));
      })());
    }
    lotRows = cuentas && mineLots(lotRows, { canEdit: o.canEdit, isPilot: esPiloto, mineAccounts: cuentas });
  }
  const reviews = pilot && (!mine || esPiloto) ? await aislada('resultados', reviewQueue(user.tenantId, full.accounts.filter((a) => a.tracked).map((a) => a.id))) : { due: [], pending: [] };
  const proposals = mine ? [] : (todas ?? []).filter((p) => !pilot?.moved.has(p.id));
  const supervision = o.isAdmin && !o.mio && portfolio ? exceptions([...view.urgent, ...view.overdue, ...view.decide.decisions, ...view.decide.below, ...view.lots, ...view.following, ...view.waiting], portfolio.rows) : undefined;
  return {
    canApprove, diag, requests, lotRows, pilot, pilotError: pilotRes.kind === 'error', reviews, proposals, supervision, pa, pv,
    fallos: [!todas && 'las tareas por aprobar', !requests && 'las revisiones', !lotRows && 'los lotes por aplicar', !reviews && 'los resultados'].filter((x): x is string => Boolean(x))
  };
}
export type Decisiones = Awaited<ReturnType<typeof cargaDecisiones>>;

/** ¿Hay algo que espere a una persona, o algo que no se ha podido leer? Decide si se enseña cuando no hay cuentas ni descarga. */
export const hayDecisiones = (d: Decisiones): boolean =>
  Boolean(d.requests?.some((r) => !r.closed) || d.proposals.length || d.pilot?.counts.total || d.lotRows?.length || d.reviews?.due.length || d.fallos.length || d.pilotError);

export function DecisionesPlegadas({ d, c, o }: { d: Decisiones; c: Carga; o: Opciones }) {
  const lotes = mergeLotApply(d.lotRows ?? [], []);
  const abiertas = d.requests?.filter((r) => !r.closed).length ?? 0;
  const due = d.reviews?.due ?? [];
  const piloto = d.pilot?.counts.total ?? 0;
  const pendiente = d.proposals.length + piloto + lotes.extra.length + due.length;
  const ctx = { canEdit: o.canEdit, proposed: d.proposals.map((p) => p.findingId), mio: o.mio, detalle: false };
  const retry = pilotHref({ mio: o.mio, detalle: false, pa: d.pa, pv: d.pv, hash: 'tareas' });
  const resumen = [
    d.proposals.length + piloto > 0 && `${d.proposals.length + piloto} por aprobar`,
    lotes.extra.length > 0 && `${plural(lotes.extra.length, 'lote')} por aplicar`,
    o.isAdmin && abiertas > 0 && `${plural(abiertas, 'petición', 'peticiones')} de ayuda`,
    due.length > 0 && `${plural(due.length, 'resultado')} por revisar`,
    d.supervision?.length && `${d.supervision.length} por supervisar`,
    (d.fallos.length > 0 || d.pilotError) && 'algo no se ha podido cargar'
  ].filter(Boolean).join(' · ');
  const pilotNode = d.pilotError ? (
    <LoadError what="lo del piloto de Google Ads" retryHref={retry} testId="ads-piloto-error" />
  ) : d.pilot && (piloto > 0 || d.pilot.unassigned) ? (
    <PilotInbox cards={d.pilot.cards} verifications={d.pilot.verifications} counts={d.pilot.counts} unassigned={d.pilot.unassigned} isAdmin={o.isAdmin} pages={d.pilot.pages} nav={{ mio: o.mio, detalle: false }} />
  ) : undefined;
  return (
    <>
      <Fold title="Por aprobar y revisar" summary={resumen || 'Nada pendiente'} initiallyOpen={Boolean(o.pa || o.pv)}>
        <div className="space-y-5">
          {d.fallos.length > 0 && <LoadError what={d.fallos.join(', ')} retryHref={retry} testId="ads-decisiones-error" />}
          {(o.canEdit || o.isAdmin) && d.requests && <RequestInbox rows={d.requests} admin={o.isAdmin} />}
          {/* Las piezas de siempre, sin los avisos: esos ya son las tareas de arriba. El ancla #tareas sigue valiendo. */}
          {(pendiente > 0 || pilotNode) && (
            <HacerView due={due} view={{ ...c.view, urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: [] }} decideTotal={0} proposals={d.proposals} canApprove={d.canApprove} mine={o.mio} total={Math.max(1, pendiente)} waiting={0} ctx={ctx} pilot={pilotNode} lotApply={lotes} />
          )}
          {!(d.proposals.length > 0 || pilotNode) && <p id="tareas" className="scroll-mt-24 text-sm text-muted-foreground">No hay tareas de ClickUp por aprobar.</p>}
          {Boolean(d.reviews?.pending.length) && <EsperaView pending={d.reviews!.pending} waiting={[]} following={[]} ctx={ctx} />}
          {(Boolean(d.supervision?.length) || d.diag) && <ActividadView supervision={d.supervision} changes={[]} diag={d.diag} mio={o.mio} />}
        </div>
      </Fold>
      <Fold title="Palabras de esta pantalla" summary="Qué significa cada una">
        <p className="text-sm text-muted-foreground">{SAFETY_NOTE}</p>
        <dl className="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          {GLOSSARY.map((g) => (
            <div key={g.term} className="contents">
              <dt className="font-medium">{g.term}</dt>
              <dd className="text-muted-foreground">{g.meaning}</dd>
            </div>
          ))}
        </dl>
      </Fold>
    </>
  );
}
