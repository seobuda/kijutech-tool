import 'server-only';

// Estrategia SEO · pasada diaria (26 dic 2026; docs/seo/ESTRATEGIA-ESPECIFICACION.md §3). En orden: relevo (arranca la que espera,
// propone la siguiente, prorroga o cierra), encargar lo aprobado, seguimiento y avisos, cierres y lecturas, y reseñas. Un fallo en
// un paso no para los demás ni a los otros proyectos: queda en el registro de errores. Proponer no crea trabajo ni gasto.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects } from '@/lib/db/schema';
import { demoMode } from '@/lib/core/demo';
import { assertProject, listAlerts, syncAlerts, syncUrgent } from '@/lib/seo/estrategia/avisos';
import { changePass } from '@/lib/seo/estrategia/cambio';
import { cycleAlerts, materialize } from '@/lib/seo/estrategia/ciclos';
import { readDue } from '@/lib/seo/estrategia/cierre';
import { StrategyError } from '@/lib/seo/estrategia/contrato';
import { relayPass } from '@/lib/seo/estrategia/relevo';
import { alertsOf } from '@/lib/seo/estrategia/seguimiento-rules';
import { track } from '@/lib/seo/estrategia/seguimiento';
import { getReviewProgram, reviewPass } from '@/lib/seo/resenas/programa';
import { programStalled } from '@/lib/seo/resenas/programa-rules';

/** Seguimiento de un proyecto: mira, propone un cambio si toca y deja al día los avisos. No encarga nada. */
export async function followUp(tenantId: string, projectId: string, now = new Date()): Promise<void> {
  await syncUrgent(tenantId, projectId, { now });
  const t = await track(tenantId, projectId, now);
  const notes = await changePass(tenantId, projectId, t, now);
  const alerts = t ? alertsOf({ data: t.data, bets: t.bets.filter((b) => b.status === 'activa'), needs: t.needs, today: t.today }) : [];
  const stuck = t ? await cycleAlerts(t.cycle) : [];
  // El aviso de resultado dice también por qué se propone cambiar, o por qué todavía no.
  await syncAlerts(tenantId, projectId, ['datos', 'ejecucion', 'resultado', 'cliente'], [...stuck, ...alerts.map((a) => ({ ...a, cycleId: t!.cycle.id, detail: a.kind === 'resultado' && a.lineId && notes.has(a.lineId) ? `${a.detail} ${notes.get(a.lineId)}` : a.detail }))], now);
  // Las reseñas dependen del cliente: es una recomendación, nunca un fallo de la estrategia.
  const program = await getReviewProgram(tenantId, projectId, now);
  const stalled = program.status === 'activo' && programStalled(program.readings);
  await syncAlerts(tenantId, projectId, ['resenas'], stalled ? [{ kind: 'resenas', key: 'resenas:paradas', severity: 'info', title: 'No entran reseñas nuevas', detail: 'Llevan 60 días o más sin crecer. Recuérdale al cliente que las pida con su enlace.' }] : [], now);
}

/** «Revisar ahora»: lo mismo que la pasada, sin encargar. */
export async function reviewNow(tenantId: string, projectId: string, now = new Date()): Promise<{ alerts: number }> {
  await assertProject(tenantId, projectId);
  await followUp(tenantId, projectId, now);
  return { alerts: (await listAlerts(tenantId, projectId)).length };
}

export async function strategyPass(tenantId: string, now = new Date()): Promise<{ projects: number; failed: number }> {
  if ((await demoMode(tenantId)) === 'bloqueada') return { projects: 0, failed: 0 };
  // Un cliente en pausa no genera trabajo.
  const rows = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.tenantId, tenantId), eq(projects.service, 'seo'), eq(projects.status, 'active')));
  const steps: [string, (projectId: string) => Promise<unknown>][] = [
    ['relevo', (p) => relayPass(tenantId, p, now)],
    ['encargar', async (p) => {
      const r = await materialize(tenantId, p);
      if (r.errores.length) throw new Error(r.errores.slice(0, 3).join(' | '));
    }],
    ['seguimiento', (p) => followUp(tenantId, p, now)],
    ['cierres y lecturas', (p) => readDue(tenantId, p, now)],
    ['reseñas', (p) => reviewPass(tenantId, p, now)]
  ];
  const failed = new Set<string>();
  for (const { id } of rows)
    for (const [name, run] of steps)
      try {
        await run(id);
      } catch (e) {
        failed.add(id);
        console.error(`[seo] estrategia: ${name}`, id, e instanceof StrategyError ? e.userMessage : e instanceof Error ? e.message : e);
      }
  return { projects: rows.length, failed: failed.size };
}
