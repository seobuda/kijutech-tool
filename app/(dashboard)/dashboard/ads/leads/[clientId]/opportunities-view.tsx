'use client';

// Google Ads · oportunidades del CRM en «Leads» de un cliente (ADS-17-OPPUI; adaptador y reglas en lib/ads/opportunities).
// Solo LECTURA con una única acción (readOpportunitiesAction): el permiso se comprueba en el servidor según la fuente.
//  - Ejemplo (lector): datos sintéticos. CSV anonimizado (editor): se lee en memoria y no se guarda.
//  - GoHighLevel (admin): exige marcar la aceptación en pantalla; vale para esta vista, no se guarda ni enciende nada.
//  - Mapeo de etapas: borrador en pantalla; «Aplicar» vuelve a leer con él. No se guarda.
//  - Etapa actual frente a fecha: «Fecha exacta», «Antes de» (cota) o «Sin fecha fiable», siempre a la vista.
// Al navegador solo llegan la instantánea pública (refs «O1», «O2»…): ni ids de contacto ni datos de personas.
import { useCallback, useMemo, useRef, useState, useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { LEAD_STAGES, STAGE_LABEL, type LeadStage } from '@/lib/ads/lead-rules';
// csv.ts es puro (sin server-only, base de datos ni red): apto para el navegador; solo se usa la constante del límite.
import { CSV_MAX_BYTES } from '@/lib/ads/opportunities/csv';
import {
  DATE_QUALITY_LABEL,
  MATCH_LABEL,
  OPP_SOURCE_LABEL,
  OPP_STATUS_LABEL,
  type LagCurve,
  type OpportunitySnapshot,
  type OppSourceKind,
  type PublicDate,
  type PublicStage,
  type StageMap
} from '@/lib/ads/opportunities/contract';
import { readOpportunitiesAction } from '@/lib/ads/opportunities/ui-actions';
import { day, month, num, pct } from '@/lib/ads/format';
import { FlashAt, SimBanner, type Msg } from '../leads-ui';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
export type OppRequest = Parameters<typeof readOpportunitiesAction>[1];
type Result = Awaited<ReturnType<typeof readOpportunitiesAction>>;

// --- Reglas puras de la vista (se prueban en tests/ads-opp-ui.test.ts) ----------------------------------------------

/** Fuentes que puede elegir la persona: el ejemplo siempre; CSV y GoHighLevel, solo quien puede editar. */
export function allowedSources(canEdit: boolean): OppSourceKind[] {
  return canEdit ? ['simulado', 'csv', 'ghl'] : ['simulado'];
}

/** Mapeo de partida: lo que ya viene mapeado en la instantánea. */
export function mapFromStages(stages: PublicStage[]): StageMap {
  const m: StageMap = {};
  for (const s of stages) if (s.mappedTo) m[s.stageId] = s.mappedTo;
  return m;
}

/** Completa con las sugerencias por nombre solo las etapas sin mapear (nunca pisa lo elegido). */
export function withSuggestions(stages: PublicStage[], draft: StageMap): StageMap {
  const m: StageMap = { ...draft };
  for (const s of stages) if (!m[s.stageId] && s.suggested) m[s.stageId] = s.suggested;
  return m;
}

/** Etapas que no se reconocen: ni mapeadas en el borrador ni con sugerencia. */
export function unknownStages(stages: PublicStage[], draft: StageMap): PublicStage[] {
  return stages.filter((s) => !draft[s.stageId] && !s.suggested);
}

/** El mapeo solo vale para etapas que existen en la instantánea (un id inventado no se manda). */
export function cleanDraft(stages: PublicStage[], draft: StageMap): StageMap {
  const ids = new Set(stages.map((s) => s.stageId));
  const m: StageMap = {};
  for (const [k, v] of Object.entries(draft)) if (ids.has(k) && (LEAD_STAGES as readonly string[]).includes(v)) m[k] = v;
  return m;
}

export function sameMap(a: StageMap, b: StageMap): boolean {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
}

/** Petición para el servidor. GoHighLevel sin aceptación marcada no lleva `optIn` (el servidor no lee nada). */
export function buildRequest(source: OppSourceKind, opts: { map: StageMap; optIn: boolean; csvText: string; dateOrder: 'dmy' | 'mdy' | null; crossWithForms: boolean }): OppRequest {
  if (source === 'csv') return { source, stageMap: opts.map, csvText: opts.csvText, dateOrder: opts.dateOrder };
  if (source === 'ghl') return { source, stageMap: opts.map, optIn: opts.optIn === true, crossWithForms: opts.crossWithForms };
  return { source, stageMap: Object.keys(opts.map).length ? opts.map : null };
}

export const QUALITY_TONE: Record<PublicDate['quality'], Tone> = { exacta: 'success', cota: 'warning', desconocida: 'neutral' };

/** Fecha con su calidad: «12 nov» (exacta), «antes del 12 nov» (cota) o «sin fecha». */
export function dateText(d: PublicDate | null): string {
  if (!d) return '—';
  if (!d.date || d.quality === 'desconocida') return 'sin fecha';
  return d.quality === 'cota' ? `antes del ${day(d.date)}` : day(d.date);
}

/** Una línea por curva (T11): cuándo llega la mitad y el 80 %, y cuántos casos quedan fuera por no tener fecha exacta. */
export function lagLine(c: LagCurve | null): string {
  if (!c) return '';
  const label = c.kind === 'cualificado' ? 'Cualificado' : 'Venta';
  const out = c.boundedEvents + c.unknownEvents;
  const aside = out ? ` ${out} sin fecha exacta, fuera.` : '';
  if (!c.enough) return `${label}: sin curva. ${c.reason ?? ''}${aside}`.trim();
  const wait = c.waitDays !== null ? `; esperar ${c.waitDays} días para juzgar` : '';
  return `${label}: la mitad a los ${num(c.medianDays)} días, el 80 % a los ${num(c.p80Days)}${wait} (${c.exactEvents} con fecha exacta).${aside}`;
}

/** Tasa de cierre (T32) con su prudencia: sin datos, inmadura o caída que se puede afirmar. */
export function closeLine(s: OpportunitySnapshot): { tone: 'ok' | 'warn' | 'muted'; text: string } {
  const c = s.closeRate;
  if (!c) return { tone: 'muted', text: 'Cierre: sin datos.' };
  if (!c.enough) return { tone: 'muted', text: `Cierre: sin datos. ${c.reason ?? ''}`.trim() };
  const base = `Cierre: ${pct(c.cohort.current.rate)} (${c.cohort.current.sales} ventas) frente a ${pct(c.cohort.previous.rate)}.`;
  if (c.dropTrusted) return { tone: 'warn', text: `${base} Cae más de un tercio.` };
  if (c.drop && c.currentImmature) return { tone: 'muted', text: `${base} Parece caer, pero el trimestre aún no ha madurado.` };
  return { tone: 'ok', text: base };
}

/** Cifras agregadas a la vista (como mucho 4) y el resto plegado. */
export function headline(s: OpportunitySnapshot): { label: string; value: string }[] {
  const t = s.totals;
  return [
    { label: 'Oportunidades', value: num(t.opportunities) },
    { label: 'Con su formulario', value: num(t.matched) },
    { label: 'Sin formulario', value: num(t.withoutSubmission) },
    { label: 'Etapa sin mapear', value: num(t.unmappedStages) }
  ];
}

// --- Presentación (pura: se pinta en las pruebas con datos sintéticos) ------------------------------------------------

const SELECT = 'h-8 w-full min-w-0 rounded-md border bg-background px-2 text-sm disabled:opacity-50';

export function StageMapper({ stages, draft, canEdit, onChange }: { stages: PublicStage[]; draft: StageMap; canEdit: boolean; onChange?: (id: string, v: LeadStage | null) => void }) {
  if (!stages.length) return <p className="text-sm text-muted-foreground">Sin etapas leídas.</p>;
  return (
    <ul className="divide-y rounded-lg border" aria-label="Etapas del embudo y su equivalente">
      {stages.map((s) => {
        const v = draft[s.stageId] ?? null;
        const unknown = !v && !s.suggested;
        return (
          <li key={s.stageId} className="grid gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_11rem] sm:items-center" data-stage-state={v ? 'mapeada' : unknown ? 'desconocida' : 'sugerida'}>
            <span className="min-w-0 text-sm">
              <span className="font-medium">{s.label}</span> <span className="text-muted-foreground">· {s.count}</span>{' '}
              {unknown ? <Badge tone="warning">Desconocida</Badge> : !v && s.suggested ? <Badge tone="info">{`Sugerida: ${STAGE_LABEL[s.suggested]}`}</Badge> : null}
            </span>
            <select className={SELECT} value={v ?? ''} disabled={!canEdit} onChange={(e) => onChange?.(s.stageId, (e.target.value || null) as LeadStage | null)} aria-label={`Equivalente de ${s.label}`}>
              <option value="">Sin mapear</option>
              {LEAD_STAGES.map((st) => (
                <option key={st} value={st}>
                  {STAGE_LABEL[st]}
                </option>
              ))}
            </select>
          </li>
        );
      })}
    </ul>
  );
}

function DateCell({ d }: { d: PublicDate | null }) {
  return (
    <td className="py-1.5 pr-2">
      {dateText(d)} {d && <Badge tone={QUALITY_TONE[d.quality]}>{DATE_QUALITY_LABEL[d.quality]}</Badge>}
    </td>
  );
}

const TONE_CLASS = { ok: 'text-muted-foreground', warn: 'text-warning-strong', muted: 'text-muted-foreground' } as const;

export function OpportunityPanel({ snapshot: s }: { snapshot: OpportunitySnapshot }) {
  if (s.state !== 'ok') {
    return (
      <p role={s.state === 'error' || s.state === 'sin_permiso' ? 'alert' : 'status'} className={s.state === 'error' || s.state === 'sin_permiso' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'} data-opp-state={s.state}>
        {s.message ?? 'Sin datos.'}
      </p>
    );
  }
  const cl = closeLine(s);
  const t = s.totals;
  return (
    <div className="space-y-3 text-sm" data-opp-state="ok" data-opp-source={s.source ?? ''}>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {headline(s).map((h) => (
          <div key={h.label} className="rounded-lg border px-3 py-2">
            <dt className="text-xs text-muted-foreground">{h.label}</dt>
            <dd className="font-semibold tabular-nums">{h.value}</dd>
          </div>
        ))}
      </dl>
      <ul className="space-y-0.5">
        <li className={s.qualificationLag?.enough ? '' : 'text-muted-foreground'}>{lagLine(s.qualificationLag)}</li>
        <li className={s.saleLag?.enough ? '' : 'text-muted-foreground'}>{lagLine(s.saleLag)}</li>
        <li className={TONE_CLASS[cl.tone]}>{cl.text}</li>
      </ul>
      {s.warnings.length > 0 && (
        <ul className="text-xs text-warning-strong" aria-label="Avisos">
          {s.warnings.slice(0, 5).map((w, i) => (
            <li key={`${i}-${w}`}>{w}</li>
          ))}
          {s.warnings.length > 5 && <li>Y {s.warnings.length - 5} avisos más.</li>}
        </ul>
      )}

      <details>
        <summary className="cursor-pointer font-medium">
          Leads del negocio por mes <span className="font-normal text-muted-foreground">· {s.businessLeads.length}</span>
        </summary>
        <div className="mt-2 overflow-auto">
          <table className="w-full min-w-[520px] text-left">
            <caption className="sr-only">Leads del negocio por mes y cruce con el formulario</caption>
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="py-1.5 pr-2 font-medium">Mes</th>
                <th scope="col" className="py-1.5 pr-2 font-medium">Total</th>
                <th scope="col" className="py-1.5 pr-2 font-medium">Con formulario</th>
                <th scope="col" className="py-1.5 pr-2 font-medium">Sin formulario</th>
                <th scope="col" className="py-1.5 pr-2 font-medium">Ambiguos</th>
                <th scope="col" className="py-1.5 pr-2 font-medium">Sin cruzar</th>
              </tr>
            </thead>
            <tbody>
              {[...s.businessLeads].reverse().map((m) => (
                <tr key={m.month} className="border-b last:border-b-0">
                  <td className="py-1.5 pr-2">{month(m.month)}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{m.total}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{m.fromForm}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{m.withoutForm}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{m.ambiguous}</td>
                  <td className="py-1.5 pr-2 tabular-nums">{m.notCrossed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details>
        <summary className="cursor-pointer font-medium">
          Etapa actual y fechas <span className="font-normal text-muted-foreground">· {s.rows.length}</span>
        </summary>
        {s.rows.length ? (
          <div className="mt-2 max-h-[50dvh] overflow-auto">
            <table className="w-full min-w-[760px] text-left">
              <caption className="sr-only">Oportunidades con su etapa actual y la calidad de cada fecha</caption>
              <thead className="sticky top-0 z-10 bg-card text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-1.5 pr-2 font-medium">Ref.</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Lead</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Etapa actual</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Estado</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Cualificado</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Venta</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Cruce</th>
                </tr>
              </thead>
              <tbody>
                {s.rows.slice(0, 200).map((r) => (
                  <tr key={r.ref} className="border-b last:border-b-0 align-top">
                    <td className="py-1.5 pr-2 text-muted-foreground">{r.ref}</td>
                    <td className="py-1.5 pr-2">
                      {day(r.leadDate)} <span className="text-xs text-muted-foreground">{r.leadDateFrom === 'envio' ? 'envío' : 'alta'}</span>
                    </td>
                    <td className="py-1.5 pr-2">
                      {r.stageLabel ?? '—'} {r.stage ? <span className="text-muted-foreground">→ {STAGE_LABEL[r.stage]}</span> : <Badge tone="warning">Sin mapear</Badge>}
                    </td>
                    <td className="py-1.5 pr-2">{OPP_STATUS_LABEL[r.status]}</td>
                    <DateCell d={r.qualifiedAt} />
                    <DateCell d={r.wonAt} />
                    <td className="py-1.5 pr-2">{MATCH_LABEL[r.match]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {s.rows.length > 200 && <p className="mt-1 text-xs text-muted-foreground">Se muestran las 200 más recientes de {s.rows.length}.</p>}
          </div>
        ) : (
          <p className="mt-2 text-muted-foreground">Sin oportunidades en la ventana.</p>
        )}
      </details>

      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer text-sm font-medium text-foreground">Cómo se lee</summary>
        <ul className="mt-1 list-disc pl-4">
          <li>El CRM guarda la etapa en la que está, no el historial: si ya pasó de cualificado, esa fecha es «antes de».</li>
          <li>Las curvas solo usan fechas exactas; lo demás se cuenta aparte.</li>
          <li>
            Fuera: {t.duplicatesDropped} repetidas, {t.outsideWindow} fuera de la ventana, {t.invalidDates} con fecha no fiable, {t.ambiguous} con cruce ambiguo.
          </li>
        </ul>
      </details>
    </div>
  );
}

// --- Sección con estado -----------------------------------------------------------------------------------------------

export function OpportunitiesView({ clientId, canEdit }: { clientId: string; canEdit: boolean }) {
  const [pending, start] = useTransition();
  const sources = useMemo(() => allowedSources(canEdit), [canEdit]);
  const [source, setSource] = useState<OppSourceKind>('simulado');
  const [snapshot, setSnapshot] = useState<OpportunitySnapshot | null>(null);
  const [draft, setDraft] = useState<StageMap>({});
  const [loadedMap, setLoadedMap] = useState<StageMap>({});
  const [optIn, setOptIn] = useState(false);
  const [crossWithForms, setCrossWithForms] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [dateOrder, setDateOrder] = useState<'dmy' | 'mdy' | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const seq = useRef(0);

  // Solo vale la última respuesta: una lectura vieja no pisa a la nueva.
  const read = useCallback(
    (src: OppSourceKind, map: StageMap) => {
      const ticket = ++seq.current;
      const req = buildRequest(src, { map, optIn, csvText, dateOrder, crossWithForms });
      start(async () => {
        let r: Result;
        try {
          r = await readOpportunitiesAction(clientId, req);
        } catch {
          r = { ok: false, error: 'No se pudieron leer las oportunidades. Prueba otra vez.' };
        }
        if (ticket !== seq.current) return;
        if (!r.ok) return setMsg({ ok: false, text: r.error, at: 'oportunidades' });
        const m = mapFromStages(r.snapshot.stages);
        setSnapshot(r.snapshot);
        setDraft(m);
        setLoadedMap(m);
        setMsg(null);
      });
    },
    [clientId, optIn, csvText, dateOrder, crossWithForms]
  );

  const pick = (s: OppSourceKind) => {
    seq.current++;
    setSource(s);
    setSnapshot(null);
    setDraft({});
    setLoadedMap({});
    setMsg(null);
  };

  const stages = snapshot?.stages ?? [];
  const mapDirty = !sameMap(cleanDraft(stages, draft), loadedMap);
  const unknown = unknownStages(stages, draft);
  const isSim = snapshot?.source === 'simulado';
  const tooBig = csvText.length > CSV_MAX_BYTES;
  const canRead = source === 'simulado' || (source === 'csv' ? csvText.trim().length > 0 && !tooBig : optIn);

  return (
    <Section
      title="Oportunidades del CRM"
      description="Etapa actual, fechas y cierre de las oportunidades. Solo lee: el mapeo y el CSV no se guardan. Sin IA."
      summary={snapshot?.state === 'ok' && snapshot.source ? OPP_SOURCE_LABEL[snapshot.source] : undefined}
      actions={
        <div role="group" aria-label="Origen de las oportunidades" className="inline-flex rounded-md border p-0.5">
          {sources.map((s) => (
            <Button key={s} size="sm" variant={source === s ? 'secondary' : 'ghost'} aria-pressed={source === s} onClick={() => pick(s)}>
              {s === 'simulado' ? 'Ejemplo' : s === 'csv' ? 'CSV' : 'GoHighLevel'}
            </Button>
          ))}
        </div>
      }
    >
      <div className="space-y-3">
        {isSim && <SimBanner text="Datos inventados para ver cómo se lee. No son de este cliente." />}

        {source === 'csv' && (
          <div className="space-y-2 text-sm">
            <textarea
              className="min-h-24 w-full rounded-md border bg-background p-2 font-mono text-xs"
              placeholder={'ref;alta;etapa;estado;fecha_etapa;fecha_estado\nA1;2026-10-02;Cualificado;abierta;2026-10-05;'}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              aria-label="CSV anonimizado de oportunidades"
            />
            <p className="text-xs text-muted-foreground">Sin nombres, correos ni teléfonos: se rechaza. No se guarda.</p>
            <label className="flex items-center gap-2 text-xs">
              Fechas con barras
              <select className={`${SELECT} w-36`} value={dateOrder ?? ''} onChange={(e) => setDateOrder((e.target.value || null) as 'dmy' | 'mdy' | null)} aria-label="Orden de las fechas con barras">
                <option value="">Deducir</option>
                <option value="dmy">Día/mes/año</option>
                <option value="mdy">Mes/día/año</option>
              </select>
            </label>
            {tooBig && <p className="text-sm text-destructive">El CSV es demasiado grande.</p>}
          </div>
        )}

        {source === 'ghl' && (
          <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm" data-ghl-optin={optIn ? 'si' : 'no'}>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1 size-4 shrink-0" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} />
              <span>Leer GoHighLevel en esta vista (solo admin). No se guarda ni se activa nada.</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4" checked={crossWithForms} disabled={!optIn} onChange={(e) => setCrossWithForms(e.target.checked)} />
              <span>Cruzar con los envíos de formulario</span>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={pending || !canRead} onClick={() => read(source, cleanDraft(stages, draft))}>
            {snapshot ? 'Volver a leer' : 'Leer'}
          </Button>
          {pending && <span className="text-sm text-muted-foreground">Leyendo…</span>}
        </div>
        <FlashAt msg={msg} at="oportunidades" />

        {snapshot && (
          <div aria-busy={pending} className="space-y-3">
            <OpportunityPanel snapshot={snapshot} />
            {snapshot.state === 'ok' && (
              <details open={unknown.length > 0} className="text-sm">
                <summary className="cursor-pointer font-medium">
                  Mapeo de etapas <span className="font-normal text-muted-foreground">· {stages.length}</span>{' '}
                  {unknown.length > 0 && <Badge tone="warning">{unknown.length} desconocidas</Badge>}
                </summary>
                <div className="mt-2 space-y-2">
                  <StageMapper stages={stages} draft={draft} canEdit={canEdit} onChange={(id, v) => setDraft((d) => { const n = { ...d }; if (v) n[id] = v; else delete n[id]; return n; })} />
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDraft((d) => withSuggestions(stages, d))}>
                        Usar sugerencias
                      </Button>
                      <Button size="sm" disabled={pending || !mapDirty} onClick={() => read(source, cleanDraft(stages, draft))}>
                        Aplicar mapeo
                      </Button>
                      {mapDirty && <Badge tone="warning">Sin aplicar</Badge>}
                      <span className="text-xs text-muted-foreground">No se guarda.</span>
                    </div>
                  )}
                </div>
              </details>
            )}
          </div>
        )}
        {!snapshot && !pending && <p className="text-sm text-muted-foreground">{source === 'simulado' ? 'Pulsa «Leer» para ver el ejemplo.' : source === 'csv' ? 'Pega el CSV y pulsa «Leer».' : 'Marca la lectura y pulsa «Leer».'}</p>}
      </div>
    </Section>
  );
}
