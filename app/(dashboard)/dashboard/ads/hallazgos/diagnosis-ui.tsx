'use client';

// Botones del diagnóstico en sombra (paso 6): puntuar (acertado / no acertado / no sé, con nota), apuntar algo en el
// calendario del diagnóstico, el interruptor del hallazgo 13, «Diagnosticar ahora» y «Aplicar el umbral propuesto».
// Después de guardar se dice qué ha pasado y la página se recarga. Quien solo puede ver no recibe estos botones.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, Power, RefreshCw, SlidersHorizontal, Trash2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addAdsDiagEventAction, applyAdsDiagCalibrationAction, removeAdsDiagEventAction, runAdsDiagnosisNowAction, scoreAdsDiagnosisAction, setAdsDiagnosisEnabledAction } from '@/lib/ads/diagnosis-actions';

type Msg = { ok: boolean; text: string } | null;
function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

const SCORE_OPTIONS = [
  { key: 'acertado', label: 'Acertado', hint: 'La causa que dice es la de verdad.' },
  { key: 'no_acertado', label: 'No acertado', hint: 'La causa era otra: di cuál en una frase.' },
  { key: 'no_se', label: 'No sé', hint: 'Aún no se sabe o no lo puedo comprobar.' }
] as const;

export function ScoreButtons({ diagnosisId, current, currentNote }: { diagnosisId: string; current: string | null; currentNote?: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(currentNote ?? '');
  const [msg, setMsg] = useState<Msg>(null);
  const send = (score: string) =>
    start(async () => {
      const r = await scoreAdsDiagnosisAction(diagnosisId, score, note || null);
      if (r.ok) {
        setMsg({ ok: true, text: r.message });
        setOpen(false);
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Puntuar el diagnóstico">
        {SCORE_OPTIONS.map((o) => (
          <Button
            key={o.key}
            size="sm"
            variant={current === o.key ? 'default' : 'outline'}
            disabled={pending}
            title={o.hint}
            onClick={() => {
              setMsg(null);
              if (o.key === 'no_acertado') setOpen(true);
              else send(o.key);
            }}
          >
            {o.label}
          </Button>
        ))}
      </div>
      {open && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/40 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send('no_acertado');
          }}
        >
          <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs">
            ¿Qué era en realidad? *
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} required placeholder="Una frase" />
          </label>
          <Button type="submit" size="sm" disabled={pending}>
            Guardar «No acertado»
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
        </form>
      )}
      <Flash msg={msg} />
    </div>
  );
}

export function DiagnosisControls({ enabled, ready, reasons, proposal, simulated }: { enabled: boolean; ready: boolean; reasons: string[]; proposal: { alfa: number; z: number } | null; simulated: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const run = (fn: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      router.refresh();
    });
  const toggle = () => {
    if (!enabled && !ready && !window.confirm(`Las pruebas todavía no lo justifican: ${reasons.join('; ')}. ¿Encender de todas formas?`)) return;
    if (enabled && !window.confirm('¿Apagar el diagnóstico de caídas? Vuelve a pruebas y los hallazgos «Caída de leads» abiertos se cierran.')) return;
    run(() => setAdsDiagnosisEnabledAction(!enabled));
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={enabled ? 'outline' : 'default'} disabled={pending} onClick={toggle}>
          <Power aria-hidden /> {enabled ? 'Apagar (volver a pruebas)' : 'Encender el diagnóstico de caídas'}
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(runAdsDiagnosisNowAction)}>
          <RefreshCw aria-hidden /> Diagnosticar ahora
        </Button>
        {proposal && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => window.confirm(`¿Aplicar α = ${proposal.alfa} y z = ${proposal.z}?`) && run(applyAdsDiagCalibrationAction)}>
            <SlidersHorizontal aria-hidden /> Aplicar el umbral propuesto
          </Button>
        )}
      </div>
      {simulated && <p className="text-xs text-muted-foreground">En modo simulado, encenderlo crea hallazgos 13 de cuentas inventadas (nunca avisan por Telegram).</p>}
      <Flash msg={msg} />
    </div>
  );
}

const KIND_LABEL: Record<string, string> = { cierre: 'Cierre del cliente', festivo: 'Festivo', marketing: 'Campaña en otro canal', precio: 'Cambio de precio u oferta', otro: 'Otro cambio del negocio', plataforma: 'Cambio de Google' };

export function EventForm({ accounts, fixedAccount }: { accounts: { id: string; name: string }[]; fixedAccount?: { id: string; name: string } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState(fixedAccount ? 'otro' : 'cierre');
  const [accountId, setAccountId] = useState(fixedAccount?.id ?? accounts[0]?.id ?? '');
  const [day, setDay] = useState('');
  const [endDay, setEndDay] = useState('');
  const [title, setTitle] = useState('');
  const [measured, setMeasured] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const agencyWide = kind === 'plataforma' || (kind === 'festivo' && accountId === '');
  return (
    <form
      className="grid gap-2 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addAdsDiagEventAction({ accountId: kind === 'plataforma' ? null : accountId || null, kind, day, endDay: endDay || null, title, measuredForLeads: measured });
          if (r.ok) {
            setMsg({ ok: true, text: r.message });
            setTitle('');
            setDay('');
            setEndDay('');
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <label className="flex flex-col gap-1 text-xs">
        Qué es *
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(KIND_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {!fixedAccount && kind !== 'plataforma' && (
        <label className="flex flex-col gap-1 text-xs">
          Cuenta {kind === 'festivo' ? '(vacío = toda la agencia)' : '*'}
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {kind === 'festivo' && <option value="">Toda la agencia</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-xs">
        Desde *
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        Hasta (opcional)
        <Input type="date" value={endDay} onChange={(e) => setEndDay(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs sm:col-span-2">
        Qué pasó *
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required placeholder={kind === 'cierre' ? 'Vacaciones de agosto' : kind === 'marketing' ? 'Campaña de radio local' : 'Una frase'} />
      </label>
      {kind === 'plataforma' && (
        <label className="flex items-center gap-2 text-xs sm:col-span-2">
          <input type="checkbox" checked={measured} onChange={(e) => setMeasured(e.target.checked)} /> Su efecto ya está medido en cuentas de leads (si no, el diagnóstico lo dará solo como «posible»)
        </label>
      )}
      <div className="flex items-center gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>
          Apuntar{agencyWide ? ' (toda la agencia)' : ''}
        </Button>
        <Flash msg={msg} />
      </div>
    </form>
  );
}

export function RemoveEventButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      aria-label="Quitar"
      onClick={() => {
        if (!window.confirm('¿Quitar esta entrada del calendario del diagnóstico?')) return;
        start(async () => {
          await removeAdsDiagEventAction(id);
          router.refresh();
        });
      }}
    >
      <Trash2 aria-hidden />
    </Button>
  );
}
