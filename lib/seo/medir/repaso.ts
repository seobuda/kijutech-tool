// SEO · Un cambio que ha ido peor que el resto de la web abre un repaso (1 ene 2027). Reglas puras: la medición ya la
// hace el núcleo (lib/core/measure.ts); aquí solo se decide si merece que alguien lo mire.
import type { FindingInput } from '@/lib/core/findings-rules';
import { techniqueLabel } from '@/lib/core/techniques';
import { claveDe, ruta } from '@/lib/seo/indexacion/rules';

export const REPASO_SOURCE = 'seo.medir:repaso';
export const REPASO_KIND = 'seo.cambio_peor';
/** A los 28 días aún puede ser el vaivén normal tras un cambio. */
const MIN_DIAS = 56;
const CADUCA_DIAS = 240;

export const claveRepaso = (id: string) => `${REPASO_KIND}:${id}`;

export type Hecho = { id: string; technique: string; urls: string[]; doneAt: Date | null; outcome: unknown };
type Punto = { days: number; verdict?: string; effectPct?: number | null; valid?: boolean; confounders?: unknown[]; metric?: string };
const METRICA: Record<string, string> = { clics: 'clics', impresiones: 'impresiones', ctr: 'clics por cada vez que sale', posicion: 'posición' };
const dia = (d: Date) => d.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' });

/** `repasados`: los cambios que alguien ya ha repasado, uno a uno. */
export function repasos(hechos: Hecho[], ahora: Date, repasados: Set<string> = new Set()): FindingInput[] {
  return hechos.flatMap((h) => {
    // La última medición limpia: una posterior con otro cambio a la vez no dice que se haya arreglado.
    const p = ((h.outcome as { checkpoints?: Punto[] } | null)?.checkpoints ?? []).filter((c) => c.days >= MIN_DIAS && c.verdict !== 'sin_datos' && c.valid !== false && !c.confounders?.length).at(-1);
    if (!h.doneAt || p?.verdict !== 'no_funciono' || repasados.has(h.id)) return [];
    if (ahora.getTime() - h.doneAt.getTime() > CADUCA_DIAS * 86_400_000) return [];
    // Ya se ha vuelto a trabajar en esas páginas.
    const claves = new Set(h.urls.map(claveDe));
    if (hechos.some((o) => o.id !== h.id && o.technique !== 'repasar_cambio' && o.doneAt && o.doneAt > h.doneAt! && o.urls.some((u) => claves.has(claveDe(u))))) return [];
    const cuanto = typeof p.effectPct === 'number' ? `${Math.abs(Math.round(p.effectPct))} % peor` : 'Peor';
    const corto = `${cuanto} que el resto de la web en ${METRICA[p.metric ?? 'clics'] ?? 'clics'}, a los ${p.days} días. Hecho el ${dia(h.doneAt)}`;
    return [{
      kind: REPASO_KIND,
      dedupeKey: claveRepaso(h.id),
      url: h.urls.length === 1 ? h.urls[0] : null,
      evidence: {
        nombre: techniqueLabel(h.technique),
        urls: h.urls.length > 1 ? h.urls.slice(0, 20) : undefined,
        corto,
        detalle: `${corto}${h.urls.length > 1 ? ` en ${h.urls.length} páginas, como ${ruta(h.urls[0])}` : ''}`
      }
    }];
  });
}
