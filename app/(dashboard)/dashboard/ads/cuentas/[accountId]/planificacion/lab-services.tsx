'use client';

// ADS-17-LABUI · Planificación → Resultados → «Rentabilidad por servicio» (T26). Plegado y sin pedir nada hasta abrirlo.
// Por servicio: ticket medio, margen y tasa de cierre (y, si se quiere, leads y gasto del mes). Da el valor de un lead, el
// CPL de equilibrio, el CPL objetivo y si una campaña mezcla servicios de valor muy distinto. «Analizar sin guardar»
// calcula en el navegador con las mismas reglas (`lib/ads/lab/service-economics.ts`); «Guardar» pide «edit» en el servidor
// y sustituye la tabla de ese cliente. Son cifras del cliente sin verificar. Nada se envía a Google Ads.
import { useState } from 'react';
import { Calculator, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { SIN_GUARDAR_ATTR } from '@/lib/ads/vistas';
import { money, num, pct } from '@/lib/ads/format';
import { saveAdsServiceEconomicsAction } from '@/lib/ads/lab/actions';
import { AdsLabError, SERVICE_RULES, analyzeServiceEconomics, buildServiceEconomics, type LabServicesView, type LabView, type ServiceEconomicsAnalysis, type ServiceEconomicsInput, type ServiceVerdict } from '@/lib/ads/lab';
import { Flash } from './plan-section';
import { LabField, useLabRun, useLabView } from './lab-shared';

type Campaign = { nativeId: string; name: string | null };

// --- Ayudantes puros ----------------------------------------------------------------------------------------------------

export const SERVICE_VERDICT: Record<ServiceVerdict, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  rentable: { label: 'rentable', tone: 'success' },
  justo: { label: 'justo', tone: 'warning' },
  pierde: { label: 'pierde dinero', tone: 'danger' },
  sin_datos: { label: 'sin CPL actual', tone: 'neutral' }
};

export type ServiceDraftRow = { name: string; ticket: string; marginPct: string; closePct: string; campaignIds: string[]; leadsMonth: string; spendMonth: string };
export type ServicesDraft = { reservePct: string; rows: ServiceDraftRow[] };

const plain = (v: number | null | undefined, max = 2) => (v === null || v === undefined ? '' : num(v, max).replace(/\./g, ''));
export const emptyServiceRow = (): ServiceDraftRow => ({ name: '', ticket: '', marginPct: '', closePct: '', campaignIds: [], leadsMonth: '', spendMonth: '' });

/** La tabla guardada, de vuelta al formulario (sin guardar: una fila vacía para empezar). */
export function servicesDraftFrom(set: LabServicesView['set']): ServicesDraft {
  if (!set) return { reservePct: String(SERVICE_RULES.defaultReservePct), rows: [emptyServiceRow()] };
  return {
    reservePct: plain(set.reservePct, 1),
    rows: set.services.map((s) => ({ name: s.name, ticket: plain(s.ticket), marginPct: plain(s.marginPct, 1), closePct: plain(s.closePct, 1), campaignIds: [...s.campaignIds], leadsMonth: plain(s.leadsMonth, 1), spendMonth: plain(s.spendMonth) }))
  };
}

/** Lo que se envía: las filas con nombre (las vacías se ignoran). El servidor valida rangos y campañas. */
export function servicesInputFrom(d: ServicesDraft): ServiceEconomicsInput {
  return {
    reservePct: d.reservePct.trim(),
    services: d.rows
      .filter((r) => r.name.trim() || r.ticket.trim() || r.marginPct.trim() || r.closePct.trim())
      .map((r) => ({ name: r.name.trim(), ticket: r.ticket.trim(), marginPct: r.marginPct.trim(), closePct: r.closePct.trim(), campaignIds: r.campaignIds, leadsMonth: r.leadsMonth.trim(), spendMonth: r.spendMonth.trim() }))
  };
}

/** Análisis local, sin guardar ni llamar al servidor. Nunca lanza: el fallo vuelve como mensaje. */
export function previewServices(d: ServicesDraft, campaigns: Campaign[]): { ok: true; analysis: ServiceEconomicsAnalysis } | { ok: false; error: string } {
  try {
    const set = buildServiceEconomics(servicesInputFrom(d), { nowIso: new Date(0).toISOString(), userId: null, campaigns: new Set(campaigns.map((c) => c.nativeId)) });
    if (!set.services.length) return { ok: false, error: 'Añade al menos un servicio con nombre, ticket, margen y cierre.' };
    return { ok: true, analysis: analyzeServiceEconomics(set, { campaignNames: new Map(campaigns.map((c) => [c.nativeId, c.name ?? c.nativeId])) }) };
  } catch (e) {
    return { ok: false, error: e instanceof AdsLabError ? e.userMessage : 'No se pudo analizar. Revisa las cifras.' };
  }
}

