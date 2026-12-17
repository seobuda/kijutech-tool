'use client';

// Google Ads · embudo por etapas — puesta en marcha de la recepción (ADS-17-STAGEUI, 17 dic 2026).
// Pasos con su estado (solo booleanos y fechas de StageView), dirección y cuerpo del webhook del workflow, y el secreto del
// cliente. El secreto solo se ve una vez, justo después de crearlo y solo para el admin que lo pidió: vive en la memoria de
// esta pantalla y desaparece al pulsar «Ya lo he guardado», al cambiar de modo o al recargar. Nunca se crea al abrir.
// Crear, rotar y revocar el secreto y borrar los eventos son de admin (el servidor lo vuelve a comprobar) y piden
// confirmación en la página.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import type { StageView } from '@/lib/ads/stages';
import { day } from '@/lib/ads/format';
import { connectionHref } from './ghl-view';
import { ConfirmInline } from './stages-panels';
import { STAGE_ENDPOINT_PATH, setupSteps, workflowBody, type SetupStep } from './stages-rules';

const MARK: Record<SetupStep['state'], { tone: 'success' | 'neutral' | 'danger'; text: string }> = {
  hecho: { tone: 'success', text: 'Hecho' },
  pendiente: { tone: 'neutral', text: 'Pendiente' },
  error: { tone: 'danger', text: 'Error' }
};

