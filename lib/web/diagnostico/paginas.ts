// Módulo Web · qué páginas se miran en el diagnóstico: la portada y las que venden. PURO.
import { mismaUrl } from '@/lib/web/runs/rules';
import { esPaginaContacto } from './reglas';

export type FilaRastreo = { url: string; statusCode: number | null; title: string | null; wordCount: number | null; depth: number | null; robotsMeta: string | null };
const NO_VENDE = /\/(blog|noticias?|news|actualidad|category|categoria|tag|etiqueta|author|autor|page|feed|contact[oae]?|contacta|contacto|aviso-legal|politica[^/]*|privacidad[^/]*|privacitat[^/]*|cookies?|legal|condiciones[^/]*|terminos[^/]*|gracias|carrito|cart|checkout|finalizar-compra|mi-cuenta|my-account|equipo|sobre-nosotros|quienes-somos|\d{4}\/\d{2})(\/|$)/i;

export function elegirPaginas(portada: string, filas: FilaRastreo[], max = 12): { url: string; vende: boolean }[] {
  const buenas = filas.filter((f) => f.statusCode === 200 && !/noindex/i.test(f.robotsMeta ?? '') && !/\?/.test(f.url) && !/\.(pdf|jpe?g|png|webp|xml)$/i.test(f.url));
  const casa = buenas.find((f) => mismaUrl(f.url, portada))?.url ?? portada;
  const resto = buenas.filter((f) => !mismaUrl(f.url, casa));
  const vende = (f: FilaRastreo) => !NO_VENDE.test(new URL(f.url).pathname) && (f.wordCount ?? 0) >= 120;
  const orden = (a: FilaRastreo, b: FilaRastreo) => (a.depth ?? 9) - (b.depth ?? 9) || (b.wordCount ?? 0) - (a.wordCount ?? 0) || a.url.localeCompare(b.url);
  const ventas = resto.filter(vende).sort(orden).slice(0, max - 3);
  // La de contacto se mira siempre.
  const otras = resto.filter((f) => !vende(f)).sort((a, b) => Number(esPaginaContacto(b.url)) - Number(esPaginaContacto(a.url)) || orden(a, b)).slice(0, max - 1 - ventas.length);
  return [{ url: casa, vende: true }, ...ventas.map((f) => ({ url: f.url, vende: true })), ...otras.map((f) => ({ url: f.url, vende: false }))];
}
/** Unas pocas cada semana, por turno: en unas cuantas semanas pasan todas. */
export function deEstaSemana<T>(xs: T[], n: number, hoy: Date): T[] {
  const desde = xs.length > n ? (Math.floor(hoy.getTime() / (7 * 86_400_000)) * n) % xs.length : 0;
  return [...xs.slice(desde), ...xs.slice(0, desde)].slice(0, n);
}
