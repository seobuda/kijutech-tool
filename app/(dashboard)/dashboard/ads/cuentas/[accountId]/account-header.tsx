// Google Ads · cabecera persistente de la cuenta (piloto PA-PRES-01, 1 dic 2026; P1, P2, P11 y P14). La pinta el layout
// encima de las seis sub-pestañas: quién es la cuenta, de cuándo son los datos y cuándo toca revisarla, en todas. No es
// fija al hacer scroll (a 720 px de alto ocuparía una cuarta parte). Si su consulta falla, se registra y no se pinta: la
// cabecera nunca tumba la página. Una cuenta inexistente tampoco la pinta (la página da «no encontrada»).
import { cache } from 'react';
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

// Ads v2 (22 dic 2026): cada pantalla lleva su propio título, así que lo que identifica a la cuenta va en el menú y sus datos
// (número, cliente, frescura, «Abrir Google Ads», comprobar ahora) plegados al pie. Arriba solo queda lo que puede engañar:
// las fuentes sin comprobar. Las dos partes comparten una lectura.
const headerData = cache(accountHeaderView);

/** Servidor: miga y aviso de fuentes sin comprobar, encima de cada pantalla de la cuenta. Nunca tumba la página. */
export async function AccountHeaderTop({ tenantId, accountId }: { tenantId: string; accountId: string }) {
  const data = await headerData(tenantId, accountId).catch(() => null);
  if (!data) return null;
  return (
    <>
      <AccountCrumb name={data.name} />
      <UncheckedNotice unchecked={data.unchecked} />
    </>
  );
}

function UncheckedNotice({ unchecked }: { unchecked: string[] }) {
  if (!unchecked.length) return null;
  return (
    <p role="status" className="mt-6 flex items-start gap-1.5 text-sm text-warning-strong">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        <strong>Sin comprobar ahora mismo.</strong> {unchecked.join('. ')}. Lo que ves puede estar atrasado.
      </span>
    </p>
  );
}

/** Servidor: lee los datos y pinta la cabecera. Quien la monta (el layout) ya comprobó el permiso de lectura. */
export async function AccountHeader({ tenantId, accountId, canEdit }: { tenantId: string; accountId: string; canEdit: boolean }) {
  let data: HeaderData | null = null;
  try {
    data = await headerData(tenantId, accountId);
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
    <details data-cabecera-cuenta="" className="rounded-xl border px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold">Datos de la cuenta</summary>
      <div className="space-y-2 pt-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="flex min-w-0 items-center gap-2 font-semibold">
          <Megaphone className="size-4 shrink-0 text-brand" aria-hidden />
          <span className="truncate">{h.name}</span>
        </span>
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
        {h.history && <><span aria-hidden>·</span><span>{h.history}</span></>}
        {!!h.readings?.length && <details className="text-sm">
          <summary className="cursor-pointer underline">Últimas lecturas</summary>
          <ul className="my-1">{h.readings.map(line=><li key={line}>{line}</li>)}</ul>
          <p>Hora de Madrid. Google puede tardar en reflejar un cambio. La fecha de los datos es la del último día cerrado.</p>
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
      </div>
    </details>
  );
}

/** Esqueleto de la misma altura, mientras llega la cabecera (las pestañas salen al instante). */
export function AccountHeaderSkeleton() {
  return (
    <div className="h-12 animate-pulse rounded-xl bg-muted" aria-busy="true" aria-label="Cargando los datos de la cuenta" />
  );
}
