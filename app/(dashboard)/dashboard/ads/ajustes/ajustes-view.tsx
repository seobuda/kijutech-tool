'use client';

// Ajustes de Google Ads: tres bloques (conexión, descarga, cuentas). Cada bloque guarda por separado y dice qué ha
// pasado; los campos obligatorios llevan «*». La clave pegada nunca vuelve del servidor: solo «guardada» y su pista.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, KeyRound, Plug, RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { WithTip } from '@/app/(dashboard)/dashboard/ads/info-tip';
import {
  linkAdsAccountAction,
  removeAdsCredentialsAction,
  saveAdsCredentialsAction,
  saveAdsDeveloperTokenAction,
  saveAdsSettingsAction,
  setAdsAccountTrackedAction,
  setAdsClientLevelAction,
  startAdsSyncNowAction,
  testAdsConnectionAction
} from '@/lib/ads/actions';
import type { AdsAccountView } from '@/lib/ads/access';
import type { PublicAdsSettings } from '@/lib/ads/settings';
import type { QuotaView } from '@/lib/ads/quota-view';
import { day, when } from '@/lib/ads/format';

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

/**
 * Lote 3A «Cupo y descarga»: lo gastado hoy por clase y tipo de trabajo, lo aplazado y la previsión del día. Para el día
 * de la cuenta real: «coste en operaciones» por cuenta y si el día cabe en el tope.
 */
