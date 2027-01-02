import 'server-only';

import { filas, norm, txt } from '@/lib/web/habilidades/comun';
import { comparar } from '@/lib/web/diagnostico/seguridad';
import { portadaDe, simular } from '@/lib/web/habilidades/comun/plantillas';
import type { Receta } from '@/lib/web/habilidades/tipos';
import { llamar } from '@/lib/web/runs/protocolo';

type Instalado = { archivo: string; nombre: string; version: string; disponible: string | null; wp_requerido?: string | null; php_requerido?: string | null };
const PESO = { parche: 0, menor: 1, mayor: 2 };
/** Cuánto cambia de una versión a otra. Lo que no se entiende se trata como un salto grande. */
export function salto(tiene: string, hay: string): keyof typeof PESO {
  const [a, b] = [tiene, hay].map((v) => /^v?(\d+)(?:\.(\d+))?/i.exec(v.trim()));
  if (!a || !b || a[1] !== b[1]) return 'mayor';
  return (a[2] ?? '0') === (b[2] ?? '0') ? 'parche' : 'menor';
}
const numeros = (v: string) => (v.match(/\d+/g) ?? []).slice(0, 3).map(Number);
/** `pide` es más nueva que `tiene`. Sin las dos no se afirma nada. */
export function sePasa(pide: string | null | undefined, tiene: string | null | undefined): boolean {
  const [a, b] = [pide, tiene].map((v) => numeros(v ?? ''));
  if (!a.length || !b.length) return false;
  const i = [0, 1, 2].find((n) => (a[n] ?? 0) !== (b[n] ?? 0));
  return i !== undefined && (a[i] ?? 0) > (b[i] ?? 0);
}
/** Si fallan, la web deja de vender o se ve rota, y eso no siempre se nota al abrir la portada. */
const DELICADOS: [RegExp, string][] = [
  [/kijutech/, 'es el de Brain y se actualiza aparte'],
  [/\bwoo|easy digital downloads|\bedd\b|surecart|ecommerce|tienda/, 'es de la tienda'],
  [/stripe|paypal|redsys|bizum|payment|pago|checkout|klarna|sequra|aplazame|mollie/, 'es de los pagos'],
  [/\bbook|booking|reserv|amelia|appointment|calendar|citas|motopress|hbook|vikrentcar/, 'es de las reservas'],
  [/elementor|\bdivi\b|wpbakery|js_composer|beaver|bricks|oxygen|page ?builder|siteorigin|thrive|spectra|kadence|gutenberg|visual composer/, 'es con el que está hecha la web'],
  [/wpml|sitepress|polylang|translatepress|weglot|multilingual|loco translate/, 'es el de los idiomas']
];
export const delicado = (p: { nombre: string; archivo?: string }) => DELICADOS.find(([re]) => re.test(norm(`${p.nombre} ${(p.archivo ?? '').replace(/[-/]/g, ' ')}`)) || re.test(norm(p.archivo ?? '')))?.[1] ?? null;

