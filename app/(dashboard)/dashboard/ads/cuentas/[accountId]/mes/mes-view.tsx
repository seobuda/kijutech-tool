// Google Ads · Mes e informe: la presentación de las dos vistas (tanda 2 del piloto PA-PRES-01, 3 dic 2026). Sale de
// `mes/page.tsx` para poder pintarla y medirla en las pruebas (como `estado-view.tsx`). No se quita ninguna pieza:
//  - «Cierre» (por defecto): cifras del mes (4), cierre de mes con la propuesta de presupuestos, y previsión con su error.
//  - «Informe al cliente»: el informe (antes, la sexta pieza; aquí la primera), la ficha de reunión, el registro de valor y
//    de dónde vienen los leads (3 cifras). Las 7 cifras destacadas de antes quedan 4 + 3 (CA11: como mucho 4 por vista).
// Sin estado ni llamadas: los formularios siguen en `revision-ui.tsx`. Quien solo puede ver, ve sin botones de guardar.
// ADS-17-PLAN (17 dic 2026): a la vista, el cierre y sus decisiones; plegados con resumen, el histórico de previsiones,
// las notas de la propuesta, la ficha de reunión, el registro de valor y el origen de los leads (mismos bloques y anclas).
// ADS-V2-D2-FECHAS (R2): las cifras llevan sus fechas efectivas; sin días maduros se explica la espera, nunca un 0. Un mes
// acabado solo se puede cerrar o enviar cuando `computed.blockedReason` es null.
import { CalendarRange, LineChart } from 'lucide-react';
import { Badge, EmptyState, StatCard } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Block } from '@/app/(dashboard)/dashboard/ads/block';
import { Fold } from '@/app/(dashboard)/dashboard/ads/fold';
import { palabras } from '@/lib/ads/palabras-tipo';
import type { MonthView } from '@/lib/ads/revision-views';
import type { MesVista } from '@/lib/ads/vistas';
import { CloseMonthForm, CopyButton, ReportEditor, TimeLogForm } from '../revision-ui';
import { day, hours, money as fmtMoney, month as fmtMonth, NONE, num, pct } from '@/lib/ads/format';

// 5C: formato común (lib/ads/format.ts): «1.500 €», «12,5», «nov de 2026».
const money = (v: number | null | undefined, cur: string | null) => fmtMoney(v, cur);
const n1 = (v: number | null) => num(v, 1);
/** Una previsión «8-15» sin la jerga P10-P90: el rango probable. */
const range = (lo: number | null | undefined, hi: number | null | undefined) => (lo === null || lo === undefined || hi === null || hi === undefined ? NONE : `${num(lo, 0)}-${num(hi, 0)}`);
/** R2: las fechas que de verdad cubre una cifra. */
const effectiveLabel = (e: { from: string; to: string }) => `Del ${day(e.from)} al ${day(e.to)}`;
const VERDICT: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  en_banda: { label: 'en banda', tone: 'success' },
  por_encima: { label: 'por encima de lo pactado', tone: 'danger' },
  por_debajo: { label: 'por debajo de lo pactado', tone: 'warning' },
  sin_referencia: { label: 'sin referencia', tone: 'neutral' }
};

/** ADS-17-PLAN: lo que se lee con el histórico de previsiones plegado (cuántas y cuántas cayeron dentro del rango). */
export function historySummary(list: MonthView['forecastHistory']): string {
  const judged = list.filter((f) => f.inRange !== null);
  const inside = judged.filter((f) => f.inRange).length;
  return `Previsiones anteriores (${list.length})${judged.length ? ` · ${inside} de ${judged.length} dentro del rango` : ''}`;
}

/** ADS-17-PLAN: resumen del plegado «De dónde vienen los leads» (leads de cada origen). */
export function originSummary(v: MonthView): string {
  const s = v.computed.split;
  if (s.status === 'pending') return 'Pendiente de datos maduros';
  return `Sin marca ${n1(s.nonBrand.conversions)} · marca ${s.termsAvailable ? n1(s.brand.conversions) : 'no separable'} · automático ${n1(s.automatic.conversions)}`;
}

