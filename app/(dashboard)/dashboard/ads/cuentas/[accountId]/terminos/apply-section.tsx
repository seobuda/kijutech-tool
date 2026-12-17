'use client';

// Google Ads · «Aplicar en Google Ads» (paquete C, decisión 9): las negativas aprobadas de esta cuenta, en la lista
// «[Kijutech] Negativas» de cada campaña, y «Deshacer» de cada aplicación. Desde el 30 nov 2026 en dos pasos: «Preparar…»
// prepara el plan en el servidor (todas las barreras: aprobación, una sola cuenta, términos protegidos, interruptores) y
// lo enseña; «Confirmar» lo vuelve a comprobar y escribe exactamente eso. Nada se escribe sin la confirmación.
// ADS-17-TERMINOS (17 dic 2026): el motivo si falta permiso se dice arriba del bloque; el lector no recibe instrucciones de
// editar; desglose por campaña antes de preparar; historial de altura acotada. En una cuenta simulada no se invita a pegar.
// Corrección ADS-17: sin nada por aplicar ni a mano, el bloque es una línea; el historial va plegado en ambos casos.
import { Send, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { prepareAdsNegativesAction, prepareAdsUndoAction } from '@/lib/ads/write-actions';
import type { AccountWriteView } from '@/lib/ads/writes';
import { when } from '@/lib/ads/format';
import { PlanBox, PlanFlash, useWritePlan } from '../../../write-plan';

const fmtWhen = (iso: string) => when(iso);
const plural = (n: number, one = '', many = 's') => (n === 1 ? one : many);
const STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'info' }> = {
  aplicada: { label: 'aplicada', tone: 'success' },
  simulada: { label: 'simulada', tone: 'info' },
  enviando: { label: 'enviando…', tone: 'warning' },
  fallida: { label: 'Google no la aceptó (nada cambió)', tone: 'neutral' },
  incierta: { label: 'incierta: compruébala en la cuenta', tone: 'warning' }
};

export function ApplySection({
  write,
  approvedIds,
  manualOnly = 0,
  canEdit,
  breakdown = [],
  simulated = false
}: {
  write: AccountWriteView;
  approvedIds: string[];
  manualOnly?: number;
  canEdit: boolean;
  breakdown?: { campaign: string; count: number; texts: string[] }[];
  simulated?: boolean;
}) {
  const { pending, plan, msg, prepare, confirm, cancel } = useWritePlan();
  const n = approvedIds.length;
  const max = write.settings.maxNegativesPerClick;
  const can = canEdit && write.canWrite;
  // ADS-17: sin nada por aplicar ni a mano, una línea; el historial de escrituras, plegado (sigue con su «Deshacer…»).
  if (!n && !manualOnly && !plan)
    return (
      <section aria-labelledby="aplicar-titulo" className="space-y-1 rounded-xl border bg-card px-5 py-2.5 text-sm shadow-xs">
        <p>
          <strong id="aplicar-titulo">Aplicar en Google Ads</strong>{' '}
          <span className="text-muted-foreground">· {!canEdit ? 'solo lectura' : !write.canWrite ? `no disponible${write.reason ? `: ${write.reason}` : ''}` : 'nada aprobado por aplicar'}</span>
        </p>
        {write.writes.length > 0 && (
          <details>
            <summary className="cursor-pointer text-muted-foreground">Lo que ha escrito la herramienta ({write.writes.length})</summary>
            <WriteHistory write={write} can={can} pending={pending} busy={Boolean(plan)} onUndo={(id) => prepare(() => prepareAdsUndoAction(id))} />
          </details>
        )}
        <PlanFlash msg={msg} />
      </section>
    );
  return (
    <Section
      title="Aplicar en Google Ads"
      summary={`${n} por aplicar${manualOnly ? ` · ${manualOnly} a mano` : ''}`}
      description="Las negativas aprobadas, en una lista «[Kijutech] Negativas» de cada campaña de Búsqueda. Primero se prepara el cambio y lo ves entero; solo se escribe al confirmar. Antes se comprueba otra vez que ninguna toca un término protegido, una marca o una palabra clave activa: si una choca, no se aplica ninguna."
    >
      <div className="space-y-3 text-sm">
        {!canEdit ? (
          <p className="text-muted-foreground">Solo lectura: tu rol no puede aplicar cambios.</p>
        ) : !write.canWrite ? (
          <p className="text-muted-foreground">
            No disponible{write.reason ? `: ${write.reason}` : ''}.
            {!simulated && (
              <>
                {' '}
                Usa la{' '}
                <a href="#pegar" className="underline underline-offset-2 hover:text-foreground">
                  lista para pegar
                </a>
                .
              </>
            )}
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={pending || !n || n > max || Boolean(plan)} onClick={() => prepare(() => prepareAdsNegativesAction(approvedIds))}>
              <Send aria-hidden /> Preparar {n} aprobada{plural(n)} para Google Ads…
            </Button>
            {!n && <span className="text-muted-foreground">Nada aprobado pendiente de aplicar.</span>}
            {n > max && <span className="text-warning-strong">Son más de {max}: {simulated ? 'pide subir el tope.' : 'pega el resto a mano o pide subir el tope.'}</span>}
          </div>
        )}
        {can && n > 0 && !plan && breakdown.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Por campaña: {breakdown.map((c) => `${c.campaign} (${c.count})`).join(' · ')}
          </p>
        )}
        {plan && <PlanBox plan={plan} pending={pending} onConfirm={confirm} onCancel={cancel} />}
        {manualOnly > 0 && (
          <p className="text-muted-foreground">
            {manualOnly} aprobada{plural(manualOnly)} con calma (frases que a veces venden, poco gasto o fragmentos) no se aplica{plural(manualOnly, '', 'n')} desde aquí
            {canEdit && !simulated ? ': pégala' + plural(manualOnly) + ' desde la lista para pegar.' : '.'}
          </p>
        )}
        <PlanFlash msg={msg} />
        {write.writes.length > 0 && (
          <details>
            <summary className="cursor-pointer text-muted-foreground">Lo que ha escrito la herramienta ({write.writes.length})</summary>
            <WriteHistory write={write} can={can} pending={pending} busy={Boolean(plan)} onUndo={(id) => prepare(() => prepareAdsUndoAction(id))} />
          </details>
        )}
      </div>
    </Section>
  );
}

/** Historial de escrituras de la cuenta, de altura acotada, con «Deshacer…» (prepara; no escribe sin confirmar). */
function WriteHistory({ write, can, pending, busy, onUndo }: { write: AccountWriteView; can: boolean; pending: boolean; busy: boolean; onUndo: (id: string) => void }) {
  return (
    <ul className="mt-1 max-h-64 divide-y overflow-y-auto rounded-lg border">
      {write.writes.map((w) => (
        <li key={w.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2">
          <span className="min-w-0">
            {w.origin === 'deshacer' ? 'Deshacer: ' : ''}
            {w.summary} <span className="text-xs text-muted-foreground">· {fmtWhen(w.createdAt)}{w.requestedBy ? ` · ${w.requestedBy}` : ''}</span>{' '}
            <Badge tone={STATUS[w.status]?.tone ?? 'neutral'}>{STATUS[w.status]?.label ?? w.status}</Badge>
            {w.undoneAt && <Badge tone="neutral">deshecha {fmtWhen(w.undoneAt)}</Badge>}
            {w.error && <span className="block text-xs text-muted-foreground">{w.error}</span>}
          </span>
          {can && w.canUndo && (
            <Button size="sm" variant="outline" disabled={pending || busy} onClick={() => onUndo(w.id)}>
              <Undo2 aria-hidden /> Deshacer…
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
