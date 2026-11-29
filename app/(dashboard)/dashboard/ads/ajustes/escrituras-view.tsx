'use client';

// Google Ads · Ajustes → Escrituras (paquete C, solo admin). Todo apagado por defecto. Interruptor general, por capacidad
// (negativas con un clic y pausa de emergencia), límites, URL de control, personas que pueden aplicar negativas,
// credencial de la cuenta de servicio de ESCRITURA (solo se ve una pista enmascarada), interruptor por cuenta con la fecha
// en que se avisó al cliente, pausas de emergencia (con «Reanudar») y el registro de escrituras.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, PenLine, Play, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, Section } from '@/components/ui/page';
import { removeAdsWriteCredentialsAction, resumeAdsPauseAction, saveAdsWriteCredentialsAction, saveAdsWriteSettingsAction, setAdsAccountWritesAction } from '@/lib/ads/write-actions';
import type { WritesAdminView } from '@/lib/ads/writes';
import { when } from '@/lib/ads/format';

type Msg = { ok: boolean; text: string } | null;
const fmtWhen = (iso: string) => when(iso);
const PAUSE_LABEL: Record<string, string> = { activa: 'pausada ahora', reanudada: 'reanudada', no_reanudada: 'cerrada sin reanudar', anulada: 'reactivada por una persona', caducada: 'caducada (7 días)' };

function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

