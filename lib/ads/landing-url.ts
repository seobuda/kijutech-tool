// Módulo Google Ads · D1: dirección comprobable de una página de destino. Función pura, sin red ni estado.
// La URL original/persistida y su identidad (normalizeLandingUrl) NO cambian: esto solo prepara el destino de la prueba.
// Google: {ignore} en la URL final indica que lo que sigue es seguimiento y no altera el contenido; al servir
// el anuncio la marca desaparece (también al final de la ruta: «/pollo{ignore}» se abre como «/pollo»). Las demás ValueTrack
// ({campaignid}, {keyword}…) se sustituyen al hacer clic y no conocemos sus valores: nunca se simulan ni se vacían.
// Solo se quita lo que es seguro quitar; ante la duda, «no comprobable» (y no se hace ninguna petición).
// safeFetcher sigue filtrando direcciones no públicas (SSRF): esto no lo sustituye.

export type CheckableUrl = { ok: true; url: string } | { ok: false; reason: string };

/** Llave literal o codificada (también doblemente codificada). No se decodifica la URL entera. */
const MARK = /[{}]|%7B|%7D|%257B|%257D/i;
const IGNORE = /\{ignore\}|%7Bignore%7D/i;
/** {ignore} cerrando la ruta (con «/» final o sin ella), nunca en el dominio. */
const PATH_END_IGNORE = /^([a-z]+:\/\/[^/]+\/.*?)(?:\{ignore\}|%7Bignore%7D)(\/?)$/i;
/** Solo nombres de seguimiento conocidos; un nombre arbitrario (campaignid, id…) puede ser funcional para la web. */
const TRACKING = new Set(['gclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'fbclid', 'msclkid', '_ga', '_gl']);

function isTrackingKey(rawKey: string): boolean {
  let k = rawKey;
  try {
    k = decodeURIComponent(rawKey);
  } catch {
    /* clave tal cual */
  }
  k = k.trim().toLowerCase();
  return k.startsWith('utm_') || k.startsWith('hsa_') || TRACKING.has(k);
}

function validate(candidate: string): CheckableUrl {
  if (MARK.test(candidate)) return { ok: false, reason: 'marca sin resolver' };
  let u: URL;
  try {
    u = new URL(candidate);
  } catch {
    return { ok: false, reason: 'dirección no válida' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'no es http(s)' };
  if (u.username || u.password) return { ok: false, reason: 'lleva credenciales' };
  if (!u.hostname) return { ok: false, reason: 'sin dominio' };
  return { ok: true, url: candidate };
}

/** Dirección que se puede pedir para comprobar la página, o el motivo por el que no es comprobable. */
export function checkableLandingUrl(raw: string): CheckableUrl {
  const src = (raw ?? '').trim();
  // Sin marcas: la dirección tal cual (ruta y query funcional intactas, sin normalizar).
  if (!MARK.test(src)) return validate(src);
  const hashAt = src.indexOf('#');
  const beforeHash = hashAt >= 0 ? src.slice(0, hashAt) : src;
  const fragment = hashAt >= 0 ? src.slice(hashAt) : '';
  const qAt = beforeHash.indexOf('?');
  const rawBase = qAt >= 0 ? beforeHash.slice(0, qAt) : beforeHash;
  const pathIgnore = PATH_END_IGNORE.exec(rawBase);
  const base = pathIgnore ? pathIgnore[1] + pathIgnore[2] : rawBase;
  let query = qAt >= 0 ? beforeHash.slice(qAt + 1) : null;
  const ig = IGNORE.exec(src);
  if (ig && !pathIgnore) {
    if (query === null || ig.index <= qAt || (hashAt >= 0 && ig.index >= hashAt)) return { ok: false, reason: '{ignore} en un sitio no previsto' };
    // Solo en frontera de parámetro: justo tras «?» o «&» literales. Dentro de un nombre, un valor, otra marca o un
    // valor codificado (%26, URL anidada…) no se da por legítimo: quitarlo alteraría un parámetro funcional.
    const prev = src[ig.index - 1];
    if (ig.index !== qAt + 1 && prev !== '&') return { ok: false, reason: '{ignore} anidado o en un valor' };
    // Se conservan los parámetros anteriores a {ignore}; lo posterior en la query es seguimiento.
    query = src.slice(qAt + 1, ig.index).replace(/&+$/, '');
  }
  if (MARK.test(base)) return { ok: false, reason: 'marca en la ruta o dominio' };
  // El fragmento puede ser una ruta funcional (SPA, p. ej. #/producto/…): con marcas no se quita ni se inventa.
  if (fragment && MARK.test(fragment)) return { ok: false, reason: 'marca en el fragmento' };
  const kept: string[] = [];
  if (query !== null) {
    for (const p of query.split('&')) {
      if (!MARK.test(p)) {
        kept.push(p);
        continue;
      }
      // Detrás de un {ignore} de la ruta todo es seguimiento: lo que lleva marcas se quita, lo demás se conserva.
      if (pathIgnore) continue;
      const eq = p.indexOf('=');
      const key = eq >= 0 ? p.slice(0, eq) : p;
      // Marca en un parámetro antes de {ignore} (o sin {ignore}): solo se quita si su nombre es de seguimiento conocido.
      if (MARK.test(key) || !isTrackingKey(key)) return { ok: false, reason: 'marca en parámetro funcional' };
    }
  }
  const q = kept.join('&');
  return validate(base + (q ? `?${q}` : '') + fragment);
}
