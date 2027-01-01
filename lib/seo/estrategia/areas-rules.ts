// Estrategia SEO · las 11 áreas que se revisan SIEMPRE (26 dic 2026). PURO: tests/seo-estrategia-a.test.ts. «Atacar» solo si hay
// una apuesta detrás; lo suelto va a la reserva de Arreglos y el área se mantiene. Cada motivo lleva su dato, y lo que no se
// ha medido dice «sin dato», nunca «bien».
import type { StrategyArea } from '@/lib/db/schema';
import type { PlaybookKey } from '@/lib/seo/estrategia/playbooks';

export type AreaInput = {
  /** Hallazgos abiertos por tipo. */
  open: Map<string, { n: number; severity: string }>;
  /** ¿Se ha rastreado la web alguna vez? */
  crawled: boolean;
  hasWeb: boolean;
  hasSearchConsole: boolean;
  isLocal: boolean;
  hasGoogleProfile: boolean;
  profileGaps: string[];
  votes: number | null;
  rivalVotes: number | null;
  servicesConfirmed: number;
  servicesWithoutPage: number;
  topicsWithDemand: number;
  strikingDistance: number;
  decliningPages: number;
  linkTargets: number;
  linkGapDomains: number;
  competitorsConfirmed: number;
  contacts: number | null;
  bets: PlaybookKey[];
};

