'use client';

// Google Ads · selector de fechas común (4 dic 2026, petición de Enric). El mismo en todas las pantallas que enseñan cifras
// de un periodo: opciones rápidas (últimos 7, 14, 30 y 90 días, este mes, mes pasado) y «Personalizado» (dos fechas).
// Solo cambia la URL (`p`, `desde`, `hasta`, `comparar`; lib/ads/periodo.ts) y conserva los demás parámetros de la
// pantalla (vista, nivel, campaña…), así que el periodo se puede enlazar y viaja entre las pestañas de la cuenta.
// Las opciones rápidas son enlaces de verdad (valen con clic central); mientras llega la pantalla, la opción pulsada ya
// se marca y la barra lleva `aria-busy`. Siempre a la vista, en texto, las fechas exactas y con qué se compara.
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useTransition, type FormEvent, type MouseEvent } from 'react';
import { CalendarDays } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { dayRange } from '@/lib/ads/format';
import { PERIOD_OPTIONS, PERIOD_PARAMS, type PeriodQuery } from '@/lib/ads/periodo';
import type { Period } from '@/lib/ads/datos';

export type PickerPeriod = Pick<Period, 'key' | 'from' | 'to' | 'days' | 'compare' | 'prevFrom' | 'prevTo' | 'notice'>;

export function PeriodPicker({
  period,
  today,
  compare = true,
  drop = [],
  note,
  className
}: {
  period: PickerPeriod;
  /** Hoy en la zona de la cuenta (tope de las fechas a mano). */
  today: string;
  /** ¿La pantalla compara con el periodo anterior? (si no, no se ofrece ni se nombra). */
  compare?: boolean;
  /** Parámetros de la pantalla que dejan de valer al cambiar de periodo (p. ej. `dia`). */
  drop?: string[];
  /** Aclaración propia de la pantalla, junto a las fechas. */
  note?: React.ReactNode;
  className?: string;
}) {
  const path = usePathname() ?? '';
  const search = useSearchParams();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [clicked, setClicked] = useState<string | null>(null);
  const [open, setOpen] = useState(period.key === 'custom');
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  useEffect(() => {
    setFrom(period.from);
    setTo(period.to);
    setOpen(period.key === 'custom');
  }, [period.from, period.to, period.key]);

  const hrefFor = (q: PeriodQuery) => {
    const sp = new URLSearchParams(search?.toString() ?? '');
    for (const k of [...PERIOD_PARAMS, ...drop]) sp.delete(k);
    for (const k of PERIOD_PARAMS) if (q[k]) sp.set(k, q[k]!);
    const s = sp.toString();
    return `${path}${s ? `?${s}` : ''}`;
  };
  const keep = period.compare ? {} : { comparar: '0' };
  const go = (href: string, key: string) => {
    setClicked(key);
    start(() => router.push(href, { scroll: false }));
  };
  const onLink = (e: MouseEvent<HTMLAnchorElement>, href: string, key: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(href, key);
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!from || !to) return;
    go(hrefFor({ desde: from <= to ? from : to, hasta: from <= to ? to : from, ...keep }), 'custom');
  };
  const shown = pending && clicked ? clicked : period.key;
  const pill = (active: boolean) => cn('rounded-md border px-2.5 py-1 whitespace-nowrap', active ? 'border-brand bg-brand/10 font-medium' : 'bg-card hover:bg-muted');
  const current = period.key === 'custom' ? { desde: period.from, hasta: period.to } : { p: period.key };

  return (
    <div className={cn('space-y-2 text-sm', className)} aria-busy={pending || undefined}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <nav aria-label="Periodo" className="flex flex-wrap items-center gap-1">
          <CalendarDays className="mr-1 size-4 text-muted-foreground" aria-hidden />
          {PERIOD_OPTIONS.map((o) => {
            const href = hrefFor({ p: o.key, ...keep });
            return (
              <Link key={o.key} href={href} scroll={false} title={o.label} aria-current={shown === o.key ? 'true' : undefined} onClick={(e) => onLink(e, href, o.key)} className={cn(pill(shown === o.key), 'tabular-nums')}>
                {o.short}
              </Link>
            );
          })}
          <button type="button" aria-expanded={open} aria-controls="periodo-a-mano" aria-current={shown === 'custom' ? 'true' : undefined} onClick={() => setOpen((v) => !v)} className={pill(shown === 'custom')}>
            Personalizado
          </button>
        </nav>
        <p className={cn('text-sm', pending && 'opacity-60')}>
          <strong className="font-semibold">{dayRange(period.from, period.to)}</strong>{' '}
          <span className="text-muted-foreground">
            · {period.days} día{period.days === 1 ? '' : 's'}
            {compare && (period.compare ? ` · frente a ${dayRange(period.prevFrom, period.prevTo)}` : ' · sin comparar')}
            {note ? <> · {note}</> : null}
          </span>
          {compare && (
            <>
              {' '}
              <Link
                href={hrefFor({ ...current, ...(period.compare ? { comparar: '0' } : {}) })}
                scroll={false}
                onClick={(e) => onLink(e, hrefFor({ ...current, ...(period.compare ? { comparar: '0' } : {}) }), period.key)}
                className="text-xs text-brand underline-offset-2 hover:underline"
              >
                {period.compare ? 'No comparar' : 'Comparar con el periodo anterior'}
              </Link>
            </>
          )}
        </p>
      </div>
      {open && (
        <form id="periodo-a-mano" onSubmit={onSubmit} className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
          <label className="grid gap-1">
            <span className="text-xs text-muted-foreground">Desde</span>
            <input type="date" required value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-md border bg-background px-2" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-muted-foreground">Hasta</span>
            <input type="date" required value={to} max={today} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-md border bg-background px-2" />
          </label>
          <Button type="submit" size="sm" disabled={pending}>
            {pending && clicked === 'custom' ? 'Cargando…' : 'Aplicar'}
          </Button>
          <p className="w-full text-xs text-muted-foreground">Los «últimos N días» y «este mes» acaban ayer, como en Google Ads. Con fechas a mano se puede incluir hoy (sale marcado «en curso»). Como mucho, 400 días.</p>
        </form>
      )}
      {period.notice && <p className="text-sm text-warning-strong">{period.notice}</p>}
    </div>
  );
}
