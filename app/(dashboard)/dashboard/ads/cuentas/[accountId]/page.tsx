import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageContainer } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { accountDetail } from '@/lib/ads/views';
import { auditView } from '@/lib/ads/audit-views';
import { accountSignalsView, listGoldenCases } from '@/lib/ads/signals';
import { zonedParts } from '@/lib/ads/rules';
import { scriptView } from '@/lib/ads/revision-views';
import { listCloses } from '@/lib/ads/revision-store';
import { reviewTriggers } from '@/lib/ads/revision-rules';
import { PlanChange } from '../../ppc-context';
import { opportunities } from '@/lib/ads/ppc-opportunities';
import { planView, marginView } from '@/lib/ads/plan-views';
import { visibilityView } from '@/lib/ads/share-views';
import { SIM_AGREEMENTS } from '@/lib/ads/sim';
import { day } from '@/lib/ads/format';
import { parseVista, resumenHref, RESUMEN_VISTAS } from '@/lib/ads/vistas';
import { ViewTabs } from '../../view-tabs';
import { OpenFoldOnHash } from './account-actions';
import { EstadoView } from './estado-view';
import { ResumenTop } from './resumen-top';
import { ResumenPanel } from './resumen-panel';
import { resumenPanel } from '@/lib/ads/resumen-panel';
import { datosView } from '@/lib/ads/datos-views';
import { parsePeriod } from '@/lib/ads/datos';
import { hasPeriod, periodQuery, withPeriod, type RawPeriodQuery } from '@/lib/ads/periodo';
import { RevisionView } from './revision-view';

export const dynamic = 'force-dynamic';

const TZ = 'Europe/Madrid';

