import { NextResponse } from 'next/server';
import { checkPermission, getUserIfAllowed } from '@/lib/auth/permissions';
import { contadoresMenu } from '@/lib/ads/tareas-datos';

export const dynamic = 'force-dynamic';

// Contadores del menú de Google Ads. Aparte de la página para no retrasarla. Solo números y fechas de los datos, sin datos de cuentas.
export async function GET(req: Request) {
  const user = await getUserIfAllowed('view');
  if (!user) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 });
  const raw = new URL(req.url).searchParams.get('cuenta');
  const accountId = raw && /^[0-9a-f-]{36}$/i.test(raw) ? raw : null;
  try {
    const isAdmin = (await checkPermission('admin')).ok;
    return NextResponse.json(await contadoresMenu(user.tenantId, { accountId, isAdmin }));
  } catch (e) {
    console.error('[ads] contadores del menú:', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'No se pudieron cargar los contadores' }, { status: 500 });
  }
}
