'use client';

// Google Ads · Planificación · ensayo de cambios (ADS-17-EXECUI, 17 dic 2026). Flujo compacto: propuesta de la revisión →
// técnica → campaña → valores → «Ensayar». El servidor rehace la foto de la cuenta y corre el motor de vista previa
// (`lib/ads/execution/engine.ts`); aquí solo se guardan los resultados para compararlos y ver la vuelta atrás, sin más
// peticiones. Nada se aplica en Google Ads: el resultado es «hazlo a mano», «no se puede» o «ya está así».
// Los datos ficticios van aparte («Ejemplo ficticio») y nunca se mezclan con los de la cuenta.
import { useMemo, useState, useTransition } from 'react';
import { FlaskConical, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { money } from '@/lib/ads/format';
import { simulateRehearsalAction } from '@/lib/ads/preview/actions';
import {
  DAY_PRESET_LABEL,
  MAX_COMPARE,
  TECHNIQUE_FORM,
  TECHNIQUE_SHORT,
  type DayPreset,
  type RehearsalBundle,
  type RehearsalCampaign,
  type RehearsalSource,
  type RehearsalTechnique,
  type RehearsalValues
} from '@/lib/ads/preview/contract';
import { CompareTable, ResultCard, type OkResult } from './execution-result';

const INPUT = 'h-9 w-full rounded-md border bg-background px-2 text-sm';
const LABEL = 'block text-xs font-medium text-muted-foreground';
const HOURS = Array.from({ length: 25 }, (_, h) => h);

export type Fields = {
  amount: string;
  targetCpa: string;
  adGroupRef: string;
  cpc: string;
  allDay: boolean;
  days: DayPreset;
  startHour: number;
  endHour: number;
  searchPartners: boolean;
  display: boolean;
  device: 'MOBILE' | 'DESKTOP' | 'TABLET';
  modifierPct: string;
  geoTargetType: 'PRESENCE' | 'PRESENCE_OR_INTEREST';
};

const dec = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));
const parseNum = (s: string) => {
  const n = Number(s.trim().replace(/\s/g, '').replace(',', '.'));
  return s.trim() && Number.isFinite(n) ? n : NaN;
};

/** Valores de partida del formulario: lo que la campaña tiene hoy (el «antes»). Volver aquí es deshacer el ensayo. */
export function fieldsFor(c: RehearsalCampaign | undefined, bundle: RehearsalBundle, technique: RehearsalTechnique): Fields {
  const groups = bundle.adGroups.filter((g) => g.campaignRef === c?.ref);
  const g = groups[0];
  return {
    amount: dec(c?.budget ?? null),
    targetCpa: dec(c?.targetCpa ?? null),
    adGroupRef: g?.ref ?? '',
    cpc: dec(g?.cpc ?? null),
    allDay: false,
    days: 'todos',
    startHour: technique === 'T13' ? 7 : 8,
    endHour: technique === 'T13' ? 24 : 20,
    searchPartners: c?.networks?.searchPartners ?? false,
    display: c?.networks?.display ?? false,
    device: 'MOBILE',
    modifierPct: '',
    geoTargetType: c?.geoTargetType === 'PRESENCE_OR_INTEREST' ? 'PRESENCE' : 'PRESENCE_OR_INTEREST'
  };
}

/** Valores que se envían al servidor (que los vuelve a validar todos). */
export function valuesFrom(technique: RehearsalTechnique, f: Fields): RehearsalValues {
  switch (TECHNIQUE_FORM[technique]) {
    case 'presupuesto':
      return { form: 'presupuesto', amount: parseNum(f.amount) };
    case 'objetivo_cpa':
      return { form: 'objetivo_cpa', targetCpa: parseNum(f.targetCpa) };
    case 'cpc_grupo':
      return { form: 'cpc_grupo', adGroupRef: f.adGroupRef, cpc: parseNum(f.cpc) };
    case 'horario':
      return { form: 'horario', allDay: f.allDay, days: f.days, startHour: f.startHour, endHour: f.endHour };
    case 'redes':
      return { form: 'redes', searchPartners: f.searchPartners, display: f.display };
    case 'dispositivo':
      return { form: 'dispositivo', device: f.device, modifierPct: f.modifierPct.trim() ? parseNum(f.modifierPct) : null };
    case 'tipo_geo':
      return { form: 'tipo_geo', geoTargetType: f.geoTargetType };
  }
}

