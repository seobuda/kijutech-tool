// SEO · de dónde vienen los avisos que se ven en Salud web, se deciden allí y pasan a Arreglos. Una sola lista para los tres.
import { SALUD_SOURCE } from '@/lib/seo/salud/audit';
import { LOCAL_SOURCE } from '@/lib/seo/local/rules';
import { VIGILANCIA_SOURCES } from '@/lib/seo/vigilancia/rules';

/** Lo que encuentra el módulo Web en la web conectada. Sus tipos los registra él en el núcleo. */
export const DE_LA_WEB = 'web.diagnostico';
export const DE_SEO = [SALUD_SOURCE, LOCAL_SOURCE, 'seo.mapa:gsc', 'seo.salud:externos', 'seo.posiciones:serp', 'seo.local:ficha', 'seo.local:geogrid', 'seo.local:nap_antiguo', 'seo.salud:puertas', 'seo.vigilancia:hackeo', 'seo.vigilancia:dinero', 'seo.demanda:serp', 'seo.vigilancia:diagnostico', 'seo.panel_ia:respuestas', 'seo.autoridad:enlaces', ...VIGILANCIA_SOURCES];
export const ORIGENES = [...DE_SEO, DE_LA_WEB];
