'use client';

// Google Ads · Cuenta · Visibilidad → «Competidores en la subasta» (ADS-17-SUBASTAUI; T17, T19 y T25). Plegado.
// La API no devuelve las Estadísticas de subastas: la persona descarga el CSV de Google Ads y lo abre aquí.
// Todo ocurre en el navegador: sin acciones del servidor, sin red, sin almacenamiento local. No se guarda ni se sube nada, y al
// salir de la pantalla desaparece. No recibe datos del servidor, así que no puede mezclar cuentas ni clientes.
// Lectura y cálculo: `lib/ads/lab/auctions.ts`. Aquí solo el pintado y los ayudantes puros que prueba
// tests/ads-auctions-ui.test.ts.
import { useState } from 'react';
import { CircleCheck, FileUp, Swords, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { day, num, pct } from '@/lib/ads/format';
import { NO_DATA } from '@/lib/ads/glossary';
import {
  analyzeAuctions,
  AUCTION_LIMITS,
  AUCTION_METRIC_LABELS,
  parseAuctionCsv,
  type AuctionAnalysis,
  type AuctionCell,
  type AuctionMetric,
  type AuctionScope,
  type AuctionSignal
} from '@/lib/ads/lab/auctions';

// --- Ayudantes puros (los prueba tests/ads-auctions-ui.test.ts) -------------------------------------------------------

/** Ejemplo sintético (dominios .example, ficticios): dos semanas, con «Tú», un competidor nuevo y una cifra «< 10 %». */
export const AUCTIONS_EXAMPLE_CSV = [
  'Estadísticas de subastas',
  '1 de diciembre de 2026 - 14 de diciembre de 2026',
  'Semana;Dominio de la URL visible;Cuota de impresiones;Porcentaje de coincidencia;Tasa de posición superior;Porcentaje de parte superior de la página;Porcentaje de parte superior absoluta de la página;Cuota de superación',
  '01/12/2026;Tú;62,5 %;--;--;71,0 %;38,2 %;--',
  '01/12/2026;reformas-norte.example;35,1 %;40,2 %;30,0 %;66,0 %;20,1 %;48,0 %',
  '01/12/2026;obras-rapidas.example;< 10 %;12,0 %;25,0 %;50,0 %;10,0 %;60,0 %',
  '08/12/2026;Tú;50,5 %;--;--;64,0 %;30,0 %;--',
  '08/12/2026;reformas-norte.example;47,3 %;52,0 %;58,0 %;70,0 %;28,0 %;40,0 %',
  '08/12/2026;obras-rapidas.example;< 10 %;11,0 %;20,0 %;45,0 %;9,0 %;62,0 %',
  '08/12/2026;casa-nueva.example;22,0 %;25,0 %;35,0 %;55,0 %;12,0 %;58,0 %'
].join('\n');

/** Bytes del archivo: Google a veces descarga el «CSV» en UTF-16 (con BOM). */
export const AUCTION_MAX_FILE_BYTES = AUCTION_LIMITS.maxChars * 2;
const FILE_OK = /\.(csv|tsv|txt)$/i;

/** Problema del archivo antes de leerlo (nombre y tamaño), o null. */
export function auctionFileProblem(name: string, size: number): string | null {
  if (/\.(xlsx?|ods|pdf|zip)$/i.test(name)) return 'Descárgalo en CSV, no en Excel ni PDF.';
  if (!FILE_OK.test(name)) return 'Abre un archivo .csv (o .tsv / .txt).';
  if (size <= 0) return 'El archivo está vacío.';
  if (size > AUCTION_MAX_FILE_BYTES) return 'El archivo es demasiado grande (máximo 2 MB). Descarga un periodo más corto.';
  return null;
}

/** Texto del archivo según su BOM (UTF-16 LE/BE o UTF-8). */
export function decodeAuctionBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  return new TextDecoder('utf-8').decode(bytes);
}

export type AuctionsOptions = { scope: AuctionScope; campaign: string | null };
export type AuctionsModel =
  | { ok: true; analysis: AuctionAnalysis; columns: AuctionMetric[]; campaigns: string[]; warnings: string[]; periodText: string; rowsRead: number }
  | { ok: false; error: string };

const isIso = (p: string) => /^\d{4}-\d{2}-\d{2}$/.test(p);
const periodLabel = (p: string) => (isIso(p) ? day(p, { year: true }) : p);

/** Qué periodo cubre lo leído (dice cuándo no hay fechas en vez de suponerlas). */
export function auctionPeriodText(periods: string[]): string {
  if (!periods.length) return 'Sin fechas: una sola foto del periodo que descargaste.';
  if (periods.length === 1) return `Periodo: ${periodLabel(periods[0])}.`;
  return `Del ${periodLabel(periods[0])} al ${periodLabel(periods[periods.length - 1])} · ${periods.length} periodos; se compara el último con el primero.`;
}

