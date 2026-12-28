// Proyecto SEO → Resumen (rehecho el 13 dic 2026: docs/seo/DISENO-PANEL-METODOLOGIA-2026-12-13.md). Pregunta de la pantalla:
// «¿cómo va este proyecto y qué hago ahora?». Orden: tira de 5 cifras → «Ahora» (punto focal, reglas sin IA) y la
// metodología en 7 fases (siempre a la vista, también con el análisis completado) → una tarjeta por fase con datos y un
// enlace. Un bloque que falla no tumba el resumen: dice «No se pudo cargar» en su sitio (no un estado vacío falso).
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, eq, inArray } from 'drizzle-orm';
import { ArrowRight } from 'lucide-react';
import { Pantalla, Titulo } from '@/components/ui/piezas';
import { db } from '@/lib/db/drizzle';
import { clients, findings, interventions, projects } from '@/lib/db/schema';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { ProjectSeoNav } from '../seo-nav';
import { MetodologiaPanel } from '../metodologia-panel';
import { FigureStrip, type Figure } from '../_ui/cifras';
import { Ahora } from './ahora';
import { EstrategiaResumen } from './estrategia';
import { WebDemo } from './web-demo';
import { listPlanItems, planSchedule } from '@/lib/seo/plan/plan';
import { getPositionsView } from '@/lib/seo/posiciones/view';
import { getLocalView } from '@/lib/seo/local/view';
import { getGeogridView } from '@/lib/seo/local/geogrid-view';
import { getDemoBrief, getHeadlineFigures, getMethodologyView } from '@/lib/seo/metodologia/view';
import { GSC_CLASS_LABEL } from '@/lib/seo/arranque/rules';
import { strategyStates } from '@/lib/seo/cartera/cartera';
import { strategyNow, strategyPhase, type StrategyState } from '@/lib/seo/cartera/rules';
import { getActive } from '@/lib/seo/estrategia/seguimiento';
import { nowLines, PHASE_LABEL, PHASE_SECTION, phaseProgress, phasesFor, type PhaseKey } from '@/lib/seo/metodologia/rules';

const num = (n: number) => n.toLocaleString('es-ES');
const day = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const PLAN_TEXT = { ninguno: 'Sin rumbo del año', sombra: 'Rumbo del año, por revisar', propuesto: 'Rumbo del año, por aprobar', aprobado: 'Rumbo del año aprobado' } as const;
const GSC_STATE: Record<string, string> = { sin_asignar: 'sin Search Console', error: 'Search Console sin permiso', sin_descargar: 'descargando', propiedad_nueva: 'poco historial', poco_trafico: 'poco tráfico', con_datos: 'sin datos' };

