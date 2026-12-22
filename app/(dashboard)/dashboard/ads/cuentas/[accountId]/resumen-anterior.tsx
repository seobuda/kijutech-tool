import { detectAccount } from '@/lib/ads/detect-account';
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
import { AccountOpportunities } from './account-opportunities';
import { pendingTermBatch } from '@/lib/ads/term-store';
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

// Ads v2 (22 dic 2026): la pantalla del Resumen es ahora `page.tsx`. Esto es el Resumen de antes, entero, y se abre desde
// «Todo lo demás de la cuenta» con `?vista=estado`. No se quita nada hasta que cada bloque tenga su sitio nuevo.
const TZ = 'Europe/Madrid';

// Google Ads · Cuenta · Resumen (diseño §2 y §7; U7, U12, U14, U16; piloto PA-PRES-01 del 1 dic 2026). Dos vistas con
// `?vista=` (lib/ads/vistas.ts), cada una con su pregunta y solo sus datos:
//  - «Estado» (por defecto): cifras y acuerdo, hallazgos abiertos, campañas (las reglas van arriba, en «Vigilancia de la cuenta»).
//    Desde el 4 dic lleva en medio el «panel de la cuenta» (resumen-panel.tsx; docs/ads/REFERENCIA-PANEL-2026-12-04.md).
//  - «Revisión»: el guion de 7 puntos el día de la revisión (1-3, 4 auditoría, 5 margen, 6 después del clic, 6 y 7 cierre).
// Volver a la tira única de antes es pintar las dos vistas seguidas (reversible). Las anclas del índice antiguo llevan a su
// vista (OpenFoldOnHash). La cabecera de la cuenta vive en el layout. Sin llamadas a Google.
export async function ResumenAnterior({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams?: Promise<{ vista?: string } & RawPeriodQuery> }) {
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
    { key: 'estado', label: 'Estado', href: withPeriod(`/dashboard/ads/cuentas/${accountId}?vista=estado`, chosen ? pq : null), count: live },
    { key: 'revision', label: 'Revisión', href: resumenHref(accountId, 'revision'), note: overdue ? (next ? `vencida, tocaba el ${day(next)}` : 'nunca revisada') : next ? `toca el ${day(next)}` : null, warn: overdue }
  ];

  let body: React.ReactNode;
  if (vista === 'estado') {
    // Las fuentes son independientes y solo usan datos guardados. La tarjeta respeta el permiso de edición.
    const showOpportunities=canEdit && !d.simulatedMode && !d.account.simulated;
    const [visibility, golden, closes, datos, panel, suggestions, audit, signals, batch] = await Promise.all([
      visibilityView(user.tenantId, accountId, now),
      listGoldenCases(user.tenantId, { accountId, limit: 20 }),
      d.goal ? listCloses(user.tenantId, accountId, 3) : Promise.resolve([]),
      datosView(user.tenantId, accountId, pq, now).catch((e) => {
        console.error('[ads] resumen: datos del periodo:', e instanceof Error ? e.message : e);
        return null;
      }),
      // `comparar=0` sin periodo elegido también se respeta, sin fijar fechas a los cambios de la cuenta.
      resumenPanel(user.tenantId, accountId, now, chosen ? pq : pq.comparar === '0' ? { comparar: '0' } : undefined).catch((e) => {
        console.error('[ads] resumen: panel de la cuenta:', e instanceof Error ? e.message : e);
        return null;
      }),
      showOpportunities ? planView(user.tenantId,accountId,true).catch(()=>null) : null,
      showOpportunities ? auditView(user.tenantId,accountId,now).catch(()=>null) : null,
      showOpportunities ? accountSignalsView(user.tenantId,accountId,now).catch(()=>null) : null,
      showOpportunities ? pendingTermBatch(user.tenantId,accountId).catch(()=>undefined) : null
    ]);
    const detected=showOpportunities?await detectAccount(user.tenantId,d,now,
      d.row?.measurement==='sana'&&!!suggestions?.checks&&!suggestions.checks.measurementIssue,signals)
      .catch(()=>({rows:[],missing:['detección adicional']})):undefined;
    const triggers = d.goal ? reviewTriggers({ kind: d.goal.kind, validFrom: d.goal.validFrom }, today, closes.map((c) => ({ month: c.month, verdict: c.verdict, stage: c.stage }))) : [];
    // El selector va con el «hoy» de la cuenta, como sus cifras; `today` (agencia) es para lo operativo.
    const accountToday = zonedParts(now, d.account.timeZone || TZ).date;
    body = (
      <>
        <ResumenTop d={d} v={datos} period={parsePeriod(pq, accountToday)} today={accountToday} />
        {showOpportunities && <AccountOpportunities sources={[d,panel,datos,audit,signals,pq]} plan={suggestions} batch={batch} detected={detected}/>}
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
