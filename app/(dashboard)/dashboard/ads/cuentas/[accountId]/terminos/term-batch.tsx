'use client';

// Google Ads · Lote de términos (paso 4; diseño §14.8). Grupos por motivo con recuento y gasto, «Aprobar el grupo», sacar
// excepciones (con motivo opcional, que el juez verá como decisión previa), protegidos / dudosos / vigilar sin propuesta,
// salida lista para pegar y CSV para Google Ads Editor, y las listas de la cuenta («no ofrece» y «protegidos»). Quien
// solo puede ver, ve sin botones. Nada escribe en Google Ads.
// 5C: formato común, sin códigos del catálogo a la vista; lo técnico del lote (estadística, IA, embeddings) va plegado
// en «Detalles técnicos del lote».
// Lote 6A (U13, G6): en el orden de trabajo (propuestas → lista para pegar y «Aplicar» → sin propuesta → fragmentos → listas
// → estado plegado); el botón del grupo fuera del `<summary>`; los grupos delicados (juez e IA, y los que llevan frases que a
// veces venden) piden confirmación, y todo grupo aprobado se puede deshacer durante 10 s; «Marcar como pegadas a mano»
// (solo anota la fecha y quién: no escribe en Google Ads); y la tabla de fragmentos de 1 y 2 palabras, ordenable.
// Lote final: lo marcado a mano sale como «a mano, sin verificar» hasta que el historial lo vea, y «Quitar la marca» lo
// devuelve a «por pegar» mientras el lote sea el vigente.
// Tanda 2 del piloto PA-PRES-01 (3 dic 2026): tres vistas con `?vista=` (lib/ads/vistas.ts, `TERMINOS_VISTAS`), cada pieza
// en su `Block`: «Lote» (propuestas → lista para pegar → aplicar → sin propuesta, el mismo orden de trabajo), «Explorar»
// (fragmentos y el enlace a todos los términos en Rendimiento) y «Listas y estado» (listas de la cuenta y estado del lote,
// abierto). No se quita ninguna pieza ni ninguna acción; «Rehacer el lote» confirma en la propia página.
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, CircleCheck, ClipboardCheck, ClipboardCopy, Download, ExternalLink, ListFilter, RefreshCw, ShieldCheck, TriangleAlert, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Block } from '@/app/(dashboard)/dashboard/ads/block';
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

function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = <T extends object>(fn: () => Promise<({ ok: true; message?: string } & T) | { ok: false; error: string }>, okText?: string, onOk?: (r: { ok: true; message?: string } & T) => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg({ ok: true, text: ('message' in r && r.message) || okText || 'Hecho.' });
        onOk?.(r);
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });
  return { pending, msg, run };
}

function DecisionBadge({ p }: { p: ProposalView }) {
  if (p.appliedAt && p.byHand) return <Badge tone="warning">pegada a mano {fmtDay(p.appliedAt)} · sin verificar</Badge>;
  if (p.appliedAt) return <Badge tone="success">aplicada {fmtDay(p.appliedAt)}{p.appliedBy ? ` · ${p.appliedBy}` : ''}</Badge>;
  if (p.decision === 'aprobada') return <Badge tone="info">aprobada · por pegar</Badge>;
  if (p.decision === 'excluida') return <Badge tone="neutral">sacada</Badge>;
  return <Badge tone="warning">{DECISION_LABEL[p.decision] ?? p.decision}</Badge>;
}

