// Google Ads · Hoy · las cuatro vistas (piloto PA-PRES-01, 1 dic 2026; lib/ads/vistas.ts):
//  - «Por hacer» (por defecto): Urgente · Vencido · Por decidir · Tareas por aprobar · Lotes (≤ 5 bloques).
//  - «En espera»: Esperando a terceros · En seguimiento.
//  - «Actividad»: Últimos cambios · Diagnóstico de caídas.
//  - «Técnico» (solo administración): cifras de la descarga · Descargas caídas.
// Presentación pura: reciben los datos y los permisos por propiedades; sin `await` ni guard (los hace la página).
import Link from 'next/link';
import { Activity, CircleDashed, Gauge, Hourglass, Inbox, ListFilter, Stethoscope } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, StatCard } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import type { FindingView, TodayView } from '@/lib/ads/views';
import type { TaskProposalView } from '@/lib/ads/avisos-views';
import { changeLabel, HEALTH_LABEL as HEALTH_WORD, SHADOW } from '@/lib/ads/glossary';
import { when } from '@/lib/ads/format';
import { hoyHref } from '@/lib/ads/vistas';
import { technicalAccountCount } from '@/lib/ads/hoy-cartera';
import { Block } from './block';
import { Explain } from './explain';
import { FindingCard } from './finding-card';
import { TaskProposals } from './task-proposals';

const HEALTH_TONE = { sana: 'success', atrasada: 'warning', caida: 'danger', sin_datos: 'neutral' } as const;
const HEALTH_LABEL = HEALTH_WORD as Record<'sana' | 'atrasada' | 'caida' | 'sin_datos', string>;
const ACTOR_LABEL: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: '—' };

/**
 * Lo que necesitan todas las tarjetas: permiso, qué hallazgos tienen una tarea propuesta (enlazan a «Tareas por aprobar»)
 * y «Solo lo mío» (para que el enlace conserve el filtro).
 */
export type CardCtx = { canEdit: boolean; proposed: string[]; mio: boolean; detalle?: boolean };

/**
 * Tarjeta compacta (piloto PA-PRES-01, G1, §3.3 del diseño v2): las 5 «con decisión» de «Por decidir» nacen en una fila
 * (variante B, recomendada) o enteras (variante A). Eligen Enric y Eury en la parada de validación con las medidas
 * delante: es esta constante. `?detalle=1` («Desplegar todas») las despliega todas sin cambiar el código.
 * Siempre compactas: «Para que lo sepas», «menor prioridad», «En espera» y «En seguimiento».
 */
export const DECIDIR_COMPACTO = true;
/**
 * Recorte del 12 dic 2026 (H2, cambia G1 del piloto): «Urgente» y «Vencido» también nacen en filas, con la primera urgente
 * abierta. Eury y Enric vieron Hoy «agobiante»: seis urgencias enteras pintaban seis veces la misma receta.
 */
export const URGENTE_COMPACTO = true;

function cardOf(ctx: CardCtx, compact = false, away = false, openFirst = false) {
  const proposed = new Set(ctx.proposed);
  // #tareas absoluto: «Para ti» y el aviso enlazan a /dashboard/ads#tareas, que cae en esta vista (la de por defecto).
  // F10: conserva «Solo lo mío» y «Desplegar todas»; fuera de «Por hacer» el enlace dice que cambia de vista.
  const href = hoyHref('hacer', { mio: ctx.mio, detalle: ctx.detalle, hash: 'tareas' });
  return function Card(f: FindingView, i = 0) {
    return <FindingCard key={f.id} f={f} canEdit={ctx.canEdit} proposal={proposed.has(f.id) ? { href, away } : null} compact={compact && !ctx.detalle} defaultExpanded={openFirst && i === 0} />;
  };
}

/** «Qué entra aquí», junto al título (antes, la descripción larga bajo cada banda). */
const What = ({ children }: { children: React.ReactNode }) => <Explain label="qué entra aquí">{children}</Explain>;

// --- Por hacer ----------------------------------------------------------------------------------------------------------