export function EscriturasView({ view, simulated }: { view: WritesAdminView; simulated: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const s = view.settings;
  const [key, setKey] = useState('');
  const [limits, setLimits] = useState({ maxNegativesPerClick: String(s.maxNegativesPerClick), maxPausesPerDay: String(s.maxPausesPerDay), controlUrl: s.controlUrl });
  const [writers, setWriters] = useState<number[]>(s.writerUserIds);
  const [dates, setDates] = useState<Record<string, string>>(Object.fromEntries(view.accounts.map((a) => [a.id, a.clientNotifiedOn ?? ''])));
  // U30 (tanda 6): lo escrito solo se vacía cuando el servidor confirma que se guardó (`onOk`); si falla, se queda.
  const act = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>, okText: string, onOk?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: ('message' in r && r.message) || okText } : { ok: false, text: r.error });
      if (r.ok) {
        onOk?.();
        router.refresh();
      }
    });
  const toggle = (field: 'writesEnabled' | 'negativesEnabled' | 'pauseEnabled', value: boolean, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    act(() => saveAdsWriteSettingsAction({ [field]: value }), value ? 'Encendido.' : 'Apagado.');
  };
  const active = view.pauses.filter((p) => p.status === 'activa');
  return (
    <Section
      title="Escrituras en Google Ads"
      description="Lo único que la herramienta puede cambiar en cuentas reales, aprobado por Enric el 29 nov: negativas aprobadas con un clic (en listas «[Kijutech] Negativas») y la pausa de emergencia por página caída. Todo apagado por defecto. Va con otra cuenta de servicio, distinta de la de lectura."
    >
      <div className="space-y-5 text-sm">
        {active.length > 0 && !s.writesEnabled && (
          <p className="rounded-lg border bg-warning-soft px-3 py-2 text-warning-strong">
            Hay {active.length} campaña{active.length === 1 ? '' : 's'} pausada{active.length === 1 ? '' : 's'} por la herramienta y las escrituras están apagadas: no se reanudarán solas. Reanúdalas abajo o en Google Ads.
          </p>
        )}
        <div className="space-y-2">
          <p className="font-medium">1. Credencial de escritura</p>
          {simulated ? (
            <p className="text-muted-foreground">Modo simulado: no hace falta (nunca sale a internet).</p>
          ) : s.hasWriteCredentials ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="success">guardada</Badge> <span className="text-muted-foreground">{s.writeCredentialsHint}</span>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => window.confirm('¿Quitar la credencial de escritura? Se apagan las escrituras.') && act(() => removeAdsWriteCredentialsAction(), 'Credencial quitada.')}>
                Quitar
              </Button>
            </div>
          ) : (
            <p className="text-muted-foreground">Sin credencial: crea una segunda cuenta de servicio en el proyecto de Google Cloud, dale rol «Estándar» en la MCC (o solo en las cuentas que vayan a escribir) y pega aquí su clave JSON.</p>
          )}
          {!simulated && (
            <div className="flex flex-wrap gap-2">
              <textarea className="h-16 w-full max-w-xl rounded-md border bg-background p-2 font-mono text-xs" placeholder="Clave JSON de la cuenta de servicio de ESCRITURA" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Clave de escritura" />
              <Button size="sm" disabled={pending || !key.trim()} onClick={() => act(() => saveAdsWriteCredentialsAction(key), 'Credencial guardada.', () => setKey(''))}>
                Guardar clave
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <p className="font-medium">2. Interruptores</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={s.writesEnabled ? 'success' : 'neutral'}>Escrituras {s.writesEnabled ? 'ACTIVADAS' : 'apagadas'}</Badge>
            <Button size="sm" variant={s.writesEnabled ? 'outline' : 'default'} disabled={pending} onClick={() => toggle('writesEnabled', !s.writesEnabled, s.writesEnabled ? '¿Apagar todas las escrituras? Lo ya pausado sigue pausado (puedes reanudarlo abajo).' : '¿Activar las escrituras en Google Ads? Solo harán algo en las capacidades y cuentas que enciendas.')}>
              {s.writesEnabled ? 'Apagar todo' : 'Activar escrituras'}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={s.negativesEnabled ? 'success' : 'neutral'}>Negativas con un clic: {s.negativesEnabled ? 'sí' : 'no'}</Badge>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => toggle('negativesEnabled', !s.negativesEnabled)}>
              {s.negativesEnabled ? 'Apagar' : 'Encender'}
            </Button>
            <Badge tone={s.pauseEnabled ? 'success' : 'neutral'}>Pausa de emergencia: {s.pauseEnabled ? 'sí' : 'no'}</Badge>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => toggle('pauseEnabled', !s.pauseEnabled, s.pauseEnabled ? undefined : 'La pausa de emergencia pausa sola una campaña cuando TODAS sus páginas están caídas (confirmado varias veces) y la reanuda cuando vuelven. ¿Encenderla?')}>
              {s.pauseEnabled ? 'Apagar' : 'Encender'}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="font-medium">3. Límites</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Negativas por clic (1-500)</span>
              <Input className="h-8 w-24" inputMode="numeric" value={limits.maxNegativesPerClick} onChange={(e) => setLimits({ ...limits, maxNegativesPerClick: e.target.value })} />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">Campañas pausadas al día (0-10)</span>
              <Input className="h-8 w-24" inputMode="numeric" value={limits.maxPausesPerDay} onChange={(e) => setLimits({ ...limits, maxPausesPerDay: e.target.value })} />
            </label>
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">URL de control (siempre responde)</span>
              <Input className="h-8 w-64" value={limits.controlUrl} onChange={(e) => setLimits({ ...limits, controlUrl: e.target.value })} />
            </label>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => saveAdsWriteSettingsAction({ maxNegativesPerClick: Number(limits.maxNegativesPerClick), maxPausesPerDay: Number(limits.maxPausesPerDay), controlUrl: limits.controlUrl }), 'Límites guardados.')}>
              Guardar límites
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="font-medium">4. Quién puede aplicar negativas</p>
          <p className="text-xs text-muted-foreground">Además del permiso de edición. Solo estas personas ven el botón «Aplicar en Google Ads».</p>
          <div className="flex flex-wrap gap-3">
            {view.users.map((u) => (
              <label key={u.id} className="flex items-center gap-1.5">
                <input type="checkbox" checked={writers.includes(u.id)} onChange={(e) => setWriters(e.target.checked ? [...writers, u.id] : writers.filter((x) => x !== u.id))} />
                {u.name}
              </label>
            ))}
          </div>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => saveAdsWriteSettingsAction({ writerUserIds: writers }), 'Personas guardadas.')}>
            Guardar personas
          </Button>
        </div>

        <div className="space-y-2">
          <p className="font-medium">5. Cuentas en las que se puede escribir</p>
          <p className="text-xs text-muted-foreground">Antes de encender una cuenta, avisa al cliente de que existen las negativas con un clic y la pausa por página caída, y apunta la fecha.</p>
          {view.accounts.length ? (
            <ul className="divide-y rounded-lg border">
              {view.accounts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <span>
                    {a.name} <span className="text-xs text-muted-foreground">{a.customerIdLabel}</span> <Badge tone={a.enabled ? 'success' : 'neutral'}>{a.enabled ? 'escritura encendida' : 'apagada'}</Badge>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Input className="h-8 w-36" type="date" aria-label={`Cliente avisado (${a.name})`} value={dates[a.id] ?? ''} onChange={(e) => setDates({ ...dates, [a.id]: e.target.value })} />
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => setAdsAccountWritesAction(a.id, !a.enabled, dates[a.id] || null), a.enabled ? 'Cuenta apagada.' : 'Cuenta encendida.')}>
                      {a.enabled ? 'Apagar' : 'Encender'}
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No hay cuentas seguidas todavía.</p>
          )}
        </div>

        <div className="space-y-2">
          <p className="font-medium">Pausas de emergencia (30 días)</p>
          {view.pauses.length ? (
            <ul className="divide-y rounded-lg border">
              {view.pauses.map((p) => (
                <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2">
                  <span>
                    {p.accountName}: «{p.campaign}» <span className="text-xs text-muted-foreground">· {fmtWhen(p.pausedAt)}</span> <Badge tone={p.status === 'activa' ? 'warning' : 'neutral'}>{PAUSE_LABEL[p.status] ?? p.status}</Badge>
                    <span className="block text-xs text-muted-foreground">{p.urls.slice(0, 3).join(' · ')}{p.reason ? ` · ${p.reason}` : ''}</span>
                  </span>
                  {p.status === 'activa' && (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => window.confirm('¿Reanudar esta campaña ahora? Si la página sigue caída, gastará sin poder convertir.') && act(() => resumeAdsPauseAction(p.id), 'Reanudada.')}>
                      <Play aria-hidden /> Reanudar
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Ninguna pausa de emergencia en 30 días.</p>
          )}
        </div>

        <div className="space-y-2">
          <p className="flex items-center gap-1.5 font-medium">
            <PenLine className="size-4" aria-hidden /> Registro de escrituras
          </p>
          {view.writes.length ? (
            <ul className="divide-y rounded-lg border text-xs">
              {view.writes.map((w) => (
                <li key={w.id} className="px-4 py-2">
                  <span className="font-medium">{w.summary}</span> · {fmtWhen(w.createdAt)} · {w.status}
                  {w.simulated ? ' (simulada)' : ''}
                  {w.undoneAt ? ` · deshecha ${fmtWhen(w.undoneAt)}` : ''}
                  <span className="block text-muted-foreground">{w.approval}{w.error ? ` · ${w.error}` : ''}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">La herramienta todavía no ha escrito nada en Google Ads.</p>
          )}
        </div>
        <Flash msg={msg} />
      </div>
    </Section>
  );
}
