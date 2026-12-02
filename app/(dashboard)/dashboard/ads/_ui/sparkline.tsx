// Rediseño Ads (E2): mini serie en SVG propio (sin librerías). Puro: recibe los valores y dibuja una línea con su área.
// Los huecos (null) cortan la línea: «sin dato» no se dibuja como cero.
import { cn } from '@/lib/utils';

export function Sparkline({ values, className, label }: { values: (number | null)[]; className?: string; label?: string }) {
  const nums = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (nums.length < 2) return <div className={cn('h-7', className)} aria-hidden />;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const n = values.length;
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  const y = (v: number) => 26 - ((v - min) / span) * 22;
  // Tramos continuos (sin null) para no unir a través de un hueco.
  const segments: { i: number; v: number }[][] = [];
  let cur: { i: number; v: number }[] = [];
  values.forEach((v, i) => {
    if (v == null || !Number.isFinite(v)) {
      if (cur.length) segments.push(cur);
      cur = [];
    } else cur.push({ i, v });
  });
  if (cur.length) segments.push(cur);
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className={cn('h-7 w-full overflow-visible text-primary/70', className)} role="img" aria-label={label ?? 'Evolución en el periodo'}>
      {segments.map((s, k) => {
        const line = s.map((p, j) => `${j ? 'L' : 'M'}${x(p.i).toFixed(2)} ${y(p.v).toFixed(2)}`).join(' ');
        const area = `${line} L${x(s[s.length - 1].i).toFixed(2)} 28 L${x(s[0].i).toFixed(2)} 28 Z`;
        return (
          <g key={k}>
            <path d={area} fill="currentColor" opacity={0.12} />
            <path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          </g>
        );
      })}
    </svg>
  );
}
