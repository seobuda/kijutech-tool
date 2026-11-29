import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronDown, ClipboardCheck, Compass, ExternalLink, History, IdCard, Inbox, ListChecks, Megaphone, Target, UserRoundCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageContainer, PageHeader, Section, StatCard } from '@/components/ui/page';
import { CrumbLabel } from '@/components/app-shell/crumb-label';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { accountDetail, type AccountDetail } from '@/lib/ads/views';
import { auditView } from '@/lib/ads/audit-views';
import { accountSignalsView } from '@/lib/ads/signals';
import { zonedParts } from '@/lib/ads/rules';
import { REVIEW_DAYS, REVIEW_DAYS_NO_LEVEL } from '@/lib/ads/finding-rules';
import { checkedCount, cplCell, cplText } from '@/lib/ads/cpl-display';
import { LIGHT_LABEL } from '@/lib/ads/plan-labels';
import { FindingCard } from '../../finding-card';
import { AccountIdCopy } from '../../account-id-copy';
import { dataFreshness } from '@/lib/ads/hoy-cartera';
import { adsDeepLink } from '@/lib/ads/links';
import { OpenFoldOnHash, ProvisionalGoalButton } from './account-actions';
import { AuditSection } from './audit-section';
import { SignalsSection } from './signals-section';
import { GoldenCasesList } from '../../golden-cases';
import { scriptView } from '@/lib/ads/revision-views';
import { ScriptBottom, ScriptMargin, ScriptTop } from './review-script';
import { marginView } from '@/lib/ads/plan-views';
import { ItemCard as PlanItemCard } from './planificacion/plan-section';
// Lote 5A: visibilidad (profesor de subasta, G1) y tabla de campañas (F3).
import { visibilityView } from '@/lib/ads/share-views';
import { CampaignsTable, VisibilitySection } from './visibility-section';

export const dynamic = 'force-dynamic';

const TZ = 'Europe/Madrid';
const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: '—' };
const OUTCOME = { ok: { label: 'sin problemas', tone: 'success' }, hallazgo: { label: 'con hallazgo', tone: 'danger' }, no_comprobado: { label: 'no comprobada', tone: 'warning' } } as const;
const when = (iso: string) => new Date(iso).toLocaleString('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const money = (v: number | null | undefined, cur: string | null) => {
  if (v === undefined) return '—';
  if (v === null) return '—';
  try {
    return v.toLocaleString('es-ES', { style: 'currency', currency: cur || 'EUR', maximumFractionDigits: v >= 100 ? 0 : 2 });
  } catch {
    return v.toFixed(2);
  }
};

/**
 * U12: de cuándo son los datos de la ficha, con la misma fuente y el mismo formato que Hoy y Cartera (`dataFreshness`):
 * el último día completo de la cuenta y la última descarga correcta de MÉTRICAS (no de cualquier fuente: el historial
 * de cambios puede ir al día con las métricas caídas).
 */
function freshnessLine(d: AccountDetail, now: Date): string {
  const metricas = d.coverage?.sources.find((x) => x.source === 'metricas')?.lastOkAt ?? null;
  return dataFreshness({ lastComplete: [d.account.lastCoverage], lastDownloads: [metricas] }, now).text;
}

/** Sección plegada por defecto (U7): lo que se consulta de vez en cuando, no en cada revisión. */
function Fold({ id, title, description, children }: { id: string; title: string; description: string; children: React.ReactNode }) {
  return (
    <details id={id} className="group scroll-mt-32 rounded-xl border bg-card shadow-xs">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-[15px] font-semibold">{title}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>
        </span>
        <ChevronDown className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t p-5">{children}</div>
    </details>
  );
}

/** Ancla de una sección: deja sitio a la cabecera fija de la aplicación y al índice. */
function Anchor({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <div id={id} className="scroll-mt-32">
      {children}
    </div>
  );
}

