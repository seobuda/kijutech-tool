'use client';

// Vídeos de ClickUp → borradores de conocimiento (10 dic 2026). Resumen de la cola, coste estimado antes de lanzar
// (precios no verificados) y «Probar con 5». Solo admin. El trabajo lo hace la cola del núcleo: aquí solo se encola.
import Link from 'next/link';
import { Film, Play, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fmtUsd } from '@/lib/operaciones/kb-videos-rules';
import { tryVideoBatchAction } from '@/lib/operaciones/kb-videos-actions';
import { brandBtn, MsgLine, useRun } from '../clientes/ui';

export type VideoSummary = {
  queued: number;
  done: number;
  failed: number;
  skipped: number;
  processing: number;
  spentUsd: number;
  perVideoUsd: number;
  pendingUsd: number;
  enabled: boolean;
  perRun: number;
  maxUsdRun: number;
  running: boolean;
  pricesVerified: boolean;
};

export function VideosPanel({ s }: { s: VideoSummary }) {
  const { run, pending, msg } = useRun();
  const nothing = s.queued === 0;
  return (
    <section className="space-y-2 rounded-xl border bg-card p-4 shadow-xs" aria-label="Vídeos de ClickUp a borradores">
      <div className="flex flex-wrap items-center gap-2">
        <Film className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="text-sm font-semibold">Vídeos de ClickUp → borradores</h2>
        <span className="text-xs text-muted-foreground">
          {s.queued} por convertir · {s.done} convertidos · {s.failed} con error · {s.skipped} no se pueden{s.processing ? ` · ${s.processing} convirtiéndose` : ''}
        </span>
      </div>
      <p className="text-sm text-muted-foreground text-pretty">
        Transcribe el vídeo (con notas de lo que se hace en pantalla) y la IA lo ordena en un borrador «Pendiente de revisar»: título, resumen, pasos, a quién aplica y departamento. Nunca publica: lo apruebas tú. Coste estimado: unos <b>{fmtUsd(s.perVideoUsd)}</b> por vídeo, <b>{fmtUsd(s.pendingUsd)}</b> los {s.queued} que quedan
        {s.pricesVerified ? '' : ' (precios no verificados; el coste real queda en Gasto de IA)'}. Gastado hasta ahora: {fmtUsd(s.spentUsd)}.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button className={brandBtn} disabled={pending || nothing || s.running} onClick={() => run(() => tryVideoBatchAction(), 'Tanda de 5 encolada: los borradores irán apareciendo en «Pendientes de revisar». Recarga en unos minutos.')}>
          {s.running ? <RefreshCw aria-hidden /> : <Play aria-hidden />}
          {s.running ? 'Hay una tanda en marcha' : pending ? 'Encolando…' : 'Probar con 5'}
        </Button>
        <span className="text-xs text-muted-foreground">
          Tope de la tanda: {fmtUsd(s.maxUsdRun)}. Automática (cada hora, {s.perRun} vídeos): <b>{s.enabled ? 'encendida' : 'apagada'}</b> —{' '}
          <Link href="/dashboard/operaciones/automatizaciones#auto-kb_videos" className="text-info hover:underline">
            cambiarla en Automatizaciones
          </Link>
        </span>
        <MsgLine msg={msg} />
      </div>
    </section>
  );
}