/** Recuento del plegado cerrado. */
export function servicesSummary(a: ServiceEconomicsAnalysis | null): string {
  if (!a || !a.services.length) return 'sin cifras';
  const lose = a.services.filter((s) => s.verdict === 'pierde').length;
  return `${a.services.length} servicios · ${lose} pierden dinero · ${a.mix.length} campañas que mezclan`;
}

// --- Pintado -----------------------------------------------------------------------------------------------------------

export function ServicesAnalysisTable({ analysis, currency }: { analysis: ServiceEconomicsAnalysis; currency: string | null }) {
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-2 font-medium">Servicio</th>
              <th className="pr-2 text-right font-medium">Valor del lead</th>
              <th className="pr-2 text-right font-medium">CPL objetivo</th>
              <th className="pr-2 text-right font-medium">CPL actual</th>
              <th className="pr-2 text-right font-medium">Retorno</th>
              <th className="font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {analysis.services.map((s) => (
              <tr key={s.key} className="border-t">
                <td className="py-1.5 pr-2">{s.name}</td>
                <td className="pr-2 text-right tabular-nums">{money(s.breakEvenCpl, currency)}</td>
                <td className="pr-2 text-right tabular-nums">{money(s.targetCpl, currency)}</td>
                <td className="pr-2 text-right tabular-nums">{money(s.currentCpl, currency)}</td>
                <td className="pr-2 text-right tabular-nums">{pct(s.roi)}</td>
                <td>
                  <Badge tone={SERVICE_VERDICT[s.verdict].tone}>{SERVICE_VERDICT[s.verdict].label}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {analysis.mix.length > 0 && (
        <ul className="space-y-1 text-sm" aria-label="Campañas que mezclan servicios">
          {analysis.mix.map((m) => (
            <li key={m.campaignId} className="flex items-start gap-2">
              <Badge tone="warning">separar</Badge>
              <span>{m.text}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Valor del lead = ticket × margen × cierre (es el CPL de equilibrio). Reserva de margen {pct(analysis.reservePct / 100)}. {analysis.notes.join(' ')}
      </p>
    </div>
  );
}

function CampaignChecks({ row, campaigns, onChange }: { row: ServiceDraftRow; campaigns: Campaign[]; onChange: (ids: string[]) => void }) {
  if (!campaigns.length) return <span className="text-xs text-muted-foreground">sin campañas</span>;
  return (
    <details className="text-xs">
      <summary className="cursor-pointer">Campañas ({row.campaignIds.length})</summary>
      <div className="mt-1 max-h-32 space-y-1 overflow-auto rounded-md border bg-background p-2">
        {campaigns.map((c) => (
          <label key={c.nativeId} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={row.campaignIds.includes(c.nativeId)}
              onChange={(e) => onChange(e.target.checked ? [...row.campaignIds, c.nativeId].slice(0, SERVICE_RULES.maxCampaignsPerService) : row.campaignIds.filter((x) => x !== c.nativeId))}
            />
            {c.name || `Campaña ${c.nativeId}`}
          </label>
        ))}
      </div>
    </details>
  );
}

const COLS: { key: Exclude<keyof ServiceDraftRow, 'campaignIds'>; label: string; required: boolean; width: string }[] = [
  { key: 'name', label: 'Servicio', required: true, width: 'w-40' },
  { key: 'ticket', label: 'Ticket medio', required: true, width: 'w-24' },
  { key: 'marginPct', label: 'Margen %', required: true, width: 'w-20' },
  { key: 'closePct', label: 'Cierre %', required: true, width: 'w-20' },
  { key: 'leadsMonth', label: 'Leads/mes', required: false, width: 'w-20' },
  { key: 'spendMonth', label: 'Gasto/mes', required: false, width: 'w-24' }
];

export function ServicesEditor({ accountId, initial, campaigns, currency, onSaved, onClose }: { accountId: string; initial: ServicesDraft; campaigns: Campaign[]; currency: string | null; onSaved: (s: LabServicesView, message: string) => void; onClose: () => void }) {
  const [d, setD] = useState<ServicesDraft>(initial);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState<ReturnType<typeof previewServices> | null>(null);
  const { pending, msg, run } = useLabRun();
  const change = (next: ServicesDraft) => {
    setD(next);
    setDirty(true);
    setPreview(null);
  };
  const setRow = (i: number, p: Partial<ServiceDraftRow>) => change({ ...d, rows: d.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  return (
    <form
      {...(dirty ? { [SIN_GUARDAR_ATTR]: '' } : {})}
      className="space-y-3 rounded-lg border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => saveAdsServiceEconomicsAction(accountId, servicesInputFrom(d)),
          (r) => {
            setDirty(false);
            onSaved(r.services, r.message);
          }
        );
      }}
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-xs">
          <thead>
            <tr className="text-left text-muted-foreground">
              {COLS.map((c) => (
                <th key={c.key} className="py-1 pr-2 font-medium">
                  {c.label}
                  {c.required ? ' *' : ''}
                </th>
              ))}
              <th className="pr-2 font-medium">Campañas</th>
              <th>
                <span className="sr-only">Quitar</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r, i) => (
              <tr key={i} className="border-t align-top">
                {COLS.map((c) => (
                  <td key={c.key} className="py-1 pr-2">
                    <Input
                      aria-label={`${c.label} (fila ${i + 1})`}
                      className={`h-8 ${c.width}`}
                      inputMode={c.key === 'name' ? undefined : 'decimal'}
                      maxLength={c.key === 'name' ? SERVICE_RULES.nameMax : 16}
                      value={r[c.key]}
                      onChange={(e) => setRow(i, { [c.key]: e.target.value } as Partial<ServiceDraftRow>)}
                    />
                  </td>
                ))}
                <td className="py-1 pr-2">
                  <CampaignChecks row={r} campaigns={campaigns} onChange={(ids) => setRow(i, { campaignIds: ids })} />
                </td>
                <td className="py-1">
                  <Button type="button" size="sm" variant="ghost" onClick={() => change({ ...d, rows: d.rows.filter((_, j) => j !== i) })}>
                    Quitar
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={d.rows.length >= SERVICE_RULES.maxServices} onClick={() => change({ ...d, rows: [...d.rows, emptyServiceRow()] })}>
          <Plus aria-hidden /> Añadir servicio
        </Button>
        <LabField label="Reserva de margen (%)">
          <Input className="h-8 w-20" inputMode="decimal" value={d.reservePct} onChange={(e) => change({ ...d, reservePct: e.target.value })} />
        </LabField>
        <Button type="button" size="sm" variant="outline" onClick={() => setPreview(previewServices(d, campaigns))}>
          <Calculator aria-hidden /> Analizar sin guardar
        </Button>
        <Button type="submit" size="sm" disabled={pending || !dirty}>
          Guardar
        </Button>
        {dirty ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setD(initial);
              setDirty(false);
              setPreview(null);
            }}
          >
            Descartar cambios
          </Button>
        ) : (
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        )}
      </div>
      {preview && !preview.ok && <Flash msg={{ ok: false, text: preview.error }} />}
      {preview?.ok && (
        <div className="space-y-1">
          <Badge tone="neutral">sin guardar</Badge>
          <ServicesAnalysisTable analysis={preview.analysis} currency={currency} />
        </div>
      )}
      <Flash msg={msg} />
    </form>
  );
}

