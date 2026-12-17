'use client';

// Google Ads · Datos: piezas de cliente de los desgloses (ADS-17-DATOS18). La tabla por dispositivo filtra por red en el
// navegador (las filas ya vienen agregadas del servidor). Llamadas y formularios por franja: el CSV se lee aquí, en memoria;
// no se sube, no se guarda y no llama a ninguna acción del servidor. Describe; no recomienda pujas ni exclusiones.
import { useMemo, useState } from 'react';
import { FileUp, Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState } from '@/components/ui/page';
import { money, NONE, num, pct } from '@/lib/ads/format';
import {
  bandLabel,
  buildDeviceTable,
  buildHourActionTable,
  compareWithStored,
  CONV_KIND_LABEL,
  CONV_KINDS,
  CSV_MAX_BYTES,
  decodeCsvBytes,
  DEVICE_CSV_DECIMALS,
  DEVICE_CSV_HEADERS,
  deviceCsvRows,
  evidenceText,
  HOUR_ACTION_CSV_HEADERS,
  hourActionCsvRows,
  NETWORK_FILTERS,
  parseHourActionCsv,
  spanDays,
  syntheticHourActionRows,
  type BandSize,
  type ConvKind,
  type DeviceFact,
  type HourActionRow,
  type NetworkFilter,
  type ParsedHourCsv
} from '@/lib/ads/breakdown';
import { CsvButton } from './datos-ui';
import { STICKY_COL, STICKY_HEAD, TABLE_BOX } from './table-styles';

// --- Por dispositivo (T36) -------------------------------------------------------------------------------------------------