function CupoSection({ quota }: { quota: QuotaView }) {
  const f = quota.forecast;
  const pct = (v: number) => `${Math.min(100, Math.round((v / Math.max(1, f.budget)) * 100))} %`;
  const verdict =
    f.verdict === 'no_cabe'
      ? { tone: 'danger' as const, text: 'Riesgo de superar el tope. Revisa los aplazamientos y el nivel de acceso de Google antes de cambiar el límite.' }
      : f.verdict === 'justo'
        ? { tone: 'warning' as const, text: 'Las tareas diarias podrían aplazarse. La vigilancia conserva su reserva.' }
        : { tone: 'success' as const, text: 'Holgado: cabe todo lo previsto.' };
  const perAccount = quota.tracked ? Math.round(f.used / quota.tracked) : null;
  return (
    <Section
      title="Cupo de operaciones de hoy"
      description={`El día del cupo de Google acaba a medianoche del Pacífico (las ${new Date(f.resetsAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })} de Madrid). Cada consulta tiene su clase: lo de fondo para al 60 % del tope, lo diario al 85 % y la vigilancia puede llegar al 100 %, así la descarga de la mañana nunca se queda sin cupo.`}
    >
      <div className="-m-5">
      <div className="grid gap-4 p-5 md:grid-cols-3">
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">Gastado hoy</div>
          <div className="text-2xl font-semibold tabular-nums">
            {n(f.used)} <span className="text-sm font-normal text-muted-foreground">de {n(f.budget)} ({pct(f.used)})</span>
          </div>
          {perAccount !== null && <div className="text-xs text-muted-foreground">{n(perAccount)} por cuenta seguida ({quota.tracked} cuentas)</div>}
        </div>
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">Previsión del día (estimación)</div>
          <div className="text-2xl font-semibold tabular-nums">{n(f.projected)}</div>
          <div className="text-xs text-muted-foreground">
            Consumo actual más las lecturas previstas, descontando las pasadas diarias ya realizadas.
            {f.atThisPace !== null && <> Si solo continúa la vigilancia al ritmo actual, {n(f.atThisPace)} en total.</>}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">¿Cabe?</div>
          <Badge tone={verdict.tone}>{f.verdict === 'no_cabe' ? 'no cabe' : f.verdict}</Badge>
          <p className="text-xs text-muted-foreground">{verdict.text}</p>
        </div>
      </div>
      <div className="overflow-x-auto border-t">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-5 py-2 font-medium">Clase</th>
              <th className="px-3 py-2 font-medium">Gastado</th>
              <th className="px-3 py-2 font-medium">Para al llegar el total a</th>
              <th className="px-5 py-2 font-medium">En qué</th>
            </tr>
          </thead>
          <tbody>
            {quota.classes.map((c) => (
              <tr key={c.cls} className="border-b align-top">
                <td className="px-5 py-2.5 font-medium">{c.label}</td>
                <td className="px-3 py-2.5 tabular-nums">{n(c.used)}</td>
                <td className="px-3 py-2.5 tabular-nums">{n(c.cap)}</td>
                <td className="px-5 py-2.5 text-xs text-muted-foreground">{c.kinds.length ? c.kinds.map((k) => `${k.label}: ${n(k.n)}`).join(' · ') : 'nada hoy'}</td>
              </tr>
            ))}
            {f.unclassified > 0 && (
              <tr className="border-b align-top">
                <td className="px-5 py-2.5 font-medium">Escrituras y sin clase</td>
                <td className="px-3 py-2.5 tabular-nums">{n(f.unclassified)}</td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">reserva propia</td>
                <td className="px-5 py-2.5 text-xs text-muted-foreground">Negativas y pausas (cuentan por operación) y lo gastado antes de tener clases.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="space-y-2 border-t px-5 py-4 text-sm">
        <p>
          <strong>Aplazado hoy:</strong>{' '}
          {quota.deferred.length ? `${quota.deferred.map((k) => `${k.label}: ${n(k.n)}`).join(' · ')}. Se retoma solo cuando se reinicia el cupo.` : 'nada.'}
        </p>
        <p className="text-muted-foreground">
          Histórico antiguo: {quota.historyPending ? `${quota.historyPending} cuenta(s) aún lo están bajando` : 'completo en todas las cuentas seguidas'}, como mucho {n(quota.historyOpsPerDay)} operaciones al día. Seguir una cuenta más cuesta unas {n(quota.activation.today)} operaciones el primer día y {n(quota.activation.regime)} los siguientes (estimación), y unas {n(quota.activation.deferrable)} más de histórico antiguo, repartidas en los días que haga falta.
        </p>
        {/* E9: el retraso medido del dato horario frente al margen que usan la parada por horas y «sin impresiones». */}
        <p className={quota.hourlyLag && quota.hourlyLag.p90 > quota.hourlyLag.assumed ? 'text-warning-strong' : 'text-muted-foreground'}>
          {quota.hourlyLag ? quota.hourlyLag.text : 'Retraso del dato horario: aún sin lecturas (se mide con cada latido en horario de servicio).'}
        </p>
        {Object.keys(quota.minimalQueries).length > 0 && (
          <p className="text-warning-strong">
            Respaldo en uso: {Object.keys(quota.minimalQueries).join(', ')} se piden en su versión mínima porque Google rechazó la completa (sin cuotas de impresiones ni conversiones por fecha de conversión: esos datos quedan «sin dato»). Mira la sonda de compatibilidad.
          </p>
        )}
      </div>
      {/* ADS-17-RESTO: el histórico de días, plegado con su recuento y acotado. */}
      {quota.days.length > 1 && (
        <details className="border-t">
          <summary className="cursor-pointer px-5 py-3 text-sm font-medium">
            Últimos días (día del cupo de Google) <span className="font-normal text-muted-foreground">· {quota.days.length}</span>
          </summary>
          <div className="max-h-72 overflow-auto border-t">
          <table className="w-full text-sm">
            <caption className="sr-only">Operaciones de los últimos días</caption>
            <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-5 py-2 font-medium">Día</th>
                <th scope="col" className="px-3 py-2 font-medium">Total</th>
                <th scope="col" className="px-3 py-2 font-medium">Vigilancia</th>
                <th scope="col" className="px-3 py-2 font-medium">Diaria</th>
                <th scope="col" className="px-3 py-2 font-medium">Fondo</th>
                <th scope="col" className="px-5 py-2 font-medium">Aplazadas</th>
              </tr>
            </thead>
            <tbody>
              {quota.days.map((d) => (
                <tr key={d.day} className="border-b tabular-nums">
                  <td className="px-5 py-2">{d.day}</td>
                  <td className="px-3 py-2">{n(d.operations)}</td>
                  <td className="px-3 py-2">{n(d.vigilancia)}</td>
                  <td className="px-3 py-2">{n(d.diaria)}</td>
                  <td className="px-3 py-2">{n(d.fondo)}</td>
                  <td className="px-5 py-2">{n(d.deferred)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </details>
      )}
      </div>
    </Section>
  );
}

export function AjustesView({ settings, accounts, clients, quota, part = 'conexion' }: { settings: PublicAdsSettings; accounts: AdsAccountView[]; clients: { id: string; name: string }[]; quota: QuotaView; part?: 'conexion' | 'descarga' }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [credMsg, setCredMsg] = useState<Msg>(null);
  const [testMsg, setTestMsg] = useState<Msg>(null);
  const [testAccounts, setTestAccounts] = useState<{ customerId: string; name: string | null; status: string | null }[]>([]);
  const [syncMsg, setSyncMsg] = useState<Msg>(null);
  const [accMsg, setAccMsg] = useState<Msg>(null);

  const [keyText, setKeyText] = useState('');
  const [mcc, setMcc] = useState(settings.mccCustomerId ?? '');
  const [devToken, setDevToken] = useState('');
  const [apiVersion, setApiVersion] = useState(settings.apiVersion);
  const [sunset, setSunset] = useState(settings.apiVersionSunset ?? '');
  const [budget, setBudget] = useState(String(settings.dailyOpsBudget));
  const [months, setMonths] = useState(String(settings.historyMonths));
  const [historyOps, setHistoryOps] = useState(String(settings.historyOpsPerDay));
  const [domains, setDomains] = useState(settings.agencyEmailDomains.join(', '));
  const [emails, setEmails] = useState(settings.agencyUserEmails.join(', '));
  const isSim = settings.authMode === 'sim';
  const split = (v: string) => v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);

  const run = (fn: () => Promise<void>) => start(async () => {
    await fn();
    router.refresh();
  });

  const saveKey = () =>
    run(async () => {
      const r = await saveAdsCredentialsAction(keyText);
      setCredMsg(r.ok ? { ok: true, text: r.mode === 'sim' ? 'Modo simulado activado. Ahora prueba la conexión y activa la descarga.' : `Clave guardada (${r.hint}). Ahora pon el id de la MCC y prueba la conexión (opciones avanzadas de la conexión).` } : { ok: false, text: r.error });
      if (r.ok) setKeyText('');
    });
  const removeKey = () => {
    if (!window.confirm('¿Quitar la credencial? La descarga se apaga; lo ya descargado se queda.')) return;
    run(async () => {
      const r = await removeAdsCredentialsAction();
      setCredMsg(r.ok ? { ok: true, text: 'Credencial quitada y descarga apagada.' } : { ok: false, text: r.error });
    });
  };
  const saveConnection = () =>
    run(async () => {
      const r = await saveAdsSettingsAction({ mccCustomerId: mcc, apiVersion, apiVersionSunset: sunset || null });
      let text = r.ok ? 'Conexión guardada.' : r.error;
      if (r.ok && devToken.trim()) {
        const t = await saveAdsDeveloperTokenAction(devToken);
        text = t.ok ? 'Conexión y token de desarrollador guardados.' : t.error;
        if (t.ok) setDevToken('');
        setCredMsg({ ok: t.ok, text });
        return;
      }
      setCredMsg({ ok: r.ok, text });
    });
  const removeDevToken = () =>
    run(async () => {
      const r = await saveAdsDeveloperTokenAction(null);
      setCredMsg(r.ok ? { ok: true, text: 'Token de desarrollador quitado.' } : { ok: false, text: r.error });
    });
  const test = () =>
    run(async () => {
      const r = await testAdsConnectionAction();
      setTestMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      setTestAccounts(r.ok ? r.accounts : []);
    });
  const saveSync = (enabled: boolean) =>
    run(async () => {
      const r = await saveAdsSettingsAction({ syncEnabled: enabled, dailyOpsBudget: Number(budget), historyMonths: Number(months), historyOpsPerDay: Number(historyOps), agencyEmailDomains: split(domains), agencyUserEmails: split(emails) });
      setSyncMsg(r.ok ? { ok: true, text: enabled ? 'Guardado. La descarga está activada: la lista de cuentas llega en unos minutos y el histórico se baja por tramos.' : 'Guardado. La descarga está apagada.' } : { ok: false, text: r.error });
    });
  const syncNow = () =>
    run(async () => {
      const r = await startAdsSyncNowAction();
      setSyncMsg(r.ok ? { ok: true, text: `Encolados ${r.queued} trabajos de descarga. Vuelve a Google Ads en un par de minutos.` } : { ok: false, text: r.error });
    });

  return (
    <div className="space-y-6">
      {isSim && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>Modo SIMULADO.</strong> Las cuentas y cifras son inventadas y nunca salen a internet. No lo actives en producción: para pasar a la conexión real, abre «Opciones avanzadas de la conexión» y pulsa «Quitar credencial», y después «Conectar con Google» (las cuentas simuladas se ocultan, no se borran).
        </div>
      )}

      {part === 'conexion' && (
        <>
      <Section title="Conexión" description="La herramienta entra en Google Ads con tu correo de Google («Conectar con Google») y lee las cuentas que eliges. Nunca cambia nada sin que una persona lo confirme.">
        {/* ADS-17-RESTO: `Section` ya pone su relleno; `-m-5` evita el doble margen de los bloques con borde. */}
        <div className="-m-5">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="space-y-1 text-sm">
            {isSim ? (
              <p>
                <Badge tone="warning">simulado</Badge> {settings.oauth.connected ? `Conectado con el correo simulado ${settings.oauth.email ?? ''}.` : 'Modo simulado (SIM).'}
              </p>
            ) : settings.connectionKind === 'oauth' ? (
              <p>
                <Badge tone={settings.oauth.status === 'caducada' ? 'danger' : 'success'}>{settings.oauth.status === 'caducada' ? 'conexión caducada' : 'conectado'}</Badge> con Google como <strong>{settings.oauth.email}</strong>
                {settings.oauth.connectedAt && <span className="text-muted-foreground"> desde el {day(settings.oauth.connectedAt, { year: true })}</span>}.
              </p>
            ) : settings.connectionKind === 'service_account' ? (
              <p>
                <Badge tone="neutral">clave JSON</Badge> Conectado con una cuenta de servicio (opciones avanzadas de la conexión). Se recomienda pasar a «Conectar con Google».
              </p>
            ) : (
              <p>
                <Badge tone="warning">sin conexión</Badge> Aún no está conectado.
              </p>
            )}
            {settings.oauth.error && <p className="text-destructive">{settings.oauth.error}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <a href="/dashboard/ads/ajustes/conexion">
                <Plug aria-hidden /> {settings.connectionKind === 'oauth' || settings.oauth.connected ? 'Conexión y cuentas' : 'Conectar con Google'}
              </a>
            </Button>
            <Button variant="outline" onClick={test} disabled={pending || !settings.hasCredentials}>
              <Plug aria-hidden /> Probar conexión
            </Button>
          </div>
        </div>
        <details className="border-t px-5 py-3">
          <summary className="cursor-pointer text-sm text-muted-foreground">Opciones avanzadas de la conexión: clave JSON de cuenta de servicio, MCC principal, token de desarrollador y versión de la API</summary>
        <div className="grid gap-5 py-4 lg:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="ads-key">Clave de la cuenta de servicio (JSON), solo si no se usa «Conectar con Google»</Label>
            <p className="text-xs text-muted-foreground">
              Estado:{' '}
              {settings.hasCredentials ? (
                <Badge tone="success">
                  <KeyRound aria-hidden /> {settings.credentialsHint ?? 'guardada'}
                </Badge>
              ) : (
                <Badge tone="warning">sin credencial</Badge>
              )}{' '}
              {settings.credentialsAddedAt && <span>desde el {day(settings.credentialsAddedAt, { year: true })}</span>}
            </p>
            <textarea
              id="ads-key"
              value={keyText}
              onChange={(e) => setKeyText(e.target.value)}
              rows={5}
              spellCheck={false}
              autoComplete="off"
              placeholder={'Pega aquí el archivo JSON entero, o escribe SIM para probar con datos simulados'}
              className="w-full rounded-md border bg-background px-3 py-2 font-mono text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <Button onClick={saveKey} disabled={pending || !keyText.trim()}>
                Guardar credencial
              </Button>
              {settings.hasCredentials && (
                <Button variant="outline" onClick={removeKey} disabled={pending}>
                  Quitar credencial
                </Button>
              )}
            </div>
          </div>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ads-mcc">Id de la MCC principal {settings.connectionKind === 'oauth' ? '(se pone sola al conectar)' : '*'}</Label>
              <Input id="ads-mcc" value={isSim ? 'MCC simulada' : mcc} onChange={(e) => setMcc(e.target.value)} placeholder="123-456-7890" disabled={isSim} inputMode="numeric" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ads-dev">Token de desarrollador (opcional)</Label>
              <Input id="ads-dev" value={devToken} onChange={(e) => setDevToken(e.target.value)} placeholder={settings.hasDeveloperToken ? 'Guardado (escribe uno nuevo para cambiarlo)' : 'Solo si Google lo pide'} autoComplete="off" />
              {settings.hasDeveloperToken && (
                <button type="button" onClick={removeDevToken} className="text-xs text-muted-foreground underline" disabled={pending}>
                  Quitar el token guardado
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ads-ver">Versión de la API</Label>
                <Input id="ads-ver" value={apiVersion} onChange={(e) => setApiVersion(e.target.value)} placeholder="v26" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ads-sunset">Fecha de retirada</Label>
                <Input id="ads-sunset" type="date" value={sunset} onChange={(e) => setSunset(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={saveConnection} disabled={pending}>
                Guardar avanzado
              </Button>
            </div>
          </div>
        </div>
        </details>
        <div className="space-y-2 border-t px-5 py-4">
          <Flash msg={credMsg} />
          <Flash msg={testMsg} />
          {!testMsg && settings.lastTest && (
            <p className="text-xs text-muted-foreground">
              Última prueba ({when(settings.lastTest.at)}): {settings.lastTest.ok ? 'bien' : 'falló'} — {settings.lastTest.message}
            </p>
          )}
          {testAccounts.length > 0 && (
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {testAccounts.map((a) => (
                <li key={a.customerId} className="flex items-center gap-2">
                  <span className="tabular-nums text-muted-foreground">{a.customerId}</span> {a.name} {a.status !== 'ENABLED' && <Badge tone="neutral">{a.status?.toLowerCase()}</Badge>}
                </li>
              ))}
            </ul>
          )}
        </div>
        </div>
      </Section>

      <Section title="Cuentas que se siguen" description="Las cuentas que se siguen se eligen en «Conexión con Google → Elegir cuentas» (desde qué MCC se entra a cada una lo recuerda la herramienta). Aquí se ven las guardadas: actívalas o apágalas de pocas en pocas (cada una gasta cupo). El cliente se vincula solo si su ficha tiene la cuenta en «Webs y cuentas → Google Ads»; si no, elígelo aquí. El nivel A/B/C es del cliente.">
        <div className="-m-5">
        {accounts.length === 0 ? (
          <EmptyState className="m-5" icon={Plug} title="Aún no hay cuentas" description="Pulsa «Conectar con Google», elige las cuentas de los clientes y activa la descarga." />
        ) : (
          // ADS-17-RESTO: con muchas cuentas, altura acotada y cabecera fija (PA-12).
          <div className="max-h-[65dvh] overflow-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Cuentas guardadas y si se siguen</caption>
              <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="px-5 py-2 font-medium">
                    <WithTip tip="El nombre de la cuenta en Google Ads y su número (el que sale arriba a la derecha en Google Ads).">Cuenta</WithTip>
                  </th>
                  <th className="px-3 py-2 font-medium">
                    <WithTip
                      tip={
                        <>
                          <p>A qué cliente de la agencia pertenece esta cuenta de Google Ads. Sirve para que los hallazgos, los avisos y los informes salgan en la ficha de ese cliente y le lleguen a su responsable.</p>
                          <p className="mt-1.5">Se rellena solo si la ficha del cliente tiene el número de la cuenta en «Webs y cuentas → Google Ads» («desde la ficha»). Si no, elígelo aquí («vinculada a mano»).</p>
                        </>
                      }
                    >
                      Cliente
                    </WithTip>
                  </th>
                  <th className="px-3 py-2 font-medium">
                    <WithTip
                      tip={
                        <>
                          <p>Cuánta atención necesita el cliente (es del cliente, no de la cuenta). Marca cada cuánto toca revisar la cuenta a fondo:</p>
                          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                            <li><strong>A</strong>: cliente prioritario. Revisión cada 7 días. Necesita un objetivo acordado con el cliente (en la pestaña «Acuerdo» de la cuenta).</li>
                            <li><strong>B</strong>: normal. Revisión cada 14 días.</li>
                            <li><strong>C</strong>: mantenimiento. Revisión cada 30 días, y los términos de búsqueda se repasan cada 14 días en vez de cada 7.</li>
                          </ul>
                          <p className="mt-1.5">Sin nivel, la revisión es cada 14 días, como B.</p>
                        </>
                      }
                    >
                      Nivel
                    </WithTip>
                  </th>
                  <th className="px-3 py-2 font-medium">
                    <WithTip tip="Lo que ya se ha descargado de esta cuenta: cuántas campañas y cuántos días de métricas.">Datos</WithTip>
                  </th>
                  <th className="px-5 py-2 font-medium">
                    <WithTip tip="Encendido: la herramienta descarga esta cuenta cada día, la vigila y saca hallazgos. Apagado: no se descarga (lo ya guardado se queda). Cada cuenta seguida gasta cupo diario de la API, por eso conviene encenderlas de pocas en pocas.">Seguir</WithTip>
                  </th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id} className="border-b align-top">
                    <td className="px-5 py-2.5">
                      <div className="font-medium">{a.name ?? a.customerIdLabel}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {a.customerIdLabel} {a.status && a.status !== 'ENABLED' && <Badge tone="neutral">{a.status.toLowerCase()}</Badge>} {a.simulated && <Badge tone="warning">simulada</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {a.simulated ? (
                        <span className="text-muted-foreground">No se vinculan</span>
                      ) : (
                        <>
                          <select
                            aria-label={`Cliente de ${a.name ?? a.customerIdLabel}`}
                            className="w-full max-w-56 rounded-md border bg-background px-2 py-1"
                            value={a.clientId ?? ''}
                            disabled={pending}
                            onChange={(e) =>
                              run(async () => {
                                const r = await linkAdsAccountAction(a.id, e.target.value || null);
                                setAccMsg(r.ok ? { ok: true, text: 'Vínculo guardado.' } : { ok: false, text: r.error });
                              })
                            }
                          >
                            <option value="">— Sin cliente —</option>
                            {clients.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          <div className="mt-1 text-xs text-muted-foreground">{a.linkedBy === 'ficha' ? 'desde la ficha' : a.linkedBy === 'manual' ? 'vinculada a mano' : ''}</div>
                          {a.linkNote && <div className="mt-1 text-xs text-warning-strong">{a.linkNote}</div>}
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {a.clientId ? (
                        <select
                          aria-label={`Nivel de ${a.clientName ?? 'cliente'}`}
                          className="rounded-md border bg-background px-2 py-1"
                          value={a.level ?? ''}
                          disabled={pending}
                          onChange={(e) =>
                            run(async () => {
                              const r = await setAdsClientLevelAction(a.clientId!, e.target.value || null);
                              setAccMsg(r.ok ? { ok: true, text: 'Nivel guardado.' } : { ok: false, text: r.error });
                            })
                          }
                        >
                          <option value="">—</option>
                          <option value="A">A</option>
                          <option value="B">B</option>
                          <option value="C">C</option>
                        </select>
                      ) : (
                        <span className="text-xs text-muted-foreground">vincula antes un cliente</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      {a.campaigns} campañas · {a.days} días
                    </td>
                    <td className="px-5 py-2.5">
                      <Switch
                        aria-label={`Seguir ${a.name ?? a.customerIdLabel}`}
                        checked={a.tracked}
                        disabled={pending}
                        onCheckedChange={(v) => {
                          // Lote 3A (R2): antes de seguir una cuenta real, lo que cuesta en operaciones hoy.
                          const left = quota.forecast.budget - quota.forecast.used;
                          if (v && !a.simulated && !window.confirm(`Seguir ${a.name ?? a.customerIdLabel} costará unas ${n(quota.activation.today)} operaciones hoy (estimación; quedan ${n(Math.max(0, left))} de ${n(quota.forecast.budget)}), y unas ${n(quota.activation.deferrable)} más de histórico antiguo repartidas en los próximos días. ¿Seguirla?`)) return;
                          run(async () => {
                            const r = await setAdsAccountTrackedAction(a.id, v);
                            setAccMsg(r.ok ? { ok: true, text: v ? 'La cuenta se descarga desde ahora (la auditoría, los términos y la planificación arrancan tras el reinicio del cupo, a partir de las 09:15).' : 'La cuenta deja de descargarse (lo guardado se queda).' } : { ok: false, text: r.error });
                          });
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {accMsg && (
          <div className="px-5 py-3">
            <Flash msg={accMsg} />
          </div>
        )}
        </div>
      </Section>
        </>
      )}

      {part === 'descarga' && (
        <>
      <Section title="Descarga" description="Lista de cuentas cada día, estructura cada día, el cierre de ayer a las 03:10, métricas de 10 días a las 06:30, 13:00 y 19:00, estado cada 3 h de 08:00 a 20:00, cambios cada 6 h, un latido cada hora de 07:00 a 23:00 y un repaso semanal de las conversiones que llegan tarde. El histórico se baja una vez: los últimos 14 meses al momento y el resto poco a poco.">
        <div className="-m-5">
        <div className="grid gap-4 p-5 md:grid-cols-2">
          <div className="flex items-center gap-3">
            <Switch id="ads-sync" checked={settings.syncEnabled} onCheckedChange={(v) => saveSync(v)} disabled={pending || !settings.hasCredentials} />
            <Label htmlFor="ads-sync">{settings.syncEnabled ? 'Descarga activada' : 'Descarga apagada'}</Label>
          </div>
          <div className="flex flex-wrap gap-2 md:justify-end">
            <Button variant="outline" onClick={syncNow} disabled={pending || !settings.syncEnabled}>
              <RefreshCw aria-hidden /> Descargar ahora
            </Button>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ads-budget">Tope de operaciones al día</Label>
            <Input id="ads-budget" type="number" min={100} max={13500} value={budget} onChange={(e) => setBudget(e.target.value)} />
            <p className="text-xs text-muted-foreground">Google permite 15.000 al día (nivel Basic); aquí, 13.500 como máximo. El tope se comparte entre cuentas. Previsión por cuenta · {n(quota.activation.regime)}.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ads-months">Meses de histórico</Label>
            <Input id="ads-months" type="number" min={1} max={37} value={months} onChange={(e) => setMonths(e.target.value)} />
            <p className="text-xs text-muted-foreground">Google guarda 37 meses.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ads-history-ops">Operaciones al día para el histórico antiguo</Label>
            <Input id="ads-history-ops" type="number" min={30} max={5000} value={historyOps} onChange={(e) => setHistoryOps(e.target.value)} />
            <p className="text-xs text-muted-foreground">Lo anterior a los últimos 14 meses se baja poco a poco y nunca quita cupo a la vigilancia.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ads-domains">Dominios de correo de la agencia</Label>
            <Input id="ads-domains" value={domains} onChange={(e) => setDomains(e.target.value)} placeholder="kijutech.com" />
            <p className="text-xs text-muted-foreground">Para saber si un cambio lo hizo la agencia o el cliente.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ads-emails">Correos de personas de la agencia con otro dominio</Label>
            <Input id="ads-emails" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="persona@gmail.com" />
          </div>
          <div className="md:col-span-2">
            <Button variant="outline" onClick={() => saveSync(settings.syncEnabled)} disabled={pending}>
              Guardar descarga
            </Button>
          </div>
        </div>
        {syncMsg && (
          <div className="border-t px-5 py-4">
            <Flash msg={syncMsg} />
          </div>
        )}
        </div>
      </Section>

      <CupoSection quota={quota} />
        </>
      )}
    </div>
  );
}
