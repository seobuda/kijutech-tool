'use client';

// «Rellenar con IA»: texto pegado o audio grabado → la IA propone la ficha completa (empresa, contactos, locales, webs y
// cuentas, competencia, memoria) → vista previa de lo que va a cambiar → «Aplicar». Nada se guarda sin pulsar «Aplicar»,
// y al aplicar el servidor vuelve a validarlo todo. Es lo mismo que hace el agente por Telegram.
// «Investigar en internet» (11 dic 2026): en una ficha que ya existe, la IA busca al cliente en Google, su ficha de Google y
// su web (trabajo en cola de 1-3 min) y propone SOLO lo que falta, con la misma vista previa.
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Globe, Mic, Minus, Plus, Sparkles, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { aiProposeClient, applyClientProposal, applyClientResearch, closeClientResearch, getClientResearch, startClientResearch, type ClientProposal, type ClientResearchView } from '@/lib/operaciones/client-actions';
import { areaClass, brandBtn, MsgLine, type Msg } from './ui';

const MAX_RECORDING_SECONDS = 300;

export function AiFill({ clientId, onClose, research: autoResearch = false }: { clientId: string | null; onClose?: () => void; research?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [proposal, setProposal] = useState<ClientProposal | null>(null);
  const [pending, startTransition] = useTransition();
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = () => {
    if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
    if (timer.current) clearInterval(timer.current);
  };

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      if (recorder.current && recorder.current.state !== 'inactive') {
        recorder.current.onstop = null;
        recorder.current.stream.getTracks().forEach((t) => t.stop());
      }
    },
    []
  );

  const start = async () => {
    setMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMsg({ type: 'error', text: 'Este navegador no permite grabar audio.' });
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMsg({ type: 'error', text: 'No se pudo acceder al micrófono (permiso denegado).' });
      return;
    }
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    chunks.current = [];
    mr.ondataavailable = (e) => e.data.size > 0 && chunks.current.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      setTranscribing(true);
      try {
        const form = new FormData();
        form.append('audio', new Blob(chunks.current, { type: mr.mimeType || 'audio/webm' }), 'cliente.webm');
        // Misma ruta que la ficha del Equipo: solo transcribe, no guarda el audio.
        const res = await fetch('/api/operaciones/equipo-audio', { method: 'POST', body: form });
        const json = (await res.json()) as { transcript?: string; error?: string };
        if (json.error) setMsg({ type: 'error', text: json.error });
        else if (json.transcript) {
          setText((cur) => (cur ? `${cur}\n${json.transcript}` : json.transcript!));
          setMsg({ type: 'ok', text: 'Audio transcrito: revisa el texto y pulsa «Proponer».' });
        } else setMsg({ type: 'error', text: 'No se oyó ninguna voz en el audio.' });
      } catch {
        setMsg({ type: 'error', text: 'No se pudo enviar el audio.' });
      } finally {
        setTranscribing(false);
      }
    };
    recorder.current = mr;
    mr.start();
    setSeconds(0);
    setRecording(true);
    timer.current = setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= MAX_RECORDING_SECONDS) stop();
        return s + 1;
      });
    }, 1000);
  };

  const propose = () =>
    startTransition(async () => {
      setMsg(null);
      setProposal(null);
      const res = await aiProposeClient(text, clientId);
      if (!res.ok) return setMsg({ type: 'error', text: res.error });
      setProposal(res.proposal);
    });

  const apply = () =>
    startTransition(async () => {
      if (!proposal) return;
      const res = await applyClientProposal(proposal.input, clientId);
      if (!res.ok) return setMsg({ type: 'error', text: res.error });
      setProposal(null);
      setText('');
      setMsg({ type: res.problems.length ? 'error' : 'ok', text: res.problems.length ? `Guardado, salvo: ${res.problems.join('; ')}` : 'Guardado en la ficha.' });
      if (!clientId) router.push(`/dashboard/clientes/${res.id}`);
      else router.refresh();
    });

  return (
    <div className="w-full space-y-3 rounded-xl border border-brand/30 bg-brand-soft p-4" data-testid="ai-fill">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-brand" aria-hidden />
          Rellenar con IA
        </p>
        {onClose && (
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X aria-hidden />
            Cerrar
          </Button>
        )}
      </div>
      {clientId && <Research clientId={clientId} auto={autoResearch} />}
      <p className="text-xs text-muted-foreground text-pretty">
        {clientId ? 'O cuéntale tú lo que sepas' : 'Cuenta lo que sepas del cliente'} (o graba un audio): a qué se dedica, su web, quién es el contacto, teléfono, dirección, qué quiere conseguir, sus competidores… La IA lo redacta y te enseña lo que va a cambiar antes de guardar. No dictes contraseñas.
      </p>
      <textarea
        rows={5}
        aria-label="Descripción del cliente para la IA"
        className={areaClass}
        placeholder="Ej.: Nos ha entrado José Pérez, tienda de deportes en Valencia, web joseperez.com. El contacto es José, el dueño, 600 000 000, prefiere WhatsApp. Quiere conseguir más clientes con leads. Su competencia es deportesgarcia.es…"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" className={brandBtn} disabled={pending || recording || transcribing || text.trim().length < 10} onClick={propose}>
          {pending && !proposal ? 'Pensando…' : 'Proponer'}
        </Button>
        {recording ? (
          <Button size="sm" variant="destructive" onClick={stop}>
            <Square className="fill-current" aria-hidden />
            Parar ({seconds}s)
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={pending || transcribing} onClick={start}>
            <Mic aria-hidden />
            {transcribing ? 'Transcribiendo…' : 'Grabar audio'}
          </Button>
        )}
        <MsgLine msg={msg} />
      </div>

      {proposal && <ProposalBox proposal={proposal} pending={pending} onApply={apply} onDiscard={() => setProposal(null)} />}
    </div>
  );
}

