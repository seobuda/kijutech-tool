// Google Ads v2 · «En una frase» de cada campaña (ESPECIFICACION §5.12; Campanas.dc.html). PURO. Solo dice lo que se mide:
// cuánto cambia, en cuántas búsquedas sale y por qué se pierde el resto según Google. No afirma causas.
import { num } from '@/lib/ads/format';
import { redCampana, type Palabras } from '@/lib/ads/cuenta-v2';
import { isShareCeil, isShareFloor } from '@/lib/ads/share';

export type CampanaIn = { canal: string | null; gasto: number; antes: number | null; ahora: number; is: number | null; perdidaPosicion: number | null; perdidaPresupuesto: number | null };
export type Frase = { cabeza: string; tono: 'bien' | 'mal' | 'neutro'; resto: string };

/** De cada 100: «12», «menos de 10» o «más de 90» (Google no da la cifra exacta en los extremos). */
export function de100(v: number | null): string | null {
  if (v === null) return null;
  if (isShareFloor(v)) return 'menos de 10';
  if (isShareCeil(v)) return 'más de 90';
  return num(v * 100, 0);
}

export function saleEn(c: Pick<CampanaIn, 'canal' | 'is'>): string {
  const v = de100(c.is);
  return v ? `${v} de cada 100` : redCampana(c.canal) === 'busqueda' ? 'sin datos' : 'no se mide';
}

/** `cuenta`: el cambio de toda la cuenta, para decir dónde está la bajada o la subida. */
export function fraseCampana(c: CampanaIn, cuenta: { antes: number; ahora: number } | null, p: Palabras): Frase {
  const cabeza = ((): Pick<Frase, 'cabeza' | 'tono'> => {
    if (c.antes === null) return { cabeza: '', tono: 'neutro' };
    if (c.ahora < 0.05 && c.gasto > 0) return { cabeza: `Gasta sin ${p.muchas}.`, tono: 'mal' };
    const dif = c.ahora - c.antes;
    if (c.antes < 10) return { cabeza: `Pocos datos: ${Math.abs(dif) < 0.05 ? 'sigue igual' : 'el cambio puede ser casualidad'}.`, tono: 'neutro' };
    const r = dif / c.antes;
    if (Math.abs(r) < 0.1) return { cabeza: 'Aguanta.', tono: 'bien' };
    const total = cuenta ? cuenta.ahora - cuenta.antes : 0;
    const manda = total !== 0 && Math.sign(total) === Math.sign(dif) && Math.abs(dif) >= Math.abs(total) / 2;
    if (dif < 0) return { cabeza: manda ? 'Aquí está la bajada.' : 'Baja.', tono: 'mal' };
    return { cabeza: manda ? 'Aquí está la subida.' : 'Sube.', tono: 'bien' };
  })();
  const red = redCampana(c.canal);
  if (red !== 'busqueda') return { ...cabeza, resto: red === 'pmax' ? 'Google decide dónde sale.' : 'No sale en el buscador, así que no se mide en cuántas búsquedas.' };
  const pos = de100(c.perdidaPosicion);
  const pre = de100(c.perdidaPresupuesto);
  if (!de100(c.is) || (!pos && !pre)) return { ...cabeza, resto: 'Google no da en cuántas búsquedas sale en este periodo.' };
  const partes = [pos && pos !== '0' ? `${pos} porque otros anunciantes quedan por delante` : null, pre && pre !== '0' ? `${pre} porque se acaba el presupuesto del día` : null].filter(Boolean);
  return { ...cabeza, resto: partes.length ? `De cada 100 búsquedas posibles, pierde ${partes.join(' y ')}.` : 'Sale en casi todas las búsquedas posibles.' };
}
