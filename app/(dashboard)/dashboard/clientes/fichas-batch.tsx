'use client';

// «Completar fichas desde internet» en bloque (16 dic 2026). Solo administración. Abrir la pantalla no gasta ni llama a
// ClickUp: al pulsar «Preparar lote» se leen las candidatas (base) y, aparte y de forma opcional, los servicios internos
// propuestos por ClickUp. Nada viene marcado: el administrador elige. El presupuesto es ESTIMADO (la última investigación
// puede superarlo) y lo que se encuentre con fuente se guarda solo en los huecos: se avisa antes de confirmar.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type Dispatch, type SetStateAction } from 'react';
import { Globe, Loader2, RotateCcw, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import { applyFichasServicesAction, cancelFichasBatchAction, getFichasBatchAction, getFichasClickupAction, retryFichasBatchAction, startFichasBatchAction } from '@/lib/operaciones/client-batch-actions';
import type { BatchCandidate, BatchItemView, BatchView } from '@/lib/operaciones/client-batch';
import type { ClickupEvidence } from '@/lib/operaciones/client-batch-services';
import { brandBtn, checkClass, MsgLine, type Msg } from './ui';

export type BatchLimits = { maxClients: number; estUsd: number; minUsd: number; maxUsd: number; recentDays: number };

const STATE: Record<BatchItemView['state'], { label: string; tone: 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info' }> = {
  en_espera: { label: 'En espera', tone: 'neutral' },
  en_cola: { label: 'En cola', tone: 'info' },
  investigando: { label: 'Investigando', tone: 'brand' },
  aplicada: { label: 'Completada', tone: 'success' },
  revisar: { label: 'Revisar en la ficha', tone: 'warning' },
  sin_cambios: { label: 'Nada que añadir', tone: 'neutral' },
  fallida: { label: 'Falló', tone: 'danger' },
  omitida: { label: 'Omitida', tone: 'neutral' }
};

const usd = (n: number) => `${n.toFixed(2).replace('.', ',')} $`;
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
};
/** Presupuesto propuesto para n fichas (solo rellena la casilla; el coste previsto es n × estUsd). */
const estimateFor = (n: number, l: BatchLimits) => Math.min(l.maxUsd, Math.max(l.minUsd, Math.ceil(n * l.estUsd)));

type Confirming = null | 'lanzar' | 'cancelar' | 'reintentar' | 'servicios';

