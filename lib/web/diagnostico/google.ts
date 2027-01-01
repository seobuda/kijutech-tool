// Módulo Web · lo que la web le dice a Google y no cuadra con lo que ve el cliente (1 ene 2027). PURO. Sale de una tienda real: el
// cliente veía 5,20 € y Google leía 4,30 €.
import type { FindingInput } from '@/lib/core/findings-rules';

const aviso = (kind: string, evidence: Record<string, unknown>, value: number): FindingInput => ({ kind, dedupeKey: `${kind}:`, url: null, value, evidence });
type Dato = { id: string; nombre: string; precio: number | null };
const esProducto = (t: unknown) => (Array.isArray(t) ? t : [t]).some((x) => typeof x === 'string' && /(^|\/)Product$/.test(x));
const numero = (v: unknown) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN; return Number.isFinite(n) && n > 0 ? n : null; };
function precioDe(offers: unknown): number | null {
  const o = (Array.isArray(offers) ? offers : [offers]) as (Record<string, unknown> | null | undefined)[];
  // Varias ofertas son varios precios: no se sabe cuál comparar.
  if (o.length !== 1 || !o[0] || typeof o[0] !== 'object') return null;
  const s = o[0].priceSpecification as Record<string, unknown> | Record<string, unknown>[] | undefined;
  const uno = Array.isArray(s) ? (s.length === 1 ? s[0] : undefined) : s;
  return numero(o[0].price) ?? numero(uno?.price);
}
/** Los productos que la página declara como suyos. No entra en parecidos, listas ni valoraciones. */
export function productosDeclarados(html: string): Dato[] {
  const out: Dato[] = [];
  for (const m of html.matchAll(/<script[^>]{0,300}application\/ld\+json[^>]{0,300}>([\s\S]{0,300000}?)<\/script>/gi)) {
    let d: unknown;
    try { d = JSON.parse(m[1]); } catch { continue; }
    const pila: unknown[] = [d];
    while (pila.length && out.length < 50) {
      const x = pila.pop();
      if (Array.isArray(x)) { for (const y of x) pila.push(y); continue; }
      if (!x || typeof x !== 'object') continue;
      const o = x as Record<string, unknown>;
      if (esProducto(o['@type'])) out.push({ id: String(o['@id'] ?? ''), nombre: String(o.name ?? '').toLowerCase().replace(/\s+/g, ' ').trim(), precio: precioDe(o.offers) });
      pila.push(o['@graph'], o.mainEntity);
    }
  }
  return out;
}

/** IVA general, reducido y superreducido. */
const IVA = [1.21, 1.1, 1.04];
const euros = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;
export type Ficha = { nombre: string; html: string; /** El que ve el cliente. Null: tiene varios. */ precio: number | null };
/** `mirados`: avisos que esta pasada puede dar por arreglados. Con una sola ficha no se sabe nada. */
export function auditarDatos(fichas: Ficha[]): { fallos: FindingInput[]; mirados: string[] } {
  const con = fichas.map((f) => ({ ...f, datos: productosDeclarados(f.html) })).filter((f) => f.datos.length);
  if (con.length < 2) return { fallos: [], mirados: [] };
  const fallos: FindingInput[] = [];
  const mirados = ['web.producto_dos_veces'];
  // Dos veces el mismo, con otra identidad: dos plugins lo escriben cada uno por su lado.
  const dobles = con.filter((f) => f.datos.some((a, i) => a.nombre && f.datos.slice(i + 1).some((b) => b.nombre === a.nombre && (!a.id || a.id !== b.id))));
  if (dobles.length >= 2) fallos.push(aviso('web.producto_dos_veces', { detalle: `Google lee el producto dos veces en ${dobles.length} de las ${con.length} fichas abiertas, como «${dobles[0].nombre.slice(0, 80)}»` }, dobles.length));
  const precios = con.flatMap((f) => { const p = f.datos.flatMap((d) => d.precio ?? []); return p.length && f.precio ? [{ ...f, precio: f.precio, dato: Math.min(...p) }] : []; });
  if (precios.length >= 2) {
    mirados.push('web.precio_sin_iva');
    const mal = (r: number) => precios.filter((p) => p.precio - p.dato > 0.05 && Math.abs(p.dato * r - p.precio) <= 0.011);
    const peor = IVA.map(mal).sort((a, b) => b.length - a.length)[0];
    if (peor.length >= 2) fallos.push(aviso('web.precio_sin_iva', { detalle: `En «${peor[0].nombre.slice(0, 80)}» el cliente ve ${euros(peor[0].precio)} y Google lee ${euros(peor[0].dato)}` }, peor.length));
  }
  return { fallos, mirados };
}
