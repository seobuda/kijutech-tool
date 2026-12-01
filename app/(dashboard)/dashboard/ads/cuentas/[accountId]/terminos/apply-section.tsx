'use client';

// Google Ads · «Aplicar en Google Ads» (paquete C, decisión 9): las negativas aprobadas de esta cuenta, en la lista
// «[Kijutech] Negativas» de cada campaña, y «Deshacer» de cada aplicación. Desde el 30 nov 2026 en dos pasos: «Aplicar…»
// prepara el plan en el servidor (todas las barreras: aprobación, una sola cuenta, términos protegidos, interruptores) y
// lo enseña; «Confirmar» lo vuelve a comprobar y escribe exactamente eso. Nada se escribe sin la confirmación.
import { Send, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { prepareAdsNegativesAction, prepareAdsUndoAction } from '@/lib/ads/write-actions';
import type { AccountWriteView } from '@/lib/ads/writes';
import { when } from '@/lib/ads/format';
import { PlanBox, PlanFlash, useWritePlan } from '../../../write-plan';

const fmtWhen = (iso: string) => when(iso);
const STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'info' }> = {
  aplicada: { label: 'aplicada', tone: 'success' },
  simulada: { label: 'simulada', tone: 'info' },
  enviando: { label: 'enviando…', tone: 'warning' },
  fallida: { label: 'Google no la aceptó (nada cambió)', tone: 'neutral' },
  incierta: { label: 'incierta: compruébala en la cuenta', tone: 'warning' }
};

export function ApplySection({ write, approvedIds, manualOnly = 0, canEdit }: { write: AccountWriteView; approvedIds: string[]; manualOnly?: number; canEdit: boolean; breakdown?: { campaign: string; count: number; texts: string[] }[] }) {
  const { pending, plan, msg, prepare, confirm, cancel } = useWritePlan();
  const n = approvedIds.length;
  return (
    <Section title="Aplicar en Google Ads" description="Las negativas aprobadas, en una lista «[Kijutech] Negativas» de cada campaña (solo campañas de Búsqueda). Primero se prepara el cambio y lo ves entero; solo se escribe cuando confirmas. Antes de escribir se comprueba otra vez que ninguna toca un término protegido, una marca o una palabra clave activa; si una choca, no se aplica ninguna.">
      <div className="space-y-3 text-sm">
        {canEdit && write.canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={pending || !n || n > write.settings.maxNegativesPerClick || Boolean(plan)} onClick={() => prepare(() => prepareAdsNegativesAction(approvedIds))}>
              <Send aria-hidden /> Preparar {n} aprobada{n === 1 ? '' : 's'} para Google Ads…
            </Button>
            {!n && <span className="text-muted-foreground">Nada aprobado pendiente de aplicar.</span>}
            {n > write.settings.maxNegativesPerClick && <span className="text-warning-strong">Son más de {write.settings.maxNegativesPerClick}: pega el resto a mano o pide subir el tope.</span>}
          </div>
        ) : (
          <p className="text-muted-foreground">Aplicar desde aquí no está disponible{write.reason ? `: ${write.reason}` : ''}. Usa la lista para pegar de abajo.</p>
        )}
        {plan && <PlanBox plan={plan} pending={pending} onConfirm={confirm} onCancel={cancel} />}
        {manualOnly > 0 && (
          <p className="text-muted-foreground">
            {manualOnly} aprobada{manualOnly === 1 ? '' : 's'} de las que se revisan con calma (frases que a veces venden, términos de poco gasto o fragmentos) no se aplica{manualOnly === 1 ? '' : 'n'} desde aquí: pégala{manualOnly === 1 ? '' : 's'} a mano desde la lista de abajo.
          </p>
        )}
        <PlanFlash msg={msg} />
        {write.writes.length > 0 && (
          <div className="space-y-1">
            <p className="font-medium">Lo que ha escrito la herramienta en esta cuenta</p>
            <ul className="divide-y rounded-lg border">
              {write.writes.map((w) => (
                <li key={w.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2">
                  <span>
                    {w.origin === 'deshacer' ? 'Deshacer: ' : ''}
                    {w.summary} <span className="text-xs text-muted-foreground">· {fmtWhen(w.createdAt)}{w.requestedBy ? ` · ${w.requestedBy}` : ''}</span>{' '}
                    <Badge tone={STATUS[w.status]?.tone ?? 'neutral'}>{STATUS[w.status]?.label ?? w.status}</Badge>
                    {w.undoneAt && <Badge tone="neutral">deshecha {fmtWhen(w.undoneAt)}</Badge>}
                    {w.error && <span className="block text-xs text-muted-foreground">{w.error}</span>}
                  </span>
                  {canEdit && write.canWrite && w.canUndo && (
                    <Button size="sm" variant="outline" disabled={pending || Boolean(plan)} onClick={() => prepare(() => prepareAdsUndoAction(w.id))}>
                      <Undo2 aria-hidden /> Deshacer…
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Section>
  );
}