export function FichasBatch({ initial, limits }: { initial: BatchView | null; limits: BatchLimits }) {
  const router = useRouter();
  const [batch, setBatch] = useState<BatchView | null>(initial);
  const [candidates, setCandidates] = useState<BatchCandidate[] | null>(null);
  const [clickup, setClickup] = useState<{ byClient: Record<string, ClickupEvidence> } | { error: string } | null>(null);
  const [open, setOpen] = useState(Boolean(initial?.active));
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [svcPicks, setSvcPicks] = useState<Set<string>>(new Set());
  const [maxUsd, setMaxUsd] = useState('');
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  const wasActive = useRef(Boolean(initial?.active));
  const refresh = useCallback(
    async (withCandidates: boolean) => {
      const r = await getFichasBatchAction(withCandidates);
      if (!r.ok) return setMsg({ type: 'error', text: r.error });
      // Al terminar un lote, la lista de clientes se pone al día (completitud).
      if (wasActive.current && r.batch && !r.batch.active) router.refresh();
      wasActive.current = Boolean(r.batch?.active);
      setBatch(r.batch);
      if (r.candidates) setCandidates(r.candidates);
    },
    [router]
  );

  // Seguimiento mientras el lote corre (solo la base, nada de IA).
  useEffect(() => {
    if (!open || !batch?.active) return;
    const t = setInterval(() => void refresh(false), 10_000);
    return () => clearInterval(t);
  }, [open, batch?.active, refresh]);

  const startPicking = () =>
    start(async () => {
      setMsg(null);
      setSelected(new Set());
      setSvcPicks(new Set());
      setMaxUsd('');
      setClickup(null);
      await refresh(true);
      setPicking(true);
      setOpen(true);
      // ClickUp aparte y opcional: si falla, el lote de web y ficha de Google sigue igual.
      const c = await getFichasClickupAction();
      setClickup(c.ok ? { byClient: c.byClient } : { error: c.error });
    });

  const count = selected.size;
  const cap = Number(maxUsd.replace(',', '.'));
  const capOk = Number.isFinite(cap) && cap >= limits.minUsd && cap <= limits.maxUsd;
  const fits = capOk ? Math.min(count, Math.floor(cap / limits.estUsd + 1e-9)) : 0;
  const recommended = candidates?.filter((c) => c.recommended && !c.open) ?? [];

  const pickRecommended = () => {
    const ids = recommended.slice(0, limits.maxClients).map((c) => c.clientId);
    setSelected(new Set(ids));
    if (!maxUsd) setMaxUsd(String(estimateFor(ids.length, limits)));
  };

  const launch = () =>
    start(async () => {
      setConfirming(null);
      const r = await startFichasBatchAction({ clientIds: [...selected], maxUsd: cap });
      if (!r.ok) return setMsg({ type: 'error', text: r.error });
      setMsg({ type: 'ok', text: `Lote lanzado: ${r.count} ficha${r.count === 1 ? '' : 's'}.` });
      setPicking(false);
      setOpen(true);
      await refresh(false);
    });

  const cancel = () =>
    start(async () => {
      setConfirming(null);
      const r = await cancelFichasBatchAction();
      setMsg(r.ok ? { type: 'ok', text: 'Lote cancelado. No se guardará nada más; lo que termine queda para revisar en su ficha.' } : { type: 'error', text: r.error });
      await refresh(false);
    });

  const retryCount = batch?.retryable ?? 0;
  const retry = () =>
    start(async () => {
      setConfirming(null);
      const r = await retryFichasBatchAction({ count: retryCount });
      setMsg(r.ok ? { type: 'ok', text: `Reintentando ${r.count} ficha${r.count === 1 ? '' : 's'}.` } : { type: 'error', text: r.error });
      await refresh(false);
    });

  // Servicios internos (ClickUp): «clientId|key» marcados a mano, solo de propuestas fiables.
  const svcByClient = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const k of svcPicks) {
      const [cid, key] = k.split('|');
      m.set(cid, [...(m.get(cid) ?? []), key]);
    }
    return m;
  }, [svcPicks]);
  const applyServices = () =>
    start(async () => {
      setConfirming(null);
      const r = await applyFichasServicesAction({ confirm: true, picks: [...svcByClient.entries()].map(([clientId, keys]) => ({ clientId, keys })) });
      if (!r.ok) return setMsg({ type: 'error', text: r.error });
      setMsg({ type: 'ok', text: `Servicios añadidos: ${r.added}${r.skipped ? ` (${r.skipped} ya no eran fiables o ya estaban)` : ''}.` });
      setSvcPicks(new Set());
      const c = await getFichasClickupAction();
      setClickup(c.ok ? { byClient: c.byClient } : { error: c.error });
      router.refresh();
    });

  const progress = useMemo(() => {
    if (!batch) return null;
    const done = batch.items.filter((i) => !['en_espera', 'en_cola', 'investigando'].includes(i.state)).length;
    return { done, total: batch.items.length, applied: batch.items.filter((i) => i.state === 'aplicada').length, review: batch.items.filter((i) => i.state === 'revisar').length };
  }, [batch]);

  const toggle = (set: Dispatch<SetStateAction<Set<string>>>, id: string, on: boolean) =>
    set((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  return (
    <section className="rounded-xl border bg-card shadow-xs" aria-labelledby="fichas-lote-titulo" data-testid="fichas-lote">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <Globe className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
          <div className="min-w-0">
            <h2 id="fichas-lote-titulo" className="text-sm font-medium">
              Completar fichas desde internet
            </h2>
            <p className="text-sm text-muted-foreground">Solo huecos, con fuente comprobada.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {batch?.active && progress && (
            <Badge tone="brand">
              <Loader2 className="animate-spin" aria-hidden />
              Lote en marcha · {progress.done} de {progress.total}
            </Badge>
          )}
          {!batch?.active && !picking && (
            <Button size="sm" className={brandBtn} onClick={startPicking} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              Preparar lote
            </Button>
          )}
          {batch && (
            <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              {open ? 'Ocultar' : 'Ver último lote'}
            </Button>
          )}
        </div>
      </div>
      {msg && (
        <div className="px-5 pb-3">
          <MsgLine msg={msg} />
        </div>
      )}

      {picking && candidates && (
        <div className="space-y-3 border-t px-5 py-4" data-testid="fichas-lote-candidatas">
          {candidates.length === 0 ? (
            <p className="text-sm">No hay fichas con huecos que se puedan buscar en internet.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
                <span>
                  {count} de {candidates.length} elegidas (máx. {limits.maxClients}).
                </span>
                {recommended.length > 0 && (
                  <button type="button" className="underline" onClick={pickRecommended}>
                    Elegir las {Math.min(recommended.length, limits.maxClients)} recomendadas
                  </button>
                )}
                {count > 0 && (
                  <button type="button" className="underline" onClick={() => setSelected(new Set())}>
                    Quitar todas
                  </button>
                )}
                {clickup === null && (
                  <span className="flex items-center gap-1">
                    <Loader2 className="size-3 animate-spin" aria-hidden /> Consultando ClickUp…
                  </span>
                )}
                {clickup && 'error' in clickup && <span>{clickup.error}</span>}
              </div>
              <ul className="max-h-96 divide-y overflow-y-auto rounded-lg border" aria-label="Fichas para el lote">
                {candidates.map((c) => {
                  const on = selected.has(c.clientId);
                  const full = !on && count >= limits.maxClients;
                  const ev = clickup && 'byClient' in clickup ? clickup.byClient[c.clientId] : undefined;
                  return (
                    <li key={c.clientId} className={cn('flex items-start gap-3 px-3 py-2 text-sm', (c.open || full) && 'opacity-60')}>
                      <input
                        type="checkbox"
                        className={cn(checkClass, 'mt-0.5')}
                        aria-label={`Incluir ${c.name}`}
                        checked={on}
                        disabled={c.open || full}
                        onChange={(e) => toggle(setSelected, c.clientId, e.target.checked)}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="flex flex-wrap items-center gap-2 font-medium">
                          {c.name}
                          {c.open ? <Badge tone="info">En curso</Badge> : c.recommended ? <Badge tone="brand">Recomendada</Badge> : null}
                          {c.lastResearch && (
                            <span className="text-xs font-normal text-muted-foreground">
                              investigada hace {c.lastResearch.days} d ({c.lastResearch.state})
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">Faltan: {c.gaps.join(', ')}</p>
                        <p className="text-xs text-muted-foreground">Contratado: {c.contracted.length ? c.contracted.join(', ') : 'sin servicios en Operaciones'}</p>
                        {ev && (
                          <fieldset className="text-xs">
                            <legend className="text-muted-foreground">
                              ClickUp ({ev.tasks} tareas{ev.lastDays !== null ? `, última hace ${ev.lastDays} d` : ''}):
                            </legend>
                            <ul className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1">
                              {ev.services.map((s) => {
                                const k = `${c.clientId}|${s.key}`;
                                return (
                                  <li key={s.key}>
                                    <label className={cn('flex items-center gap-1.5', !s.reliable && 'text-muted-foreground')}>
                                      <input type="checkbox" className={checkClass} disabled={!s.reliable} checked={svcPicks.has(k)} onChange={(e) => toggle(setSvcPicks, k, e.target.checked)} aria-label={`Añadir ${s.label} a ${c.name}`} />
                                      {s.label} · {s.tasks} tareas{s.responsible ? ` · ${s.responsible.name}` : ''}
                                      {s.note && <span className="text-muted-foreground">({s.note})</span>}
                                    </label>
                                  </li>
                                );
                              })}
                            </ul>
                          </fieldset>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {svcPicks.size > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {confirming === 'servicios' ? (
                    <span role="group" aria-label="Confirmar servicios" className="flex flex-wrap items-center gap-1.5 rounded-md border border-brand/40 px-2 py-1">
                      ¿Añadir {svcPicks.size} servicio{svcPicks.size === 1 ? '' : 's'} a {svcByClient.size} ficha{svcByClient.size === 1 ? '' : 's'}? Solo los que faltan; no toca contratos.
                      <Button size="sm" className={brandBtn} onClick={applyServices} disabled={pending}>
                        Sí, añadir
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                        No
                      </Button>
                    </span>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setConfirming('servicios')} disabled={pending}>
                      Añadir servicios marcados ({svcPicks.size})
                    </Button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1 text-sm">
                  <span className="block text-xs text-muted-foreground">Presupuesto estimado ($)</span>
                  <Input inputMode="decimal" className="h-9 w-28" value={maxUsd} onChange={(e) => setMaxUsd(e.target.value)} aria-invalid={Boolean(maxUsd) && !capOk} aria-describedby="fichas-lote-coste" />
                </label>
                <p id="fichas-lote-coste" className="pb-2 text-xs text-muted-foreground">
                  ~{usd(limits.estUsd)} por ficha (estimado: la última puede superarlo).{' '}
                  {capOk ? (fits < count ? `Alcanza para unas ${fits} de ${count}.` : `Estimado: ${usd(count * limits.estUsd)}.`) : `Entre ${limits.minUsd} y ${limits.maxUsd} $.`}
                </p>
                <div className="ml-auto flex flex-wrap gap-2">
                  {confirming === 'lanzar' ? (
                    <span role="group" aria-label="Confirmar lote" className="flex max-w-xl flex-wrap items-center gap-1.5 rounded-md border border-brand/40 px-2 py-1 text-sm">
                      ¿Lanzar {count} ficha{count === 1 ? '' : 's'}? Coste previsto: ~{usd(Math.min(count, fits) * limits.estUsd)} (estimado; la última puede superarlo). Presupuesto indicado: {usd(cap)}
                      {fits < count ? `, alcanza para unas ${fits} de ${count}` : ''}. Lo encontrado con fuente se guardará solo en los huecos; lo dudoso queda para revisar.
                      <Button size="sm" className={brandBtn} onClick={launch} disabled={pending}>
                        Sí, lanzar
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                        No
                      </Button>
                    </span>
                  ) : (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setPicking(false)}>
                        Cerrar
                      </Button>
                      <Button size="sm" className={brandBtn} disabled={pending || count === 0 || !capOk || fits === 0} onClick={() => setConfirming('lanzar')}>
                        Lanzar lote ({count})
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {open && batch && progress && (
        <div className="space-y-3 border-t px-5 py-4" data-testid="fichas-lote-seguimiento">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <span>
              {new Date(batch.startedAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' })} · {batch.actor} · {progress.applied} completada{progress.applied === 1 ? '' : 's'}, {progress.review} para revisar · ~{usd(batch.spentUsd)} de {usd(batch.maxUsd)} estimados
            </span>
            {batch.stopReason && !batch.active && <span className="text-xs text-muted-foreground">{batch.stopReason}</span>}
            <div className="ml-auto flex flex-wrap gap-2">
              {batch.active &&
                (confirming === 'cancelar' ? (
                  <span role="group" aria-label="Confirmar cancelación" className="flex items-center gap-1.5 text-sm">
                    ¿Cancelar el lote?
                    <Button size="sm" variant="destructive" onClick={cancel} disabled={pending}>
                      Sí, cancelar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                      No
                    </Button>
                  </span>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setConfirming('cancelar')} disabled={pending}>
                    <Square aria-hidden />
                    Cancelar lote
                  </Button>
                ))}
              {!batch.active &&
                retryCount > 0 &&
                (confirming === 'reintentar' ? (
                  <span role="group" aria-label="Confirmar reintento" className="flex flex-wrap items-center gap-1.5 text-sm">
                    ¿Reintentar {retryCount} ficha{retryCount === 1 ? '' : 's'}? Coste previsto: ~{usd(retryCount * limits.estUsd)} más (estimado; la última puede superarlo).
                    <Button size="sm" className={brandBtn} onClick={retry} disabled={pending}>
                      Sí, reintentar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
                      No
                    </Button>
                  </span>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setConfirming('reintentar')} disabled={pending}>
                    <RotateCcw aria-hidden />
                    Reintentar las que faltan ({retryCount})
                  </Button>
                ))}
            </div>
          </div>
          <ul className="divide-y rounded-lg border" aria-label="Fichas del lote">
            {batch.items.map((i) => (
              <li key={i.clientId} className="space-y-1 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/dashboard/clientes/${i.clientId}`} className="font-medium underline-offset-2 hover:underline">
                    {i.name}
                  </Link>
                  <Badge tone={STATE[i.state].tone}>{STATE[i.state].label}</Badge>
                  {i.reason && i.state !== 'aplicada' && <span className="text-xs text-muted-foreground">{i.reason}</span>}
                </div>
                {i.state === 'aplicada' && i.provenance.length > 0 && (
                  <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {i.provenance.map((p) => (
                      <span key={`${p.field}-${p.url}`}>
                        {p.field}:{' '}
                        <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
                          {p.kind === 'google' ? 'ficha de Google' : host(p.url)}
                        </a>
                      </span>
                    ))}
                  </p>
                )}
                {i.pending.length > 0 && <p className="text-xs text-muted-foreground">Para revisar en la ficha: {i.pending.join(', ')}</p>}
                {i.doubts.length > 0 && (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer">Dudas ({i.doubts.length})</summary>
                    <ul className="mt-1 ml-4 list-disc">
                      {i.doubts.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
