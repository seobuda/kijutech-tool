import 'server-only';

// Google Ads · Hoy → lo del piloto de Ads (ADS-17-HOY). Une la bandeja de Operaciones (tarjetas y «pendiente de
// verificar», las mismas de Mi cabina y Para ti) con las reglas de Ads (lib/ads/pilot-inbox.ts). Solo lee: no barre
// verificaciones ni crea tarjetas trampa (eso pasa al abrir Mi cabina); una trampa ya activa sí se enseña, para que la
// tarjeta sea la misma en las dos pantallas. Las acciones (decidir, verificar) son las de siempre y comprueban en el
// servidor el permiso y la familia.
// Revisión (17 dic): con 25 tarjetas el tope de 20 escondía las 5 últimas y aun así las quitaba de «Tareas por aprobar».
// Ahora se pagina (`pa`, `pv`): los recuentos son del total, se pinta una página y todas las tarjetas son alcanzables.
// Un fallo de lectura devuelve `error` (aviso con «Reintentar»), nunca un cero.
import { cardsForUser, familiesOf, getPilots, pendingVerifications } from '@/lib/operaciones/cabina';
import { cardHash } from '@/lib/operaciones/cabina-check';
import { waitLabel } from '@/lib/operaciones/inbox';
import { ADS_PILOT_FAMILY, PILOT_VERIFY_FETCH, pilotAccess, pilotCounts, pilotPage, splitPilotCards, type PilotCounts, type PilotPage } from '@/lib/ads/pilot-inbox';
import { when } from '@/lib/ads/format';
import type { CardView } from '@/app/(dashboard)/dashboard/para-ti/action-card';
import type { VerificationView } from '@/app/(dashboard)/dashboard/para-ti/verification-card';

export type PilotData = {
  /** Solo la página pedida de cada grupo. */
  cards: CardView[];
  verifications: VerificationView[];
  /** Recuentos del total (no de la página). */
  counts: PilotCounts;
  pages: { aprobar: PilotPage; verificar: PilotPage };
  /** Propuestas de tarea que salen aquí como tarjeta (se quitan de «Tareas por aprobar»): todas, de todas las páginas. */
  moved: Set<string>;
  /** Ads sin piloto: solo llega a true con administración. */
  unassigned: boolean;
};

/** hidden: quien mira no decide lo de Ads (no se pide nada ni se avisa). error: no se pudo leer (sin detalle). */
export type PilotResult = { kind: 'hidden' } | { kind: 'error' } | { kind: 'ok'; data: PilotData };

const logError = (what: string, e: unknown) => console.error(`[ads] Hoy: piloto (${what})`, e instanceof Error ? e.message : e);

export async function loadPilot(
  user: { id: number; tenantId: string },
  opts: { isAdmin: boolean; canEdit: boolean; mine: boolean; proposalsActionable: boolean; pa?: number; pv?: number }
): Promise<PilotResult> {
  let pilots: Awaited<ReturnType<typeof getPilots>>;
  try {
    pilots = await getPilots(user.tenantId);
  } catch (e) {
    logError('pilotos', e);
    // Sin saber quién pilota: el aviso solo a quien podría decidir (las acciones piden «edit»).
    return opts.canEdit ? { kind: 'error' } : { kind: 'hidden' };
  }
  const access = pilotAccess({ userId: user.id, isAdmin: opts.isAdmin, canEdit: opts.canEdit, slot: pilots[ADS_PILOT_FAMILY], mine: opts.mine });
  if (!access.show) {
    if (!access.unassigned) return { kind: 'hidden' };
    return { kind: 'ok', data: { cards: [], verifications: [], counts: pilotCounts(0, 0), pages: { aprobar: pilotPage(0, 1), verificar: pilotPage(0, 1) }, moved: new Set(), unassigned: true } };
  }
  try {
    const [all, verifRows] = await Promise.all([
      cardsForUser(user.tenantId, user.id, [ADS_PILOT_FAMILY], familiesOf(pilots, user.id), { readOnly: true }),
      pendingVerifications(user.tenantId, [ADS_PILOT_FAMILY], PILOT_VERIFY_FETCH + 1)
    ]);
    const { cards, moved } = splitPilotCards(all, { proposalsActionable: opts.proposalsActionable });
    const verifMore = verifRows.length > PILOT_VERIFY_FETCH;
    const verifs = verifMore ? verifRows.slice(0, PILOT_VERIFY_FETCH) : verifRows;
    const pa = pilotPage(cards.length, opts.pa ?? 1);
    const pv = pilotPage(verifs.length, opts.pv ?? 1);
    const visible = cards.slice(pa.from, pa.to);
    const now = Date.now();
    const cardViews: CardView[] = visible.map((c, i) => ({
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
    const verifViews: VerificationView[] = verifs.slice(pv.from, pv.to).map((v) => ({
      id: v.id,
      title: v.title,
      clientName: v.clientName,
      href: v.href,
      checklist: v.checklist ?? [],
      due: when(v.dueAt),
      late: v.dueAt.getTime() < now
    }));
    return {
      kind: 'ok',
      data: { cards: cardViews, verifications: verifViews, counts: pilotCounts(cards.length, verifs.length, verifMore), pages: { aprobar: pa, verificar: pv }, moved, unassigned: access.unassigned }
    };
  } catch (e) {
    logError('bandeja', e);
    return { kind: 'error' };
  }
}