// Google Ads · Cuenta · Resumen (diseño §2 y §7; U7, U12, U14, U16; piloto PA-PRES-01 del 1 dic 2026). Dos vistas con
// `?vista=` (lib/ads/vistas.ts), cada una con su pregunta y solo sus datos:
//  - «Estado» (por defecto): cifras y acuerdo, hallazgos abiertos, campañas (las reglas van arriba, en «Vigilancia de la cuenta»).
//    Desde el 4 dic lleva en medio el «panel de la cuenta» (resumen-panel.tsx; docs/ads/REFERENCIA-PANEL-2026-12-04.md).
//  - «Revisión»: el guion de 7 puntos el día de la revisión (1-3, 4 auditoría, 5 margen, 6 después del clic, 6 y 7 cierre).
// Volver a la tira única de antes es pintar las dos vistas seguidas (reversible). Las anclas del índice antiguo llevan a su
// vista (OpenFoldOnHash). La cabecera de la cuenta vive en el layout. Sin llamadas a Google.
export default async function AdsAccountPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams?: Promise<{ vista?: string } & RawPeriodQuery> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  // Supervisión F11: un identificador mal formado da «no encontrada», no un error de la consulta (la misma regla que el layout).
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const vista = parseVista(RESUMEN_VISTAS, sp?.vista);
  // Selector de fechas (4 dic 2026): el periodo de la URL manda en la tira de cifras, el gráfico y las tarjetas del panel.
  // Sin periodo en la URL, los últimos 30 días de siempre (y el panel se carga como antes).
  const pq = periodQuery(sp, 30);
  const chosen = hasPeriod(sp);
  const [d, canEdit] = await Promise.all([accountDetail(user.tenantId, accountId), checkPermission('edit').then((r) => r.ok)]);
  if (!d) notFound();
  const now = new Date();
  const today = zonedParts(now, TZ).date;
  const live = d.findings.filter((f) => f.status === 'abierto' || f.status === 'silenciado').length;
  const next = d.row?.nextReview ?? null;
  const overdue = d.row?.reviewOverdue ?? false;
  const tabs = [
    { key: 'estado', label: 'Estado', href: chosen ? withPeriod(resumenHref(accountId, 'estado'), pq) : resumenHref(accountId, 'estado'), count: live },
    { key: 'revision', label: 'Revisión', href: resumenHref(accountId, 'revision'), note: overdue ? (next ? `vencida, tocaba el ${day(next)}` : 'nunca revisada') : next ? `toca el ${day(next)}` : null, warn: overdue }
  ];

  let body: React.ReactNode;
  if (vista === 'estado') {
    // Solo lo de «Estado»: ni margen, ni guion, ni señales (I2). De la auditoría, desde el 4 dic, solo el recuento y sus tres
    // primeros puntos para la tarjeta del panel (dos consultas; la auditoría completa sigue en Revisión).
    // Rediseño E3: la parte de arriba (en pocas palabras, cifras de 30 días, día a día) lee lo mismo que Datos. Si falla,
    // no sale y el resto de la vista sigue (nunca tumba la ficha).
    // Panel de la cuenta (4 dic): las tarjetas bajo el gráfico. Cada lectura va aislada dentro de `resumenPanel`.
    const [visibility, golden, closes, datos, panel, suggestions] = await Promise.all([
      visibilityView(user.tenantId, accountId, now),
      listGoldenCases(user.tenantId, { accountId, limit: 20 }),
      d.goal ? listCloses(user.tenantId, accountId, 3) : Promise.resolve([]),
      datosView(user.tenantId, accountId, { ...pq, comparar: undefined }, now).catch((e) => {
        console.error('[ads] resumen: datos del periodo:', e instanceof Error ? e.message : e);
        return null;
      }),
      resumenPanel(user.tenantId, accountId, now, chosen ? pq : undefined).catch((e) => {
        console.error('[ads] resumen: panel de la cuenta:', e instanceof Error ? e.message : e);
        return null;
      }),
      canEdit && !d.simulatedMode && !d.account.simulated
        ? planView(user.tenantId,accountId,true).catch(()=>null) : null
    ]);
    const plan = `/dashboard/ads/cuentas/${accountId}/planificacion`;
    const measurement = d.row?.measurement==='rota' || suggestions?.checks?.measurementIssue
      ? 'broken' : suggestions?.checks && d.row?.measurement==='sana' ? 'ok' : 'unknown';
    const proposals = opportunities(suggestions?.items ?? [], measurement);
    const ready = proposals.filter(p=>!p.reason).length;
    const renderOpportunity = ({item:i,reason}: (typeof proposals)[number]) => (
      <div key={i.id} className="space-y-1 border-t pt-2">
        <h4 className="font-medium">{i.title}</h4>
        {i.lines[0] && <p className="text-muted-foreground">{i.lines[0]}</p>}
        {i.risk==='R3' && <p className="text-warning-strong">Consulta al responsable antes de aplicar.</p>}
        {i.changedSincePlan && measurement!=='ok' && <p>También hay cambios posteriores al análisis. Rehaz la revisión antes de actuar.</p>}
        {reason ? <>
          <p className="text-warning-strong">{reason}</p>
          <Link className="inline-flex min-h-9 items-center rounded-md border px-3 font-medium"
            href={measurement!=='ok' ? (d.row ? '#medicion' : plan+'?vista=margen') : `${plan}?vista=${i.section==='dinero'?'dinero':'margen'}`}>
            {measurement!=='ok' ? 'Ver medición' : i.changedSincePlan ? 'Ir a rehacer la revisión' : 'Ver pasos en Planificación'}
          </Link>
          {i.changedSincePlan && <Link className="ml-2 inline-flex min-h-9 items-center text-brand underline" href={resumenHref(accountId,'revision')+'#cambios'}>Ver historial</Link>}
        </> : suggestions && <PlanChange account={suggestions.account} item={i}/>}
      </div>
    );
    const triggers = d.goal ? reviewTriggers({ kind: d.goal.kind, validFrom: d.goal.validFrom }, today, closes.map((c) => ({ month: c.month, verdict: c.verdict, stage: c.stage }))) : [];
    body = (
      <>
        <ResumenTop d={d} v={datos} period={parsePeriod({ ...pq, comparar: undefined }, today)} today={today} />
        {canEdit && !d.simulatedMode && !d.account.simulated && <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Oportunidades de mejora</h3>
            <Link className="text-brand underline" href={plan}>Abrir planificación</Link>
          </div>
          {!suggestions ? <p>No se pudo cargar la revisión. Vuelve a abrir la cuenta.</p>
            : !suggestions.review ? <p>En Planificación, pulsa «Hacer la revisión ahora» para buscar mejoras.</p>
            : <>
              <p className="text-xs text-muted-foreground">Análisis del {day(suggestions.review.periodFrom)} al {day(suggestions.review.periodTo)} · {ready} para preparar · {proposals.length-ready} por revisar</p>
              {!proposals.length && <p>No quedan propuestas pendientes en esta revisión.</p>}
              {proposals.slice(0,3).map(renderOpportunity)}
              {proposals.length>3 && <details><summary className="cursor-pointer">Ver otras {proposals.length-3} oportunidades</summary>
                {proposals.slice(3).map(renderOpportunity)}
              </details>}
            </>}
        </section>}
        <ResumenPanel canEdit={canEdit} d={d} p={panel} />
        <EstadoView d={d} canEdit={canEdit} visibility={visibility} golden={golden} triggers={triggers} sampleAgreement={!d.goal && d.account.simulated && Boolean(SIM_AGREEMENTS[d.account.customerId])} />
      </>
    );
  } else {
    const [audit, signals, margin, visibility, script] = await Promise.all([auditView(user.tenantId, accountId), accountSignalsView(user.tenantId, accountId), marginView(user.tenantId, accountId), visibilityView(user.tenantId, accountId, now), scriptView(user.tenantId, accountId, d)]);
    if (!audit || !signals || !script) notFound();
    body = <RevisionView d={d} canEdit={canEdit} audit={audit} signals={signals} script={script} margin={margin} visibility={visibility} today={today} />;
  }

  return (
    <PageContainer className="space-y-4">
      <OpenFoldOnHash key={vista} accountId={accountId} vista={vista} />
      <h2 className="sr-only">Resumen de la cuenta · {RESUMEN_VISTAS.find((v) => v.key === vista)?.label}</h2>
      <ViewTabs tabs={tabs} active={vista} label="Vistas del resumen de la cuenta" />
      {body}
    </PageContainer>
  );
}
