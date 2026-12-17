import 'server-only';

// Módulo Google Ads · oportunidades del CRM (ADS-17-OPORT): punto de entrada del servidor.
// Quien llama ya ha comprobado el permiso (como lib/ads/access.ts): `view` para leer la instantánea. Esta función no
// escribe en ninguna tabla, no programa tareas y no toca el conector del núcleo.
//  - Opcional: si no se enciende (`enabled`), devuelve «apagado» sin leer nada. Por defecto está apagado.
//  - Aislamiento: el cliente tiene que ser de la cuenta (tenant) y la conexión se busca por cuenta Y cliente.
//  - Reutiliza el token cifrado que el cliente ya guardó para GoHighLevel (client_connections); se descifra aquí, se usa
//    para leer y se descarta. No sale en el resultado ni en los errores. No pide más acceso: sin el permiso de
//    oportunidades, la respuesta es «sin_permiso».
//  - Alternativas: CSV anonimizado (texto en memoria, no se guarda) y datos simulados.
//  - El resultado (OpportunitySnapshot) no lleva identificadores externos ni datos personales: se puede pasar a la pantalla.
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { clientConnections, clients } from '@/lib/db/schema';
import { decrypt } from '@/lib/ai/encryption';
import type { OpportunitySnapshot, OppSourceKind, StageMap } from '@/lib/ads/opportunities/contract';
import { buildOpportunitySnapshot, emptySnapshot } from '@/lib/ads/opportunities/rules';
import { parseOpportunityCsv, type DateOrder } from '@/lib/ads/opportunities/csv';
import { simulatedOpportunities } from '@/lib/ads/opportunities/fixtures';
import { OppSourceError, readGhlOpportunities, type GhlDeps } from '@/lib/ads/opportunities/ghl';

/** El adaptador es opcional: apagado salvo que alguien lo encienda expresamente. */
export const OPPORTUNITIES_ENABLED_BY_DEFAULT = false;

export type OpportunityLoadOptions = {
  enabled: boolean;
  source: OppSourceKind;
  /** Etapa del embudo → etapa de Kijutech, confirmada por una persona. Sin mapa solo cuentan las ganadas. */
  stageMap?: StageMap;
  /** Solo GoHighLevel: limitar a un embudo. */
  pipelineId?: string | null;
  /** Solo GoHighLevel: cruzar con los envíos de formulario (usa el permiso de formularios que ya tiene el token). */
  crossWithForms?: boolean;
  /** Solo CSV. */
  csvText?: string;
  dateOrder?: DateOrder | null;
  months?: number;
  now?: Date;
};

const DAY = 86_400_000;

async function ownClient(tenantId: string, clientId: string): Promise<boolean> {
  const [c] = await db.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), eq(clients.tenantId, tenantId))).limit(1);
  return Boolean(c);
}

/** Conexión de GoHighLevel del cliente DE ESTA CUENTA. Devuelve la subcuenta y el secreto cifrado; nunca el token. */
async function ghlConnection(tenantId: string, clientId: string): Promise<{ locationId: string; enc: string; iv: string } | null> {
  const [c] = await db
    .select({ externalId: clientConnections.externalId, enc: clientConnections.secretEncrypted, iv: clientConnections.secretIv })
    .from(clientConnections)
    .where(and(eq(clientConnections.tenantId, tenantId), eq(clientConnections.clientId, clientId), eq(clientConnections.kind, 'gohighlevel')))
    .limit(1);
  return c && c.externalId ? { locationId: c.externalId, enc: c.enc, iv: c.iv } : null;
}

export async function loadOpportunitySnapshot(tenantId: string, clientId: string, opts: OpportunityLoadOptions, deps: GhlDeps = {}): Promise<OpportunitySnapshot> {
  if (!opts.enabled) return emptySnapshot('apagado', 'La lectura de oportunidades del CRM está apagada.');
  if (!tenantId || !clientId || !(await ownClient(tenantId, clientId))) return emptySnapshot('sin_conexion', 'Cliente no encontrado.', opts.source);
  const now = opts.now ?? new Date();
  const months = Math.max(3, Math.min(opts.months ?? 15, 24));
  const since = new Date(now.getTime() - months * 31 * DAY);
  const stageMap = opts.stageMap ?? {};

  if (opts.source === 'simulado') {
    const sim = simulatedOpportunities(now);
    return buildOpportunitySnapshot({ source: 'simulado', records: sim.records, submissions: sim.submissions, stageMap: opts.stageMap ?? sim.stageMap, stageLabels: sim.stageLabels, now, since, warnings: ['Datos simulados: no son de ningún cliente.'] });
  }

  if (opts.source === 'csv') {
    const r = parseOpportunityCsv(opts.csvText ?? '', { now, dateOrder: opts.dateOrder ?? null });
    if (!r.ok) return emptySnapshot('error', r.error, 'csv');
    const warnings = [...r.warnings];
    if (r.rejected.length) warnings.push(`${r.rejected.length} fila(s) descartada(s) (la primera, línea ${r.rejected[0].line}: ${r.rejected[0].reason})`);
    return buildOpportunitySnapshot({ source: 'csv', records: r.records, submissions: null, stageMap, stageLabels: r.stageLabels, now, since, warnings });
  }

  const conn = await ghlConnection(tenantId, clientId);
  if (!conn) return emptySnapshot('sin_conexion', 'Este cliente no tiene GoHighLevel conectado (Clientes → ficha → Conexiones).', 'ghl');
  // El token solo vive dentro de esta función: se descifra, se pasa a la lectura y no se devuelve ni se registra.
  const token = ((): string | null => {
    try {
      return decrypt(conn.enc, conn.iv);
    } catch {
      return null;
    }
  })();
  if (!token) return emptySnapshot('error', 'No se pudo leer el token guardado de GoHighLevel.', 'ghl');
  let read: Awaited<ReturnType<typeof readGhlOpportunities>> | null = null;
  try {
    read = await readGhlOpportunities(token, conn.locationId, { since, now, pipelineId: opts.pipelineId ?? null, crossWithForms: opts.crossWithForms }, deps);
  } catch (e) {
    if (e instanceof OppSourceError) return emptySnapshot(e.code, e.message, 'ghl');
    console.error('[ads/opportunities] fallo al leer GoHighLevel', e instanceof Error ? e.name : 'desconocido');
    return emptySnapshot('error', 'No se pudieron leer las oportunidades.', 'ghl');
  }
  if (!read) return emptySnapshot('error', 'No se pudieron leer las oportunidades.', 'ghl');
  return buildOpportunitySnapshot({
    source: 'ghl',
    records: read.records,
    submissions: read.submissions,
    stageMap,
    stageLabels: read.stageLabels,
    now,
    since,
    truncated: read.truncated,
    warnings: read.warnings,
    counts: { droppedOtherLocation: read.droppedOtherLocation, invalidDates: read.invalidDates }
  });
}
