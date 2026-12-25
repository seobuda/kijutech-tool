// Google Ads · Cuenta · guion de revisión (investigación 7.1): los 7 puntos que el gestor necesita el día de la revisión
// profunda en vez de abrir ocho tableros. 1-3 arriba (medición, ritmo y CPL, qué cambió); el 4 es la auditoría y el 5 el
// margen (secciones propias de la ficha: U7 fusionó los dos «5»), y 6-7 abajo (terceros y cerrar). Los textos remiten a la
// sección de la ficha donde está cada cosa, nunca a un paso del plan de trabajo (U11).
import { motivoSinRitmo } from '@/lib/ads/cartera-rules';
import { AlertTriangle, CalendarClock, FileText, Gauge, History, Users } from 'lucide-react';
import { Badge } from '@/components/ui/page';
import type { AccountDetail } from '@/lib/ads/views';
import { resumenHref } from '@/lib/ads/vistas';
import { MEASUREMENT_TITLE } from '@/lib/ads/glossary';
import { cplCell, cplText } from '@/lib/ads/cpl-display';
import { palabras } from '@/lib/ads/palabras-tipo';
import type { ScriptView } from '@/lib/ads/revision-views';
import { AddPendingForm, CloseReviewForm, NoticeDraft, PendingButtons } from './revision-ui';
import { conDatosHasta, day as fmtDay, money as fmtMoney, num as fmtNum, when as fmtWhen } from '@/lib/ads/format';

const money = (v: number | null | undefined, cur: string | null) => fmtMoney(v, cur);
const when = (iso: string) => fmtWhen(iso);
const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: 'sin identificar' };
const QUALITY: Record<string, string> = { crm: 'medido en CRM', cliente: 'declarado por el cliente', sector: 'supuesto de sector' };

function Point({ n, title, icon: Icon, children, later }: { n: number; title: string; icon: typeof Gauge; children: React.ReactNode; later?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-muted text-xs">{n}</span>
        <Icon className="size-4 text-muted-foreground" aria-hidden />
        {title}
        {later && <Badge tone="neutral">{later}</Badge>}
      </h3>
      <div className="space-y-2 text-sm">{children}</div>
    </div>
  );
}

