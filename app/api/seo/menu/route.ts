import { NextResponse } from 'next/server';
import { checkPermission, getUserIfAllowed } from '@/lib/auth/permissions';
import { listPending } from '@/lib/seo/cartera/cartera';
import { personOfUser } from '@/lib/seo/equipo/equipo';
import { listTasks } from '@/lib/seo/tareas/tareas';

export const dynamic = 'force-dynamic';

// Contadores del menú de SEO. Aparte de la página para no retrasarla. Solo números.
export async function GET() {
  const user = await getUserIfAllowed('view');
  if (!user) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  try {
    const [me, isAdmin] = await Promise.all([personOfUser(user.tenantId, user.id), checkPermission('admin').then((r) => r.ok)]);
    const [mine, pending] = await Promise.all([me ? listTasks(user.tenantId, { assigneeId: me.id, status: ['pendiente'] }) : [], isAdmin ? listPending(user.tenantId) : []]);
    return NextResponse.json({ todayTasks: mine.length, pendingDecisions: pending.length });
  } catch (e) {
    console.error('[seo] contadores del menú:', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'No se pudieron cargar los contadores' }, { status: 500 });
  }
}
