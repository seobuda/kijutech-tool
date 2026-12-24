// Google Ads v2 · piezas de «Por qué cambian…» (diseno-original/pantallas/Porque.dc.html). Presentación pura.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { AntesAhora, Factor } from '@/lib/ads/cuenta-v2';
import type { DiaCifras } from '@/lib/ads/cuenta-v2-datos';
import { day, money, num } from '@/lib/ads/format';

const TONO = { bien: 'text-success', mal: 'text-destructive', neutro: 'text-muted-foreground' } as const;

/** Los factores multiplicados y su resultado: a × b × c = resultado. */
export function Multiplicacion({ factores, resultado }: { factores: Factor[]; resultado: { etiqueta: string; valor: string; nota: string; tono: keyof typeof TONO } }) {
  const caja = 'min-w-40 flex-1 rounded-lg px-3.5 py-3';
  return (
    <div className="flex flex-wrap items-stretch gap-2">
      {factores.map((f, i) => (
        <div key={f.clave} className="flex min-w-48 flex-1 items-center gap-2">
          {i > 0 && <span aria-label="por" className="text-lg text-muted-foreground">×</span>}
          <div className={cn(caja, 'bg-secondary/50')}>
            <p className="text-sm text-muted-foreground">{f.etiqueta}</p>
            <p className="text-xl font-bold tabular-nums">{f.ahora}</p>
            <p className={cn('text-sm', TONO[f.tono])}>{f.nota}</p>
          </div>
        </div>
      ))}
      <div className="flex min-w-48 flex-1 items-center gap-2">
        <span aria-label="igual a" className="text-lg text-muted-foreground">=</span>
        <div className={cn(caja, 'border border-input')}>
          <p className="text-sm text-muted-foreground">{resultado.etiqueta}</p>
          <p className="text-xl font-bold tabular-nums">{resultado.valor}</p>
          <p className={cn('text-sm', TONO[resultado.tono])}>{resultado.nota}</p>
        </div>
      </div>
    </div>
  );
}

/** Barras de antes (gris) y ahora (naranja). La cifra va siempre escrita al lado. */
export function Barras({ filas, enlace }: { filas: AntesAhora[]; enlace?: (f: AntesAhora) => ReactNode }) {
  const max = Math.max(...filas.flatMap((f) => [f.antes, f.ahora]), 1);
  const barra = (v: number, cls: string) => <span className={cn('block h-1.5 rounded-sm', cls)} style={{ width: `${Math.max(1, (v / max) * 100)}%` }} />;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {filas.map((f) => (
          <li key={f.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto]">
            <span className="break-words">{enlace ? enlace(f) : f.nombre}</span>
            <span aria-hidden className="order-last col-span-2 flex flex-col gap-0.5 sm:order-none sm:col-span-1">
              {barra(f.antes, 'bg-muted-foreground/80')}
              {barra(f.ahora, 'bg-brand')}
            </span>
            <span className={cn('text-right font-semibold tabular-nums', f.antes >= 10 && f.ahora < f.antes * 0.8 && 'text-destructive')}>{num(f.antes)} → {num(f.ahora)}</span>
          </li>
        ))}
      </ul>
      <p aria-hidden className="mt-4 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-muted-foreground/80" />antes</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand" />ahora</span>
      </p>
    </>
  );
}

export type DiaBarra = DiaCifras & { cuenta: boolean; cambios: boolean; sinCerrar?: boolean };
/** Gasto en barras y resultados encima. Lo que aún no cuenta va con trazo discontinuo; un día sin datos no es un 0. */
export function DiaADia({ dias, moneda, muchas }: { dias: DiaBarra[]; moneda: string | null; muchas: string }) {
  const max = Math.max(...dias.map((d) => d.gasto ?? 0), 1);
  const ultimos = dias.filter((d) => !d.cuenta).map((d) => day(d.day));
  return (
    <>
      <div className="relative overflow-x-auto" role="region" aria-label={`Gasto y ${muchas} por día`} tabIndex={0}>
        <ol className="flex min-w-[36rem] gap-3">
          {dias.map((d) => (
            <li key={d.day} className="flex flex-1 flex-col items-center gap-1 text-xs">
              <span className="sr-only">{day(d.day)}: {d.sinCerrar ? 'sin cerrar' : <>gasto {d.gasto === null ? 'sin datos' : money(d.gasto, moneda)}, {muchas} {d.resultados === null ? 'sin datos' : num(d.resultados)}</>}{d.cambios ? ', hubo cambios' : ''}{d.cuenta ? '' : ', aún no cuenta'}</span>
              <span aria-hidden className="flex h-36 w-full flex-col items-center justify-end gap-1">
                <span className={cn('font-semibold tabular-nums', !d.cuenta || d.resultados === null ? 'text-muted-foreground' : d.resultados > 0 ? 'text-success' : 'text-destructive')}>{d.sinCerrar ? '…' : d.resultados === null ? 's/d' : num(d.resultados)}</span>
                <span className={cn('w-full max-w-9 rounded-t', d.cuenta && d.gasto !== null ? 'bg-muted-foreground/80' : 'border border-b-0 border-dashed border-muted-foreground/80')} style={{ height: `${Math.max(3, ((d.gasto ?? 0) / max) * 80)}%` }} />
              </span>
              <span aria-hidden className="w-full border-t pt-1.5 text-center text-muted-foreground tabular-nums">{day(d.day)}</span>
              <span aria-hidden className={cn('size-1.5 rounded-full', d.cambios && 'bg-brand')} />
            </li>
          ))}
        </ol>
      </div>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm bg-muted-foreground/80" />gasto del día</span>
        <span>el número de arriba son {muchas}</span>
        {ultimos.length > 0 && <span className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 border border-dashed border-muted-foreground/80" />{ultimos.join(' y ')}: aún pueden llegar {muchas}, no cuentan</span>}
        <span className="flex items-center gap-1.5"><span aria-hidden className="size-1.5 rounded-full bg-brand" />hubo cambios</span>
      </p>
    </>
  );
}
