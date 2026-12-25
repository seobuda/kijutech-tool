'use client';

// Ajustes del paso 2 de Google Ads (solo admin): avisos (modo sombra o encendidos), horario y días, tope de
// interrupciones al día, umbrales de partida de las reglas y «Evaluar ahora». Cada bloque guarda por separado y dice qué
// ha pasado. Los avisos salen solo por la cola de avisos del núcleo (al dueño) y nunca en modo simulado.
import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BellRing, CircleCheck, RefreshCw, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { evaluateAdsNowAction, previewAdsAlertsSwitchOnAction, saveAdsAlertSettingsAction } from '@/lib/ads/actions';
import type { SwitchOnPreview } from '@/lib/ads/encender';
import { DEFAULT_THRESHOLDS, THRESHOLD_LIMITS, type Thresholds } from '@/lib/ads/thresholds';
import { thresholdFamilies } from '@/lib/ads/threshold-families';
import type { PublicAdsSettings } from '@/lib/ads/settings';

type Msg = { ok: boolean; text: string } | null;
function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

const DAYS = [
  { n: 1, label: 'L' },
  { n: 2, label: 'M' },
  { n: 3, label: 'X' },
  { n: 4, label: 'J' },
  { n: 5, label: 'V' },
  { n: 6, label: 'S' },
  { n: 7, label: 'D' }
];

