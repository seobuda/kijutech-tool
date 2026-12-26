// Resumen → la estrategia del cliente en dos líneas: qué buscamos, a qué apostamos y por dónde va. Presentación pura.
import Link from 'next/link';
import { Chip, boton } from '@/components/ui/piezas';
import type { StrategyState } from '@/lib/seo/cartera/rules';
import type { ActiveStrategy } from '@/lib/seo/estrategia/contrato';

export function EstrategiaResumen({ base, estado, activa, fallo }: { base: string; estado: StrategyState | null; activa: ActiveStrategy | null; fallo: boolean }) {
  const apuestas = (activa?.bets ?? []).filter((b) => b.status === 'activa');
  const porDecidir = estado?.key === 'por_decidir' || estado?.key === 'cambio';
  return (
    <section aria-labelledby="estrategia-t" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
      <div className="min-w-0 space-y-1">
        <h2 id="estrategia-t" className="flex flex-wrap items-center gap-2 text-sm font-semibold">Estrategia{estado && !fallo && <Chip tono={estado.tone === 'bien' ? 'neutro' : estado.tone}>{estado.label}</Chip>}{estado?.note && !fallo && <span className="font-normal text-muted-foreground">{estado.note}</span>}</h2>
        {fallo ? <p className="text-sm text-muted-foreground">No se pudo cargar</p> : activa ? (
          <>
            {activa.doc.goal && <p className="font-medium text-pretty [overflow-wrap:anywhere]">{activa.doc.goal.title}</p>}
            {apuestas.length > 0 && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{apuestas.map((b) => `${b.title} (${b.answers.done.doneItems} de ${b.answers.done.items})`).join(' · ')}</p>}
          </>
        ) : null}
      </div>
      <Link href={`${base}/estrategia${estado?.key === 'por_decidir' ? '?ver=propuesta' : ''}`} className={boton('borde')}>{porDecidir ? 'Ver la propuesta' : activa || (estado && estado.key !== 'sin') ? 'Ver la estrategia' : 'Ir a Estrategia'}</Link>
    </section>
  );
}
