'use client';

// Google Ads · Lote de términos (paso 4; diseño §14.8). Propuestas de negativas por motivo, excepciones con motivo opcional
// (el juez lo verá como decisión previa), sin propuesta (dudosos, vigilar, protegidos), lista para pegar y CSV para Editor,
// fragmentos y listas de la cuenta. Quien solo puede ver, ve sin botones ni instrucciones de editar. Nada escribe en Google
// Ads desde este archivo: «Aplicar» vive en apply-section.tsx (preparar y confirmar).
// Tanda 2 del piloto PA-PRES-01 (3 dic 2026): tres vistas con `?vista=` (lib/ads/vistas.ts): «Lote», «Explorar» y
// «Listas y estado», cada pieza en su `Block`.
// ADS-17-TERMINOS (17 dic 2026): la pila de grupos desplegados pasa a una tabla compacta, paginada y de altura acotada
// (cabecera fija), con filtros por estado, motivo, riesgo, gasto y conversiones (si hay dato), detalle bajo demanda y
// revisión múltiple con confirmación y «Deshacer». Arriba, una franja con el siguiente paso, los contadores y el acceso a
// #aplicar. Se conservan «Aprobar el grupo» (con confirmación en los delicados), sacar con motivo, volver a pendiente,
// «Marcar como pegadas a mano», «Quitar la marca», listas y estado. En una cuenta simulada no hay enlace a Google Ads ni
// invitación a copiar, pegar o marcar como pegado: la lista es una vista previa del formato.
// Corrección ADS-17: la tabla de búsquedas va primero (filtros en una línea); las opciones por grupo, plegadas debajo; la
// selección múltiple solo admite pendientes (al pintar, al confirmar, tras refrescar y al filtrar) y «Deshacer» solo
// devuelve lo que esa acción aprobó. Sin nada que pegar o aplicar, una línea; «Sin propuesta» va plegado.
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, ChevronDown, CircleCheck, ClipboardCheck, ClipboardCopy, Download, ExternalLink, ListFilter, RefreshCw, ShieldCheck, TriangleAlert, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Block } from '@/app/(dashboard)/dashboard/ads/block';
import { WithTip } from '@/app/(dashboard)/dashboard/ads/info-tip';
import { addAdsTermListAction, approveAdsTermGroupAction, decideAdsTermsAction, markAdsTermsPastedAction, removeAdsTermListAction, runAdsTermsNowAction, unmarkAdsTermsPastedAction } from '@/lib/ads/actions';
import { sortFragments, type FragmentSort } from '@/lib/ads/fragment-sort';
import { DECISION_LABEL, INFO_GROUPS, MATCH_LABEL, pasteSyntax, type InfoGroup } from '@/lib/ads/term-labels';
import type { ProposalView, TermBatchView } from '@/lib/ads/term-views';
import { perfHref } from '@/lib/ads/perf-rules';
import { terminosHref, type TerminosVista } from '@/lib/ads/vistas';
import { AccountIdCopy } from '../../../account-id-copy';
import { day, money, num, pct as fmtPct, when } from '@/lib/ads/format';

type Msg = { ok: boolean; text: string } | null;
const fmtDay = (iso: string | null) => day(iso);
const fmtWhen = (iso: string | null) => when(iso);
const pct = (v: number | null | undefined) => fmtPct(v, 1);
const plural = (n: number, one = '', many = 's') => (n === 1 ? one : many);

/** Lo que la página sabe de «Aplicar» (permiso y barreras) y la franja de arriba necesita para decir el siguiente paso. */
export type ApplyInfo = { count: number; manualOnly: number; canWrite: boolean; reason: string | null };

function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

// ADS-17-ADS17-UX: el mensaje del servidor al aprobar ordenaba copiar y pegar en Google Ads, también en una cuenta
// simulada. Al aprobar (fila, elegidas o grupo) se muestra un texto propio, igual para toda cuenta: cuántas quedan
// aprobadas sin aplicar; el siguiente paso lo dice la franja de arriba. Los errores del servidor se muestran tal cual.
/** Confirmación segura de una aprobación: solo la cantidad, sin aplicar; el siguiente paso, en la franja de arriba. */
export const approvedNote = (n: number) => `${n} aprobada${plural(n)}, sin aplicar. El siguiente paso, en la franja de arriba.`;
// Variante del auditor: «Mantener» una negativa ya aplicada (revisar_negativa) caía en el mensaje del servidor, que manda
// copiar y pegar; y el grupo de revisión decía «aprobadas sin aplicar». Mantener no deja nada por aplicar.
/** Confirmación de «Mantener» una negativa ya aplicada: sin nada que copiar, pegar ni aplicar. */
export const keptNote = (n: number) => (n === 1 ? 'Se mantiene la negativa.' : `Se mantienen las ${n} negativas.`);
/** Texto propio al aprobar: «se mantiene» en las de revisión; si no, la cantidad aprobada sin aplicar. */
export const decisionNote = (n: number, review: boolean) => (review ? keptNote(n) : approvedNote(n));
/** Texto del aviso tras un éxito: con `own`, el propio (nunca el del servidor); si no, el del servidor o el de reserva. */
export function okFlash(serverMsg: string | undefined, okText?: string, own = false): string {
  if (own && okText) return okText;
  return serverMsg || okText || 'Hecho.';
}

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = <T extends object>(
    fn: () => Promise<({ ok: true; message?: string } & T) | { ok: false; error: string }>,
    okText?: string | ((r: { ok: true; message?: string } & T) => string),
    onOk?: (r: { ok: true; message?: string } & T) => void,
    own = false
  ) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg({ ok: true, text: okFlash('message' in r ? r.message : undefined, typeof okText === 'function' ? okText(r) : okText, own) });
        onOk?.(r);
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });
  return { pending, msg, run };
}
type Run = ReturnType<typeof useAct>['run'];

const UNDO_SECONDS = 10;
/** «Deshacer» durante 10 s lo que se acaba de aprobar (grupo o selección). */
function useUndo() {
  const [undo, setUndo] = useState<{ ids: string[]; secs: number } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo((u) => (u && u.secs > 1 ? { ...u, secs: u.secs - 1 } : null)), 1000);
    return () => clearTimeout(t);
  }, [undo]);
  return { undo, start: (ids: string[]) => setUndo(ids.length ? { ids, secs: UNDO_SECONDS } : null), clear: () => setUndo(null) };
}

type Group = TermBatchView['groups'][number];
type Row = ProposalView & { motiveLabel: string };
type EstadoKey = 'pendiente' | 'aprobada' | 'excluida' | 'aplicada';
const ESTADOS: { key: EstadoKey; label: string }[] = [
  { key: 'pendiente', label: 'Pendientes' },
  { key: 'aprobada', label: 'Aprobadas sin aplicar' },
  { key: 'excluida', label: 'Sacadas' },
  { key: 'aplicada', label: 'Aplicadas' }
];
const stateOf = (p: ProposalView): EstadoKey => (p.appliedAt ? 'aplicada' : p.decision === 'aprobada' ? 'aprobada' : p.decision === 'excluida' ? 'excluida' : 'pendiente');
/** Riesgo R2/R3: frases que a veces venden, cola larga del juez o n-gramas. No se aplican con un clic (mejora D7/D8). */
const isCalm = (p: ProposalView) => p.risk === 'R2' || p.risk === 'R3';
const isDelicate = (p: ProposalView) => p.motive === 'juez' || isCalm(p);