export function AlertasView({ settings }: { settings: PublicAdsSettings }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [alertMsg, setAlertMsg] = useState<Msg>(null);
  const [thrMsg, setThrMsg] = useState<Msg>(null);
  const [evalMsg, setEvalMsg] = useState<Msg>(null);
  // Huecos 2 y 3 (Fable): encender pasa por la vista previa. Al pulsar, se pide el resumen y se confirma aquí.
  const [confirm, setConfirm] = useState<SwitchOnPreview | null>(null);
  const [loadingConfirm, setLoadingConfirm] = useState(false);
  const [hours, setHours] = useState(settings.alertHours);
  const [days, setDays] = useState<number[]>(settings.alertDays.split(',').map(Number).filter(Boolean));
  const [max, setMax] = useState(String(settings.maxInterruptionsPerDay));
  const [thr, setThr] = useState<Record<string, string>>(Object.fromEntries(Object.entries(settings.thresholds).map(([k, v]) => [k, String(v)])));
  const isSim = settings.authMode === 'sim';
  const connected = settings.authMode !== 'none';
  // U29 (tanda 6): umbrales por familia, plegables, con los cambiados (frente a los de partida) y los sin guardar marcados.
  const families = useMemo(() => thresholdFamilies(), []);
  const parse = (v: string | undefined) => Number(String(v ?? '').replace(',', '.'));
  const isChanged = (k: keyof Thresholds) => parse(thr[k]) !== DEFAULT_THRESHOLDS[k];
  const isUnsaved = (k: keyof Thresholds) => parse(thr[k]) !== settings.thresholds[k];
  const changedTotal = (Object.keys(THRESHOLD_LIMITS) as (keyof Thresholds)[]).filter(isChanged).length;
  const savedDays = settings.alertDays.split(',').map(Number).filter(Boolean);
  const dirty =
    (Object.keys(THRESHOLD_LIMITS) as (keyof Thresholds)[]).some(isUnsaved) ||
    hours !== settings.alertHours ||
    max !== String(settings.maxInterruptionsPerDay) ||
    [...days].sort().join(',') !== [...savedDays].sort().join(',');
  // Aviso del navegador al salir con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const run = (fn: () => Promise<void>) =>
    start(async () => {
      await fn();
      router.refresh();
    });

  const saveAlerts = (enabled?: boolean) =>
    run(async () => {
      const r = await saveAdsAlertSettingsAction({ ...(enabled !== undefined ? { alertsEnabled: enabled } : {}), alertHours: hours, alertDays: days, maxInterruptionsPerDay: Number(max) });
      if (r.ok) setConfirm(null);
      setAlertMsg(r.ok ? { ok: true, text: enabled === true ? 'Avisos encendidos: solo sale lo nuevo desde ahora (lo acumulado sigue en Hoy y el dueño ha recibido el resumen). Las interrupciones salen según «Avisos y tareas», en horario laboral y con el tope del día.' : enabled === false ? 'Avisos apagados: vuelve el modo sombra (se guardan y se ven en Hoy, sin enviar).' : 'Horario, días y tope guardados.' } : { ok: false, text: r.error });
    });
  const askSwitchOn = async () => {
    setLoadingConfirm(true);
    setAlertMsg(null);
    const r = await previewAdsAlertsSwitchOnAction();
    setLoadingConfirm(false);
    if (r.ok) setConfirm(r.preview);
    else setAlertMsg({ ok: false, text: r.error });
  };
  const saveThresholds = (reset = false) =>
    run(async () => {
      const values = reset ? DEFAULT_THRESHOLDS : Object.fromEntries(Object.entries(thr).map(([k, v]) => [k, Number(String(v).replace(',', '.'))]));
      const r = await saveAdsAlertSettingsAction({ thresholds: values as Partial<Thresholds> });
      if (r.ok && reset) setThr(Object.fromEntries(Object.entries(DEFAULT_THRESHOLDS).map(([k, v]) => [k, String(v)])));
      setThrMsg(r.ok ? { ok: true, text: reset ? 'Umbrales vueltos a los de partida. Se aplican en la próxima evaluación.' : 'Umbrales guardados. Se aplican en la próxima evaluación (o pulsa «Evaluar ahora»).' } : { ok: false, text: r.error });
    });
  const evaluate = () =>
    run(async () => {
      const r = await evaluateAdsNowAction();
      setEvalMsg(r.ok ? { ok: true, text: `Evaluadas ${r.accounts} cuentas: ${r.opened} hallazgos nuevos y ${r.resolved} resueltos. Míralos en Google Ads → Hoy.` } : { ok: false, text: r.error });
    });

  return (
    <div id="avisos" className="space-y-6">
      <Section
        title="Avisos"
        description="Por defecto en modo sombra: los hallazgos se guardan y se ven en Hoy, pero no se envía nada. Encendidos, sale solo lo nuevo desde ese momento, a quien toque según «Avisos y tareas» (sin reparto guardado, los hechos al dueño por Telegram y los estadísticos solo en Hoy), solo en horario laboral y con un tope al día (lo demás va junto en un mensaje), y por la mañana un parte con 5 decisiones y 3 «para que lo sepas»."
        actions={<BellRing className="size-4 text-muted-foreground" aria-hidden />}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Switch aria-label="Encender los avisos" checked={settings.alertsEnabled} disabled={pending || isSim || !connected} onCheckedChange={(v) => (v ? void askSwitchOn() : saveAlerts(false))} />
            <span className="text-sm">{settings.alertsEnabled ? 'Avisos encendidos' : 'Modo sombra (no se envía nada)'}</span>
            {isSim && <span className="text-xs text-muted-foreground">En modo simulado no se encienden: las cuentas son inventadas.</span>}
            {!connected && <span className="text-xs text-muted-foreground">Conecta antes Google Ads.</span>}
            {loadingConfirm && <span className="text-xs text-muted-foreground">Preparando el resumen…</span>}
          </div>
          {confirm && !settings.alertsEnabled && <SwitchOnConfirm p={confirm} pending={pending} onCancel={() => setConfirm(null)} onConfirm={() => saveAlerts(true)} />}
          {!settings.alertsEnabled && (
            <p className="text-xs text-muted-foreground">
              Antes de encenderlos, mira la{' '}
              <Link className="underline" href="/dashboard/ads/ajustes/previa">
                Vista previa de los avisos
              </Link>{' '}
              (qué le llegaría a cada persona) y el{' '}
              <Link className="underline" href="/dashboard/ads/ajustes/dia-cero">
                Día de la cuenta real
              </Link>
              .
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm">
              Horario *
              <Input value={hours} onChange={(e) => setHours(e.target.value)} placeholder="09:00-19:00" />
              <span className="text-xs text-muted-foreground">Hora de Madrid. Lo de fuera de horario sale al abrir el siguiente día laborable si sigue abierto.</span>
            </label>
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend>Días *</legend>
              <div className="flex gap-1">
                {DAYS.map((d) => (
                  <Button key={d.n} type="button" size="sm" variant={days.includes(d.n) ? 'default' : 'outline'} aria-pressed={days.includes(d.n)} onClick={() => setDays(days.includes(d.n) ? days.filter((x) => x !== d.n) : [...days, d.n].sort())}>
                    {d.label}
                  </Button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">Un festivo nacional cuenta como domingo: lo pendiente sale el siguiente día marcado. El parte de la mañana sale igual.</span>
            </fieldset>
            <label className="flex flex-col gap-1 text-sm">
              Interrupciones al día (máx.) *
              <Input type="number" min={0} max={10} value={max} onChange={(e) => setMax(e.target.value)} />
              <span className="text-xs text-muted-foreground">Por persona. A partir de ahí, todas juntas en un solo mensaje.</span>
            </label>
          </div>
          <Button size="sm" onClick={() => saveAlerts()} disabled={pending || !connected}>
            Guardar horario y tope
          </Button>
          <Flash msg={alertMsg} />
        </div>
      </Section>

      <Section
        title="Umbrales de las reglas"
        description="Valores de partida de la investigación, agrupados por regla. Se calibran en modo sombra antes de encender los avisos (Calibración y Vista previa de los avisos dicen qué perderías con un cambio). Todo en la moneda de cada cuenta. Los cambiados respecto a los de partida van marcados."
        actions={<SlidersHorizontal className="size-4 text-muted-foreground" aria-hidden />}
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {changedTotal ? `${changedTotal} umbral${changedTotal === 1 ? '' : 'es'} distinto${changedTotal === 1 ? '' : 's'} de los de partida.` : 'Todos en los valores de partida.'}{' '}
            <Link className="underline" href="/dashboard/ads/ajustes/previa">
              Ver qué perderías con un cambio
            </Link>
          </p>
          <div className="space-y-2">
            {families.map((f) => {
              const changed = f.keys.filter((k) => isChanged(k)).length;
              const unsaved = f.keys.filter((k) => isUnsaved(k)).length;
              return (
                <details key={f.key} className="rounded-lg border" open={unsaved > 0 || undefined}>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 text-sm font-medium">
                    {f.label} <span className="text-xs font-normal text-muted-foreground">· {f.keys.length} umbral{f.keys.length === 1 ? '' : 'es'}</span>
                    {changed > 0 && <Badge tone="info">{changed} cambiado{changed === 1 ? '' : 's'}</Badge>}
                    {unsaved > 0 && <Badge tone="warning">{unsaved} sin guardar</Badge>}
                  </summary>
                  <div className="grid gap-3 border-t px-3 py-3 sm:grid-cols-2 lg:grid-cols-3">
                    {f.keys.map((k) => (
                      <label key={k} className={`flex flex-col gap-1 rounded-md p-1.5 text-sm ${isUnsaved(k) ? 'bg-warning-soft' : isChanged(k) ? 'bg-info-soft' : ''}`}>
                        <span>{THRESHOLD_LIMITS[k].label}</span>
                        <Input type="number" step="any" min={THRESHOLD_LIMITS[k].min} max={THRESHOLD_LIMITS[k].max} value={thr[k] ?? ''} onChange={(e) => setThr({ ...thr, [k]: e.target.value })} />
                        <span className="text-xs text-muted-foreground">
                          De {THRESHOLD_LIMITS[k].min} a {THRESHOLD_LIMITS[k].max} · de partida {DEFAULT_THRESHOLDS[k]}
                          {isChanged(k) && ' · cambiado'}
                          {isUnsaved(k) && ' · sin guardar'}
                        </span>
                      </label>
                    ))}
                  </div>
                </details>
              );
            })}
          </div>
          {dirty && <p className="text-sm text-warning-strong">Hay cambios sin guardar: si sales de la página, el navegador te avisará.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => saveThresholds()} disabled={pending || !connected}>
              Guardar umbrales
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (window.confirm('¿Volver todos los umbrales a los valores de partida?')) saveThresholds(true);
              }}
              disabled={pending || !connected}
            >
              Volver a los de partida
            </Button>
          </div>
          <Flash msg={thrMsg} />
        </div>
      </Section>

      <Section title="Evaluar ahora" description="Pasa todas las reglas por todas las cuentas con lo ya descargado (no llama a Google). Normalmente se hace sola al terminar cada descarga.">
        <div className="space-y-2">
          <Button size="sm" variant="outline" onClick={evaluate} disabled={pending || !connected}>
            <RefreshCw aria-hidden /> Evaluar ahora
          </Button>
          <Flash msg={evalMsg} />
        </div>
      </Section>
    </div>
  );
}

/** Huecos 2 y 3 (Fable): el resumen de lo que pasará al encender, y confirmar o cancelar. */
function SwitchOnConfirm({ p, pending, onCancel, onConfirm }: { p: SwitchOnPreview; pending: boolean; onCancel: () => void; onConfirm: () => void }) {
  const notReady = p.kinds.filter((k) => k.ready === 'no_listo');
  const noData = p.kinds.filter((k) => k.ready === 'sin_datos');
  return (
    <div role="alertdialog" aria-labelledby="encender-titulo" className="space-y-3 rounded-lg border border-warning-strong/70 bg-warning-soft p-4 text-sm">
      <p id="encender-titulo" className="font-medium">
        Antes de encender: se encienden todos los tipos que no estén en «Nada» en Avisos y tareas.
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          {p.backlog.marked
            ? `${p.backlog.marked} aviso${p.backlog.marked === 1 ? '' : 's'} acumulado${p.backlog.marked === 1 ? '' : 's'} en modo sombra no se enviará${p.backlog.marked === 1 ? '' : 'n'}: siguen en Hoy.`
            : 'No hay avisos acumulados en modo sombra.'}
          {p.backlog.kept ? ` ${p.backlog.kept} urgente${p.backlog.kept === 1 ? '' : 's'} de las últimas 24 h saldrá${p.backlog.kept === 1 ? '' : 'n'} enseguida.` : ''}
          {p.backlog.oldUrgent.length ? ` ${p.backlog.oldUrgent.length} urgente${p.backlog.oldUrgent.length === 1 ? '' : 's'} más antiguo${p.backlog.oldUrgent.length === 1 ? '' : 's'} irá${p.backlog.oldUrgent.length === 1 ? '' : 'n'} nombrado${p.backlog.oldUrgent.length === 1 ? '' : 's'} en un único mensaje al dueño.` : ''}
        </li>
        <li>
          {p.people === null
            ? 'Interrupciones al mes por persona: sin repetición de 90 días todavía (Ajustes → Calibración).'
            : p.people.length
              ? `Interrupciones al mes (de la repetición de 90 días): ${p.people.map((x) => `${x.name} ${String(x.perMonth).replace('.', ',')}`).join(' · ')}.`
              : 'Con el reparto actual, la repetición de 90 días no habría interrumpido a nadie.'}
        </li>
        <li>
          Avisan: {p.kinds.length ? p.kinds.map((k) => `${k.label} → ${k.to}`).join('; ') : 'ningún tipo'}.
        </li>
        {p.muted.length > 0 && <li>En «Nada» (solo en Hoy): {p.muted.join(', ')}.</li>}
        {p.noRecipient.length > 0 && <li className="text-destructive">Sin destinatario: {p.noRecipient.join(', ')}. Configura el dueño (conexión de ClickUp).</li>}
        <li className={notReady.length ? 'text-destructive' : ''}>
          {notReady.length ? `No están listos (las respuestas de Hoy dicen que avisan de más): ${notReady.map((k) => `${k.label} (${k.readyText})`).join(', ')}. Ponlos en «Nada» o ajusta su umbral antes.` : 'Ningún tipo de los que avisan sale «no listo» por las respuestas de Hoy.'}
          {noData.length ? ` Sin respuestas suficientes para saberlo: ${noData.length} tipo${noData.length === 1 ? '' : 's'}.` : ''}
        </li>
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onConfirm} disabled={pending}>
          Encender los avisos
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
        <Button asChild size="sm" variant="ghost">
          <Link href="/dashboard/ads/ajustes/avisos">Cambiar el reparto</Link>
        </Button>
      </div>
    </div>
  );
}
