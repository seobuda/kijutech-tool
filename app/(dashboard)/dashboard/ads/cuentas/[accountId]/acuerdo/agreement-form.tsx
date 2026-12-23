'use client';

// Google Ads · acuerdo de objetivos por cliente (NEG-01, investigación 2.2). El CPL máximo se calcula en vivo con la
// fórmula (nunca se escribe a mano); cada cifra lleva su calidad; la cuota de agencia solo la ve y la cambia un
// administrador. Guardar crea una versión nueva (las anteriores se conservan). Si se sale con cambios sin guardar, avisa.
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, CircleCheck, FileText, Plus, Save, Trash2, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { esEcho, parseEsNumber, toEsInput } from '@/lib/ads/es-number';
import { saveAdsAgreementAction } from '@/lib/ads/revision-actions';
import { agreementCpl, CALENDAR_KIND_LABEL, OUTCOME_LABEL, OUTCOMES, QUALITY, QUALITY_LABEL, type AgreementForm, type CalendarEntry, type Quality, type ServiceEconomy } from '@/lib/ads/revision-rules';
import { money as fmtMoney, when as fmtWhen } from '@/lib/ads/format';
import { AGREEMENT_GROUPS, draftKey, groupsWithMissing, missingAgreementFields, missingSentence, parseDraft, type AgreementDraft, type AgreementGroup } from './agreement-check';

type Msg = { ok: boolean; text: string } | null;
const area = 'w-full rounded-md border bg-transparent p-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';
const sel = 'h-9 rounded-md border bg-transparent px-2 text-sm';

/**
 * U1: campo numérico que guarda el texto tal como se escribe y lo lee con `parseEsNumber` («1.500» = 1500, «23,5» = 23,5).
 * Debajo enseña el valor interpretado («= 1.500,00 €») o, si no se entiende, lo dice en rojo. `pct` guarda la fracción
 * (12 % → 0,12) y enseña el porcentaje. Si el valor cambia desde fuera (p. ej. se quita un servicio), el texto se rehace.
 */
function NumInput({ value, onChange, kind, currency, label, invalid }: { value: number | null; onChange: (v: number | null) => void; kind: 'money' | 'pct' | 'num'; currency?: string | null; label?: string; invalid?: boolean }) {
  const scale = kind === 'pct' ? 100 : 1;
  const shown = (v: number | null) => (v === null ? null : Math.round(v * scale * 10000) / 10000);
  const [text, setText] = useState(toEsInput(shown(value)));
  const parsed = parseEsNumber(text);
  useEffect(() => {
    const p = parseEsNumber(text);
    if (shown(p === null ? null : p / scale) !== shown(value)) setText(toEsInput(shown(value)));
  }, [value]);
  return (
    <>
      <Input
        value={text}
        aria-label={label}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          setText(e.target.value);
          const p = parseEsNumber(e.target.value);
          onChange(p === null ? null : p / scale);
        }}
        inputMode="decimal"
      />
      {text.trim() !== '' && (
        <span className={parsed === null ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
          {parsed === null ? 'No se entiende la cifra (p. ej. 1.500 o 23,5)' : esEcho(parsed, kind, currency)}
        </span>
      )}
    </>
  );
}
const money = (v: number | null | undefined, cur: string | null) => fmtMoney(v, cur, { decimals: 2 });

function Field({ label, children, hint, required, invalid }: { label: string; children: React.ReactNode; hint?: string; required?: boolean; invalid?: boolean }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className={invalid ? 'text-destructive' : undefined}>
        {label}
        {required && ' *'}
        {invalid && ' (falta)'}
      </span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

/**
 * ADS-17-PLAN: grupo plegable del formulario. Cerrado se lee su resumen (lo que hay ahora) y, si falta algo tras intentar
 * pactar, lo dice en rojo. El estado abierto lo lleva el formulario para abrir solo los grupos con campos que faltan.
 */
function Group({ title, summary, open, onToggle, missing, children }: { title: string; summary: string; open: boolean; onToggle: (open: boolean) => void; missing?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)} className="group rounded-lg border">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-2.5 hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{title}</span>
          <span className={missing ? 'block text-xs text-destructive' : 'block truncate text-xs text-muted-foreground'}>{missing ? `Falta algo · ${summary}` : summary}</span>
        </span>
        <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t p-4">{children}</div>
    </details>
  );
}

