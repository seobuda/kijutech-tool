import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowDownRight, ArrowUpRight, CircleAlert, Lightbulb } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PageContainer } from '@/components/ui/page';
import { requirePagePermission } from '@/lib/auth/permissions';
import { datosView, type DatosView } from '@/lib/ads/datos-views';
import { datosHref, DATOS_PRESETS, type CampaignRow } from '@/lib/ads/datos';
import { whyExplain, WHY_METRICS, type WhyCampaign, type WhyMetric, type WhyTotals } from '@/lib/ads/why-rules';
import { formatMetric } from '@/lib/ads/metric-rules';
import { NONE } from '@/lib/ads/format';
import { Panel } from '../../../_ui/panel';

export const dynamic = 'force-dynamic';

// Rediseño Ads · E4 (docs/ads/REDISENO-ADS.md §9): el «¿por qué?» de una cifra de resultado. No es una pestaña: se llega
// desde el enlace «¿Por qué?» de la cifra con la pregunta ya hecha. Usa solo lo que ya descargamos (campaña × día): la
// cadena de causas (lib/ads/why-rules.ts, sobre la descomposición del motor) y qué campañas sumaron o restaron.
// Solo lectura: permiso «view» como el Resumen.
const METRIC_LABEL: Record<WhyMetric, string> = { conversiones: 'Conversiones', cpl: 'CPL' };

const totalsOf = (m: { cost: number; impressions: number; clicks: number; conversions: number; share: number | null } | null): WhyTotals | null =>
  m ? { cost: m.cost, impressions: m.impressions, clicks: m.clicks, conversions: m.conversions, share: m.share } : null;

