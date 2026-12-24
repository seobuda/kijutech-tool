import { Eye, Table2 } from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui/page';
import { CONFIDENCE_LABEL } from '@/lib/ads/share';
import { day, money, NONE, num, pct } from '@/lib/ads/format';
import { NO_DATA, SHARE_GLOSSARY } from '@/lib/ads/glossary';
import type { CampaignRowView, VisibilityCampaign, VisibilityView } from '@/lib/ads/share-views';
import { AuctionsView } from './auctions-view';

// Google Ads · ficha de cuenta · «Visibilidad» (el profesor de subasta, G1) y la tabla de campañas (F3). Lote 5A, 29 nov 2026.
// Componente de servidor sin interacción: los «¿qué significa?» son <details> (llegan a teclado y táctil, U26). Todo es
// lectura: la herramienta no cambia nada en Google Ads; cada recomendación se aplica a mano.
// Tanda 6 (Fable §4): cifras y fechas con el formato común (`lib/ads/format.ts`) y el glosario común (`SHARE_GLOSSARY`).

const n1 = (v: number) => num(v, 1);
const STATUS: Record<string, string> = { ENABLED: 'Activa', PAUSED: 'En pausa', REMOVED: 'Eliminada' };
const CHANNEL: Record<string, string> = { SEARCH: 'Búsqueda', PERFORMANCE_MAX: 'Performance Max', DISPLAY: 'Display', VIDEO: 'Vídeo', DEMAND_GEN: 'Demand Gen', SHOPPING: 'Shopping' };
const TONE = { alta: 'success', media: 'warning', baja: 'neutral' } as const;