export type HacerData = {
  view: Pick<TodayView, 'urgent' | 'overdue' | 'decide' | 'lots' | 'evaluatedAt'>;
  /** Por decidir: total (con los plegados de menor prioridad). */
  decideTotal: number;
  proposals: TaskProposalView[];
  canApprove: boolean;
  /** «Solo lo mío»: las tareas (de todos) no se pintan. */
  mine: boolean;
  /** Total de la vista (para el vacío) y lo que hay en espera (el vacío lo dice y enlaza). */
  total: number;
  waiting: number;
  ctx: CardCtx;
};

export function HacerView({ view, decideTotal, proposals, canApprove, mine, total, waiting, ctx }: HacerData) {
  const urgentCard = cardOf(ctx, URGENTE_COMPACTO, false, true);
  const overdueCard = cardOf(ctx, URGENTE_COMPACTO, false, view.urgent.length === 0);
  const decisionCard = cardOf(ctx, DECIDIR_COMPACTO);
  const smallCard = cardOf(ctx, true);
  const anyCompact = view.decide.fyi.length > 0 || view.decide.below.length > 0 || (DECIDIR_COMPACTO && view.decide.decisions.length > 0);
  // Revisor (12 dic): con Urgente y Vencido en filas, «Desplegar todas» también va en la primera de esas bandas.
  const urgentRows = URGENTE_COMPACTO && view.urgent.length + view.overdue.length > 1;
  const toggleAll = (hash: string) => (
    <Link className="text-xs font-medium underline-offset-2 hover:underline" href={hoyHref('hacer', { mio: ctx.mio, detalle: !ctx.detalle, hash })} scroll={false}>
      {ctx.detalle ? 'Plegar en filas' : 'Desplegar todas'}
    </Link>
  );
  const shownDecide = view.decide.decisions.length + view.decide.fyi.length;
  if (total === 0) {
    return (
      <EmptyState
        icon={Inbox}
        title="Nada que decidir hoy"
        description={view.evaluatedAt ? 'Sin hallazgos en las cuentas comprobadas.' : 'Aún no hay evaluación. Se hace sola tras cada descarga; un administrador puede forzarla en Ajustes.'}
        action={
          waiting > 0 ? (
            <Button asChild variant="outline">
              <Link href={hoyHref('espera', { mio: ctx.mio })}>{waiting} en espera →</Link>
            </Button>
          ) : (
            <Button asChild variant="outline">
              <Link href="/dashboard/ads/cartera">Ver la cartera de cuentas</Link>
            </Button>
          )
        }
      />
    );
  }
  return (
    <>
      {view.urgent.length > 0 && (
        <Block id="urgente">
          <Section title={`Urgente (${view.urgent.length})`} actions={<span className="flex flex-wrap items-center gap-3">{urgentRows && toggleAll('urgente')}<What>Pierde dinero cada hora y tiene arreglo ahora: cuenta que no sirve, campaña parada o desbocada, página caída, rechazo en lo que más gasta.</What></span>}>
            <div className="space-y-2">{view.urgent.map((f, i) => urgentCard(f, i))}</div>
          </Section>
        </Block>
      )}

      {view.overdue.length > 0 && (
        <Block id="vencido">
          <Section title={`Vencido (${view.overdue.length})`} actions={<span className="flex flex-wrap items-center gap-3">{urgentRows && view.urgent.length === 0 && toggleAll('vencido')}<What>Se esperaba, pospuso o dio por hecho, y la fecha ya pasó sin que desaparezca: decide de nuevo.</What></span>}>
            <div className="space-y-2">{view.overdue.map((f, i) => overdueCard(f, i))}</div>
          </Section>
        </Block>
      )}

      {decideTotal > 0 && (
        <Block id="por_decidir">
          {/* T7 (Fable, tanda 4): con hallazgos plegados, el título dice cuántos se ven de cuántos hay. */}
          <Section
            title={view.decide.below.length ? `Por decidir (${shownDecide} de ${decideTotal})` : `Por decidir (${decideTotal})`}
            actions={
              <span className="flex flex-wrap items-center gap-3">
                {anyCompact && (
                  <Link className="text-xs font-medium underline-offset-2 hover:underline" href={hoyHref('hacer', { mio: ctx.mio, detalle: !ctx.detalle, hash: 'por_decidir' })} scroll={false}>
                    {ctx.detalle ? 'Plegar en filas' : 'Desplegar todas'}
                  </Link>
                )}
                <What>Como mucho 5 con decisión y 3 «para que lo sepas», de más a menos grave y dinero en riesgo. Los demás, plegados al final de esta banda. Cada fila se despliega en el sitio.</What>
              </span>
            }
          >
            <div className="space-y-2">
              {view.decide.decisions.map(decisionCard)}
              {view.decide.fyi.length > 0 && <h3 className="pt-2 text-sm font-semibold">Para que lo sepas</h3>}
              {view.decide.fyi.map(smallCard)}
              {view.decide.below.length > 0 && (
                <details className="rounded-lg border border-dashed p-3">
                  <summary className="cursor-pointer text-sm text-muted-foreground">{view.decide.below.length} más de menor prioridad</summary>
                  <div className="mt-3 space-y-2">{view.decide.below.map(smallCard)}</div>
                </details>
              )}
            </div>
          </Section>
        </Block>
      )}

      {proposals.length > 0 && !mine && (
        <Block id="tareas">
          <TaskProposals proposals={proposals} canApprove={canApprove} />
        </Block>
      )}

      {view.lots.length > 0 && (
        <Block id="lotes">
          <Section title={`Lotes de términos (${view.lots.length})`} actions={<What>Búsquedas que conviene excluir, una lista por cuenta (semanal en nivel A y B, quincenal en C). Se cierra sola cuando todo está decidido y lo aprobado aparece en Google Ads.</What>}>
            <ul className="-m-5 divide-y text-sm">
              {view.lots.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                  <span>
                    <ListFilter className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                    {f.title}
                    {f.lines.length > 0 && <span className="block text-xs text-muted-foreground">{f.lines.slice(0, 4).join(' · ')}</span>}
                  </span>
                  {f.accountId && (
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/dashboard/ads/cuentas/${f.accountId}/terminos`}>Abrir el lote</Link>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </Block>
      )}
    </>
  );
}

// --- En espera ----------------------------------------------------------------------------------------------------------

export function EsperaView({ waiting, following, ctx }: { waiting: FindingView[]; following: FindingView[]; ctx: CardCtx }) {
  const card = cardOf(ctx, true, true);
  if (!waiting.length && !following.length) return <BackToHacer text="Nada esperando a terceros ni pendiente de confirmar." mio={ctx.mio} />;
  return (
    <>
      {waiting.length > 0 && (
        <Block id="esperando">
          <Section title={`Esperando a terceros (${waiting.length})`} actions={<What>Esperando al cliente o con una tarea abierta en ClickUp. Vuelven como vencidos si llega la fecha y siguen ahí.</What>}>
            <div className="space-y-2">{waiting.map(card)}</div>
          </Section>
        </Block>
      )}
      {following.length > 0 && (
        <Block id="seguimiento">
          <details className="rounded-xl border bg-card p-4 shadow-xs" open>
            <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <Hourglass className="size-4" aria-hidden /> En seguimiento ({following.length}): dados por arreglados y pendientes de confirmar, pospuestos y «ya lo sabía»
            </summary>
            <div className="mt-3 space-y-2">{following.map(card)}</div>
          </details>
        </Block>
      )}
    </>
  );
}

// --- Actividad ----------------------------------------------------------------------------------------------------------

export type DiagBadge = { enabled: boolean; wouldAlert: number; pending: number } | null;

export function diagText(diag: NonNullable<DiagBadge>): string {
  return diag.wouldAlert ? `${diag.wouldAlert} caída${diag.wouldAlert > 1 ? 's' : ''} con su porqué en 14 días${diag.pending ? `; te falta${diag.pending > 1 ? 'n' : ''} ${diag.pending} por puntuar` : '; todas puntuadas'}.` : 'Ninguna caída de leads o subida de CPL en 14 días.';
}

export function ActividadView({ changes, diag, mio }: { changes: TodayView['changes']; diag: DiagBadge; mio: boolean }) {
  if (!changes.length && !diag) return <BackToHacer text="Sin cambios recientes en las cuentas." mio={mio} />;
  return (
    <>
      {changes.length > 0 && (
        <Block id="cambios">
          <Section title={`Últimos cambios en las cuentas (${changes.length})`} actions={<What>Del historial de cambios de Google Ads, con quién los hizo.</What>}>
            <ul className="-m-5 divide-y text-sm">
              {changes.map((c, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2">
                  <span>
                    <span className="font-medium">{c.accountName}</span> · {changeLabel(c.resourceType, c.operation)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {when(c.changeAt)} · {c.userEmail || '—'} <Badge tone="outline">{ACTOR_LABEL[c.actorClass] ?? '—'}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        </Block>
      )}
      {diag && (
        <Block id="diagnostico">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs">
            <span className="flex items-start gap-2">
              <Stethoscope className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span>
                <strong>{diag.enabled ? SHADOW.diagnosisOn : SHADOW.diagnosisTesting}.</strong> {diagText(diag)}
              </span>
            </span>
            <Button asChild size="sm" variant="outline">
              <Link href="/dashboard/ads/hallazgos">{diag.pending ? 'Puntuar' : 'Ver el diagnóstico'}</Link>
            </Button>
          </div>
        </Block>
      )}
    </>
  );
}

// --- Técnico (solo administración) -----------------------------------------------------------------------------------------

export function TecnicoView({ coverage, technical, ctx }: { coverage: TodayView['coverage']; technical: FindingView[]; ctx: CardCtx }) {
  const card = cardOf(ctx, false, true);
  // F3: el mismo número que la pestaña y el titular (cuentas, no hallazgos).
  const accounts = technicalAccountCount(technical);
  return (
    <>
      <Block id="descarga">
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Descarga" value={coverage.syncEnabled ? 'Activada' : 'Apagada'} icon={Activity} tone={coverage.syncEnabled ? 'brand' : 'neutral'} hint={coverage.mode === 'sim' ? 'Modo simulado' : 'Conexión con Google'} />
          <StatCard label="Lista de cuentas" value={coverage.mcc ? HEALTH_LABEL[coverage.mcc.health] : 'sin datos'} icon={CircleDashed} tone={coverage.mcc ? HEALTH_TONE[coverage.mcc.health] : 'neutral'} hint={coverage.mcc?.lastError ?? 'Lista de cuentas y vínculo con la ficha'} />
          <StatCard label="Cupo de la API hoy" value={`${coverage.usage.operations} / ${coverage.usage.budget}`} icon={Gauge} tone={coverage.usage.operations >= coverage.usage.budget * 0.8 ? 'warning' : 'neutral'} hint="Operaciones del día (hora del Pacífico)" />
        </div>
      </Block>
      <Block id="tecnico">
        <Section title={`Cuentas sin vigilar (${accounts})`} actions={<What>Mientras una descarga nuestra falla, esa cuenta no se vigila y sus reglas dicen «no comprobado». El detalle por cuenta está en Cartera y en Ajustes.</What>}>
          {accounts !== technical.length && (
            <p className="mb-3 text-sm text-muted-foreground">
              {technical.length} descarga{technical.length === 1 ? '' : 's'} caída{technical.length === 1 ? '' : 's'} en {accounts} cuenta{accounts === 1 ? '' : 's'}.
            </p>
          )}
          {technical.length > 0 ? <div className="space-y-3">{technical.map(card)}</div> : <p className="text-sm text-muted-foreground">Ninguna descarga nuestra caída.</p>}
        </Section>
      </Block>
    </>
  );
}

function BackToHacer({ text, mio }: { text: string; mio: boolean }) {
  return (
    <p className="rounded-xl border bg-card px-4 py-6 text-center text-sm text-muted-foreground shadow-xs">
      {text}{' '}
      <Link className="font-medium text-foreground underline-offset-2 hover:underline" href={hoyHref('hacer', { mio })}>
        Volver a «Por hacer»
      </Link>
    </p>
  );
}