/** Lee y analiza el texto. Nunca lanza: cualquier fallo vuelve como mensaje para la persona. */
export function buildAuctionsModel(text: string, opts: AuctionsOptions): AuctionsModel {
  try {
    const parsed = parseAuctionCsv(text);
    if (!parsed.ok) return parsed;
    const campaign = opts.campaign && parsed.campaigns.includes(opts.campaign) ? opts.campaign : null;
    const analysis = analyzeAuctions(parsed.rows, { scope: opts.scope, campaign, periods: parsed.periods });
    return { ok: true, analysis, columns: parsed.columns, campaigns: parsed.campaigns, warnings: parsed.warnings, periodText: auctionPeriodText(analysis.periods), rowsRead: parsed.rows.length };
  } catch {
    return { ok: false, error: 'No se pudo leer el informe. Comprueba que es el CSV de «Estadísticas de subastas».' };
  }
}

/** Una cifra del informe: «45 %», «< 10 %», «> 90 %» o «sin datos» (nunca 0 inventado). */
export function auctionCellText(c: AuctionCell): string {
  if (c.value === null) return NO_DATA;
  return `${c.bound === 'lt' ? '< ' : c.bound === 'gt' ? '> ' : ''}${pct(c.value)}`;
}

/** Cambio de cuota en puntos: «+12 puntos», «−14 puntos». */
export function auctionChangeText(v: number | null): string {
  if (v === null) return '—';
  // Se redondea el valor absoluto: «−13,5» da «−14», igual que «+13,5» da «+14».
  const n = Math.round(Math.abs(v) * 100);
  return `${n > 0 ? (v > 0 ? '+' : '−') : ''}${num(n, 0)} puntos`;
}

export const AUCTIONS_LIMITS_TEXT = `Hasta 2 MB, ${num(AUCTION_LIMITS.maxRows, 0)} filas, ${AUCTION_LIMITS.maxDomains} dominios, ${AUCTION_LIMITS.maxPeriods} periodos y ${AUCTION_LIMITS.maxCampaigns} campañas.`;

// --- Pintado ----------------------------------------------------------------------------------------------------------

const SIGNAL_TONE: Record<AuctionSignal['level'], 'danger' | 'warning' | 'neutral'> = { alto: 'danger', medio: 'warning', info: 'neutral' };
const SELECT = 'h-8 rounded-md border bg-background px-2 text-sm';
const VISIBLE_ROWS = 15;