/** Estado del cierre y del informe en pocas palabras, para las pestañas de vista y sus avisos. */
function reportLabel(v:MonthView) {
  switch(v.report.messageStatus) {
    case 'enviado': return 'enviado';
    case 'aprobado': return 'aprobado';
    default: return 'pendiente de aprobación';
  }
}

export function mesTabNotes(v: MonthView): { cierre: string; cierreWarn: boolean; informe: string } {
  const closed = v.stored?.status === 'cerrado';
  const blocked = v.computed.blockedReason !== null;
  return {
    cierre: closed ? 'cerrado' : 'sin cerrar',
    // El mes terminó, ya se puede cerrar y nadie lo ha hecho: es lo único que pide atención aquí.
    cierreWarn: v.finished && !closed && !blocked,
    informe: !v.finished ? 'mes en curso' : v.report.status === 'en_aprobacion' ? reportLabel(v) : v.report.status === 'sin_guardar' ? (blocked ? 'pendiente' : 'vista previa') : 'borrador'
  };
}

/** Propuesta de presupuestos diarios del mes siguiente (también en la pantalla v2, plegada). */
export function PropuestaPresupuestos({ v }: { v: MonthView }) {
  const p = v.computed.proposal;
  const cur = v.currency;
  return (
            <div>
              <h3 className="mb-1 font-semibold">Propuesta de presupuestos diarios para {fmtMonth(p.month)} (se aplica a mano en Google Ads)</h3>
              {p.lines.length ? (
                <ul className="divide-y rounded-lg border">
                  {p.lines.map((l) => (
                    <li key={l.nativeId} className="flex flex-wrap justify-between gap-2 px-3 py-1.5">
                      <span>
                        {l.name ?? l.nativeId}
                        {l.shared && <Badge tone="info">compartido</Badge>} <span className="text-xs text-muted-foreground">{l.campaigns.slice(0, 3).join(', ')}</span>
                      </span>
                      <span>
                        {money(l.current, cur)}/día → <strong>{money(l.proposed, cur)}/día</strong>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {/* ADS-17-PLAN: las notas de cómo se calculó la propuesta, plegadas (la decisión es la tabla de arriba). */}
              {p.notes.length > 0 && (
                <details open={p.lines.length === 0 || undefined} className="mt-1 text-xs text-muted-foreground">
                  <summary className="cursor-pointer hover:text-foreground">Cómo se calculó ({p.notes.length})</summary>
                  <ul className="mt-1 list-disc pl-5">
                    {p.notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
  );
}

/** Previsión del mes siguiente e historial con su error publicado (también en la pantalla v2, plegada). */
export function PrevisionYError({ v }: { v: MonthView }) {
  const p = v.computed.proposal;
  const cur = v.currency;
  return (
          <div className="space-y-2 text-sm">
            {v.computed.next.ok ? (
              <p>
                <LineChart className="mr-1 inline size-4 text-muted-foreground" aria-hidden />
                {fmtMonth(p.month)}: entre <strong>{v.computed.next.p10}</strong> y <strong>{v.computed.next.p90}</strong> {palabras(v.tipo ?? null).varios} (lo más probable {v.computed.next.p50}) con {money(v.computed.next.spendPlanned, cur)}.
                <span className="block text-xs text-muted-foreground">{v.computed.next.note}</span>
              </p>
            ) : (
              <p className="text-muted-foreground">{v.computed.next.note}</p>
            )}
            {v.forecastHistory.length ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{historySummary(v.forecastHistory)}</summary>
              <ul className="mt-2 divide-y">
                {v.forecastHistory.map((f) => (
                  <li key={f.month} className="flex flex-wrap justify-between gap-2 py-1">
                    <span>
                      {f.label}
                      {f.retro && <Badge tone="neutral">reconstruida</Badge>}
                    </span>
                    <span className="text-xs">
                      {range(f.p10, f.p90)} (lo más probable {f.p50 === null ? NONE : num(f.p50, 0)}) · real {f.actual === null ? 'pendiente' : n1(f.actual)}{' '}
                      {f.inRange !== null && <Badge tone={f.inRange ? 'success' : 'warning'}>{f.inRange ? 'dentro' : 'fuera'}</Badge>}
                      {f.errorPct !== null && ` ${f.errorPct >= 0 ? '+' : ''}${pct(f.errorPct)}`}
                    </span>
                  </li>
                ))}
              </ul>
              </details>
            ) : (
              <EmptyState icon={LineChart} title="Sin previsiones guardadas" description="Se guardan solas cada día (o con «Recalcular ahora»)." className="py-6" />
            )}
          </div>
  );
}

function CierreView({ v, canEdit }: { v: MonthView; canEdit: boolean }) {
  const c = v.computed.close;
  const cur = v.currency;
  const blockedReason = v.computed.blockedReason;
  // Sin cifras maduras no hay veredicto.
  const verdict = (c.status === 'ready' ? VERDICT[c.verdict] : undefined) ?? VERDICT.sin_referencia;
  return (
    <>
      <Block id="cifras">
        {c.status === 'ready' && (
          <p className="mb-2 text-xs text-muted-foreground">
            {effectiveLabel(c.effective)} · datos maduros.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {c.status === 'ready' ? (
            <>
          <StatCard label={c.calendarFinished && c.monthMature ? 'Gasto del mes' : 'Gasto'} value={money(c.spend, cur)} hint={c.stage === 'previo' ? `Proyección ${money(c.projection, cur)}` : c.complete ? 'Todos los días confirmados' : `${c.missingDays} día(s) sin confirmar`} />
          <StatCard label="Frente a lo pactado" value={c.deviation === null ? NONE : `${c.deviation >= 0 ? '+' : ''}${pct(c.deviation)}`} tone={verdict.tone === 'success' ? 'success' : verdict.tone === 'danger' ? 'danger' : verdict.tone === 'warning' ? 'warning' : 'neutral'} hint={c.reference ? `${verdict.label}: ${money(c.reference.amount, cur)} ${c.reference.mode === 'acuerdo' ? 'pactados' : 'de presupuestos (sin acuerdo)'}${c.band ? `, banda ${money(c.band.min, cur)}-${money(c.band.max, cur)}` : ''}` : 'Sin acuerdo ni presupuestos'} />
          <StatCard label="Leads (conversiones)" value={n1(c.conversions)} hint={c.cpl !== null ? `CPL ${money(c.cpl, cur)}${v.computed.targetCpl ? ` frente a ${money(v.computed.targetCpl.value, cur)} ${v.computed.targetCpl.kind === 'linea_base' ? '(línea base)' : v.computed.targetCpl.kind === 'provisional' ? '(provisional)' : '(pactado)'}` : ''}` : 'Sin conversiones'} />
            </>
          ) : (
            <EmptyState icon={CalendarRange} title="Cifras pendientes" description={blockedReason ?? 'Aún no hay días maduros de este mes.'} className="py-6 sm:col-span-2 lg:col-span-3" />
          )}
          <StatCard
            label="Previsión del mes"
            value={v.forecastThis && v.forecastThis.p50 !== null ? `${range(v.forecastThis.p10, v.forecastThis.p90)} leads` : NONE}
            hint={v.forecastThis ? (v.forecastThis.errorLine ?? `Lo más probable ${v.forecastThis.p50}${v.forecastThis.retro ? ' · reconstruida' : ''}`) : 'Sin previsión guardada para este mes'}
          />
        </div>
      </Block>

      <Block id="cierre">
        <Section
          title="Cierre de mes"
          description="Cinco días antes de fin de mes: cuadre previo con la proyección. Con el mes completo y maduro: cierre final. Cerrar congela las cifras; la factura (opcional) sirve para cuadrar con Google."
          actions={v.stored ? <Badge tone={v.stored.status === 'cerrado' ? 'success' : 'neutral'}>{v.stored.status === 'cerrado' ? 'cerrado' : `borrador ${v.stored.stage === 'final' ? 'final' : 'previo'}`}</Badge> : <Badge tone="neutral">sin guardar</Badge>}
        >
          <div className="space-y-4 text-sm">
            {v.stored?.status === 'cerrado' ? (
              <p>
                {/* La factura se compara solo con el gasto congelado al cerrar, nunca con una cifra recalculada o parcial. */}
                Cerrado{v.stored.closedAt ? ` el ${day(v.stored.closedAt, { year: true })}` : ''}. {v.stored.invoice !== null && `Factura: ${money(v.stored.invoice, cur)}${v.stored.spend !== null ? ` (gasto ${money(v.stored.spend, cur)})` : ''}.`} {v.stored.notes}
              </p>
            ) : v.finished ? (
              canEdit ? (
                // Siempre montado para no perder la factura ni la nota; el formulario muestra el motivo y se desactiva.
                <CloseMonthForm accountId={v.accountId} month={v.month} spend={blockedReason === null ? c.spend : null} currency={cur} blockedReason={blockedReason} />
              ) : (
                <p className="text-muted-foreground">Hace falta permiso de edición para cerrar el mes.{blockedReason ? ` ${blockedReason}` : ''}</p>
              )
            ) : (
              <p className="text-muted-foreground">El mes está en curso: se cierra cuando termine y sus datos estén completos y maduros. En los cinco últimos días se guarda solo el cuadre previo.</p>
            )}
            <PropuestaPresupuestos v={v} />
          </div>
        </Section>
      </Block>

      <Block id="prevision">
        <Section title="Previsión y su error" description="Siempre un rango probable: 8 de cada 10 veces el mes cae dentro. Cada mes se compara con lo que pasó y el error se publica, también en el informe.">
          <PrevisionYError v={v} />
        </Section>
      </Block>
    </>
  );
}

/** De dónde vienen los leads, con el gasto de cada origen (también en el informe v2, plegado). */
export function OrigenLeads({ v }: { v: MonthView }) {
  const cur = v.currency;
  const split = v.computed.split;
  return split.status === 'pending' ? (
          <EmptyState icon={CalendarRange} title="Origen pendiente" description={split.note} className="py-6" />
        ) : (
          <>
            <p className="mb-3 text-xs text-muted-foreground">{effectiveLabel(split.effective)}. Marca y automático sin desglose (Performance Max, AI Max) van aparte: no está demostrado que sean {v.tipo === 'contactos' ? 'leads nuevos' : `${palabras(v.tipo ?? null).varios} nuevas`}.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <StatCard label="Sin marca (captación)" value={n1(split.nonBrand.conversions)} hint={money(split.nonBrand.cost, cur)} />
              <StatCard label="Marca" value={split.termsAvailable ? n1(split.brand.conversions) : NONE} hint={split.termsAvailable ? money(split.brand.cost, cur) : `No separable: ${split.note}`} />
              <StatCard label="Automático sin desglose" value={n1(split.automatic.conversions)} hint={`${money(split.automatic.cost, cur)}${split.automaticNames.length ? ` · ${split.automaticNames.slice(0, 2).join(', ')}` : ''}`} />
            </div>
          </>
        );
}

function InformeView({ v, canEdit, approval }: { v: MonthView; canEdit: boolean; approval?: React.ReactNode }) {
  const blockedReason = v.computed.blockedReason;
  const canSend = !v.simulated && v.hasClient && !blockedReason;
  const cannotSend = v.simulated ? 'Cuenta simulada: el informe es de muestra y no se envía a nadie; puedes copiarlo.' : !v.hasClient ? 'La cuenta no tiene cliente vinculado: no hay a quién enviarlo.' : blockedReason;
  // Lo ya guardado se ve siempre; el automático, solo con el mes acabado, completo y maduro.
  const showReport = v.report.status !== 'sin_guardar' || (v.finished && !blockedReason);
  return (
    <>
      <Block id="informe">
        <Section
          title="Informe para el cliente"
          description="Administración puede revisar el borrador aquí o en «Para ti». Solo «Enviar» autoriza el correo al cliente."
          actions={<Badge tone={v.report.status === 'en_aprobacion' ? 'info' : v.report.edited ? 'brand' : 'neutral'}>{v.report.status === 'en_aprobacion' ? reportLabel(v) : v.report.status === 'sin_guardar' ? (blockedReason ? 'pendiente' : 'vista previa') : v.report.edited ? 'borrador editado' : 'borrador automático'}</Badge>}
        >
          {v.report.messageStatus === 'fallido' && v.report.status === 'en_aprobacion' && (
            <p role="status" className="mb-3 text-sm text-warning-strong">El envío ha fallado y puede reintentarse con el texto aprobado. Guardar una corrección bloquea los siguientes intentos y exige una nueva aprobación.</p>
          )}
          {v.report.messageStatus && v.report.status === 'borrador' && (
            <p role="status" className="mb-3 text-sm text-warning-strong">El envío anterior se {v.report.messageStatus === 'rechazado' ? 'rechazó' : v.report.messageStatus === 'fallido' ? 'perdió por un fallo del envío' : 'borró'}: corrígelo y vuelve a pasarlo a aprobación.</p>
          )}
          {approval ?? (v.report.body && showReport ? (
            canEdit ? (
              <ReportEditor key={`${v.month}:${v.report.generatedAt ?? ''}:${v.report.status}`} accountId={v.accountId} month={v.month} subject={v.report.subject} body={v.report.body} status={v.report.status} canSend={canSend} cannotSend={cannotSend} failedDelivery={v.report.status === 'en_aprobacion' && v.report.messageStatus === 'fallido'} />
            ) : (
              <pre className="whitespace-pre-wrap text-sm">{v.report.body}</pre>
            )
          ) : !v.finished ? (
            <EmptyState icon={CalendarRange} title="El mes está en curso" description="El informe se prepara cuando el mes esté completo y maduro. Elige un mes terminado arriba para verlo." className="py-8" />
          ) : blockedReason ? (
            <EmptyState icon={CalendarRange} title="Informe pendiente" description={blockedReason} className="py-8" />
          ) : (
            <EmptyState icon={CalendarRange} title="Sin informe" description="No hay datos de ese mes." className="py-8" />
          ))}
        </Section>
      </Block>

      {/* ADS-17-PLAN: reunión, registro de valor y origen de los leads se consultan de vez en cuando: van plegados con su
          resumen. Siguen siendo bloques con su ancla (#reunion, #valor, #origen). */}
      <Fold id="reunion" block title="Ficha de reunión" summary="Una página para antes de la llamada, lista para copiar.">
        <p className="mb-2 text-xs text-muted-foreground">Qué pasó, qué hicimos, qué funcionó, qué falta del cliente y qué proponemos.</p>
        <pre className="mb-3 whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 text-sm">{v.meeting}</pre>
        <CopyButton text={v.meeting} label="Copiar la ficha" />
      </Fold>

      <Fold id="valor" block title="Qué hicimos y qué efecto tuvo" summary={`${v.computed.value.lines.length} anotaciones · ${hours(v.computed.value.minutes)} registradas`}>
          <p className="mb-2 text-xs text-muted-foreground">El gasto evitado solo se afirma con un hecho; lo demás va como rango o «no concluyente».</p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {v.computed.value.lines.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
          {v.computed.value.outside.length > 0 && (
            <>
              <h3 className="mt-3 text-sm font-semibold">Fuera de la cuenta</h3>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {v.computed.value.outside.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </>
          )}
          <div className="mt-4 border-t pt-3">
            <p className="mb-2 text-sm">Tiempo registrado este mes: {hours(v.computed.value.minutes)}.</p>
            {canEdit && <TimeLogForm accountId={v.accountId} />}
          </div>
      </Fold>

      <Fold id="origen" block title="De dónde vienen los leads" summary={originSummary(v)}>
        <OrigenLeads v={v} />
      </Fold>
    </>
  );
}

export function MesView({ v, canEdit, vista, approval }: { v: MonthView; canEdit: boolean; vista: MesVista; approval?: React.ReactNode }) {
  return <div className="space-y-6">{vista === 'informe' ? <InformeView v={v} canEdit={canEdit} approval={approval} /> : <CierreView v={v} canEdit={canEdit} />}</div>;
}
