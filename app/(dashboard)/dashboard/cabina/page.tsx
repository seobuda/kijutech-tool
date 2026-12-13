import Link from 'next/link';
import { ListChecks, MessageSquareWarning, PlaneTakeoff, Settings2, Sparkles } from 'lucide-react';
import { getTenantRoleNames, requirePagePermission, roleAllows } from '@/lib/auth/permissions';
import { AutoRefresh } from '@/components/ui/auto-refresh';
import { EmptyState, PageContainer, PageHeader, Section } from '@/components/ui/page';
import { FlashScope } from '@/components/ui/flash';
import { PILOT_FAMILY_LABEL } from '@/lib/core/capabilities';
import { waitLabel } from '@/lib/operaciones/inbox';
import { pilotLevel } from '@/lib/operaciones/cabina-ladders';
import { calibrationOf, cardsForUser, familiesOf, getPilots, pendingVerifications, sweepVerifications } from '@/lib/operaciones/cabina';
import { CARD_SECTION_LIMIT } from '@/lib/operaciones/cards';
import { cardHash } from '@/lib/operaciones/cabina-check';
import { ActionCardItem, type CardView } from '../para-ti/action-card';
import { VerificationItem, type VerificationView } from '../para-ti/verification-card';

export const dynamic = 'force-dynamic';

const day = (d: Date) => d.toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

// Mi cabina (M1 del modelo operativo, 13 dic 2026; docs/M1-CABINA-PILOTO.md). La pantalla del piloto: lo que ha hecho la
// IA y espera que lo verifique, y las tarjetas de sus familias de trabajo para aprobar con su segunda verificación. La
// administración sigue decidiendo en «Para ti»; aquí ve sus propias familias (o todas si no pilota ninguna).
export default async function CabinaPage() {
  const user = await requirePagePermission('edit');
  const isAdmin = roleAllows(await getTenantRoleNames(user.id), 'admin');
  const pilots = await getPilots(user.tenantId);
  const mine = familiesOf(pilots, user.id);
  const scope = mine.length ? mine : isAdmin ? null : [];
  await sweepVerifications(user.tenantId).catch((e) => console.error('[cabina] barrido:', e instanceof Error ? e.message : e));
  const [cards, verifs, calib] = await Promise.all([
    scope && !scope.length ? Promise.resolve([]) : cardsForUser(user.tenantId, user.id, scope, mine),
    pendingVerifications(user.tenantId, scope, 30),
    calibrationOf(user.tenantId, user.id)
  ]);
  const visible = cards.slice(0, CARD_SECTION_LIMIT);
  const now = Date.now();
  const views: CardView[] = visible.map((c, i) => ({
    key: c.key,
    sourceKey: c.sourceKey,
    itemId: c.itemId,
    level: c.level,
    canMarkDone: c.canMarkDone,
    wait: waitLabel(c.since),
    delegatedTo: null,
    sameContext: i > 0 && Boolean(c.card.context) && visible[i - 1].card.context === c.card.context,
    card: c.card,
    seen: cardHash(c.card)
  }));
  const vviews: VerificationView[] = verifs.map((v) => ({
    id: v.id,
    title: v.title,
    clientName: v.clientName,
    href: v.href,
    checklist: v.checklist ?? [],
    due: day(v.dueAt),
    late: v.dueAt.getTime() < now
  }));
  const noScope = scope !== null && scope.length === 0;

  return (
    <FlashScope>
      <PageContainer className="space-y-5">
        <PageHeader
          icon={PlaneTakeoff}
          title="Mi cabina"
          description={mine.length ? mine.map((f) => PILOT_FAMILY_LABEL[f]).join(' · ') : isAdmin ? 'Todas las familias' : undefined}
          actions={
            <div className="flex items-center gap-3 text-sm">
              <Link href="/dashboard/cabina/feedback" className="inline-flex items-center gap-1 text-brand underline-offset-2 hover:underline">
                <MessageSquareWarning className="size-4" aria-hidden />
                Feedback
              </Link>
              {isAdmin && (
                <Link href="/dashboard/cabina/ajustes" className="inline-flex items-center gap-1 text-brand underline-offset-2 hover:underline">
                  <Settings2 className="size-4" aria-hidden />
                  Pilotos
                </Link>
              )}
              <AutoRefresh />
            </div>
          }
        />

        {noScope ? (
          <EmptyState icon={PlaneTakeoff} title="Aún no pilotas ninguna familia de trabajo" description="Pide a dirección que te asigne una familia de trabajo." />
        ) : (
          <>
            <Section title={`Pendiente de verificar${vviews.length ? ` · ${vviews.length}` : ''}`} description={vviews.length ? 'Lo que ha hecho la IA: compruébalo y califícalo.' : undefined}>
              {vviews.length ? (
                <div className="-m-5 divide-y">
                  {vviews.map((v) => (
                    <VerificationItem key={v.id} v={v} />
                  ))}
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ListChecks className="size-4" aria-hidden />
                  Nada pendiente de verificar.
                </p>
              )}
            </Section>

            <Section title={`Para aprobar${cards.length ? ` · ${cards.length}` : ''}`} description={cards.length ? 'Lee qué se hará y qué esperamos; después, «Hazlo».' : undefined}>
              {views.length ? (
                <div className="-m-5 divide-y">
                  {views.map((c) => (
                    <ActionCardItem key={c.key} c={c} />
                  ))}
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Sparkles className="size-4" aria-hidden />
                  Nada por aprobar ahora.
                </p>
              )}
              {cards.length > views.length && <p className="-mx-5 -mb-5 mt-5 border-t px-5 py-3 text-sm text-muted-foreground">Y {cards.length - views.length} más: decide estas primero.</p>}
            </Section>

            {calib.length > 0 && (
              <Section title="Tu calibración · 90 días">
                <ul className="-m-5 divide-y text-sm">
                  {calib.map((c) => (
                    <li key={c.family} className="flex flex-wrap gap-x-6 gap-y-1 px-5 py-3">
                      <span className="w-40 font-medium">{PILOT_FAMILY_LABEL[c.family]}</span>
                      <span>
                        Preguntas: {c.preguntas.ok} de {c.preguntas.total}
                      </span>
                      <span>
                        Trampas detectadas: {c.trampas.detectadas} de {c.trampas.total}
                      </span>
                      <span className="text-muted-foreground">{pilotLevel(c) === 'solo_alto' ? 'Pregunta solo en riesgo alto' : 'Pregunta en riesgo medio y alto'}</span>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </PageContainer>
    </FlashScope>
  );
}
