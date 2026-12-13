'use client';

// Metodología del proyecto SEO (13 dic 2026; sustituye a la rejilla de 8 etapas del análisis inicial, que desaparecía al
// completarse). Siete fases siempre a la vista con su estado (icono y palabra, nunca solo color), la fase actual y las
// acciones del análisis inicial de siempre: empezar, avanzar ahora y, para administradores, continuar sin una etapa o
// conexión. Lo que espera a una persona y las conexiones van plegados debajo.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, Circle, CircleDashed, Clock, Globe, Hand, Loader2, Play, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import type { SetupView } from '@/lib/seo/arranque/arranque';
import { CONN_LABEL, STAGE_LABEL } from '@/lib/seo/arranque/rules';
import { PHASE_LABEL, PHASE_SECTION, type PhaseRow, type PhaseStatus } from '@/lib/seo/metodologia/rules';
import { advanceNowAction, skipSetupItemAction, startAnalysisAction } from '@/lib/seo/arranque-actions';

const ST: Record<PhaseStatus, { label: string; icon: typeof Check; cls: string }> = {
  hecho: { label: 'hecho', icon: Check, cls: 'text-success' },
  sin_datos: { label: 'sin datos suficientes', icon: CircleDashed, cls: 'text-muted-foreground' },
  sin_web: { label: 'sin web', icon: Globe, cls: 'text-muted-foreground' },
  te_toca: { label: 'te toca', icon: Hand, cls: 'text-warning-strong' },
  en_curso: { label: 'en curso', icon: Loader2, cls: 'text-info' },
  bloqueado: { label: 'bloqueado', icon: AlertTriangle, cls: 'text-destructive' },
  pendiente: { label: 'pendiente', icon: Circle, cls: 'text-muted-foreground' }
};
const CONN_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral' | 'info'> = { conectado: 'success', conectado_sin_datos: 'info', falta: 'warning', error: 'danger', no_aplica: 'neutral' };
const CONN_TEXT: Record<string, string> = { conectado: 'Conectado', conectado_sin_datos: 'Sin datos aún', falta: 'Falta', error: 'Error', no_aplica: 'No aplica' };

export function MetodologiaPanel({
  projectId,
  phases,
  index,
  setup,
  canEdit,
  isAdmin
}: {
  projectId: string;
  phases: PhaseRow[];
  /** Fase actual (0-based) o null si las siete están hechas. */
  index: number | null;
  setup: SetupView;
  canEdit: boolean;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [skipping, setSkipping] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [confirmRe, setConfirmRe] = useState(false);
  const act = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message ?? 'Hecho.' } : { ok: false, text: r.error });
      if (r.ok) setSkipping(null);
      router.refresh();
    });
  const open = setup.run?.status === 'abierta';
  const base = `/dashboard/projects/${projectId}`;
  const blocking = setup.connections.some((c) => c.blocking && !c.skipped && (c.status === 'falta' || c.status === 'error'));

  const skipBox = (key: string) =>
    skipping === key && (
      <div className="mt-1 flex flex-wrap gap-2">
        <Input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Por qué se continúa sin esto" aria-label={`Por qué se continúa sin ${key}`} className="h-8 max-w-xs" />
        <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => skipSetupItemAction(projectId, key, why))}>
          Continuar sin esto
        </Button>
      </div>
    );

  return (
    <section className="flex flex-col rounded-xl border bg-card p-4" aria-labelledby="metodologia-t" data-metodologia>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="metodologia-t" className="text-sm font-semibold">
          Metodología · {index === null ? 'completa' : `fase ${index + 1} de ${phases.length}`}
        </h2>
        {canEdit && (
          <div className="flex flex-wrap justify-end gap-2">
            {!open && setup.run && !confirmRe && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirmRe(true)}>
                <Play className="size-3.5" aria-hidden />
                Volver a analizar
              </Button>
            )}
            {!open && setup.run && confirmRe && (
              <>
                <span className="self-center text-xs text-muted-foreground">Relanza los trabajos y olvida lo omitido</span>
                <Button size="sm" disabled={pending} onClick={() => { setConfirmRe(false); act(() => startAnalysisAction(projectId)); }}>
                  Sí, volver a analizar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmRe(false)}>
                  Cancelar
                </Button>
              </>
            )}
            {open && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => advanceNowAction(projectId))}>
                <RefreshCw className="size-3.5" aria-hidden />
                Avanzar ahora
              </Button>
            )}
          </div>
        )}
      </div>
      {msg && (
        <p role="status" className={cn('mt-2 text-sm', msg.ok ? 'text-success' : 'text-destructive')}>
          {msg.text}
        </p>
      )}

      <ol className="mt-3 flex flex-col" aria-label="Fases del trabajo SEO">
        {phases.map((p, i) => {
          const m = ST[p.status];
          const Icon = m.icon;
          return (
            <li key={p.key} aria-current={i === index ? 'step' : undefined} className={cn('flex items-center gap-3 rounded-md px-2 py-1.5 text-sm', i === index && 'bg-muted font-medium')}>
              <Icon className={cn('size-4 shrink-0', m.cls, p.status === 'en_curso' && 'animate-spin')} aria-hidden />
              <Link href={`${base}/${PHASE_SECTION[p.key]}`} className="min-w-0 flex-1 truncate hover:underline">
                <span className="tabular-nums text-muted-foreground">{i + 1}</span> {PHASE_LABEL[p.key]}
              </Link>
              <span className={cn('shrink-0 text-xs', m.cls)}>{m.label}</span>
            </li>
          );
        })}
      </ol>

      {open && setup.progress.needsPerson.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Espera a una persona ({setup.progress.needsPerson.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {setup.progress.needsPerson.map((s) => (
              <li key={s.key} className="rounded-md border p-2 text-sm">
                <p>
                  <strong>{STAGE_LABEL[s.key]}:</strong> {s.note}
                </p>
                {isAdmin && ['web', 'negocio', 'datos', 'mapa', 'mercado'].includes(s.key) && skipping !== `stage:${s.key}` && (
                  <button type="button" className="mt-1 text-xs text-muted-foreground underline" aria-label={`Continuar sin la etapa ${STAGE_LABEL[s.key]}`} onClick={() => setSkipping(`stage:${s.key}`)}>
                    Continuar sin esta etapa…
                  </button>
                )}
                {skipBox(`stage:${s.key}`)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {setup.connections.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Conexiones</summary>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {setup.connections.map((c) => (
              <li key={c.key} className="rounded-md border p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{CONN_LABEL[c.key]}</span>
                  <Badge tone={CONN_TONE[c.status] ?? 'neutral'}>{c.skipped ? 'Omitido' : CONN_TEXT[c.status]}</Badge>
                </div>
                <p className="text-xs text-muted-foreground">{c.note}</p>
                {isAdmin && c.blocking && !c.skipped && (c.status === 'falta' || c.status === 'error') && skipping !== `conn:${c.key}` && (
                  <button type="button" className="mt-1 text-xs text-muted-foreground underline" aria-label={`Continuar sin ${CONN_LABEL[c.key]}`} onClick={() => setSkipping(`conn:${c.key}`)}>
                    Continuar sin esto…
                  </button>
                )}
                {skipBox(`conn:${c.key}`)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {setup.run?.lastError && (
        <p className="mt-2 flex items-center gap-1 text-xs text-destructive">
          <Clock className="size-3" aria-hidden />
          El último avance automático falló; se reintenta solo.
        </p>
      )}
    </section>
  );
}
