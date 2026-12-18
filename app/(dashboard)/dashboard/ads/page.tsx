import { exceptions } from '@/lib/ads/pilot-supervision';
import { reviewQueue } from '@/lib/ads/pilot-reviews';
import { attentionReason } from '@/lib/ads/pilot-priority';
import Link from 'next/link';
import { Activity, CircleDashed, Megaphone, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, PageContainer } from '@/components/ui/page';
import { PageHeader } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { hoyScreenData } from '@/lib/ads/views';
import { healthSummary } from '@/lib/ads/cartera-rules';
import { shadowBadge } from '@/lib/ads/diagnosis-views';
import { HACER_BANDS, hoyTabCounts, mineLots, routedTo, technicalAccountCount, TODAY_BAND_LABEL, todayCounts, todayHeadline, type TodayBand } from '@/lib/ads/hoy-cartera';
import { routingContext } from '@/lib/ads/avisos';
import { respondedToday } from '@/lib/ads/findings-store';
import { money } from '@/lib/ads/format';
import type { FindingView } from '@/lib/ads/views';
import { GLOSSARY, SAFETY_NOTE } from '@/lib/ads/glossary';
import { hoyHref, HOY_VISTAS, parseVista, visibleVistas } from '@/lib/ads/vistas';
import { canApproveAdsTasks, filterTodayView, myFindingIds, tasksTodayView } from '@/lib/ads/avisos-views';
import { ViewTabs } from './view-tabs';
import { MovedNotice } from './moved-notice';
import { ActividadView, EsperaView, HacerView, TecnicoView, type CardCtx } from './hoy-views';
import { HoyFranja } from './hoy-franja';
import { BandejaAvance, type BandejaItem } from './bandeja-index';
import { FlashScope } from '@/components/ui/flash';
import { approvedUnappliedLots, mergeLotApply, parsePilotPage, pilotHref, pilotLabel, withPilotBands, type LotApply } from '@/lib/ads/pilot-inbox';
import { loadPilot, type PilotResult } from './_piloto/pilot-data';
import { LoadError, PilotInbox } from './_piloto/pilot-inbox';
import { reviewInbox } from '@/lib/ads/review-requests';
import { RequestInbox } from './_piloto/request-inbox';

export const dynamic = 'force-dynamic';

