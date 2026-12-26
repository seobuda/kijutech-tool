// SEO v2 · artículos (26 dic 2026; docs/seo/SEO-V2-ESPECIFICACION.md §6). PURO.
// El paso NO se guarda: se calcula del brief y de lo que lleva el artículo, para no tener dos verdades (auditoría G4).
export const ARTICLE_STEPS = ['propuesta', 'brief', 'articulo', 'enlaces', 'imagenes', 'control', 'borrador', 'medicion'] as const;
export type ArticleStep = (typeof ARTICLE_STEPS)[number];
export const STEP_LABEL: Record<ArticleStep, string> = { propuesta: 'Propuesta', brief: 'Brief', articulo: 'Artículo', enlaces: 'Enlaces', imagenes: 'Imágenes', control: 'Control', borrador: 'Borrador', medicion: 'Medición' };
export const KIND_LABEL: Record<string, string> = { nuevo: 'Nuevo', actualizar: 'Actualizar', fusionar: 'Unir' };

export type StepInput = {
  decision: string;
  /** null = sin brief todavía. */
  briefStatus: string | null;
  hasArticle: boolean;
  hasFinalHtml: boolean;
  images: { total: number; ready: number };
  /** Sin proveedor o sin tope: las imágenes las pone una persona y no frenan el artículo. */
  imagesOff: boolean;
  wpPostId: number | null;
};
export function articleStep(i: StepInput): ArticleStep {
  if (i.decision !== 'aprobada') return 'propuesta';
  if (i.briefStatus === 'usado') return 'medicion';
  if (i.wpPostId && i.wpPostId > 0) return 'borrador';
  if (!i.briefStatus || i.briefStatus === 'preparando' || i.briefStatus === 'fallido' || i.briefStatus === 'archivado') return 'brief';
  if (!i.hasArticle) return 'articulo';
  if (!i.hasFinalHtml) return 'enlaces';
  if (!i.imagesOff && (i.images.total === 0 || i.images.ready < i.images.total)) return 'imagenes';
  return 'control';
}