type Proposal = ClientProposal;

/** Vista previa de una propuesta (la misma para el texto o audio y para la investigación). */
function ProposalBox({ proposal, pending, onApply, onDiscard, extra }: { proposal: Proposal; pending: boolean; onApply: () => void; onDiscard: () => void; extra?: ReactNode }) {
  const sections = [...new Set(proposal.lines.map((l) => l.section))];
  return (
    <div className="space-y-3 rounded-lg border bg-card p-3 shadow-xs" aria-live="polite" data-testid="ai-propuesta">
      <p className="text-sm font-semibold">{proposal.mode === 'crear' ? `Nueva ficha: ${proposal.name}` : `Cambios en la ficha de ${proposal.name}`}</p>
      {proposal.lines.length === 0 && <p className="text-sm text-muted-foreground">No hay nada que cambiar.</p>}
      {sections.map((sec) => (
        <div key={sec} className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{sec}</p>
          <ul className="space-y-1 text-sm">
            {proposal.lines
              .filter((l) => l.section === sec)
              .map((l, i) => (
                <li key={i} className="flex gap-2">
                  {l.kind === 'remove' ? <Minus className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-label="Quitar" /> : <Plus className="mt-0.5 size-3.5 shrink-0 text-success" aria-label={l.kind === 'change' ? 'Cambiar' : 'Añadir'} />}
                  <span className="min-w-0 break-words">
                    <span className="font-medium">{l.label}</span>
                    {l.value ? <span className="whitespace-pre-line text-foreground/80">: {l.value}</span> : null}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {proposal.warnings.length > 0 && (
        <ul className="space-y-0.5 rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-strong">
          {proposal.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
      {extra}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className={brandBtn} disabled={pending || proposal.lines.length === 0} onClick={onApply}>
          <Check aria-hidden />
          {pending ? 'Guardando…' : proposal.mode === 'crear' ? 'Crear la ficha' : 'Aplicar cambios'}
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={onDiscard}>
          Descartar
        </Button>
      </div>
    </div>
  );
}

const POLL_MS = 5000;
/** Más de esto «en curso» = probablemente atascado (el trabajo tiene un tope de 15 min). */
const STUCK_MS = 20 * 60_000;

/** «Investigar en internet»: lanza el trabajo, sigue su estado y enseña la propuesta (solo lo que falta). */
function Research({ clientId, auto }: { clientId: string; auto: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<ClientResearchView | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, startTransition] = useTransition();
  const started = useRef(false);

  const load = async () => {
    const res = await getClientResearch(clientId);
    if (!res.ok) setMsg({ type: 'error', text: res.error });
    else setState(res.research);
    return res.ok ? res.research : null;
  };

  const start = () =>
    startTransition(async () => {
      setMsg(null);
      const res = await startClientResearch(clientId);
      if (!res.ok) return setMsg({ type: 'error', text: res.error });
      setState({ status: 'en_curso', since: new Date().toISOString() });
    });

  // Al abrir: si hay una investigación en curso o lista, se enseña; si se abrió con el botón «Investigar», se lanza.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const r = await load();
      if (!alive || started.current) return;
      started.current = true;
      if (auto && r && (r.status === 'ninguna' || r.status === 'fallida')) start();
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  // Mientras trabaja, se consulta cada pocos segundos.
  useEffect(() => {
    if (state?.status !== 'en_curso') return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.status]);

  const close = (jobId: string, after?: () => void) =>
    startTransition(async () => {
      await closeClientResearch(clientId, jobId);
      setState({ status: 'ninguna' });
      after?.();
    });

  const apply = () =>
    startTransition(async () => {
      if (state?.status !== 'lista') return;
      const res = await applyClientResearch(clientId, state.jobId);
      if (!res.ok) return setMsg({ type: 'error', text: res.error });
      setState({ status: 'ninguna' });
      setMsg({ type: res.problems.length ? 'error' : 'ok', text: res.problems.length ? `Guardado, salvo: ${res.problems.join('; ')}` : 'Guardado en la ficha. Revisa los textos y ajusta lo que haga falta.' });
      router.refresh();
    });

  return (
    <div className="space-y-2 rounded-lg border bg-card p-3" data-testid="ai-investigar">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" className={brandBtn} disabled={pending || state?.status === 'en_curso'} onClick={start}>
          <Globe aria-hidden />
          {state?.status === 'en_curso' ? 'Investigando…' : 'Investigar en internet'}
        </Button>
        <MsgLine msg={msg} />
      </div>
      <p className="text-xs text-muted-foreground text-pretty">
        {state?.status === 'en_curso' && Date.now() - new Date(state.since).getTime() > STUCK_MS
          ? 'Lleva más de 20 minutos sin terminar: puede que el trabajador de la cola esté parado (Sistema → Salud). Vuelve a mirarlo más tarde.'
          : state?.status === 'en_curso'
          ? 'Buscando su web, su ficha de Google y sus redes. Tarda 1-3 minutos: puedes seguir trabajando y volver a esta ficha.'
          : 'Busca al cliente en Google, en su ficha de Google y en su web, y propone lo que falta en la ficha (no cambia lo que ya está escrito). Tú revisas y aplicas.'}
      </p>
      {state?.status === 'fallida' && (
        <p className="text-sm text-destructive">
          No se pudo investigar: {state.error}{' '}
          <button type="button" className="underline" onClick={() => close(state.jobId)}>
            Quitar aviso
          </button>
        </p>
      )}
      {state?.status === 'lista' && (
        <ProposalBox
          proposal={state.proposal}
          pending={pending}
          onApply={apply}
          onDiscard={() => close(state.jobId)}
          extra={
            <div className="space-y-1 text-xs text-muted-foreground">
              {state.dudas.length > 0 && (
                <div>
                  <p className="font-semibold text-foreground">Dudas de la investigación</p>
                  <ul className="list-disc pl-4">
                    {state.dudas.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}
              {state.fuentes.length > 0 && (
                <p className="break-words">
                  Fuentes: {state.fuentes.slice(0, 8).map((f) => f.replace(/^https?:\/\/(www\.)?/, '')).join(' · ')}
                </p>
              )}
              <p>
                Investigado el {new Date(state.finishedAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
                {state.costUsd != null ? ` · coste ${state.costUsd.toFixed(2)} $` : ''}. Los textos deducidos lo dicen: revísalos.
              </p>
            </div>
          }
        />
      )}
    </div>
  );
}
