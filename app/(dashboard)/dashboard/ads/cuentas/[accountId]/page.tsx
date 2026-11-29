import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Briefcase, CalendarRange, ClipboardCheck, History, Inbox, ListChecks, ListFilter, Megaphone, Target } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageContainer, PageHeader, Section, StatCard } from '@/components/ui/page';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { accountDetail } from '@/lib/ads/views';
import { auditView } from '@/lib/ads/audit-views';
import { accountSignalsView } from '@/lib/ads/signals';
import { zonedParts } from '@/lib/ads/rules';
import { REVIEW_DAYS, REVIEW_DAYS_NO_LEVEL } from '@/lib/ads/finding-rules';
import { checkedCount, cplCell, cplText } from '@/lib/ads/cpl-display';
import { FindingCard } from '../../finding-card';
import { ProvisionalGoalButton } from './account-actions';
import { AuditSection } from './audit-section';
import { SignalsSection } from './signals-section';
import { GoldenCasesList } from '../../golden-cases';
import { scriptView } from '@/lib/ads/revision-views';
import { ScriptBottom, ScriptTop } from './review-script';
import { marginView } from '@/lib/ads/plan-views';
import { ItemCard as PlanItemCard } from './planificacion/plan-section';
import { Compass } from 'lucide-react';

export const dynamic = 'force-dynamic';

const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: '—' };
const OUTCOME = { ok: { label: 'sin problemas', tone: 'success' }, hallazgo: { label: 'con hallazgo', tone: 'danger' }, no_comprobado: { label: 'no comprobada', tone: 'warning' } } as const;
const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const money = (v: number | null | undefined, cur: string | null) => {
  if (v === undefined) return '—';
  if (v === null) return '—';
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: v >= 100 ? 0 : 2 });
  } catch {
    return v.toFixed(2);
  }
};

