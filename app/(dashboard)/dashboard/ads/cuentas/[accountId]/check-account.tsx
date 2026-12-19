'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { LoaderCircle } from 'lucide-react';
import { stepKeys,type RefreshStep } from '@/lib/ads/refresh-steps';
import { useRouter } from 'next/navigation';
import { checkAccountAction } from './check-account-action';

const MAX_POLLS = 80;
type Mode = 'idle' | 'polling' | 'manual' | 'done';

export function CheckAccount({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<Mode>('idle');
  const displayed=useRef<string|null>(null);
  const [phase,setPhase]=useState<RefreshStep>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const token = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => {
    token.current++; stop(); setMode('idle'); setMessage(''); setError(false);
    const enter=()=>{
      if(document.visibilityState!=='visible')return;
      token.current++;stop();setPhase(undefined);setMode('polling');setMessage('Consultando última lectura');
      run('entry',0);
    };
    document.addEventListener('visibilitychange',enter);
    enter();
    return () => { token.current++; stop(); document.removeEventListener('visibilitychange',enter); };
  }, [accountId]);

  function run(request: boolean|'entry', attempt: number) {
    const mine = token.current;
    startTransition(async () => {
      try {
        const r = await checkAccountAction(accountId, request);
        if (mine !== token.current) return;
        setError(false); setMessage(r.message);
        setPhase('phase' in r ? r.phase : undefined);
        if ('revision' in r && r.revision && r.revision!==displayed.current) {
          displayed.current=r.revision;
          router.refresh();
        }
        if (!r.pending) { setMode('idle'); return; }
        if (attempt >= MAX_POLLS) { setMode('manual'); setMessage('La descarga sigue en segundo plano.');return; }
        setMode('polling');
        const retry='retryEntry' in r&&r.retryEntry;
        timer.current = setTimeout(() => { if (mine === token.current) run(retry?'entry':false, attempt + 1); }, !retry&&attempt<20?1200:5000);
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
    <span className="inline-flex max-w-full flex-wrap items-center gap-2 text-sm">
      <button id="actualizar-cuenta" type="button" onClick={onClick} disabled={busy} aria-busy={busy}
          className="rounded border px-2 py-0.5 disabled:opacity-60">
          {busy&&<LoaderCircle aria-hidden className="mr-1 inline size-4 motion-safe:animate-spin"/>}{label}
      </button>
      <span role={error ? 'alert' : 'status'} aria-live={error ? 'assertive' : 'polite'} className={error ? 'text-destructive' : 'text-muted-foreground'}>
        {busy&&phase&&<span className="mr-1 font-medium">{stepKeys.indexOf(phase)+1}/{stepKeys.length} · </span>}{message}
        {busy&&mode==='polling'&&<span className="block text-xs">
          {phase&&<progress aria-label="Pasos completados" className="mr-2 h-1.5 w-20 accent-brand" value={stepKeys.indexOf(phase)} max={stepKeys.length}/>}
          Ves los datos anteriores hasta que termine.
        </span>}
      </span>
    </span>
  );
}