function campaignLine(c: RehearsalCampaign, currency: string): string {
  const parts = [c.statusLabel, c.biddingLabel + (c.portfolio ? ' (cartera)' : '')];
  parts.push(c.budget === null ? 'presupuesto sin leer' : `${money(c.budget, currency)}/día${c.budgetShared ? ' compartido' : ''}`);
  if (c.targetCpa !== null) parts.push(`CPA objetivo ${money(c.targetCpa, currency)}`);
  parts.push(`horario: ${c.scheduleText}`);
  if (c.lockedUntil) parts.push(`manos quietas hasta ${c.lockedUntil.split('-').reverse().join('/')}`);
  return parts.join(' · ');
}

export function ExecutionRehearsal({ accountId, real, example }: { accountId: string; real: RehearsalBundle; example: RehearsalBundle }) {
  const [source, setSource] = useState<RehearsalSource>(real.unavailable ? 'ejemplo' : 'real');
  const bundle = source === 'real' ? real : example;
  const firstTechnique = (b: RehearsalBundle, proposalRef: string) => b.proposals.find((p) => p.ref === proposalRef)?.techniques[0] ?? b.techniques[0] ?? 'T15';
  const [operation,setOperation]=useState('');
  const context=source==='real' && !real.simulatedAccount ? real.checks : null;
  const check=context?.options.find(o=>String(o.id)===operation);
  const [proposalRef, setProposalRef] = useState('');
  const [technique, setTechnique] = useState<RehearsalTechnique>(firstTechnique(bundle, ''));
  const [campaignRef, setCampaignRef] = useState(bundle.campaigns[0]?.ref ?? '');
  const campaign = bundle.campaigns.find((c) => c.ref === campaignRef);
  const [fields, setFields] = useState<Fields>(() => fieldsFor(campaign, bundle, technique));
  const [results, setResults] = useState<OkResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const proposal = bundle.proposals.find((p) => p.ref === proposalRef);
  const techniques = proposal ? proposal.techniques : bundle.techniques;
  const campaigns = useMemo(() => {
    const preferred = proposal?.campaignRefs ?? [];
    return [...bundle.campaigns].sort((a, b) => Number(preferred.includes(b.ref)) - Number(preferred.includes(a.ref)));
  }, [bundle, proposal]);
  const form = TECHNIQUE_FORM[technique];
  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setFields((f) => ({ ...f, [k]: v }));

  const choose = (next: { source?: RehearsalSource; proposalRef?: string; technique?: RehearsalTechnique; campaignRef?: string }) => {
    const b = (next.source ?? source) === 'real' ? real : example;
    // Cambiar de datos o de propuesta reinicia lo que depende de ellas; cambiar técnica o campaña conserva lo demás.
    const reset = next.source !== undefined || next.proposalRef !== undefined;
    const pRef = next.source !== undefined ? '' : (next.proposalRef ?? proposalRef);
    const p = b.proposals.find((x) => x.ref === pRef);
    const allowed = p ? p.techniques : b.techniques;
    const wanted = next.technique ?? (reset ? undefined : technique);
    const t = wanted && allowed.includes(wanted) ? wanted : firstTechnique(b, pRef);
    const cRef = next.campaignRef ?? (reset ? (p?.campaignRefs[0] ?? b.campaigns[0]?.ref ?? '') : campaignRef);
    if (next.source) { setSource(next.source); setOperation(''); }
    setProposalRef(pRef);
    setTechnique(t);
    setCampaignRef(cRef);
    setFields(fieldsFor(b.campaigns.find((c) => c.ref === cRef), b, t));
    setError(null);
  };

  const rehearse = () => {
    setError(null);
    const request = { source, proposalRef: proposalRef || null, technique, campaignRef, values: valuesFrom(technique, fields) };
    start(async () => {
      const r = await simulateRehearsalAction(accountId, request);
      if (!r.ok) return setError(r.error);
      setResults((list) => [r, ...list.filter((x) => x.ref !== r.ref)].slice(0, MAX_COMPARE));
    });
  };

  const unavailable = bundle.unavailable;
  const groups = bundle.adGroups.filter((g) => g.campaignRef === campaignRef);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Datos del ensayo">
        {(['real', 'ejemplo'] as const).map((s) => (
          <Button key={s} type="button" size="sm" variant={source === s ? 'default' : 'outline'} aria-pressed={source === s} onClick={() => source !== s && choose({ source: s })}>
            {s === 'real' ? 'Esta cuenta' : 'Ejemplo ficticio'}
          </Button>
        ))}
        <span className="text-xs text-muted-foreground">
          {source === 'ejemplo' ? 'Datos inventados, separados de la cuenta.' : real.simulatedAccount ? 'Cuenta simulada · foto guardada.' : 'Foto guardada de la cuenta, sin leer en vivo.'}
        </span>
      </div>

      {source==='real'&&!real.simulatedAccount&&(
        <details className="space-y-2 text-sm">
          <summary className="cursor-pointer font-medium">Consultar datos por operación</summary>
          {context ? <>
            <label className="block">Operación
              <select className="mt-1 block w-full min-w-0 max-w-full rounded-md border bg-background p-2" value={operation} onChange={e=>setOperation(e.target.value)}>
                <option value="">Elige una operación</option>
                {context.options.map(o=><option key={o.id} value={o.id}>{o.id} · {o.title}</option>)}
              </select>
            </label>
            {check&&<div aria-live="polite" className="space-y-1">
              {context.measurementIssue&&<p className="font-medium text-destructive">Medición en revisión. No apliques cambios.</p>}
              <p>{check.observations.length?'Datos disponibles · '+check.observations.map(o=>o.detail).join(' · '):'Sin datos recientes para esta operación.'}</p>
              <details key={check.id}>
                <summary className="cursor-pointer">Guía general de comprobación</summary>
                <p>{check.guard}</p>
                <p className="text-muted-foreground">{check.check}</p>
              </details>
            </div>}
          </>:<p>Datos de la cuenta no disponibles.</p>}
        </details>
      )}
      {unavailable ? (
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{unavailable} Prueba con el ejemplo ficticio.</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            rehearse();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              <span className={LABEL}>Propuesta</span>
              <select className={INPUT} value={proposalRef} onChange={(e) => choose({ proposalRef: e.target.value })}>
                <option value="">{bundle.proposals.length ? 'Sin propuesta (libre)' : 'Ninguna con ensayo'}</option>
                {bundle.proposals.map((p) => (
                  <option key={p.ref} value={p.ref}>
                    {p.risk} · {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>Técnica</span>
              <select className={INPUT} value={technique} onChange={(e) => choose({ technique: e.target.value as RehearsalTechnique })}>
                {techniques.map((t) => (
                  <option key={t} value={t}>
                    {t} · {TECHNIQUE_SHORT[t]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>Campaña</span>
              <select className={INPUT} value={campaignRef} onChange={(e) => choose({ campaignRef: e.target.value })}>
                {campaigns.map((c) => (
                  <option key={c.ref} value={c.ref}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {campaign && <p className="text-xs text-muted-foreground">{campaignLine(campaign, bundle.currency)}</p>}

          {proposal && proposal.evidence.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">Evidencia ({proposal.evidence.length})</summary>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {proposal.evidence.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </details>
          )}

          <div className="flex flex-wrap items-end gap-3">
            {form === 'presupuesto' && (
              <label className="w-40">
                <span className={LABEL}>Presupuesto diario ({bundle.currency})</span>
                <input className={INPUT} inputMode="decimal" value={fields.amount} onChange={(e) => set('amount', e.target.value)} required />
              </label>
            )}
            {form === 'objetivo_cpa' && (
              <label className="w-40">
                <span className={LABEL}>CPA objetivo ({bundle.currency})</span>
                <input className={INPUT} inputMode="decimal" value={fields.targetCpa} onChange={(e) => set('targetCpa', e.target.value)} required />
              </label>
            )}
            {form === 'cpc_grupo' && (
              <>
                <label className="w-56">
                  <span className={LABEL}>Grupo</span>
                  <select className={INPUT} value={fields.adGroupRef} onChange={(e) => setFields((f) => ({ ...f, adGroupRef: e.target.value, cpc: dec(groups.find((g) => g.ref === e.target.value)?.cpc ?? null) }))}>
                    {groups.length ? groups.map((g) => <option key={g.ref} value={g.ref}>{g.name}</option>) : <option value="">Sin grupos leídos</option>}
                  </select>
                </label>
                <label className="w-32">
                  <span className={LABEL}>CPC máximo ({bundle.currency})</span>
                  <input className={INPUT} inputMode="decimal" value={fields.cpc} onChange={(e) => set('cpc', e.target.value)} required />
                </label>
              </>
            )}
            {form === 'horario' && (
              <>
                <label className="flex h-9 items-center gap-2 text-sm">
                  <input type="checkbox" checked={fields.allDay} onChange={(e) => set('allDay', e.target.checked)} />
                  Todo el día
                </label>
                {!fields.allDay && (
                  <>
                    <label className="w-40">
                      <span className={LABEL}>Días</span>
                      <select className={INPUT} value={fields.days} onChange={(e) => set('days', e.target.value as DayPreset)}>
                        {(Object.keys(DAY_PRESET_LABEL) as DayPreset[]).map((d) => (
                          <option key={d} value={d}>
                            {DAY_PRESET_LABEL[d]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="w-24">
                      <span className={LABEL}>Desde</span>
                      <select className={INPUT} value={fields.startHour} onChange={(e) => set('startHour', Number(e.target.value))}>
                        {HOURS.slice(0, 24).map((h) => (
                          <option key={h} value={h}>{`${String(h).padStart(2, '0')} h`}</option>
                        ))}
                      </select>
                    </label>
                    <label className="w-24">
                      <span className={LABEL}>Hasta</span>
                      <select className={INPUT} value={fields.endHour} onChange={(e) => set('endHour', Number(e.target.value))}>
                        {HOURS.slice(1).map((h) => (
                          <option key={h} value={h}>{`${String(h).padStart(2, '0')} h`}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
              </>
            )}
            {form === 'redes' && (
              <>
                <label className="flex h-9 items-center gap-2 text-sm">
                  <input type="checkbox" checked={fields.searchPartners} onChange={(e) => set('searchPartners', e.target.checked)} />
                  Socios de búsqueda
                </label>
                <label className="flex h-9 items-center gap-2 text-sm">
                  <input type="checkbox" checked={fields.display} onChange={(e) => set('display', e.target.checked)} />
                  Display en Búsqueda
                </label>
              </>
            )}
            {form === 'dispositivo' && (
              <>
                <label className="w-36">
                  <span className={LABEL}>Dispositivo</span>
                  <select className={INPUT} value={fields.device} onChange={(e) => set('device', e.target.value as Fields['device'])}>
                    <option value="MOBILE">Móvil</option>
                    <option value="DESKTOP">Ordenador</option>
                    <option value="TABLET">Tableta</option>
                  </select>
                </label>
                <label className="w-32">
                  <span className={LABEL}>Ajuste (%)</span>
                  <input className={INPUT} inputMode="decimal" placeholder="sin ajuste" value={fields.modifierPct} onChange={(e) => set('modifierPct', e.target.value)} />
                </label>
              </>
            )}
            {form === 'tipo_geo' && (
              <label className="w-56">
                <span className={LABEL}>Segmentación de zona</span>
                <select className={INPUT} value={fields.geoTargetType} onChange={(e) => set('geoTargetType', e.target.value as Fields['geoTargetType'])}>
                  <option value="PRESENCE">Presencia</option>
                  <option value="PRESENCE_OR_INTEREST">Presencia o interés</option>
                </select>
              </label>
            )}
            <Button type="submit" size="sm" disabled={pending || !campaignRef}>
              <FlaskConical className="size-4" aria-hidden />
              {pending ? 'Ensayando…' : 'Ensayar'}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
      )}

      {bundle.unsupported.length > 0 && <p className="text-xs text-muted-foreground">Solo a mano con esta cuenta: {bundle.unsupported.map((u) => `${TECHNIQUE_SHORT[u.technique]} (${u.reason})`).join('; ')}.</p>}

      {results.length > 0 && (
        <div className="space-y-3" aria-live="polite">
          <CompareTable results={results} />
          {results.map((r) => (
            <ResultCard
              key={r.ref}
              r={r}
              actions={
                <>
                  {r.source === source && (
                    <Button type="button" size="sm" variant="outline" onClick={() => setFields(fieldsFor(campaign, bundle, technique))}>
                      <RotateCcw className="size-4" aria-hidden />
                      Valores de antes
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" aria-label={`Quitar el ensayo ${r.ref}`} onClick={() => setResults((list) => list.filter((x) => x.ref !== r.ref))}>
                    <X className="size-4" aria-hidden />
                  </Button>
                </>
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}
