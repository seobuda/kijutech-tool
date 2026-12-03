// Google Ads · Planificación: la presentación de las cinco vistas (tanda 2 del piloto PA-PRES-01, 3 dic 2026). Sale de
// `planificacion/page.tsx` para poder pintarla y medirla en las pruebas. No se quita ninguna pieza de las 14 de antes:
//  - Barra común (`PlanBar`, no es bloque): de cuándo es la revisión, leída o no, el recuento y los botones.
//  - «Margen» (por defecto; es el punto 5 del guion, donde cae «Ver la planificación completa»): cifras, semáforo,
//    escenarios, y las secciones «5 · margen» y «Planificación».
//  - «Dinero y anuncios»: secciones «4 · dinero» y «Anuncios y recursos», con enlace a Rendimiento → Palabras clave.
//  - «Para el cliente»: sección «6 · terceros» y la revisión trimestral (aquí se muestra «Copiar revisión trimestral»).
//  - «Resultados»: lo aplicado y su resultado, y los experimentos.
//  - «Ajustes y datos»: ajustes de planificación de la cuenta y el estado de cada grupo de datos.
// Sin estado: las respuestas y los formularios siguen en `plan-section.tsx`. Quien solo puede ver, ve sin respuestas.
import Link from 'next/link';
import { LineChart } from 'lucide-react';
import { Badge, EmptyState, StatCard } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { Block } from '@/app/(dashboard)/dashboard/ads/block';
import { LIGHT_LABEL, PLAN_SECTIONS, VERDICT_LABEL } from '@/lib/ads/plan-labels';
import type { PlanItemView, PlanView } from '@/lib/ads/plan-views';
import { perfHref } from '@/lib/ads/perf-rules';
import { PLAN_VISTA_SECTIONS, type PlanVista } from '@/lib/ads/vistas';
import { money, num, when as fmtWhen } from '@/lib/ads/format';
import { AccountSettings, ItemCard, PlanHeaderActions } from './plan-section';

// P14 (piloto PA-PRES-01): el formato común de lib/ads/format.ts, no formateadores locales.
const when = (iso: string) => fmtWhen(iso);
const TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = { verde: 'success', ambar: 'warning', rojo: 'danger', gris: 'neutral' };

/** «Que mirar» de una sección: lo que está mal, los argumentos y borradores, y lo informativo que no es solo evidencia. */
const isMain = (i: PlanItemView) => i.status === 'mal' || i.kind === 'argumento' || i.kind === 'borrador' || (i.status === 'info' && i.kind !== 'evidencia');

/** Recuento de las pestañas: elementos «que mirar» de las secciones de cada vista (null sin revisión o sin secciones). */
export function planVistaCounts(v: PlanView): Record<PlanVista, number | null> {
  const count = (vista: PlanVista) => (v.review && v.summary && PLAN_VISTA_SECTIONS[vista].length ? v.items.filter((i) => PLAN_VISTA_SECTIONS[vista].includes(i.section) && isMain(i)).length : null);
  return { margen: count('margen'), dinero: count('dinero'), cliente: count('cliente'), resultados: count('resultados'), ajustes: count('ajustes') };
}

/** Barra común a las cinco vistas (antes, la sección «Revisión de planificación»). No es un bloque. */
export function PlanBar({ v, canEdit, vista }: { v: PlanView; canEdit: boolean; vista: PlanVista }) {
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {v.review
          ? `Revisión del ${when(v.review.createdAt)}${v.review.createdBy ? ` por ${v.review.createdBy}` : ' (automática)'}; datos del ${v.review.periodFrom} al ${v.review.periodTo}. ${v.review.readAt ? `Leída${v.review.readBy ? ` por ${v.review.readBy}` : ''}.` : 'Sin leer.'} Próxima: ${v.settings.nextReviewOn ?? 'según el nivel del cliente'}.`
          : 'Se hace sola con la cadencia del nivel del cliente (A cada 7 días, B 14, C 30) cuando la cuenta tiene estructura y métricas descargadas.'}
        {v.review && v.summary && (
          <span className="block">
            {v.counts.mal} cosas que mirar · {v.counts.info} de información · {v.counts.bien} bien · {v.counts.noComprobado} sin comprobar · {v.counts.apagada} apagadas por volumen.
          </span>
        )}
      </p>
      <PlanHeaderActions v={v} canEdit={canEdit} showQuarterly={vista === 'cliente'} />
      {v.settings.lastError && <p className="text-xs text-muted-foreground">Última descarga: {v.settings.lastError}</p>}
    </div>
  );
}