/** Pasos para recibir etapas reales. Sin valores: ni token, ni secreto, ni subcuenta. */
export function ConnectSteps({ clientId, view }: { clientId: string; view: StageView | null }) {
  const link: Record<string, { href: string; text: string } | undefined> = {
    conexion: { href: connectionHref(clientId), text: 'Ficha del cliente' },
    // La autorización está en la vista Seguimiento, que es la página del cliente sin `?vista=`.
    autorizado: { href: `/dashboard/ads/leads/${encodeURIComponent(clientId)}`, text: 'Leads y calidad' }
  };
  return (
    <ol className="list-decimal space-y-1 pl-5 text-sm">
      {setupSteps(view).map((s) => (
        <li key={s.id} data-setup-step={s.id}>
          {s.label}
          {s.detail ? ` (${s.detail})` : ''}.{' '}
          {view ? <Badge tone={MARK[s.state].tone}>{MARK[s.state].text}</Badge> : null}{' '}
          {link[s.id] && s.state !== 'hecho' && (
            <Link className="underline" href={link[s.id]!.href}>
              {link[s.id]!.text}
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}

export function ConnectPanel({
  clientId,
  view,
  isAdmin,
  pending,
  pipelineId,
  freshSecret,
  onRotate,
  onRevoke,
  onDeleteEvents,
  onDismissSecret,
  resetKey
}: {
  /** Cambia con el cliente, el modo y el embudo: cierra cualquier confirmación abierta. */
  resetKey?: string;
  clientId: string;
  view: StageView | null;
  isAdmin: boolean;
  pending: boolean;
  pipelineId: string | null;
  freshSecret: { secret: string; createdAt: string } | null;
  onRotate: () => void;
  onRevoke: () => void;
  onDeleteEvents: () => void;
  onDismissSecret: () => void;
}) {
  // La dirección completa solo en el navegador (en el servidor no se conoce el dominio público).
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const [copied, setCopied] = useState(false);
  const events = (view?.configs ?? []).reduce((s, c) => s + c.events, 0);
  const connected = !!view?.connection.connected;
  const k = resetKey ?? clientId;

  return (
    <div className="space-y-3 text-sm" data-stage-connect>
      <ConnectSteps clientId={clientId} view={view} />
      {!view && <p className="text-muted-foreground">Abre «Real» para ver el estado de este cliente.</p>}

      {view && (
        <div className="space-y-2 rounded-lg border px-3 py-2" data-stage-secret={view.secret.active ? 'activo' : 'sin'}>
          <p>
            Secreto del workflow:{' '}
            {view.secret.active ? (
              <>
                <Badge tone="success">Activo</Badge> <span className="text-muted-foreground">desde {day(view.secret.createdAt, { year: true })}</span>
              </>
            ) : (
              <Badge tone="neutral">Sin crear</Badge>
            )}
          </p>
          {freshSecret && (
            <div role="group" aria-label="Secreto nuevo" className="space-y-1.5 rounded-md border bg-warning-soft px-3 py-2 text-warning-strong" data-stage-fresh-secret>
              <p>Cópialo ahora en el workflow: no se vuelve a mostrar.</p>
              <input readOnly aria-label="Secreto nuevo" autoComplete="off" spellCheck={false} className="h-8 w-full rounded-md border bg-background px-2 font-mono text-xs text-foreground" value={freshSecret.secret} onFocus={(e) => e.currentTarget.select()} />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(freshSecret.secret).then(
                      () => setCopied(true),
                      () => setCopied(false)
                    );
                  }}
                >
                  {copied ? 'Copiado' : 'Copiar'}
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setCopied(false);
                    onDismissSecret();
                  }}
                >
                  Ya lo he guardado
                </Button>
              </div>
            </div>
          )}
          {isAdmin ? (
            <div className="flex flex-wrap items-center gap-2">
              <ConfirmInline
                key={`rotar|${k}`}
                label={view.secret.active ? 'Rotar secreto' : 'Crear secreto'}
                warning={view.secret.active ? 'El secreto de este cliente (todos sus embudos) deja de valer al momento.' : 'Secreto de este cliente: se muestra una sola vez.'}
                confirmText={view.secret.active ? 'Sí, rotar' : 'Sí, crear'}
                tone="default"
                pending={pending}
                disabled={!connected}
                onConfirm={onRotate}
              />
              {view.secret.active && <ConfirmInline key={`revocar|${k}`} label="Revocar" warning="Ningún workflow de este cliente podrá enviar." confirmText="Sí, revocar" pending={pending} onConfirm={onRevoke} />}
              {!connected && <span className="text-xs text-muted-foreground">Conecta antes GoHighLevel.</span>}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Crear, rotar o revocar el secreto: solo admin.</p>
          )}
        </div>
      )}

      <details>
        <summary className="cursor-pointer font-medium">Webhook del workflow en GoHighLevel</summary>
        <div className="mt-2 space-y-1.5">
          <p>
            <code className="break-all rounded bg-muted px-1 py-0.5 text-xs">POST {origin}{STAGE_ENDPOINT_PATH}</code>
          </p>
          <p>
            Cabeceras: <code className="rounded bg-muted px-1 text-xs">Content-Type: application/json</code> y{' '}
            <code className="rounded bg-muted px-1 text-xs">Authorization: Bearer &lt;secreto&gt;</code>.
          </p>
          <pre className="max-h-56 overflow-auto rounded-md border bg-muted/40 p-2 text-xs" aria-label="Cuerpo del webhook">
            {workflowBody(pipelineId)}
          </pre>
          <ul className="list-disc pl-4 text-xs text-muted-foreground">
            <li>Un disparador «cambio de etapa» por embudo. Sin más claves: si sobra una, se rechaza.</li>
            <li>La recepción está apagada en el servidor hasta que se active; sin ella, responde 404.</li>
            <li>Sin verificar: los nombres de los campos combinados de GoHighLevel.</li>
          </ul>
        </div>
      </details>

      {view && isAdmin && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">
            {events ? `${events} eventos guardados` : 'Sin eventos guardados'} · se conservan {view.retentionMonths} meses.
          </span>
          {events > 0 && <ConfirmInline key={`eventos|${k}`} label="Borrar eventos" warning="Borra los eventos de todos los embudos de este cliente; las configuraciones quedan." confirmText="Sí, borrar" pending={pending} onConfirm={onDeleteEvents} />}
        </div>
      )}
    </div>
  );
}
