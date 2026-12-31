// Módulo Web · qué hace un enlace que es solo un icono, por adónde lleva. PURO. Null: no se sabe sin verlo.
type Frases = { llamar: string; correo: string; whatsapp: string; inicio: string; carrito: string; buscar: string; perfil: (red: string) => string; compartir: (red: string) => string };
const FRASES: Record<string, Frases> = {
  es: { llamar: 'Llamar por teléfono', correo: 'Enviar un correo', whatsapp: 'Escribir por WhatsApp', inicio: 'Ir al inicio', carrito: 'Ver el carrito', buscar: 'Buscar', perfil: (r) => `Ver el perfil de ${r}`, compartir: (r) => `Compartir en ${r}` },
  ca: { llamar: 'Trucar per telèfon', correo: 'Enviar un correu', whatsapp: 'Escriure per WhatsApp', inicio: 'Anar a l’inici', carrito: 'Veure la cistella', buscar: 'Cercar', perfil: (r) => `Veure el perfil de ${r}`, compartir: (r) => `Compartir a ${r}` },
  en: { llamar: 'Call us', correo: 'Send an email', whatsapp: 'Message us on WhatsApp', inicio: 'Go to the home page', carrito: 'View cart', buscar: 'Search', perfil: (r) => `View our ${r} profile`, compartir: (r) => `Share on ${r}` }
};
const una = /^\/[^/]+\/?$/;
/** Cada red: su nombre, cómo es la dirección de un perfil y cómo la de compartir. */
const REDES: [RegExp, string, RegExp, RegExp][] = [
  [/(^|\.)instagram\.com$/, 'Instagram', una, /^$/],
  [/(^|\.)facebook\.com$/, 'Facebook', /^\/(?!sharer|share|events|groups|photo|watch|reel|story|login)(pages\/[^/]+\/\d+|[^/]+)\/?$/, /^\/(sharer|share\.php|dialog\/share)/],
  [/(^|\.)linkedin\.com$/, 'LinkedIn', /^\/(company|in|school)\/[^/]+\/?$/, /^\/(sharing|shareArticle)/],
  [/(^|\.)youtube\.com$/, 'YouTube', /^\/(@[^/]+|(channel|c|user)\/[^/]+)\/?$/, /^$/],
  [/(^|\.)tiktok\.com$/, 'TikTok', /^\/@[^/]+\/?$/, /^$/],
  [/(^|\.)(twitter|x)\.com$/, 'X', /^\/(?!intent|share|home|search|hashtag|i$)[^/]+\/?$/, /^\/(intent\/(tweet|post)|share)/],
  [/(^|\.)pinterest\.(com|es)$/, 'Pinterest', /^\/(?!pin)[^/]+\/?$/, /^\/pin\/create/]
];
export function nombreDeDestino(url: string, origen: string, idioma: string): string | null {
  const f = Object.hasOwn(FRASES, idioma) ? FRASES[idioma] : null;
  if (!f) return null;
  if (/^tel:\+?\d/i.test(url)) return f.llamar;
  if (/^mailto:[^?]+@/i.test(url)) return f.correo;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || url.includes('#')) return null;
  const host = u.hostname.toLowerCase();
  if (host === 'wa.me' || /^(api|web)\.whatsapp\.com$/.test(host)) return /^\/\+?\d{8,}/.test(u.pathname) || /\d{8,}/.test(u.searchParams.get('phone') ?? '') || /^\/message\//.test(u.pathname) ? f.whatsapp : u.searchParams.has('text') ? f.compartir('WhatsApp') : null;
  for (const [red, nombre, perfil, comparte] of REDES) if (red.test(host)) return comparte.test(u.pathname) ? f.compartir(nombre) : perfil.test(u.pathname) || (nombre === 'Facebook' && u.pathname === '/profile.php') ? f.perfil(nombre) : null;
  if (host.replace(/^www\./, '') !== new URL(origen).hostname.replace(/^www\./, '')) return null;
  if (u.pathname === '/') return u.search ? (/^\?s=$/.test(u.search) ? f.buscar : null) : f.inicio;
  const fin = u.pathname.replace(/\/+$/, '').split('/').pop()!;
  return u.search ? null : /^(carrito|cart|cistella|cesta)$/.test(fin) ? f.carrito : /^(buscar|search|cercar|buscador)$/.test(fin) ? f.buscar : null;
}