// Google Ads · Cuenta (paso 2; diseño §2 y §7): expediente mínimo de una cuenta. Objetivo (provisional congelado o
// acordado), resumen de la cartera, hallazgos (vivos y cerrados en 30 días), estado de cada regla, línea de tiempo de
// cambios con su autor y revisiones con «Marcar revisada». Paso 3: auditoría de higiene como paso 4 del guion («¿dónde se
// va el dinero sin resultado?»). Paso 7: acuerdo de objetivos y guion de revisión de 7 puntos (el expediente como documento
// de traspaso), con pendientes del cliente, avisos al cliente (a aprobación), riesgo de baja y minutos. Sin llamadas a Google.
export default async function AdsAccountPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const [d, audit, signals, canEdit, margin] = await Promise.all([accountDetail(user.tenantId, accountId), auditView(user.tenantId, accountId), accountSignalsView(user.tenantId, accountId), checkPermission('edit').then((r) => r.ok), marginView(user.tenantId, accountId)]);
  if (!d || !audit || !signals) notFound();
  const today = zonedParts(new Date(), 'Europe/Madrid').date;
  // Paso 7: guion de revisión (7 puntos), acuerdo de objetivos, riesgo de baja y pendientes del cliente.
  const script = await scriptView(user.tenantId, accountId, d);
  if (!script) notFound();
  const a = d.account;
  const r = d.row;
  const live = d.findings.filter((f) => f.status === 'abierto' || f.status === 'silenciado');
  const closed = d.findings.filter((f) => f.status !== 'abierto' && f.status !== 'silenciado');
  // U4: «sin leads · 800 € gastados» frente a «sin datos» y «no comprobado» (cero frente a sin dato).
  const cpl = r ? cplText(cplCell(r), (v) => money(v, r.currency)) : null;
  const spent = r ? checkedCount(r.spentMonth, r.checked, (v) => money(v, r.currency)) : null;
  const conv7 = r ? checkedCount(r.conv7, r.checked, (v) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 })) : null;
  const levelLabel = a.level ? `nivel ${a.level}: cada ${REVIEW_DAYS[a.level]} días` : `sin nivel: cada ${REVIEW_DAYS_NO_LEVEL} días`;

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        icon={Megaphone}
        title={a.name ?? a.customerIdLabel}
        description={`Cuenta ${a.customerIdLabel} · ${a.clientName ? `cliente ${a.clientName}` : a.simulated ? 'simulada (sin cliente)' : 'sin cliente vinculado'}${a.level ? ` · nivel ${a.level}` : ''}. Expediente: objetivo, hallazgos, reglas, cambios y revisiones.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads">
                <ArrowLeft aria-hidden /> Hoy
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/cartera">
                <Briefcase aria-hidden /> Cartera
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/dashboard/ads/cuentas/${a.id}/mes`}>
                <CalendarRange aria-hidden /> Mes e informe
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href={`/dashboard/ads/cuentas/${a.id}/terminos`}>
                <ListFilter aria-hidden /> Lote de términos
              </Link>
            </Button>
            {/* Paso 10: planificación de la cuenta. */}
            <Button asChild size="sm" variant="outline">
              <Link href={`/dashboard/ads/cuentas/${a.id}/planificacion`}>
                <Compass aria-hidden /> Planificación
              </Link>
            </Button>
          </div>
        }
      />
      {a.simulated && (
        <div role="status" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Cuenta inventada para desarrollo y pruebas.
        </div>
      )}
      {d.coverage && !d.coverage.checked && (
        <div role="status" className="rounded-xl border bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          <strong className="text-foreground">Sin comprobar ahora mismo:</strong> {d.coverage.problems.map((p) => `${p.label} (${p.health})`).join(', ')}. Lo que se ve abajo puede estar atrasado.
        </div>
      )}

      {r && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Gasto del mes" value={spent?.text} tone={spent?.note ? 'warning' : 'neutral'} hint={spent?.note ? `${spent.note}: la cifra puede estar atrasada` : r.paceRatio !== null && r.reference ? `Proyección ${money(r.projection, r.currency)} (${r.paceRatio >= 1 ? '+' : ''}${Math.round((r.paceRatio - 1) * 100)} % frente a ${r.reference.mode === 'acuerdo' ? 'lo acordado' : 'la suma de presupuestos'})` : 'Sin presupuesto de referencia'} />
          <StatCard label="CPL 30 días" value={cpl?.text} tone={cpl?.tone === 'danger' ? 'danger' : cpl?.note ? 'warning' : 'neutral'} hint={cpl?.note ? cpl.note : r.target ? (r.target.kind === 'linea_base' ? `Frente a su línea base ${money(r.target.value, r.currency)}, sin objetivo de negocio` : `Objetivo ${r.target.kind === 'provisional' ? 'provisional ' : ''}${money(r.target.value, r.currency)}`) : 'Sin referencia'} />
          <StatCard label="Conversiones 7 días" value={conv7?.text} tone={conv7?.note ? 'warning' : 'neutral'} hint={conv7?.note ? conv7.note : `${r.conv30.toLocaleString('es-ES', { maximumFractionDigits: 1 })} en 30 días`} />
          <StatCard label="Medición" value={r.measurement === 'rota' ? 'Rota' : r.measurement === 'sana' ? 'Sana' : r.measurement === 'sin_datos' ? 'Sin datos' : r.measurement === 'no_comprobado' ? 'No comprobada' : 'Sin evaluar'} tone={r.measurement === 'rota' ? 'danger' : r.measurement === 'sana' ? 'success' : 'neutral'} hint={r.measurementNote ?? undefined} />
        </div>
      )}

      <Section
        title="Acuerdo de objetivos"
        description="Del cliente (no de la cuenta). Uno provisional es un supuesto congelado, no un objetivo de negocio. Junto a cada cifra, la calidad del dato."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href={`/dashboard/ads/cuentas/${a.id}/acuerdo`}>
              <Target aria-hidden /> {script.goal.kind === 'acordado' ? 'Ver o revisar el acuerdo' : 'Pactar el acuerdo'}
            </Link>
          </Button>
        }
      >
        {script.goal.kind ? (
          <div className="space-y-1 text-sm">
            <p>
              <Badge tone={script.goal.kind === 'acordado' ? 'success' : 'warning'}>{script.goal.kind === 'acordado' ? 'Acordado' : 'Provisional (supuesto)'}</Badge>{' '}
              {script.goal.source === 'simulado' && <Badge tone="neutral">simulado</Badge>}{' '}
              <span className="text-muted-foreground">
                {script.goal.version ? `versión ${script.goal.version}, ` : ''}desde el {script.goal.validFrom}
                {script.goal.agreedBy ? ` · ${script.goal.agreedBy}` : ''}
              </span>
            </p>
            <p>
              CPL máximo: <strong>{money(script.goal.cplMax, a.currency)}</strong>
              {script.goal.quality && <span className="text-xs text-muted-foreground"> ({script.goal.quality === 'crm' ? 'medido en CRM' : script.goal.quality === 'cliente' ? 'declarado por el cliente' : 'supuesto de sector'})</span>} · Presupuesto mensual:{' '}
              <strong>{money(script.goal.budgetUsual, a.currency)}</strong>
              {script.goal.budgetMin !== null && script.goal.budgetMax !== null && <span className="text-muted-foreground"> (banda {money(script.goal.budgetMin, a.currency)} a {money(script.goal.budgetMax, a.currency)})</span>}
              {script.goal.capacityPerWeek !== null && <> · Capacidad: <strong>{script.goal.capacityPerWeek}</strong>/semana</>}
            </p>
            {d.goal?.baselineFrom && <p className="text-xs text-muted-foreground">Línea base congelada: {d.goal.baselineFrom} a {d.goal.baselineTo}.</p>}
            {script.triggers.map((t) => (
              <p key={t.key} className="text-xs text-warning-strong">
                Toca revisar: {t.label}
              </p>
            ))}
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">Sin objetivo. El CPL se compara con su línea base (los 90 días anteriores a los últimos 30), sin objetivo de negocio.</p>
            {canEdit ? <ProvisionalGoalButton accountId={a.id} allowed={d.provisional.allowed} reason={d.provisional.reason} /> : <p className="text-xs text-muted-foreground">Hace falta permiso de edición para fijarlo.</p>}
          </div>
        )}
      </Section>

      <Section title="Guion de revisión" description={`Lo que hace falta el día de la revisión profunda, en 7 puntos. Cadencia según el nivel del cliente (${levelLabel}).`}>
        <ScriptTop s={script} d={d} />
      </Section>

      <Section
        title="4 · ¿Dónde se va el dinero sin resultado?"
        description="Auditoría de higiene de la cuenta (paso 4 del guion de revisión): los 3 primeros, y debajo la auditoría completa por tandas. Nada cambia solo en Google Ads: cada corrección se aplica a mano."
      >
        <AuditSection accountId={a.id} view={audit} canEdit={canEdit} />
      </Section>

      <Section
        title="Después del clic: leads, formularios, llamadas y cierres"
        description="Lo que no se ve desde las métricas de campaña (paso 6 del guion: ¿qué se espera de terceros?). Evidencia para la revisión; los avisos salen solos como hallazgos 3, 5, 6, 7 y 14."
      >
        <SignalsSection accountId={a.id} view={signals} canEdit={canEdit} today={today} />
      </Section>

      {/* Paso 10: «5 · ¿Dónde hay margen?» del guion (los 3 primeros de la revisión de planificación). */}
      <Section title="Planificación · ¿dónde hay margen? (punto 5 del guion)" description="Los 3 primeros de la revisión de planificación: presupuesto, pujas, estructura y escalado, con su predicción. El resto, en Planificación.">
        {margin?.top.length ? (
          <div className="space-y-3">
            {margin.top.map((i) => (
              <PlanItemCard key={i.id} i={i} canEdit={canEdit} compact />
            ))}
          </div>
        ) : (
          <EmptyState icon={Compass} title={margin?.reviewAt ? 'Nada con margen claro' : 'Sin revisión de planificación todavía'} description={margin?.reviewAt ? 'La revisión de planificación no ve margen que proponer (mira el semáforo en Planificación).' : 'Se hace sola según el nivel del cliente; también desde Planificación → «Hacer la revisión ahora».'} className="py-8" />
        )}
        <p className="mt-3 text-sm">
          <Link className="underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.id}/planificacion`}>
            Ver la planificación completa
          </Link>
          {margin?.lights && ` · Semáforo de escalado: medición ${margin.lights.medicion.state}, calidad del lead ${margin.lights.calidad.state}, capacidad ${margin.lights.capacidad.state}.`}
        </p>
      </Section>

      <Section title="Guion de revisión · 5 a 7" description="Margen, lo que esperamos de terceros y cierre de la revisión.">
        <ScriptBottom s={script} d={d} canEdit={canEdit} levelLabel={levelLabel} />
      </Section>

      <div id="hallazgos" />
      <Section title={`Hallazgos abiertos (${live.length})`} description="Los vivos de esta cuenta, con su evidencia y las respuestas del gestor.">
        {live.length ? (
          <div className="space-y-3">
            {live.map((f) => (
              <FindingCard key={f.id} f={f} canEdit={canEdit} showAccount={false} />
            ))}
          </div>
        ) : (
          <EmptyState icon={Inbox} title="Ningún hallazgo abierto" description="Las reglas no ven nada en esta cuenta. Mira abajo si alguna regla quedó sin comprobar: eso no es «todo bien»." className="py-8" />
        )}
        {signals.golden.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-muted-foreground">Casos de oro de esta cuenta ({signals.golden.length})</summary>
            <div className="mt-3">
              <GoldenCasesList cases={signals.golden} />
            </div>
          </details>
        )}
        {closed.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-muted-foreground">Cerrados en los últimos 30 días ({closed.length})</summary>
            <div className="mt-3 space-y-3">
              {closed.map((f) => (
                <FindingCard key={f.id} f={f} canEdit={canEdit} canGolden={canEdit} showAccount={false} />
              ))}
            </div>
          </details>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Reglas" description="Resultado de la última evaluación de cada regla. «No comprobada» = faltan datos sanos o días completos: la regla no afirma nada.">
          {d.rules.length ? (
            <ul className="-m-5 divide-y text-sm">
              {d.rules.map((x) => (
                <li key={x.rule} className="flex flex-wrap items-start justify-between gap-2 px-5 py-2">
                  <span>
                    <ListChecks className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                    {x.label}
                    {x.reason && <span className="block text-xs text-muted-foreground">{x.reason}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <Badge tone={OUTCOME[x.outcome as keyof typeof OUTCOME]?.tone ?? 'neutral'}>{OUTCOME[x.outcome as keyof typeof OUTCOME]?.label ?? x.outcome}</Badge> {when(x.at)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={Target} title="Aún sin evaluar" description="Las reglas se evalúan solas al terminar cada descarga." className="py-8" />
          )}
        </Section>

        <Section title="Línea de tiempo de cambios" description="Del historial de cambios de Google Ads (30 días), con quién los hizo.">
          {d.changes.length ? (
            <ul className="-m-5 divide-y text-sm">
              {d.changes.map((c, i) => (
                <li key={i} className="px-5 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <History className="mr-1 inline size-3.5 text-muted-foreground" aria-hidden />
                      {c.resourceType ?? 'cambio'}
                      {c.operation ? ` (${c.operation.toLowerCase()})` : ''}
                      {c.campaign ? ` · ${c.campaign}` : ''}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {when(c.at)} · {c.email || '—'} <Badge tone={c.actor === 'agencia' ? 'outline' : 'warning'}>{ACTOR[c.actor] ?? c.actor}</Badge>
                    </span>
                  </div>
                  {c.fields.length > 0 && <div className="text-xs text-muted-foreground">{c.fields.join(', ')}</div>}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={ClipboardCheck} title="Sin cambios guardados" description="Aún no se ha descargado el historial de cambios de esta cuenta (o no hubo cambios en 30 días)." className="py-8" />
          )}
        </Section>
      </div>
    </PageContainer>
  );
}
