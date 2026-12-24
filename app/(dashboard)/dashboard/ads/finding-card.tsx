'use client';
import { PpcContext } from './ppc-context';
import { findingChange } from '@/lib/ads/ppc-context';
import { RequestReview } from './_piloto/review-request';

// Un hallazgo de Google Ads con su evidencia, los días que lleva abierto y las respuestas del gestor (investigación 7.4).
// Las respuestas que lo necesitan piden motivo, fecha o días antes de guardar; después se dice qué pasa con el hallazgo
// y la página se recarga. Quien solo puede ver (lector) ve el hallazgo sin botones.
// U8 (revisión del 29 nov): tres respuestas a la vista y las demás en «Otra respuesta», con su explicación en texto (no solo al pasar
// el ratón). «Guardar como caso de oro» solo en los cerrados. G4: enlace a Google Ads desde lib/ads/links.ts, con el número
// para comprobar arriba mientras el enlace profundo no se verifique con una sesión real (U5).
import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ExpertAsk } from './expert-ask';
import { ChevronDown, CircleAlert, CircleCheck, CircleDashed, Clock, ExternalLink, Info, RotateCcw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { reopenAdsFindingAction, respondAdsFindingAction } from '@/lib/ads/actions';
import type { FindingView } from '@/lib/ads/views';
import { primaryResponses, RESPONSE_OPTIONS as OPTIONS, type ResponseKey } from '@/lib/ads/hoy-cartera';
import { importeTexto } from '@/lib/ads/tareas-v2';
import { adsDeepLink } from '@/lib/ads/links';
import { guiaDe } from '@/lib/ads/finding-guide';
import { day as fmtDay, money, when as fmtDate } from '@/lib/ads/format';
import { FYI_SEEN_BUTTON } from '@/lib/ads/glossary';
import { AccountIdCopy } from './account-id-copy';
import { GoldenFromFinding } from './golden-cases';
import { OPEN_FINDING_EVENT } from './bandeja-index';

const SEVERITY_TONE = { alta: 'danger', media: 'warning', baja: 'neutral' } as const;
// Piloto (F9): la gravedad también en texto (para lectores de pantalla), no solo en el color de la insignia.
const SEVERITY_WORD: Record<string, string> = { alta: 'alta', media: 'media', baja: 'baja' };
// Tanda 2 del recorte (12 dic): la gravedad también por forma, no solo por color (quien no distingue rojo y naranja).
const SEVERITY_ICON = { alta: TriangleAlert, media: CircleAlert, baja: Info } as const;

function SeverityBadge({ f }: { f: FindingView }) {
  const Icon = SEVERITY_ICON[f.severity as keyof typeof SEVERITY_ICON] ?? Info;
  return (
    <Badge className="max-w-full whitespace-normal text-left [overflow-wrap:anywhere]" tone={SEVERITY_TONE[f.severity as keyof typeof SEVERITY_TONE] ?? 'neutral'}>
      <Icon className="size-3.5" aria-hidden />
      <span className="sr-only">gravedad {SEVERITY_WORD[f.severity] ?? f.severity}: </span>
      {f.kindLabel}
    </Badge>
  );
}

/** «Sin comprobar» es un estado, no un aviso: gris con su icono, igual en toda la herramienta (PA-06). */
function UncheckedBadge({ children }: { children: React.ReactNode }) {
  return (
    <Badge tone="neutral">
      <CircleDashed className="size-3" aria-hidden />
      {children}
    </Badge>
  );
}

// 5C (glosario y formato comunes): fechas, importes y nombres de las respuestas salen de lib/ads/format.ts y
// lib/ads/glossary.ts. «Para que lo sepas» lleva un solo botón, «Visto» (T2); si el hallazgo ya tiene una tarea propuesta
// esperando aprobación, la tarjeta lo dice y enlaza a ella.
export function FindingCard({
  f,
  canEdit,
  showAccount = true,
  canGolden,
  proposal = null,
  compact = false,
  defaultExpanded = false,
  guideOpen = false
}: {
  f: FindingView;
  canEdit: boolean;
  showAccount?: boolean;
  /** Paso 5: «Guardar como caso de oro» (también en los cerrados, que ya tienen desenlace). */
  canGolden?: boolean;
  /** 5C: tarea propuesta pendiente de aprobar para este hallazgo (`href` lleva a «Tareas por aprobar»). */
  proposal?: { href: string; away?: boolean } | null;
  /**
   * Piloto PA-PRES-01 (G1): la tarjeta nace en una fila (tipo, título, cuenta, dinero en riesgo y días) y se despliega en el
   * sitio con un clic o Intro. Desplegada es la tarjeta de siempre. Solo se pliega si lo pide quien la usa, y nunca con una
   * respuesta a medias o un mensaje a la vista.
   */
  compact?: boolean;
  /** Recorte del 12 dic (H2): una tarjeta compacta que nace abierta (la primera urgente de Hoy). */
  defaultExpanded?: boolean;
  /**
   * Recorte del 12 dic (H1, skill contenido-interfaz): «Por qué importa» y «Qué hacer» son la receta genérica del tipo de
   * hallazgo; van plegados en «Cómo se resuelve» y solo nacen abiertos en la pantalla del hallazgo.
   */
  guideOpen?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState<ResponseKey | null>(null);
  const [more, setMore] = useState(false);
  const [reason, setReason] = useState('');
  const [until, setUntil] = useState('');
  const [days, setDays] = useState('7');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; url?: string | null } | null>(null);
  const [expanded, setExpanded] = useState(!compact || defaultExpanded);
  // Revisor (12 dic): si al responder la primera esta pasa a ser la primera urgente, se abre.
  useEffect(() => {
    if (defaultExpanded) setExpanded(true);
  }, [defaultExpanded]);
  // E5: la bandeja de Hoy pide desplegar esta tarjeta al elegirla en su lista.
  useEffect(() => {
    const onOpen = (e: Event) => {
      if ((e as CustomEvent<{ id: string }>).detail?.id === f.id) setExpanded(true);
    };
    window.addEventListener(OPEN_FINDING_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_FINDING_EVENT, onOpen);
  }, [f.id]);
  const guide = guiaDe(f.kind, f.accountType ?? null) ?? null;
  const change = canEdit ? findingChange(f) : null;
  const live = f.status === 'abierto' || f.status === 'silenciado';
  const option = OPTIONS.find((o) => o.key === open);
  // Revisor: una cuenta simulada no existe en Google Ads: sin enlace.
  const link = f.customerId && !f.simulated ? adsDeepLink({ customerId: f.customerId, view: f.campaignName ? 'campanas' : 'resumen' }) : null;
  const noPostpones = (k: ResponseKey) => k === 'posponer' && f.postponesLeft === 0;
  const primary = primaryResponses(f.fyi);
  const buttonLabel = (k: ResponseKey) => (f.fyi && k === 'ya_lo_sabia' ? FYI_SEEN_BUTTON : OPTIONS.find((o) => o.key === k)!.label);

  const send = (key: ResponseKey) =>
    start(async () => {
      const r = await respondAdsFindingAction(f.id, key, { reason: reason || null, until: until || null, days: key === 'posponer' ? Number(days) : null });
      if (r.ok) {
        setMsg({ ok: true, text: r.message, url: r.taskUrl });
        setOpen(null);
        setReason('');
        setUntil('');
        // Piloto PA-PRES-01 (I5): la tarjeta respondida puede irse a otra vista (En espera); el aviso de la página
        // (MovedNotice) lo dice con «Ver» y «Deshacer».
        window.dispatchEvent(new CustomEvent('ads:hallazgo-respondido', { detail: { id: f.id, title: f.title, label: buttonLabel(key), key } }));
        router.refresh();
      } else setMsg({ ok: false, text: r.error });
    });

  // U3: deshacer la última respuesta (silenciado) o reabrir un descartado. Lo que cerró la herramienta no se reabre.
  const reopen = () =>
    start(async () => {
      if (f.status === 'descartado' && !confirm('Vuelve a la bandeja como abierto y se quita el descarte de esta causa. ¿Reabrir?')) return;
      const r = await reopenAdsFindingAction(f.id);
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  const lastResp = f.responses[f.responses.length - 1];
  const lastReopen = f.reopened[f.reopened.length - 1];
  const undoable = (f.status === 'silenciado' || f.status === 'descartado') && Boolean(lastResp) && (!lastReopen || lastReopen.at < lastResp.at);

  const choose = (key: ResponseKey) => {
    setMsg(null);
    const o = OPTIONS.find((x) => x.key === key)!;
    if (!o.needs) send(key);
    else setOpen(open === key ? null : key);
  };

  if (compact && !expanded) {
    return (
      <article id={`h-${f.id}`} tabIndex={-1} className="scroll-mt-20 rounded-lg border bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <button type="button" aria-expanded={false} onClick={() => setExpanded(true)} className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2.5 text-left text-sm hover:bg-muted/50">
          <ChevronDown className="size-4 shrink-0 -rotate-90 text-muted-foreground" aria-hidden />
          <SeverityBadge f={f} />
          {f.overdue && <Badge tone="danger">Vencido</Badge>}
          {/* F8: «sin comprobar no es bien» y la tarea propuesta, también con la tarjeta plegada. */}
          {f.uncheckedSince && live && <UncheckedBadge>sin comprobar</UncheckedBadge>}
          {proposal && live && <Badge tone="info">tarea propuesta</Badge>}
          <span className="min-w-0 basis-full font-medium text-pretty [overflow-wrap:anywhere] sm:flex-[1_1_16rem]">{f.title}</span>
          <span className="min-w-0 max-w-full text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {[showAccount ? f.accountName : null, f.campaignName, f.exposure !== null ? importeTexto(money(f.exposure, f.currency), f.importe) : null, f.daysOpen === 0 ? 'abierto hoy' : `${f.daysOpen} día${f.daysOpen > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
          </span>
        </button>
      </article>
    );
  }

  return (
    <article id={`h-${f.id}`} tabIndex={-1} className="scroll-mt-20 rounded-lg border bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {compact && (
        <button type="button" aria-expanded onClick={() => setExpanded(false)} disabled={Boolean(open) || Boolean(msg) || pending} className="-mt-1 mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50">
          <ChevronDown className="size-3.5" aria-hidden /> Plegar
        </button>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <SeverityBadge f={f} />
            {f.fyi && <Badge tone="info">Para que lo sepas</Badge>}
            {f.recipient === 'tecnico' && <Badge tone="outline">Responsable técnico</Badge>}
            {f.overdue && <Badge tone="danger">Vencido</Badge>}
            {f.status === 'resuelto' && <Badge tone="success">Resuelto{f.resolvedAt ? ` el ${fmtDay(f.resolvedAt)}` : ''}</Badge>}
            {f.status === 'descartado' && <Badge tone="neutral">Descartado</Badge>}
            {f.status === 'silenciado' && !f.overdue && f.silencedUntil && <Badge tone="neutral">Silenciado hasta el {fmtDay(f.silencedUntil)}</Badge>}
            {f.uncheckedSince && live && <UncheckedBadge>sin comprobar desde {fmtDay(f.uncheckedSince)}</UncheckedBadge>}
            {live && !f.uncheckedSince && <span className="text-xs text-muted-foreground">Detectado por última vez el {fmtDate(f.lastSeenAt)}</span>}
          </div>
          <h3 className="text-sm font-semibold text-pretty">{f.title}</h3>
          {showAccount && (f.accountName || f.campaignName) && (
            <p className="text-xs text-muted-foreground">
              {f.accountId ? (
                <>
                  <Link className="underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${f.accountId}`}>
                    {f.accountName}
                  </Link>
                  {' · '}
                  <ExpertAsk accountId={f.accountId} accountName={f.accountName} section="hoy" compact />
                </>
              ) : (
                f.accountName
              )}
              {f.campaignName ? ` · ${f.campaignName}` : ''}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3" aria-hidden /> {f.daysOpen === 0 ? 'abierto hoy' : `${f.daysOpen} día${f.daysOpen > 1 ? 's' : ''} abierto`}
          </span>
          {f.exposure !== null && <span>{importeTexto(money(f.exposure, f.currency), f.importe)}</span>}
          {/* Paso 6: la pantalla Hallazgo (evidencia, lo descartado, lo que no se pudo comprobar y enlace a Google Ads). */}
          <Link className="inline-flex min-h-6 items-center underline underline-offset-2" href={`/dashboard/ads/hallazgos/${f.id}`}>
            Abrir el hallazgo
          </Link>
          {/* Pestaña Datos: las fechas y la campaña de la evidencia, para comprobar lo que dice el hallazgo. */}
          {f.datosHref && (
            <Link className="inline-flex min-h-6 items-center underline underline-offset-2" href={f.datosHref}>
              Ver estos datos
            </Link>
          )}
        </div>
      </div>

      {/* Recorte del 12 dic (skill contenido-interfaz): la evidencia del caso, a la vista y sin rótulo; la receta genérica del
          tipo (lib/ads/finding-guide.ts), plegada en «Cómo se resuelve» (abierta en la pantalla del hallazgo). */}
      {f.lines.length > 0 && (
        <ul data-evidencia="" className="mt-2 list-disc space-y-0.5 pl-5 text-sm">
          {f.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
      {guide && (
        <details open={guideOpen || undefined} className="group mt-2 text-sm">
          <summary className="inline-flex min-h-6 cursor-pointer items-center gap-1 font-medium text-muted-foreground hover:text-foreground">
            <ChevronDown className="size-3.5 -rotate-90 transition-transform group-open:rotate-0" aria-hidden /> Cómo se resuelve
          </summary>
          <div className="mt-1 space-y-2 pl-5">
            <p>{guide.why}</p>
            <ol className="list-decimal space-y-1 pl-5">
              {guide.steps.map((st, i) => (
                <li key={i}>{st}</li>
              ))}
            </ol>
          </div>
        </details>
      )}
      {f.related.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Incluye: {f.related.join(' · ')}</p>}
      {proposal && live && (
        <p className="mt-2 text-xs">
          <Link className="font-medium text-foreground underline underline-offset-2" href={proposal.href}>
            Tarea propuesta, pendiente de aprobar {proposal.away ? '→ Por hacer' : '↓'}
          </Link>{' '}
          <span className="text-muted-foreground">· no crees otra</span>
        </p>
      )}

      {link && (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <a className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-2" href={link.url} target="_blank" rel="noreferrer noopener">
            {link.label}
            {f.campaignName && !link.deep ? ` (busca la campaña «${f.campaignName}»)` : ''} <ExternalLink className="size-3" aria-hidden />
          </a>
          {/* En la ficha de la cuenta (showAccount={false}) la cabecera ya tiene el número con «Copiar»: no se repite. */}
          {showAccount && !link.deep && link.checkAccount && (
            <>
              <span>comprueba la cuenta:</span>
              <AccountIdCopy label={link.checkAccount} />
            </>
          )}
        </div>
      )}

      {(f.responses.length > 0 || f.reopened.length > 0) && (
        <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
          {[...f.responses.map((r) => ({ at: r.at, node: <><span className="font-medium text-foreground">{r.label}</span>{r.user ? ` (${r.user})` : ''}{r.until ? ` · hasta el ${r.until}` : ''}{r.reason ? ` · «${r.reason}»` : ''}</> })), ...f.reopened.map((x) => ({ at: x.at, node: <><span className="font-medium text-foreground">Reabierto</span>{x.by ? ` (${x.by})` : ''}{x.undid ? ` · deshizo «${x.undid}»` : ''}</> }))]
            .sort((a, b) => a.at.localeCompare(b.at))
            .map((e, i) => (
              <li key={i}>
                {fmtDate(e.at)} · {e.node}
              </li>
            ))}
        </ul>
      )}

      {canEdit && undoable && lastResp && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span>
            Marcado como <strong>{lastResp.label}</strong>
            {lastResp.user ? ` por ${lastResp.user}` : ''} el {fmtDate(lastResp.at)}
            {f.status === 'descartado' ? ' (descartado: no se vuelve a avisar de esta causa)' : ''}
          </span>
          <Button size="sm" variant="outline" disabled={pending} onClick={reopen}>
            <RotateCcw aria-hidden /> {f.status === 'descartado' ? 'Reabrir' : 'Deshacer'}
          </Button>
        </div>
      )}

      {change && f.accountId && <PpcContext account={{id:f.accountId,name:f.accountName??f.customerId??f.accountId,simulated:f.simulated}}
        {...change} source={{title:f.title,lines:[...f.lines, `Última comprobación · ${fmtDate(f.lastSeenAt)}`]}}/>}
      {canEdit && live && f.accountId && <RequestReview kind="hallazgo" sourceId={f.id} pause={f.kind==='landing_caida'}/>}
      {canEdit && live && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Responder al hallazgo">
            {primary.map((k) => (
              <Button key={k} size="sm" variant={open === k ? 'default' : 'outline'} disabled={pending} onClick={() => choose(k)}>
                {buttonLabel(k)}
              </Button>
            ))}
            <Button size="sm" variant={more ? 'secondary' : 'ghost'} aria-expanded={more} onClick={() => setMore(!more)}>
              Otra respuesta <ChevronDown className={more ? 'rotate-180 transition-transform' : 'transition-transform'} aria-hidden />
            </Button>
          </div>
          {/* U26, recortada el 12 dic: lo que hace «Visto», a la vista y en cuatro palabras. */}
          {f.fyi && <p className="text-xs text-muted-foreground">«{FYI_SEEN_BUTTON}»: no vuelve en 7 días</p>}
          {more && (
            <ul className="space-y-1.5 rounded-md border p-2" aria-label="Otras respuestas">
              {OPTIONS.filter((o) => !primary.includes(o.key)).map((o) => (
                <li key={o.key} className="flex flex-wrap items-center gap-2 text-xs">
                  <Button size="sm" variant={open === o.key ? 'default' : 'outline'} className="min-w-44 justify-start" disabled={pending || noPostpones(o.key)} onClick={() => choose(o.key)}>
                    {o.label}
                  </Button>
                  <span className="min-w-0 flex-1 text-muted-foreground">{noPostpones(o.key) ? 'Ya se pospuso dos veces: decide o descártalo con un motivo.' : o.hint}</span>
                </li>
              ))}
            </ul>
          )}
          {option && (
            <form
              className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/40 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                send(option.key);
              }}
            >
              <p className="w-full text-xs text-muted-foreground">{option.hint}</p>
              {option.needs === 'reason' && (
                <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs">
                  Motivo *
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required placeholder="Una frase" />
                </label>
              )}
              {(option.needs === 'until' || option.needs === 'untilOptional') && (
                <label className="flex flex-col gap-1 text-xs">
                  {option.needs === 'until' ? 'Hasta el *' : 'Entrega (opcional; si no, 7 días)'}
                  <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} required={option.needs === 'until'} />
                </label>
              )}
              {option.needs === 'days' && (
                <label className="flex flex-col gap-1 text-xs">
                  Días *
                  <select className="h-9 rounded-md border bg-background px-2 text-sm" value={days} onChange={(e) => setDays(e.target.value)}>
                    <option value="1">1 día</option>
                    <option value="7">7 días</option>
                    <option value="28">28 días</option>
                  </select>
                  <span className="text-muted-foreground">Quedan {f.postponesLeft} de 2</span>
                </label>
              )}
              <Button type="submit" size="sm" disabled={pending}>
                Guardar «{option.label.replace(/…$/, '')}»
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(null)}>
                Cancelar
              </Button>
            </form>
          )}
        </div>
      )}
      {/* U8: el caso de oro necesita un desenlace: solo en los cerrados. */}
      {!live && (canGolden ?? canEdit) && <GoldenFromFinding findingId={f.id} kind={f.kind} />}
      {msg && (
        <p role="status" className={msg.ok ? 'mt-2 flex items-start gap-1.5 text-sm text-success' : 'mt-2 flex items-start gap-1.5 text-sm text-destructive'}>
          {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>
            {msg.text}
            {msg.url && (
              <>
                {' '}
                <a className="underline" href={msg.url} target="_blank" rel="noreferrer">
                  Abrir la tarea
                </a>
              </>
            )}
          </span>
        </p>
      )}
    </article>
  );
}
