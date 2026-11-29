'use client';

// Google Ads · casos de oro (APR-06; diseño §15.5). Un caso de oro es un incidente con DESENLACE CONOCIDO: desde un
// hallazgo («acierto» o «falsa alarma», se guarda su foto) o a mano («se escapó»: lo que el motor no vio). Son el examen del
// motor antes de enviar un solo aviso. Guardar pide permiso de edición (en el servidor).
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, Medal, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { saveAdsGoldenCaseAction } from '@/lib/ads/actions';
import { GOLDEN_CASE_LABEL, GOLDEN_CATALOG, type GoldenCaseType } from '@/lib/ads/golden-labels';
import type { GoldenCaseView } from '@/lib/ads/signals';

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
const TYPE_TONE: Record<GoldenCaseType, 'success' | 'warning' | 'danger'> = { acierto: 'success', falsa_alarma: 'warning', se_escapo: 'danger' };
const selectCls = 'h-9 rounded-md border bg-background px-2 text-sm';

function CatalogSelect({ value, onChange, kind }: { value: string; onChange: (v: string) => void; kind?: string }) {
  const list = kind ? [...GOLDEN_CATALOG].sort((a, b) => Number(b.kinds.includes(kind)) - Number(a.kinds.includes(kind))) : GOLDEN_CATALOG;
  return (
    <select className={selectCls} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— Caso del examen (opcional) —</option>
      {list.map((c) => (
        <option key={c.ref} value={c.ref}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

/** Botón del hallazgo: «Guardar como caso de oro» con su desenlace. */
export function GoldenFromFinding({ findingId, kind }: { findingId: string; kind: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<GoldenCaseType>('acierto');
  const [outcome, setOutcome] = useState('');
  const [ref, setRef] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  if (!open)
    return (
      <div className="mt-2 space-y-1">
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} title="Un incidente con desenlace conocido sirve para examinar al motor antes de enviar avisos.">
          <Medal aria-hidden /> Guardar como caso de oro
        </Button>
        <Flash msg={msg} />
      </div>
    );
  return (
    <form
      className="mt-2 grid gap-2 rounded-md border bg-muted/40 p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveAdsGoldenCaseAction({ findingId, caseType: type, outcome, catalogRef: ref || null });
          if (r.ok) {
            setMsg({ ok: true, text: r.message });
            setOpen(false);
            setOutcome('');
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <label className="flex flex-col gap-1 text-xs">
        ¿Qué fue? *
        <select className={selectCls} value={type} onChange={(e) => setType(e.target.value as GoldenCaseType)}>
          <option value="acierto">{GOLDEN_CASE_LABEL.acierto}</option>
          <option value="falsa_alarma">{GOLDEN_CASE_LABEL.falsa_alarma}</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs">
        Caso del examen
        <CatalogSelect value={ref} onChange={setRef} kind={kind} />
      </label>
      <label className="flex flex-col gap-1 text-xs sm:col-span-2">
        Desenlace * (qué pasó de verdad y cómo se supo)
        <textarea className="min-h-16 rounded-md border bg-background p-2 text-sm" value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={2000} required placeholder="Ej.: el webhook de GoHighLevel estaba caído desde el martes; lo arregló la web el jueves y volvieron a entrar los leads." />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending || outcome.trim().length < 10}>
          Guardar el caso
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
      <div className="sm:col-span-2">
        <Flash msg={msg} />
      </div>
    </form>
  );
}

/** Formulario de Ajustes: «Se escapó» (lo que el motor no vio y debía ver), con la cuenta y la fecha. */
export function GoldenManualForm({ accounts, kinds, today }: { accounts: { id: string; name: string }[]; kinds: { key: string; label: string }[]; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [accountId, setAccountId] = useState('');
  const [title, setTitle] = useState('');
  const [occurredOn, setOccurredOn] = useState(today);
  const [expectedKind, setExpectedKind] = useState('');
  const [ref, setRef] = useState('');
  const [outcome, setOutcome] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  return (
    <form
      className="grid gap-2 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveAdsGoldenCaseAction({ caseType: 'se_escapo', accountId: accountId || null, title, occurredOn, expectedKind: expectedKind || null, catalogRef: ref || null, outcome });
          if (r.ok) {
            setMsg({ ok: true, text: r.message });
            setTitle('');
            setOutcome('');
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        Qué pasó, en una línea *
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required placeholder="El cliente cerró en agosto y los anuncios siguieron 10 días" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Cuenta
        <select className={selectCls} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">— Sin cuenta concreta —</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Fecha *
        <Input type="date" value={occurredOn} max={today} onChange={(e) => setOccurredOn(e.target.value)} required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Hallazgo que debía salir
        <select className={selectCls} value={expectedKind} onChange={(e) => setExpectedKind(e.target.value)}>
          <option value="">— No lo sé —</option>
          {kinds.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Caso del examen
        <CatalogSelect value={ref} onChange={setRef} />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        Desenlace * (qué pasó de verdad y cómo se supo)
        <textarea className="min-h-16 rounded-md border bg-background p-2 text-sm" value={outcome} onChange={(e) => setOutcome(e.target.value)} maxLength={2000} required />
      </label>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending || title.trim().length < 5 || outcome.trim().length < 10}>
          Guardar «se escapó»
        </Button>
      </div>
      <div className="sm:col-span-2">
        <Flash msg={msg} />
      </div>
    </form>
  );
}

export function GoldenCasesList({ cases }: { cases: GoldenCaseView[] }) {
  return (
    <ul className="divide-y text-sm">
      {cases.map((c) => (
        <li key={c.id} className="space-y-0.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={TYPE_TONE[c.caseType] ?? 'neutral'}>{GOLDEN_CASE_LABEL[c.caseType] ?? c.caseType}</Badge>
            <strong>{c.title}</strong>
          </div>
          <div className="text-xs text-muted-foreground">
            {c.occurredOn}
            {c.accountName ? ` · ${c.accountName}` : ''}
            {c.expectedLabel ? ` · ${c.expectedLabel}` : ''}
            {c.catalogLabel ? ` · examen: ${c.catalogLabel}` : ''}
            {c.by ? ` · ${c.by}` : ''}
          </div>
          <p className="text-muted-foreground">{c.outcome}</p>
        </li>
      ))}
    </ul>
  );
}