export function ScriptTop({ s, d }: { s: ScriptView; d: AccountDetail }) {
  const r = d.row;
  const cur = s.currency;
  const w = palabras(s.tipo ?? null);
  const tienda = s.tipo === 'tienda';
  const measurementFinding = d.findings.find((f) => f.kind === 'medicion_rota' && (f.status === 'abierto' || f.status === 'silenciado'));
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Point n={1} title="¿Está sana la medición?" icon={Gauge}>
        {!r ? (
          <p className="text-muted-foreground">Sin datos de la cuenta todavía.</p>
        ) : r.measurement === 'rota' ? (
          <p>
            <Badge tone="danger">Rota</Badge> {measurementFinding && <a className="underline" href={resumenHref(d.account.id, 'estado', 'hallazgos')}>Ver el hallazgo</a>}
          </p>
        ) : r.measurement === 'sana' ? (
          <p>
            <Badge tone="success">Sana</Badge> {r.measurementNote ?? 'las conversiones llegan como siempre.'}
          </p>
        ) : (
          <p>
            <Badge tone="neutral">{MEASUREMENT_TITLE[r.measurement] ?? MEASUREMENT_TITLE.no_comprobado}</Badge> {r.measurementNote ?? ''}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {tienda ? 'Conciliación con el CRM' : 'Conciliación con el CRM y entrega del lead'}: en{' '}
          <a className="underline underline-offset-2" href="#despues-del-clic">
            Después del clic
          </a>
          .
        </p>
      </Point>
      <Point n={2} title={tienda ? '¿Vamos en ritmo de gasto y en coste por venta?' : '¿Vamos en ritmo de gasto y en objetivo de CPL?'} icon={CalendarClock}>
        {r ? (
          <>
            <p>
              Gasto: <strong>{money(r.spentMonth, cur)}</strong>{r.projection !== null && !motivoSinRitmo(r) && <>; proyección <strong>{money(r.projection, cur)}</strong>{conDatosHasta(r.paceHasta)}{r.paceHasta ? ',' : ''}</>}
              {r.reference ? ` frente a ${money(r.reference.amount, cur)} ${r.reference.mode === 'acuerdo' ? 'pactados' : 'de la suma de presupuestos (sin acuerdo)'}` : ''}
              {r.paceRatio !== null && !motivoSinRitmo(r) && (
                <>
                  {' '}
                  <Badge tone={Math.abs(r.paceRatio - 1) > r.paceBand ? 'warning' : 'success'}>
                    {r.paceRatio >= 1 ? '+' : ''}
                    {Math.round((r.paceRatio - 1) * 100)} %
                  </Badge>
                </>
              )}
              {' '}
              <span className="text-xs text-muted-foreground">(incluye días que aún no cuentan)</span>
              {motivoSinRitmo(r) && `. ${motivoSinRitmo(r)!.frase}`}
            </p>
            <p>
              {tienda ? `${w.coste}, 30 días` : 'CPL 30 días'}:{' '}
              {(() => {
                // U4: gastar sin leads, en rojo; «sin datos» y «sin comprobar» no son un CPL vacío.
                const c = cplText(cplCell(r), (v) => money(v, cur), tienda);
                return (
                  <>
                    <strong className={c.tone === 'danger' ? 'text-destructive' : ''}>{c.text}</strong>
                    {c.note && <span className="text-xs text-warning-strong"> ({c.note})</span>}
                  </>
                );
              })()}{' '}
              {r.target ? (r.target.kind === 'linea_base' ? `frente a su línea base ${money(r.target.value, cur)} (sin objetivo de negocio)` : `frente a ${money(r.target.value, cur)} ${r.target.kind === 'provisional' ? 'provisional (supuesto)' : 'pactado'}`) : '(sin referencia)'}
              {s.goal.quality && r.target?.kind !== 'linea_base' && <span className="text-xs text-muted-foreground"> · {QUALITY[s.goal.quality] ?? s.goal.quality}</span>}
            </p>
            {s.forecast && s.forecast.p50 !== null ? (
              <p className="text-xs text-muted-foreground">
                Previsión del mes completo: {s.forecast.p10}-{s.forecast.p90} {w.varios} (lo más probable {s.forecast.p50}){s.forecast.retro ? ', reconstruida' : ''}.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">Sin previsión para este mes (se hace sola desde el día −5 del anterior).</p>
            )}
            <p className="text-xs text-muted-foreground">
              {s.monthConv !== null && s.monthPeriod
                ? `${w.Varios} del ${fmtDay(s.monthPeriod.from)} al ${fmtDay(s.monthPeriod.to)}, sin los 2 últimos días: ${fmtNum(s.monthConv)}.`
                : `${w.Varios}: datos maduros pendientes.`}
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">Sin datos de la cuenta todavía.</p>
        )}
      </Point>
      <Point n={3} title="¿Qué cambió desde la última revisión?" icon={History}>
        <p>
          {s.sinceReview.total ? (
            <>
              {s.sinceReview.total} cambio(s) desde el {when(s.sinceReview.since)}:{' '}
              {Object.entries(s.sinceReview.byActor)
                .map(([k, v]) => `${v} de ${ACTOR[k] ?? k}`)
                .join(', ')}
              .
            </>
          ) : (
            `Ningún cambio desde el ${when(s.sinceReview.since)}.`
          )}
        </p>
        {s.sinceReview.lines.length > 0 && (
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {s.sinceReview.lines.map((l, i) => (
              <li key={i}>
                {when(l.at)} · <Badge tone={l.actor === 'agencia' ? 'outline' : 'warning'}>{ACTOR[l.actor] ?? l.actor}</Badge> {l.text}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          La{' '}
          <a className="underline underline-offset-2" href="#cambios">
            línea de tiempo completa
          </a>{' '}
          está justo debajo. Formularios de la web y cierres del cliente: en{' '}
          <a className="underline underline-offset-2" href="#despues-del-clic">
            Después del clic
          </a>
          .
        </p>
      </Point>
    </div>
  );
}

/** Punto 5 del guion (escalar lo limitado por presupuesto con el CPL en objetivo), dentro de la sección «5 · margen». */
export function ScriptMargin({ s }: { s: ScriptView }) {
  return s.margin.blocked ? (
    <p className="text-sm">
      <AlertTriangle className="mr-1 inline size-4 text-warning-strong" aria-hidden />
      {s.margin.blocked}
    </p>
  ) : s.margin.items.length ? (
    <ul className="space-y-1 text-sm">
      {s.margin.items.map((m, i) => (
        <li key={i}>
          <strong>{m.name}:</strong> {m.line}
        </li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted-foreground">Ninguna campaña limitada por presupuesto con el {s.tipo === 'tienda' ? 'coste por venta' : 'CPL'} dentro del objetivo. Nada que escalar ahora.</p>
  );
}

export function ScriptBottom({ s, d, canEdit, levelLabel, unread, cierreFuera = false }: { s: ScriptView; d: AccountDetail; canEdit: boolean; /** El formulario de cierre ya está en otra parte de la pantalla (Revisión v2: tras los 4 pasos). */ cierreFuera?: boolean; levelLabel: string; unread: { audit: boolean; plan: boolean } }) {
  const a = d.account;
  const canSend = !a.simulated && Boolean(a.clientId);
  const cannotSend = a.simulated ? 'Cuenta simulada: el aviso es de muestra y no se envía a nadie.' : !a.clientId ? 'La cuenta no tiene cliente vinculado.' : null;
  return (
    <div className="space-y-3">
      <Point n={6} title="¿Qué se espera de terceros?" icon={Users}>
        {s.thirdParties.pendings.length === 0 && s.thirdParties.waiting.length === 0 ? (
          <p className="text-muted-foreground">Nada pendiente del cliente, de web ni de SEO.</p>
        ) : (
          <ul className="divide-y">
            {s.thirdParties.pendings.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  {p.overdue && <Badge tone="danger">vencido</Badge>} {p.title}{' '}
                  <span className="text-xs text-muted-foreground">
                    · pedido el {p.askedOn}
                    {p.askedTo ? ` a ${p.askedTo}` : ''}
                    {p.dueOn ? ` · para el ${p.dueOn}` : ''}
                  </span>
                </span>
                {canEdit && <PendingButtons id={p.id} item={p} />}
              </li>
            ))}
            {s.thirdParties.waiting.map((w) => (
              <li key={w.id} className="py-1.5">
                <Badge tone="info">{w.response}</Badge> {w.title}
                {w.until && <span className="text-xs text-muted-foreground"> · hasta {when(w.until)}</span>}
              </li>
            ))}
          </ul>
        )}
        {canEdit && <AddPendingForm accountId={a.id} />}
        {s.notices.length > 0 && (
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer font-medium">Avisar al cliente de algo suyo roto ({s.notices.length})</summary>
            <p className="my-2 text-xs text-muted-foreground">Borrador sin jerga. «Pasar a aprobación» lo deja en «Para ti»: no sale nada hasta que alguien lo apruebe.</p>
            <div className="space-y-4">
              {s.notices.map((n) => (
                <div key={n.findingId}>
                  <p className="mb-1 text-xs text-muted-foreground">Por el hallazgo: {n.title}</p>
                  {canEdit ? <NoticeDraft findingId={n.findingId} subject={n.subject} body={n.body} canSend={canSend} cannotSend={cannotSend} /> : <pre className="whitespace-pre-wrap text-xs">{n.body}</pre>}
                </div>
              ))}
            </div>
          </details>
        )}
      </Point>

      <Point n={7} title="Cerrar la revisión" icon={FileText}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={s.churn.level === 'rojo' ? 'danger' : s.churn.level === 'ambar' ? 'warning' : s.churn.statsPending ? 'neutral' : 'success'}>Riesgo de baja: {s.churn.level === 'verde' && s.churn.statsPending ? 'pendiente de datos' : s.churn.label}</Badge>
          {s.churn.signals.map((x) => (
            <span key={x.key} className="text-xs text-muted-foreground">
              · {x.label}
            </span>
          ))}
        </div>
        {s.churn.statsPending && <p className="text-xs text-muted-foreground">Datos maduros pendientes: el riesgo puede no reflejar todas las señales.</p>}
        {d.row && (
          <p>
            {d.row.lastReview ? `Última: ${when(d.row.lastReview.at)}${d.row.lastReview.by ? ` por ${d.row.lastReview.by}` : ''}.` : 'Nunca revisada.'} {d.row.nextReview ? `Próxima: ${d.row.nextReview}.` : ''} {d.row.reviewOverdue && <Badge tone="warning">toca revisar</Badge>}
            <span className="text-xs text-muted-foreground"> · Este mes: {Math.round(s.minutesMonth / 6) / 10} h registradas.</span>
          </p>
        )}
        {cierreFuera ? <p className="text-sm text-muted-foreground">Se termina arriba, al completar los 4 pasos.</p> : canEdit ? <CloseReviewForm accountId={a.id} suggestedNext={d.suggestedNextReview} levelLabel={levelLabel} unread={unread} /> : <p className="text-xs text-muted-foreground">Hace falta permiso de edición para marcarla revisada.</p>}
        {d.reviews.length > 0 && (
          <details>
            <summary className="cursor-pointer text-xs text-muted-foreground">Revisiones anteriores ({d.reviews.length})</summary>
            <ul className="mt-2 divide-y text-sm">
              {d.reviews.map((rv, i) => (
                <li key={i} className="py-1.5">
                  <span className="text-xs text-muted-foreground">
                    {when(rv.at)}
                    {rv.by ? ` · ${rv.by}` : ''}
                    {rv.next ? ` · próxima ${rv.next}` : ''}
                  </span>
                  <div>{rv.note}</div>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Point>
    </div>
  );
}