export const actualizar: Receta = {
  key: 'actualizar',
  area: 'mantenimiento',
  version: 2,
  fase: 'probada',
  estreno: true,
  piensa: 'codigo',
  accion: 'Actualizar plugins',
  necesita: ['plugin.actualizar'],
  antes: true, aspecto: true,
  alcance: 'web',
  sigueViva: true,
  entradas: (i) => {
    const url = portadaDe(i);
    return url
      ? filas(i.plugins).map((p) => ({ archivo: txt(p.archivo, 200), nombre: txt(p.nombre, 200), tiene: txt(p.tiene, 40), hay: txt(p.hay, 40), fallo: p.fallo === true, arregla: txt(p.arregla, 40) })).filter((p) => p.archivo || p.nombre).sort((a, b) => Number(b.fallo) - Number(a.fallo) || PESO[salto(a.tiene, a.hay)] - PESO[salto(b.tiene, b.hay)]).map((p) => ({ url, clave: p.archivo || p.nombre, etiqueta: p.nombre || p.archivo, datos: { archivo: p.archivo, nombre: p.nombre, ...(p.fallo ? { fallo: true, arregla: p.arregla, tiene: p.tiene } : {}) } }))
      : [];
  },
  planificar: async (ctx, e) => {
    const { plugins, php, wp } = await llamar<{ plugins: Instalado[]; php?: string; wp?: { version?: string } }>(ctx.http, ctx.sitio, '/salud', {});
    const suyos = plugins.filter((x) => (e.datos.archivo ? x.archivo === e.datos.archivo : norm(x.nombre) === norm(String(e.datos.nombre))));
    if (suyos.length !== 1) return suyos.length ? { tipo: 'manual', motivo: 'Hay dos plugins con ese nombre: actualízalo en WordPress.' } : { tipo: 'omitir', motivo: 'Ese plugin ya no está instalado.' };
    const p = suyos[0];
    const grave = e.datos.fallo === true;
    const arregla = String(e.datos.arregla ?? '');
    const llega = (v: string) => (comparar(v, arregla) ?? -1) >= 0;
    // Sin saber qué versión lo arregla, solo se habla de la que se miró: si ha cambiado, lo dirá el próximo repaso.
    const sigue = grave && (arregla ? !llega(p.version) : p.version === e.datos.tiene);
    if (!p.disponible && sigue) return { tipo: 'manual', motivo: `${p.nombre} ${p.version} tiene un fallo de seguridad conocido y WordPress no ofrece otra versión. Renueva su licencia, cámbialo por otro o, si no se usa, bórralo.` };
    if (!p.disponible) return { tipo: 'ya', motivo: `Ya está al día (${p.version}).` };
    const que = `${sigue ? 'Tiene un fallo de seguridad conocido: hazlo cuanto antes. ' : ''}De la ${p.version} a la ${p.disponible}`;
    if (sePasa(p.php_requerido, php)) return { tipo: 'manual', motivo: `${p.nombre}. ${que}: pide PHP ${p.php_requerido} y esta web tiene el ${php}. Se sube en el alojamiento; antes, prueba la web con él.` };
    if (sePasa(p.wp_requerido, wp?.version)) return { tipo: 'manual', motivo: `${p.nombre}. ${que}: pide WordPress ${p.wp_requerido} y esta web tiene el ${wp!.version}. Actualiza antes WordPress.` };
    const no = delicado(p);
    if (no) return { tipo: 'manual', motivo: `${p.nombre}. ${que}: ${no}. Actualízalo a mano, con copia y probándolo después.` };
    if (salto(p.version, p.disponible) === 'mayor') return { tipo: 'manual', motivo: `${p.nombre}. ${que}: es un salto grande y puede cambiar cómo funciona. Mira sus novedades y hazlo a mano.` };
    const ops = [{ op: 'plugin.actualizar', archivo: p.archivo, version_actual: p.version }];
    if ('no' in (await simular(ctx, null, ops))) return { tipo: 'manual', motivo: `${p.nombre}. ${que}: WordPress no deja actualizarlo desde aquí. Hazlo en Plugins; puede ser la licencia, el espacio o el servidor.` };
    return { tipo: 'cambiar', peticiones: [{ objeto: null, ops }], vista: [{ etiqueta: p.nombre, antes: `Versión ${p.version}`, despues: `Versión ${p.disponible}`, ...(sigue ? { contexto: arregla && llega(p.disponible) ? 'Tiene un fallo de seguridad conocido. La versión nueva lo arregla.' : 'Tiene un fallo de seguridad conocido. No consta que la versión nueva lo arregle.' } : {}) }], espera: {} };
  },
  // El plugin de Brain abre la portada y el panel tras actualizar, y vuelve a la versión anterior si algo falla.
  comprobar: (p) => (p.status === 200 ? null : 'La portada no se abre bien después de actualizar.')
};
