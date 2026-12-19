// Google Ads · Planificación: la presentación de las cinco vistas (tanda 2 del piloto PA-PRES-01, 3 dic 2026). Sale de
// `planificacion/page.tsx` para poder pintarla y medirla en las pruebas. No se quita ninguna pieza de las 14 de antes:
//  - Barra común (`PlanBar`, no es bloque): de cuándo es la revisión, leída o no, el recuento y los botones.
//  - «Margen» (por defecto; es el punto 5 del guion, donde cae «Ver la planificación completa»): las secciones «5 · margen»
//    y «Planificación» primero; semáforo, cifras y escenarios (plegados) en una columna lateral en escritorio.
//  - «Dinero y anuncios»: secciones «4 · dinero» y «Anuncios y recursos», con enlace a Rendimiento → Palabras clave.
//  - «Para el cliente»: sección «6 · terceros» y la revisión trimestral plegada (aquí se muestra «Copiar revisión trimestral»).
//  - «Resultados»: lo aplicado y su resultado, y los experimentos.
//  - «Ajustes y datos»: ajustes de planificación de la cuenta y el estado de cada grupo de datos.
// Sin estado: las respuestas y los formularios siguen en `plan-section.tsx`. Quien solo puede ver, ve sin respuestas.
// ADS-17-PLAN (17 dic 2026): cada sección es una lista compacta (impacto, riesgo, estado y siguiente acción por fila, con
// el detalle desplegable); las reglas de cada fila viven en `plan-rows.ts`. Revisión visual a 1440: las decisiones van
// antes que el contexto; la siguiente acción se pinta como control (abre el detalle, no ejecuta nada) y el riesgo alto
// pide consultar antes; sin fechas AAAA-MM-DD.
import Link from 'next/link';
import { ReviewNote } from '../../../_piloto/review-note';
import type React from 'react';
import { ChevronDown, LineChart } from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Block } from '@/app/(dashboard)/dashboard/ads/block';
import { Fold } from '@/app/(dashboard)/dashboard/ads/fold';
import { LIGHT_LABEL, PLAN_SECTIONS, VERDICT_LABEL } from '@/lib/ads/plan-labels';
import type { PlanItemView, PlanView } from '@/lib/ads/plan-views';
import { perfHref } from '@/lib/ads/perf-rules';
import { PLAN_VISTA_SECTIONS, type PlanVista } from '@/lib/ads/vistas';
import { SAFETY_NOTE } from '@/lib/ads/glossary';
import { day, dayRange, money, num, when as fmtWhen } from '@/lib/ads/format';
import { AccountSettings, ItemDetail, PlanHeaderActions } from './plan-section';
import { impactOf, isMain, isPending, nextStep, riskOf, sortRows, statusOf, type Tone } from './plan-rows';
import { LabExperimentsPanel } from './lab-experiments';
import { LabServicesPanel } from './lab-services';

// P14 (piloto PA-PRES-01): el formato común de lib/ads/format.ts, no formateadores locales.
const when = (iso: string) => fmtWhen(iso);
const TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = { verde: 'success', ambar: 'warning', rojo: 'danger', gris: 'neutral' };
const LIGHT_NAME = { medicion: 'Medición', calidad: 'Calidad del lead', capacidad: 'Capacidad del cliente' } as const;

/** Recuento de las pestañas: elementos «que mirar» de las secciones de cada vista (null sin revisión o sin secciones). */
export function planVistaCounts(v: PlanView): Record<PlanVista, number | null> {
  const count = (vista: PlanVista) => (v.review && v.summary && PLAN_VISTA_SECTIONS[vista].length ? v.items.filter((i) => PLAN_VISTA_SECTIONS[vista].includes(i.section) && isMain(i)).length : null);
  return { margen: count('margen'), dinero: count('dinero'), cliente: count('cliente'), resultados: count('resultados'), ajustes: count('ajustes') };
}

