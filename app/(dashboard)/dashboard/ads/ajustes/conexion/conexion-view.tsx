'use client';

// Google Ads · Conexión con Google (30 nov 2026): estado de la conexión, guía para crear el cliente OAuth propio de Google
// Ads (con la URI de redirección para copiar), «Conectar con Google» / «Reconectar» / «Desconectar» / «Probar conexión», y
// «Elegir cuentas» con buscador y casillas. Textos para Enric y Eury, sin jerga. Todo lo que cambia algo lo comprueba el
// servidor (solo superadministrador); aquí solo se explica y se confirma.
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, KeyRound, Link2, Plug, RefreshCw, Search, TriangleAlert, Unplug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { disconnectAdsGoogleAction, discoverAdsAccountsAction, removeAdsOAuthClientAction, saveAdsAccountChoiceAction, saveAdsOAuthClientAction } from '@/lib/ads/oauth-actions';
import { testAdsConnectionAction } from '@/lib/ads/actions';
import type { PublicAdsSettings } from '@/lib/ads/settings';
import type { OAuthPickerView } from '@/lib/ads/oauth-discovery';
import { day, when } from '@/lib/ads/format';
import { CopyBox } from '../../leads/guia/copy-box';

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

const n = (v: number) => v.toLocaleString('es-ES');