// Google Ads · Cuenta · Resumen (diseño §2 y §7; U7, U12, U14 y U16 de la revisión del 29 nov). Ficha de una cuenta en el
// orden del día de la revisión: cifras, hallazgos abiertos, acuerdo de objetivos y el guion de 7 puntos (1-3, 4 auditoría,
// 5 margen, después del clic, 6-7 terceros y cierre), con un índice fijo de anclas. «Reglas» y «Línea de tiempo» van
// plegadas al final. Las pantallas de la cuenta (Términos, Planificación, Mes, Acuerdo) son sub-pestañas del layout.
// Sin llamadas a Google.
export default async function AdsAccountPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await requirePagePermission('view');
  const { accountId } = await params;
  const [d, audit, signals, canEdit, margin] = await Promise.all([accountDetail(user.tenantId, accountId), auditView(user.tenantId, accountId), accountSignalsView(user.tenantId, accountId), checkPermission('edit').then((r) => r.ok), marginView(user.tenantId, accountId)]);
  if (!d || !audit || !signals) notFound();
  const now = new Date();
  const today = zonedParts(now, TZ).date;
  // Guion de revisión (7 puntos), acuerdo de objetivos, riesgo de baja y pendientes del cliente.
  const script = await scriptView(user.tenantId, accountId, d);
  if (!script) notFound();
  // --- Lote 5A (inicio): datos de «Campañas» y «Visibilidad» ---
  const visibility = await visibilityView(user.tenantId, accountId, now);
  // --- Lote 5A (fin) ---
  const a = d.account;
  const r = d.row;
  // Las cuentas simuladas no existen en Google Ads: sin enlace.
  const gads = a.simulated ? null : adsDeepLink({ customerId: a.customerId, view: 'resumen' });
  const live = d.findings.filter((f) => f.status === 'abierto' || f.status === 'silenciado');
  const closed = d.findings.filter((f) => f.status !== 'abierto' && f.status !== 'silenciado');
  // U4: «sin leads · 800 € gastados» frente a «sin datos» y «no comprobado» (cero frente a sin dato).
  const cpl = r ? cplText(cplCell(r), (v) => money(v, r.currency)) : null;
  const spent = r ? checkedCount(r.spentMonth, r.checked, (v) => money(v, r.currency)) : null;
  const conv7 = r ? checkedCount(r.conv7, r.checked, (v) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 })) : null;
  const levelLabel = a.level ? `nivel ${a.level}: cada ${REVIEW_DAYS[a.level]} días` : `sin nivel: cada ${REVIEW_DAYS_NO_LEVEL} días`;
  // U14: lo que «Marcar revisada» dará por leído.
  const unread = { audit: Boolean(audit.audit && !audit.audit.readAt), plan: Boolean(margin?.reviewAt && !margin.reviewReadAt) };
  const index: { id: string; label: string }[] = [
    { id: 'hallazgos', label: `Hallazgos (${live.length})` },
    // Lote 5A: campañas y visibilidad.
    { id: 'campanas', label: 'Campañas' },
    { id: 'visibilidad', label: 'Visibilidad' },
    { id: 'acuerdo', label: 'Acuerdo' },
    { id: 'guion', label: '1-3 · Guion' },
    { id: 'dinero', label: '4 · Dinero sin resultado' },
    { id: 'margen', label: '5 · Margen' },
    { id: 'despues-del-clic', label: 'Después del clic' },
    { id: 'cierre', label: '6-7 · Terceros y cierre' },
    { id: 'reglas', label: 'Reglas' },
    { id: 'cambios', label: 'Cambios' }
  ];

  return (
    <PageContainer className="space-y-6">
      <CrumbLabel label={a.name ?? a.customerIdLabel} />
      <OpenFoldOnHash />
      <PageHeader
        icon={Megaphone}
        title={a.name ?? a.customerIdLabel}
        description={
          <>
            <span className="block">{`Cuenta ${a.customerIdLabel} · ${a.clientName ? `cliente ${a.clientName}` : a.simulated ? 'simulada (sin cliente)' : 'sin cliente vinculado'}${a.level ? ` · nivel ${a.level}` : ''}.`}</span>
            <span className="mt-0.5 block text-xs">{freshnessLine(d, now)}.</span>
          </>
        }
        actions={
          gads || a.clientId ? (
            <div className="flex flex-wrap items-center gap-2">
              {/* F1 (Fable, tanda 4): abrir Google Ads y copiar el número desde la cabecera. Mientras el enlace profundo no
                  esté verificado (lib/ads/links.ts), Google abre la última cuenta usada: hay que comprobar el número. */}
              {gads && (
                <>
                  <Button asChild variant="outline" size="sm">
                    <a href={gads.url} target="_blank" rel="noreferrer noopener">
                      <ExternalLink aria-hidden /> {gads.label}
                    </a>
                  </Button>
                  {gads.checkAccount && <AccountIdCopy label={gads.checkAccount} />}
                </>
              )}
              {a.clientId && (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/dashboard/ads/leads/${a.clientId}`}>
                    <UserRoundCheck aria-hidden /> Leads del cliente
                  </Link>
                </Button>
              )}
              {a.clientId && canEdit && (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/dashboard/clientes/${a.clientId}`}>
                    <IdCard aria-hidden /> Ficha del cliente
                  </Link>
                </Button>
              )}
            </div>
          ) : undefined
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

      {/* U7: índice fijo con anclas (bajo la cabecera de la aplicación). Se desplaza en horizontal si no cabe. */}
      <nav aria-label="Índice de la ficha" className="sticky top-14 z-20 -mx-1 flex gap-1 overflow-x-auto rounded-xl border bg-background/95 px-2 py-1.5 text-sm backdrop-blur supports-[backdrop-filter]:bg-background/80">
        {index.map((x) => (
          <a key={x.id} href={`#${x.id}`} className="shrink-0 rounded-md px-2 py-1 whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground">
            {x.label}
          </a>
        ))}
      </nav>

      <Anchor id="hallazgos">
        <Section title={`Hallazgos abiertos (${live.length})`} description="Los vivos de esta cuenta, con su evidencia y las respuestas del gestor.">
          {live.length ? (
            <div className="space-y-3">
              {live.map((f) => (
                <FindingCard key={f.id} f={f} canEdit={canEdit} showAccount={false} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Inbox}
              title="Ningún hallazgo abierto"
              description={
                <>
                  Las reglas no ven nada en esta cuenta. Mira en{' '}
                  <a className="underline underline-offset-2" href="#reglas">
                    Reglas
                  </a>{' '}
                  si alguna quedó sin comprobar: eso no es «todo bien».
                </>
              }
              className="py-8"
            />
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
      </Anchor>

      {/* --- Lote 5A (inicio): tabla de campañas (F3) y visibilidad con el profesor de subasta (G1) --- */}
      {visibility && (
        <>
          <Anchor id="campanas">
            <Section title={`Campañas (${visibility.table.length})`} description="Estado, presupuesto del día, gasto, leads y coste por lead de los últimos 7 y 30 días cerrados, y en cuántas búsquedas sale cada una.">
              <CampaignsTable view={visibility} />
            </Section>
          </Anchor>
          <Anchor id="visibilidad">
            <Section title="Visibilidad: ¿en cuántas búsquedas salimos y por qué no en más?" description="Campaña a campaña: cuántas búsquedas se pierden por presupuesto y cuántas porque al anuncio le faltó fuerza (puja o calidad), qué hacer, cuánto costaría y con qué confianza. Todo se aplica a mano.">
              <VisibilitySection view={visibility} />
            </Section>
          </Anchor>
        </>
      )}
      {/* --- Lote 5A (fin) --- */}

      <Anchor id="acuerdo">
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
      </Anchor>

      <Anchor id="guion">
        <Section title="Guion de revisión · 1 a 3" description={`Lo que hace falta el día de la revisión profunda, en 7 puntos. Cadencia según el nivel del cliente (${levelLabel}).`}>
          <ScriptTop s={script} d={d} />
        </Section>
      </Anchor>

      <Anchor id="dinero">
        <Section title="4 · ¿Dónde se va el dinero sin resultado?" description="Auditoría de higiene de la cuenta: los 3 primeros, y debajo la auditoría completa por tandas. Nada cambia solo en Google Ads: cada corrección se aplica a mano.">
          <AuditSection accountId={a.id} view={audit} canEdit={canEdit} />
        </Section>
      </Anchor>

      {/* U7: un solo punto 5 (antes había dos): lo limitado por presupuesto con el CPL en objetivo y los 3 primeros de la planificación. */}
      <Anchor id="margen">
        <Section title="5 · ¿Dónde hay margen?" description="Campañas que podrían crecer y los 3 primeros de la revisión de planificación (presupuesto, pujas, estructura y escalado), con su predicción. El resto, en Planificación.">
          <div className="space-y-4">
            <ScriptMargin s={script} />
            {margin?.top.length ? (
              <div className="space-y-3">
                {margin.top.map((i) => (
                  <PlanItemCard key={i.id} i={i} canEdit={canEdit} compact />
                ))}
              </div>
            ) : (
              <EmptyState icon={Compass} title={margin?.reviewAt ? 'Nada con margen claro' : 'Sin revisión de planificación todavía'} description={margin?.reviewAt ? 'La revisión de planificación no ve margen que proponer (mira el semáforo en Planificación).' : 'Se hace sola según el nivel del cliente; también desde Planificación → «Hacer la revisión ahora».'} className="py-8" />
            )}
            <p className="text-sm">
              <Link className="underline-offset-2 hover:underline" href={`/dashboard/ads/cuentas/${a.id}/planificacion`}>
                Ver la planificación completa
              </Link>
              {margin?.lights && ` · Semáforo para escalar: medición ${LIGHT_LABEL[margin.lights.medicion.state] ?? margin.lights.medicion.state}, calidad del lead ${LIGHT_LABEL[margin.lights.calidad.state] ?? margin.lights.calidad.state}, capacidad ${LIGHT_LABEL[margin.lights.capacidad.state] ?? margin.lights.capacidad.state}.`}
            </p>
          </div>
        </Section>
      </Anchor>

      <Anchor id="despues-del-clic">
        <Section title="Después del clic: leads, formularios, llamadas y cierres" description="Lo que no se ve desde las métricas de campaña: evidencia para el punto 6 del guion. Si algo falla, sale solo como hallazgo arriba.">
          <SignalsSection accountId={a.id} view={signals} canEdit={canEdit} today={today} />
        </Section>
      </Anchor>

      <Anchor id="cierre">
        <Section title="Guion de revisión · 6 y 7" description="Lo que esperamos de terceros y el cierre de la revisión.">
          <ScriptBottom s={script} d={d} canEdit={canEdit} levelLabel={levelLabel} unread={unread} />
        </Section>
      </Anchor>

      <Fold id="reglas" title={`Reglas (${d.rules.length})`} description="Resultado de la última evaluación de cada regla. «No comprobada» = faltan datos sanos o días completos: la regla no afirma nada.">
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
      </Fold>

      <Fold id="cambios" title={`Línea de tiempo de cambios (${d.changes.length})`} description="Del historial de cambios de Google Ads (30 días), con quién los hizo.">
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
      </Fold>
    </PageContainer>
  );
}