/** Plegado de la vista Resultados. `initialView` solo para pruebas: en la página se carga al abrir. */
export function LabServicesPanel({ accountId, canEdit, initialView = null }: { accountId: string; canEdit: boolean; initialView?: LabView | null }) {
  const { view, setView, error, loading, load, onToggle } = useLabView(accountId, initialView);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const analysis = view?.services.analysis ?? null;
  return (
    <details className="mt-4 rounded-lg border p-3 text-sm" onToggle={(ev) => onToggle(ev.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">
        <Calculator className="mr-1 inline size-4 align-text-bottom" aria-hidden />
        Rentabilidad por servicio · {view ? servicesSummary(analysis) : 'abrir para cargar'}
      </summary>
      <div className="mt-3 space-y-3">
        {loading && !view && <p role="status" className="text-xs text-muted-foreground">Cargando…</p>}
        {error && (
          <div className="flex flex-wrap items-center gap-2">
            <Flash msg={{ ok: false, text: error }} />
            <Button type="button" size="sm" variant="outline" onClick={load} disabled={loading}>
              Reintentar
            </Button>
          </div>
        )}
        {view && (
          <>
            {analysis && analysis.services.length ? <ServicesAnalysisTable analysis={analysis} currency={view.currency} /> : <p className="text-muted-foreground">Sin cifras por servicio todavía.{canEdit ? ' Pulsa «Editar rentabilidad».' : ''}</p>}
            {canEdit &&
              (editing ? (
                <ServicesEditor
                  accountId={accountId}
                  initial={servicesDraftFrom(view.services.set)}
                  campaigns={view.campaigns}
                  currency={view.currency}
                  onSaved={(s, message) => {
                    setView((v) => (v ? { ...v, services: s } : v));
                    setEditing(false);
                    setSaved(message);
                  }}
                  onClose={() => setEditing(false)}
                />
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSaved(null);
                    setEditing(true);
                  }}
                >
                  Editar rentabilidad
                </Button>
              ))}
            {saved && !editing && <Flash msg={{ ok: true, text: saved }} />}
          </>
        )}
      </div>
    </details>
  );
}
