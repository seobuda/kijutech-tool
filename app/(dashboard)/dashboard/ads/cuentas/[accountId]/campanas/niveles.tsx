// Google Ads v2 · Campañas › Grupos, Palabras clave, Anuncios y Dispositivos. La tabla de trabajo de siempre (PerfTable:
// orden, CSV, nota de calidad y «Preparar cambio» por fila) con las palabras del tipo de cuenta. Sin llamadas a Google.
import { checkPermission } from '@/lib/auth/permissions';
import { palabras, type TipoCuenta } from '@/lib/ads/cuenta-v2';
import { day, num } from '@/lib/ads/format';
import { METRICS } from '@/lib/ads/metric-rules';
import { nivelesEnFrase, type PerfLevel } from '@/lib/ads/perf-rules';
import type { PerfView } from '@/lib/ads/perf-views';
import { spendWithoutConversions } from '@/lib/ads/ppc-opportunities';
import { PerfTable, type PerfColumn } from '../../../_ui/perf-table';
import { Aviso, Vacio } from '../../../_ui/v2';
import { BackfillButton } from '../rendimiento/backfill-button';

export const NIVELES = [
  { key: 'campanas', label: 'Campañas' },
  { key: 'grupos', label: 'Grupos' },
  { key: 'palabras', label: 'Palabras clave' },
  { key: 'anuncios', label: 'Anuncios' },
  { key: 'dispositivos', label: 'Dispositivos' }
] as const satisfies readonly { key: PerfLevel; label: string }[];
export type Nivel = (typeof NIVELES)[number]['key'];

function columnas(level: Nivel, tipo: TipoCuenta): PerfColumn[] {
  const p = palabras(tipo);
  const base: PerfColumn[] = [
    { key: 'cost', label: 'Gasto', help: METRICS.cost.help, kind: 'money' },
    { key: 'conversions', label: p.Muchas, help: METRICS.conversions.help, kind: 'decimal' },
    { key: 'cpl', label: p.coste, help: METRICS.cpl.help, kind: 'money', tone: 'cplVsTarget' },
    { key: 'clicks', label: 'Clics', help: METRICS.clicks.help, kind: 'int' },
    { key: 'convRate', label: 'De cada 100 clics', help: METRICS.convRate.help, kind: 'ratio' },
    { key: 'cpc', label: 'Cada clic', help: METRICS.cpc.help, kind: 'money' },
    { key: 'impressions', label: 'Veces visto', help: METRICS.impressions.help, kind: 'int' },
    { key: 'ctr', label: 'Pinchan', help: METRICS.ctr.help, kind: 'ratio' }
  ];
  const cuotas: PerfColumn[] = [
    { key: 'is', label: 'Sale en', help: METRICS.impressionShare.help, kind: 'share' },
    { key: 'top', label: 'Arriba', help: METRICS.topPct.help, kind: 'share' },
    { key: 'absTop', label: 'La primera', help: METRICS.absTopPct.help, kind: 'share' },
    { key: 'rankLost', label: 'Pierde por posición', help: METRICS.lostRank.help, kind: 'share' }
  ];
  const nombre = (label: string): PerfColumn => ({ key: 'name', label, subKey: 'sub', minWidth: 240 });
  if (level === 'grupos') return [nombre('Grupo de anuncios'), ...base, ...cuotas];
  if (level === 'palabras') return [nombre('Palabra clave'), { key: 'match', label: 'Concordancia' }, { key: 'qs', label: 'Calidad', help: METRICS.qs.help, kind: 'qs', tone: 'qs' }, ...base, ...cuotas];
  if (level === 'anuncios') return [nombre('Anuncio (primer título)'), { key: 'strength', label: 'Eficacia', help: 'La nota de Google al anuncio: Baja, Media, Buena o Excelente.' }, { key: 'adType', label: 'Tipo' }, ...base];
  if (level === 'dispositivos') return [nombre('Dispositivo y red'), ...base];
  return [{ ...nombre('Campaña'), hrefKey: 'href' }, ...base, ...cuotas, { key: 'budgetLost', label: 'Pierde por presupuesto', help: METRICS.lostBudget.help, kind: 'share' }];
}