function PhaseCard({ n, title, lines, href, cta }: { n?: number; title: string; lines: React.ReactNode[]; href: string; cta: string }) {
  return (
    <section className="flex flex-col rounded-xl border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {n != null && <span className="tabular-nums text-muted-foreground">{n} </span>}
          {title}
        </h3>
      </div>
      <ul className="mt-2 flex-1 space-y-1 text-sm text-muted-foreground">
        {lines.filter(Boolean).map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      <Link href={href} className="mt-3 inline-flex items-center gap-1 self-start text-sm text-brand hover:underline">
        {cta}
        <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </section>
  );
}

export default async function ResumenPage({ params }: { params: Promise<{ projectId: string }> }) {
  const user = await requirePagePermission('view');
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound();
  const [p] = await db.select({ id: projects.id, name: projects.name, clientId: projects.clientId, clientName: clients.name }).from(projects).leftJoin(clients, eq(clients.id, projects.clientId)).where(and(eq(projects.id, projectId), eq(projects.tenantId, user.tenantId))).limit(1);
  if (!p) notFound();
  const failed = new Set<string>();
  const safe = <T,>(x: Promise<T>, fallback: T, name: string) =>
    x.catch((e) => {
      console.error(`[seo] resumen ${name}:`, e instanceof Error ? e.message : e);
      failed.add(name);
      return fallback;
    });
  const [pos, figures, sched, planItems, open, ints, canEdit, isAdmin, estados, activa] = await Promise.all([
    safe(getPositionsView(user.tenantId, projectId), null, 'posiciones'),
    safe(getHeadlineFigures(user.tenantId, projectId), { gsc: null, leads: null }, 'cifras'),
    safe(planSchedule(user.tenantId, projectId), null, 'plan'),
    safe(listPlanItems(user.tenantId, projectId), [], 'plan'),
    safe(db.select({ severity: findings.severity }).from(findings).where(and(eq(findings.projectId, projectId), eq(findings.tenantId, user.tenantId), eq(findings.status, 'abierto'), inArray(findings.severity, ['critico', 'importante']))), [], 'hallazgos'),
    safe(db.select({ outcome: interventions.outcome }).from(interventions).where(and(eq(interventions.projectId, projectId), eq(interventions.tenantId, user.tenantId), eq(interventions.domain, 'seo'), eq(interventions.status, 'hecha'))), [], 'resultados'),
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok),
    safe(strategyStates(user.tenantId, [projectId]), new Map<string, StrategyState>(), 'estrategia'),
    safe(getActive(user.tenantId, projectId), null, 'estrategia')
  ]);
  const estrategia = estados.get(projectId) ?? null;
  const meth = await safe(getMethodologyView(user.tenantId, projectId, Boolean(pos?.lastCheck)), null, 'metodologia');
  const isLocal = meth?.facts.isLocal ?? false;
  const demoBrief = meth && !meth.facts.web.url ? await safe(getDemoBrief(user.tenantId, projectId), null, 'demo') : null;
  const [local, grid] = isLocal ? await Promise.all([safe(getLocalView(user.tenantId, projectId), null, 'local'), safe(getGeogridView(user.tenantId, projectId), null, 'local')]) : [null, null];

  const base = `/dashboard/projects/${projectId}`;
  const crit = open.filter((f) => f.severity === 'critico').length;
  const imp = open.length - crit;
  const monthIds = new Set((sched?.items ?? []).filter((i) => i.month === 0).map((i) => i.id));
  const thisMonth = planItems.filter((i) => i.status === 'pendiente' && monthIds.has(i.id));
  const monthHours = Math.round(thisMonth.reduce((s, i) => s + Number(i.estHours), 0) * 10) / 10;
  const verdict = (i: (typeof ints)[number]) => ((i.outcome ?? {}) as { verdict?: string }).verdict;
  const worked = ints.filter((i) => verdict(i) === 'funciono').length;
  const measured = ints.filter((i) => verdict(i) && verdict(i) !== 'no_medible').length;
  const f = meth?.facts;
  const g = figures.gsc;
  const gscState = failed.has('cifras') ? 'no se pudo cargar' : f ? GSC_STATE[f.gsc] : 'sin datos';

  const strip: Figure[] = [
    g ? { label: 'Clics', value: num(g.clicks), now: g.clicks, prev: g.prevClicks, href: `${base}/vivo` } : { label: 'Clics', value: null, state: gscState, href: `${base}/vivo` },
    g ? { label: 'Impresiones', value: num(g.impressions), now: g.impressions, prev: g.prevImpressions, href: `${base}/vivo` } : { label: 'Impresiones', value: null, state: gscState, href: `${base}/vivo` },
    figures.leads?.connected ? { label: 'Leads del mes', value: num(figures.leads.thisMonth), sub: `${num(figures.leads.prevMonth)} el mes anterior`, href: `${base}/vivo` } : { label: 'Leads del mes', value: null, state: failed.has('cifras') ? 'no se pudo cargar' : 'sin conectar' },
    pos && pos.summary.tracked > 0 ? { label: 'Top 10', value: `${pos.summary.top10} de ${pos.summary.tracked}`, sub: pos.lastCheck ? `${pos.summary.top3} en el top 3 · medido el ${day(pos.lastCheck.slice(0, 10))}` : `${pos.summary.top3} en el top 3`, href: `${base}/posiciones` } : { label: 'Top 10', value: null, state: failed.has('posiciones') ? 'no se pudo cargar' : 'sin medir', href: `${base}/posiciones` },
    failed.has('hallazgos')
      ? { label: 'Salud web', value: null, state: 'no se pudo cargar', href: `${base}/salud` }
      : f && !f.web.url
        ? { label: 'Salud web', value: null, state: 'sin web' }
        : f && (f.crawl === 'nunca' || f.crawl === 'en_curso' || f.crawl === 'error')
          ? { label: 'Salud web', value: null, state: f.crawl === 'en_curso' ? 'rastreando' : f.crawl === 'error' ? 'rastreo fallido' : 'sin rastrear', href: `${base}/salud` }
          : { label: 'Salud web', value: `${crit} grave${crit === 1 ? '' : 's'}`, sub: `${imp} importante${imp === 1 ? '' : 's'}`, tone: crit > 0 ? 'grave' : null, href: `${base}/salud` }
  ];

  // Una sola voz sobre la estrategia: su fase y «Ahora» salen de su estado real, no del trimestre antiguo.
  const phases = meth ? phasesFor(estrategia ? meth.phases.map((x) => (x.key === 'contenido' ? strategyPhase(x, estrategia) : x)) : meth.phases, isAdmin) : [];
  const lines = meth ? strategyNow(estrategia, isAdmin, base, nowLines({ facts: meth.facts, phases, started: meth.started, criticos: crit, mesPropuestas: thisMonth.length, mesHoras: monthHours, base, clientBase: p.clientId ? `/dashboard/clientes/${p.clientId}` : null })) : [];
  const phase = (k: PhaseKey) => meth?.phases.find((x) => x.key === k);
  const share = pos?.share.find((s) => s.isClient)?.share;
  const snap = local?.client?.snap;
  const lastGrid = grid?.runs[0];

  return (
    <Pantalla>
      <ProjectSeoNav projectId={projectId} active="resumen" />
      <Titulo>Resumen</Titulo>

      {g && (
        <p className="text-xs text-muted-foreground">
          Search Console hasta el {day(g.to)} · 28 días frente a los 28 anteriores
        </p>
      )}
      <FigureStrip figures={strip} />
      <EstrategiaResumen base={base} estado={estrategia} activa={activa} fallo={failed.has('estrategia')} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {meth ? (
          <>
            <Ahora projectId={projectId} lines={lines} canEdit={canEdit} />
            {/* El estado de la estrategia ya está en su bloque: aquí no se repite. */}
            <MetodologiaPanel projectId={projectId} phases={estrategia ? phases.map((x) => (x.key === 'contenido' ? { ...x, note: '' } : x)) : phases} index={phaseProgress(phases).index} setup={JSON.parse(JSON.stringify(meth.setup))} canEdit={canEdit} isAdmin={isAdmin} clientId={p.clientId} />
          </>
        ) : (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground lg:col-span-2">No se pudo cargar la metodología. Recarga la página.</p>
        )}
      </div>

      {demoBrief && f && canEdit && <WebDemo projectId={projectId} brief={demoBrief} isAdmin={isAdmin} skipped={f.skipped.includes('conn:web')} />}

      {meth && f && (
        <>
          <h2 className="sr-only">Por fase</h2>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <PhaseCard n={1} title={PHASE_LABEL.negocio} lines={[phase('negocio')?.note]} href={`${base}/${PHASE_SECTION.negocio}`} cta="Expediente" />
            <PhaseCard
              n={2}
              title={PHASE_LABEL.competencia}
             
              lines={[`${f.competidores.confirmados} confirmado${f.competidores.confirmados === 1 ? '' : 's'} · ${f.competidores.propuestos} por revisar`, share != null ? `Cuota de visibilidad: ${Math.round(share)} %` : null]}
              href={`${base}/${PHASE_SECTION.competencia}`}
              cta="Competencia"
            />
            <PhaseCard n={3} title={PHASE_LABEL.palabras} lines={[`${num(f.temas)} temas · ${num(f.volumenes)} búsquedas con volumen`]} href={`${base}/${PHASE_SECTION.palabras}`} cta="Palabras y temas" />
            <PhaseCard
              n={4}
              title={PHASE_LABEL.web}
             
              lines={!f.web.url ? [canEdit ? 'Proyecto sin web: añádela en Editar proyecto' : 'Proyecto sin web'] : [phase('web')?.note, f.crawl === 'reciente' || f.crawl === 'antiguo' ? (failed.has('hallazgos') ? 'Hallazgos: no se pudo cargar' : `${crit} graves · ${imp} importantes`) : null]}
              href={f.web.url || !canEdit ? `${base}/${PHASE_SECTION.web}` : `${base}/edit`}
              cta={f.web.url || !canEdit ? 'Salud web' : 'Editar proyecto'}
            />
            <PhaseCard
              n={5}
              title={PHASE_LABEL.datos}
             
              lines={[`Search Console: ${GSC_CLASS_LABEL[f.gsc].toLowerCase()}`, `Analytics: ${f.analytics ? 'conectado' : 'sin conectar'}`, pos ? `${pos.summary.tracked} búsquedas seguidas` : null]}
              href={`${base}/${PHASE_SECTION.datos}`}
              cta="Leads y visitas"
            />
            <PhaseCard n={6} title={PHASE_LABEL.contenido} lines={[`${meth.extras.briefs} brief${meth.extras.briefs === 1 ? '' : 's'} preparado${meth.extras.briefs === 1 ? '' : 's'}`]} href={`${base}/${PHASE_SECTION.contenido}`} cta="Estrategia" />
            <PhaseCard
              n={7}
              title={PHASE_LABEL.plan}
             
              lines={[PLAN_TEXT[meth.extras.plan], failed.has('plan') ? 'Propuestas: no se pudo cargar' : `${thisMonth.length} propuesta${thisMonth.length === 1 ? '' : 's'} este mes · ${String(monthHours).replace('.', ',')} h`]}
              href={`${base}/${PHASE_SECTION.plan}`}
              cta="Rumbo del año"
            />
            <PhaseCard
              title="Seguimiento"
              lines={[failed.has('resultados') ? 'No se pudo cargar' : ints.length ? `${ints.length} encargos hechos · ${measured} medidos · ${worked} funcionaron` : 'Aún no hay encargos hechos; se miden a las 4 semanas']}
              href={`${base}/plan?vista=resultados`}
              cta="Encargos medidos"
            />
            {isLocal && (
              <PhaseCard
                title="Local"
                lines={[
                  failed.has('local') ? 'No se pudo cargar' : snap ? (snap.rating != null ? `${String(snap.rating).replace('.', ',')} de 5 · ${snap.votes ?? 0} reseñas` : 'Sin valoración') : 'Ficha de Google sin confirmar',
                  lastGrid ? `Mapa por zonas: puesto medio ${lastGrid.avg ?? '—'}` : null
                ]}
                href={`${base}/local`}
                cta="Local"
              />
            )}
          </div>
        </>
      )}
    </Pantalla>
  );
}