const TECHNICAL = ['http_5xx', 'http_4xx', 'page_4xx', 'fetch_error', 'site_down', 'home_error', 'home_noindex', 'robots_block_all', 'robots_blocks_resources', 'not_https', 'ssl_expiring', 'sitemap_missing', 'sitemap_blocked', 'noindex_in_sitemap', 'non200_in_sitemap', 'canonical_other', 'canonical_broken', 'redirect_chain', 'redirect_loop', 'soft_404', 'soft_404_site', 'js_rendered', 'not_indexed', 'page_regressed', 'staging_links', 'hacked_pages', 'hacked_queries', 'internal_nofollow', 'mixed_content'];
const SPEED = ['cwv_slow', 'cwv_average', 'slow_server', 'images_heavy', 'images_unsized', 'viewport_missing'];
const SCHEMA = ['schema_org_missing', 'schema_fields_missing', 'schema_faq', 'schema_self_reviews', 'schema_inconsistent'];
const LINKS = ['orphan_in_sitemap', 'deep_page', 'anchor_generic', 'link_to_redirect'];
const GEO = ['ai_crawlers_blocked', 'ai_competitor_only', 'ai_question_gap'];
const BRAND = ['nap_name_mismatch', 'nap_address_mismatch', 'nap_phone_mismatch', 'nap_phone_missing', 'old_nap_found'];

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`;

export function reviewAreas(i: AreaInput): StrategyArea[] {
  const sum = (keys: string[], ...sev: string[]) => keys.reduce((a, k) => {
    const f = i.open.get(`seo.${k}`);
    return a + (f && (!sev.length || sev.includes(f.severity)) ? f.n : 0);
  }, 0);
  const betOf = (...keys: PlaybookKey[]) => i.bets.find((b) => keys.includes(b)) ?? null;
  type Draft = Pick<StrategyArea, 'state' | 'reason'> & { reopen: string; later?: boolean };
  const area = (key: string, label: string, bet: string | null, d: Draft): StrategyArea => ({ key, label, state: d.state, decision: bet ? 'atacar' : d.later ? 'aplazar' : 'mantener', bet, reason: d.reason, reopen: d.reopen });
  const noCrawl: Draft = { state: 'sin_dato', reason: i.hasWeb ? 'Sin dato: la web no se ha rastreado.' : 'Sin dato: no hay web.', reopen: 'El primer rastreo.' };

  const grave = sum(TECHNICAL, 'critico');
  const tech = sum(TECHNICAL);
  const slow = sum(['cwv_slow', 'slow_server'], 'critico', 'importante');
  const speed = sum(SPEED);
  const schema = sum(SCHEMA);
  const links = sum(LINKS);
  const brand = sum(BRAND);
  const content = i.servicesWithoutPage + i.decliningPages;
  const behind = i.votes != null && i.rivalVotes != null && i.votes < i.rivalVotes / 2;

  return [
    area('tecnico', 'Técnico e indexación', betOf('cimientos'), i.crawled || tech
      ? { state: grave ? 'mal' : tech ? 'flojo' : 'bien', reason: grave ? `${plural(grave, 'problema grave', 'problemas graves')}: va primero en Arreglos.` : tech ? `${plural(tech, 'problema menor', 'problemas menores')}: van a Arreglos.` : 'Sin problemas abiertos en el último rastreo.', reopen: 'Un problema grave nuevo o páginas que salen de Google.' }
      : noCrawl),
    area('rendimiento', 'Velocidad', null, i.crawled || speed
      ? { state: slow ? 'mal' : speed ? 'flojo' : 'bien', reason: speed ? `${plural(speed, 'aviso', 'avisos')} de velocidad: van a Arreglos.` : 'Sin avisos de velocidad.', reopen: 'Que Google marque páginas lentas con visitas reales.' }
      : noCrawl),
    area('contenido', 'Contenido y páginas de servicio', betOf('paginas_servicio', 'contenido_cadencia', 'paginas_servicio_zona', 'recuperacion_contenido', 'refuerzo_al_alcance'), !i.hasSearchConsole && !i.servicesConfirmed
      ? i.topicsWithDemand
        ? { state: 'flojo', reason: `${plural(i.topicsWithDemand, 'tema con demanda', 'temas con demanda')} sin página propia.`, reopen: 'Conectar Search Console y ver qué trae Google.' }
        : { state: 'sin_dato', reason: 'Sin dato: faltan Search Console y los servicios.', reopen: 'Tener las dos cosas.' }
      : { state: i.servicesWithoutPage ? 'mal' : content || i.strikingDistance ? 'flojo' : 'bien', reason: i.servicesWithoutPage ? `${plural(i.servicesWithoutPage, 'servicio sin página propia', 'servicios sin página propia')}.` : i.decliningPages ? `${plural(i.decliningPages, 'página pierde visitas', 'páginas pierden visitas')}.` : i.strikingDistance ? `${plural(i.strikingDistance, 'búsqueda', 'búsquedas')} cerca de los primeros puestos.` : `Cada servicio tiene su página. Quedan ${plural(i.topicsWithDemand, 'tema', 'temas')} con demanda.`, reopen: 'Un servicio nuevo, o páginas que empiezan a perder visitas.', later: Boolean(content) }),
    area('enlaces_internos', 'Enlaces internos', betOf('enlazado_interno'), i.crawled || i.linkTargets
      ? { state: i.linkTargets >= 3 ? 'flojo' : 'bien', reason: i.linkTargets ? `${plural(i.linkTargets, 'página ganaría', 'páginas ganarían')} con enlaces desde otras.` : links ? `${plural(links, 'aviso suelto', 'avisos sueltos')}: van a Arreglos.` : 'Sin páginas aisladas.', reopen: 'Tres páginas o más que necesiten enlaces.', later: i.linkTargets >= 3 }
      : noCrawl),
    area('datos_estructurados', 'Datos estructurados', betOf('datos_estructurados'), i.crawled || schema
      ? { state: schema ? 'flojo' : 'bien', reason: schema ? `${plural(schema, 'aviso', 'avisos')}: son pocas horas y van a Arreglos.` : 'Sin avisos.', reopen: 'Un cambio de plantilla o de las normas de Google.' }
      : noCrawl),
    area('ficha', 'Ficha de Google', betOf('local_ficha_resenas'), !i.isLocal
      ? { state: 'bien', reason: 'No aplica: no atiende en un local ni por zona.', reopen: 'Que el negocio empiece a atender en persona.' }
      : !i.hasGoogleProfile
        ? { state: 'sin_dato', reason: 'Sin dato: no hay ficha confirmada.', reopen: 'Identificar la ficha en Local.' }
        : { state: i.profileGaps.length >= 2 ? 'mal' : i.profileGaps.length ? 'flojo' : 'bien', reason: i.profileGaps.length ? `Falta: ${i.profileGaps.slice(0, 4).join(', ')}.` : 'Completa en la última lectura.', reopen: 'Un cambio en la ficha o peor puesto en el mapa.', later: i.profileGaps.length > 0 }),
    area('resenas', 'Reseñas', null, !i.isLocal || !i.hasGoogleProfile
      ? { state: 'sin_dato', reason: i.isLocal ? 'Sin dato: no hay ficha confirmada.' : 'No aplica: el negocio no depende del mapa.', reopen: 'Tener ficha de Google.' }
      : { state: i.votes == null ? 'sin_dato' : behind ? 'flojo' : 'bien', reason: i.votes == null ? 'Sin dato: apunta cuántas tiene hoy.' : `${plural(i.votes, 'reseña', 'reseñas')}${i.rivalVotes != null ? `; la competencia, ${i.rivalVotes.toLocaleString('es-ES')} de mediana` : ''}. Las pide el cliente: va como recomendación.`, reopen: 'Que el cliente quiera empezar a pedirlas.' }),
    area('autoridad', 'Enlaces de otras webs', betOf('autoridad_enlaces'), i.linkGapDomains || i.competitorsConfirmed >= 2
      ? { state: i.linkGapDomains >= 5 ? 'flojo' : i.linkGapDomains ? 'bien' : 'sin_dato', reason: i.linkGapDomains ? `${plural(i.linkGapDomains, 'web enlaza', 'webs enlazan')} a la competencia y no al cliente. Va al final.` : 'Sin dato: falta la lectura de enlaces.', reopen: 'Tener las páginas de servicio hechas y bien enlazadas.', later: i.linkGapDomains > 0 }
      : { state: 'sin_dato', reason: 'Sin dato: faltan competidores confirmados.', reopen: 'Confirmar dos competidores.', later: true }),
    area('geo', 'Respuestas de la IA', null, { state: sum(GEO) ? 'flojo' : i.crawled ? 'bien' : 'sin_dato', reason: sum(GEO) ? `${plural(sum(GEO), 'aviso', 'avisos')}. Se vigila, sin horas propias.` : i.crawled ? 'La IA puede leer la web. Se vigila, sin horas propias.' : 'Sin dato: la web no se ha rastreado. Se vigila.', reopen: 'Prueba firme de que algo concreto aumenta las citas.' }),
    area('conversion', 'Conversión', betOf('conversion'), i.contacts == null
      ? { state: 'sin_dato', reason: 'Sin dato: no se miden contactos. Repasa teléfono, formulario y llamada a la acción.', reopen: 'Empezar a medir los contactos.', later: true }
      : { state: i.contacts > 0 ? 'bien' : 'flojo', reason: `${plural(i.contacts, 'contacto', 'contactos')} al mes. Repasa teléfono, formulario y llamada a la acción.`, reopen: 'Que suban las visitas y no los contactos.' }),
    area('marca', 'Marca y confianza', null, i.crawled || brand
      ? { state: brand ? 'flojo' : 'bien', reason: brand ? `${plural(brand, 'diferencia', 'diferencias')} de nombre, dirección o teléfono: van a Arreglos.` : 'Nombre, dirección y teléfono sin diferencias detectadas.', reopen: 'Un cambio de nombre, de sede o de teléfono.' }
      : noCrawl)
  ];
}
