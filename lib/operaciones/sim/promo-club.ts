import 'server-only';
// F3 · Promoción de un solo club (16 dic 2026): de landing verificada a revisión de anuncios EXACTAMENTE UNA VEZ, en
// simulación. Solo si la verificación pura (promo-club-core.ts) pasa entera, se deja en la bandeja privada de simulación
// para Ads una revisión humana pendiente y un aviso interno simulado. Nada se publica, no se toca ninguna campaña y el
// aviso no se envía: es un registro que se ve en Operaciones → Pruebas.
//
// Almacenamiento existente, sin migración: ops_settings de la CUENTA DE PRUEBAS del tenant (ensureSimEnvironment), con
// dos claves por promoción, `promo_ads_review:<id>` y `promo_ads_notice:<id>`. La clave única (tenant, clave) es la
// idempotencia: la revisión se inserta con ON CONFLICT DO NOTHING y el aviso en la MISMA transacción, así que una
// repetición, dos pulsaciones a la vez o un corte a mitad nunca dejan dos revisiones ni una revisión sin aviso.
import { and, desc, eq, inArray, like } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/drizzle';
import { opsSettings } from '@/lib/db/schema';
import { ensureSimEnvironment, getSimEnvironment, isSimTenant, type SimEnv } from '@/lib/operaciones/sim/env';
import { parsePromoInput, PROMO_ID_RE, verifyPromo, type PromoInput, type PromoVerdict } from '@/lib/operaciones/sim/promo-club-core';

export const PROMO_REVIEW_PREFIX = 'promo_ads_review:';
export const PROMO_NOTICE_PREFIX = 'promo_ads_notice:';
const MAX_LIST = 50;

const REVIEW = z.object({
  promoId: z.string(),
  club: z.string(),
  offer: z.string(),
  validFrom: z.string(),
  validTo: z.string(),
  timezone: z.string(),
  landingUrl: z.string(),
  fingerprint: z.string(),
  verifiedOn: z.string(),
  checks: z.array(z.object({ label: z.string(), detail: z.string() })),
  status: z.enum(['pendiente', 'revisada']),
  createdAt: z.string(),
  createdBy: z.string(),
  reviewedAt: z.string().optional(),
  reviewedBy: z.string().optional(),
  simulated: z.literal(true)
});
export type PromoReview = z.infer<typeof REVIEW>;

const NOTICE = z.object({
  promoId: z.string(),
  to: z.string(),
  text: z.string(),
  at: z.string(),
  channel: z.literal('aviso interno simulado'),
  sent: z.literal(false)
});
export type PromoNotice = z.infer<typeof NOTICE>;

export type PromoInbox = { reviews: PromoReview[]; notices: PromoNotice[] };
export type PilotOutcome =
  | { status: 'bloqueada'; verdict: PromoVerdict }
  | { status: 'creada'; verdict: PromoVerdict; review: PromoReview }
  | { status: 'ya_en_bandeja'; verdict: PromoVerdict; review: PromoReview; sameVersion: boolean };

export class PromoPilotError extends Error {}

const owned = (tenantId: string, key: string) => and(eq(opsSettings.tenantId, tenantId), eq(opsSettings.key, key));

// Creación del entorno en frío, UNA vez por tenant. Sin esto, dos primeros ensayos a la vez llaman los dos a
// ensureSimEnvironment, insertan el mismo slug «<slug>-pruebas» y el segundo falla. En este proceso, las llamadas
// simultáneas del mismo tenant esperan a la misma promesa (no ocupan conexiones mientras esperan). Si el choque viene de
// otro proceso, solo se acepta el entorno ya REGISTRADO para este tenant en ops_sim_environments: nunca se adopta una
// cuenta por su slug, así que no se puede asociar la de otro tenant.
const creating = new Map<string, Promise<SimEnv>>();
const COLD_RETRIES = 5;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function ensureSimOnce(ownerTenantId: string): Promise<SimEnv> {
  const pending = creating.get(ownerTenantId);
  if (pending) return pending;
  const p = (async () => {
    try {
      return await ensureSimEnvironment(ownerTenantId);
    } catch (err) {
      for (let i = 0; i < COLD_RETRIES; i++) {
        const env = await getSimEnvironment(ownerTenantId);
        if (env) return env;
        await sleep(50 * (i + 1));
      }
      throw err;
    }
  })().finally(() => creating.delete(ownerTenantId));
  creating.set(ownerTenantId, p);
  return p;
}