export function ConexionView({ settings, picker, canManage, flash, activation }: { settings: PublicAdsSettings; picker: OAuthPickerView; canManage: boolean; flash: { ok: boolean; text: string } | null; activation: { today: number; left: number; budget: number } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(flash);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Set<string>>(new Set(picker.rows.filter((r) => r.tracked).map((r) => r.customerId)));
  const isSim = settings.authMode === 'sim';
  const connected = settings.oauth.connected;
  const canConnect = canManage && (isSim || (settings.oauth.hasClient && settings.baseUrl.ok));

  const run = (fn: () => Promise<Msg>) =>
    start(async () => {
      const m = await fn();
      setMsg(m);
      router.refresh();
    });

  const connect = () => {
    if (connected && settings.oauth.email && !window.confirm(`Vas a sustituir la conexión de ${settings.oauth.email}. Si entras con OTRO correo, se le quita el permiso al anterior y las cuentas que el nuevo no vea dejarán de descargarse (te lo diremos al volver). ¿Seguir?`)) return;
    // Fable (30 nov): el flujo solo empieza con un POST desde este formulario (mismo origen), nunca con un enlace.
    const f = document.createElement('form');
    f.method = 'POST';
    f.action = '/api/ads/google/conectar';
    document.body.appendChild(f);
    f.submit();
  };
  const disconnect = () => {
    if (!window.confirm(`¿Desconectar ${settings.oauth.email ?? 'Google'}? Se le quita el permiso a la herramienta en Google y la descarga se para (lo ya descargado se queda).`)) return;
    run(async () => {
      const r = await disconnectAdsGoogleAction();
      return r.ok ? { ok: r.revoked, text: r.revoked ? 'Desconectado: Google ya no da acceso a la herramienta.' : 'Desconectado en la herramienta, PERO Google no confirmó que haya retirado el permiso: el permiso puede seguir activo en Google. Quítalo tú en myaccount.google.com → Seguridad → Apps con acceso a tu cuenta (busca «Kijutech · Google Ads»).' } : { ok: false, text: r.error };
    });
  };
  const test = () =>
    run(async () => {
      const r = await testAdsConnectionAction();
      return r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error };
    });
  const saveClient = () =>
    run(async () => {
      const r = await saveAdsOAuthClientAction(clientId, secret);
      if (r.ok) {
        setClientId('');
        setSecret('');
      }
      return r.ok ? { ok: true, text: 'Cliente OAuth guardado. Ahora pulsa «Conectar con Google».' } : { ok: false, text: r.error };
    });
  const removeClient = () =>
    window.confirm('¿Quitar el cliente OAuth guardado?') &&
    run(async () => {
      const r = await removeAdsOAuthClientAction();
      return r.ok ? { ok: true, text: 'Cliente OAuth quitado.' } : { ok: false, text: r.error };
    });
  const discover = () =>
    run(async () => {
      const r = await discoverAdsAccountsAction();
      if (!r.ok) return { ok: false, text: r.error };
      const extra = r.lost.length ? ` Ojo: de las que se siguen, este correo no ve ${r.lost.join(', ')}.` : '';
      return { ok: true, text: `El correo ve ${r.visible} cuenta(s) desde ${r.managers} MCC o directamente.${extra}${r.failed.length ? ` No se pudo leer: ${r.failed.join(', ')}${r.failedReason ? ` (${r.failedReason})` : ''}.` : ''}` };
    });

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? picker.rows.filter((r) => r.name.toLowerCase().includes(t) || r.label.includes(t) || r.customerId.includes(t.replace(/\D/g, '') || '§')) : picker.rows;
  }, [q, picker.rows]);
  const newOnes = [...chosen].filter((id) => !picker.rows.find((r) => r.customerId === id)?.tracked).length;
  const dropped = picker.rows.filter((r) => r.tracked && !chosen.has(r.customerId)).length;
  const saveChoice = () => {
    if (newOnes && !isSim && !window.confirm(`Vas a empezar a seguir ${newOnes} cuenta(s) nueva(s): cuesta unas ${n(activation.today * newOnes)} operaciones hoy (estimación; quedan ${n(activation.left)} de ${n(activation.budget)}). ¿Guardar?`)) return;
    if (dropped && !window.confirm(`${dropped} cuenta(s) que se seguían dejan de descargarse (lo guardado se queda). ¿Guardar?`)) return;
    run(async () => {
      const r = await saveAdsAccountChoiceAction([...chosen]);
      return r.ok ? { ok: true, text: `Conexión guardada: ${r.followed} cuenta(s) seguida(s)${r.added ? ` (${r.added} nueva(s))` : ''}${r.unfollowed ? `; ${r.unfollowed} dejan de seguirse` : ''}. Activa la descarga en Ajustes si no lo está.` } : { ok: false, text: r.error };
    });
  };
  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    setChosen(next);
  };

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      {!canManage && <p className="rounded-xl border bg-muted/40 px-4 py-3 text-sm">Puedes ver la conexión, pero solo el superadministrador puede conectar, desconectar y elegir cuentas (el permiso de Google Ads podría cambiar campañas).</p>}

      <Section title="Estado" description="Con qué correo entra la herramienta en Google Ads. Solo lee: cualquier cambio necesita que una persona lo prepare y lo confirme en el panel.">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
          <div className="space-y-1">
            {connected ? (
              <p>
                <Badge tone={settings.oauth.status === 'caducada' ? 'danger' : 'success'}>{settings.oauth.status === 'caducada' ? 'caducada' : isSim ? 'conectado (simulado)' : 'conectado'}</Badge> como <strong>{settings.oauth.email}</strong>
                {settings.oauth.connectedAt && <span className="text-muted-foreground"> · desde el {day(settings.oauth.connectedAt, { year: true })}</span>}
              </p>
            ) : (
              <p>
                <Badge tone="warning">sin conectar</Badge> {isSim ? 'Modo simulado: el botón conecta un correo simulado, sin salir a internet.' : 'Sigue la guía de abajo y pulsa «Conectar con Google».'}
              </p>
            )}
            {settings.oauth.error && <p className="text-destructive">{settings.oauth.error}</p>}
            {settings.lastTest && <p className="text-xs text-muted-foreground">Última prueba ({when(settings.lastTest.at)}): {settings.lastTest.ok ? 'bien' : 'falló'} — {settings.lastTest.message}</p>}
            {!isSim && !settings.baseUrl.ok && <p className="text-destructive">{settings.baseUrl.reason}</p>}
            {!isSim && settings.baseUrl.ok && settings.baseUrl.local && <p className="text-xs text-warning-strong">{settings.baseUrl.reason}</p>}
            {!isSim && !settings.oauth.hasClient && <p className="text-xs text-muted-foreground">Falta el cliente OAuth (paso 4 de la guía): sin él no se puede conectar.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={connect} disabled={pending || !canConnect}>
              <Plug aria-hidden /> {connected ? 'Reconectar' : 'Conectar con Google'}
            </Button>
            {connected && (
              <>
                <Button variant="outline" onClick={test} disabled={pending}>
                  <RefreshCw aria-hidden /> Probar conexión
                </Button>
                <Button variant="ghost" onClick={disconnect} disabled={pending || !canManage}>
                  <Unplug aria-hidden /> Desconectar
                </Button>
              </>
            )}
          </div>
        </div>
      </Section>

      <Section title="Elegir cuentas" description="Todas las cuentas que ve el correo conectado, de todas sus MCC y las sueltas (sin las de prueba ni las canceladas). Marca las de los clientes y pulsa «Guardar conexión». Cada una recuerda por qué MCC se entra; si un día esa MCC deja de dar acceso, la herramienta prueba la siguiente sola.">
        {!connected ? (
          <EmptyState className="m-5" icon={Link2} title="Primero conecta con Google" description="Cuando vuelvas de Google, aquí aparecerán todas las cuentas que ve tu correo." />
        ) : !picker.rows.length ? (
          <EmptyState className="m-5" icon={Search} title="Aún no hay cuentas en la lista" description="Pulsa «Buscar cuentas» para pedir a Google lo que ve tu correo (unas pocas consultas del cupo)." action={<Button onClick={discover} disabled={pending || !canManage}><Search aria-hidden /> Buscar cuentas</Button>} />
        ) : (
          <div className="space-y-3 p-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full max-w-sm">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
                {/* type=search y sin autocompletar: con el campo del secreto (contraseña) en la misma página, Chrome tomaba este buscador por el «usuario» y lo rellenaba con el correo (1 dic 2026). */}
                <Input className="pl-8" type="search" name="buscar-cuenta-ads" placeholder="Buscar por nombre o id" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cuenta" autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" />
              </div>
              <Button size="sm" variant="ghost" disabled={!canManage} onClick={() => setChosen(new Set([...chosen, ...rows.map((r) => r.customerId)]))}>
                Marcar las de la lista
              </Button>
              <Button size="sm" variant="ghost" disabled={!canManage} onClick={() => setChosen(new Set([...chosen].filter((id) => !rows.some((r) => r.customerId === id))))}>
                Desmarcar las de la lista
              </Button>
              <span className="text-muted-foreground">
                {chosen.size} elegida{chosen.size === 1 ? '' : 's'} de {picker.rows.length}
                {picker.seenAt && ` · lista del ${when(picker.seenAt)}`}
              </span>
            </div>
            {picker.lostTracked.length > 0 && (
              <p className="rounded-lg border bg-warning-soft px-3 py-2 text-warning-strong">
                Se siguen y este correo ya no las ve (dejan de descargarse): {picker.lostTracked.map((a) => `${a.name} (${a.label})`).join(', ')}.
              </p>
            )}
            <ul className="max-h-[28rem] divide-y overflow-y-auto rounded-lg border">
              {rows.map((r) => (
                <li key={r.customerId} className="flex flex-wrap items-center gap-3 px-4 py-2">
                  <input id={`acc-${r.customerId}`} type="checkbox" className="size-4" checked={chosen.has(r.customerId)} disabled={!canManage} onChange={(e) => toggle(r.customerId, e.target.checked)} />
                  <label htmlFor={`acc-${r.customerId}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="font-medium">{r.name}</span> <span className="tabular-nums text-xs text-muted-foreground">{r.label}</span> {r.tracked && <Badge tone="success">se sigue</Badge>} {r.status && r.status !== 'ENABLED' && <Badge tone="neutral">{r.status.toLowerCase()}</Badge>}
                    <span className="block text-xs text-muted-foreground">
                      Se entra {r.via}
                      {r.alternatives ? ` · ${r.alternatives} ruta${r.alternatives === 1 ? '' : 's'} más de reserva` : ''}
                    </span>
                  </label>
                </li>
              ))}
              {!rows.length && <li className="px-4 py-3 text-muted-foreground">Ninguna cuenta coincide con «{q}».</li>}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button onClick={saveChoice} disabled={pending || !canManage || chosen.size === 0}>
                <CircleCheck aria-hidden /> Guardar conexión
              </Button>
              <Button variant="outline" onClick={discover} disabled={pending || !canManage}>
                <Search aria-hidden /> Buscar cuentas de nuevo
              </Button>
            </div>
          </div>
        )}
      </Section>

      <Section title="Guía: crear el cliente OAuth de Google Ads (una vez)" description="Lo hace Enric en Google Cloud, unos 10 minutos. No hace falta un correo especial: se conecta con tu correo de siempre.">
        <details open={!settings.oauth.hasClient && !isSim} className="p-5 text-sm">
          <summary className="cursor-pointer font-medium">Ver los pasos</summary>
          <ol className="mt-3 list-decimal space-y-3 pl-5">
            <li>
              Entra en <strong>console.cloud.google.com</strong> y elige el <strong>mismo proyecto</strong> que tiene activada la API de Google Ads (si el token de desarrollador va ligado al proyecto, en otro proyecto no funcionaría).
            </li>
            <li>
              <strong>APIs y servicios → Pantalla de consentimiento de OAuth</strong>. Si el proyecto es del Google Workspace de la agencia, elige tipo <strong>«Interno»</strong>. Si no, <strong>«Externo»</strong> y después <strong>«Publicar la app»</strong>: si se queda «En prueba», el permiso caduca a los 7 días y habrá que reconectar cada semana.
            </li>
            <li>
              <strong>APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth</strong>, tipo <strong>«Aplicación web»</strong>, nombre «Kijutech · Google Ads». Crea uno <strong>nuevo</strong> para Google Ads: no reutilices el de Agentes → Integraciones.
            </li>
            <li className="space-y-2">
              <span>
                En <strong>«URI de redirección autorizados»</strong> pega esta dirección <strong>exacta</strong>:
              </span>
              <CopyBox text={settings.redirectUri} label="Copiar la URI de redirección" />
            </li>
            <li className="space-y-2">
              <span>Copia el <strong>ID de cliente</strong> y el <strong>secreto del cliente</strong> y pégalos aquí (el secreto se guarda cifrado y no se vuelve a enseñar):</span>
              <div className="grid max-w-2xl gap-2 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="oauth-id">ID de cliente *</Label>
                  <Input id="oauth-id" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder={settings.oauth.clientIdHint ?? '…apps.googleusercontent.com'} autoComplete="off" disabled={!canManage} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="oauth-secret">Secreto del cliente *</Label>
                  <Input id="oauth-secret" type="password" name="oauth-client-secret" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={settings.oauth.hasClient ? 'Guardado (escribe uno nuevo para cambiarlo)' : ''} autoComplete="new-password" data-1p-ignore data-lpignore="true" disabled={!canManage} />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={saveClient} disabled={pending || !canManage || !clientId.trim() || !secret.trim()}>
                  <KeyRound aria-hidden /> Guardar cliente OAuth
                </Button>
                {settings.oauth.hasClient && (
                  <>
                    <Badge tone="success">guardado: {settings.oauth.clientIdHint}</Badge>
                    <Button size="sm" variant="ghost" onClick={removeClient} disabled={pending || !canManage || connected}>
                      Quitar
                    </Button>
                  </>
                )}
              </div>
            </li>
            <li>
              Pulsa <strong>«Conectar con Google»</strong> (arriba), entra con tu correo, <strong>deja marcada la casilla de Google Ads</strong> y acepta. Si Google avisa de que «no ha verificado esta app», es tu propia app: «Configuración avanzada → Ir a Kijutech». [Sin verificar: depende de cómo clasifique Google el permiso de Google Ads.]
            </li>
            <li>
              Si el Google Workspace de la agencia bloquea apps de terceros (error «admin_policy_enforced»): en <strong>admin.google.com → Seguridad → Acceso a datos y control de API → Aplicaciones de terceros</strong>, añade el ID de cliente y márcalo como «De confianza».
            </li>
          </ol>
        </details>
      </Section>
    </div>
  );
}
