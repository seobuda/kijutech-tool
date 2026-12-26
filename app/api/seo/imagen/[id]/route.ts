// SEO v2 · imagen de un artículo (26 dic 2026). Con permiso de ver y siempre de la cuenta del usuario. ?descargar=1 la baja.
import { getUserIfAllowed } from '@/lib/auth/permissions';
import { imageFile } from '@/lib/seo/articulos/articulos';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUserIfAllowed('view');
  if (!user) return new Response(null, { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return new Response(null, { status: 400 });
  const file = await imageFile(user.tenantId, id);
  if (!file) return new Response(null, { status: 404 });
  const download = new URL(request.url).searchParams.get('descargar') === '1';
  return new Response(new Uint8Array(file.data), {
    headers: {
      'Content-Type': file.mime,
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${file.name}"`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