/** El informe ya leído: señales, tu fila y los competidores. Sin estado salvo «ver todos». */
export function AuctionsReport({ model, showAll = false, onShowAll }: { model: Extract<AuctionsModel, { ok: true }>; showAll?: boolean; onShowAll?: () => void }) {
  const a = model.analysis;
  const cols = model.columns;
  const withChange = a.comparedWith !== null;
  const rows = showAll ? a.competitors : a.competitors.slice(0, VISIBLE_ROWS);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {model.periodText}
        {a.campaign ? ` Campaña: ${a.campaign}.` : ''}
      </p>
      {a.signals.length > 0 ? (
        <ul className="space-y-1 text-sm" aria-label="Señales">
          {a.signals.map((s, i) => (
            <li key={`${s.key}-${s.domain ?? ''}-${i}`} className="flex items-start gap-2">
              <Badge tone={SIGNAL_TONE[s.level]}>{s.level}</Badge>
              <span>{s.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">Sin señales con los umbrales actuales.</p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-3">Dominio</th>
              {cols.map((k) => (
                <th key={k} className="pr-3 text-right">
                  {AUCTION_METRIC_LABELS[k]}
                </th>
              ))}
              {withChange && <th className="text-right">Cambio de cuota</th>}
            </tr>
          </thead>
          <tbody>
            {a.self && (
              <tr className="border-t font-medium">
                <td className="py-1.5 pr-3">Tu cuenta</td>
                {cols.map((k) => (
                  <td key={k} className="pr-3 text-right">
                    {auctionCellText(a.self!.metrics[k])}
                  </td>
                ))}
                {withChange && <td className="text-right">{auctionChangeText(a.self.shareChange)}</td>}
              </tr>
            )}
            {rows.map((c) => (
              <tr key={c.domain} className="border-t">
                <td className="py-1.5 pr-3">
                  {c.domain} {c.isNew && <Badge tone="info">nuevo</Badge>}
                </td>
                {cols.map((k) => (
                  <td key={k} className="pr-3 text-right">
                    {auctionCellText(c.metrics[k])}
                  </td>
                ))}
                {withChange && <td className="text-right">{auctionChangeText(c.shareChange)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!showAll && a.competitors.length > VISIBLE_ROWS && (
        <Button type="button" size="sm" variant="outline" onClick={onShowAll}>
          Ver los {a.competitors.length} competidores
        </Button>
      )}
      {(model.warnings.length > 0 || a.notes.length > 0) && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
          {[...model.warnings, ...a.notes].map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Acceso plegado: abrir el CSV (o pegarlo, o usar el ejemplo), elegir ámbito y campaña, y leer. Nada sale del navegador. */
export function AuctionsView() {
  const [text, setText] = useState('');
  const [source, setSource] = useState<'archivo' | 'pegado' | 'ejemplo' | null>(null);
  const [scope, setScope] = useState<AuctionScope>('general');
  const [campaign, setCampaign] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [paste, setPaste] = useState('');
  const [inputKey, setInputKey] = useState(0);

  const model = text ? buildAuctionsModel(text, { scope, campaign }) : null;
  const load = (t: string, from: 'archivo' | 'pegado' | 'ejemplo') => {
    setError(null);
    setCampaign(null);
    setShowAll(false);
    setText(t);
    setSource(from);
  };
  const clear = () => {
    setText('');
    setSource(null);
    setPaste('');
    setError(null);
    setCampaign(null);
    setShowAll(false);
    setInputKey((k) => k + 1);
  };

  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        <Swords className="mr-1 inline size-4 align-text-bottom" aria-hidden />
        Competidores en la subasta
        {model?.ok ? ` · ${model.analysis.competitors.length} competidores, ${model.analysis.signals.length} señales` : ' · importar CSV'}
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted-foreground">
          La API no da este informe. Descárgalo en Google Ads (Estadísticas de subastas) y ábrelo aquí. Se lee en tu navegador: no se guarda ni se sube.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm hover:bg-muted">
            <FileUp className="size-4" aria-hidden />
            Abrir CSV
            <input
              key={inputKey}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const problem = auctionFileProblem(f.name, f.size);
                if (problem) {
                  clear();
                  setError(problem);
                  return;
                }
                try {
                  load(decodeAuctionBytes(new Uint8Array(await f.arrayBuffer())), 'archivo');
                } catch {
                  clear();
                  setError('El navegador no pudo leer el archivo.');
                }
              }}
            />
          </label>
          <Button type="button" size="sm" variant="outline" onClick={() => load(AUCTIONS_EXAMPLE_CSV, 'ejemplo')}>
            Ver con el ejemplo
          </Button>
          {source && (
            <Button type="button" size="sm" variant="ghost" onClick={clear}>
              Vaciar
            </Button>
          )}
          {source === 'ejemplo' && <Badge tone="neutral">ejemplo ficticio</Badge>}
        </div>

        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Pegar el CSV · límites</summary>
          <div className="mt-2 space-y-2">
            <textarea
              className="min-h-20 w-full rounded-md border bg-background p-2 font-mono text-xs"
              value={paste}
              maxLength={AUCTION_LIMITS.maxChars}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="Pega aquí el contenido del CSV"
              aria-label="Contenido del CSV"
            />
            <Button type="button" size="sm" variant="outline" disabled={!paste.trim()} onClick={() => load(paste, 'pegado')}>
              Leer lo pegado
            </Button>
            <p className="text-xs text-muted-foreground">{AUCTIONS_LIMITS_TEXT} Castellano o inglés; coma, punto y coma o tabulador.</p>
          </div>
        </details>

        {(error || model?.ok === false) && (
          <p role="status" className="flex items-start gap-1.5 text-xs text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error ?? (model && !model.ok ? model.error : '')}</span>
          </p>
        )}

        {model?.ok && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" checked={scope === 'marca'} onChange={(e) => setScope(e.target.checked ? 'marca' : 'general')} />
                Es de marca
              </label>
              {model.campaigns.length > 0 && (
                <label className="flex flex-col gap-1 text-xs">
                  Campaña
                  <select className={SELECT} value={campaign ?? ''} onChange={(e) => setCampaign(e.target.value || null)}>
                    <option value="">Todas</option>
                    {model.campaigns.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p role="status" className="flex items-center gap-1.5 text-xs text-success">
                <CircleCheck className="size-4" aria-hidden />
                {model.rowsRead} filas leídas
              </p>
            </div>
            <AuctionsReport model={model} showAll={showAll} onShowAll={() => setShowAll(true)} />
          </>
        )}
      </div>
    </details>
  );
}
