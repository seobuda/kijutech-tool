// Tareas · tipo, prioridad y avance: siempre con su palabra o su cifra, nunca solo color. Sin estado: valen en servidor y en cliente.
import { FileText, Flag, Link2, ListTodo, Network, Palette, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { porcentaje, PRIORIDAD_LABEL, TIPO_LABEL, type Avance, type TipoTarea } from './tipos';

const TIPO: Record<TipoTarea, [LucideIcon, string]> = {
  enlaces: [Link2, 'text-info'],
  contenido: [FileText, 'text-success'],
  error: [TriangleAlert, 'text-destructive'],
  estructura: [Network, 'text-warning-strong'],
  diseno: [Palette, 'text-muted-foreground'],
  otro: [ListTodo, 'text-muted-foreground']
};

export function TipoIcono({ tipo }: { tipo: TipoTarea }) {
  const [Icono, color] = TIPO[tipo] ?? TIPO.otro;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icono className={cn('size-4 shrink-0', color)} aria-hidden />
      <span>{TIPO_LABEL[tipo] ?? TIPO_LABEL.otro}</span>
    </span>
  );
}

/** Solo la alta llama la atención: roja y con la bandera rellena. */
export function Prioridad({ n }: { n: number }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', n === 1 ? 'font-medium text-destructive' : n === 3 && 'text-muted-foreground')}>
      <Flag className={cn('size-4 shrink-0', n === 1 && 'fill-current')} aria-hidden />
      {PRIORIDAD_LABEL[n] ?? PRIORIDAD_LABEL[2]}
    </span>
  );
}

export function BarraAvance({ avance }: { avance: Avance }) {
  const p = porcentaje(avance);
  if (!avance || p === null) {
    return (
      <span className="relative block text-right text-muted-foreground">
        <span aria-hidden>–</span>
        <span className="sr-only">Una sola acción</span>
      </span>
    );
  }
  return (
    <span role="img" aria-label={`Avance: ${p} %`} className="flex w-full items-center gap-2">
      <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full border border-input bg-secondary">
        <span className={cn('block h-full rounded-full', avance.hechos >= avance.total ? 'bg-success' : 'bg-brand')} style={{ width: `${Math.min(100, p)}%` }} />
      </span>
      <span className="min-w-11 shrink-0 text-right text-sm font-medium whitespace-nowrap tabular-nums">{p} %</span>
    </span>
  );
}
