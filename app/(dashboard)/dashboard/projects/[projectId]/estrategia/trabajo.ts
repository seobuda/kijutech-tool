// Estrategia SEO · en qué está cada trabajo ya encargado: qué se espera y si toca comprobarlo a mano. Dos consultas por proyecto.
import 'server-only';
import { and, eq, inArray, or } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoArticles, seoBriefs, seoCycleLines, seoCycleSlots, seoTasks } from '@/lib/db/schema';
import { WRITING_MS } from '@/lib/seo/articulos/rules';
import { WAIT_LABEL } from '@/lib/seo/tareas/rules';
import { fecha } from './vista';

export type EnCurso = {
  /** Hueco de la estrategia; nulo si es una tarea suelta de la apuesta. */
  slotId: string | null;
  title: string;
  /** Qué se espera. Nulo: tiene una tarea por hacer, que ya sale en «Esta semana». */
  espera: string | null;
  href: string | null;
  /** Una persona puede darlo por comprobado: ya está hecho o Brain no tiene cómo verlo. Nunca un contenido (se apunta su dirección). */
  comprobar: boolean;
};

export async function trabajosEnCurso(tenantId: string, projectId: string, cycleId: string): Promise<EnCurso[]> {
  const slots = await db
    .select({ id: seoCycleSlots.id, title: seoCycleSlots.title, status: seoCycleSlots.status, planItemId: seoCycleSlots.planItemId, briefId: seoCycleSlots.briefId, brief: seoBriefs.status, briefData: seoBriefs.data, articleId: seoArticles.id, decision: seoArticles.decision })
    .from(seoCycleSlots)
    .innerJoin(seoCycleLines, and(eq(seoCycleLines.id, seoCycleSlots.lineId), eq(seoCycleLines.status, 'activa')))
    .leftJoin(seoBriefs, eq(seoBriefs.id, seoCycleSlots.briefId))
    .leftJoin(seoArticles, eq(seoArticles.briefId, seoCycleSlots.briefId))
    .where(and(eq(seoCycleSlots.tenantId, tenantId), eq(seoCycleSlots.projectId, projectId), eq(seoCycleSlots.cycleId, cycleId), inArray(seoCycleSlots.status, ['encargado', 'hecho'])))
    .orderBy(seoCycleSlots.dueWeek, seoCycleSlots.n);
  const refs = slots.flatMap((s) => [s.planItemId, s.articleId]).filter((x): x is string => Boolean(x));
  const lines = db.select({ id: seoCycleLines.id }).from(seoCycleLines).where(and(eq(seoCycleLines.tenantId, tenantId), eq(seoCycleLines.cycleId, cycleId), eq(seoCycleLines.status, 'activa')));
  const tasks = await db
    .select({ id: seoTasks.id, title: seoTasks.title, origin: seoTasks.origin, ref: seoTasks.originRef, status: seoTasks.status, waitReason: seoTasks.waitReason, waitUntil: seoTasks.waitUntil, verifyOn: seoTasks.verifyOn })
    .from(seoTasks)
    .where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), inArray(seoTasks.status, ['pendiente', 'esperando', 'hecha']), or(inArray(seoTasks.cycleLineId, lines), refs.length ? inArray(seoTasks.originRef, refs) : undefined)));
  // Con tarea ya cerrada y sin cerrar el trabajo, lo decide una persona; sin tarea aún, sale en la próxima pasada.
  const conTarea = new Set(refs.length ? (await db.select({ ref: seoTasks.originRef }).from(seoTasks).where(and(eq(seoTasks.tenantId, tenantId), eq(seoTasks.projectId, projectId), inArray(seoTasks.originRef, refs)))).map((t) => t.ref) : []);
  type Tarea = (typeof tasks)[number];
  const base = `/dashboard/projects/${projectId}`;
  const deTarea = (t: Tarea) =>
    t.status === 'pendiente'
      ? null
      : t.status === 'esperando'
        ? `${WAIT_LABEL[t.waitReason ?? ''] ?? 'Esperando'}${t.waitUntil && t.waitReason !== 'atascado' ? ` hasta el ${fecha(t.waitUntil)}` : ''}`
        : t.verifyOn
          ? `Hecho: Brain lo comprueba el ${fecha(t.verifyOn)}`
          : 'Hecho: falta comprobarlo';
  const usadas = new Set<string>();
  const out: EnCurso[] = [];
  for (const s of slots) {
    const suyas = tasks.filter((t) => t.ref && ((t.origin === 'plan' && t.ref === s.planItemId) || (t.origin === 'articulo' && t.ref === s.articleId)));
    suyas.forEach((t) => usadas.add(t.id));
    const t = suyas.find((x) => x.status === 'pendiente') ?? suyas.find((x) => x.status === 'esperando') ?? suyas[0];
    const contenido = Boolean(s.briefId);
    if (t) out.push({ slotId: s.id, title: s.title, espera: deTarea(t), href: `${base}/tareas?tarea=${t.id}`, comprobar: !contenido && t.status === 'hecha' });
    else if (s.status === 'hecho' || s.brief === 'usado') continue;
    else if (!contenido) out.push(conTarea.has(s.planItemId) ? { slotId: s.id, title: s.title, espera: 'Sin tarea abierta: di si está hecho', href: null, comprobar: true } : { slotId: s.id, title: s.title, espera: 'Encargado: su tarea sale en unos minutos', href: null, comprobar: false });
    else {
      const pedido = (s.briefData as { request?: { url?: string | null } } | null)?.request?.url;
      const escrito = s.briefData as { article?: unknown; articleStatus?: { state?: string; at?: string } } | null;
      const escribiendo = !escrito?.article && escrito?.articleStatus?.state === 'redactando' && Date.now() - Date.parse(escrito.articleStatus.at ?? '') < WRITING_MS;
      const e =
        s.decision === 'propuesta' ? { espera: 'Falta aprobar el artículo', href: `${base}/contenidos?vista=propuestas` }
        : s.decision === 'aprobada' && escribiendo ? { espera: 'Brain está escribiendo el artículo', href: null }
        : s.decision === 'aprobada' ? { espera: 'Falta terminar el artículo', href: `${base}/articulos/${s.articleId}` }
        : s.decision === 'descartada' ? { espera: 'El artículo se descartó', href: `${base}/articulos/${s.articleId}` }
        : s.brief === 'preparando' ? { espera: 'Brain prepara el guion', href: null }
        : s.brief === 'borrador' || s.brief === 'listo' ? { espera: 'Falta escribirlo y publicarlo', href: pedido && /^https:\/\//.test(pedido) ? pedido : null }
        : { espera: 'El guion no se pudo preparar', href: null };
      out.push({ slotId: s.id, title: s.title, ...e, comprobar: false });
    }
  }
  for (const t of tasks) if (!usadas.has(t.id)) out.push({ slotId: null, title: t.title, espera: deTarea(t), href: `${base}/tareas?tarea=${t.id}`, comprobar: false });
  return out;
}
