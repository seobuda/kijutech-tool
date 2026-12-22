// Google Ads v2 · piezas del Resumen de cuenta (diseno-original/pantallas/Resumen.dc.html). Presentación pura: datos por
// propiedades, sin estado. La tarea grande, con sus pasos y botones, es de «Qué hacer»: aquí solo una fila que lleva a ella.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { Factor, Tramo } from '@/lib/ads/cuenta-v2';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { num, pct } from '@/lib/ads/format';
import { ChipConfianza, ChipNivel } from '../../_ui/v2';

export const enlace = 'inline-flex min-h-11 items-center font-medium text-brand underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring';

/** Los factores en una línea: «De cada 100 que los ven, pinchan · 5,9 → 5,3». */
export function FactoresLinea({ factores }: { factores: Factor[] }) {
  return (
    <dl className={cn('grid gap-2.5 sm:grid-cols-2', factores.length > 3 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
      {factores.map((f) => (
        <div key={f.clave} className="rounded-lg bg-secondary/50 px-3.5 py-2.5">
          <dt className="text-sm text-muted-foreground">{f.etiqueta}</dt>
          <dd className={cn('font-semibold tabular-nums', f.tono === 'mal' && 'text-destructive', f.tono === 'bien' && 'text-success')}>
            {f.frase}
            {f.masPesa && <span className="block text-xs font-normal text-muted-foreground">lo que más pesa</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function FilaTarea({ t, n, href }: { t: Tarea; n: number; href: string }) {
  return (
    <li>
      <Link href={href} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-5 py-3.5 hover:border-input focus-visible:outline-2 focus-visible:outline-ring', n === 1 && 'border-brand hover:border-brand')}>
        <span aria-hidden className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', n === 1 ? 'bg-brand text-brand-foreground' : 'bg-secondary')}>{n}</span>
        <span className="min-w-0 flex-1 basis-60">
          <span className="flex flex-wrap items-center gap-2">
            <ChipConfianza valor={t.confianza} />
            <ChipNivel valor={t.nivel} />
          </span>
          <span className="mt-1 block font-semibold">{t.titulo}</span>
        </span>
        {t.impacto && (
          <span className="text-right text-sm text-muted-foreground tabular-nums">
            <span className="block text-base font-semibold text-foreground">{t.impacto.valor}</span>
            {t.impacto.texto}
          </span>
        )}
      </Link>
    </li>
  );
}

export function FilaDuda({ t, href, mas }: { t: Tarea; href: string; mas: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-dashed border-input px-5 py-2 text-sm">
      <ChipConfianza valor="por_comprobar">En duda</ChipConfianza>
      <span className="min-w-0 flex-1 basis-60">
        {t.titulo}
        {t.esperaDatos ? ' · Brain lo mira solo cuando lleguen los datos.' : ''}
        {mas > 0 && <span className="text-muted-foreground"> · y {num(mas)} más en duda</span>}
      </span>
      <Link href={href} className={enlace}>{t.esperaDatos ? 'Ver' : `Comprobar · ${num(t.minutos)} min`}</Link>
    </div>
  );
}

const COLOR: Record<Tramo['clave'], string> = { sin_marca: 'bg-brand', busqueda: 'bg-brand', marca: 'bg-warning', pmax: 'bg-info', otras: 'bg-muted-foreground' };
/** Barra de origen. El color nunca va solo: cada tramo tiene su nombre y su cifra debajo. */
export function BarraOrigen({ tramos }: { tramos: Tramo[] }) {
  const total = tramos.reduce((s, t) => s + t.valor, 0);
  return (
    <>
      <div aria-hidden className="flex h-8 gap-0.5 overflow-hidden rounded-lg">
        {tramos.map((t) => <span key={t.clave} className={COLOR[t.clave]} style={{ width: `${(t.valor / total) * 100}%` }} />)}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {tramos.map((t) => (
          <li key={t.clave} className="flex items-center gap-1.5">
            <span aria-hidden className={cn('size-2.5 rounded-sm', COLOR[t.clave])} />
            {t.etiqueta} <strong className="tabular-nums">{num(t.valor)}</strong>
            <span className="text-muted-foreground tabular-nums">{pct(t.valor / total)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Tarjeta({ etiqueta, valor, children, href, accion, tono }: { etiqueta: string; valor: ReactNode; children?: ReactNode; href?: string; accion?: string; tono?: 'bien' | 'mal' | 'aviso' }) {
  return (
    <section className="flex flex-col rounded-xl border bg-card px-5 py-4">
      <h2 className="text-sm text-muted-foreground">{etiqueta}</h2>
      <p className={cn('mt-0.5 text-lg font-semibold', tono === 'bien' && 'text-success', tono === 'mal' && 'text-destructive', tono === 'aviso' && 'text-warning-strong')}>{valor}</p>
      {children && <div className="mt-1.5 space-y-2 text-sm text-muted-foreground">{children}</div>}
      {href && accion && <Link href={href} className={cn(enlace, 'mt-auto self-start text-sm')}>{accion}</Link>}
    </section>
  );
}

/** Barra del gasto del mes con la marca de lo previsto. */
export function BarraMes({ gastado, previsto }: { gastado: number; previsto: number }) {
  const ancho = Math.min(100, Math.round((gastado / previsto) * 100));
  return (
    <div role="img" aria-label={`Gastado el ${num(ancho, 0)} % de lo previsto`} className="h-2 overflow-hidden rounded-full bg-secondary">
      <span className="block h-full rounded-full bg-success" style={{ width: `${ancho}%` }} />
    </div>
  );
}
