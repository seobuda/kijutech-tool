// Módulo Web · cambiar un teléfono por otro dentro de un código, conservando cómo estaba escrito. PURO.
import { cifras } from '@/lib/web/habilidades/comun/telefonos';

const HUECO = '(?:[\\s.\\-\\u00a0]|&nbsp;)?';
const LLAMA = /\shref\s*=\s*["']\s*(?:tel:|sms:|whatsapp:|https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/)/i;
/** Nueve cifras de España, o nada. */
export const nueve = (s: unknown): string | null => { const c = typeof s === 'string' ? cifras(s) : ''; return /^[6789]\d{8}$/.test(c) ? c : null; };
const suyo = (viejo: string) => new RegExp(`(?<![\\d./-])((?:\\+|00)?34${HUECO})?(${[...viejo].join(HUECO)})(?![\\d/-]|[.,]\\d)`, 'g');
const enLlamada = (viejo: string) => new RegExp(`(?<!\\d)((?:\\+|%2B|00)?34${HUECO})?(${[...viejo].join(HUECO)})(?!\\d)`, 'gi');

/** Solo en lo que se lee y en los enlaces que llaman o escriben: nunca en el nombre de una imagen ni en otra dirección. */
export function cambiarNumero(html: string, viejo: string, nuevo: string): { html: string; veces: number } {
  let veces = 0;
  const pon = (_: string, prefijo: string | undefined, n: string) => {
    veces++;
    let i = 0;
    return (prefijo ?? '') + n.replace(/&nbsp;|\d/g, (c) => (c === '&nbsp;' ? c : nuevo[i++]));
  };
  const out = html.split(/(<[^>]*>)/).map((t) => (!t.startsWith('<') ? t.replace(suyo(viejo), pon) : LLAMA.test(t) ? t.replace(enLlamada(viejo), pon) : t)).join('');
  return { html: out, veces };
}
export const cuantas = (html: string, tel: string) => cambiarNumero(html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' '), tel, tel).veces;