function SectionBlock({ v, canEdit, sectionKey }: { v: PlanView; canEdit: boolean; sectionKey: string }) {
  const sec = PLAN_SECTIONS.find((s) => s.key === sectionKey);
  if (!sec) return null;
  const list = v.items.filter((i) => i.section === sec.key);
  const main = list.filter(isMain);
  const rest = list.filter((i) => !main.includes(i));
  return (
    <Block id={`sec-${sec.key}`}>
      <Section title={sec.label} description={sec.description}>
        {main.length ? (
          <div className="space-y-3">
            {main.map((i) => (
              <ItemCard key={i.id} i={i} canEdit={canEdit} compact={main.length > 4} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Nada que mirar aquí.</p>
        )}
        {rest.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-muted-foreground">Todo lo revisado en esta sección ({rest.length}): también lo que está bien, lo informativo y lo que no se pudo comprobar</summary>
            <div className="mt-3 space-y-2">
              {rest.map((i) => (
                <ItemCard key={i.id} i={i} canEdit={canEdit} compact />
              ))}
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

function MargenView({ v, canEdit }: { v: PlanView; canEdit: boolean }) {
  const s = v.summary;
  const cur = v.account.currency;
  if (!v.review || !s) return <NoReview canEdit={canEdit} />;
  return (
    <>
      <Block id="cifras">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Gasto 30 días (sin marca)" value={money(s.spend30, cur)} hint={`Marca aparte: ${money(s.brandSpend30, cur)}`} />
          <StatCard label="Leads 30 días" value={num(s.leadsMonth, 1)} hint={`${s.leadsWeek} a la semana`} />
          <StatCard label="CPL 30 días" value={s.cpl30 === null && s.spend30 > 0 ? `sin leads · ${money(s.spend30, cur)} gastados` : s.cpl30 === null ? 'sin datos' : money(s.cpl30, cur)} tone={s.cpl30 === null && s.spend30 > 0 ? 'danger' : 'neutral'} hint={s.cplMax.value ? `Máximo ${money(s.cplMax.value, cur)} (${s.cplMax.note})` : `Sin CPL máximo: ${s.cplMax.note}`} />
          {/* Lote 5A (U10, D12): sin jerga; con solo el histórico no hay cifra del lead de más. */}
          <StatCard label="Coste de conseguir un lead más" value={s.marginalCpl === null ? 'sin estimar' : money(s.marginalCpl, cur)} hint={s.curve ? (s.curve.source === 'simulador' ? 'Estimado con los simuladores de presupuesto de Google' : 'Estimado con el histórico de la cuenta') : 'Hacen falta los simuladores de Google para estimarlo'} />
        </div>
      </Block>

      <div className="grid gap-6 lg:grid-cols-2">
        <Block id="semaforo">
          <Section title="Semáforo para escalar" description="No se propone subir presupuesto ni objetivo hasta que las tres luces estén en verde.">
            <ul className="space-y-2 text-sm">
              {(['medicion', 'calidad', 'capacidad'] as const).map((k) => (
                <li key={k} className="flex flex-wrap items-start gap-2">
                  <Badge tone={TONE[s.lights[k].state] ?? 'neutral'}>{LIGHT_LABEL[s.lights[k].state] ?? s.lights[k].state}</Badge>
                  <span>
                    <strong>{k === 'medicion' ? 'Medición' : k === 'calidad' ? 'Calidad del lead' : 'Capacidad del cliente'}:</strong> {s.lights[k].why}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm">{s.lights.green ? 'Las tres en verde: se puede hablar de escalar.' : 'Escalado bloqueado.'}</p>
          </Section>
        </Block>
        <Block id="escenarios">
          <Section title="Escenarios de presupuesto" description="Qué pasaría con más o menos presupuesto. El coste del lead DE MÁS se compara con el CPL máximo. Es un argumento para el cliente, no un botón.">
            {s.scenarios.length ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="py-1">Escenario</th>
                    <th>Gasto al mes</th>
                    <th>Leads</th>
                    <th>Lead adicional</th>
                  </tr>
                </thead>
                <tbody>
                  {s.scenarios.map((x) => (
                    <tr key={x.delta} className="border-t">
                      <td className="py-1">{x.delta === 0 ? 'Igual' : `${x.delta > 0 ? '+' : '−'}${Math.abs(Math.round(x.delta * 100))} %`}</td>
                      <td>{money(x.spend, cur)}</td>
                      <td>
                        {x.leadsLow}–{x.leadsHigh}
                        {x.overCapacity && <Badge tone="danger">supera la capacidad</Badge>}
                      </td>
                      <td>{x.delta === 0 || x.marginalCpl === null ? '—' : money(Math.abs(x.marginalCpl), cur)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
          </Section>
        </Block>
      </div>

      {PLAN_VISTA_SECTIONS.margen.map((k) => (
        <SectionBlock key={k} v={v} canEdit={canEdit} sectionKey={k} />
      ))}
    </>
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
      <Block id="trimestral">
        <Section title="Revisión trimestral" description="Guion fijo calculado por el código: objetivo frente a resultado, previsión, qué se probó, opciones y lo que tiene que hacer el cliente. Para la reunión; no se envía sola.">
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-xs">{s.quarterly}</pre>
        </Section>
      </Block>
    </>
  );
}

function ResultadosView({ v }: { v: PlanView }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Block id="aplicado">
        <Section title="Lo aplicado y su resultado" description="Cada propuesta R2/R3 aplicada, su predicción previa frente a lo medido al cerrar la ventana, con el mejor control disponible.">
          {v.outcomes.length ? (
            <ul className="-m-5 divide-y text-sm">
              {v.outcomes.map((o) => (
                <li key={o.id} className="px-5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{o.title}</span>
                    <Badge tone={o.verdict === 'funciono' ? 'success' : o.verdict === 'perjudico' ? 'danger' : 'neutral'}>{o.verdict ? (VERDICT_LABEL[o.verdict] ?? o.verdict) : o.status === 'sin_datos' ? 'sin datos' : `se mide el ${o.evalOn}`}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Aplicado el {o.appliedOn}. {o.note ?? ''}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nada aplicado con predicción todavía. Al responder «Hecho» a una propuesta R2/R3 (o al verla en el historial de cambios), se medirá sola.</p>
          )}
        </Section>
      </Block>
      <Block id="experimentos">
        <Section title="Experimentos en esta cuenta" description="Una mitad al azar se trata y la otra es el control, 2-4 semanas. Solo dentro de una cuenta.">
          {v.experiments.length ? (
            <ul className="-m-5 divide-y text-sm">
              {v.experiments.map((e) => (
                <li key={e.id} className="px-5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{e.title}</span>
                    <Badge tone={e.status === 'en_curso' ? 'warning' : 'neutral'}>{e.status === 'en_curso' ? `hasta el ${e.endsOn}` : e.verdict ? (VERDICT_LABEL[e.verdict] ?? e.verdict) : e.status}</Badge>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Tratadas: {e.treated.join(', ')} · control: {e.control.join(', ')}. {e.note ?? ''}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Ninguno. Una recomendación de riesgo bajo que aplica a 4 o más campañas se puede probar en la mitad («Probar en la mitad»).</p>
          )}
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
                <li key={d.kind}>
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
      {vista === 'dinero' ? <DineroView v={v} canEdit={canEdit} /> : vista === 'cliente' ? <ClienteView v={v} canEdit={canEdit} /> : vista === 'resultados' ? <ResultadosView v={v} /> : vista === 'ajustes' ? <AjustesView v={v} canEdit={canEdit} /> : <MargenView v={v} canEdit={canEdit} />}
    </div>
  );
}