export default async function AdsWhyPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ m?: string; p?: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) notFound();
  const sp = await searchParams;
  const metric: WhyMetric = WHY_METRICS.includes(sp.m as WhyMetric) ? (sp.m as WhyMetric) : 'conversiones';
  const days = DATOS_PRESETS.includes(Number(sp.p) as (typeof DATOS_PRESETS)[number]) ? Number(sp.p) : 30;
  const now = new Date();
  const cur = await datosView(user.tenantId, accountId, { p: String(days), vista: 'campanas' }, now);
  if (!cur) notFound();
  // El periodo anterior, por campaña: misma vista con las fechas del anterior y sin comparación.
  let prev: DatosView | null = null;
  try {
    prev = await datosView(user.tenantId, accountId, { desde: cur.period.prevFrom, hasta: cur.period.prevTo, comparar: '0', vista: 'campanas' }, now);
  } catch (e) {
    console.error('[ads] ¿por qué?: periodo anterior', e);
  }
  const a = totalsOf(cur.totals.m);
  const b = totalsOf(cur.prevTotals?.m ?? null);
  const gap = cur.totals.daysGap > 0 || (cur.prevTotals?.daysGap ?? 0) > 0;
  const periodLabel = `los últimos ${days} días cerrados frente a los ${days} anteriores`;

  const camps: WhyCampaign[] = (() => {
    const before = new Map<string, CampaignRow>((prev?.byCampaign ?? []).map((c) => [c.nativeId, c]));
    const ids = new Set<string>([...(cur.byCampaign ?? []).map((c) => c.nativeId), ...before.keys()]);
    const after = new Map<string, CampaignRow>((cur.byCampaign ?? []).map((c) => [c.nativeId, c]));
    return [...ids].map((id) => ({ id, name: after.get(id)?.name ?? before.get(id)?.name ?? id, before: totalsOf(before.get(id)?.m ?? null), after: totalsOf(after.get(id)?.m ?? null) }));
  })();
  // Revisor (E4): la cuota es solo de Búsqueda y las impresiones, de todas las campañas. Si hay impresiones de otra red
  // (PMax, Display) en alguno de los dos periodos, «búsquedas posibles» saldría inflada: se explica con impresiones.
  const mixed = [...(cur.byCampaign ?? []), ...(prev?.byCampaign ?? [])].some((c) => c.channel !== 'SEARCH' && (c.m?.impressions ?? 0) > 0) || !prev;
  const noShare = (t: WhyTotals | null) => (t && mixed ? { ...t, share: null } : t);
  const a2 = noShare(a);
  const b2 = noShare(b);
  const view = a2 && b2 && !gap ? whyExplain(metric, b2, a2, prev ? camps : [], { currency: cur.currency, periodLabel }) : null;
  const href = (m: WhyMetric, p: number) => `/dashboard/ads/cuentas/${accountId}/porque?m=${m}&p=${p}`;

  return (
    <PageContainer className="space-y-4">
      <h2 className="text-lg font-semibold">{view?.question ?? `¿Qué ha movido ${metric === 'cpl' ? 'el CPL' : 'las conversiones'} en ${periodLabel}?`}</h2>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <nav aria-label="Cifra" className="flex gap-1">
          {WHY_METRICS.map((m) => (
            <Link key={m} href={href(m, days)} aria-current={m === metric ? 'page' : undefined} className={cn('rounded-md border px-2.5 py-1', m === metric ? 'border-brand bg-brand/10 font-medium' : 'hover:bg-muted')}>
              {METRIC_LABEL[m]}
            </Link>
          ))}
        </nav>
        <nav aria-label="Periodo" className="flex gap-1">
          {DATOS_PRESETS.map((p) => (
            <Link key={p} href={href(metric, p)} aria-current={p === days ? 'page' : undefined} className={cn('rounded-md border px-2.5 py-1 tabular-nums', p === days ? 'border-brand bg-brand/10 font-medium' : 'hover:bg-muted')}>
              {p} días
            </Link>
          ))}
        </nav>
      </div>

      {!view ? (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
          {gap
            ? 'Hay días sin datos o en curso en uno de los dos periodos: la comparación saldría falseada. '
            : 'No hay cifras de los dos periodos para comparar. '}
          <Link href={datosHref(accountId, { preset: days })} className="text-brand hover:underline">
            Ver los días en Datos
          </Link>
        </p>
      ) : (
        <>
          <Panel title="Lo que ha pasado" help="El resultado y la cadena de cifras que lo producen. Solo se marca un eslabón si su cambio es mayor que el ruido normal para estos volúmenes.">
            <p className="mb-3 text-base font-medium">{view.headline}</p>
            <ol className="divide-y rounded-lg border">
              {view.chain.map((l, i) => (
                <li key={l.key} className={cn('grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-0.5 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]', i === 0 && 'bg-muted/40 font-medium')}>
                  <span>
                    {i > 0 && <span className="text-muted-foreground">× </span>}
                    {l.label}
                    <span className="block text-xs font-normal text-muted-foreground">{l.help}</span>
                  </span>
                  <span className="hidden tabular-nums text-muted-foreground sm:block">{formatMetric(l.kind, l.before, cur.currency)}</span>
                  <span className="hidden tabular-nums sm:block">{formatMetric(l.kind, l.after, cur.currency)}</span>
                  <span className={cn('text-right tabular-nums', l.significant ? 'font-medium' : 'text-muted-foreground')}>
                    {l.change ?? NONE}
                    {i > 0 && <span className="block text-xs font-normal">{l.significant ? 'pesa en el cambio' : 'dentro de lo normal'}</span>}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-muted-foreground">Columnas: antes · ahora · cambio (en puntos para los porcentajes).</p>
          </Panel>

          <Panel title="Por qué" icon={<Lightbulb />} help="Escrito por reglas a partir de la cadena de arriba, sin IA: si una causa no supera el ruido, se dice.">
            <ul className="space-y-2 text-sm leading-snug">
              {view.reading.map((t, i) => (
                <li key={i} className={cn(i === 0 && 'font-medium')}>
                  {t}
                </li>
              ))}
            </ul>
            {/* Revisor (E4): las conversiones de los últimos días aún pueden llegar (retraso de atribución). */}
            <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Las conversiones de los 2 últimos días aún pueden llegar: si la caída se concentra ahí, espera a mañana antes de tocar nada.
            </p>
            {view.caveat && (
              <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {view.caveat}
              </p>
            )}
          </Panel>

          {prev ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Movers title="Lo que más ayudó" icon={<ArrowUpRight className="text-success" />} rows={view.helped} accountId={accountId} days={days} empty="Ninguna campaña mejora de forma visible." />
              <Movers title="Lo que más restó" icon={<ArrowDownRight className="text-destructive" />} rows={view.hurt} accountId={accountId} days={days} empty="Ninguna campaña empeora de forma visible." />
            </div>
          ) : (
            <p className="rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">No se ha podido leer el periodo anterior por campaña: falta el reparto entre campañas.</p>
          )}
        </>
      )}
    </PageContainer>
  );
}

function Movers({ title, icon, rows, accountId, days, empty }: { title: string; icon: React.ReactNode; rows: { id: string; name: string; text: string }[]; accountId: string; days: number; empty: string }) {
  return (
    <Panel title={title} icon={icon} help="Por campaña, frente al periodo anterior. Abre la campaña en Datos para ver sus días.">
      {rows.length ? (
        <ul className="divide-y text-sm">
          {rows.map((r) => (
            <li key={r.id} className="py-2">
              <Link href={datosHref(accountId, { preset: days, campaign: r.id, compare: true })} className="font-medium text-brand hover:underline">
                {r.name}
              </Link>
              <span className="block text-xs tabular-nums text-muted-foreground">{r.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </Panel>
  );
}
