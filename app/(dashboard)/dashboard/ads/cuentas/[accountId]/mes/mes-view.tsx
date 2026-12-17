// Google Ads · Mes e informe: la presentación de las dos vistas (tanda 2 del piloto PA-PRES-01, 3 dic 2026). Sale de
// `mes/page.tsx` para poder pintarla y medirla en las pruebas (como `estado-view.tsx`). No se quita ninguna pieza:
//  - «Cierre» (por defecto): cifras del mes (4), cierre de mes con la propuesta de presupuestos, y previsión con su error.
//  - «Informe al cliente»: el informe (antes, la sexta pieza; aquí la primera), la ficha de reunión, el registro de valor y
//    de dónde vienen los leads (3 cifras). Las 7 cifras destacadas de antes quedan 4 + 3 (CA11: como mucho 4 por vista).
// Sin estado ni llamadas: los formularios siguen en `revision-ui.tsx`. Quien solo puede ver, ve sin botones de guardar.
// ADS-17-PLAN (17 dic 2026): a la vista, el cierre y sus decisiones; plegados con resumen, el histórico de previsiones,
// las notas de la propuesta, la ficha de reunión, el registro de valor y el origen de los leads (mismos bloques y anclas).
import { CalendarRange, LineChart } from 'lucide-react';
import { Badge, EmptyState, StatCard } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Block } from '@/app/(dashboard)/dashboard/ads/block';
import { Fold } from '@/app/(dashboard)/dashboard/ads/fold';
import type { MonthView } from '@/lib/ads/revision-views';
import type { MesVista } from '@/lib/ads/vistas';
import { CloseMonthForm, CopyButton, ReportEditor, TimeLogForm } from '../revision-ui';
import { day, hours, money as fmtMoney, month as fmtMonth, NONE, num, pct } from '@/lib/ads/format';

// 5C: formato común (lib/ads/format.ts): «1.500 €», «12,5», «nov de 2026».
const money = (v: number | null | undefined, cur: string | null) => fmtMoney(v, cur);
const n1 = (v: number | null) => num(v, 1);
/** Una previsión «8-15» sin la jerga P10-P90: el rango probable. */
const range = (lo: number | null | undefined, hi: number | null | undefined) => (lo === null || lo === undefined || hi === null || hi === undefined ? NONE : `${num(lo, 0)}-${num(hi, 0)}`);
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
  return `Sin marca ${n1(s.nonBrand.conversions)} · marca ${s.termsAvailable ? n1(s.brand.conversions) : 'no separable'} · automático ${n1(s.automatic.conversions)}`;
}

/** Estado del cierre y del informe en pocas palabras, para las pestañas de vista y sus avisos. */
export function mesTabNotes(v: MonthView): { cierre: string; cierreWarn: boolean; informe: string } {
  const closed = v.stored?.status === 'cerrado';
  return {
    cierre: closed ? 'cerrado' : 'sin cerrar',
    // El mes terminó y nadie lo ha cerrado: es lo único que pide atención aquí.
    cierreWarn: v.finished && !closed,
    informe: !v.finished ? 'mes en curso' : v.report.status === 'en_aprobacion' ? 'pendiente de aprobación' : v.report.status === 'sin_guardar' ? 'vista previa' : 'borrador'
  };
}

