// SEO · Un cambio que ha ido peor que el resto de la web abre un repaso (1 ene 2027). Reglas puras: la medición ya la
// hace el núcleo (lib/core/measure.ts); aquí solo se decide si merece que alguien lo mire.
import type { FindingInput } from '@/lib/core/findings-rules';
import { GAP_DAYS } from '@/lib/core/measure-rules';
import { techniqueLabel } from '@/lib/core/techniques';
import { claveDe } from '@/lib/seo/indexacion/rules';

export const REPASO_SOURCE = 'seo.medir:repaso';
export const REPASO_KIND = 'seo.cambio_peor';
/** A los 28 días aún puede ser el vaivén normal tras un cambio. */
const MIN_DIAS = 56;
const CADUCA_DIAS = 240;
/** Lo antes que se pudo ver: medir otra vez a los 90 días no reabre lo ya repasado. */
const VISIBLE = (MIN_DIAS + GAP_DAYS) * 86_400_000;

export type Hecho = { id: string; technique: string; urls: string[]; doneAt: Date | null; measuredAt: Date | null; outcome: unknown };
type Punto = { days: number; verdict?: string; effectPct?: number | null; valid?: boolean; confounders?: unknown[]; metric?: string };
const METRICA: Record<string, string> = { clics: 'clics', impresiones: 'impresiones', ctr: 'clics por cada vez que sale', posicion: 'posición' };
const dia = (d: Date) => d.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' });

export function repasos(hechos: Hecho[], ahora: Date): FindingInput[] {
  return hechos.flatMap((h) => {
    const p = ((h.outcome as { checkpoints?: Punto[] } | null)?.checkpoints ?? []).filter((c) => c.verdict !== 'sin_datos').at(-1);
    if (!h.doneAt || !h.measuredAt || !p || p.verdict !== 'no_funciono' || p.days < MIN_DIAS || p.valid === false || p.confounders?.length) return [];
    if (ahora.getTime() - h.doneAt.getTime() > CADUCA_DIAS * 86_400_000) return [];
    // Ya se ha vuelto a trabajar en esas páginas, o alguien lo ha repasado.
    const claves = new Set(h.urls.map(claveDe));
    if (hechos.some((o) => o.id !== h.id && o.doneAt && o.doneAt > h.doneAt! && (o.technique === 'repasar_cambio' ? o.doneAt.getTime() > h.doneAt!.getTime() + VISIBLE : o.urls.some((u) => claves.has(claveDe(u)))))) return [];
    const cuanto = typeof p.effectPct === 'number' ? `${Math.abs(Math.round(p.effectPct))} % peor` : 'Peor';
    return [{
      kind: REPASO_KIND,
      dedupeKey: `${REPASO_KIND}:${h.id}`,
      url: h.urls.length === 1 ? h.urls[0] : null,
      evidence: {
        nombre: techniqueLabel(h.technique),
        urls: h.urls.length > 1 ? h.urls.slice(0, 20) : undefined,
        detalle: `${cuanto} que el resto de la web en ${METRICA[p.metric ?? 'clics'] ?? 'clics'}, a los ${p.days} días. Hecho el ${dia(h.doneAt)}${h.urls.length > 1 ? ` en ${h.urls.length} páginas, como ${h.urls[0]}` : ''}`
      }
    }];
  });
}