// ADS-17-TERMINOS (corrección): la revisión múltiple solo decide negativas PENDIENTES. Antes admitía sacadas y aprobadas:
// aprobar en bloque una sacada y luego «Deshacer» la dejaba en pendiente y perdía su motivo. Se comprueba al pintar, al
// confirmar, tras cada refresco y al cambiar un filtro; las sacadas y aprobadas se deciden una a una.
/** ¿Puede entrar en la revisión múltiple? Solo negativas pendientes sin aplicar. */
export const bulkEligible = (p: ProposalView) => p.kind === 'negativa' && p.decision === 'pendiente' && !p.appliedAt;
/** Lo elegido que sigue pudiendo decidirse en bloque (y, si se pasa, que sigue a la vista con los filtros actuales). */
export function bulkTargets<T extends ProposalView>(rows: T[], sel: ReadonlySet<string>, inView?: ReadonlySet<string>): T[] {
  return rows.filter((p) => sel.has(p.id) && bulkEligible(p) && (!inView || inView.has(p.id)));
}
/** «Deshacer»: solo vuelve a pendiente lo que esa acción aprobó (desde pendiente) y sigue aprobado sin aplicar; nada más. */
export function undoTargets(ids: readonly string[], rows: ProposalView[]): string[] {
  const still = new Set(rows.filter((p) => p.decision === 'aprobada' && !p.appliedAt).map((p) => p.id));
  return [...new Set(ids)].filter((id) => still.has(id));
}
/** Un grupo «delicado» pide confirmación antes de aprobarlo entero: lo del juez (IA) y lo que lleva frases que a veces venden. */
/** Grupo de revisión: todo lo pendiente son negativas ya aplicadas que se mantienen o se quitan (nada queda por aplicar). */
export const reviewGroup = (g: Pick<Group, 'proposals'>) => {
  const open = g.proposals.filter((p) => p.decision === 'pendiente');
  return open.length > 0 && open.every((p) => p.kind === 'revisar_negativa');
};
const delicateGroup = (g: Group) => g.motive === 'juez' || g.proposals.some((p) => p.decision === 'pendiente' && isCalm(p));
const PAGE = 25;
const COST_STEPS = [0, 10, 50, 100] as const;
const SEL = 'h-8 max-w-44 rounded-md border bg-background px-1.5 text-sm text-foreground disabled:opacity-60';
const FILTER = 'flex items-center gap-1 text-xs text-muted-foreground';
// ADS-17 (móvil 390): Estado algo más estrecho para compartir línea con «Filtros»; los secundarios, en rejilla de 2×2 con
// la etiqueta encima. Desde sm, las mismas clases de siempre (en línea, etiqueta y desplegable juntos).
const SEL_ESTADO = SEL.replace('max-w-44', 'max-w-36 sm:max-w-44');
const SEL2 = `${SEL} w-full min-w-0 sm:w-auto`;
const FILTER2 = 'flex min-w-0 flex-col gap-0.5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:gap-1';

function DecisionBadge({ p }: { p: ProposalView }) {
  if (p.appliedAt && p.byHand) return <Badge tone="warning">pegada a mano {fmtDay(p.appliedAt)} · sin verificar</Badge>;
  if (p.appliedAt) return <Badge tone="success">aplicada {fmtDay(p.appliedAt)}{p.appliedBy ? ` · ${p.appliedBy}` : ''}</Badge>;
  if (p.decision === 'aprobada') return <Badge tone="info">aprobada</Badge>;
  if (p.decision === 'excluida') return <Badge tone="neutral">sacada</Badge>;
  return <Badge tone="warning">{DECISION_LABEL[p.decision] ?? p.decision}</Badge>;
}

// ADS-17-TERMINOS (ajuste móvil): «bajo» solo si la propuesta está clasificada R1; sin clasificación, un guion con su
// nombre accesible («sin dato de riesgo»), para no dar a entender un riesgo bajo que nadie ha medido.
function RiskBadge({ p }: { p: ProposalView }) {
  if (isCalm(p)) return <Badge tone="warning">con calma</Badge>;
  if (p.motive === 'juez') return <Badge tone="info">IA</Badge>;
  if (p.risk === 'R1') return <Badge tone="neutral">bajo</Badge>;
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">Sin dato de riesgo</span>
    </span>
  );
}

/** Aviso de la confirmación múltiple con concordancia: «1 requiere…» / «3 requieren…». */
export const delicateNote = (n: number) => `${n} ${n === 1 ? 'requiere' : 'requieren'} revisión especial (IA o con calma): mira su detalle.`;

/** Franja de arriba: siguiente paso, contadores y acceso a decidir, pegar y aplicar sin bajar. No es un bloque. */
function NextStep({ view, canEdit, hasApply, applyInfo }: { view: TermBatchView; canEdit: boolean; hasApply: boolean; applyInfo?: ApplyInfo }) {
  const b = view.batch!;
  const open = b.status === 'abierto';
  const sim = view.account.simulated;
  const pending = view.groups.reduce((n, g) => n + g.pending, 0);
  const approved = view.groups.flatMap((g) => g.proposals).filter((p) => p.kind === 'negativa' && p.decision === 'aprobada' && !p.appliedAt);
  const toApply = applyInfo?.count ?? approved.filter((p) => !isCalm(p)).length;
  const manual = applyInfo?.manualOnly ?? approved.length - toApply;
  const canWrite = applyInfo ? applyInfo.canWrite : hasApply;
  const link = 'font-medium underline underline-offset-2 hover:text-foreground';
  let step: ReactNode;
  if (!canEdit) step = 'Solo lectura: tu rol puede ver el lote, no decidir ni aplicar.';
  else if (!open) step = b.status === 'cerrado' ? 'Lote cerrado: todo decidido.' : 'Lote sustituido por uno más reciente.';
  else if (pending > 0)
    step = (
      <>
        Siguiente: decide{' '}
        <a href="#propuestas" className={link}>
          {pending} negativa{plural(pending)} pendiente{plural(pending)}
        </a>
        .
      </>
    );
  else if (toApply > 0 && canWrite && hasApply)
    step = (
      <>
        Siguiente:{' '}
        <a href="#aplicar" className={link}>
          prepara y confirma {toApply} aprobada{plural(toApply)}
        </a>
        .
      </>
    );
  else if (toApply > 0)
    step = (
      <>
        Aplicar no disponible{applyInfo?.reason ? `: ${applyInfo.reason}` : ''}.
        {!sim && (
          <>
            {' '}
            Usa la{' '}
            <a href="#pegar" className={link}>
              lista para pegar
            </a>
            .
          </>
        )}
      </>
    );
  else if (manual > 0 && !sim)
    step = (
      <>
        Siguiente: pega a mano{' '}
        <a href="#pegar" className={link}>
          {manual} con calma
        </a>
        .
      </>
    );
  else step = 'Nada pendiente en este lote.';
  return (
    <div role="region" aria-label="Siguiente paso del lote" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border bg-card px-4 py-2 text-sm shadow-xs">
      <p className="min-w-0 flex-1 font-medium">{step}</p>
      <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
        <li>
          <a href="#propuestas" className="hover:text-foreground">
            Pendientes <strong className="tabular-nums text-foreground">{pending}</strong>
          </a>
        </li>
        <li>
          {hasApply ? (
            <a href="#aplicar" className="hover:text-foreground">
              Por aplicar <strong className="tabular-nums text-foreground">{toApply}</strong>
            </a>
          ) : (
            <span>
              Por aplicar <strong className="tabular-nums text-foreground">{toApply}</strong>
            </span>
          )}
        </li>
        {manual > 0 && (
          <li>
            <a href="#pegar" className="hover:text-foreground">
              A mano <strong className="tabular-nums text-foreground">{manual}</strong>
            </a>
          </li>
        )}
        {canEdit && hasApply && toApply > 0 && canWrite && (
          <li>
            <Button asChild size="sm">
              <a href="#aplicar">Ir a aplicar</a>
            </Button>
          </li>
        )}
      </ul>
    </div>
  );
}