/** Barra común a las cinco vistas (antes, la sección «Revisión de planificación»). No es un bloque. Dos líneas como mucho. */
export function PlanBar({ v, canEdit, vista }: { v: PlanView; canEdit: boolean; vista: PlanVista }) {
  const r = v.review;
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 text-sm">
        <p>
          {r ? (
            <>
              Revisión {when(r.createdAt)}
              {r.createdBy ? ` por ${r.createdBy}` : ' (automática)'} · datos {dayRange(r.periodFrom, r.periodTo)} · {r.readAt ? `leída${r.readBy ? ` por ${r.readBy}` : ''}` : <strong>sin leer</strong>} · próxima {v.settings.nextReviewOn ? day(v.settings.nextReviewOn) : 'según el nivel'}
            </>
          ) : (
            'Sin revisión: se hace sola según el nivel del cliente (A 7 días, B 14, C 30).'
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {r && v.summary ? `${v.counts.mal} que mirar · ${v.counts.info} información · ${v.counts.bien} bien · ${v.counts.noComprobado} sin comprobar · ${v.counts.apagada} apagadas · ` : ''}
          {SAFETY_NOTE}
        </p>
        {v.settings.lastError && <p className="text-xs text-muted-foreground">Última descarga: {v.settings.lastError}</p>}
      </div>
      <PlanHeaderActions v={v} canEdit={canEdit} showQuarterly={vista === 'cliente'} />
    </div>
  );
}

// ADS-17-PLAN (17 dic 2026): la sección es una lista compacta como la tabla de Rendimiento. Cada fila enseña siempre
// impacto, riesgo, estado y siguiente acción; el detalle (evidencia, qué hacer, predicción y respuestas) se abre en la
// propia fila. La lista tiene alto máximo y cabecera fija: con 50 filas sigue leyéndose sin perder las columnas.
const COLS = 'sm:grid sm:grid-cols-[minmax(0,1fr)_6rem_5rem_7.5rem_14rem] sm:items-center sm:gap-x-3';

/** Aspecto de control de la siguiente acción (la fila entera es el botón que abre el detalle). Solo tokens de color. */
const ACTION_TONE: Record<Tone, string> = {
  danger: 'border-destructive/50 bg-destructive-soft text-destructive',
  warning: 'border-warning/50 bg-warning-soft text-warning-strong',
  info: 'border-info/40 bg-info-soft text-info',
  success: 'border-success/40 bg-success-soft text-success',
  neutral: 'border-border bg-background text-foreground',
  outline: 'border-border bg-background text-foreground'
};

function Cell({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <span className={className}>
      <span className="sr-only">{`${label}: `}</span>
      {children}
    </span>
  );
}

function PlanRow({ i, canEdit, simulated, account }: { account:PlanView['account']; simulated:boolean; i: PlanItemView; canEdit: boolean }) {
  const imp = impactOf(i);
  const risk = riskOf(i);
  const st = statusOf(i.status);
  const next = nextStep(i);
  return (
    <li id={`elemento-${i.id}`} className="border-b last:border-b-0">
      <details>
        <summary className={`group/row flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm hover:bg-muted/50 [&::-webkit-details-marker]:hidden ${COLS}`}>
          <span className="w-full min-w-0 sm:w-auto">
            <span className="font-medium">{i.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{i.capLabel}</span>
          </span>
          <Cell label="Impacto" className="tabular-nums sm:text-right">
            {imp === null ? <span className="text-muted-foreground">—</span> : <strong>{money(imp, i.currency)}</strong>}
          </Cell>
          <Cell label="Riesgo">
            <Badge tone={risk.tone}>{risk.label}</Badge>
          </Cell>
          <Cell label="Estado">
            <Badge tone={st.tone}>{st.label}</Badge>
          </Cell>
          <Cell label="Siguiente acción" className="ml-auto sm:ml-0">
            {next.decide ? (
              <span className={`inline-flex h-7 max-w-full items-center gap-1 rounded-md border px-2.5 text-xs font-medium shadow-xs ${ACTION_TONE[next.tone]}`}>
                <span className="truncate">{next.label}</span>
                <ChevronDown className="size-3.5 shrink-0 transition-transform group-open/row:rotate-180" aria-hidden />
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                {next.label}
                <ChevronDown className="size-3.5 shrink-0" aria-hidden />
              </span>
            )}
          </Cell>
        </summary>
        <div className="border-t bg-muted/20 px-3 py-3 text-sm">
          <ItemDetail account={account} simulated={simulated} i={i} canEdit={canEdit} />
        </div>
      </details>
    </li>
  );
}

function PlanList({ items, canEdit, label, simulated, account }: { account:PlanView['account']; simulated:boolean; items: PlanItemView[]; canEdit: boolean; label: string }) {
  return (
    <div className="max-h-[70vh] overflow-auto rounded-lg border">
      <div aria-hidden className={`sticky top-0 z-10 hidden bg-muted px-3 py-2 text-xs font-medium text-muted-foreground ${COLS}`}>
        <span>Elemento</span>
        <span className="text-right">Impacto</span>
        <span>Riesgo</span>
        <span>Estado</span>
        <span>Siguiente acción</span>
      </div>
      <ul aria-label={label}>
        {sortRows(items).map((i) => (
          <PlanRow account={account} simulated={simulated} key={i.id} i={i} canEdit={canEdit} />
        ))}
      </ul>
    </div>
  );
}

function SectionBlock({ v, canEdit, sectionKey }: { v: PlanView; canEdit: boolean; sectionKey: string }) {
  const sec = PLAN_SECTIONS.find((s) => s.key === sectionKey);
  if (!sec) return null;
  const list = v.items.filter((i) => i.section === sec.key);
  const main = list.filter(isMain);
  const rest = list.filter((i) => !main.includes(i));
  const pending = main.filter(isPending).length;
  return (
    <Block id={`sec-${sec.key}`}>
      <Section title={sec.label} description={sec.description} summary={list.length ? `${pending} por decidir · ${main.length} que mirar · ${list.length} revisados` : undefined}>
        {main.length ? <PlanList account={v.account} simulated={v.account.simulated} items={main} canEdit={canEdit} label={`Que mirar: ${sec.label}`} /> : <p className="text-sm text-muted-foreground">Nada que mirar aquí.</p>}
        {rest.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-muted-foreground">Resto revisado ({rest.length}): bien, información o sin comprobar</summary>
            <div className="mt-3">
              <PlanList account={v.account} simulated={v.account.simulated} items={rest} canEdit={canEdit} label={`Resto de lo revisado: ${sec.label}`} />
            </div>
          </details>
        )}
      </Section>
    </Block>
  );
}

function NoReview({ canEdit }: { canEdit: boolean }) {
  return <EmptyState icon={LineChart} title="Sin revisión de planificación todavía" description={canEdit ? 'Pulsa «Hacer la revisión ahora» o espera a la próxima pasada diaria.' : 'Se creará sola en la próxima pasada diaria.'} />;
}

/** Cifra compacta del lateral (no es una cifra destacada: el foco de la vista son las decisiones). */
function Figure({ label, value, hint, danger }: { label: string; value: string; hint?: string; danger?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-semibold tabular-nums ${danger ? 'text-destructive' : ''}`}>{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}

function MargenView({ v, canEdit }: { v: PlanView; canEdit: boolean }) {
  const s = v.summary;
  const cur = v.account.currency;
  if (!v.review || !s) return <NoReview canEdit={canEdit} />;
  const lights = (['medicion', 'calidad', 'capacidad'] as const).map((k) => ({ k, ...s.lights[k] }));
  const noLeads = s.cpl30 === null && s.spend30 > 0;
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem] xl:items-start">
      {/* Primero, las decisiones de la revisión. */}
      <div className="min-w-0 space-y-6">
        {PLAN_VISTA_SECTIONS.margen.map((k) => (
          <SectionBlock key={k} v={v} canEdit={canEdit} sectionKey={k} />
        ))}
      </div>

      {/* Después (a la derecha en escritorio): el contexto para escalar. */}
      <aside aria-label="Contexto para escalar" className="min-w-0 space-y-4">
        <Block id="semaforo">
          <Section title="Semáforo para escalar" description="No se propone subir presupuesto ni objetivo hasta que las tres luces estén en verde." summary={s.lights.green ? 'Tres en verde: se puede hablar de escalar.' : 'Escalado bloqueado.'}>
            <ul className="space-y-1.5 text-sm">
              {lights.map((l) => (
                <li key={l.k} className="flex items-center justify-between gap-2">
                  <span>{LIGHT_NAME[l.k]}</span>
                  <Badge tone={TONE[l.state] ?? 'neutral'}>{LIGHT_LABEL[l.state] ?? l.state}</Badge>
                </li>
              ))}
            </ul>
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">Por qué</summary>
              <ul className="mt-1 space-y-1">
                {lights.map((l) => (
                  <li key={l.k}>
                    <strong>{LIGHT_NAME[l.k]}:</strong> {l.why}
                  </li>
                ))}
              </ul>
            </details>
          </Section>
        </Block>

        <Block id="cifras">
          <Section title="Últimos 30 días">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Figure label="Gasto sin marca" value={money(s.spend30, cur)} hint={`Marca: ${money(s.brandSpend30, cur)}`} />
              <Figure label="Leads" value={num(s.leadsMonth, 1)} hint={`${s.leadsWeek} a la semana`} />
              <Figure label="CPL" value={noLeads ? 'sin leads' : s.cpl30 === null ? 'sin datos' : money(s.cpl30, cur)} danger={noLeads} hint={s.cplMax.value ? `Máximo ${money(s.cplMax.value, cur)}` : 'Sin CPL máximo'} />
              {/* Lote 5A (U10, D12): sin jerga; con solo el histórico no hay cifra del lead de más. */}
              <Figure label="Un lead más" value={s.marginalCpl === null ? 'sin estimar' : money(s.marginalCpl, cur)} hint={s.curve ? (s.curve.source === 'simulador' ? 'Simuladores de Google' : 'Histórico de la cuenta') : undefined} />
            </dl>
            {s.cplMax.note && <p className="mt-2 text-xs text-muted-foreground">CPL máximo: {s.cplMax.note}</p>}
          </Section>
        </Block>

        <Fold id="escenarios" block title="Escenarios de presupuesto" summary={s.scenarios.length ? `${s.scenarios.length} escenarios con rango de leads` : 'Sin escenario con cifra de leads'}>
          <p className="mb-2 text-xs text-muted-foreground">Argumento para el cliente, no un botón. El lead de más se compara con el CPL máximo.</p>
          {s.scenarios.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1 pr-2">Cambio</th>
                    <th className="pr-2">Gasto/mes</th>
                    <th className="pr-2">Leads</th>
                    <th>Lead de más</th>
                  </tr>
                </thead>
                <tbody>
                  {s.scenarios.map((x) => (
                    <tr key={x.delta} className="border-t">
                      <td className="py-1 pr-2">{x.delta === 0 ? 'Igual' : `${x.delta > 0 ? '+' : '−'}${Math.abs(Math.round(x.delta * 100))} %`}</td>
                      <td className="pr-2 tabular-nums">{money(x.spend, cur)}</td>
                      <td className="pr-2 tabular-nums">
                        {x.leadsLow}–{x.leadsHigh}
                        {x.overCapacity && (
                          <span className="block">
                            <Badge tone="danger">supera la capacidad</Badge>
                          </span>
                        )}
                      </td>
                      <td className="tabular-nums">{x.delta === 0 || x.marginalCpl === null ? '—' : money(Math.abs(x.marginalCpl), cur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            // Lote 5A (D12): sin simuladores, la cota de la cuota perdida por presupuesto (y los cambios reales), sin cifra inventada.
            <div className="space-y-2 text-sm">
              {s.budgetBound ? <p>{s.budgetBound.text}</p> : null}
              {(s.budgetChanges ?? []).map((c) => (
                <p key={c} className="text-muted-foreground">
                  {c}
                </p>
              ))}
              <p className="text-muted-foreground">Sin escenario con cifra de leads: {s.curveNote}. No se inventa uno.</p>
            </div>
          )}
          {s.curve && <p className="mt-2 text-xs text-muted-foreground">{s.curve.source === 'simulador' ? 'Estimado con los simuladores de presupuesto de Google' : 'Estimado con el histórico de la cuenta'}: {s.curve.note}.</p>}
        </Fold>
      </aside>
    </div>
  );
}

function DineroView({ v, canEdit }: { v: PlanView; canEdit: boolean }) {
  if (!v.review || !v.summary) return <NoReview canEdit={canEdit} />;
  return (
    <>
      {PLAN_VISTA_SECTIONS.dinero.map((k) => (
        <SectionBlock key={k} v={v} canEdit={canEdit} sectionKey={k} />
      ))}
      {/* Las cifras palabra a palabra no se duplican aquí: son el nivel «Palabras clave» de Rendimiento. */}
      <p className="text-sm">
        <Link href={perfHref(v.account.id, 'palabras', 30)} className="font-medium underline underline-offset-2">
          Ver las palabras clave con sus cifras
        </Link>{' '}
        <span className="text-muted-foreground">(Rendimiento → Palabras clave)</span>
      </p>
    </>
  );
}

function ClienteView({ v, canEdit }: { v: PlanView; canEdit: boolean }) {
  const s = v.summary;
  if (!v.review || !s) return <NoReview canEdit={canEdit} />;
  return (
    <>
      {PLAN_VISTA_SECTIONS.cliente.map((k) => (
        <SectionBlock key={k} v={v} canEdit={canEdit} sectionKey={k} />
      ))}
      {/* ADS-17-PLAN: el guion es largo y se consulta para la reunión; plegado, con el botón de copiar en la barra. */}
      <Fold id="trimestral" block title="Revisión trimestral" summary="Guion para la reunión, calculado por el código. No se envía solo.">
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-xs">{s.quarterly || 'Sin texto todavía.'}</pre>
      </Fold>
    </>
  );
}

// ADS-17-LABUI (17 dic 2026): cada bloque lleva al final su plegado del laboratorio (`lab-services.tsx` en «aplicado»,
// `lab-experiments.tsx` en «experimentos»). Cerrados y sin pedir nada al servidor hasta abrirlos; siguen siendo dos bloques.
// Una columna: las tablas y los formularios del laboratorio no caben a media anchura. Subastas no va aquí (Visibilidad).
function ResultadosView({ v, canEdit }: { v: PlanView; canEdit: boolean }) {
  return (
    <div className="space-y-6">
      <Block id="aplicado">
        <Section title="Lo aplicado y su resultado" description="Cada propuesta R2/R3 aplicada, su predicción previa frente a lo medido al cerrar la ventana, con el mejor control disponible.">
          {v.checksFailed && <p role="alert">No se pudieron leer los controles de coste. Recarga para reintentar.</p>}
          {v.outcomes.length ? (
            <ul className="-mx-5 -mt-5 divide-y text-sm">
              {v.outcomes.map((o) => (
                <li key={o.id} id={`resultado-${o.id}`} className="scroll-mt-24 px-5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{o.title}</span>
                    <Badge tone={o.verdict === 'funciono' ? 'success' : o.verdict === 'perjudico' ? 'danger' : 'neutral'}>{o.verdict ? (VERDICT_LABEL[o.verdict] ?? o.verdict) : o.status === 'sin_datos' ? 'sin datos' : `se mide el ${day(o.evalOn)}`}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Aplicado el {day(o.appliedOn)}. {o.note ?? ''}
                  </div>
                  {o.verdict==='perjudico' && <p className="text-sm font-medium">Revisa el cambio y valora revertirlo con el responsable.</p>}
                  {v.reviewer && (o.reviewNote ? <p className="break-words text-sm">Revisión · {o.reviewNote}</p> :
                    o.verdict==='perjudico'||o.status==='sin_datos' ? <ReviewNote accountId={v.account.id} id={o.id} reason={o.verdict==='perjudico'?'perjudico':'sin_datos'}/> : null)}
                  {o.points?.length ? <details className="my-1 text-sm">
                    <summary className="cursor-pointer font-medium">{o.points.filter(p=>p.state!=='futuro').at(-1)?.state==='revisar'?'Revisar coste por conversión':'Controles de coste'}</summary>
                    <p className="text-xs text-muted-foreground">CPA de {o.scope===0?'toda la cuenta':o.scope===1?'una campaña':o.scope+' campañas'}. La comparación no demuestra la causa. Puede haber conversiones tardías.</p>
                    {o.points.map(p=><div key={p.day} className="flex flex-wrap justify-between gap-2 border-b py-1">
                      <span>Día {p.day} · {day(p.date)}</span>
                      {p.state!=='futuro' && p.state!=='sin_datos' && <span>{p.before===null?'Sin conversiones':money(p.before,v.account.currency)} → {p.after===null?'Sin conversiones':money(p.after,v.account.currency)}</span>}
                      <span>{{futuro:'Pendiente',sin_datos:'Sin cobertura',observacion:'Muestra limitada',revisar:'Revisar',estable:'Sin alerta'}[p.state]}</span>
                    </div>)}
                    <p className="text-xs">Revisa subidas desde el 20 % o gasto similar sin conversiones. Contrasta el embudo.</p>
                    {o.points.some(p=>p.business) ? <details className="my-2">
                      <summary className="cursor-pointer">Calidad tras el cambio</summary>
                      <p className="text-xs">Contactos atribuidos con consentimiento. Las ventas pueden llegar más tarde.</p>
                      {o.points.map(({business:b,day:n})=>b && <p key={n} className="py-1">
                        Día {n} · {b.total} leads · {b.qualified} cualificados · {b.sales} ventas registradas
                        <br/>{b.limited?'Muestra limitada':<>Por cualificado {money(b.cpq,v.account.currency)} · Por venta {money(b.cps,v.account.currency)}</>}
                      </p>)}
                    </details>:<p className="text-xs text-muted-foreground">Calidad comercial sin comprobar</p>}
                    {v.account.clientId && !v.account.simulated && <Link className="underline" href={`/dashboard/ads/leads/${v.account.clientId}?vista=embudo`}>Ver embudo</Link>}
                  </details>:null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nada aplicado con predicción todavía. Al responder «Hecho» a una propuesta de riesgo medio o alto, se medirá sola.</p>
          )}
          <LabServicesPanel accountId={v.account.id} canEdit={canEdit} />
        </Section>
      </Block>
      <Block id="experimentos">
        <Section title="Experimentos en esta cuenta" description="Una mitad al azar se trata y la otra es el control, 2-4 semanas. Solo dentro de una cuenta.">
          {v.experiments.length ? (
            <ul className="-mx-5 -mt-5 divide-y text-sm">
              {v.experiments.map((e) => (
                <li key={e.id} className="px-5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{e.title}</span>
                    <Badge tone={e.status === 'en_curso' ? 'warning' : 'neutral'}>{e.status === 'en_curso' ? `hasta el ${day(e.endsOn)}` : e.verdict ? (VERDICT_LABEL[e.verdict] ?? e.verdict) : e.status}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Tratadas: {e.treated.join(', ')} · control: {e.control.join(', ')}. {e.note ?? ''}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Ninguno. Una propuesta de riesgo bajo en 4 o más campañas se puede probar en la mitad.</p>
          )}
          <LabExperimentsPanel accountId={v.account.id} canEdit={canEdit} />
        </Section>
      </Block>
    </div>
  );
}

function AjustesView({ v, canEdit }: { v: PlanView; canEdit: boolean }) {
  return (
    <>
      <Block id="ajustes">
        <Section title="Ajustes de planificación de esta cuenta" description="Lo que el gestor sabe y la herramienta no: calidad del lead, capacidades de volumen, sector, separaciones con motivo y borradores de anuncio.">
          <AccountSettings v={v} canEdit={canEdit} />
        </Section>
      </Block>
      <Block id="datos">
        <Section title="Datos de planificación" description="Cada grupo se pide aparte: si uno falla, solo lo suyo queda «sin comprobar» con el error literal.">
          {v.data.length ? (
            <ul className="grid gap-1 text-xs sm:grid-cols-2">
              {v.data.map((d) => (
                <li key={d.kind} className="min-w-0 break-words">
                  <Badge tone={d.ok ? 'success' : 'warning'}>{d.ok ? 'ok' : 'error'}</Badge> {d.kind} · {when(d.syncedAt)}
                  {d.error && <span className="block text-muted-foreground">{d.error.slice(0, 200)}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Aún no se ha descargado nada de planificación.</p>
          )}
        </Section>
      </Block>
    </>
  );
}

export function PlanVistaView({ v, canEdit, vista }: { v: PlanView; canEdit: boolean; vista: PlanVista }) {
  return (
    <div className="space-y-6">
      {vista === 'dinero' ? <DineroView v={v} canEdit={canEdit} /> : vista === 'cliente' ? <ClienteView v={v} canEdit={canEdit} /> : vista === 'resultados' ? <ResultadosView v={v} canEdit={canEdit} /> : vista === 'ajustes' ? <AjustesView v={v} canEdit={canEdit} /> : <MargenView v={v} canEdit={canEdit} />}
    </div>
  );
}