export function DeviceTableView({ facts, currency, filename }: { facts: DeviceFact[]; currency: string | null; filename: string }) {
  const [net, setNet] = useState<NetworkFilter>('todas');
  const all = useMemo(() => buildDeviceTable(facts, 'todas'), [facts]);
  const t = useMemo(() => buildDeviceTable(facts, net), [facts, net]);
  const options = NETWORK_FILTERS.filter((f) => f.key === 'todas' || all.networks.includes(f.key as Exclude<NetworkFilter, 'todas'>));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {options.length > 2 ? (
          <div role="group" aria-label="Red" className="flex flex-wrap gap-1">
            {options.map((o) => (
              <Button key={o.key} type="button" size="sm" variant={o.key === net ? 'default' : 'outline'} aria-pressed={o.key === net} onClick={() => setNet(o.key)}>
                {o.label}
              </Button>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">{options[1]?.label ?? 'Todas las redes'}</span>
        )}
        <CsvButton filename={filename} headers={DEVICE_CSV_HEADERS} rows={deviceCsvRows(t)} decimals={DEVICE_CSV_DECIMALS} />
      </div>
      {!t.rows.length ? (
        <p className="text-sm text-muted-foreground">Sin filas en esta red.</p>
      ) : (
        <div className={TABLE_BOX}>
          <table className="w-full text-sm">
            <thead className={STICKY_HEAD}>
              <tr>
                {['Dispositivo', 'Gasto', '% gasto', 'Clics', 'CTR', 'CPC', 'Conv.', '% conv.', 'Tasa conv.', 'CPL', 'Frente al resto'].map((c, i) => (
                  <th key={c} scope="col" className={`px-3 py-2 font-medium ${i ? 'text-right' : 'sticky left-0 z-20 bg-muted text-left'}`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {t.rows.map((r) => (
                <tr key={r.device}>
                  <th scope="row" className={`${STICKY_COL} px-3 py-1.5 text-left font-normal whitespace-nowrap`}>
                    {r.label}
                  </th>
                  <td className="px-3 py-1.5 text-right tabular-nums">{money(r.cost, currency)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.costShare)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(r.clicks, 0)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.ctr, 1)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{money(r.cpc, currency)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(r.conversions, 1)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.convShare)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(r.convRate, 1)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.noConvSpend ? <span className="text-muted-foreground">sin conv.</span> : money(r.cpl, currency)}</td>
                  <td className="px-3 py-1.5 text-right">
                    <Badge tone={r.evidence.kind === 'cpl_alto' ? 'warning' : 'neutral'}>{evidenceText(r.evidence)}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
            {t.total && (
              <tfoot className="border-t-2 bg-muted/30 font-medium">
                <tr>
                  <th scope="row" className={`${STICKY_COL} px-3 py-1.5 text-left`}>
                    Total
                  </th>
                  <td className="px-3 py-1.5 text-right tabular-nums">{money(t.total.cost, currency)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">100 %</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(t.total.clicks, 0)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(t.total.ctr, 1)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{money(t.total.cpc, currency)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(t.total.conversions, 1)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{t.total.conversions > 0 ? '100 %' : NONE}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{pct(t.total.convRate, 1)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{t.total.noConvSpend ? 'sin conv.' : money(t.total.cpl, currency)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}

// --- Llamadas y formularios por franja (T12/T13) -----------------------------------------------------------------------------

type Source = { kind: 'csv'; name: string; parsed: Extract<ParsedHourCsv, { ok: true }> } | { kind: 'simulado'; rows: HourActionRow[] };

const PROBLEM: Record<Exclude<ParsedHourCsv, { ok: true }>['problem'], string> = {
  vacio: 'El archivo está vacío.',
  sin_cabecera: 'Faltan columnas',
  demasiado_grande: `El archivo pasa de ${num(CSV_MAX_BYTES / 1024 / 1024, 0)} MB.`,
  sin_filas: 'El archivo no trae filas con hora, acción y conversiones.'
};

export function HourActionPanel({
  known,
  stored,
  simulated,
  from,
  to,
  campaignName,
  filename
}: {
  known: { name: string; kind: ConvKind }[];
  stored: { conversions: Record<ConvKind, number>; all: Record<ConvKind, number>; days: number } | null;
  simulated: boolean;
  from: string;
  to: string;
  campaignName: string | null;
  filename: string;
}) {
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [band, setBand] = useState<BandSize>(3);
  const [kinds, setKinds] = useState<ConvKind[]>(CONV_KINDS);
  const rows = useMemo<HourActionRow[]>(() => (source ? (source.kind === 'csv' ? source.parsed.rows : source.rows) : []), [source]);
  const t = useMemo(() => buildHourActionTable(rows, { band, known, campaign: campaignName, from, to, kinds }), [rows, band, known, campaignName, from, to, kinds]);
  const metric = source?.kind === 'csv' ? source.parsed.metric : 'conversiones';
  const checks = useMemo(() => (source?.kind === 'csv' && stored ? compareWithStored(t, metric === 'todas' ? stored.all : stored.conversions) : []), [source, stored, t, metric]);
  const max = Math.max(0, ...t.bands.flatMap((b) => CONV_KINDS.map((k) => b.byKind[k])));

  async function onFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (file.size > CSV_MAX_BYTES) {
      setError(PROBLEM.demasiado_grande);
      return;
    }
    try {
      const parsed = parseHourActionCsv(decodeCsvBytes(new Uint8Array(await file.arrayBuffer())));
      if (!parsed.ok) {
        setSource(null);
        setError(parsed.problem === 'sin_cabecera' ? `${PROBLEM.sin_cabecera}: ${(parsed.missing ?? []).join(', ') || 'Hora del día, Acción de conversión'}.` : PROBLEM[parsed.problem]);
        return;
      }
      setSource({ kind: 'csv', name: file.name.slice(0, 80), parsed });
    } catch {
      setSource(null);
      setError('No se pudo leer el archivo.');
    }
  }

  const toggleKind = (k: ConvKind) => setKinds((cur) => (cur.includes(k) ? (cur.length > 1 ? cur.filter((x) => x !== k) : cur) : [...cur, k]));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm hover:bg-muted">
          <FileUp className="size-4" aria-hidden />
          {source?.kind === 'csv' ? 'Abrir otro CSV' : 'Abrir CSV de Google Ads'}
          <input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        {simulated && (
          <Button type="button" size="sm" variant="outline" onClick={() => {
              setError(null);
              setSource({ kind: 'simulado', rows: syntheticHourActionRows({ from, days: Math.min(14, Math.max(1, spanDays(from, to))) }) });
            }}>
            Ver con datos de ejemplo
          </Button>
        )}
        {source && (
          <Button type="button" size="sm" variant="ghost" onClick={() => {
              setSource(null);
              setError(null);
            }}>
            Cerrar
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-warning-strong">
          {error}
        </p>
      )}
      {!source ? (
        <EmptyState
          icon={Phone}
          title="Llamadas y formularios, por separado"
          description="En Google Ads: Informes → segmentos «Hora del día» y «Acción de conversión», columna Conversiones. Descarga el CSV y ábrelo aquí; no se sube ni se guarda."
        />
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Badge tone={source.kind === 'simulado' ? 'info' : 'neutral'}>{source.kind === 'simulado' ? 'ejemplo simulado' : 'CSV en este navegador'}</Badge>
            {source.kind === 'csv' && <span>{source.name}</span>}
            <span>· {metric === 'todas' ? 'todas las conversiones' : 'conversiones'}</span>
            {t.days.distinct > 0 && <span>· {t.days.distinct} días</span>}
            {source.kind === 'csv' && source.parsed.skipped > 0 && <span>· {source.parsed.skipped} filas sin leer</span>}
            {t.outOfScope > 0 && <span>· {t.outOfScope} fuera del periodo o la campaña</span>}
          </p>
          {source.kind === 'csv' && (!source.parsed.hasDay || (campaignName && !source.parsed.hasCampaign) || source.parsed.truncated) && (
            <p className="text-sm text-warning-strong">
              {[!source.parsed.hasDay ? 'Sin columna de día: no se puede acotar al periodo' : null, campaignName && !source.parsed.hasCampaign ? 'sin columna de campaña: es toda la cuenta' : null, source.parsed.truncated ? 'archivo recortado' : null].filter(Boolean).join(' · ')}.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Franja" className="flex gap-1">
              {([3, 1] as BandSize[]).map((b) => (
                <Button key={b} type="button" size="sm" variant={band === b ? 'default' : 'outline'} aria-pressed={band === b} onClick={() => setBand(b)}>
                  {b === 3 ? 'Franjas de 3 h' : 'Por hora'}
                </Button>
              ))}
            </div>
            <div role="group" aria-label="Tipo de conversión" className="flex flex-wrap gap-1">
              {CONV_KINDS.map((k) => (
                <Button key={k} type="button" size="sm" variant={kinds.includes(k) ? 'default' : 'outline'} aria-pressed={kinds.includes(k)} onClick={() => toggleKind(k)}>
                  {CONV_KIND_LABEL[k]}
                </Button>
              ))}
            </div>
            <span className="ml-auto">
              <CsvButton filename={filename} headers={HOUR_ACTION_CSV_HEADERS} rows={hourActionCsvRows(t)} decimals={[0, 1, 1, 1, 1]} />
            </span>
          </div>
          <div className={TABLE_BOX}>
            <table className="w-full text-sm">
              <caption className="sr-only">Conversiones por franja y tipo</caption>
              <thead className={STICKY_HEAD}>
                <tr>
                  <th scope="col" className="sticky left-0 z-20 bg-muted px-3 py-2 text-left font-medium">
                    Franja
                  </th>
                  {CONV_KINDS.filter((k) => kinds.includes(k)).map((k) => (
                    <th key={k} scope="col" className="px-3 py-2 text-right font-medium">
                      {CONV_KIND_LABEL[k]}
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {t.bands.map((b) => (
                  <tr key={b.from}>
                    <th scope="row" className={`${STICKY_COL} px-3 py-1 text-left font-normal tabular-nums whitespace-nowrap`}>
                      {bandLabel(b)}
                    </th>
                    {CONV_KINDS.filter((k) => kinds.includes(k)).map((k) => {
                      const v = b.byKind[k];
                      const share = max > 0 ? v / max : 0;
                      return (
                        <td key={k} className={`px-3 py-1 text-right tabular-nums ${v ? '' : 'text-muted-foreground'}`} style={share > 0 ? { backgroundColor: `color-mix(in oklab, var(--chart-2) ${Math.round(8 + share * 37)}%, transparent)` } : undefined}>
                          {num(v, 1)}
                        </td>
                      );
                    })}
                    <td className="px-3 py-1 text-right font-medium tabular-nums">{num(b.total, 1)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 bg-muted/30 font-medium">
                <tr>
                  <th scope="row" className={`${STICKY_COL} px-3 py-1.5 text-left`}>
                    Total
                  </th>
                  {CONV_KINDS.filter((k) => kinds.includes(k)).map((k) => (
                    <td key={k} className="px-3 py-1.5 text-right tabular-nums">
                      {num(t.totals[k], 1)}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right tabular-nums">{num(t.totals.total, 1)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {checks.length > 0 && (
            <ul aria-label="Contraste con lo descargado" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {checks
                .filter((c) => c.csv > 0 || (c.stored ?? 0) > 0)
                .map((c) => (
                  <li key={c.kind} className="flex items-baseline gap-1.5">
                    <span className="text-xs text-muted-foreground">{CONV_KIND_LABEL[c.kind]}</span>
                    <span className="tabular-nums">
                      {num(c.csv, 1)} CSV · {num(c.stored, 1)} descargadas
                    </span>
                    {c.matches !== null && <Badge tone={c.matches ? 'success' : 'warning'}>{c.matches ? 'cuadra' : 'no cuadra'}</Badge>}
                  </li>
                ))}
            </ul>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground underline-offset-2 hover:underline">Cómo se cuenta</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>Solo conversiones: Google no da coste por acción y aquí no se reparte. El coste de cada hora está en la matriz.</li>
              <li>Tipo por la ficha de la acción; si no está descargada, por su nombre.</li>
              <li>«Descargadas»: la descarga diaria del mismo periodo, por día del clic.</li>
              <li>Describe lo que pasó; no recomienda excluir horas.</li>
            </ul>
            {t.actions.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {t.actions.slice(0, 12).map((a) => (
                  <li key={a.name}>
                    <Badge tone="neutral">
                      {a.name.length > 32 ? `${a.name.slice(0, 31)}…` : a.name}: {CONV_KIND_LABEL[a.kind].toLowerCase()}
                      {a.known ? '' : ' (por nombre)'}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}
    </div>
  );
}