// Google Ads · Hoy (paso 2; diseño §6-7 e investigación 7.2-7.3; U6 del 29 nov; piloto PA-PRES-01 del 1 dic 2026). Arriba,
// la franja de hoy con el lenguaje del panel de la cuenta (4 dic 2026, hoy-franja.tsx): el titular (qué es urgente), lo
// pendiente aparte y cuatro tarjetas («Por hacer», «Salud de la cartera», «Últimos 7 días» y «Datos al día», con la
// cobertura); debajo cuatro vistas con `?vista=`, cada una con su pregunta (lib/ads/vistas.ts): «Por hacer» (por
// defecto: Urgente → Vencido → Por decidir → Tareas → Lotes), «En espera», «Actividad» y «Técnico» (solo administración).
// «Solo lo mío» (`mio=1`) viaja con todas las pestañas. Hoy no lleva selector de fechas: es una bandeja, no un periodo.
// Sin llamadas a Google.
export default async function AdsHomePage({ searchParams }: { searchParams?: Promise<{ mio?: string; vista?: string; detalle?: string; pa?: string; pv?: string }> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  // Franja de hoy (4 dic 2026): la salud de la cartera y las cifras de los últimos 7 días cerrados (la misma consulta
  // agrupada que la Cartera) se piden EN PARALELO con la bandeja y cada una aislada: si fallan, su tarjeta lo dice y el
  // resto de la página sigue. Desde el 10 dic las tres comparten las lecturas comunes (`hoyScreenData`: ajustes, cobertura,
  // cuentas, hallazgos y pasadas de las reglas se leen una vez, no tres).
  const [{ full, portfolio, week }, isAdmin, canEdit] = await Promise.all([
    hoyScreenData(user.tenantId),
    checkPermission('admin').then((r) => r.ok),
    checkPermission('edit').then((r) => r.ok)
  ]);
  const vista = parseVista(HOY_VISTAS, sp.vista, { isAdmin });
  // --- Avisos y tareas (29 nov 2026): filtro «lo mío» (los hallazgos cuyo aviso te toca) y «Tareas por aprobar».
  const mio = sp.mio === '1';
  const detalle = sp.detalle === '1';
  const mine = mio ? await myFindingIds(user.tenantId, user.id) : null;
  const view = mine ? filterTodayView(full, mine.ids) : full;
  // Las tareas se piden en todas las vistas (es una consulta pequeña): el titular y el recuento de «Por hacer» tienen que
  // decir lo mismo en las cuatro (CA2). Decisión del ejecutor, a reevaluar por Fable (el diseño las pedía solo en «Por hacer»).
  // Paso 6: diagnóstico de caídas en sombra (lo que habría avisado y lo que te falta puntuar). Desde el 10 dic va en
  // paralelo con las tareas (antes, detrás).
  const [allProposals, canApprove, diag] = await Promise.all([
    tasksTodayView(user.tenantId),
    canEdit ? canApproveAdsTasks(user) : Promise.resolve(false),
    shadowBadge(user.tenantId, user.id).catch(() => null)
  ]);
  // --- fin Avisos y tareas
  const { coverage, accounts, changes } = view;
  const ready = coverage.configured && coverage.syncEnabled && accounts.length > 0;
  // ADS-17-HOY: lo del piloto de Ads (tarjetas y pendiente de verificar de Mi cabina, solo de Ads y solo para quien lo
  // decide) y los lotes con negativas aprobadas sin aplicar. Cada lectura aislada: si falla, se registra (sin detalle al
  // navegador) y Hoy lo dice con «Reintentar», nunca como un cero (revisión del 17 dic). Las tarjetas se paginan (`pa`,
  // `pv`): los recuentos son del total y ninguna acción queda fuera de alcance.
  const pa = parsePilotPage(sp.pa);
  const pv = parsePilotPage(sp.pv);
  const hidden: PilotResult = { kind: 'hidden' };
  type LotsResult = { ok: true; rows: LotApply[] } | { ok: false };
  const noLots: LotsResult = { ok: true, rows: [] };
  const [pilotRes, lotsRes] = await Promise.all([
    ready
      ? loadPilot(user, { isAdmin, canEdit, mine: Boolean(mine), proposalsActionable: canApprove, pa, pv }).catch((e): PilotResult => {
          console.error('[ads] Hoy: piloto', e instanceof Error ? e.message : e);
          return canEdit ? { kind: 'error' } : hidden;
        })
      : Promise.resolve(hidden),
    // ADS-17-MIO: también con «Solo lo mío» (si puede editar); abajo se filtra a sus cuentas.
    ready && (!mine || canEdit)
      ? approvedUnappliedLots(user.tenantId).then(
          (rows): LotsResult => ({ ok: true, rows }),
          (e): LotsResult => {
            console.error('[ads] Hoy: lotes por aplicar', e instanceof Error ? e.message : e);
            return { ok: false };
          }
        )
      : Promise.resolve(noLots)
  ]);
  const pilot = pilotRes.kind === 'ok' ? pilotRes.data : null;
  const pilotError = pilotRes.kind === 'error';
  // ADS-17-MIO: con «Solo lo mío», loadPilot solo devuelve datos (sin «sin piloto») a quien pilota Ads.
  const isPilotMine = Boolean(mine) && pilot !== null && !pilot.unassigned;
  let lotRows: LotApply[] = lotsRes.ok ? lotsRes.rows : [];
  let lotsFailed = !lotsRes.ok;
  if (mine && lotRows.length) {
    let mineAccounts = new Set<string>();
    if (!isPilotMine && canEdit && mine.target) {
      try {
        const rctx = await routingContext(user.tenantId);
        const clientOf = new Map(full.accounts.map((a) => [a.id, a.clientId]));
        const hits = await Promise.all(lotRows.map(async (r) => (routedTo(await rctx.resolve({ kind: 'lote_terminos', clientId: clientOf.get(r.accountId) ?? null }), mine.target) ? r.accountId : null)));
        mineAccounts = new Set(hits.filter((x): x is string => x !== null));
      } catch (e) {
        console.error('[ads] Hoy: reparto de lotes por aplicar', e instanceof Error ? e.message : e);
        lotsFailed = true;
      }
    }
    lotRows = lotsFailed ? [] : mineLots(lotRows, { canEdit, isPilot: isPilotMine, mineAccounts });
  }
  const lotsError = lotsFailed;
  const reviews=ready && pilot && (!mine || isPilotMine)
    ? await reviewQueue(user.tenantId,accounts.filter(a=>a.tracked).map(a=>a.id)).catch(()=>null)
    : {due:[],pending:[]};
  const due=reviews?.due??[], pending=reviews?.pending??[];
  const requests = canEdit || isAdmin ? await reviewInbox(user,isAdmin&&!mine).catch(()=>null) : [];
  const requestCount = isAdmin ? requests?.filter(r=>!r.closed).length ?? 0 : 0;
  const incomplete = !requests || pilotError || lotsError || !reviews;
  // Sin duplicar: las propuestas que el piloto decide como tarjeta salen solo en su tarjeta (todas las páginas son
  // alcanzables, así que se quitan todas).
  const proposals = pilot?.moved.size ? allProposals.filter((p) => !pilot.moved.has(p.id)) : allProposals;
  const lotApply = mergeLotApply(lotRows, view.lots.map((f) => f.accountId));
  const pilotTotal = pilot?.counts.total ?? 0;
  const extraLots = lotApply?.extra.length ?? 0;
  // B1 (Fable, tanda 4): con «Solo lo mío» las tareas por aprobar (que son de todos) no cuentan ni se pintan.
  const counts = todayCounts(view, mine ? 0 : proposals.length);
  counts.vencido+=due.length;
  counts.seguimiento+=pending.length;
  // Un solo recuento para titular, pestaña, franja y «Ir a»: lo del piloto y los lotes por aplicar son pendiente (nunca
  // «nada pendiente» en verde) y una lectura fallida no da verde.
  const headline = todayHeadline(counts, {
    checked: coverage.checked,
    total: coverage.total,
    evaluated: Boolean(view.evaluatedAt),
    mine: Boolean(mine),
    blindRules: view.unchecked.accounts,
    canApprove,
    reviews:due.length,
    extraPending: pilotTotal + extraLots + requestCount,
    incomplete
  });
  const technicalAccounts = technicalAccountCount(view.technical);
  const baseTabs = hoyTabCounts(counts, { mine: Boolean(mine), technical: technicalAccounts });
  // «Por hacer» cuenta también lo del piloto y los lotes que solo esperan aplicarse (lo mismo que pinta la vista).
  const tabCounts = { ...baseTabs, hacer: baseTabs.hacer + pilotTotal + extraLots + requestCount };
  const ctx: CardCtx = { canEdit, proposed: mine ? [] : proposals.map((p) => p.findingId), mio, detalle };
  // «Ir a» (I1): solo en «Por hacer» y con dos bandas o más de esa vista. El piloto va en la banda «tareas».
  const jump = withPilotBands(
    headline.bands.filter((b) => (HACER_BANDS as readonly string[]).includes(b.band)),
    pilot?.counts ?? null,
    extraLots,
    { pilot: pilotError, lots: lotsError }
  );
  const retryHref = pilotHref({ mio, detalle, pa, pv });
  // «Pendiente aparte»: lo que no es de esta vista pero no puede quedar escondido (M4: el diagnóstico sale también con
  // caídas ya puntuadas, durante la sombra).
  const showDiag = Boolean(diag && (diag.pending > 0 || diag.wouldAlert > 0));
  const readOnly = !canEdit && tabCounts.hacer > 0;
  // E5: «Por hacer» como bandeja (lista a la izquierda en pantalla ancha, las tarjetas de siempre a la derecha).
  const bandeja = ready && vista === 'hacer' && tabCounts.hacer > 0;
  // Revisor E5: el avance es del equipo, así que con «Solo lo mío» no se enseña; si la consulta falla, se registra y no se pinta.
  const reviewedToday =
    bandeja && !mine
      ? await respondedToday(user.tenantId).catch((e) => {
          console.error('[ads] Hoy: revisados hoy', e);
          return null;
        })
      : null;
  const row = (band: TodayBand) => (f: FindingView): BandejaItem => ({
    id: f.id,
    title: f.title,
    meta: [f.accountName, f.exposure !== null && !f.uncheckedSince ? `${money(f.exposure, f.currency)}/día en riesgo` : attentionReason(f), f.daysOpen === 0 ? 'hoy' : `${f.daysOpen} d`].filter(Boolean).join(' · '),
    severity: f.severity,
    band,
    bandLabel: TODAY_BAND_LABEL[band]
  });
  const reviewAccounts=new Set(due.map(r=>r.accountId)).size;
  const bandejaItems: BandejaItem[] = bandeja
    ? [
        ...view.urgent.map(row('urgente')),
        ...view.overdue.map(row('vencido')),
        ...(due.length?[{id:'revision-resultados',title:due.length===1?'Un resultado por revisar':`${due.length} resultados por revisar`,meta:reviewAccounts===1?due[0].account:`${reviewAccounts} cuentas`,severity:'media',band:'vencido',bandLabel:'Revisar',anchor:'revision-resultados'}]:[]),
        ...[...view.decide.decisions, ...view.decide.fyi, ...view.decide.below].map(row('por_decidir')),
        ...(pilotTotal ? [{ id: 'piloto', title: `Piloto: ${pilotLabel(pilot!.counts)}`, meta: '', severity: 'media', band: 'tareas', bandLabel: TODAY_BAND_LABEL.tareas, anchor: 'tareas' }] : []),
        ...(proposals.length && !mine ? [{ id: 'tareas', title: `${proposals.length} tarea${proposals.length === 1 ? '' : 's'} por aprobar`, meta: '', severity: 'media', band: 'tareas', bandLabel: TODAY_BAND_LABEL.tareas, anchor: 'tareas' }] : []),
        ...(view.lots.length + extraLots
          ? [{ id: 'lotes', title: `${view.lots.length + extraLots} lote${view.lots.length + extraLots === 1 ? '' : 's'} de términos`, meta: [...view.lots.map((f) => f.accountName), ...(lotApply?.extra ?? []).map((a) => a.accountName)].filter(Boolean).slice(0, 3).join(' · '), severity: 'baja', band: 'lotes', bandLabel: TODAY_BAND_LABEL.lotes, anchor: 'lotes' }]
          : [])
      ]
    : [];
  // El piloto va dentro de la banda «tareas»: tarjetas y verificaciones, o solo la línea para asignarlo (administración).
  // Si la lectura falló, el aviso con «Reintentar» en el mismo sitio (solo a quien lo decidiría: lo filtra loadPilot).
  const pilotNode = pilotError ? (
    <LoadError what="lo del piloto de Google Ads" retryHref={retryHref} testId="ads-piloto-error" />
  ) : pilot && (pilotTotal > 0 || pilot.unassigned) ? (
    <PilotInbox cards={pilot.cards} verifications={pilot.verifications} counts={pilot.counts} unassigned={pilot.unassigned} isAdmin={isAdmin} pages={pilot.pages} nav={{ mio, detalle }} />
  ) : undefined;
  const lotsNotice = lotsError ? <LoadError what="los lotes con negativas aprobadas sin aplicar" retryHref={retryHref} testId="ads-lotes-error" /> : undefined;
  const supervision=isAdmin&&!mio ? portfolio ? exceptions([
    ...view.urgent,...view.overdue,...view.decide.decisions,...view.decide.below,...view.lots,...view.following,...view.waiting
  ],portfolio.rows) : null : undefined;
  const tabs = visibleVistas(HOY_VISTAS, isAdmin).map((v) => ({
    key: v.key,
    label: v.label,
    href: hoyHref(v.key, { mio, detalle }),
    // Con una lectura fallida y nada más, «Por hacer» no enseña un 0 que no se sabe.
    count: v.key === 'hacer' ? (incomplete && tabCounts.hacer === 0 ? null : tabCounts.hacer) : v.key === 'espera' ? (reviews && !pilotError ? tabCounts.espera:null) : v.key === 'tecnico' ? tabCounts.tecnico : null,
    note:v.key==='actividad' && supervision?.length ? `${supervision.length} por supervisar`:null,
    warn: (v.key==='actividad' && Boolean(supervision?.length)) || (v.key === 'hacer' && (counts.urgente > 0 || incomplete)) || (v.key === 'tecnico' && tabCounts.tecnico > 0)
  }));

  const actions = (
    <Button asChild variant={mio ? 'default' : 'outline'} size="sm">
      <Link href={hoyHref(vista, { mio: !mio, detalle })} aria-pressed={mio}>
        <UserRound aria-hidden /> {mio ? 'Viendo lo mío · ver todo' : 'Solo lo mío'}
      </Link>
    </Button>
  );

  return (
    <PageContainer className="space-y-5">
      <PageHeader icon={Megaphone} title="Google Ads · Hoy" actions={actions} />

      {coverage.mode === 'sim' && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cuentas y cifras inventadas; no generan avisos.
        </div>
      )}

      {!ready && (canEdit||isAdmin) && <RequestInbox rows={requests} admin={isAdmin}/>}

      {!coverage.configured ? (
        <EmptyState
          icon={Megaphone}
          title="Google Ads aún no está conectado"
          description={isAdmin ? 'Conecta con Google, elige las cuentas y activa la descarga.' : 'Un administrador tiene que conectar la cuenta de la agencia (Google Ads → Ajustes).'}
          action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes/conexion">Conectar con Google</Link></Button> : undefined}
        />
      ) : (
        <>
          {/* U6: en treinta segundos. El titular y, con el lenguaje del panel de la cuenta, cuatro tarjetas. Sale en las cuatro vistas. */}
          {coverage.syncEnabled && (
            <HoyFranja
              headline={headline}
              hacer={tabCounts.hacer}
              bands={jump}
              view={view}
              coverage={coverage}
              hasAccounts={accounts.length > 0}
              isAdmin={isAdmin}
              mio={mio}
              detalle={detalle}
              technicalAccounts={technicalAccounts}
              diag={diag}
              showDiag={showDiag}
              readOnly={readOnly}
              health={portfolio ? healthSummary(portfolio.rows) : null}
              week={week}
            />
          )}

          {!coverage.syncEnabled && (
            <EmptyState icon={Activity} title="La descarga está apagada" description="Mientras esté apagada no se comprueba ninguna cuenta." action={isAdmin ? <Button asChild><Link href="/dashboard/ads/ajustes">Activar la descarga</Link></Button> : undefined} />
          )}

          {coverage.syncEnabled && !accounts.length && (
            <EmptyState icon={CircleDashed} title="Aún no hay cuentas" description="La primera descarga tarda unos minutos." action={isAdmin ? <Button asChild variant="outline"><Link href="/dashboard/ads/ajustes/conexion">Revisar la conexión</Link></Button> : undefined} />
          )}

          {/* --- Avisos y tareas (29 nov 2026) --- */}
          {mine && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-brand-soft px-4 py-3 text-sm">
              <span>
                <strong>Solo lo tuyo{mine.name ? ` (${mine.name})` : ''}:</strong>{' '}
                {mine.target ? `${mine.ids.size} hallazgo${mine.ids.size === 1 ? '' : 's'} cuyo aviso te toca.` : 'sin ficha de equipo enlazada, no te toca ningún aviso. Pídela en Operaciones → Equipo.'}
              </span>
            </div>
          )}
          {/* --- fin Avisos y tareas --- */}

          {ready && (
            <div className="space-y-2">
              <ViewTabs tabs={tabs} active={vista} label="Vistas de Hoy" />
              {(canEdit||isAdmin) && vista==='hacer' && <RequestInbox rows={requests} admin={isAdmin}/>}
            </div>
          )}
          {/* I5: tras responder, «Ver» y «Deshacer» aunque la tarjeta se haya ido a «En espera». Hijo directo del
              contenedor de la página (no dentro del bloque de pestañas): un elemento sticky solo se pega mientras su
              contenedor está en pantalla (segunda vuelta del auditor UX, S1). */}
          {ready && !reviews && <LoadError what="los resultados de Ads" retryHref={hoyHref(vista,{mio,detalle})} testId="ads-revisiones-error" />}
          {ready && <MovedNotice key={vista} esperaHref={hoyHref('espera', { mio, detalle })} />}

          {ready && vista === 'hacer' && (
            <FlashScope>
              {bandeja ? (
                // Una sola lista (Enric, 12 dic): la tira de avance encima y las bandas de siempre debajo.
                <div className="space-y-5">
                  <BandejaAvance items={bandejaItems} reviewedToday={reviewedToday} remaining={tabCounts.hacer} />
                  <HacerView due={due} view={view} decideTotal={counts.por_decidir} proposals={proposals} canApprove={canApprove} mine={Boolean(mine)} total={tabCounts.hacer} waiting={tabCounts.espera} ctx={ctx} pilot={pilotNode} lotApply={lotApply} lotsNotice={lotsNotice} incomplete={incomplete} />
                </div>
              ) : (
                <HacerView due={due} view={view} decideTotal={counts.por_decidir} proposals={proposals} canApprove={canApprove} mine={Boolean(mine)} total={tabCounts.hacer} waiting={tabCounts.espera} ctx={ctx} pilot={pilotNode} lotApply={lotApply} lotsNotice={lotsNotice} incomplete={incomplete} />
              )}
            </FlashScope>
          )}
          {ready && vista === 'espera' && <EsperaView incomplete={!reviews||pilotError} pending={pending} waiting={view.waiting} following={view.following} ctx={ctx} />}
          {ready && vista === 'actividad' && <ActividadView supervision={supervision} changes={changes} diag={diag} mio={mio} />}
          {ready && vista === 'tecnico' && isAdmin && <TecnicoView coverage={coverage} technical={view.technical} ctx={ctx} />}

          {/* 5C (U19): las palabras de esta pantalla, una para cada cosa. P13: la nota de seguridad, primera línea. */}
          <details className="rounded-xl border bg-card p-4 text-sm shadow-xs">
            <summary className="cursor-pointer font-semibold">Palabras de esta pantalla</summary>
            <p className="mt-3 text-muted-foreground">{SAFETY_NOTE}</p>
            <dl className="mt-3 grid gap-x-4 gap-y-2 sm:grid-cols-[max-content_1fr]">
              {GLOSSARY.map((g) => (
                <div key={g.term} className="contents">
                  <dt className="font-medium">{g.term}</dt>
                  <dd className="text-muted-foreground">{g.meaning}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </PageContainer>
  );
}
