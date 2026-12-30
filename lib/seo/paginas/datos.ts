import 'server-only';

// SEO · dónde se guardan el contexto, los juicios y los veredictos: en el expediente del proyecto (seo_dossier_facts), en campos que
// su pantalla no enseña. Provisional: si crecen, tabla propia (docs/seo/CONTEXTO-Y-PAGINAS.md §4.6).
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { seoContentPages, seoDossierFacts } from '@/lib/db/schema';
import { sha1 } from '@/lib/core/crawl-extract';
import { urlKey } from '@/lib/seo/inventario/rules';
import { CAMPO_CONTEXTO, CAMPO_JUICIOS, CAMPO_VEREDICTOS, CAMPOS_INTERNOS, type Contexto, type Correccion, type Juicio, type Veredicto } from '@/lib/seo/paginas/rules';

export type Exec = Pick<Parameters<Parameters<typeof db.transaction>[0]>[0], 'select' | 'insert' | 'update'>;
export type TextoGuardado = { texto: string; anteriores: { texto: string; por: string | null; hasta: string }[] };
export type ContextoView = { texto: string; por: string | null; el: string; /** Nulo: todavía no se ha podido leer este texto. */ entendido: Contexto | null; /** Lo último que se leyó, aunque el texto haya cambiado después. Para no volver a proponer lo que ya no se vende mientras se lee. */ vigente: Contexto | null };
export const huellaDe = (texto: string) => sha1(texto).slice(0, 16);

type Guardado = { contexto: ContextoView | null; juicios: Record<string, Juicio>; correcciones: Record<string, Correccion>; veredictos: Record<string, Veredicto>; calculado: string | null; /** Cuándo se leyó y se cambió el contexto. */ leidoEl: string | null; textoEl: string | null };
export async function leerGuardado(tenantId: string, projectId: string, q: Pick<Exec, 'select'> = db): Promise<Guardado> {
  const rows = await q.select().from(seoDossierFacts).where(and(eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.tenantId, tenantId), inArray(seoDossierFacts.field, [...CAMPOS_INTERNOS])));
  const de = (field: string, source: string) => rows.find((r) => r.field === field && r.source === source);
  const t = de(CAMPO_CONTEXTO, 'persona');
  const texto = (t?.value as TextoGuardado | undefined)?.texto ?? '';
  const leido = de(CAMPO_CONTEXTO, 'ia')?.value as { h: string; c: Contexto } | undefined;
  const v = de(CAMPO_VEREDICTOS, 'ia');
  return {
    // Una lectura de un texto anterior no vale para el de ahora.
    contexto: t && texto ? { texto, por: t.decidedBy, el: (t.decidedAt ?? t.updatedAt).toISOString(), entendido: leido?.h === huellaDe(texto) ? leido.c : null, vigente: leido?.c ?? null } : null,
    leidoEl: de(CAMPO_CONTEXTO, 'ia')?.updatedAt.toISOString() ?? null,
    textoEl: t?.updatedAt.toISOString() ?? null,
    juicios: (de(CAMPO_JUICIOS, 'ia')?.value ?? {}) as Record<string, Juicio>,
    correcciones: (de(CAMPO_JUICIOS, 'persona')?.value ?? {}) as Record<string, Correccion>,
    veredictos: (v?.value ?? {}) as Record<string, Veredicto>,
    calculado: v?.updatedAt.toISOString() ?? null
  };
}

export async function guardar(q: Exec, i: { tenantId: string; projectId: string; field: string; source: 'persona' | 'ia'; value: unknown; by?: string | null; /** Suma claves a lo que había en vez de sustituirlo. */ sumar?: boolean }): Promise<void> {
  const now = new Date();
  const v = JSON.stringify(i.value);
  const quien = i.source === 'persona' ? { decidedBy: i.by?.slice(0, 120) ?? null, decidedAt: now } : {};
  await q
    .insert(seoDossierFacts)
    .values({ tenantId: i.tenantId, projectId: i.projectId, field: i.field, source: i.source, value: i.value as object, confidence: i.source === 'persona' ? 100 : 40, status: i.source === 'persona' ? 'confirmado' : 'provisional', ...quien })
    .onConflictDoUpdate({ target: [seoDossierFacts.projectId, seoDossierFacts.field, seoDossierFacts.source], set: { value: i.sumar ? sql`${seoDossierFacts.value} || ${v}::jsonb` : sql`${v}::jsonb`, updatedAt: now, ...quien } });
}
/** Deshace una corrección. */
export async function quitarClave(q: Exec, tenantId: string, projectId: string, field: string, source: 'persona' | 'ia', key: string): Promise<void> {
  await q.update(seoDossierFacts).set({ value: sql`${seoDossierFacts.value} - ${key}::text`, updatedAt: new Date() }).where(and(eq(seoDossierFacts.tenantId, tenantId), eq(seoDossierFacts.projectId, projectId), eq(seoDossierFacts.field, field), eq(seoDossierFacts.source, source)));
}

const SOBRAN = ['retirar', 'redirigir'];
/** Direcciones (`urlKey`) que conviene quitar: ni se mejoran, ni se enlazan, ni se pide enlazar desde ellas. */
export async function paginasQueSobran(tenantId: string, projectId: string): Promise<Set<string>> {
  const g = await leerGuardado(tenantId, projectId);
  const ids = Object.entries(g.veredictos).filter(([id, v]) => SOBRAN.includes(v.a) && g.correcciones[id]?.d !== 'si').map(([id]) => id);
  if (!ids.length) return new Set();
  const rows = await db.select({ url: seoContentPages.url }).from(seoContentPages).where(and(eq(seoContentPages.tenantId, tenantId), eq(seoContentPages.projectId, projectId), inArray(seoContentPages.id, ids)));
  return new Set(rows.map((r) => urlKey(r.url)));
}
