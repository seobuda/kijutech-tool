'use client';

// Google Ads · Avisos y tareas (solo admin). Una matriz: filas = tipos de aviso agrupados (hechos, estadísticos, técnicos),
// columnas = dueño, gestor de la cuenta y cada persona con ficha; en cada casilla «nada / Telegram / correo / los dos».
// Debajo, el parte de cada persona, las tareas por tipo, la vista previa de la última semana y la prueba a uno mismo.
// Se guarda todo junto; si sales con cambios sin guardar, el navegador avisa.
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CircleCheck, Copy, Eye, Save, Send, TriangleAlert, Users, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { saveAdsRoutingAction, sendAdsSelfTestAction } from '@/lib/ads/avisos-actions';
import type { AvisosAdminView } from '@/lib/ads/avisos-views';

type Msg = { ok: boolean; text: string } | null;
type Ch = '' | 'telegram' | 'email' | 'telegram,email';
const OPTIONS: { value: Ch; label: string }[] = [
  { value: '', label: 'Nada' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'email', label: 'Correo' },
  { value: 'telegram,email', label: 'Los dos' }
];
const MODES = [
  { value: 'no', label: 'No' },
  { value: 'aprobacion', label: 'Con aprobación' },
  { value: 'automatica', label: 'Automática' }
];
const sel = 'h-8 w-full min-w-28 rounded-md border bg-background px-1.5 text-sm disabled:opacity-60';

