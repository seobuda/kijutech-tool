// Módulo Web · captura de una página (1 ene 2027). Con permiso de ver y siempre de la cuenta del usuario.
import { getUserIfAllowed } from '@/lib/auth/permissions';
import { imagenDe } from '@/lib/web/runs/ver';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUserIfAllowed('view');
  if (!user) return new Response(null, { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return new Response(null, { status: 400 });
  const img = await imagenDe(user.tenantId, id);
  if (!img) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(img.data), { headers: { 'Content-Type': img.mime, 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' } });
}
