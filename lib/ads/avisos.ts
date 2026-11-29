import 'server-only';

// Módulo Google Ads · Avisos y tareas: el contexto para repartir (29 nov 2026; diseño v2 puntos 1 y 2). Lee el equipo por
// el directorio del núcleo (teamDirectory, lo implementa Operaciones) y el gestor de cada cuenta por la fuente de trabajo
// (taskOptions con el servicio «google_ads», de su caché: sin llamar a ClickUp). Ads nunca lee las tablas de Operaciones.
import { teamDirectory, workSource, type TaskOptions } from '@/lib/core/capabilities';
import { resolveRecipients, type OwnerLite, type PersonLite, type PersonTarget, type Resolution } from '@/lib/ads/avisos-rules';
import { loadRouting, type RoutingConfig } from '@/lib/ads/avisos-store';

/** Clave del servicio de Google Ads en las fichas de cliente de Operaciones. */
export const ADS_SERVICE_KEY = 'google_ads';

export type RoutingContext = {
  cfg: RoutingConfig;
  people: Map<string, PersonLite>;
  owner: OwnerLite;
  /** Opciones de encargo del cliente (caché por pasada). */
  options: (clientId: string | null) => Promise<TaskOptions | null>;
  /** Destinatarios de un hallazgo (con el gestor de su cliente). */
  resolve: (f: { kind: string; clientId: string | null }) => Promise<Resolution>;
};

export async function routingContext(tenantId: string): Promise<RoutingContext> {
  const dir = teamDirectory();
  const [cfg, people, owner] = await Promise.all([loadRouting(tenantId), dir ? dir.people(tenantId).catch(() => []) : Promise.resolve([]), dir ? dir.owner(tenantId).catch(() => null) : Promise.resolve(null)]);
  const byId = new Map(people.filter((p) => !p.userDeleted).map((p) => [p.profileId, p]));
  const cache = new Map<string, Promise<TaskOptions | null>>();
  const options = (clientId: string | null) => {
    if (!clientId) return Promise.resolve(null);
    const ws = workSource();
    if (!ws?.taskOptions) return Promise.resolve(null);
    if (!cache.has(clientId)) cache.set(clientId, ws.taskOptions(tenantId, clientId, ADS_SERVICE_KEY).catch(() => null));
    return cache.get(clientId)!;
  };
  return {
    cfg,
    people: byId,
    owner,
    options,
    resolve: async (f) => resolveRecipients(f.kind, cfg.routes, { people: byId, owner, gestorClickupId: (await options(f.clientId))?.defaults.assigneeId ?? null })
  };
}

/** El destino de un usuario de la herramienta: «dueno» si es el dueño, su ficha si tiene, o null. */
export async function targetOfUser(tenantId: string, userId: number, ctx?: RoutingContext): Promise<{ target: PersonTarget; name: string } | null> {
  const dir = teamDirectory();
  if (!dir) return null;
  if (await dir.isOwnerUser(tenantId, userId).catch(() => false)) return { target: 'dueno', name: ctx?.owner?.name ?? 'Dueño' };
  const people = ctx ? [...ctx.people.values()] : await dir.people(tenantId).catch(() => []);
  const p = people.find((x) => x.userId === userId && !x.userDeleted);
  if (!p) return null;
  return p.isOwner ? { target: 'dueno', name: p.name } : { target: `p:${p.profileId}`, name: p.name };
}
