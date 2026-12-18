'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { checkAccountAction } from './check-account-action';

const INTERVAL_MS = 6000, MAX_POLLS = 10;
type Mode = 'idle' | 'polling' | 'manual' | 'done';

export function CheckAccount({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<Mode>('idle');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const token = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => {
    token.current++; stop(); setMode('idle'); setMessage(''); setError(false);
    return () => { token.current++; stop(); };
  }, [accountId]);

  function run(request: boolean, attempt: number) {
    const mine = token.current;
    startTransition(async () => {
      try {
        const r = await checkAccountAction(accountId, request);
        if (mine !== token.current) return;
        setError(false); setMessage(r.message);
        if (r.done) { setMode('idle'); router.refresh(); return; }
        if (!r.pending) { setMode('idle'); return; }
        if (attempt >= MAX_POLLS) { setMode('manual'); return; }
        setMode('polling');
        timer.current = setTimeout(() => { if (mine === token.current) run(false, attempt + 1); }, INTERVAL_MS);
      } catch {
        if (mine !== token.current) return;
        stop(); setMode('manual'); setError(true);
        setMessage('No se ha podido consultar el estado. Prueba más tarde.');
      }
    });
  }

  const busy = pending || mode === 'polling';
  const label = busy ? 'Comprobando' : mode === 'idle' ? 'Comprobar cambios' : 'Ver estado';
  const onClick = () => { if (busy) return; stop(); run(mode === 'idle', mode === 'idle' ? 0 : MAX_POLLS); };

  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <button type="button" onClick={onClick} disabled={busy} aria-busy={busy}
          className="rounded border px-2 py-0.5 disabled:opacity-60">
          {label}
      </button>
      <span role={error ? 'alert' : 'status'} aria-live={error ? 'assertive' : 'polite'} className={error ? 'text-destructive' : 'text-muted-foreground'}>
        {message}
      </span>
    </span>
  );
}