/** La cuenta de pruebas del tenant; nunca la cuenta real. */
async function simTenantOf(ownerTenantId: string, create: boolean): Promise<string | null> {
  const env = (await getSimEnvironment(ownerTenantId)) ?? (create ? await ensureSimOnce(ownerTenantId) : null);
  if (!env) return null;
  // Defensa en profundidad: lo que se escribe aquí solo puede ir a una cuenta de pruebas.
  if (env.simTenantId === ownerTenantId || !(await isSimTenant(env.simTenantId))) throw new PromoPilotError('Entorno de pruebas no válido');
  return env.simTenantId;
}

function parseReview(value: string): PromoReview {
  return REVIEW.parse(JSON.parse(value));
}

function cleanPromoId(promoId: unknown): string {
  const id = String(promoId ?? '').trim();
  if (!PROMO_ID_RE.test(id)) throw new PromoPilotError('Identificador de promoción no válido');
  return id;
}

/**
 * Verifica y, solo si pasa todo, deja la revisión y el aviso simulados una única vez por promoción.
 * Un bloqueo no escribe nada: se corrige la landing ficticia y se vuelve a llamar.
 */
export async function runPromoPilot(ownerTenantId: string, raw: unknown, by: string, now = new Date()): Promise<PilotOutcome> {
  const verdict = verifyPromo(raw, now);
  if (!verdict.ok) return { status: 'bloqueada', verdict };
  const parsed = parsePromoInput(raw); // ya validado por verifyPromo; aquí se toman los valores recortados
  if (!parsed.ok) return { status: 'bloqueada', verdict };
  const { expected: e, landing: l }: PromoInput = parsed.input;
  const promoId = cleanPromoId(e.promoId);
  const sim = await simTenantOf(ownerTenantId, true);
  if (!sim) throw new PromoPilotError('Sin entorno de pruebas');

  const at = now.toISOString();
  const review: PromoReview = {
    promoId,
    club: e.club.trim(),
    offer: e.offer.trim(),
    validFrom: e.validFrom,
    validTo: e.validTo,
    timezone: e.timezone.trim(),
    landingUrl: l.url.trim(),
    fingerprint: verdict.fingerprint!,
    verifiedOn: verdict.localDate!,
    checks: verdict.checks.map((c) => ({ label: c.label, detail: c.detail })),
    status: 'pendiente',
    createdAt: at,
    createdBy: by.slice(0, 120),
    simulated: true
  };
  const notice: PromoNotice = {
    promoId,
    to: 'Ads (simulado)',
    text: `Revisión pendiente: «${review.offer}» de ${review.club} (${review.validFrom} → ${review.validTo}, ${review.timezone}). Landing verificada; no se ha publicado ni cambiado ninguna campaña.`,
    at,
    channel: 'aviso interno simulado',
    sent: false
  };
  const reviewKey = PROMO_REVIEW_PREFIX + promoId;
  const noticeKey = PROMO_NOTICE_PREFIX + promoId;

  const saved = await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(opsSettings)
      .values({ tenantId: sim, key: reviewKey, value: JSON.stringify(review), updatedAt: now })
      .onConflictDoNothing({ target: [opsSettings.tenantId, opsSettings.key] })
      .returning({ id: opsSettings.id });
    if (!inserted.length) {
      // Otra llamada ya la dejó (o la está dejando: ON CONFLICT esperó a que confirmara). No se crea otra.
      const [row] = await tx.select({ value: opsSettings.value }).from(opsSettings).where(owned(sim, reviewKey)).limit(1);
      return { created: false as const, value: row?.value ?? null };
    }
    const value = JSON.stringify(notice);
    await tx
      .insert(opsSettings)
      .values({ tenantId: sim, key: noticeKey, value, updatedAt: now })
      .onConflictDoUpdate({ target: [opsSettings.tenantId, opsSettings.key], set: { value, updatedAt: now } });
    return { created: true as const, value: null };
  });

  if (saved.created) return { status: 'creada', verdict, review };
  if (!saved.value) throw new PromoPilotError('La revisión existente no se pudo leer');
  const existing = parseReview(saved.value);
  return { status: 'ya_en_bandeja', verdict, review: existing, sameVersion: existing.fingerprint === review.fingerprint };
}

