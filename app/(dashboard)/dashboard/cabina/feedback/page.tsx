import Link from 'next/link';
import { MessageSquareWarning } from 'lucide-react';
import { requirePagePermission } from '@/lib/auth/permissions';
import { EmptyState, PageContainer, PageHeader, Section } from '@/components/ui/page';
import { aiLevel, aiLevelGap } from '@/lib/operaciones/cabina-ladders';
import { aiQualityByType, feedbackSince, VERIFY_CATEGORIES, type VerifyCategory } from '@/lib/operaciones/cabina';
import { taskType } from '@/lib/core/capabilities';

export const dynamic = 'force-dynamic';

const day = (d: Date) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' });

// Feedback de la semana (modelo operativo §6.9; en M1 a mano, para I+D IA): lo que los pilotos marcaron «algo está mal»
// o «deshacer», agrupado por tipo de trabajo y categoría, y la calidad de la IA por tipo en 90 días.
export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  const user = await requirePagePermission('edit');
  const sp = await searchParams;
  const days = [7, 30, 90].includes(Number(sp.dias)) ? Number(sp.dias) : 7;
  const [rows, quality] = await Promise.all([feedbackSince(user.tenantId, days), aiQualityByType(user.tenantId)]);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(r.taskType, [...(groups.get(r.taskType) ?? []), r]);
  const label = (t: string) => taskType(t)?.label ?? t;

  return (
    <PageContainer className="space-y-5">
      <PageHeader
        icon={MessageSquareWarning}
        title="Feedback de los pilotos"
        actions={
          <div className="flex items-center gap-3 text-sm">
            {[7, 30, 90].map((d) => (
              <Link key={d} href={`/dashboard/cabina/feedback?dias=${d}`} aria-current={d === days ? 'page' : undefined} className={d === days ? 'font-semibold' : 'text-brand underline-offset-2 hover:underline'}>
                {d} días
              </Link>
            ))}
            <Link href="/dashboard/cabina" className="text-brand underline-offset-2 hover:underline">
              Volver
            </Link>
          </div>
        }
      />

      {quality.length > 0 && (
        <Section title="Calidad de la IA por tipo · 90 días">
          <ul className="-m-5 divide-y text-sm">
            {quality.map((q) => (
              <li key={q.taskType} className="flex flex-wrap gap-x-6 px-5 py-3">
                <span className="min-w-60 font-medium">{label(q.taskType)}</span>
                <span>{q.verified} verificadas</span>
                <span>{q.verified ? Math.round((100 * q.bad) / q.verified) : 0} % con algo mal o deshechas</span>
                <span className={aiLevel(q, taskType(q.taskType)?.actionClass) === 'muestra' ? 'font-medium text-emerald-700' : 'text-muted-foreground'}>
                  {aiLevel(q, taskType(q.taskType)?.actionClass) === 'muestra' ? 'Se verifica 1 de cada 5 (con pocas, el margen de error es grande)' : `Se verifica todo · ${aiLevelGap(q, taskType(q.taskType)?.actionClass)}`}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {groups.size === 0 ? (
        <EmptyState icon={MessageSquareWarning} title="Sin feedback en estos días" description="Aquí sale lo que los pilotos marcan «algo está mal» o «deshacer» al verificar lo que hizo la IA." />
      ) : (
        [...groups.entries()].map(([t, list]) => (
          <Section key={t} title={`${label(t)} · ${list.length}`}>
            <ul className="-m-5 divide-y text-sm">
              {list.map((r) => (
                <li key={r.id} className="px-5 py-3">
                  <p className="font-medium">
                    {r.status === 'deshecha' ? 'Deshacer' : 'Algo está mal'}
                    {r.category ? ` · ${VERIFY_CATEGORIES[r.category as VerifyCategory] ?? r.category}` : ''}
                  </p>
                  <p className="mt-0.5 text-pretty">{r.note}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{[r.title, r.clientName, r.who, day(r.at)].filter(Boolean).join(' · ')}</p>
                </li>
              ))}
            </ul>
          </Section>
        ))
      )}
    </PageContainer>
  );
}
