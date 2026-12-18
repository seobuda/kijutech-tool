// Google Ads · cabecera persistente de la cuenta (piloto PA-PRES-01, 1 dic 2026; P1, P2, P11 y P14). La pinta el layout
// encima de las seis sub-pestañas: quién es la cuenta, de cuándo son los datos y cuándo toca revisarla, en todas. No es
// fija al hacer scroll (a 720 px de alto ocuparía una cuarta parte). Si su consulta falla, se registra y no se pinta: la
// cabecera nunca tumba la página. Una cuenta inexistente tampoco la pinta (la página da «no encontrada»).
import Link from 'next/link';
import { CalendarClock, ExternalLink, IdCard, Megaphone, TriangleAlert, UserRoundCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { accountHeaderView, type AccountHeaderView as HeaderData } from '@/lib/ads/account-header';
import { day } from '@/lib/ads/format';
import { resumenHref } from '@/lib/ads/vistas';
import { AccountIdCopy } from '../../account-id-copy';
import { AccountCrumb } from './account-crumb';
import { CheckAccount } from './check-account';

/** Servidor: lee los datos y pinta la cabecera. Quien la monta (el layout) ya comprobó el permiso de lectura. */
export async function AccountHeader({ tenantId, accountId, canEdit }: { tenantId: string; accountId: string; canEdit: boolean }) {
  let data: HeaderData | null = null;
  try {
    data = await accountHeaderView(tenantId, accountId);
  } catch (e) {
    console.error('[ads] cabecera de la cuenta:', e);
    return null;
  }
  if (!data) return null;
  return <AccountHeaderView h={data} canEdit={canEdit} />;
}

/** Presentación pura (la usan el layout y las pruebas de vistas). */
export function AccountHeaderView({ h, canEdit }: { h: HeaderData; canEdit: boolean }) {
  return (
    <header data-cabecera-cuenta="" className="space-y-1.5 pb-3">
      <AccountCrumb name={h.name} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h1 className="flex min-w-0 items-center gap-2 text-xl font-semibold tracking-tight">
          <Megaphone className="size-5 shrink-0 text-brand" aria-hidden />
          <span className="truncate">{h.name}</span>
        </h1>
        <AccountIdCopy label={h.customerIdLabel} />
        {h.level && <Badge tone="outline">nivel {h.level}</Badge>}
        {h.simulated && <Badge tone="warning">Simulada</Badge>}
        {h.gads && (
          <Button asChild variant="outline" size="sm">
            {/* Mientras el enlace profundo no esté verificado (lib/ads/links.ts), Google abre la última cuenta usada:
                hay que comprobar el número que está al lado. */}
            <a href={h.gads.url} target="_blank" rel="noreferrer noopener">
              <ExternalLink aria-hidden /> {h.gads.label}
            </a>
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        <span>
          Cliente:{' '}
          {h.clientId && h.clientName ? (
            canEdit ? (
              <Link className="font-medium text-foreground underline-offset-2 hover:underline" href={`/dashboard/clientes/${h.clientId}`}>
                <IdCard className="mr-0.5 inline size-3.5" aria-hidden />
                {h.clientName}
              </Link>
            ) : (
              <span className="font-medium text-foreground">{h.clientName}</span>
            )
          ) : h.simulated ? (
            'ninguno (simulada)'
          ) : (
            'sin vincular'
          )}
        </span>
        {h.clientId && (
          <>
            <span aria-hidden>·</span>
            <Link className="underline-offset-2 hover:underline" href={`/dashboard/ads/leads/${h.clientId}`}>
              <UserRoundCheck className="mr-0.5 inline size-3.5" aria-hidden />
              Leads del cliente
            </Link>
          </>
        )}
        <span aria-hidden>·</span>
        {!h.simulated && <><Link className="underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${h.id}/integraciones`}>Integraciones</Link><span aria-hidden>·</span></>}
        {h.stateFailed ? (
          <span className="inline-flex items-center gap-1 font-medium text-warning-strong">
            <TriangleAlert className="size-3.5" aria-hidden />
            No se pudo cargar el estado de la cuenta (frescura de los datos y revisión).
          </span>
        ) : (
          <span>{h.freshness}</span>
        )}
        {!!h.readings?.length && <details className="text-sm">
          <summary className="cursor-pointer underline">Últimas lecturas</summary>
          <ul className="my-1">{h.readings.map(line=><li key={line}>{line}</li>)}</ul>
          <p>Hora de Madrid. Google puede tardar en reflejar un cambio. La fecha de cobertura corresponde a días completos.</p>
        </details>}
        {canEdit && <CheckAccount key={h.id} accountId={h.id}/>}
        {!h.stateFailed && <span aria-hidden>·</span>}
        {h.stateFailed ? null : h.reviewOverdue ? (
          <Link href={resumenHref(h.id, 'revision')} className="inline-flex items-center gap-1 font-medium text-warning-strong underline-offset-2 hover:underline">
            <TriangleAlert className="size-3.5" aria-hidden />
            {h.nextReview ? `Revisión vencida (tocaba el ${day(h.nextReview)})` : 'Revisión pendiente: nunca revisada'}
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="size-3.5" aria-hidden />
            Próxima revisión: {h.nextReview ? day(h.nextReview) : 'sin fecha'}
          </span>
        )}
      </div>
      {h.unchecked.length > 0 && (
        <p role="status" className="flex items-start gap-1.5 text-xs text-warning-strong">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <strong>Sin comprobar ahora mismo:</strong> {h.unchecked.join(', ')}. Lo que ves puede estar atrasado.
          </span>
        </p>
      )}
    </header>
  );
}

/** Esqueleto de la misma altura, mientras llega la cabecera (las pestañas salen al instante). */
export function AccountHeaderSkeleton() {
  return (
    <div className="animate-pulse space-y-2 pb-3" aria-busy="true" aria-label="Cargando la cabecera de la cuenta">
      <div className="h-8 w-80 max-w-full rounded bg-muted" />
      <div className="h-4 w-[36rem] max-w-full rounded bg-muted" />
    </div>
  );
}
