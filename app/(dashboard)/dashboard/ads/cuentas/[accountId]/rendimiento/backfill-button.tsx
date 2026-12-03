'use client';

// Bloque 3 (3 dic 2026): «Descargar los 90 días» cuando el detalle aún no cubre el periodo pedido (tarea de fondo).
import { useState, useTransition } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { requestAdsDetailBackfillAction } from '@/lib/ads/detail-actions';

export function BackfillButton({ accountId }: { accountId: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending || msg?.ok === true}
        onClick={() =>
          start(async () => {
            const r = await requestAdsDetailBackfillAction(accountId);
            setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
          })
        }
        className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-60"
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Download className="size-3.5" aria-hidden />}
        Descargar los 90 días
      </button>
      {msg && (
        <span role="status" className={msg.ok ? 'text-xs text-muted-foreground' : 'text-xs text-destructive'}>
          {msg.text}
        </span>
      )}
    </span>
  );
}