function CierreView({ v, canEdit }: { v: MonthView; canEdit: boolean }) {
  const c = v.computed.close;
  const cur = v.currency;
  const verdict = VERDICT[c.verdict] ?? VERDICT.sin_referencia;
  const p = v.computed.proposal;
  return (
    <>
      <Block id="cifras">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label={c.stage === 'final' ? 'Gasto del mes' : 'Gasto hasta ayer'} value={money(c.spend, cur)} hint={c.stage === 'previo' ? `Proyección ${money(c.projection, cur)}` : c.complete ? 'Todos los días confirmados' : `${c.missingDays} día(s) sin confirmar`} />
          <StatCard label="Frente a lo pactado" value={c.deviation === null ? NONE : `${c.deviation >= 0 ? '+' : ''}${pct(c.deviation)}`} tone={verdict.tone === 'success' ? 'success' : verdict.tone === 'danger' ? 'danger' : verdict.tone === 'warning' ? 'warning' : 'neutral'} hint={c.reference ? `${verdict.label}: ${money(c.reference.amount, cur)} ${c.reference.mode === 'acuerdo' ? 'pactados' : 'de presupuestos (sin acuerdo)'}${c.band ? `, banda ${money(c.band.min, cur)}-${money(c.band.max, cur)}` : ''}` : 'Sin acuerdo ni presupuestos'} />
          <StatCard label="Leads (conversiones)" value={n1(c.conversions)} hint={c.cpl !== null ? `CPL ${money(c.cpl, cur)}${v.computed.targetCpl ? ` frente a ${money(v.computed.targetCpl.value, cur)} ${v.computed.targetCpl.kind === 'linea_base' ? '(línea base)' : v.computed.targetCpl.kind === 'provisional' ? '(provisional)' : '(pactado)'}` : ''}` : 'Sin conversiones'} />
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
          description="Cinco días antes de fin de mes: cuadre previo con la proyección. El día 1: cierre final. Cerrar congela las cifras; la factura (opcional) sirve para cuadrar con Google."
          actions={v.stored ? <Badge tone={v.stored.status === 'cerrado' ? 'success' : 'neutral'}>{v.stored.status === 'cerrado' ? 'cerrado' : `borrador ${v.stored.stage === 'final' ? 'final' : 'previo'}`}</Badge> : <Badge tone="neutral">sin guardar</Badge>}
        >
          <div className="space-y-4 text-sm">
            {v.stored?.status === 'cerrado' ? (
              <p>
                Cerrado{v.stored.closedAt ? ` el ${day(v.stored.closedAt, { year: true })}` : ''}. {v.stored.invoice !== null && `Factura: ${money(v.stored.invoice, cur)} (gasto ${money(c.spend, cur)}).`} {v.stored.notes}
              </p>
            ) : v.finished ? (
              canEdit ? (
                <CloseMonthForm accountId={v.accountId} month={v.month} spend={c.spend} currency={cur} />
              ) : (
                <p className="text-muted-foreground">Hace falta permiso de edición para cerrar el mes.</p>
              )
            ) : (
              <p className="text-muted-foreground">El mes está en curso: se cierra a partir del día 1 del siguiente. En los cinco últimos días se guarda solo el cuadre previo.</p>
            )}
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
          </div>
        </Section>
      </Block>

      <Block id="prevision">
        <Section title="Previsión y su error" description="Siempre un rango probable: 8 de cada 10 veces el mes cae dentro. Cada mes se compara con lo que pasó y el error se publica, también en el informe.">
          <div className="space-y-2 text-sm">
            {v.computed.next.ok ? (
              <p>
                <LineChart className="mr-1 inline size-4 text-muted-foreground" aria-hidden />
                {fmtMonth(p.month)}: entre <strong>{v.computed.next.p10}</strong> y <strong>{v.computed.next.p90}</strong> leads (lo más probable {v.computed.next.p50}) con {money(v.computed.next.spendPlanned, cur)}.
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
        </Section>
      </Block>
    </>
  );
}

function InformeView({ v, canEdit }: { v: MonthView; canEdit: boolean }) {
  const cur = v.currency;
  const canSend = !v.simulated && v.hasClient;
  const cannotSend = v.simulated ? 'Cuenta simulada: el informe es de muestra y no se envía a nadie; puedes copiarlo.' : !v.hasClient ? 'La cuenta no tiene cliente vinculado: no hay a quién enviarlo.' : null;
  return (
    <>
      <Block id="informe">
        <Section
          title="Informe para el cliente"
          description="Una página, seis bloques. Es un borrador: «Pasar a aprobación» lo deja en «Para ti» y no sale hasta que alguien lo apruebe. La herramienta no envía nada al cliente por su cuenta."
          actions={<Badge tone={v.report.status === 'en_aprobacion' ? 'info' : v.report.edited ? 'brand' : 'neutral'}>{v.report.status === 'en_aprobacion' ? 'pendiente de aprobación' : v.report.status === 'sin_guardar' ? 'vista previa' : v.report.edited ? 'borrador editado' : 'borrador automático'}</Badge>}
        >
          {v.report.messageStatus && v.report.status === 'borrador' && (
            <p role="status" className="mb-3 text-sm text-warning-strong">El envío anterior se {v.report.messageStatus === 'rechazado' ? 'rechazó' : v.report.messageStatus === 'fallido' ? 'perdió por un fallo del envío' : 'borró'}: corrígelo y vuelve a pasarlo a aprobación.</p>
          )}
          {v.report.status === 'en_aprobacion' && v.report.messageStatus && v.report.messageStatus !== 'pendiente_aprobacion' && <p className="mb-3 text-sm text-success">Aprobado{v.report.messageStatus === 'enviado' ? ' y enviado' : ''}.</p>}
          {!v.finished ? (
            <EmptyState icon={CalendarRange} title="El mes está en curso" description="El informe se prepara el día 1 del mes siguiente. Elige un mes terminado arriba para verlo." className="py-8" />
          ) : v.report.body ? (
            canEdit ? (
              <ReportEditor key={`${v.month}:${v.report.generatedAt ?? ''}:${v.report.status}`} accountId={v.accountId} month={v.month} subject={v.report.subject} body={v.report.body} status={v.report.status} canSend={canSend} cannotSend={cannotSend} />
            ) : (
              <pre className="whitespace-pre-wrap text-sm">{v.report.body}</pre>
            )
          ) : (
            <EmptyState icon={CalendarRange} title="Sin informe" description="No hay datos de ese mes." className="py-8" />
          )}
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
          <p className="mb-3 text-xs text-muted-foreground">Marca y automático sin desglose (Performance Max, AI Max) van aparte: no está demostrado que sean leads nuevos.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Sin marca (captación)" value={n1(v.computed.split.nonBrand.conversions)} hint={money(v.computed.split.nonBrand.cost, cur)} />
            <StatCard label="Marca" value={v.computed.split.termsAvailable ? n1(v.computed.split.brand.conversions) : NONE} hint={v.computed.split.termsAvailable ? money(v.computed.split.brand.cost, cur) : `No separable: ${v.computed.split.note}`} />
            <StatCard label="Automático sin desglose" value={n1(v.computed.split.automatic.conversions)} hint={`${money(v.computed.split.automatic.cost, cur)}${v.computed.split.automaticNames.length ? ` · ${v.computed.split.automaticNames.slice(0, 2).join(', ')}` : ''}`} />
          </div>
      </Fold>
    </>
  );
}

export function MesView({ v, canEdit, vista }: { v: MonthView; canEdit: boolean; vista: MesVista }) {
  return <div className="space-y-6">{vista === 'informe' ? <InformeView v={v} canEdit={canEdit} /> : <CierreView v={v} canEdit={canEdit} />}</div>;
}