function Bar({ c }: { c: VisibilityCampaign }) {
  const b = c.reading.bar;
  if (!b) return null;
  return (
    <div className="mt-2">
      <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Sale en ${b.shown} de cada 100; ${b.budget} perdidas por presupuesto; ${b.rank} por ranking${b.approx ? ' (aproximado)' : ''}`}>
        <span className="h-full bg-success" style={{ width: `${b.shown}%` }} />
        <span className="h-full bg-warning-strong" style={{ width: `${b.budget}%` }} />
        <span className="h-full bg-muted-foreground/80" style={{ width: `${b.rank}%` }} />
      </div>
      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <span>
          <span className="mr-1 inline-block size-2 rounded-full bg-success" aria-hidden />
          Sale: {b.shown}
        </span>
        <span>
          <span className="mr-1 inline-block size-2 rounded-full bg-warning-strong" aria-hidden />
          Sin presupuesto: {b.budget}
        </span>
        <span>
          <span className="mr-1 inline-block size-2 rounded-full bg-muted-foreground/80" aria-hidden />
          Por ranking: {b.rank}
        </span>
        {b.approx && <span>(aproximado: Google solo dice «menos del 10 %» o «más del 90 %», o no da la pérdida por presupuesto)</span>}
      </p>
    </div>
  );
}

function Weeks({ weeks }: { weeks: (number | null)[] }) {
  if (!weeks.some((w) => w !== null)) return null;
  return (
    <div className="mt-2 flex items-end gap-1" aria-label="Cuota de las últimas 8 semanas, de la más antigua a la más reciente">
      {weeks.map((w, i) => (
        <span key={i} className="flex w-6 flex-col items-center text-[10px] text-muted-foreground">
          <span className="w-4 rounded-sm bg-success/70" style={{ height: `${w === null ? 2 : Math.max(2, Math.round(w * 0.3))}px` }} aria-hidden="true" />
          {w === null ? <span aria-label="Sin cifra">—</span> : <>{w}<span className="sr-only"> %</span></>}
        </span>
      ))}
    </div>
  );
}

function CampaignCard({ c, currency }: { c: VisibilityCampaign; currency: string | null }) {
  const r = c.reading;
  return (
    <li className="rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {c.name} {c.brand && <Badge tone="neutral">marca</Badge>}
          </p>
          <p className="text-xs text-muted-foreground">{r.label}</p>
        </div>
        {c.share30 && (
          <Badge tone="outline" title={`${day(c.share30.from)} a ${day(c.share30.to)}`}>
            30 días · {c.share30.source === 'google' ? 'cifra de Google' : 'calculada de los días'}
          </Badge>
        )}
      </div>
      <p className="mt-2 text-sm">{r.sentence}</p>
      <Bar c={c} />
      <p className="mt-2 text-sm text-muted-foreground">{r.explanation}</p>
      {r.trend && <p className="mt-1 text-xs text-muted-foreground">{r.trend}</p>}
      <Weeks weeks={c.weeks} />
      {r.action && (
        <div className="mt-3 rounded-md border bg-muted/40 p-3 text-sm">
          <p>
            <strong>Qué hacer:</strong> {r.action.what}
          </p>
          <p className="mt-1">
            <strong>Cuánto costaría:</strong> {r.action.cost}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge tone={TONE[r.action.confidence]}>{CONFIDENCE_LABEL[r.action.confidence]}</Badge>
            <span>{r.action.why}</span>
          </p>
        </div>
      )}
      {c.share30 && (
        <details className="mt-2 text-xs text-muted-foreground">
          <summary className="cursor-pointer">Todas las cifras</summary>
          <ul className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
            <li>Sale en (30 días): {c.share30.is}</li>
            <li>Perdida por presupuesto: {c.share30.budgetLost}</li>
            <li>Perdida por ranking: {c.share30.rankLost}</li>
            <li>Parte superior: {c.share30.top}</li>
            {c.share30.absTop !== null && <li>Arriba del todo: {c.share30.absTop}</li>}
            {c.share30.exact !== null && <li>Sale en (concordancia exacta): {c.share30.exact}</li>}
            {c.share30.clickShare !== null && <li>Cuota de clics: {c.share30.clickShare}</li>}
            {c.share7 && <li>Últimos 7 días: sale en {c.share7.is}; presupuesto {c.share7.budgetLost}; ranking {c.share7.rankLost}</li>}
          </ul>
          {r.headroom && (
            <p className="mt-1">
              Lo esperable con más presupuesto: +{pct(r.headroom.impressionsUp)} de impresiones, unos {money(r.headroom.extraCost, currency)} más al mes y entre 0 y {n1(r.headroom.extraLeads)} leads más. Como mucho (techo teórico, si además mejorara el ranking): +{pct(r.headroom.ceilingImpressionsUp)}.
            </p>
          )}
        </details>
      )}
    </li>
  );
}

/** «¿En cuántas búsquedas salimos y por qué no en más?», campaña a campaña, con la acción, el coste y la confianza. */
export function VisibilitySection({ view }: { view: VisibilityView }) {
  return (
    <div className="space-y-4">
      {view.account ? <p className="text-sm font-medium">{view.account.sentence}</p> : null}
      <p className="text-xs text-muted-foreground">
        Últimos 30 días cerrados ({day(view.window30.from)} a {day(view.window30.to)})
        {view.window30.missing > 0 ? ` · ${view.window30.missing} día(s) sin comprobar: la cifra puede cambiar` : ''}
        {view.snapshotDay ? ` · cifra de Google del ${day(view.snapshotDay)}` : ' · sin foto de Google todavía: calculada de los días'}
        {view.snapshotError ? ` · la última lectura de la cuota falló («${view.snapshotError}»): se calcula de los días` : ''}
        {view.cplMax !== null ? ` · CPL máximo ${money(view.cplMax, view.currency)}` : ' · sin CPL máximo: no se puede decir si un lead de más compensa'}
        {view.changesKnown ? '' : ' · no se pudo leer el historial de cambios: no se descartan cambios propios'}.
      </p>
      {view.campaigns.length ? (
        <ul className="space-y-3">
          {view.campaigns.map((c) => (
            <CampaignCard key={c.nativeId} c={c} currency={view.currency} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={Eye} title="Sin campañas de Búsqueda activas" description="La cuota de impresiones solo existe en Búsqueda. Performance Max y Display no la dan." className="py-8" />
      )}
      {/* ADS-17-SUBASTAUI: informe de subastas importado a mano; se lee en el navegador y no recibe datos del servidor. */}
      <AuctionsView />
      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer font-medium">¿Qué significa cada cifra?</summary>
        <dl className="mt-2 space-y-2">
          {SHARE_GLOSSARY.map((m) => (
            <div key={m.term}>
              <dt className="font-medium">{m.term}</dt>
              <dd className="text-muted-foreground">{m.meaning}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}

/** F3: las campañas de la cuenta (estado, presupuesto diario, gasto, leads y CPL de 7 y 30 días, y en cuántas búsquedas sale). */
export function CampaignsTable({ view }: { view: VisibilityView }) {
  const cur = view.currency;
  const cpl = (cost: number, conv: number, missing: number) => (conv > 0 ? money(cost / conv, cur) : cost > 0 ? `sin leads · ${money(cost, cur)}` : missing > 0 ? NO_DATA : NONE);
  if (!view.table.length) return <EmptyState icon={Table2} title="Sin campañas descargadas" description="Aparecerán tras la primera descarga de la estructura de la cuenta." className="py-8" />;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 pr-3">Campaña</th>
              <th className="pr-3">Estado</th>
              <th className="pr-3 text-right">Presupuesto al día</th>
              <th className="pr-3 text-right">Gasto 7 d</th>
              <th className="pr-3 text-right">Leads 7 d</th>
              <th className="pr-3 text-right">CPL 7 d</th>
              <th className="pr-3 text-right">Gasto 30 d</th>
              <th className="pr-3 text-right">Leads 30 d</th>
              <th className="pr-3 text-right">CPL 30 d</th>
              <th className="text-right">Sale en</th>
            </tr>
          </thead>
          <tbody>
            {view.table.map((r: CampaignRowView) => (
              <tr key={r.nativeId} className="border-t align-top">
                <td className="py-1.5 pr-3">
                  {r.name}
                  <span className="block text-xs text-muted-foreground">{r.channel ? (CHANNEL[r.channel] ?? r.channel) : '—'}</span>
                </td>
                <td className="pr-3">
                  <Badge tone={r.status === 'ENABLED' ? 'success' : 'neutral'}>{STATUS[r.status ?? ''] ?? r.status ?? '—'}</Badge>
                </td>
                <td className="pr-3 text-right">{money(r.budgetDaily, cur)}</td>
                <td className="pr-3 text-right">{money(r.cost7, cur)}</td>
                <td className="pr-3 text-right">{n1(r.conv7)}</td>
                <td className="pr-3 text-right">{cpl(r.cost7, r.conv7, view.window7.missing)}</td>
                <td className="pr-3 text-right">{money(r.cost30, cur)}</td>
                <td className="pr-3 text-right">{n1(r.conv30)}</td>
                <td className="pr-3 text-right">{cpl(r.cost30, r.conv30, view.window30.missing)}</td>
                <td className="text-right">{r.shareText ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Días cerrados hasta el {day(view.window30.to)}.
        {view.window7.missing > 0 || view.window30.missing > 0 ? ` Faltan por comprobar ${view.window7.missing} de los últimos 7 días y ${view.window30.missing} de los últimos 30: las cifras pueden subir.` : ''} «Sale en» solo existe en Búsqueda.
      </p>
    </div>
  );
}
