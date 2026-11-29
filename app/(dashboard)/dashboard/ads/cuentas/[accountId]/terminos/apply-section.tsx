'use client';

// Google Ads · «Aplicar en Google Ads» (paquete C, decisión 9): las negativas aprobadas de esta cuenta, con un clic, en
// la lista «[Kijutech] Negativas» de cada campaña, y «Deshacer» de cada aplicación. Todas las barreras (aprobación,
// una sola cuenta, términos protegidos, interruptores) se comprueban en el servidor; aquí solo se explica y se confirma.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, Send, TriangleAlert, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Section } from '@/components/ui/page';
import { applyAdsNegativesAction, undoAdsNegativesAction } from '@/lib/ads/write-actions';
import type { AccountWriteView } from '@/lib/ads/writes';
import { when } from '@/lib/ads/format';

type Msg = { ok: boolean; text: string } | null;
const fmtWhen = (iso: string) => when(iso);
const STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'info' }> = {
  aplicada: { label: 'aplicada', tone: 'success' },
  simulada: { label: 'simulada', tone: 'info' },
  enviando: { label: 'enviando…', tone: 'warning' },
  fallida: { label: 'Google no la aceptó (nada cambió)', tone: 'neutral' },
  incierta: { label: 'incierta: compruébala en la cuenta', tone: 'warning' }
};

export function ApplySection({ write, approvedIds, manualOnly = 0, canEdit, breakdown = [] }: { write: AccountWriteView; approvedIds: string[]; manualOnly?: number; canEdit: boolean; breakdown?: { campaign: string; count: number; texts: string[] }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  // Lote 6A (U13): la confirmación de «Aplicar» enseña campaña por campaña lo que se va a escribir.
  const [confirming, setConfirming] = useState(false);
  const act = (fn: () => Promise<{ ok: true; message: string } | { ok: false; error: string }>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  const n = approvedIds.length;
  return (
    <Section title="Aplicar en Google Ads" description="Las negativas aprobadas, con un clic, en una lista «[Kijutech] Negativas» de cada campaña (solo campañas de Búsqueda). Antes de escribir se comprueba otra vez que ninguna toca un término protegido, una marca o una palabra clave activa; si una choca, no se aplica ninguna.">
      <div className="space-y-3 text-sm">
        {canEdit && write.canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={pending || !n || n > write.settings.maxNegativesPerClick || confirming} onClick={() => setConfirming(true)}>
              <Send aria-hidden /> Aplicar {n} aprobada{n === 1 ? '' : 's'} en Google Ads…
            </Button>
            {!n && <span className="text-muted-foreground">Nada aprobado pendiente de aplicar.</span>}
            {n > write.settings.maxNegativesPerClick && <span className="text-warning-strong">Son más de {write.settings.maxNegativesPerClick}: pega el resto a mano o pide subir el tope.</span>}
          </div>
        ) : (
          <p className="text-muted-foreground">Aplicar con un clic no está disponible{write.reason ? `: ${write.reason}` : ''}. Usa la lista para pegar de abajo.</p>
        )}
        {confirming && n > 0 && (
          <div role="group" aria-label="Confirmar la aplicación" className="space-y-2 rounded-lg border bg-warning-soft p-3">
            <p className="font-medium">
              Se van a escribir {n} negativa{n === 1 ? '' : 's'} en Google Ads, campaña por campaña:
            </p>
            <ul className="space-y-1">
              {breakdown.map((b) => (
                <li key={b.campaign}>
                  <strong>{b.campaign}</strong>: {b.count} · <span className="text-muted-foreground">{b.texts.join(' · ')}{b.count > b.texts.length ? ` · y ${b.count - b.texts.length} más` : ''}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Antes de escribir se comprueba otra vez que ninguna toca un término protegido, una marca o una palabra clave activa. Se puede deshacer después.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={pending}
                onClick={() => {
                  setConfirming(false);
                  act(() => applyAdsNegativesAction(approvedIds));
                }}
              >
                <Send aria-hidden /> Sí, aplicar {n}
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirming(false)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}
        {manualOnly > 0 && (
          <p className="text-muted-foreground">
            {manualOnly} aprobada{manualOnly === 1 ? '' : 's'} de las que se revisan con calma (frases que a veces venden, términos de poco gasto o fragmentos) no se aplica{manualOnly === 1 ? '' : 'n'} con un clic: pégala{manualOnly === 1 ? '' : 's'} a mano desde la lista de abajo.
          </p>
        )}
        {msg && (
          <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-success' : 'flex items-start gap-1.5 text-destructive'}>
            {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
            <span>{msg.text}</span>
          </p>
        )}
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
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm('¿Deshacer? Se quitan de Google Ads exactamente las negativas que puso esta aplicación (las que sigan ahí) y no se volverán a proponer en 90 días.')) act(() => undoAdsNegativesAction(w.id));
                      }}
                    >
                      <Undo2 aria-hidden /> Deshacer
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
