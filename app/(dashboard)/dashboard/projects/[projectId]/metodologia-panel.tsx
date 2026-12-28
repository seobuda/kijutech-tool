'use client';

// Metodología del proyecto SEO (13 dic 2026; sustituye a la rejilla de 8 etapas del análisis inicial, que desaparecía al
// completarse). Siete fases siempre a la vista con su estado (icono y palabra, nunca solo color), la fase actual y las
// acciones del análisis inicial de siempre: empezar, avanzar ahora y, para administradores, continuar sin una etapa o
// conexión. Lo que espera a una persona y las conexiones van plegados debajo.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, Circle, CircleDashed, Clock, Globe, Hand, Loader2, Minus, Play, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
// Estado de una conexión: icono y palabra, nunca solo color (una fila por conexión, sin cajas dentro de la caja).
const CONN_ST: Record<string, { label: string; icon: typeof Check; cls: string }> = {
  conectado: { label: 'Conectado', icon: Check, cls: 'text-success' },
  conectado_sin_datos: { label: 'Sin datos aún', icon: CircleDashed, cls: 'text-info' },
  falta: { label: 'Falta', icon: Circle, cls: 'text-warning-strong' },
  error: { label: 'Error', icon: AlertTriangle, cls: 'text-destructive' },
  no_aplica: { label: 'No aplica', icon: Minus, cls: 'text-muted-foreground' },
  omitido: { label: 'Omitido', icon: CircleDashed, cls: 'text-muted-foreground' }
};

export function MetodologiaPanel({
  projectId,
  phases,
  index,
  setup,
  canEdit,
  isAdmin,
  clientId
}: {
  projectId: string;
  /** Cliente del proyecto: su ficha (Webs y cuentas) es donde se arreglan las cuentas de Google y las conexiones. */
  clientId?: string | null;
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
  const [skipErr, setSkipErr] = useState<string | null>(null);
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

  const openSkip = (key: string) => {
    setWhy('');
    setSkipErr(null);
    setSkipping(key);
  };
  const submitSkip = (key: string) =>
    start(async () => {
      const r = await skipSetupItemAction(projectId, key, why);
      if (r.ok) {
        setSkipping(null);
        setMsg({ ok: true, text: r.message ?? 'Hecho.' });
      } else setSkipErr(r.error); // el error, junto al campo
      router.refresh();
    });
  const skipBox = (key: string) =>
    skipping === key && (
      <form
        className="mt-2 flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (why.trim().length >= 3) submitSkip(key);
        }}
      >
        <Label htmlFor={`motivo-${key}`}>Motivo (obligatorio)</Label>
        <div className="flex flex-wrap gap-2">
          <Input id={`motivo-${key}`} value={why} onChange={(e) => setWhy(e.target.value)} required minLength={3} autoFocus aria-describedby={`motivo-ayuda-${key}`} aria-invalid={skipErr ? true : undefined} className="h-8 max-w-xs" />
          <Button type="submit" size="sm" variant="outline" disabled={pending || why.trim().length < 3}>
            Continuar sin esto
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setSkipping(null)}>
            Cancelar
          </Button>
        </div>
        <p id={`motivo-ayuda-${key}`} role={skipErr ? 'alert' : undefined} className={cn('text-xs', skipErr ? 'text-destructive' : 'text-muted-foreground')}>
          {skipErr ?? 'Mínimo 3 caracteres'}
        </p>
      </form>
    );
  // Dónde se arregla una conexión que falta o da error (auditoría UX, 13 dic 2026). Sin permiso para abrir el destino, no hay enlace.
  const fixLink = (c: SetupView['connections'][number]): { href: string; label: string } | null => {
    if (c.skipped || (c.status !== 'falta' && c.status !== 'error')) return null;
    if (c.key === 'dataforseo') return c.status === 'falta' && isAdmin ? { href: '/dashboard/agentes/integraciones', label: 'Integraciones' } : null;
    if (c.key === 'ficha') return { href: `${base}/local`, label: 'Abrir Local' };
    if (!canEdit) return null;
    if (c.key === 'web' || c.key === 'horas' || !clientId) return { href: `${base}/edit`, label: 'Editar proyecto' };
    return { href: `/dashboard/clientes/${clientId}?tab=webs`, label: 'Ficha del cliente' };
  };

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
          // A quien no puede decidirla no se le dice «te toca».
          const m = p.espera ? { label: 'espera a dirección', icon: Clock, cls: 'text-muted-foreground' } : ST[p.status];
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
          <ul className="mt-1 flex flex-col divide-y">
            {setup.progress.needsPerson.map((s) => (
              <li key={s.key} className="py-2 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{STAGE_LABEL[s.key]}</p>
                    <p className="break-words text-xs text-muted-foreground">{s.note}</p>
                  </div>
                  {isAdmin && ['web', 'negocio', 'datos', 'mapa', 'mercado'].includes(s.key) && skipping !== `stage:${s.key}` && (
                    <Button size="sm" variant="ghost" aria-label={`Continuar sin esta etapa: ${STAGE_LABEL[s.key]}`} onClick={() => openSkip(`stage:${s.key}`)}>
                      Continuar sin esta etapa
                    </Button>
                  )}
                </div>
                {skipBox(`stage:${s.key}`)}
              </li>
            ))}
          </ul>
        </details>
      )}

      {setup.connections.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Conexiones</summary>
          <ul className="mt-1 flex flex-col divide-y">
            {setup.connections.map((c) => {
              const st = CONN_ST[c.skipped ? 'omitido' : c.status] ?? CONN_ST.no_aplica;
              const StIcon = st.icon;
              const fix = fixLink(c);
              return (
                <li key={c.key} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{CONN_LABEL[c.key]}</p>
                      {c.note !== st.label && <p className="break-words text-xs text-muted-foreground">{c.note}</p>}
                    </div>
                    <span className={cn('inline-flex shrink-0 items-center gap-1 text-xs', st.cls)}>
                      <StIcon className="size-4" aria-hidden />
                      {st.label}
                    </span>
                    {fix && (
                      <Link href={fix.href} className="shrink-0 text-brand hover:underline" aria-label={`${fix.label}: ${CONN_LABEL[c.key]}`}>
                        {fix.label}
                      </Link>
                    )}
                    {isAdmin && c.blocking && !c.skipped && (c.status === 'falta' || c.status === 'error') && skipping !== `conn:${c.key}` && (
                      <Button size="sm" variant="ghost" aria-label={`Continuar sin esto: ${CONN_LABEL[c.key]}`} onClick={() => openSkip(`conn:${c.key}`)}>
                        Continuar sin esto
                      </Button>
                    )}
                  </div>
                  {skipBox(`conn:${c.key}`)}
                </li>
              );
            })}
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
