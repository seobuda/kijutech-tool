'use client';

// Ficha de una entrada importada de ClickUp: «Convertir vídeo en borrador» con su coste estimado y el estado del último
// intento (10 dic 2026). Solo admin. Solo encola; el borrador aparece aquí mismo al recargar.
import { Film } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fmtUsd, KB_VIDEO_STATUS_LABEL, type KbVideoStatus } from '@/lib/operaciones/kb-videos-rules';
import { convertVideoAction } from '@/lib/operaciones/kb-videos-actions';
import { brandBtn, MsgLine, useRun } from '../../clientes/ui';

export type VideoBoxData = {
  status: KbVideoStatus | null;
  attempts: number;
  error: string | null;
  costUsd: number;
  estimateUsd: number;
  videoName: string | null;
  durationSec: number | null;
  pricesVerified: boolean;
};

export function VideoBox({ articleId, v }: { articleId: string; v: VideoBoxData }) {
  const { run, pending, msg } = useRun();
  const busy = v.status === 'procesando';
  const done = v.status === 'hecho';
  return (
    <section className="mb-4 space-y-2 rounded-xl border bg-card p-4 shadow-xs" aria-label="Convertir el vídeo en borrador">
      <div className="flex flex-wrap items-center gap-2">
        <Film className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="text-sm font-semibold">Vídeo de ClickUp</h2>
        {v.status && <span className="rounded bg-muted px-1.5 text-xs">{KB_VIDEO_STATUS_LABEL[v.status]}</span>}
        {v.videoName && <span className="text-xs text-muted-foreground">{v.videoName}{v.durationSec ? ` · ${Math.round(v.durationSec / 60)} min` : ''}</span>}
      </div>
      {done ? (
        <p className="text-sm text-muted-foreground">Ya convertido en borrador (coste {fmtUsd(v.costUsd)}). La transcripción está en «texto original»: para otra versión, usa «Volver a redactar desde el original».</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground text-pretty">
            Transcribe el vídeo y la IA lo ordena en un borrador «Pendiente de revisar» (nunca se publica solo). Coste estimado: unos <b>{fmtUsd(v.estimateUsd)}</b>
            {v.pricesVerified ? '' : ' (precios no verificados)'}.
          </p>
          {v.error && <p className="rounded-md bg-warning-soft px-2.5 py-1 text-sm">{v.attempts ? `Último intento (${v.attempts}): ` : ''}{v.error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button className={brandBtn} disabled={pending || busy} onClick={() => run(() => convertVideoAction(articleId), 'Encolado: recarga en unos minutos para ver el borrador.')}>
              <Film aria-hidden />
              {busy ? 'Convirtiéndose…' : pending ? 'Encolando…' : v.status === 'error' || v.status === 'omitido' ? 'Reintentar la conversión' : 'Convertir vídeo en borrador'}
            </Button>
            <MsgLine msg={msg} />
          </div>
        </>
      )}
    </section>
  );
}
