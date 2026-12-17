// Google Ads · Hoy → «Por hacer» → lo del piloto de Ads (ADS-17-HOY, 17 dic 2026). Va dentro de la banda «tareas» (no es
// un bloque nuevo): «Por aprobar» (las tarjetas de Mi cabina y Para ti, con su segunda verificación) y «Por verificar» (lo
// que ya hizo la herramienta). Por página, tres filas de cada a la vista y el resto plegado; con más de una página, un
// paginador por grupo (revisión del 17 dic: nada se queda fuera). Sin piloto asignado, solo administración ve la línea
// para asignarlo. Si una lectura falla, `LoadError` lo dice con «Reintentar» (nunca un cero). Presentación pura: los
// datos y el permiso los trae la página.
import Link from 'next/link';
import { ListChecks, PlaneTakeoff, RotateCw, Settings2, TriangleAlert } from 'lucide-react';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { ActionCardItem, type CardView } from '@/app/(dashboard)/dashboard/para-ti/action-card';
import { VerificationItem, type VerificationView } from '@/app/(dashboard)/dashboard/para-ti/verification-card';
import { LIST_PENDING_LABEL, pilotHref, pilotListPending, splitVisible, type PilotCounts, type PilotPage } from '@/lib/ads/pilot-inbox';

export type PilotNav = { mio: boolean; detalle: boolean };

export type PilotInboxProps = {
  cards: CardView[];
  verifications: VerificationView[];
  counts: PilotCounts;
  unassigned: boolean;
  isAdmin: boolean;
  /** Páginas de cada grupo y la dirección actual; sin ellas, una sola página. */
  pages?: { aprobar: PilotPage; verificar: PilotPage };
  nav?: PilotNav;
};

const ASSIGN_HREF = '/dashboard/cabina/ajustes';

const ADS_ROOT = '/dashboard/ads';
/** Dirección interna de Ads (ruta, consulta o ancla bajo /dashboard/ads). */
export const inAds = (href: string | null | undefined): href is string =>
  typeof href === 'string' && (href === ADS_ROOT || href.startsWith(`${ADS_ROOT}/`) || href.startsWith(`${ADS_ROOT}?`) || href.startsWith(`${ADS_ROOT}#`));
const isInternal = (href: string) => href.startsWith('/') && !href.startsWith('//');

/**
 * ADS-17-HOY: rótulos y enlaces de las tarjetas del piloto en Hoy. La acción es la misma de Mi cabina y no cambia. Solo
 * se dice qué hace: la tarea se crea en ClickUp; aprobar negativas no las aplica, eso va en Términos. Los enlaces salen
 * de Ads solo si ya eran externos; uno interno fuera de Ads se quita (el de elegir lista vuelve a Ads).
 */
const TASK_LABELS: Record<string, string> = {
  'Crear la tarea': 'Crear la tarea en ClickUp',
  'Reintentar la tarea': 'Reintentar la tarea en ClickUp',
  'Elegir lista': 'Elegir lista de ClickUp'
};
export const NEGATIVES_LABEL = 'Aprobar sin aplicar';

/**
 * ADS-17-ADS17-PILOTO: sin lista habitual y sin poder elegirla (piloto que no es dueño ni administración), la tarjeta no
 * ofrece acción ni enlace a #tareas (volvía a la misma banda): dice «Pendiente de lista · administración» y queda como
 * aviso (N3, sin botón de aplicar). Descartar y «Ver el caso» siguen. Quien puede elegir conserva el enlace al selector.
 */
export function adsPilotCard(c: CardView, opts: { canChooseList?: boolean } = {}): CardView {
  const k = c.card;
  if (pilotListPending({ sourceKey: c.sourceKey, applyLabel: k.applyLabel }, Boolean(opts.canChooseList))) {
    const href = k.href && isInternal(k.href) && !inAds(k.href) ? null : k.href;
    const solution = k.solution.includes('sin lista') ? k.solution.replace('sin lista', LIST_PENDING_LABEL) : `${k.solution} · ${LIST_PENDING_LABEL}`;
    return { ...c, level: 'N3', card: { ...k, solution, applyLabel: LIST_PENDING_LABEL, applyHref: null, href } };
  }
  const applyLabel = c.sourceKey === 'ads.task' ? TASK_LABELS[k.applyLabel] ?? k.applyLabel : c.sourceKey === 'ads.negativas' ? NEGATIVES_LABEL : k.applyLabel;
  const applyHref = k.applyHref ? (inAds(k.applyHref) ? k.applyHref : `${ADS_ROOT}#tareas`) : k.applyHref;
  const href = k.href && isInternal(k.href) && !inAds(k.href) ? null : k.href;
  return { ...c, card: { ...k, applyLabel, applyHref, href } };
}

export function adsPilotVerification(v: VerificationView): VerificationView {
  return {
    ...v,
    href: inAds(v.href) ? v.href : null,
    checklist: v.checklist.map((x) => (x.href && isInternal(x.href) && !inAds(x.href) ? { ...x, href: null } : x))
  };
}

