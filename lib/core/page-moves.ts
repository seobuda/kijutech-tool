import 'server-only';

// Núcleo · páginas que han cambiado de dirección (1 ene 2027). Search Console y el último rastreo siguen hablando de la antigua
// durante semanas: sin esto, una página recién mudada parecería otra, sin visitas ni historia. Quien cambia la dirección lo
// apunta aquí; quien lee páginas pregunta cuál es la de ahora.
import { and, arrayOverlaps, eq, gt, ne, or } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { interventions, projectPageMoves } from '@/lib/db/schema';
import { urlVariants } from '@/lib/core/measure';

/** `deshecha`: ha vuelto a la dirección de antes. */
export type Mudanza = { de: string; a: string; deshecha: boolean };

const clave = (u: string) => {
  try {
    const x = new URL(u);
    return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '') || '/'}${x.search}`.toLowerCase();
  } catch {
    return u;
  }
};
/** Cambia en una lista las direcciones que sean la misma que `de`. */
export const cambiaEn = (urls: string[], de: string, a: string): string[] => [...new Set(urls.map((u) => (clave(u) === clave(de) ? a : u)))];

/** Sigue el rastro hasta la dirección de ahora. Con la misma dirección, es que no se ha movido. */
export function rastro(filas: { fromKey: string; toUrl: string }[]): (url: string) => string {
  const a = new Map(filas.map((f) => [f.fromKey, f.toUrl]));
  return (url) => {
    let u = url;
    for (let i = 0; i < 10; i++) {
      const sig = a.get(clave(u));
      if (!sig) break;
      u = sig;
    }
    return u;
  };
}
/** Devuelve la dirección de ahora de cualquier página del proyecto. `desde`: solo lo que se movió después de ese momento. */
export async function direccionDeAhora(projectId: string, desde?: Date): Promise<(url: string) => string> {
  return rastro(await db.select({ fromKey: projectPageMoves.fromKey, toUrl: projectPageMoves.toUrl }).from(projectPageMoves).where(and(eq(projectPageMoves.projectId, projectId), desde ? gt(projectPageMoves.movedAt, desde) : undefined)));
}

/** Apunta lo que se ha movido o ha vuelto. Se puede repetir sin efecto. Devuelve lo que cuenta: si se deshizo antes de quedar apuntada, no hubo mudanza. */
export async function apuntarMudanzas(tenantId: string, projectId: string, mudanzas: Mudanza[]): Promise<Mudanza[]> {
  const cuentan: Mudanza[] = [];
  for (const m of mudanzas) {
    const { de, a, deshecha } = m;
    await db.transaction(async (tx) => {
      if (deshecha) {
        const hubo = await tx.select({ de: projectPageMoves.fromKey, a: projectPageMoves.toUrl }).from(projectPageMoves).where(and(eq(projectPageMoves.projectId, projectId), or(eq(projectPageMoves.fromKey, clave(de)), and(eq(projectPageMoves.fromKey, clave(a)), eq(projectPageMoves.toUrl, de)))));
        // Si después se mudó a otro sitio, esa vuelta ya es historia.
        if (!hubo.length || hubo.some((h) => h.de === clave(de) && h.a !== a)) return;
      }
      cuentan.push(m);
      // Volver es otra mudanza: lo que se vio en la nueva mientras estuvo allí también es de esta página.
      const [desde, hasta] = deshecha ? [a, de] : [de, a];
      // La que vuelve a usarse deja de ser «antigua»: si no, llevaría a otra o daría vueltas.
      await tx.delete(projectPageMoves).where(and(eq(projectPageMoves.projectId, projectId), eq(projectPageMoves.fromKey, clave(hasta))));
      await tx.insert(projectPageMoves).values({ tenantId, projectId, fromKey: clave(desde), fromUrl: desde, toUrl: hasta }).onConflictDoUpdate({ target: [projectPageMoves.projectId, projectPageMoves.fromKey], set: { toUrl: hasta, movedAt: new Date() }, setWhere: ne(projectPageMoves.toUrl, hasta) });
      // Lo que se está midiendo cuenta las dos: los clics de antes están en la antigua y los de después, en la nueva.
      const suyas = await tx.select({ id: interventions.id, urls: interventions.urls }).from(interventions).where(and(eq(interventions.tenantId, tenantId), eq(interventions.projectId, projectId), arrayOverlaps(interventions.urls, urlVariants(de))));
      for (const i of suyas) {
        const sin = i.urls.filter((u) => clave(u) !== clave(a));
        const urls = deshecha ? sin : [...sin, a];
        if (urls.join() !== i.urls.join()) await tx.update(interventions).set({ urls }).where(eq(interventions.id, i.id));
      }
    });
  }
  return cuentan;
}
