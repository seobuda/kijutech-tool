'use client';

// Google Ads · Lote de términos (paso 4; diseño §14.8). Grupos por motivo con recuento y gasto, «Aprobar el grupo», sacar
// excepciones (con motivo opcional, que el juez verá como decisión previa), protegidos / dudosos / vigilar sin propuesta,
// salida lista para pegar y CSV para Google Ads Editor, y las listas de la cuenta («no ofrece» y «protegidos»). Quien
// solo puede ver, ve sin botones. Nada escribe en Google Ads.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, ClipboardCopy, Download, ExternalLink, ListFilter, RefreshCw, ShieldCheck, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { addAdsTermListAction, approveAdsTermGroupAction, decideAdsTermsAction, removeAdsTermListAction, runAdsTermsNowAction } from '@/lib/ads/actions';
import { DECISION_LABEL, INFO_GROUPS, MATCH_LABEL, pasteSyntax, type InfoGroup } from '@/lib/ads/term-labels';
import type { ProposalView, TermBatchView } from '@/lib/ads/term-views';
import { AccountIdCopy } from '../../../account-id-copy';

type Msg = { ok: boolean; text: string } | null;
const money = (v: number, cur: string | null) => {
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: v >= 100 ? 0 : 2 });
  } catch {
    return v.toFixed(2);
  }
};
const fmtDay = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short' }) : '—');
const fmtWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${(v * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`);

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
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, okText?: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setMsg({ ok: true, text: ('message' in r && r.message) || okText || 'Hecho.' });
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });
  return { pending, msg, run };
}

function DecisionBadge({ p }: { p: ProposalView }) {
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
            {MATCH_LABEL[p.matchType] ?? p.matchType} · campaña {p.campaignName ?? '—'} · {money(p.cost, cur)} · {p.clicks} clics{p.risk === 'R2' ? ' · revisar con calma: se pega a mano' : ''}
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
                {t.judge ? ` · juez ${Math.round(t.judge.confidence * 100)} %: ${t.judge.reason}` : ''}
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
            <p className="text-warning-strong">La cuenta cuenta conversiones de más (medición inflada, hallazgo 12): este lote no trae propuestas de la estadística, pero sí las del juez y las de intención (contar de más no hace que un término parezca sin resultados).</p>
          ) : (
            <p className="text-warning-strong">La medición de la cuenta está rota ({s.measurement?.branch === 'ambas' ? 'hay acciones que no cuentan y otras que cuentan de más' : 'los contactos han dejado de contarse'}, hallazgo 12): este lote no trae propuestas del juez ni de la estadística, solo las de intención.</p>
          ))}
        {s && (
          <p className="text-muted-foreground">
            CPL máximo de referencia: {s.cpl.value !== null ? `${money(s.cpl.value, cur)} (${s.cpl.note})` : `sin CPL (${s.cpl.note}): no hay estadística`}. Estadística (5.3):{' '}
            {c?.enabled ? `activa con umbral ${c.threshold}; la simulación previa dice que negativizaría el ${pct(c.falsePositive)} de los términos que convierten justo en objetivo en un año (tope 10 %)${c.replay ? `; en los ${c.historyDays} días guardados habría propuesto ${c.replay.proposed} términos y ${c.replay.laterConverted} convirtieron después (indicativo)` : ''}` : `no se usa (${c?.reason ?? s.stat.reason ?? 'sin simular todavía'})`}.
          </p>
        )}
        {s && (
          <p className="text-muted-foreground">
            Juez (IA pequeña):{' '}
            {s.judge.mode === 'simulado' ? 'simulado (sin gasto)' : s.judge.mode === 'real' ? `${s.judge.asked} preguntados en ${s.judge.calls} llamadas, ${s.judge.cached} de la caché${s.judge.failed ? `, ${s.judge.failed} llamadas fallidas` : ''}${typeof s.judge.costUsd === 'number' ? `, ${s.judge.costUsd.toLocaleString('es-ES', { maximumFractionDigits: 3 })} $ de IA` : ''}` : `apagado (${s.judge.reason})`}
            {s.judge.capped > 0 && s.judge.mode === 'real' ? `; quedan ${s.judge.capped} términos de la cola por juzgar: entran en el siguiente lote` : ''}. Embeddings: {s.embeddings.used ? (s.embeddings.simHigh !== null ? `umbral de la cuenta ${s.embeddings.simHigh.toFixed(2)}` : 'sin umbral (pocos protegidos para calcularlo)') : s.embeddings.error ? `no disponibles (${s.embeddings.error})` : 'no usados'}.
          </p>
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
                disabled={pending}
                onClick={() => {
                  if (!b || b.status !== 'abierto' || window.confirm('¿Rehacer el lote? Lo aprobado sin aplicar se conserva; lo pendiente se vuelve a calcular.')) run(() => runAdsTermsNowAction(view.account.id, 'lote'));
                }}
              >
                <ListFilter aria-hidden /> {b && b.status === 'abierto' ? 'Rehacer el lote' : 'Crear el lote ahora'}
              </Button>
            )}
          </div>
        )}
        <Flash msg={msg} />
      </div>
    </Section>
  );
}

function Groups({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  const { pending, msg, run } = useAct();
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
    <Section title="Propuestas por motivo" description="Aprueba el grupo entero o saca las excepciones una a una. Lo aprobado sale abajo, listo para pegar en Google Ads; se marca «aplicada» sola cuando aparece en el historial de cambios.">
      <div className="space-y-3">
        {view.groups.map((g) => (
          <details key={g.motive} open={g.pending > 0} className="rounded-lg border">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3">
              <span>
                <strong>{g.label}</strong> <span className="text-sm text-muted-foreground">· {g.proposals.length} · {money(g.cost, view.account.currency)}</span>{' '}
                {g.pending > 0 && <Badge tone="warning">{g.pending} pendiente{g.pending === 1 ? '' : 's'}</Badge>}
              </span>
              {canEdit && open && g.pending > 0 && (
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={(e) => {
                    e.preventDefault();
                    run(() => approveAdsTermGroupAction(b.id, g.motive));
                  }}
                >
                  Aprobar el grupo ({g.pending})
                </Button>
              )}
            </summary>
            <p className="px-4 pb-2 text-xs text-muted-foreground">{g.hint}</p>
            <ul className="divide-y border-t">
              {g.proposals.map((p) => (
                <ProposalRow key={p.id} p={p} cur={view.account.currency} canEdit={canEdit} open={open} />
              ))}
            </ul>
          </details>
        ))}
        <Flash msg={msg} />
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
    <Section title="Sin propuesta" description="Dudosos (decide tú), los que hay que vigilar y los protegidos (ninguna negativa puede tocarlos). Protege un término o añade a «no ofrece» lo que el cliente no hace: cuenta desde el próximo lote o con «Rehacer el lote».">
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
        <Flash msg={msg} />
      </div>
    </Section>
  );
}

function Output({ view }: { view: TermBatchView }) {
  const [copied, setCopied] = useState<string | null>(null);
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
          <p className="text-xs text-muted-foreground">Formato del CSV y enlace por verificar con Google Ads Editor y una cuenta real. Si una negativa no se cierra sola en un par de días, puede que el historial no recoja ese tipo de cambio.</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Nada aprobado pendiente de pegar. Aprueba propuestas arriba y aparecerán aquí.</p>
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
    <Section title="Listas de la cuenta" description="Lo que el cliente no ofrece y los términos protegidos a mano. Las usa el próximo lote (o «Rehacer el lote»).">
      <div className="grid gap-4 md:grid-cols-2">
        {block('no_ofrece', 'No ofrece', 'Una palabra o frase: los términos que la contengan se proponen como negativa de frase.')}
        {block('protegido', 'Protegidos', 'Ninguna negativa podrá tocar un término que contenga esto.')}
      </div>
      <Flash msg={msg} />
    </Section>
  );
}

export function TermBatch({ view, canEdit }: { view: TermBatchView; canEdit: boolean }) {
  return (
    <div className="space-y-6">
      <Header view={view} canEdit={canEdit} />
      {!view.batch ? (
        <EmptyState
          icon={ListFilter}
          title="Sin lote todavía"
          description={view.source.lastOkAt ? 'Los términos ya están descargados: crea el lote con el botón de arriba o espera a que se cree solo.' : 'El lote se crea solo cuando se descargan los términos (cada día). Puedes descargarlos ahora con el botón de arriba.'}
          className="py-8"
        />
      ) : (
        <>
          <Groups view={view} canEdit={canEdit} />
          <Output view={view} />
          <InfoLists view={view} canEdit={canEdit} />
        </>
      )}
      <Lists view={view} canEdit={canEdit} />
    </div>
  );
}