function ProposalRow({ p, cur, cols, selCol, editable, selectable, checked, onCheck, hasConv, pending, run }: {
  p: Row;
  cur: string | null;
  cols: number;
  selCol: boolean;
  editable: boolean;
  selectable: boolean;
  checked: boolean;
  onCheck: (v: boolean) => void;
  hasConv: boolean;
  pending: boolean;
  run: Run;
}) {
  const [expanded, setExpanded] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const review = p.kind === 'revisar_negativa';
  const detailId = `detalle-${p.id}`;
  const facts = [
    `${num(p.clicks)} clics`,
    hasConv ? `${num(p.conversions, 1)} conv.` : null,
    isCalm(p) ? 'puede quitar bastantes búsquedas: no se aplica desde aquí' : null,
    p.reviewOn ? `revisar el ${fmtDay(p.reviewOn)}` : null
  ].filter(Boolean);
  return (
    <>
      <tr className="border-t align-top">
        {selCol && (
          <td className="px-2 py-1.5 sm:px-3">
            {selectable && <input type="checkbox" className="mt-1 size-4" checked={checked} disabled={pending} onChange={(e) => onCheck(e.target.checked)} aria-label={`Elegir ${p.text}`} />}
          </td>
        )}
        <td className="min-w-0 px-2 py-1.5 sm:px-3">
          <code className="rounded bg-muted px-1.5 py-0.5 text-sm wrap-anywhere">{pasteSyntax(p.text, p.matchType)}</code>
          <span className="mt-0.5 block text-xs text-muted-foreground wrap-anywhere">
            {MATCH_LABEL[p.matchType] ?? p.matchType} · {p.campaignName ?? 'sin campaña'}
            <span className="lg:hidden"> · {p.motiveLabel}</span>
          </span>
          <span className="mt-1 flex flex-wrap gap-1 sm:hidden">
            <DecisionBadge p={p} />
            {isDelicate(p) && <RiskBadge p={p} />}
          </span>
        </td>
        <td className="hidden px-3 py-2 lg:table-cell">{p.motiveLabel}</td>
        <td className="px-2 py-1.5 text-right tabular-nums sm:px-3">{money(p.cost, cur)}</td>
        <td className="hidden px-3 py-2 text-right tabular-nums md:table-cell">{num(p.clicks)}</td>
        {hasConv && <td className="hidden px-3 py-2 text-right tabular-nums md:table-cell">{num(p.conversions, 1)}</td>}
        <td className="hidden px-3 py-2 sm:table-cell">
          <RiskBadge p={p} />
        </td>
        <td className="hidden px-3 py-2 sm:table-cell">
          <DecisionBadge p={p} />
        </td>
        <td className="px-2 py-1.5 sm:px-3">
          <div className="flex flex-wrap justify-end gap-1">
            {editable && p.decision !== 'aprobada' && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => decideAdsTermsAction([p.id], 'aprobada'), decisionNote(1, review), undefined, true)}>
                {review ? 'Mantener' : 'Aprobar'}
              </Button>
            )}
            {editable && p.decision !== 'excluida' && (
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  setExpanded(true);
                  setWhy(why === null ? '' : null);
                }}
              >
                {review ? 'Quitarla (a mano)' : 'Sacar'}
              </Button>
            )}
            <Button size="sm" variant="ghost" aria-expanded={expanded} aria-controls={expanded ? detailId : undefined} aria-label={`Detalle de ${p.text}`} onClick={() => setExpanded(!expanded)}>
              <ChevronDown className={expanded ? 'rotate-180' : undefined} aria-hidden />
            </Button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr id={detailId} className="bg-muted/30">
          <td colSpan={cols} className="px-4 py-3">
            <div className="space-y-2 text-sm">
              {p.reason && <p>{p.reason}</p>}
              <p className="text-xs text-muted-foreground">{facts.join(' · ')}</p>
              {p.decisionReason && (
                <p className="text-xs text-muted-foreground">
                  Motivo: {p.decisionReason}
                  {p.decidedBy ? ` (${p.decidedBy})` : ''}
                </p>
              )}
              {p.terms.length > 0 && (
                <div>
                  <p className="text-xs font-medium">
                    {p.terms.length} término{plural(p.terms.length)} que cubre
                  </p>
                  <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto text-xs">
                    {p.terms.map((t, i) => (
                      <li key={i}>
                        «{t.term}» · {money(t.cost, cur)} · {t.clicks} clics{t.conv ? ` · ${t.conv} conv.` : ''}
                        {t.judge ? ` · según la IA (${fmtPct(t.judge.confidence)} segura): ${t.judge.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {editable && p.decision !== 'pendiente' && (
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => decideAdsTermsAction([p.id], 'pendiente'))}>
                  Volver a pendiente
                </Button>
              )}
              {editable && why !== null && (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => decideAdsTermsAction([p.id], 'excluida', why || null));
                    setWhy(null);
                  }}
                >
                  <Input className="h-8 max-w-sm" placeholder="Por qué (opcional; el juez lo verá como criterio)" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} aria-label={`Por qué sacar ${p.text}`} />
                  <Button size="sm" type="submit" disabled={pending}>
                    Sacar del lote
                  </Button>
                  <Button size="sm" type="button" variant="ghost" disabled={pending} onClick={() => setWhy(null)}>
                    Cancelar
                  </Button>
                </form>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function ConfirmBox({ label, children, yes, onYes, onNo, pending, tone = 'warning' }: { label: string; children: ReactNode; yes: string; onYes: () => void; onNo: () => void; pending: boolean; tone?: 'warning' | 'muted' }) {
  return (
    <div role="group" aria-label={label} className={tone === 'warning' ? 'space-y-2 rounded-lg border bg-warning-soft p-3 text-sm' : 'space-y-2 rounded-lg border bg-muted/40 p-3 text-sm'}>
      {children}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending} onClick={onYes}>
          {yes}
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={onNo}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

/** Vista previa de lo elegido en una confirmación: las primeras negativas y cuántas más. */
function Preview({ rows }: { rows: ProposalView[] }) {
  const shown = rows.slice(0, 6);
  return (
    <ul className="flex flex-wrap gap-1">
      {shown.map((p) => (
        <li key={p.id}>
          <code className="rounded bg-card px-1.5 py-0.5 text-xs">{pasteSyntax(p.text, p.matchType)}</code>
        </li>
      ))}
      {rows.length > shown.length && <li className="text-xs text-muted-foreground">y {rows.length - shown.length} más</li>}
    </ul>
  );
}

type Confirm = { type: 'grupo'; motive: string } | { type: 'aprobar' } | { type: 'sacar' } | null;
type SortKey = 'cost' | 'clicks' | 'conversions';

function Proposals({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const b = view.batch!;
  const open = b.status === 'abierto';
  const cur = view.account.currency;
  const { pending, msg, run } = useAct();
  const undo = useUndo();
  const rows: Row[] = view.groups.flatMap((g) => g.proposals.map((p) => ({ ...p, motiveLabel: g.label })));
  const counts: Record<EstadoKey, number> = { pendiente: 0, aprobada: 0, excluida: 0, aplicada: 0 };
  for (const r of rows) counts[stateOf(r)]++;
  const hasConv = rows.some((r) => r.conversions > 0);
  const hasCalm = rows.some(isDelicate);
  const [estado, setEstado] = useState<'todas' | EstadoKey>(open && counts.pendiente > 0 ? 'pendiente' : 'todas');
  const [motivo, setMotivo] = useState('todos');
  const [riesgo, setRiesgo] = useState<'todos' | 'calma' | 'normal'>('todos');
  const [coste, setCoste] = useState(0);
  const [conv, setConv] = useState<'todas' | 'con' | 'sin'>('todas');
  const [sort, setSort] = useState<{ by: SortKey; dir: 1 | -1 }>({ by: 'cost', dir: -1 });
  const [page, setPage] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [why, setWhy] = useState('');
  // Móvil: los filtros secundarios van tras «Filtros (n)»; en sm+ siguen en línea como siempre.
  const [more, setMore] = useState(false);
  // Al cambiar un filtro se vacía la selección: nunca se decide sobre filas que ya no se ven.
  const filter =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
      setSel(new Set());
      setConfirm(null);
    };
  // Tras cada refresco, lo que ya no está pendiente sale de la selección (no vuelve a entrar en silencio si cambia).
  const eligibleKey = rows
    .filter(bulkEligible)
    .map((p) => p.id)
    .join(',');
  useEffect(() => {
    const ok = new Set(eligibleKey ? eligibleKey.split(',') : []);
    setSel((s) => {
      const n = new Set([...s].filter((id) => ok.has(id)));
      return n.size === s.size ? s : n;
    });
  }, [eligibleKey]);

  if (!rows.length)
    return (
      <Section title="Propuestas de negativas">
        <EmptyState icon={CircleCheck} title="Nada que proponer en este lote" description="Ningún término de este periodo tiene un motivo claro para ser negativa. Mira abajo los dudosos y los que hay que vigilar." className="py-8" />
      </Section>
    );

  const selectable = (p: ProposalView) => canEdit && open && bulkEligible(p);
  const editable = (p: ProposalView) => canEdit && open && !p.appliedAt;
  const filtered = rows
    .filter((r) => estado === 'todas' || stateOf(r) === estado)
    .filter((r) => motivo === 'todos' || r.motive === motivo)
    .filter((r) => riesgo === 'todos' || (riesgo === 'calma' ? isDelicate(r) : !isDelicate(r)))
    .filter((r) => r.cost >= coste)
    .filter((r) => !hasConv || conv === 'todas' || (conv === 'con' ? r.conversions > 0 : r.conversions <= 0))
    .sort((x, y) => (x[sort.by] - y[sort.by]) * sort.dir || x.text.localeCompare(y.text, 'es'));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const visible = filtered.slice(pg * PAGE, pg * PAGE + PAGE);
  const pageSelectable = visible.filter(selectable);
  const allOnPage = pageSelectable.length > 0 && pageSelectable.every((p) => sel.has(p.id));
  // Solo pendientes y a la vista: lo mismo se aprueba o se saca (y se recalcula al confirmar).
  const inView = new Set(filtered.map((p) => p.id));
  const chosen = canEdit && open ? bulkTargets(rows, sel, inView) : [];
  const selCol = canEdit && open;
  const cols = (selCol ? 1 : 0) + 7 + (hasConv ? 1 : 0);
  const toggle = (ids: string[], on: boolean) =>
    setSel((s) => {
      const n = new Set(s);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  const approveGroup = (g: Group) => {
    setConfirm(null);
    run(() => approveAdsTermGroupAction(b.id, g.motive), (r) => decisionNote(r.ids.length, reviewGroup(g)), (r) => undo.start(r.ids), true);
  };
  const groupAsk = confirm?.type === 'grupo' ? view.groups.find((g) => g.motive === confirm.motive) : undefined;
  const sortHead = (k: SortKey, label: string, cls = '') => (
    <th className={`px-3 py-2 text-right font-medium ${cls}`} aria-sort={sort.by === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="inline-flex items-center gap-0.5 hover:underline" onClick={() => setSort(sort.by === k ? { by: k, dir: sort.dir === 1 ? -1 : 1 } : { by: k, dir: -1 })}>
        {label}
        {sort.by === k && (sort.dir === 1 ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      </button>
    </th>
  );
  const total = rows.reduce((n, r) => n + r.cost, 0);
  // Filtros secundarios activos (el estado va siempre a la vista): indicador en «Filtros (n)» y «Limpiar filtros».
  const active = [motivo !== 'todos', hasCalm && riesgo !== 'todos', coste > 0, hasConv && conv !== 'todas'].filter(Boolean).length;
  const clearSecondary = () => {
    setMotivo('todos');
    setRiesgo('todos');
    setCoste(0);
    setConv('todas');
    setPage(0);
    setSel(new Set());
    setConfirm(null);
  };

  // Opciones por grupo (ADS-17): plegadas y DEBAJO de la tabla. Aprobar un grupo sin leer sus búsquedas no es lo primero.
  const groupOptions = (
    <details className="rounded-lg border text-sm" open={groupAsk ? true : undefined}>
      <summary className="cursor-pointer px-3 py-2 text-muted-foreground">
        Opciones por grupo <span className="tabular-nums">({view.groups.length})</span>
      </summary>
      <div className="space-y-2 border-t px-3 py-2">
        <ul className="divide-y">
          {view.groups.map((g) => (
            <li key={g.motive} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5">
              <span className="min-w-0">
                <WithTip tip={g.hint} label={`Qué es «${g.label}»`}>
                  <button type="button" className="text-left hover:underline" onClick={() => filter(setMotivo)(g.motive)} aria-pressed={motivo === g.motive}>
                    {g.label}
                  </button>
                </WithTip>{' '}
                <span className="text-xs text-muted-foreground tabular-nums">
                  {g.proposals.length} · {money(g.cost, cur)} · {g.pending} pendiente{plural(g.pending)}
                </span>
              </span>
              {canEdit && open && g.pending > 0 && (
                <Button size="sm" variant="outline" disabled={pending || Boolean(confirm)} onClick={() => (delicateGroup(g) ? setConfirm({ type: 'grupo', motive: g.motive }) : approveGroup(g))}>
                  Aprobar el grupo ({g.pending}){delicateGroup(g) ? '…' : ''}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {groupAsk && (
          <ConfirmBox label="Confirmar el grupo" yes={`Sí, aprobar las ${groupAsk.pending}`} onYes={() => approveGroup(groupAsk)} onNo={() => setConfirm(null)} pending={pending}>
            <p className="text-warning-strong">
              {groupAsk.motive === 'juez' ? 'Las propone la IA: lee la razón de cada una antes. ' : 'Hay frases que a veces venden: míralas antes. '}
              Se puede deshacer durante {UNDO_SECONDS} s.
            </p>
          </ConfirmBox>
        )}
      </div>
    </details>
  );

  return (
    <Section
      title="Propuestas de negativas"
      summary={`Búsquedas en las que dejarían de salir los anuncios · ${rows.length} · ${money(total, cur)}`}
      description={
        canEdit
          ? 'Una negativa impide que los anuncios salgan en esa búsqueda. Decide fila a fila o elige varias pendientes; las opciones por grupo van debajo de la tabla. Lo aprobado pasa a la lista para pegar y a «Aplicar», y se marca «aplicada» cuando aparece en el historial de cambios.'
          : 'Una negativa impide que los anuncios salgan en esa búsqueda. Aquí, las propuestas del lote con su gasto y su estado.'
      }
    >
      <div className="space-y-2">
        {/* Filtros en una línea: cambiar uno vacía la selección. En móvil, el estado a la vista y el resto tras «Filtros». */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <label className={FILTER}>
            Estado
            <select className={SEL_ESTADO} value={estado} onChange={(e) => filter(setEstado)(e.target.value as 'todas' | EstadoKey)}>
              <option value="todas">Todas ({rows.length})</option>
              {ESTADOS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label} ({counts[s.key]})
                </option>
              ))}
            </select>
          </label>
          <Button type="button" size="sm" variant="outline" className="sm:hidden" aria-expanded={more} aria-controls="terminos-filtros-secundarios" onClick={() => setMore(!more)}>
            <ListFilter aria-hidden /> Filtros
            {active > 0 && (
              <span className="tabular-nums">
                {' '}({active}<span className="sr-only"> activo{plural(active)}</span>)
              </span>
            )}
          </Button>
          <div id="terminos-filtros-secundarios" className={`${more ? 'grid' : 'hidden'} basis-full grid-cols-2 gap-2 sm:contents`}>
          <label className={FILTER2}>
            Motivo
            <select className={SEL2} value={motivo} onChange={(e) => filter(setMotivo)(e.target.value)}>
              <option value="todos">Todos</option>
              {view.groups.map((g) => (
                <option key={g.motive} value={g.motive}>
                  {g.label} ({g.proposals.length})
                </option>
              ))}
            </select>
          </label>
          {hasCalm && (
            <label className={FILTER2}>
              Riesgo
              <select className={SEL2} value={riesgo} onChange={(e) => filter(setRiesgo)(e.target.value as 'todos' | 'calma' | 'normal')}>
                <option value="todos">Todos</option>
                <option value="calma">Delicadas (IA o con calma)</option>
                <option value="normal">Sin riesgo señalado</option>
              </select>
            </label>
          )}
          <label className={FILTER2}>
            Gasto
            <select className={SEL2} value={coste} onChange={(e) => filter(setCoste)(Number(e.target.value))}>
              {COST_STEPS.map((c) => (
                <option key={c} value={c}>
                  {c === 0 ? 'Cualquiera' : `≥ ${money(c, cur)}`}
                </option>
              ))}
            </select>
          </label>
          {hasConv && (
            <label className={FILTER2}>
              Conversiones
              <select className={SEL2} value={conv} onChange={(e) => filter(setConv)(e.target.value as 'todas' | 'con' | 'sin')}>
                <option value="todas">Todas</option>
                <option value="con">Con conversiones</option>
                <option value="sin">Sin conversiones</option>
              </select>
            </label>
          )}
          </div>
          {active > 0 && (
            <Button type="button" size="sm" variant="link" className="h-8 px-0" onClick={clearSecondary}>
              Limpiar filtros
            </Button>
          )}
          {/* El recuento va solo en sm+: en móvil ya lo dicen la cabecera y la paginación. */}
          <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
            {filtered.length} de {rows.length}
          </span>
        </div>

        {/* Revisión múltiple: solo negativas PENDIENTES a la vista; la barra aparece al elegir. Confirma y se puede deshacer. */}
        {selCol && chosen.length > 0 && (
          <div role="group" aria-label="Decidir las elegidas" className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5 text-sm">
            <span className="tabular-nums">
              {chosen.length} pendiente{plural(chosen.length)} elegida{plural(chosen.length)}
            </span>
            <Button size="sm" disabled={pending || Boolean(confirm)} onClick={() => setConfirm({ type: 'aprobar' })}>
              Aprobar elegidas ({chosen.length})…
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending || Boolean(confirm)}
              onClick={() => {
                setWhy('');
                setConfirm({ type: 'sacar' });
              }}
            >
              Sacar elegidas ({chosen.length})…
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setSel(new Set())}>
              <X aria-hidden /> Quitar la selección
            </Button>
          </div>
        )}
        {confirm?.type === 'aprobar' && chosen.length > 0 && (
          <ConfirmBox
            label="Confirmar las elegidas"
            yes={`Sí, aprobar las ${chosen.length}`}
            pending={pending}
            onNo={() => setConfirm(null)}
            onYes={() => {
              // Se recalcula ahora: solo lo que sigue pendiente y a la vista (nunca una sacada ni una aprobada).
              const ids = bulkTargets(rows, sel, inView).map((p) => p.id);
              setConfirm(null);
              if (!ids.length) return;
              run(
                () => decideAdsTermsAction(ids, 'aprobada'),
                approvedNote(ids.length),
                () => {
                  undo.start(ids);
                  setSel(new Set());
                },
                true
              );
            }}
          >
            <p className="text-warning-strong">
              Aprobar {chosen.length} negativa{plural(chosen.length)} pendiente{plural(chosen.length)}.
              {chosen.some(isDelicate) && ` ${delicateNote(chosen.filter(isDelicate).length)}`} Se puede deshacer durante {UNDO_SECONDS} s.
            </p>
            <Preview rows={chosen} />
          </ConfirmBox>
        )}
        {confirm?.type === 'sacar' && chosen.length > 0 && (
          <ConfirmBox
            label="Confirmar sacar las elegidas"
            tone="muted"
            yes={`Sí, sacar las ${chosen.length}`}
            pending={pending}
            onNo={() => setConfirm(null)}
            onYes={() => {
              const ids = bulkTargets(rows, sel, inView).map((p) => p.id);
              setConfirm(null);
              if (!ids.length) return;
              run(() => decideAdsTermsAction(ids, 'excluida', why || null), undefined, () => setSel(new Set()));
            }}
          >
            <p>Sacar {chosen.length} del lote. El motivo vale para todas y el juez lo verá como criterio.</p>
            <Preview rows={chosen} />
            <Input className="h-8 max-w-sm" placeholder="Por qué (opcional)" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} aria-label="Por qué sacar las elegidas" />
          </ConfirmBox>
        )}
        {(msg || undo.undo) && (
          <div className="flex flex-wrap items-center gap-2">
            <Flash msg={msg} />
            {undo.undo && (
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  // Solo lo que esa aprobación pasó de pendiente a aprobada y sigue así: no toca otras decisiones.
                  const ids = undoTargets(undo.undo!.ids, rows);
                  undo.clear();
                  if (ids.length) run(() => decideAdsTermsAction(ids, 'pendiente'), 'Deshecho: vuelven a pendiente.');
                }}
              >
                <Undo2 aria-hidden /> Deshacer ({undo.undo.secs} s)
              </Button>
            )}
          </div>
        )}

        {/* Tabla de altura acotada con cabecera fija: la página no crece con el lote. */}
        <div className="max-h-[min(32rem,70vh)] overflow-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Negativas propuestas del lote</caption>
            <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
              <tr>
                {selCol && (
                  <th className="w-8 px-3 py-2">
                    <input type="checkbox" className="size-4 align-middle" checked={allOnPage} disabled={!pageSelectable.length || pending} onChange={(e) => toggle(pageSelectable.map((p) => p.id), e.target.checked)} aria-label="Elegir las pendientes de esta página" />
                  </th>
                )}
                <th className="px-3 py-2 font-medium">
                  <WithTip tip="La búsqueda en la que dejarían de salir los anuncios. Entre comillas, de frase; entre corchetes, exacta." label="Qué es una negativa">
                    Negativa
                  </WithTip>
                </th>
                <th className="hidden px-3 py-2 font-medium lg:table-cell">Motivo</th>
                {sortHead('cost', 'Gasto')}
                {sortHead('clicks', 'Clics', 'hidden md:table-cell')}
                {hasConv && sortHead('conversions', 'Conv.', 'hidden md:table-cell')}
                <th className="hidden px-3 py-2 font-medium sm:table-cell">
                  <WithTip tip="«Con calma»: puede quitar bastantes búsquedas y no se aplica con un clic. «IA»: la propone el juez; lee su razón en el detalle. «Bajo»: clasificada R1. «—»: sin dato de riesgo.">Riesgo</WithTip>
                </th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Estado</th>
                <th className="px-3 py-2 text-right font-medium">
                  <span className="sr-only">Acciones y detalle</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <ProposalRow
                  key={p.id}
                  p={p}
                  cur={cur}
                  cols={cols}
                  selCol={selCol}
                  editable={editable(p)}
                  selectable={selectable(p)}
                  checked={sel.has(p.id)}
                  onCheck={(v) => toggle([p.id], v)}
                  hasConv={hasConv}
                  pending={pending}
                  run={run}
                />
              ))}
              {!visible.length && (
                <tr>
                  <td colSpan={cols} className="px-4 py-6 text-center text-sm text-muted-foreground">
                    Ninguna con estos filtros.{' '}
                    <Button
                      size="sm"
                      variant="link"
                      onClick={() => {
                        filter(setEstado)('todas');
                        setMotivo('todos');
                        setRiesgo('todos');
                        setCoste(0);
                        setConv('todas');
                      }}
                    >
                      Ver todas
                    </Button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground tabular-nums">
              {pg * PAGE + 1}–{Math.min(filtered.length, (pg + 1) * PAGE)} de {filtered.length}
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={pg === 0} onClick={() => setPage(pg - 1)}>
                Anterior
              </Button>
              <Button size="sm" variant="outline" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>
                Siguiente
              </Button>
            </div>
          </div>
        )}
        {groupOptions}
        {(b.summary?.blocked?.length ?? 0) > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">No propuestas porque bloquearían algo bueno ({b.summary.blocked.length})</summary>
            <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-xs text-muted-foreground">
              {b.summary.blocked.map((x, i) => (
                <li key={i}>
                  {x.text} en {x.campaign}: {x.by}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Section>
  );
}

function Header({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const [ask, setAsk] = useState(false);
  const b = view.batch;
  const s = b?.summary;
  const c = view.calibration;
  const cur = view.account.currency;
  const errs = Object.entries(view.source.extraErrors ?? {});
  return (
    <Section title="Estado del lote" description="Qué se revisó, con qué datos y qué no se pudo mirar. Nada de esto toca Google Ads.">
      <div className="space-y-2 text-sm">
        {b ? (
          <p>
            Lote del {fmtWhen(b.createdAt)} ({b.auto ? 'automático' : 'a mano'}), términos del {fmtDay(b.periodFrom)} al {fmtDay(b.periodTo)}:{' '}
            <strong>{s?.reviewedTerms ?? 0} términos</strong> con {money(s?.reviewedCost ?? 0, cur)}.{' '}
            <Badge tone={b.status === 'abierto' ? 'warning' : 'neutral'}>{b.status === 'abierto' ? 'abierto' : b.status === 'cerrado' ? 'cerrado: todo decidido' : 'sustituido'}</Badge>
          </p>
        ) : (
          <p>Todavía no hay lote en esta cuenta.</p>
        )}
        <p className="text-muted-foreground">
          Próximo lote: {view.source.nextBatchOn ? fmtDay(view.source.nextBatchOn) : 'cuando haya términos descargados'} (A y B cada 7 días, C cada 14). Términos descargados: {view.source.lastOkAt ? `al día (${fmtWhen(view.source.lastOkAt)})` : 'todavía no'}
          {view.source.historyFrom ? `, guardados desde el ${fmtDay(view.source.historyFrom)}` : ''}.
        </p>
        {view.source.lastError && <p className="text-destructive">Error de la descarga de términos: {view.source.lastError}</p>}
        {errs.length > 0 && <p className="text-muted-foreground">Sin datos de {errs.map(([k, v]) => `${k === 'pmax' ? 'términos de PMax' : k === 'origen' ? 'origen del emparejamiento' : 'palabras clave'} (${v})`).join('; ')}.</p>}
        {s?.hidden && s.hidden.total > 0 && (
          <p className="text-muted-foreground">
            Gasto sin término visible (privacidad de Google): {money(s.hidden.hidden, cur)} de {money(s.hidden.total, cur)} en Búsqueda ({pct(s.hidden.share)}). Esos términos no se pueden revisar.
          </p>
        )}
        {s?.measurementBroken &&
          (s.measurement?.branch === 'inflada' ? (
            <p className="text-warning-strong">La cuenta cuenta conversiones de más (hallazgo «Medición rota»): este lote no trae propuestas por estadística, pero sí las de la IA y las de intención (contar de más no hace que un término parezca sin resultados).</p>
          ) : (
            <p className="text-warning-strong">La medición de la cuenta está rota ({s.measurement?.branch === 'ambas' ? 'hay acciones que no cuentan y otras que cuentan de más' : 'los contactos han dejado de contarse'}; hallazgo «Medición rota»): este lote no trae propuestas de la IA ni por estadística, solo las de intención.</p>
          ))}
        {s && (
          <p className="text-muted-foreground">
            CPL máximo de referencia: {s.cpl.value !== null ? `${money(s.cpl.value, cur)} (${s.cpl.note})` : `sin CPL (${s.cpl.note}): sin propuestas por estadística`}.
          </p>
        )}
        {s && (
          <details className="text-muted-foreground">
            <summary className="cursor-pointer">Detalles técnicos del lote</summary>
            <div className="mt-1 space-y-1">
              <p>
                Estadística:{' '}
                {c?.enabled ? `activa con umbral ${c.threshold}; la simulación previa dice que negativizaría el ${pct(c.falsePositive)} de los términos que convierten justo en objetivo en un año (tope 10 %)${c.replay ? `; en los ${c.historyDays} días guardados habría propuesto ${c.replay.proposed} términos y ${c.replay.laterConverted} convirtieron después (indicativo)` : ''}` : `no se usa (${c?.reason ?? s.stat.reason ?? 'sin simular todavía'})`}.
              </p>
              <p>
                IA que juzga los términos (modelo pequeño):{' '}
                {s.judge.mode === 'simulado' ? 'simulado (sin gasto)' : s.judge.mode === 'real' ? `${s.judge.asked} preguntados en ${s.judge.calls} llamadas, ${s.judge.cached} de la caché${s.judge.failed ? `, ${s.judge.failed} llamadas fallidas` : ''}${typeof s.judge.costUsd === 'number' ? `, ${num(s.judge.costUsd, 3)} $ de IA` : ''}` : `apagado (${s.judge.reason})`}
                {s.judge.capped > 0 && s.judge.mode === 'real' ? `; quedan ${s.judge.capped} términos de la cola por juzgar: entran en el siguiente lote` : ''}. Parecido con los protegidos (embeddings): {s.embeddings.used ? (s.embeddings.simHigh !== null ? `umbral de la cuenta ${num(s.embeddings.simHigh, 2)}` : 'sin umbral (pocos protegidos para calcularlo)') : s.embeddings.error ? `no disponible (${s.embeddings.error})` : 'no usado'}.
              </p>
            </div>
          </details>
        )}
        {canEdit && (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => runAdsTermsNowAction(view.account.id, 'descargar'))}>
              <RefreshCw aria-hidden /> Descargar términos ahora
            </Button>
            {view.source.lastOkAt && (
              <Button size="sm" variant="outline" disabled={pending || ask} onClick={() => (b && b.status === 'abierto' ? setAsk(true) : run(() => runAdsTermsNowAction(view.account.id, 'lote')))}>
                <ListFilter aria-hidden /> {b && b.status === 'abierto' ? 'Rehacer el lote…' : 'Crear el lote ahora'}
              </Button>
            )}
          </div>
        )}
        {/* Confirmación propia (AP-08): sin la ventana del navegador. */}
        {ask && (
          <ConfirmBox
            label="Confirmar rehacer el lote"
            tone="muted"
            yes="Sí, rehacer el lote"
            pending={pending}
            onNo={() => setAsk(false)}
            onYes={() => {
              setAsk(false);
              run(() => runAdsTermsNowAction(view.account.id, 'lote'));
            }}
          >
            <p>¿Rehacer el lote? Lo aprobado sin aplicar se conserva; lo pendiente se vuelve a calcular.</p>
          </ConfirmBox>
        )}
        <Flash msg={msg} />
      </div>
    </Section>
  );
}

/** «Rehacer el lote» vive en la vista «Listas y estado»: quien añade a una lista desde otra vista tiene el camino a mano. */
function RedoHint({ accountId }: { accountId: string }) {
  return (
    <p className="text-xs text-muted-foreground">
      Lo que protejas o añadas a «no ofrece» cuenta desde el próximo lote, o antes con «Rehacer el lote» en{' '}
      <Link href={terminosHref(accountId, 'listas')} scroll={false} className="underline underline-offset-2 hover:text-foreground">
        Listas y estado
      </Link>
      .
    </p>
  );
}

function InfoLists({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const s = view.batch?.summary;
  if (!s) return null;
  const keys: InfoGroup[] = ['dudoso', 'vigilar', 'protegido'];
  return (
    <Section
      title="Sin propuesta"
      description={
        canEdit
          ? 'Dudosos (decide tú), los que hay que vigilar y los protegidos (ninguna negativa puede tocarlos). Protege un término: cuenta desde el próximo lote o con «Rehacer el lote».'
          : 'Dudosos, los que hay que vigilar y los protegidos (ninguna negativa puede tocarlos).'
      }
    >
      <div className="space-y-3">
        {keys.map((k) => {
          const g = s.info?.[k];
          if (!g || !g.count) return null;
          return (
            <details key={k} className="rounded-lg border">
              <summary className="cursor-pointer px-4 py-2">
                <strong>{INFO_GROUPS[k]}</strong> <span className="text-sm text-muted-foreground">· {g.count} · {money(g.cost, view.account.currency)}</span>
              </summary>
              <ul className="max-h-72 divide-y overflow-y-auto border-t text-sm">
                {g.items.map((t, i) => (
                  <li key={i} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2">
                    <span className="min-w-0">
                      «{t.term}» <span className="text-xs text-muted-foreground">· {money(t.cost, view.account.currency)} · {t.clicks} clics{t.conv ? ` · ${t.conv} conv.` : ''}</span>
                      <span className="block text-xs text-muted-foreground">{t.reason}</span>
                    </span>
                    {canEdit && k !== 'protegido' && (
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => addAdsTermListAction(view.account.id, 'protegido', t.term))}>
                        <ShieldCheck aria-hidden /> Proteger
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
        {canEdit && <RedoHint accountId={view.account.id} />}
        <Flash msg={msg} />
      </div>
    </Section>
  );
}

function Output({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  const { pending, msg, run } = useAct();
  const [ask, setAsk] = useState(false);
  const b = view.batch;
  const sim = view.account.simulated;
  const count = view.output.count;
  // En simulación no se invita a pegar ni a marcar como pegado: no hay cuenta real detrás.
  const canMark = canEdit && !sim && b?.status === 'abierto' && count > 0;
  // Lo marcado a mano en el lote vigente (abierto, o cerrado por la propia marca) se puede desmarcar.
  const byHand = view.groups.reduce((n, g) => n + g.proposals.filter((p) => p.byHand).length, 0);
  const canUnmark = canEdit && byHand > 0 && (b?.status === 'abierto' || b?.status === 'cerrado');
  const unmark = canUnmark ? (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>
        {byHand} marcada{plural(byHand)} a mano, sin verificar: no cuenta{plural(byHand, '', 'n')} en el informe ni en lo medible hasta que el historial la{plural(byHand)} vea.
      </span>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => b && run(() => unmarkAdsTermsPastedAction(b.id))}>
        <Undo2 aria-hidden /> Quitar la marca
      </Button>
    </div>
  ) : null;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied('error');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([view.output.csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `negativas-${view.account.customerIdLabel}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // ADS-17: sin nada que pegar, una sola línea (no un bloque con cabecera y relleno).
  if (!count)
    return (
      <section aria-labelledby="pegar-titulo" className="space-y-1 rounded-xl border bg-card px-5 py-2.5 text-sm shadow-xs">
        <p>
          <strong id="pegar-titulo">{sim ? 'Lista de negativas' : 'Lista para pegar'}</strong> <span className="text-muted-foreground">· nada aprobado pendiente</span>
        </p>
        {unmark}
        <Flash msg={msg} />
      </section>
    );
  return (
    <Section
      title={sim ? 'Lista de negativas (vista previa)' : 'Lista para pegar'}
      summary={count ? `${count} aprobada${plural(count)} sin aplicar, por campaña` : undefined}
      description={
        sim
          ? 'Cuenta simulada: la lista solo enseña el formato. No corresponde a ninguna cuenta real.'
          : canEdit
            ? 'Lo aprobado y aún sin aplicar, por campaña. Pégalo en Google Ads (Palabras clave → Palabras clave negativas de cada campaña) o importa el CSV en Google Ads Editor.'
            : 'Lo aprobado y aún sin aplicar, por campaña, en el formato de Google Ads.'
      }
    >
        <div className="space-y-2">
          {sim && (
            <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> Simulada: vista previa del formato, sin cuenta real detrás.
            </p>
          )}
          <textarea readOnly className="h-28 w-full rounded-md border bg-muted/30 p-2 font-mono text-sm" value={view.output.paste} aria-label={sim ? 'Vista previa de las negativas (simulada)' : 'Negativas para pegar'} />
          {!sim && (
            <>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => copy(view.output.paste, 'texto')}>
                  <ClipboardCopy aria-hidden /> Copiar ({count})
                </Button>
                <Button size="sm" variant="outline" onClick={download}>
                  <Download aria-hidden /> CSV para Editor
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={view.googleAdsUrl} target="_blank" rel="noreferrer noopener">
                    <ExternalLink aria-hidden /> Abrir Google Ads (comprueba arriba que estás en {view.account.customerIdLabel})
                  </a>
                </Button>
                <AccountIdCopy label={view.account.customerIdLabel} />
              </div>
              {copied && <p className="text-sm text-muted-foreground">{copied === 'error' ? 'No se pudo copiar: selecciona el texto y cópialo a mano.' : 'Copiado.'}</p>}
              {canEdit && <p className="text-xs text-muted-foreground">Formato del CSV y enlace por verificar con Editor y una cuenta real. Si una negativa no se cierra sola en un par de días, márcala con el botón de abajo.</p>}
            </>
          )}
          {canMark && !ask && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsk(true)}>
              <ClipboardCheck aria-hidden /> Marcar como pegadas a mano…
            </Button>
          )}
          {ask && (
            <ConfirmBox
              label="Confirmar pegadas a mano"
              tone="muted"
              yes="Sí, ya están pegadas"
              pending={pending}
              onNo={() => setAsk(false)}
              onYes={() => {
                setAsk(false);
                if (b) run(() => markAdsTermsPastedAction(b.id));
              }}
            >
              <p>
                ¿Ya pegaste en Google Ads las {count} de la lista? Quedarán como «pegadas a mano, sin verificar» con tu nombre y la fecha de hoy. El lote se cierra si no queda nada pendiente. Se puede quitar la marca mientras sea el lote vigente. <strong>No se escribe nada en Google Ads.</strong>
              </p>
            </ConfirmBox>
          )}
          {unmark}
          <Flash msg={msg} />
        </div>
    </Section>
  );
}

const SORT_LABEL: Record<FragmentSort, string> = { fragment: 'Fragmento', terms: 'Términos', cost: 'Gasto', clicks: 'Clics', conversions: 'Conv.', cpl: 'Coste/conv.' };

/** Lote 6A (G6): fragmentos de 1 y 2 palabras del periodo del lote, ordenables. Añadir a una lista no toca Google Ads. */
function Fragments({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const [by, setBy] = useState<FragmentSort>('cost');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [words, setWords] = useState<0 | 1 | 2>(0);
  const [all, setAll] = useState(false);
  const f = view.fragments;
  if (!f) return null;
  const cur = view.account.currency;
  const sorted = sortFragments(f.rows.filter((r) => !words || r.words === words), by, dir);
  const rows = all ? sorted : sorted.slice(0, 40);
  const head = (k: FragmentSort, right = true) => (
    <th className={`px-2 py-1.5 font-medium ${right ? 'text-right' : ''}`} aria-sort={by === k ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        className="inline-flex items-center gap-0.5 hover:underline"
        onClick={() => {
          if (by === k) setDir(dir === 'asc' ? 'desc' : 'asc');
          else {
            setBy(k);
            setDir(k === 'fragment' || k === 'cpl' ? 'asc' : 'desc');
          }
        }}
      >
        {SORT_LABEL[k]}
        {by === k && (dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      </button>
    </th>
  );
  return (
    <Section
      title="Fragmentos de los términos"
      description={`Palabras y pares de palabras que se repiten en los términos del ${fmtDay(f.from)} al ${fmtDay(f.to)}. Aquí se ven patrones que la regla no propone (solo propone los que pasan su umbral).${canEdit ? ' Añadir a una lista no toca Google Ads: cuenta desde el próximo lote o con «Rehacer el lote».' : ''}`}
    >
      {!f.rows.length ? (
        <p className="text-sm text-muted-foreground">Ningún fragmento se repite en dos o más términos de este periodo ({f.termCount} términos).</p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Mostrar:</span>
            {([0, 1, 2] as const).map((w) => (
              <Button key={w} size="sm" variant={words === w ? 'default' : 'outline'} onClick={() => setWords(w)} aria-pressed={words === w}>
                {w === 0 ? 'Todos' : w === 1 ? 'Una palabra' : 'Dos palabras'}
              </Button>
            ))}
            <span className="text-xs text-muted-foreground">
              {f.total > f.shown ? `Los ${f.shown} de más gasto de ${f.total} fragmentos` : `${f.total} fragmento${plural(f.total)}`} en {f.termCount} términos.
            </span>
          </div>
          {/* Altura acotada con cabecera fija: «Ver los N» no alarga la página. */}
          <div className="max-h-[min(28rem,60vh)] overflow-auto rounded-lg border">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
                <tr>
                  {head('fragment', false)}
                  {head('terms')}
                  {head('cost')}
                  {head('clicks')}
                  {head('conversions')}
                  {head('cpl')}
                  <th className="px-2 py-1.5 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.fragment} className="border-t">
                    <td className="px-2 py-1.5">
                      «{r.fragment}» {r.list && <Badge tone="outline">{r.list === 'no_ofrece' ? 'en «no ofrece»' : 'protegido'}</Badge>}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.terms}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(r.cost, cur)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{num(r.clicks)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{num(r.conversions, 1)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{r.conversions > 0 ? money(r.cost / r.conversions, cur) : <span className="text-muted-foreground">sin conv.</span>}</td>
                    <td className="px-2 py-1.5 text-right">
                      {canEdit && !r.list && (
                        <span className="inline-flex gap-1">
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => addAdsTermListAction(view.account.id, 'no_ofrece', r.fragment))}>
                            No ofrece
                          </Button>
                          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => addAdsTermListAction(view.account.id, 'protegido', r.fragment))}>
                            <ShieldCheck aria-hidden /> Proteger
                          </Button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sorted.length > rows.length && (
            <Button size="sm" variant="outline" onClick={() => setAll(true)}>
              Ver los {sorted.length}
            </Button>
          )}
          {canEdit && <RedoHint accountId={view.account.id} />}
          <Flash msg={msg} />
        </div>
      )}
    </Section>
  );
}

function Lists({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const [val, setVal] = useState<Record<string, string>>({ no_ofrece: '', protegido: '' });
  const block = (kind: 'no_ofrece' | 'protegido', title: string, hint: string) => {
    const items = view.lists.filter((l) => l.kind === kind);
    return (
      <div className="space-y-2">
        <p className="text-sm">
          <strong>{title}</strong> <span className="text-xs text-muted-foreground">{hint}</span>
        </p>
        {items.length ? (
          <ul className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
            {items.map((l) => (
              <li key={l.id}>
                <Badge tone="outline">
                  {l.value}
                  {canEdit && (
                    <button type="button" className="ml-1" aria-label={`Quitar ${l.value}`} disabled={pending} onClick={() => run(() => removeAdsTermListAction(view.account.id, l.id), 'Quitado de la lista.')}>
                      <X className="size-3" aria-hidden />
                    </button>
                  )}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Vacía.</p>
        )}
        {canEdit && (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!val[kind].trim()) return;
              run(() => addAdsTermListAction(view.account.id, kind, val[kind]));
              setVal({ ...val, [kind]: '' });
            }}
          >
            <Input className="h-8 max-w-xs" value={val[kind]} onChange={(e) => setVal({ ...val, [kind]: e.target.value })} placeholder={kind === 'no_ofrece' ? 'p. ej. calderas' : 'p. ej. urgencias 24 horas'} maxLength={120} aria-label={title} />
            <Button size="sm" variant="outline" type="submit" disabled={pending}>
              Añadir
            </Button>
          </form>
        )}
      </div>
    );
  };
  return (
    <Section title="Listas de la cuenta" description={canEdit ? 'Lo que el cliente no ofrece y los términos protegidos a mano. Las usa el próximo lote (o «Rehacer el lote», en el bloque de abajo).' : 'Lo que el cliente no ofrece y los términos protegidos. Las usa el próximo lote.'}>
      <div className="grid gap-4 md:grid-cols-2">
        {block('no_ofrece', 'No ofrece', 'Una palabra o frase: los términos que la contengan se proponen como negativa de frase.')}
        {block('protegido', 'Protegidos', 'Ninguna negativa podrá tocar un término que contenga esto.')}
      </div>
      <Flash msg={msg} />
    </Section>
  );
}

export function TermBatch({ view, canEdit, apply = null, vista = 'lote', applyInfo }: { view: TermBatchView; canEdit: boolean; apply?: ReactNode; vista?: TerminosVista; applyInfo?: ApplyInfo }) {
  if (vista === 'explorar')
    return (
      <div className="space-y-6">
        {view.fragments ? (
          <Block id="fragmentos">
            <Fragments view={view} canEdit={canEdit} />
          </Block>
        ) : (
          <EmptyState icon={ListFilter} title="Sin fragmentos todavía" description="Los fragmentos salen de los términos del periodo del lote: aparecerán cuando haya un lote." className="py-8" />
        )}
        {/* La tabla de términos en crudo no se duplica aquí: es el nivel «Términos de búsqueda» de Rendimiento. */}
        <p className="text-sm">
          <Link href={perfHref(view.account.id, 'terminos', 30)} className="font-medium underline underline-offset-2">
            Ver todos los términos con sus cifras
          </Link>{' '}
          <span className="text-muted-foreground">(Rendimiento → Términos de búsqueda)</span>
        </p>
      </div>
    );
  if (vista === 'listas')
    return (
      <div className="space-y-6">
        <Block id="listas">
          <Lists view={view} canEdit={canEdit} />
        </Block>
        {/* Aquí el estado va abierto: es la pregunta de esta vista. */}
        <Block id="estado-lote">
          <Header view={view} canEdit={canEdit} />
        </Block>
      </div>
    );
  if (!view.batch)
    return (
      <div className="space-y-6">
        <Block id="estado-lote">
          <Header view={view} canEdit={canEdit} />
        </Block>
        <EmptyState
          icon={ListFilter}
          title="Sin lote todavía"
          description={
            canEdit
              ? view.source.lastOkAt
                ? 'Los términos ya están descargados: crea el lote con el botón de arriba o espera a que se cree solo.'
                : 'El lote se crea solo cuando se descargan los términos (cada día). Puedes descargarlos ahora con el botón de arriba.'
              : 'El lote se crea solo cuando se descargan los términos (cada día).'
          }
          className="py-8"
        />
      </div>
    );
  // Orden de trabajo (lote 6A, U13): decidir → pegar → aplicar → sin propuesta. La franja de arriba lleva a cada paso.
  return (
    <div className="space-y-4">
      <NextStep view={view} canEdit={canEdit} hasApply={Boolean(apply)} applyInfo={applyInfo} />
      <Block id="propuestas">
        <Proposals view={view} canEdit={canEdit} />
      </Block>
      <Block id="pegar">
        <Output view={view} canEdit={canEdit} />
      </Block>
      {apply && <Block id="aplicar">{apply}</Block>}
      {view.batch.summary && (
        <Block id="sin-propuesta">
          <InfoLists view={view} canEdit={canEdit} />
        </Block>
      )}
    </div>
  );
}
