import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PaginaAds } from '../../../_ui/pagina';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { termBatchView } from '@/lib/ads/term-views';
import { TermBatch, type ApplyInfo } from './term-batch';
import { accountWriteView } from '@/lib/ads/writes';
import { ApplySection } from './apply-section';
import { day, money, num } from '@/lib/ads/format';
import { parseVista, TERMINOS_VISTAS, terminosHref } from '@/lib/ads/vistas';
import { ViewTabs, type ViewTab } from '../../../view-tabs';

export const dynamic = 'force-dynamic';

// Google Ads · Lote de términos de una cuenta (paso 4; diseño §14.8): agrupado por motivo con recuento y gasto, aprobar el
// grupo, sacar excepciones, salida lista para pegar y CSV para Editor, y (paquete C) aplicar lo aprobado con un clic y deshacer.
// Piloto PA-PRES-01 (1 dic 2026): sin cabecera propia; la de la cuenta vive en el layout.
// Lote 6A (U13, G6): en el orden de trabajo, confirmación y «Deshacer» en los grupos delicados, «Marcar como pegadas a mano»
// (solo anota), desglose por campaña al aplicar y vista de fragmentos.
// Tanda 2 del piloto (3 dic 2026): tres vistas con `?vista=` (`TERMINOS_VISTAS`): «Lote» (por defecto: los enlaces de Hoy,
// de los hallazgos y del chat no llevan `vista=` y caen aquí), «Explorar» y «Listas y estado». Encima de las pestañas, una
// línea con de cuándo es el lote; un error de la descarga se ve en esa línea y en la pestaña, esté donde esté el usuario.
export default async function AdsTermsPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams?: Promise<{ vista?: string | string[]; dentro?: string | string[] }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const sp = await searchParams;
  const vista = parseVista(TERMINOS_VISTAS, sp?.vista);
  // Montada dentro de Búsquedas (Ads v2): allí las vistas ya son sus propios enlaces y estas pestañas sobran.
  const dentro = sp?.dentro === '1';
  const [view, canEdit, isAdmin] = await Promise.all([termBatchView(user.tenantId, accountId), checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  if (!view) notFound();
  let apply: React.ReactNode = null;
  let applyInfo: ApplyInfo | undefined;
  if (vista === 'lote' && view.batch) {
    // Escritura (paquete C, decisión 9): aplicar lo aprobado con un clic y deshacer. Solo se pide en la vista que lo pinta.
    const escritura = await accountWriteView(user.tenantId, view.account.id, user.id);
    // Preparar, aplicar y deshacer piden administración en el servidor: a quien no lo es no se le ofrece un botón que falla.
    const write = isAdmin ? escritura : { ...escritura, canWrite: false, reason: 'lo aplica tu responsable' };
    // Mejora D7/D8: las de riesgo R2 (frases que a veces venden, cola larga del juez, n-gramas) se pegan a mano.
    const approved = view.groups.flatMap((g) => g.proposals).filter((p) => p.kind === 'negativa' && p.decision === 'aprobada' && !p.appliedAt);
    const approvedIds = approved.filter((p) => p.risk !== 'R2' && p.risk !== 'R3').map((p) => p.id);
    const manualOnly = approved.length - approvedIds.length;
    // ADS-17: la franja de arriba dice el siguiente paso y, si no se puede aplicar, por qué (sin permisos nuevos).
    applyInfo = { count: approvedIds.length, manualOnly, canWrite: canEdit && write.canWrite, reason: write.reason ?? null };
    apply = <ApplySection write={write} approvedIds={approvedIds} manualOnly={manualOnly} canEdit={canEdit} breakdown={view.applyBreakdown} simulated={view.account.simulated} />;
  }
  const b = view.batch;
  const cur = view.account.currency;
  const pending = view.groups.reduce((n, g) => n + g.pending, 0);
  const failed = Boolean(view.source.lastError);
  const next = view.source.nextBatchOn ? `próximo el ${day(view.source.nextBatchOn)}` : 'próximo cuando haya términos descargados';
  const tabs: ViewTab[] = [
    { key: 'lote', label: b ? 'Lote' : 'Lote (sin lote todavía)', href: terminosHref(accountId, 'lote'), count: b ? pending : null, note: view.output.count > 0 ? `${view.output.count} por pegar` : null },
    { key: 'explorar', label: 'Explorar', href: terminosHref(accountId, 'explorar') },
    { key: 'listas', label: 'Listas y estado', href: terminosHref(accountId, 'listas'), note: failed ? 'error en la descarga' : null, warn: failed }
  ];
  return (
    <PaginaAds dentro={dentro} className="space-y-3">
      {/* Piloto PA-PRES-01: nombre, número y «Abrir Google Ads» van en la cabecera de la cuenta (layout); volver a la cuenta,
          en las sub-pestañas. Se queda el aviso SIMULADO propio de esta pantalla (dice algo más que «simulada»). */}
      <h2 className="sr-only">Lote de términos · {TERMINOS_VISTAS.find((v) => v.key === vista)?.label}</h2>
      {view.account.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-2 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Términos, juez y embeddings inventados para pruebas (sin gasto de IA).
        </div>
      )}
      {/* Línea de estado (no es un bloque): «¿de cuándo es?» sin bajar al final ni cambiar de vista. */}
      <p className={failed ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
        {b ? `Lote del ${day(b.createdAt)} · ${num(b.summary?.reviewedTerms ?? 0, 0)} términos · ${money(b.summary?.reviewedCost ?? 0, cur)} · ${next}` : `Sin lote todavía · ${next}`}
        {failed && (
          <>
            {' · '}
            {vista === 'listas' ? (
              'error en la descarga de términos (detalle abajo, en «Estado del lote»)'
            ) : (
              <Link href={terminosHref(accountId, 'listas')} scroll={false} className="underline underline-offset-2">
                error en la descarga de términos: ver «Listas y estado»
              </Link>
            )}
          </>
        )}
      </p>
      {!dentro && <ViewTabs tabs={tabs} active={vista} label="Vistas del lote de términos" />}
      <TermBatch view={view} canEdit={canEdit} vista={vista} apply={apply} applyInfo={applyInfo} />
    </PaginaAds>
  );
}