function ProposalRow({ p, cur, canEdit, open }: { p: ProposalView; cur: string | null; canEdit: boolean; open: boolean }) {
  const { pending, msg, run } = useAct();
  const [why, setWhy] = useState<string | null>(null);
  const editable = canEdit && open && !p.appliedAt;
  return (
    <li className="space-y-1.5 px-5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <code className="rounded bg-muted px-1.5 py-0.5 text-sm">{pasteSyntax(p.text, p.matchType)}</code>{' '}
          <span className="text-xs text-muted-foreground">
            {MATCH_LABEL[p.matchType] ?? p.matchType} · campaña {p.campaignName ?? '—'} · {money(p.cost, cur)} · {p.clicks} clics{p.risk === 'R2' || p.risk === 'R3' ? ' · puede quitar bastantes búsquedas: míralo con calma (se pega a mano)' : ''}
            {p.reviewOn ? ` · revisar el ${fmtDay(p.reviewOn)}` : ''}
          </span>
          {p.reason && <p className="text-sm text-muted-foreground">{p.reason}</p>}
        </div>
        <DecisionBadge p={p} />
      </div>
      {p.terms.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">
            {p.terms.length} término{p.terms.length === 1 ? '' : 's'} que cubre
          </summary>
          <ul className="mt-1 space-y-0.5 text-xs">
            {p.terms.map((t, i) => (
              <li key={i}>
                «{t.term}» · {money(t.cost, cur)} · {t.clicks} clics{t.conv ? ` · ${t.conv} conv.` : ''}
                {t.judge ? ` · según la IA (${fmtPct(t.judge.confidence)} segura): ${t.judge.reason}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
      {p.decisionReason && <p className="text-xs text-muted-foreground">Motivo: {p.decisionReason}{p.decidedBy ? ` (${p.decidedBy})` : ''}</p>}
      {editable && (
        <div className="flex flex-wrap items-center gap-1.5">
          {p.decision !== 'aprobada' && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => decideAdsTermsAction([p.id], 'aprobada'))}>
              {p.kind === 'revisar_negativa' ? 'Mantener' : 'Aprobar'}
            </Button>
          )}
          {p.decision !== 'excluida' && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setWhy(why === null ? '' : null)}>
              {p.kind === 'revisar_negativa' ? 'Quitarla (a mano)' : 'Sacar'}
            </Button>
          )}
          {p.decision !== 'pendiente' && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => decideAdsTermsAction([p.id], 'pendiente'))}>
              Volver a pendiente
            </Button>
          )}
        </div>
      )}
      {why !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <Input className="h-8 max-w-sm" placeholder="Por qué (opcional; el juez lo verá como criterio)" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} />
          <Button size="sm" disabled={pending} onClick={() => {
              run(() => decideAdsTermsAction([p.id], 'excluida', why || null));
              setWhy(null);
            }}>
            Sacar del lote
          </Button>
        </div>
      )}
      <Flash msg={msg} />
    </li>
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
              <Button
                size="sm"
                variant="outline"
                disabled={pending || ask}
                onClick={() => (b && b.status === 'abierto' ? setAsk(true) : run(() => runAdsTermsNowAction(view.account.id, 'lote')))}
              >
                <ListFilter aria-hidden /> {b && b.status === 'abierto' ? 'Rehacer el lote…' : 'Crear el lote ahora'}
              </Button>
            )}
          </div>
        )}
        {/* Confirmación propia (AP-08): sin la ventana del navegador. */}
        {ask && (
          <div role="group" aria-label="Confirmar rehacer el lote" className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
            <p>¿Rehacer el lote? Lo aprobado sin aplicar se conserva; lo pendiente se vuelve a calcular.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={pending}
                onClick={() => {
                  setAsk(false);
                  run(() => runAdsTermsNowAction(view.account.id, 'lote'));
                }}
              >
                Sí, rehacer el lote
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsk(false)}>
                Cancelar
              </Button>
            </div>
          </div>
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

/** Un grupo «delicado» pide confirmación antes de aprobarlo entero: lo del juez (IA) y lo que lleva frases que a veces venden. */
const delicateGroup = (g: TermBatchView['groups'][number]) => g.motive === 'juez' || g.proposals.some((p) => p.decision === 'pendiente' && (p.risk === 'R2' || p.risk === 'R3'));
const UNDO_SECONDS = 10;

function GroupBlock({ g, view, canEdit, open, batchId }: { g: TermBatchView['groups'][number]; view: TermBatchView; canEdit: boolean; open: boolean; batchId: string }) {
  const { pending, msg, run } = useAct();
  const [ask, setAsk] = useState(false);
  const [undo, setUndo] = useState<{ ids: string[]; secs: number } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo((u) => (u && u.secs > 1 ? { ...u, secs: u.secs - 1 } : null)), 1000);
    return () => clearTimeout(t);
  }, [undo]);
  const delicate = delicateGroup(g);
  const approve = () => {
    setAsk(false);
    run(() => approveAdsTermGroupAction(batchId, g.motive), undefined, (r) => setUndo({ ids: r.ids, secs: UNDO_SECONDS }));
  };
  return (
    <div className="space-y-1.5">
      <details open={g.pending > 0} className="rounded-lg border">
        <summary className="cursor-pointer px-4 py-3">
          <strong>{g.label}</strong> <span className="text-sm text-muted-foreground">· {g.proposals.length} · {money(g.cost, view.account.currency)}</span>{' '}
          {g.pending > 0 && <Badge tone="warning">{g.pending} pendiente{g.pending === 1 ? '' : 's'}</Badge>}
        </summary>
        <div className="space-y-2 px-4 pb-3">
          <p className="text-xs text-muted-foreground">{g.hint}</p>
          {canEdit && open && g.pending > 0 && !ask && (
            <Button size="sm" disabled={pending} onClick={() => (delicate ? setAsk(true) : approve())}>
              Aprobar el grupo ({g.pending}){delicate ? '…' : ''}
            </Button>
          )}
          {ask && (
            <div role="group" aria-label="Confirmar el grupo" className="space-y-2 rounded-lg border bg-warning-soft p-3 text-sm">
              <p className="text-warning-strong">
                {g.motive === 'juez' ? 'Los propone la IA: lee la razón de cada término («términos que cubre») antes de aprobar ' : 'Aquí hay frases que a veces venden: mira cada una antes de aprobar '}
                las {g.pending} pendiente{g.pending === 1 ? '' : 's'}. Podrás deshacerlo durante {UNDO_SECONDS} segundos.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={pending} onClick={approve}>
                  Sí, aprobar las {g.pending}
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsk(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
        </div>
        <ul className="divide-y border-t">
          {g.proposals.map((p) => (
            <ProposalRow key={p.id} p={p} cur={view.account.currency} canEdit={canEdit} open={open} />
          ))}
        </ul>
      </details>
      {/* Fuera del <details>: al aprobarlo todo, el grupo se pliega y el «Deshacer» tiene que seguir a la vista. */}
      <div className="flex flex-wrap items-center gap-2">
        <Flash msg={msg} />
        {undo && undo.ids.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => {
              const still = new Set(g.proposals.filter((p) => p.decision === 'aprobada' && !p.appliedAt).map((p) => p.id));
              const ids = undo.ids.filter((id) => still.has(id));
              setUndo(null);
              run(() => decideAdsTermsAction(ids, 'pendiente'), 'Deshecho: vuelven a pendiente.');
            }}
          >
            <Undo2 aria-hidden /> Deshacer ({undo.secs} s)
          </Button>
        )}
      </div>
    </div>
  );
}

function Groups({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const b = view.batch;
  const open = b?.status === 'abierto';
  if (!b) return null;
  if (!view.groups.length)
    return (
      <Section title="Propuestas" description="Negativas agrupadas por motivo.">
        <EmptyState icon={CircleCheck} title="Nada que proponer en este lote" description="Ningún término de este periodo tiene un motivo claro para ser negativa. Mira abajo los dudosos y los que hay que vigilar." className="py-8" />
      </Section>
    );
  return (
    <Section title="Propuestas por motivo" description="Aprueba el grupo entero o saca las excepciones una a una. Lo aprobado sale abajo, listo para pegar en Google Ads; se marca «aplicada» sola cuando aparece en el historial de cambios (o con «Marcar como pegadas a mano»).">
      <div className="space-y-3">
        {view.groups.map((g) => (
          <GroupBlock key={g.motive} g={g} view={view} canEdit={canEdit} open={open} batchId={b.id} />
        ))}
        {(b.summary?.blocked?.length ?? 0) > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">No propuestas porque bloquearían algo bueno ({b.summary.blocked.length})</summary>
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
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

function InfoLists({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
  const s = view.batch?.summary;
  if (!s) return null;
  const keys: InfoGroup[] = ['dudoso', 'vigilar', 'protegido'];
  return (
    <Section title="Sin propuesta" description="Dudosos (decide tú), los que hay que vigilar y los protegidos (ninguna negativa puede tocarlos). Protege un término o añade a «no ofrece» lo que el cliente no hace: cuenta desde el próximo lote o con «Rehacer el lote» (en la vista «Listas y estado»).">
      <div className="space-y-3">
        {keys.map((k) => {
          const g = s.info?.[k];
          if (!g || !g.count) return null;
          return (
            <details key={k} open={k === 'dudoso'} className="rounded-lg border">
              <summary className="cursor-pointer px-4 py-2">
                <strong>{INFO_GROUPS[k]}</strong> <span className="text-sm text-muted-foreground">· {g.count} · {money(g.cost, view.account.currency)}</span>
              </summary>
              <ul className="divide-y border-t text-sm">
                {g.items.map((t, i) => (
                  <li key={i} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2">
                    <span>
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
  const canMark = canEdit && b?.status === 'abierto' && view.output.count > 0;
  // Lote final: lo marcado a mano en el lote vigente (abierto, o cerrado por la propia marca) se puede desmarcar.
  const byHand = view.groups.reduce((n, g) => n + g.proposals.filter((p) => p.byHand).length, 0);
  const canUnmark = canEdit && byHand > 0 && (b?.status === 'abierto' || b?.status === 'cerrado');
  const unmark = canUnmark ? (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>
        {byHand} marcada{byHand === 1 ? '' : 's'} a mano, sin verificar: no cuenta{byHand === 1 ? '' : 'n'} en el informe al cliente ni en lo medible hasta que el historial de cambios la{byHand === 1 ? '' : 's'} vea.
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
  return (
    <Section title="Lista para pegar" description="Lo aprobado y aún sin aplicar, por campaña. Pégalo en Google Ads (Palabras clave → Palabras clave negativas de cada campaña) o importa el CSV en Google Ads Editor.">
      {view.output.count ? (
        <div className="space-y-2">
          <textarea readOnly className="h-40 w-full rounded-md border bg-muted/30 p-2 font-mono text-sm" value={view.output.paste} aria-label="Negativas para pegar" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => copy(view.output.paste, 'texto')}>
              <ClipboardCopy aria-hidden /> Copiar ({view.output.count})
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
          <p className="text-xs text-muted-foreground">Formato del CSV y enlace por verificar con Google Ads Editor y una cuenta real. Si una negativa no se cierra sola en un par de días, puede que el historial no recoja ese tipo de cambio: márcalas tú con el botón de abajo.</p>
          {canMark && !ask && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsk(true)}>
              <ClipboardCheck aria-hidden /> Marcar como pegadas a mano…
            </Button>
          )}
          {ask && (
            <div role="group" aria-label="Confirmar pegadas a mano" className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
              <p>
                ¿Ya pegaste en Google Ads las {view.output.count} de la lista? Quedarán como «pegadas a mano, sin verificar» con la fecha de hoy y tu nombre, y el lote se cerrará si no queda nada pendiente. Se podrá quitar la marca mientras este sea el lote vigente. <strong>No se escribe nada en Google Ads.</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    setAsk(false);
                    if (b) run(() => markAdsTermsPastedAction(b.id));
                  }}
                >
                  Sí, ya están pegadas
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsk(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
          {unmark}
          <Flash msg={msg} />
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Nada aprobado pendiente de pegar. Aprueba propuestas arriba y aparecerán aquí.</p>
          {unmark}
          <Flash msg={msg} />
        </div>
      )}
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
    <th className={`py-1 pr-2 font-medium ${right ? 'text-right' : ''}`} aria-sort={by === k ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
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
      description={`Palabras y pares de palabras que se repiten en los términos del ${fmtDay(f.from)} al ${fmtDay(f.to)}, con su gasto, clics y conversiones. Aquí se ven patrones que la regla no propone (solo propone los que pasan su umbral). Añadir a una lista no toca Google Ads: cuenta desde el próximo lote o con «Rehacer el lote» (en la vista «Listas y estado»).`}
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
              {f.total > f.shown ? `Los ${f.shown} de más gasto de ${f.total} fragmentos` : `${f.total} fragmento${f.total === 1 ? '' : 's'}`} en {f.termCount} términos.
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  {head('fragment', false)}
                  {head('terms')}
                  {head('cost')}
                  {head('clicks')}
                  {head('conversions')}
                  {head('cpl')}
                  <th className="py-1 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.fragment} className="border-t">
                    <td className="py-1.5 pr-2">
                      «{r.fragment}» {r.list && <Badge tone="outline">{r.list === 'no_ofrece' ? 'en «no ofrece»' : 'protegido'}</Badge>}
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.terms}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{money(r.cost, cur)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{num(r.clicks)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{num(r.conversions, 1)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{r.conversions > 0 ? money(r.cost / r.conversions, cur) : <span className="text-muted-foreground">sin conv.</span>}</td>
                    <td className="py-1.5 text-right">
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
          <ul className="flex flex-wrap gap-1.5">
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
    <Section title="Listas de la cuenta" description="Lo que el cliente no ofrece y los términos protegidos a mano. Las usa el próximo lote (o «Rehacer el lote», en el bloque de abajo).">
      <div className="grid gap-4 md:grid-cols-2">
        {block('no_ofrece', 'No ofrece', 'Una palabra o frase: los términos que la contengan se proponen como negativa de frase.')}
        {block('protegido', 'Protegidos', 'Ninguna negativa podrá tocar un término que contenga esto.')}
      </div>
      <Flash msg={msg} />
    </Section>
  );
}

export function TermBatch({ view, canEdit, apply = null, vista = 'lote' }: { view: TermBatchView; canEdit: boolean; apply?: ReactNode; vista?: TerminosVista }) {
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
        {/* Aquí el estado va abierto (antes, plegado al final): es la pregunta de esta vista. */}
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
          description={view.source.lastOkAt ? 'Los términos ya están descargados: crea el lote con el botón de arriba o espera a que se cree solo.' : 'El lote se crea solo cuando se descargan los términos (cada día). Puedes descargarlos ahora con el botón de arriba.'}
          className="py-8"
        />
      </div>
    );
  // Lote 6A (U13): el orden en que se trabaja. «Aplicar» va en su bloque, junto a la lista para pegar (nunca uno dentro de otro).
  return (
    <div className="space-y-6">
      <Block id="propuestas">
        <Groups view={view} canEdit={canEdit} />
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