/** Bandeja privada de simulación para Ads del tenant (sus revisiones y avisos simulados), las más recientes primero. */
export async function listPromoInbox(ownerTenantId: string): Promise<PromoInbox> {
  const sim = await simTenantOf(ownerTenantId, false);
  if (!sim) return { reviews: [], notices: [] };
  const read = (prefix: string) =>
    db
      .select({ value: opsSettings.value })
      .from(opsSettings)
      .where(and(eq(opsSettings.tenantId, sim), like(opsSettings.key, `${prefix.replace(/_/g, '\\_')}%`)))
      .orderBy(desc(opsSettings.updatedAt), desc(opsSettings.key))
      .limit(MAX_LIST);
  const [reviewRows, noticeRows] = await Promise.all([read(PROMO_REVIEW_PREFIX), read(PROMO_NOTICE_PREFIX)]);
  const reviews: PromoReview[] = [];
  for (const r of reviewRows) {
    try {
      reviews.push(parseReview(r.value));
    } catch {
      // Un registro ilegible no tumba la bandeja.
    }
  }
  const notices: PromoNotice[] = [];
  for (const r of noticeRows) {
    try {
      notices.push(NOTICE.parse(JSON.parse(r.value)));
    } catch {
      // Igual que arriba.
    }
  }
  return { reviews, notices };
}

/** La persona de Ads marca la revisión simulada como hecha. Solo cambia el registro del ensayo. */
export async function markPromoReviewed(ownerTenantId: string, promoId: unknown, by: string, now = new Date()): Promise<PromoReview> {
  const id = cleanPromoId(promoId);
  const sim = await simTenantOf(ownerTenantId, false);
  if (!sim) throw new PromoPilotError('Esa revisión ya no está.');
  const key = PROMO_REVIEW_PREFIX + id;
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ value: opsSettings.value }).from(opsSettings).where(owned(sim, key)).for('update');
    if (!row) throw new PromoPilotError('Esa revisión ya no está.');
    const current = parseReview(row.value);
    if (current.status === 'revisada') return current;
    const next: PromoReview = { ...current, status: 'revisada', reviewedAt: now.toISOString(), reviewedBy: by.slice(0, 120) };
    await tx.update(opsSettings).set({ value: JSON.stringify(next), updatedAt: now }).where(owned(sim, key));
    return next;
  });
}

/** Borra el ensayo de una promoción (revisión y aviso, juntos) para poder repetirlo desde cero. Solo datos ficticios. */
export async function discardPromoRehearsal(ownerTenantId: string, promoId: unknown): Promise<void> {
  const id = cleanPromoId(promoId);
  const sim = await simTenantOf(ownerTenantId, false);
  if (!sim) return;
  await db.delete(opsSettings).where(and(eq(opsSettings.tenantId, sim), inArray(opsSettings.key, [PROMO_REVIEW_PREFIX + id, PROMO_NOTICE_PREFIX + id])));
}