function Flash({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role="status" className={msg.ok ? 'flex items-start gap-1.5 text-sm text-success' : 'flex items-start gap-1.5 text-sm text-destructive'}>
      {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{msg.text}</span>
    </p>
  );
}

/** Opciones de canal que esa columna puede recibir (las demás se ven, deshabilitadas, con su motivo). */
function allowed(can: { telegram: boolean; email: boolean }, v: Ch): boolean {
  if (v === 'telegram') return can.telegram;
  if (v === 'email') return can.email;
  if (v === 'telegram,email') return can.telegram && can.email;
  return true;
}

export function AvisosTareasView({ view }: { view: AvisosAdminView }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [routes, setRoutes] = useState(view.routes);
  const [parte, setParte] = useState(view.parte);
  const [tasks, setTasks] = useState(view.tasks);
  const [emptyParte, setEmptyParte] = useState<string[]>(view.emptyParte);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [testMsg, setTestMsg] = useState<Msg>(null);
  const [copyFrom, setCopyFrom] = useState(view.columns[0]?.target ?? 'dueno');
  const [copyTo, setCopyTo] = useState(view.columns[2]?.target ?? '');
  const people = view.columns.filter((c) => c.type !== 'gestor');

  // Aviso del navegador al salir con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const change = <T,>(set: (fn: (prev: T) => T) => void, fn: (prev: T) => T) => {
    set(fn);
    setDirty(true);
    setMsg(null);
  };

  const copyColumn = () => {
    if (!copyFrom || !copyTo || copyFrom === copyTo) return;
    const to = view.columns.find((c) => c.target === copyTo);
    if (!to) return;
    change(setRoutes, (prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) {
        const v = (next[k][copyFrom] ?? '') as Ch;
        // Lo que la persona de destino no puede recibir no se copia (quedaría «sin destinatario»).
        next[k] = { ...next[k], [copyTo]: allowed(to.can, v) ? v : v.includes('email') && to.can.email ? 'email' : v.includes('telegram') && to.can.telegram ? 'telegram' : '' };
      }
      return next;
    });
  };

  /**
   * A8 (plan §2.2): punto de partida en vez de 40 casillas en frío. Hechos al gestor por Telegram y al dueño por correo;
   * estadísticos y de revisión, al gestor (salen en su parte o le interrumpen según la regla); técnicos, al dueño por
   * Telegram. Las demás columnas quedan vacías. No guarda: hay que pulsar «Guardar el reparto».
   */
  const recommended = () => {
    if (dirty && !window.confirm('Se sustituyen todas las casillas de «Quién recibe cada aviso» por el reparto recomendado (las tareas y el parte no cambian). Tus cambios sin guardar en esas casillas se pierden. ¿Seguir?')) return;
    const owner = view.columns.find((c) => c.type === 'dueno');
    change(setRoutes, (prev) => {
      const next = { ...prev };
      for (const g of view.groups) {
        for (const k of g.kinds) {
          const row: Record<string, Ch> = Object.fromEntries(view.columns.map((c) => [c.target, '' as Ch]));
          if (g.key === 'hechos') {
            row.gestor = 'telegram';
            if (owner) row[owner.target] = owner.can.email ? 'email' : '';
          } else if (g.key === 'estadisticos') row.gestor = 'telegram';
          else if (owner) row[owner.target] = 'telegram';
          next[k.kind] = row;
        }
      }
      return next;
    });
    setMsg({ ok: true, text: 'Reparto recomendado puesto en la tabla. Revísalo y pulsa «Guardar el reparto» para aplicarlo.' });
  };

  const save = () =>
    start(async () => {
      const r = await saveAdsRoutingAction({
        routes: Object.entries(routes).flatMap(([kind, cols]) => Object.entries(cols).map(([target, channels]) => ({ kind, target, channels }))),
        people: Object.entries(parte).map(([target, parteChannels]) => ({ target, parteChannels })),
        tasks: Object.entries(tasks).map(([kind, t]) => ({ kind, mode: t.mode, assignee: t.assignee || null, dueDays: t.dueDays ? Number(t.dueDays) : null })),
        emptyParte
      });
      if (r.ok) {
        setDirty(false);
        setMsg({ ok: true, text: 'Reparto guardado. Se aplica a los próximos avisos (y a las tareas del próximo minuto).' });
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });

  const sendTest = () =>
    start(async () => {
      const r = await sendAdsSelfTestAction();
      setTestMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
    });

  const missingAny = useMemo(() => people.some((c) => c.missing.length > 0), [people]);

  return (
    <div className="space-y-6">
      {(view.shadow || view.simulated) && (
        <div role="status" className="rounded-xl border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          {view.simulated ? (
            <>
              <strong className="text-foreground">Modo simulado.</strong> Nunca se envía nada ni se crea ninguna tarea real; la vista previa usa los hallazgos simulados.
            </>
          ) : (
            <>
              <strong className="text-foreground">Modo sombra.</strong> Los avisos están apagados: no se envía nada y no se crea ninguna tarea sola. Las propuestas de tarea sí salen en Hoy para aprobarlas a mano. Se encienden en <Link className="underline" href="/dashboard/ads/ajustes?vista=avisos#avisos">Ajustes → Avisos</Link>.
            </>
          )}
        </div>
      )}

      <Section title="Personas" description="Columnas de la matriz: el dueño, el gestor de cada cuenta (el responsable del servicio de Google Ads del cliente, en su ficha de Operaciones) y cada persona con ficha de equipo. Lo que le falta a cada una para recibir avisos:" actions={<Users className="size-4 text-muted-foreground" aria-hidden />}>
        <ul className="-m-5 divide-y text-sm">
          {view.columns.map((c) => (
            <li key={c.target} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
              <span className="font-medium">{c.name}</span>
              <span className="flex flex-wrap gap-1">
                {c.type === 'gestor' ? (
                  <span className="text-xs text-muted-foreground">Cambia según la cuenta; si la cuenta no tiene responsable, ese aviso va al dueño.</span>
                ) : c.missing.length ? (
                  c.missing.map((m) =>
                    // 12 dic: «sin usuario» lleva a la ficha de la persona en Equipo, donde se enlaza en un clic.
                    m === 'sin usuario' && c.target.startsWith('p:') ? (
                      <span key={m} className="inline-flex items-center gap-1.5">
                        <Badge tone="warning">sin usuario</Badge>
                        <Link href={`/dashboard/equipo/persona/${c.target.slice(2)}`} className="text-xs font-medium underline underline-offset-2">
                          Enlazar
                        </Link>
                      </span>
                    ) : (
                      <Badge key={m} tone="warning">
                        {m}
                      </Badge>
                    )
                  )
                ) : (
                  <Badge tone="success">Telegram y correo listos</Badge>
                )}
              </span>
            </li>
          ))}
        </ul>
        {missingAny && (
          <p className="mt-4 text-xs text-muted-foreground">
            El correo se enlaza en <Link className="underline" href="/dashboard/operaciones/equipo">Operaciones → Equipo</Link>; el Telegram, en <Link className="underline" href="/dashboard/operaciones/telegram">Operaciones → Telegram</Link>. Fuera de las columnas quedan el usuario de pruebas de desarrollo y los usuarios borrados.
          </p>
        )}
      </Section>

      {view.noGestor.length > 0 && (
        <Section title={`Cuentas sin gestor de Google Ads: ${view.noGestor.length}`} description="Lo que repartas al «gestor de la cuenta» de estas cuentas le llega al dueño. El gestor es el responsable del servicio de Google Ads en la ficha del cliente." actions={<TriangleAlert className="size-4 text-warning-strong" aria-hidden />}>
          <ul className="-m-5 divide-y text-sm">
            {view.noGestor.map((a) => (
              <li key={a.accountId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
                <span>
                  <span className="font-medium">{a.name}</span>
                  {a.clientName && <span className="text-muted-foreground"> · {a.clientName}</span>}
                  <span className="text-xs text-muted-foreground"> · {a.reason}</span>
                </span>
                {a.clientId ? (
                  <Link className="text-sm underline" href={`/dashboard/clientes/${a.clientId}`}>
                    Abrir la ficha del cliente
                  </Link>
                ) : (
                  <Link className="text-sm underline" href="/dashboard/ads/ajustes">
                    Vincular el cliente en Ajustes
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Quién recibe cada aviso" description="Por defecto, todo al dueño por Telegram. Un aviso que nadie pueda recibir (casillas vacías o personas sin el canal) va siempre al dueño. El correo no cuenta para el tope de interrupciones al día.">
        <div className="mb-4 flex flex-wrap items-end gap-2 text-sm">
          <span className="text-muted-foreground">Copiar todas las casillas de</span>
          <select aria-label="Copiar de" className={`${sel} w-auto`} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            {view.columns.map((c) => (
              <option key={c.target} value={c.target}>
                {c.name}
              </option>
            ))}
          </select>
          <span className="text-muted-foreground">a</span>
          <select aria-label="Copiar a" className={`${sel} w-auto`} value={copyTo} onChange={(e) => setCopyTo(e.target.value)}>
            <option value="">— elige —</option>
            {view.columns.map((c) => (
              <option key={c.target} value={c.target}>
                {c.name}
              </option>
            ))}
          </select>
          <Button type="button" size="sm" variant="outline" onClick={copyColumn} disabled={!copyTo || copyTo === copyFrom}>
            <Copy aria-hidden /> Copiar
          </Button>
          <span className="text-muted-foreground">o</span>
          <Button type="button" size="sm" variant="outline" onClick={recommended} disabled={pending}>
            <Wand2 aria-hidden /> Reparto recomendado
          </Button>
          <span className="basis-full text-xs text-muted-foreground">Recomendado: los hechos al gestor de la cuenta por Telegram y al dueño por correo; los estadísticos y de revisión, al gestor; los técnicos, al dueño por Telegram. No se guarda hasta pulsar «Guardar el reparto».</span>
        </div>
        {/* ADS-17-RESTO: ~30 tipos de aviso por persona: altura acotada y la cabecera (las personas) fija al desplazar. */}
        <div className="-mx-5 max-h-[65dvh] overflow-auto border-y">
          <table className="w-full text-sm">
            <caption className="sr-only">Quién recibe cada aviso y por qué canal</caption>
            <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-5 py-2 font-medium">Tipo de aviso</th>
                {view.columns.map((c) => (
                  <th key={c.target} scope="col" className="px-2 py-2 font-medium">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.groups.map((g) => (
                <GroupRows key={g.key} group={g} columns={view.columns} routes={routes} disabled={pending} onChange={(kind, target, v) => change(setRoutes, (prev) => ({ ...prev, [kind]: { ...prev[kind], [target]: v } }))} />
              ))}
              <tr className="border-t bg-muted/40">
                <td className="px-5 py-2.5">
                  <div className="font-medium">Parte de la mañana</div>
                  <div className="text-xs text-muted-foreground">Uno al día, a la hora de inicio de cada persona en su zona (el dueño, al empezar el horario de avisos), con solo los tipos que le tocan. El del dueño sale siempre, también sin nada que decidir, con el estado de la herramienta (cuentas comprobadas y cupo).</div>
                </td>
                {view.columns.map((c) =>
                  c.type === 'gestor' ? (
                    <td key={c.target} className="px-2 py-2.5 text-xs text-muted-foreground">
                      Lo recibe cada gestor
                    </td>
                  ) : (
                    <td key={c.target} className="px-2 py-2.5">
                      <select aria-label={`Parte de ${c.name}`} className={sel} value={parte[c.target] ?? ''} disabled={pending} onChange={(e) => change(setParte, (prev) => ({ ...prev, [c.target]: e.target.value as Ch }))}>
                        {OPTIONS.map((o) => (
                          <option key={o.value} value={o.value} disabled={!allowed(c.can, o.value)}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      {c.type === 'persona' && (
                        <label className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={emptyParte.includes(c.target)}
                            disabled={pending}
                            onChange={(e) => change(setEmptyParte, (prev) => (e.target.checked ? [...prev, c.target] : prev.filter((t) => t !== c.target)))}
                          />
                          También sin nada que decidir
                        </label>
                      )}
                    </td>
                  )
                )}
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section
        title="Tareas"
        description="Si el aviso pide una acción, se puede crear la tarea en ClickUp con la lista habitual del cliente, el responsable y la fecha (sin IA). «Con aprobación»: sale en Google Ads → Hoy («Tareas por aprobar»), en Para ti y en tu Telegram. «Automática»: solo en los hechos, con lista habitual y avisos encendidos. Nunca en cuentas sin cliente ni simuladas, y nunca dos tareas de la misma causa. Ojo (A10): «Encargar» desde el hallazgo también resuelve la propuesta y lo puede pulsar cualquiera con permiso de edición; una propuesta sin decidir no caduca (las de más de 24 h salen en la Vista previa de los avisos)."
      >
        <div className="-mx-5 max-h-[65dvh] overflow-auto border-y">
          <table className="w-full text-sm">
            <caption className="sr-only">Tarea que crea cada aviso</caption>
            <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-5 py-2 font-medium">Tipo de aviso</th>
                <th scope="col" className="px-2 py-2 font-medium">Crear tarea</th>
                <th scope="col" className="px-2 py-2 font-medium">Para</th>
                <th scope="col" className="px-2 py-2 font-medium">Plazo (días)</th>
              </tr>
            </thead>
            <tbody>
              {view.groups.map((g) => (
                <TaskRows key={g.key} group={g} tasks={tasks} assignees={view.assignees} disabled={pending} onChange={(kind, patch) => change(setTasks, (prev) => ({ ...prev, [kind]: { ...prev[kind], ...patch } }))} />
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
        <Button type="button" onClick={save} disabled={pending || !dirty}>
          <Save aria-hidden /> Guardar el reparto
        </Button>
        {dirty ? <span className="text-sm text-warning-strong">Hay cambios sin guardar.</span> : <span className="text-sm text-muted-foreground">Todo guardado.</span>}
        <Flash msg={msg} />
      </div>

      <Section title="Vista previa de la última semana" description="Qué le habría llegado a cada persona con el reparto GUARDADO, contando los hallazgos de los últimos 7 días (sin enviar nada), y lo que de verdad salió. Antes del tope de interrupciones al día." actions={<Eye className="size-4 text-muted-foreground" aria-hidden />}>
        <div className="-m-5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="px-5 py-2 font-medium">Persona</th>
                <th className="px-3 py-2 text-right font-medium">Interrupciones (Telegram)</th>
                <th className="px-3 py-2 text-right font-medium">Correos</th>
                <th className="px-3 py-2 text-right font-medium">En el parte</th>
                <th className="px-3 py-2 text-right font-medium">Le llegan por no tener destinatario</th>
                <th className="px-5 py-2 text-right font-medium">Enviados de verdad / fallidos</th>
              </tr>
            </thead>
            <tbody>
              {view.preview.map((p) => (
                <tr key={p.target} className="border-b">
                  <td className="px-5 py-2">{p.name}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.interrupciones}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.correos}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.parte}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{p.fellBack || '—'}</td>
                  <td className="px-5 py-2 text-right tabular-nums">
                    {p.sent} / {p.failed ? <span className="text-destructive">{p.failed}</span> : 0}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {dirty && <p className="mt-4 text-xs text-warning-strong">Guarda el reparto para ver la vista previa con tus cambios.</p>}
        <p className="mt-4 text-xs text-muted-foreground">
          Para los últimos 90 días (con la repetición de Calibración) y para ver qué perderías al cambiar un umbral: <Link className="underline" href="/dashboard/ads/ajustes/previa">Vista previa de los avisos</Link>. Mírala antes de encender los avisos.
        </p>
      </Section>

      <Section title="Enviarme una prueba" description="Un aviso de prueba solo a ti, por Telegram y por correo si los tienes. Nunca a otra persona." actions={<Send className="size-4 text-muted-foreground" aria-hidden />}>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={sendTest} disabled={pending || !view.me}>
            <Send aria-hidden /> Enviarme una prueba
          </Button>
          {!view.me && <span className="text-sm text-muted-foreground">Tu usuario no tiene ficha de equipo enlazada: enlázala en Operaciones → Equipo.</span>}
          <Flash msg={testMsg} />
        </div>
      </Section>
    </div>
  );
}

function GroupRows({
  group,
  columns,
  routes,
  disabled,
  onChange
}: {
  group: AvisosAdminView['groups'][number];
  columns: AvisosAdminView['columns'];
  routes: AvisosAdminView['routes'];
  disabled: boolean;
  onChange: (kind: string, target: string, v: Ch) => void;
}) {
  return (
    <>
      <tr className="border-b bg-muted/40">
        <td colSpan={columns.length + 1} className="px-5 py-2">
          <span className="font-semibold">{group.label}</span> <span className="text-xs text-muted-foreground">· {group.help}</span>
        </td>
      </tr>
      {group.kinds.map((k) => (
        <tr key={k.kind} className="border-b align-top">
          <td className="px-5 py-2">
            <div>{k.label}</div>
            {k.warning && <div className="mt-0.5 text-xs text-warning-strong">{k.warning}</div>}
          </td>
          {columns.map((c) => (
            <td key={c.target} className="px-2 py-2">
              <select aria-label={`${k.label} · ${c.name}`} className={sel} value={routes[k.kind]?.[c.target] ?? ''} disabled={disabled} onChange={(e) => onChange(k.kind, c.target, e.target.value as Ch)}>
                {OPTIONS.map((o) => (
                  <option key={o.value} value={o.value} disabled={!allowed(c.can, o.value)}>
                    {o.label}
                    {!allowed(c.can, o.value) ? ' (no disponible)' : ''}
                  </option>
                ))}
              </select>
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function TaskRows({
  group,
  tasks,
  assignees,
  disabled,
  onChange
}: {
  group: AvisosAdminView['groups'][number];
  tasks: AvisosAdminView['tasks'];
  assignees: AvisosAdminView['assignees'];
  disabled: boolean;
  onChange: (kind: string, patch: Partial<AvisosAdminView['tasks'][string]>) => void;
}) {
  return (
    <>
      <tr className="border-b bg-muted/40">
        <td colSpan={4} className="px-5 py-2 font-semibold">
          {group.label}
        </td>
      </tr>
      {group.kinds.map((k) => {
        const t = tasks[k.kind] ?? { mode: 'no', assignee: 'gestor', dueDays: '' };
        const tech = group.key === 'tecnicos';
        return (
          <tr key={k.kind} className="border-b align-top">
            <td className="px-5 py-2">
              <div>{k.label}</div>
              {k.autoBlocked && !tech && <div className="mt-0.5 text-xs text-muted-foreground">Automática no disponible: {k.autoBlocked}</div>}
            </td>
            <td className="px-2 py-2">
              {tech ? (
                <span className="text-xs text-muted-foreground">{k.autoBlocked}</span>
              ) : (
                <select aria-label={`Tarea · ${k.label}`} className={sel} value={t.mode} disabled={disabled} onChange={(e) => onChange(k.kind, { mode: e.target.value })}>
                  {MODES.map((m) => (
                    <option key={m.value} value={m.value} disabled={m.value === 'automatica' && Boolean(k.autoBlocked)}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            </td>
            <td className="px-2 py-2">
              {!tech && (
                <select aria-label={`Responsable · ${k.label}`} className={sel} value={t.assignee} disabled={disabled || t.mode === 'no'} onChange={(e) => onChange(k.kind, { assignee: e.target.value })}>
                  {assignees.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </select>
              )}
            </td>
            <td className="px-2 py-2">
              {!tech && <Input aria-label={`Plazo · ${k.label}`} className="h-8 w-20" inputMode="numeric" placeholder="del cliente" value={t.dueDays} disabled={disabled || t.mode === 'no'} onChange={(e) => onChange(k.kind, { dueDays: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) })} />}
            </td>
          </tr>
        );
      })}
    </>
  );
}