function QualitySelect({ value, onChange, label }: { value: Quality; onChange: (q: Quality) => void; label: string }) {
  return (
    <select className={sel} value={value} onChange={(e) => onChange(e.target.value as Quality)} aria-label={label}>
      {QUALITY.map((q) => (
        <option key={q} value={q}>
          {QUALITY_LABEL[q]}
        </option>
      ))}
    </select>
  );
}

export function AgreementFormView({
  accountId,
  initial,
  currency,
  leadsPerMonth,
  canSave,
  cannotSave,
  feeHidden,
  needsReason,
  baseVersion,
  storedCplMax,
  collapsed = false
}: {
  accountId: string;
  initial: AgreementForm;
  currency: string | null;
  leadsPerMonth: number | null;
  canSave: boolean;
  cannotSave: string | null;
  feeHidden: boolean;
  needsReason: boolean;
  /** Versión sobre la que se edita (null si es la primera): el servidor no deja pisar otra más nueva. */
  baseVersion: number | null;
  storedCplMax: number | null;
  /** Con un acuerdo vigente, los grupos arrancan cerrados (la página ya enseña la lectura compacta). */
  collapsed?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [f, setF] = useState<AgreementForm>(initial);
  // Es la de los campos que hay en pantalla: no cambia al refrescar, solo al pactar desde aquí.
  const [version, setVersion] = useState(baseVersion);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  // U20 (tanda 6): borrador (en este navegador; no crea versión ni cambia el acuerdo vigente) frente a «Pactar y activar».
  const [draft, setDraft] = useState<AgreementDraft | null>(null);
  const [savedDraftJson, setSavedDraftJson] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  // Revisor de la tanda 6: el borrador se lee solo al montar (tras un `router.refresh()` `initial` cambia de identidad y el
  // aviso volvería a salir después de «Recuperar»).
  const initialRef = useRef(initial);
  useEffect(() => {
    try {
      const d = parseDraft(window.localStorage.getItem(draftKey(accountId)));
      if (d && JSON.stringify(d.form) !== JSON.stringify(initialRef.current)) setDraft(d);
    } catch {
      // Sin acceso al almacenamiento del navegador: el formulario funciona igual, sin borrador.
    }
  }, [accountId]);
  const current = JSON.stringify({ form: f, reason });
  const dirty = JSON.stringify(f) !== JSON.stringify(initial) && current !== savedDraftJson;
  // Sin aviso si no se puede guardar (cuenta simulada o sin cliente): no hay nada que perder.
  useEffect(() => {
    if (!dirty || !canSave) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty, canSave]);
  const cpl = useMemo(() => agreementCpl(f, leadsPerMonth), [f, leadsPerMonth]);
  const missing = useMemo(() => missingAgreementFields(f, { needsReason, reason }), [f, needsReason, reason]);
  const bad = (k: string) => tried && missing.has(k);
  // ADS-17-PLAN: grupos plegables. Al intentar pactar con algo que falta, se abren los grupos afectados.
  const [openGroups, setOpenGroups] = useState<Set<AgreementGroup>>(() => new Set(collapsed ? [] : AGREEMENT_GROUPS));
  const missingGroups = useMemo(() => groupsWithMissing(missing), [missing]);
  const groupProps = (g: AgreementGroup) => ({
    open: openGroups.has(g),
    missing: tried && missingGroups.has(g),
    onToggle: (open: boolean) =>
      setOpenGroups((p) => {
        if (p.has(g) === open) return p;
        const n = new Set(p);
        if (open) n.add(g);
        else n.delete(g);
        return n;
      })
  });
  const openThese = (gs: Iterable<AgreementGroup>) => setOpenGroups((p) => new Set([...p, ...gs]));
  const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 1000) / 10} %`);
  const rulesCount = [f.rulesNoHace, f.rulesNoTocar, f.rulesSeparaciones].filter((x) => x.trim()).length;
  const saveDraft = () => {
    try {
      const d: AgreementDraft = { at: new Date().toISOString(), form: f, reason };
      window.localStorage.setItem(draftKey(accountId), JSON.stringify(d));
      setSavedDraftJson(current);
      setDraft(null);
      setMsg({ ok: true, text: 'Borrador guardado en este navegador. No crea versión ni cambia el acuerdo vigente: cuando esté todo, «Pactar y activar».' });
    } catch {
      setMsg({ ok: false, text: 'Este navegador no deja guardar el borrador (modo privado o almacenamiento bloqueado). No cierres la página sin pactar.' });
    }
  };
  const dropDraft = () => {
    try {
      window.localStorage.removeItem(draftKey(accountId));
    } catch {
      // nada que hacer
    }
    setDraft(null);
    setSavedDraftJson(null);
  };
  const set = <K extends keyof AgreementForm>(k: K, v: AgreementForm[K]) => setF((p) => ({ ...p, [k]: v }));
  const setSvc = (i: number, patch: Partial<ServiceEconomy>) => setF((p) => ({ ...p, services: p.services.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const setCal = (i: number, patch: Partial<CalendarEntry>) => setF((p) => ({ ...p, calendar: p.calendar.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const svcQuality = (s: ServiceEconomy): Quality => s.quality.ticket ?? 'sector';

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        const miss = missingSentence(missing);
        if (miss) {
          setTried(true);
          openThese(missingGroups);
          setMsg({ ok: false, text: miss });
          return;
        }
        if (cpl.error && !feeHidden) {
          setTried(true);
          openThese(['economia', 'inversion']);
          setMsg({ ok: false, text: cpl.error });
          return;
        }
        start(async () => {
          const r = await saveAdsAgreementAction(accountId, f, needsReason ? reason : null, version);
          if (r.ok) {
            setVersion(r.version);
            setMsg({ ok: true, text: `Acuerdo pactado y activo como versión ${r.version}. CPL máximo de medios: ${money(r.cplMax, currency)}. Desde ahora, Cartera y las reglas lo usan en lugar del provisional.` });
            setReason('');
            setTried(false);
            dropDraft();
            router.refresh();
          } else setMsg({ ok: false, text: r.error });
        });
      }}
    >
      {draft && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border bg-warning-soft px-3 py-2 text-sm text-warning-strong">
          <span>Tienes un borrador guardado en este navegador ({fmtWhen(draft.at)}) distinto del acuerdo de la página.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setF({ ...initial, ...draft.form });
              setReason(draft.reason);
              setSavedDraftJson(JSON.stringify({ form: { ...initial, ...draft.form }, reason: draft.reason }));
              setDraft(null);
            }}
          >
            Recuperar el borrador
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => window.confirm('¿Descartar el borrador guardado en este navegador?') && dropDraft()}>
            Descartar
          </Button>
        </div>
      )}
      <div className="space-y-2">
      <Group title="Qué compra el cliente" summary={`${OUTCOME_LABEL[f.outcome]} · cierre sobre lead ${f.leadType === 'cualificado' ? 'cualificado' : 'bruto'}`} {...groupProps('compra')}>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="sr-only">Qué compra el cliente</legend>
        <Field label="Resultado que compra" required hint="Lo más abajo del embudo que el cliente sea capaz de informar.">
          <select className={sel} value={f.outcome} onChange={(e) => set('outcome', e.target.value as AgreementForm['outcome'])}>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {OUTCOME_LABEL[o]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="La tasa de cierre es de…" required hint="Tiene que ser del mismo tipo de lead que se cuenta.">
          <select className={sel} value={f.leadType} onChange={(e) => set('leadType', e.target.value as AgreementForm['leadType'])}>
            <option value="bruto">lead bruto a venta</option>
            <option value="cualificado">lead cualificado a venta</option>
          </select>
        </Field>
        <Field label="Qué es un lead válido">
          <Input value={f.validLead} onChange={(e) => set('validLead', e.target.value)} maxLength={500} placeholder="p. ej. formulario o llamada de más de 30 s" />
        </Field>
        <Field label="Qué es un lead cualificado">
          <Input value={f.qualifiedLead} onChange={(e) => set('qualifiedLead', e.target.value)} maxLength={500} placeholder="p. ej. pide presupuesto de un servicio que hacemos, en la zona" />
        </Field>
        <Field label="Quién lo marca">
          <Input value={f.whoMarks} onChange={(e) => set('whoMarks', e.target.value)} maxLength={200} placeholder="p. ej. el cliente, en la lista semanal" />
        </Field>
      </fieldset>
      </Group>

      <Group title="Economía por servicio" summary={`${f.services.length} servicio${f.services.length === 1 ? '' : 's'}${f.services.some((s) => s.name.trim()) ? `: ${f.services.map((s) => s.name.trim()).filter(Boolean).join(', ')}` : ''}`} {...groupProps('economia')}>
      <fieldset className="space-y-2">
        <legend className="sr-only">Economía por servicio</legend>
        <p className="text-xs text-muted-foreground">Valor del lead = ticket × margen × tasa de cierre × recurrencia. Si no se dice la parte de los leads de cada servicio, se reparten por igual.</p>
        <div className="space-y-3">
          {f.services.map((s, i) => (
            <div key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-4 lg:grid-cols-8">
              <Field label="Servicio" required invalid={bad(`svc.${i}.name`)}>
                <Input value={s.name} onChange={(e) => setSvc(i, { name: e.target.value })} maxLength={120} aria-invalid={bad(`svc.${i}.name`) || undefined} />
              </Field>
              <Field label="Ticket medio" required invalid={bad(`svc.${i}.ticket`)}>
                <NumInput kind="money" currency={currency} value={s.ticket} onChange={(v) => setSvc(i, { ticket: v })} invalid={bad(`svc.${i}.ticket`)} />
              </Field>
              <Field label="Margen %" required invalid={bad(`svc.${i}.margin`)}>
                <NumInput kind="pct" value={s.margin} onChange={(v) => setSvc(i, { margin: v })} invalid={bad(`svc.${i}.margin`)} />
              </Field>
              <Field label="Cierre %" required invalid={bad(`svc.${i}.closeRate`)}>
                <NumInput kind="pct" value={s.closeRate} onChange={(v) => setSvc(i, { closeRate: v })} invalid={bad(`svc.${i}.closeRate`)} />
              </Field>
              <Field label="Recurrencia ×" hint="1 = sin">
                <NumInput kind="num" value={s.recurrence} onChange={(v) => setSvc(i, { recurrence: v })} />
              </Field>
              <Field label="Parte de leads %">
                <NumInput kind="pct" value={s.share} onChange={(v) => setSvc(i, { share: v })} />
              </Field>
              <Field label="Capacidad/sem.">
                <NumInput kind="num" value={s.capacityPerWeek} onChange={(v) => setSvc(i, { capacityPerWeek: v })} />
              </Field>
              <Field label="Calidad">
                <QualitySelect label={`Calidad de los datos de ${s.name || 'este servicio'}`} value={svcQuality(s)} onChange={(q) => setSvc(i, { quality: { ticket: q, margin: q, closeRate: q, recurrence: q } })} />
              </Field>
              {f.services.length > 1 && (
                <div className="sm:col-span-4 lg:col-span-8">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setF((p) => ({ ...p, services: p.services.filter((_, j) => j !== i) }))}>
                    <Trash2 aria-hidden /> Quitar este servicio
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
        {f.services.length < 12 && (
          <Button type="button" size="sm" variant="outline" onClick={() => setF((p) => ({ ...p, services: [...p.services, { name: '', ticket: null, margin: null, closeRate: null, recurrence: 1, share: null, capacityPerWeek: null, quality: {} }] }))}>
            <Plus aria-hidden /> Añadir servicio
          </Button>
        )}
      </fieldset>
      </Group>

      <Group title="Cuánto se invierte" summary={`${pct(f.investShare)} del margen · habitual ${money(f.budgetUsual, currency)}/mes${f.capacityPerWeek ? ` · capacidad ${f.capacityPerWeek}/sem.` : ''}`} {...groupProps('inversion')}>
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="sr-only">Cuánto se invierte</legend>
        <Field label="% del margen que acepta invertir en captar" required invalid={bad('investShare')}>
          <NumInput kind="pct" value={f.investShare} onChange={(v) => set('investShare', v)} invalid={bad('investShare')} />
        </Field>
        <Field label="Calidad de ese %">
          <QualitySelect label="Calidad del porcentaje que se invierte" value={f.investShareQuality} onChange={(q) => set('investShareQuality', q)} />
        </Field>
        {feeHidden ? (
          <div className="text-xs text-muted-foreground sm:pt-6">La cuota de agencia la ven solo administradores; al guardar se conserva la que haya y el CPL máximo la descuenta.</div>
        ) : (
          <Field label="Cuota de agencia al mes" hint="Solo administradores. Se reparte por lead con el volumen de 90 días.">
            <NumInput kind="money" currency={currency} value={f.agencyFeeMonthly} onChange={(v) => set('agencyFeeMonthly', v)} />
          </Field>
        )}
        <Field label="Presupuesto de medios mínimo">
          <NumInput kind="money" currency={currency} value={f.budgetMin} onChange={(v) => set('budgetMin', v)} />
        </Field>
        <Field label="Habitual (al mes)" required invalid={bad('budgetUsual')}>
          <NumInput kind="money" currency={currency} value={f.budgetUsual} onChange={(v) => set('budgetUsual', v)} invalid={bad('budgetUsual')} />
        </Field>
        <Field label="Máximo sin preguntar">
          <NumInput kind="money" currency={currency} value={f.budgetMax} onChange={(v) => set('budgetMax', v)} />
        </Field>
        <Field label="Capacidad total (leads o citas por semana)" hint="Con la agenda llena no se propone subir.">
          <NumInput kind="num" value={f.capacityPerWeek} onChange={(v) => set('capacityPerWeek', v)} />
        </Field>
      </fieldset>
      </Group>

      <div className="rounded-lg border bg-muted/30 p-4 text-sm" aria-live="polite">
        <p className="font-semibold">CPL máximo de medios (calculado)</p>
        {cpl.services.length > 0 && (
          <p className="text-muted-foreground">
            Valor del lead: {cpl.services.map((s) => `${s.name} ${money(s.leadValue, currency)} (${Math.round(s.share * 100)} %)`).join(' · ')} → media <strong>{money(cpl.leadValue, currency)}</strong>
          </p>
        )}
        {cpl.cplGross !== null && !feeHidden && (
          <p className="text-muted-foreground">
            × % invertido = {money(cpl.cplGross, currency)}
            {!feeHidden && cpl.feePerLead !== null && ` − cuota por lead ${money(cpl.feePerLead, currency)} (con ${leadsPerMonth ?? 0} leads al mes de los últimos 90 días)`}
          </p>
        )}
        {cpl.error && !(feeHidden && /cuota/.test(cpl.error)) ? (
          <p className="text-warning-strong">{cpl.error}</p>
        ) : feeHidden ? (
          <p>
            CPL máximo guardado ahora: <strong>{money(storedCplMax, currency)}</strong>. Al guardar se recalcula.
          </p>
        ) : (
          <p className="text-lg">
            <strong>{money(cpl.cplMax, currency)}</strong> <span className="text-xs text-muted-foreground">· calidad del dato: {QUALITY_LABEL[cpl.quality]}</span>
          </p>
        )}
      </div>

      <Group title="Calendario comercial" summary={f.calendar.length ? `${f.calendar.length} fecha${f.calendar.length === 1 ? '' : 's'} marcada${f.calendar.length === 1 ? '' : 's'}` : 'Sin fechas'} {...groupProps('calendario')}>
      <fieldset className="space-y-2">
        <legend className="sr-only">Calendario comercial</legend>
        <p className="text-xs text-muted-foreground">Cierres, picos, temporadas y servicios que se apagan. Los cierres reparten el presupuesto del mes y bajan la previsión.</p>
        {f.calendar.map((c, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[9rem_9rem_12rem_1fr_auto]">
            <Input type="date" value={c.from} onChange={(e) => setCal(i, { from: e.target.value })} aria-label="Desde" />
            <Input type="date" value={c.to} onChange={(e) => setCal(i, { to: e.target.value })} aria-label="Hasta" />
            <select className={sel} value={c.kind} onChange={(e) => setCal(i, { kind: e.target.value as CalendarEntry['kind'] })} aria-label="Tipo">
              {Object.entries(CALENDAR_KIND_LABEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            <Input value={c.note} onChange={(e) => setCal(i, { note: e.target.value })} maxLength={120} placeholder="Nota" aria-label="Nota" />
            <Button type="button" size="sm" variant="ghost" onClick={() => setF((p) => ({ ...p, calendar: p.calendar.filter((_, j) => j !== i) }))} aria-label="Quitar">
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setF((p) => ({ ...p, calendar: [...p.calendar, { from: p.agreedOn, to: p.agreedOn, kind: 'cierre', note: '' }] }))}>
          <Plus aria-hidden /> Añadir fecha
        </Button>
      </fieldset>
      </Group>

      <Group title="Reglas del cliente" summary={rulesCount ? `${rulesCount} de 3 con texto` : 'Sin reglas escritas'} {...groupProps('reglas')}>
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="sr-only">Reglas del cliente</legend>
        <Field label="Lo que no hace">
          <textarea className={`${area} h-20`} value={f.rulesNoHace} onChange={(e) => set('rulesNoHace', e.target.value)} maxLength={1000} />
        </Field>
        <Field label="Términos y campañas que no se tocan">
          <textarea className={`${area} h-20`} value={f.rulesNoTocar} onChange={(e) => set('rulesNoTocar', e.target.value)} maxLength={1000} />
        </Field>
        <Field label="Separaciones con motivo de negocio">
          <textarea className={`${area} h-20`} value={f.rulesSeparaciones} onChange={(e) => set('rulesSeparaciones', e.target.value)} maxLength={1000} />
        </Field>
      </fieldset>
      </Group>

      <Group title="Quién lo pactó" summary={`${f.agreedWith.trim() || 'Sin persona'} · ${f.agreedOn || 'sin fecha'}`} {...groupProps('pacto')}>
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="sr-only">Quién lo pactó</legend>
        <Field label="Con quién (persona del cliente)" required invalid={bad('agreedWith')}>
          <Input value={f.agreedWith} onChange={(e) => set('agreedWith', e.target.value)} maxLength={120} aria-invalid={bad('agreedWith') || undefined} />
        </Field>
        <Field label="Fecha del acuerdo" required invalid={bad('agreedOn')}>
          <Input type="date" value={f.agreedOn} onChange={(e) => set('agreedOn', e.target.value)} aria-invalid={bad('agreedOn') || undefined} />
        </Field>
        <Field label="Notas">
          <Input value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={2000} />
        </Field>
        {needsReason && (
          <div className="sm:col-span-3">
            <Field label="Por qué cambia el acuerdo" required invalid={bad('reason')} hint="Solo al pactar: precios, equipo comercial, tasa de cierre que se desvía, dos meses fuera de banda, revisión de 6 meses… Para corregir una errata sin crear versión, guarda el borrador y pacta cuando esté todo.">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} aria-invalid={bad('reason') || undefined} />
            </Field>
          </div>
        )}
      </fieldset>
      </Group>
      </div>

      <p className="text-xs text-muted-foreground">
        «Guardar borrador» queda en este navegador y no toca el acuerdo vigente. «Pactar y activar» crea una versión nueva; las anteriores se conservan.
      </p>
      {/* ADS-17-PLAN: el guardado siempre a la vista (barra fija al pie mientras se edita), con el estado y el mensaje. */}
      <div className="sticky bottom-0 z-10 -mx-5 -mb-5 space-y-2 rounded-b-xl border-t bg-card/95 px-5 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={pending || current === savedDraftJson} onClick={saveDraft}>
            <FileText aria-hidden /> Guardar borrador
          </Button>
          <Button type="submit" disabled={pending || !canSave} title={cannotSave ?? undefined}>
            <Save aria-hidden /> {pending ? 'Pactando…' : 'Pactar y activar (versión nueva)'}
          </Button>
          {dirty && canSave && <span className="text-xs text-warning-strong">Cambios sin guardar</span>}
          {!dirty && savedDraftJson && current === savedDraftJson && <span className="text-xs text-muted-foreground">Borrador guardado en este navegador, sin pactar.</span>}
          {!dirty && !(savedDraftJson && current === savedDraftJson) && canSave && <span className="text-xs text-muted-foreground">Sin cambios</span>}
          {!canSave && cannotSave && <span className="text-xs text-muted-foreground">{cannotSave}</span>}
        </div>
        {msg && (
          <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
            {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
            <span>{msg.text}</span>
          </p>
        )}
      </div>
    </form>
  );
}
