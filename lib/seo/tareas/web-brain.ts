// SEO · de lo que encuentra el diagnóstico de la web (lib/web/diagnostico) a lo que necesita cada habilidad de Brain. PURO.
export type HalladoWeb = { kind: string; url: string | null; evidence: unknown };
export const DE_WEB = new Set(['telefono', 'llamada', 'imagen_principal', 'nombres', 'pie', 'actualizar', 'imagenes']);
const MAX = 200;

export function encargoDeWeb(receta: string, hs: HalladoWeb[]): { input: Record<string, unknown>; paginas: number } | null {
  const de = (kind: string) => hs.filter((h) => h.kind === kind).map((h) => ({ url: h.url, e: (h.evidence ?? {}) as Record<string, unknown> }));
  const lista = (v: unknown) => (Array.isArray(v) ? v : []);
  const conUrl = (xs: { url: string | null; e: Record<string, unknown> }[], mas: (e: Record<string, unknown>) => Record<string, unknown> = () => ({})) => xs.flatMap((x) => (x.url ? [{ url: x.url, ...mas(x.e) }] : [])).slice(0, MAX);
  const sale = (pages: unknown[], otra: Record<string, unknown> | null = null) => (pages.length || otra ? { input: { ...(pages.length ? { pages } : {}), ...(otra ?? {}) }, paginas: pages.length + (otra ? 1 : 0) } : null);
  if (receta === 'telefono') {
    const xs = de('web.telefono_sin_enlace');
    const comun = xs.find((x) => !x.url);
    return sale(conUrl(xs, (e) => ({ telefonos: lista(e.telefonos) })), comun ? { plantilla: { telefonos: lista(comun.e.telefonos) } } : null);
  }
  if (receta === 'llamada') return sale(conUrl(de('web.sin_llamada')));
  // Las medidas que faltan las pone el tema: aligerarlas no lo arregla.
  if (receta === 'imagenes') return sale(conUrl(de('seo.images_heavy')));
  if (receta === 'imagen_principal') return sale(conUrl(de('web.imagen_principal_tarde'), (e) => ({ imagen: e.imagen })));
  if (receta === 'nombres') { const xs = de('web.boton_sin_nombre'); return sale(conUrl(xs), xs.some((x) => !x.url) ? { plantilla: true } : null); }
  if (receta === 'pie') return de('web.anio_antiguo').length ? { input: { pie: true }, paginas: 1 } : null;
  if (receta === 'actualizar') { const plugins = lista(de('web.plugins_antiguos')[0]?.e.plugins); return plugins.length ? { input: { plugins }, paginas: plugins.length } : null; }
  return null;
}