function AssignLine() {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-dashed bg-card px-4 py-2.5 text-sm" data-testid="ads-piloto-sin-asignar">
      <PlaneTakeoff className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span>Google Ads no tiene piloto: lo decide administración.</span>
      <Link href={ASSIGN_HREF} className="inline-flex items-center gap-1 font-medium text-brand underline-offset-2 hover:underline">
        <Settings2 className="size-3.5" aria-hidden />
        Asignar piloto
      </Link>
    </p>
  );
}

/**
 * Una lectura que falló: dice qué no se pudo leer y deja reintentar (recarga entera, sin ancla: una navegación solo con
 * ancla no vuelve a pedir los datos). Sin detalle del error (va a los registros).
 */
export function LoadError({ what, retryHref, testId }: { what: string; retryHref: string; testId: string }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-warning-soft px-4 py-2.5 text-sm text-warning-strong" data-testid={testId}>
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      <span>No se pudo leer {what}. No es un cero.</span>
      <a href={retryHref} className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
        <RotateCw className="size-3.5" aria-hidden />
        Reintentar
      </a>
    </div>
  );
}

function Pager({ label, page, hrefFor }: { label: string; page: PilotPage; hrefFor: (p: number) => string }) {
  if (page.pages <= 1) return null;
  const link = 'font-medium underline-offset-2 hover:underline';
  return (
    <nav aria-label={`Páginas de «${label}»`} className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-2 text-sm">
      {page.page > 1 ? (
        <Link href={hrefFor(page.page - 1)} scroll={false} className={link}>
          ← Anteriores
        </Link>
      ) : (
        <span />
      )}
      <span className="tabular-nums text-muted-foreground">{`${page.from + 1}–${page.to} de ${page.total}`}</span>
      {page.page < page.pages ? (
        <Link href={hrefFor(page.page + 1)} scroll={false} className={link}>
          Siguientes →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

function Group<T>({ label, list, render, page, hrefFor }: { label: string; list: T[]; render: (x: T) => React.ReactNode; page?: PilotPage; hrefFor: (p: number) => string }) {
  const { shown, folded } = splitVisible(list);
  if (!list.length) return null;
  return (
    <div>
      <p className="border-b bg-muted/40 px-5 py-1.5 text-xs font-semibold">{label}</p>
      <div className="divide-y">{shown.map(render)}</div>
      {folded.length > 0 && (
        <details className="border-t">
          <summary className="cursor-pointer px-5 py-2 text-sm text-muted-foreground hover:text-foreground">{folded.length} más</summary>
          <div className="divide-y border-t">{folded.map(render)}</div>
        </details>
      )}
      {page && <Pager label={label} page={page} hrefFor={hrefFor} />}
    </div>
  );
}

export function PilotInbox({ cards, verifications, counts, unassigned, isAdmin, pages, nav }: PilotInboxProps) {
  const showAssign = isAdmin && unassigned;
  if (counts.total === 0) return showAssign ? <AssignLine /> : null;
  const n = nav ?? { mio: false, detalle: false };
  const pa = pages?.aprobar.page ?? 1;
  const pv = pages?.verificar.page ?? 1;
  const verificar = `${counts.verificar}${counts.verificarMas ? '+' : ''}`;
  return (
    <div className="space-y-2" data-testid="ads-piloto">
      <Section
        title={`Piloto de Google Ads (${counts.total}${counts.verificarMas ? '+' : ''})`}
        summary="Ninguna escribe en Google Ads: una tarea se crea en ClickUp."
        description="Las mismas tarjetas que Mi cabina. Las negativas aprobadas se aplican en Términos. Verificar es revisar lo que ya hizo la herramienta."
        actions={
          <span className="flex flex-wrap items-center gap-1.5">
            {counts.aprobar > 0 && <Badge tone="brand">{counts.aprobar} por aprobar</Badge>}
            {counts.verificar > 0 && (
              <Badge tone="info">
                <ListChecks aria-hidden />
                {verificar} por verificar
              </Badge>
            )}
          </span>
        }
      >
        <div className="-m-5">
          <Group label="Por aprobar" list={cards} render={(c) => <ActionCardItem key={c.key} c={adsPilotCard(c, { canChooseList: isAdmin })} />} page={pages?.aprobar} hrefFor={(p) => pilotHref({ ...n, pa: p, pv, hash: 'tareas' })} />
          {cards.length > 0 && verifications.length > 0 && <div className="border-t" />}
          <Group label="Por verificar" list={verifications} render={(v) => <VerificationItem key={v.id} v={adsPilotVerification(v)} />} page={pages?.verificar} hrefFor={(p) => pilotHref({ ...n, pa, pv: p, hash: 'tareas' })} />
        </div>
      </Section>
      {showAssign && <AssignLine />}
    </div>
  );
}