export async function TablaNivel({ v, level, tipo, cuenta, revisar }: { v: PerfView; level: Nivel; tipo: TipoCuenta; cuenta: { id: string; name: string; simulated: boolean }; revisar: string | undefined }) {
  const nombre = NIVELES.find((n) => n.key === level)!.label;
  if (v.state === 'solo_pmax') return <Vacio titulo={`Esta cuenta no tiene ${nombre.toLowerCase()}`}>Solo tiene campañas Pmax: Google decide dónde y con qué sale.</Vacio>;
  if (v.state === 'sin_descargar') return <Vacio titulo={v.blockedBy ? `${nombre}: descarga a medias` : `Todavía no hay datos de ${nombre.toLowerCase()}`}>{v.levelError ? 'La última descarga falló. Es un fallo de Brain y se reintenta solo.' : v.blockedBy ? `Falló la de ${nivelesEnFrase(v.blockedBy.map((b) => b.level))}. Se reintenta solo.` : 'Se descargan una vez al día, a mediodía.'}</Vacio>;
  const canEdit = (await checkPermission('edit')).ok;
  const falta = v.coverage?.complete === false;
  const corto = Boolean(v.coverageFrom || v.lastDay || v.levelError);
  const gasto = level === 'palabras' && revisar === 'gasto';
  const p = palabras(tipo);
  // Los cambios por fila solo se preparan con el periodo entero y en cuentas de verdad (la acción lo vuelve a comprobar).
  const cambios = canEdit && !cuenta.simulated && !falta && !corto ? { account: { id: cuenta.id, name: cuenta.name, simulated: false }, level, period: `${day(v.from)} – ${day(v.to)}` } : undefined;
  return (
    <>
      {falta && <Aviso titulo="Faltan días por descargar.">Hay {num(v.coverage!.coveredDays)} de {num(v.coverage!.expectedDays)}. Sin todos no se suman cifras.</Aviso>}
      {corto && (
        <Aviso titulo="Este nivel no cubre todo el periodo.">
          {v.coverageFrom && `Hay datos desde el ${day(v.coverageFrom)}. `}{v.lastDay && `La última descarga buena es del ${day(v.lastDay)}. `}Las cifras no cuadran con las de Campañas.
          {canEdit && v.coverageFrom && level !== 'dispositivos' && level !== 'campanas' && <span className="mt-2 block"><BackfillButton accountId={cuenta.id} /></span>}
        </Aviso>
      )}
      {gasto && <Aviso titulo={`Palabras con gasto y sin ${p.muchas}.`}>Mira los clics antes de decidir: con pocos no se sabe nada.</Aviso>}
      {revisar === 'ranking' && level === 'palabras' && <Aviso titulo="Otros anunciantes quedan por delante.">Empieza por las palabras con más gasto. Con calidad baja, revisa antes el anuncio y la página que la puja.</Aviso>}
      {v.note && <p className="text-sm text-muted-foreground">{v.note}</p>}
      <PerfTable
        key={`${cuenta.id}:${level}:${v.from}:${v.to}:${gasto}`}
        changes={cambios}
        columns={columnas(level, tipo)}
        rows={gasto ? (falta ? [] : spendWithoutConversions(v.rows)) : v.rows}
        totals={gasto || falta ? null : v.totals}
        currency={v.currency}
        target={v.target}
        defaultSort={{ key: 'cost', dir: 'desc' }}
        csvName={`campanas-${level}-${v.from}-${v.to}`}
        askLevel={level === 'dispositivos' ? undefined : level}
        empty={gasto ? 'Ninguna palabra gasta sin resultado en estos datos.' : 'Nada se ha visto en este periodo.'}
      />
      <p className="text-xs text-muted-foreground">{v.shareDay ? `Foto de «Sale en» del ${day(v.shareDay)}. ` : ''}{v.qsDay ? `Nota de calidad del ${day(v.qsDay)}. ` : ''}Un guion es que no hay dato.</p>
    </>
  );
}
