// La pantalla «Plan» se unió a «Estrategia» (26 dic 2026). Los enlaces antiguos siguen valiendo.
import { redirect } from 'next/navigation';
import { requirePagePermission } from '@/lib/auth/permissions';

export default async function RumboPage({ params }: { params: Promise<{ projectId: string }> }) {
  await requirePagePermission('view');
  redirect(`/dashboard/projects/${(await params).projectId}/estrategia`);
}
