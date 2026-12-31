import 'server-only';

// SEO · los datos del negocio para Google, sacados de la ficha del cliente. Los enseña Salud web y los pone Brain.
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientAssets, clientLocations, clients, projectAssets } from '@/lib/db/schema';
import { isBusinessType } from '@/lib/core/business-types';
import { buildJsonLd, type JsonLdOutput } from '@/lib/seo/salud/jsonld';

const SOCIAL_KINDS = ['instagram', 'meta', 'linkedin', 'youtube', 'tiktok'];
export type DatosNegocio = { jsonld: JsonLdOutput; businessType: string; savedBusinessType: string | null; /** Dónde trabaja, según la ficha. */ zona: string | null };

export async function datosNegocio(tenantId: string, projectId: string, clientId: string | null, web: string | null, tipo?: string | null): Promise<DatosNegocio> {
  const out: DatosNegocio = { jsonld: { blocks: [], missing: ['El proyecto no tiene cliente: edítalo y elige el cliente.'] }, businessType: isBusinessType(tipo) ? tipo : 'LocalBusiness', savedBusinessType: null, zona: null };
  if (!clientId) return out;
  const [[client], locs, socials] = await Promise.all([
    db.select().from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1),
    db.select().from(clientLocations).where(and(eq(clientLocations.clientId, clientId), eq(clientLocations.tenantId, tenantId))).orderBy(asc(clientLocations.createdAt)),
    db
      .select({ value: clientAssets.value, inScope: projectAssets.projectId })
      .from(clientAssets)
      .leftJoin(projectAssets, and(eq(projectAssets.clientAssetId, clientAssets.id), eq(projectAssets.projectId, projectId)))
      .where(and(eq(clientAssets.clientId, clientId), eq(clientAssets.tenantId, tenantId), inArray(clientAssets.kind, SOCIAL_KINDS)))
  ]);
  if (!client) return out;
  out.savedBusinessType = client.businessType ?? null;
  out.zona = client.area;
  if (!isBusinessType(tipo) && isBusinessType(out.savedBusinessType)) out.businessType = out.savedBusinessType;
  out.jsonld = buildJsonLd({
    client: { name: client.name, legalName: client.legalName, summary: client.summary, logoUrl: client.logoUrl },
    webUrl: web,
    businessType: out.businessType,
    locations: locs.map((l) => ({ name: l.name, address: l.address, city: l.city, postalCode: l.postalCode, region: l.region, country: l.country, phone: l.phone, isPrimary: l.isPrimary })),
    socials: socials.map((s) => s.value?.trim() ?? '').filter((v) => /^https?:\/\//i.test(v))
  });
  return out;
}
/** El del negocio, sin la etiqueta `<script>`. */
export function comoObjeto(o: JsonLdOutput): Record<string, unknown> | null {
  const code = o.blocks.find((b) => b.key === 'negocio')?.code;
  if (!code) return null;
  try {
    return JSON.parse(code.slice(code.indexOf('{'), code.lastIndexOf('}') + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}
