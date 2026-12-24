// Rediseño Ads (E2 v2): mini serie en SVG propio (sin librerías). Los huecos (null) cortan la línea: «sin dato» no se
// dibuja como cero. El tramo aún inmaduro (conversiones que faltan por llegar) va punteado, para que el último día no parezca
// siempre una caída. Escala desde 0 (no mínimo-máximo, que exagera el ruido). El texto alternativo lleva los valores.
import { cn } from '@/lib/utils';

export function Sparkline({ values, immatureFrom, className, label }: { values: (number | null)[]; immatureFrom?: number; className?: string; label: string }) {
  const nums = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (nums.length < 2) return <div className={cn('h-7', className)} aria-hidden />;
  const max = Math.max(...nums, 0) || 1;
  const n = values.length;
  const x = (i: number) => (i / (n - 1)) * 100;
  const y = (v: number) => 26 - (Math.max(0, v) / max) * 22;
  const cut = immatureFrom ?? n;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const pathOf = (from: number, to: number) => {
    let d = '';
    let pen = false;
    for (let i = from; i <= to && i < n; i++) {
      const v = values[i];
      if (v == null || !Number.isFinite(v)) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${r2(x(i))} ${r2(y(v))} `;
      pen = true;
    }
    return d;
  };
  const mature = pathOf(0, cut - 1);
  const immature = cut < n ? pathOf(Math.max(0, cut - 1), n - 1) : '';
  const last = [...values].reverse().find((v) => v != null);
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className={cn('h-7 w-full overflow-visible text-brand', className)} role="img" aria-label={`${label}: de ${Math.min(...nums)} a ${Math.max(...nums)} en el periodo; último ${last}`}>
      <line x1={0} x2={100} y1={26} y2={26} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {mature && <path d={mature} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />}
      {immature && <path d={immature} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray="2 2" opacity={0.75} />}
    </svg>
  );
}
