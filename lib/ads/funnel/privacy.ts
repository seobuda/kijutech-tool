// Módulo Google Ads · embudo (LAN-07): saneado de rutas. Puro.
//
// landingPagePlusQueryString trae la ruta CON los parámetros: ahí pueden ir correos, teléfonos, gclid o tokens que un
// formulario mete en la URL. Nada de eso sale de aquí: se quita el dominio, los parámetros y el fragmento, y cualquier
// tramo de la ruta que parezca un dato personal o un identificador se sustituye por «:id». La misma función normaliza
// las URL finales de Google Ads para cruzarlas con GA4.
//
// Los tramos se miran ya decodificados (hasta MAX_DECODE veces: «%2540» es «@» codificado dos veces). Un tramo es
// sensible si, decodificado, trae un correo o una «@», un parámetro «clave=valor» o «token:…», separadores de
// parámetros («?», «#», «&», «;»), una barra o espacio escondidos, un número largo o un teléfono, o un token opaco
// (hexadecimal, base64, JWT). La fuente de Analytics del núcleo aplica la misma regla antes de devolver nada
// (lib/agentes/metrics.ts); las pruebas de contrato comprueban que coinciden.
import { FUNNEL_RULES } from '@/lib/ads/funnel/contract';

/** Rondas de decodificación como mucho; si después sigue habiendo «%XX», el tramo se trata como opaco. */
const MAX_DECODE = 3;
const EMAIL = /[^\s/@]+@[^\s/@]+\.[a-z]{2,}/i;
const LONG_DIGITS = /\d{7,}/;
const HEX_TOKEN = /^[a-f0-9-]{16,}$/i;
const OPAQUE = /^[a-z0-9_-]{24,}$/i;
const PHONE = /\+?\d[\d\s.-]{7,}\d/;
/** Separadores de parámetros, «@», barra, barra invertida, espacios y caracteres de control escondidos en el tramo. */
const SEPARATORS = /[@?#=&;/\\\s\u0000-\u001f\u007f]/;
/** «token:abc», «sid:…», «email:…»: una clave conocida seguida de dos puntos (el «=» ya lo cubre SEPARATORS). */
const KEYED = /^(?:access[_-]?token|token|auth|key|api[_-]?key|sid|session(?:id)?|jsessionid|email|e?mail|correo|tel|phone|telefono|mobile|movil|gclid|gbraid|wbraid|fbclid|msclkid|dni|nif|nie|otp|code|password|pwd|pass|secret)\s*:/i;
/** JWT (cabecera base64 de «{"…»). */
const JWT = /^eyJ[a-z0-9_-]{4,}\./i;
/** Tramo que sigue codificado tras decodificar varias veces. */
const STILL_ENCODED = /%[0-9a-f]{2}/i;
/** Largo de tramo a partir del cual no merece la pena mirar: se trata como opaco (y evita expresiones costosas). */
const MAX_SEGMENT = 200;

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Decodifica hasta MAX_DECODE veces (o hasta que no cambie). Pura. */
export function deepDecode(s: string): string {
  let v = s;
  for (let i = 0; i < MAX_DECODE; i++) {
    const d = safeDecode(v);
    if (d === v) break;
    v = d;
  }
  return v;
}

/** ¿Este tramo de ruta puede ser un dato personal o un identificador? «:id» (ya saneado) no lo es. */
export function sensitiveSegment(seg: string): boolean {
  if (!seg || seg === ':id') return false;
  if (seg.length > MAX_SEGMENT) return true;
  const s = deepDecode(seg);
  if (!s) return false;
  if (s.length > MAX_SEGMENT || STILL_ENCODED.test(s)) return true;
  if (SEPARATORS.test(s) || KEYED.test(s) || JWT.test(s)) return true;
  if (EMAIL.test(s) || LONG_DIGITS.test(s) || PHONE.test(s)) return true;
  if (HEX_TOKEN.test(s) && /\d/.test(s)) return true;
  // Tramo opaco largo con letras y cifras mezcladas (token, base64): sí; una palabra larga con guiones: no.
  return OPAQUE.test(s) && /\d/.test(s) && /[a-z]/i.test(s) && !/^[a-z]+(-[a-z]+)*-?\d{0,4}$/i.test(s);
}

/**
 * Ruta saneada de una URL completa o de una ruta con parámetros. null si no hay ruta útil (vacía, «(not set)», «(other)»,
 * o un valor que no es una ruta). Siempre empieza por «/», en minúsculas, sin barra final (salvo la raíz). Idempotente:
 * sanear dos veces da lo mismo (lo guardado se vuelve a sanear al leerlo).
 */
export function sanitizePath(raw: string | null | undefined): string | null {
  let v = String(raw ?? '').trim();
  if (!v || /^\((not set|other)\)$/i.test(v)) return null;
  v = v.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, '');
  v = v.split(/[?#]/)[0];
  if (!v.startsWith('/')) v = `/${v}`;
  if (/\s/.test(v.trim())) return null;
  const segs = v
    .split('/')
    .filter(Boolean)
    .map((seg) => (sensitiveSegment(seg) ? ':id' : deepDecode(seg).toLowerCase()));
  // Red de seguridad: lo decodificado nunca debe traer separadores, «@» ni «%»; si lo trae, fuera el tramo entero.
  const clean = segs.map((s) => (s === ':id' || !/[?#@&=;%/\\\s]/.test(s) ? s : ':id'));
  let path = `/${clean.join('/')}`;
  if (path.length > FUNNEL_RULES.maxPathLength) {
    // Se corta en el último «/» para no dejar medio tramo (medio correo o medio token) al final.
    const cut = path.slice(0, FUNNEL_RULES.maxPathLength);
    const i = cut.lastIndexOf('/');
    path = i > 0 ? cut.slice(0, i) : '/:id';
  }
  return path;
}
