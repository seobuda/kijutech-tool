// Google Ads v2 · Informe al cliente: el documento del diseño como texto que se guarda y se envía (asunto y cuerpo, los
// mismos campos de siempre). Puro. Las cifras las pone Brain; «Qué hicimos» lo escribe una persona y nunca se inventa.
import { money, num } from '@/lib/ads/format';
import { epoca, type Prevision } from '@/lib/ads/mes-v2';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';

/** En el informe se habla como el cliente: «contactos», no «leads» ni «conversiones». */
type Voz = { uno: string; varios: string; Varios: string; cada: string; unos: string; ninguno: string };
export const voz = (tipo: TipoCuenta): Voz =>
  tipo === 'tienda' ? { uno: 'venta', varios: 'ventas', Varios: 'Ventas', cada: 'cada una', unos: 'unas', ninguno: 'ninguna venta' }
    : tipo === 'contactos' ? { uno: 'contacto', varios: 'contactos', Varios: 'Contactos', cada: 'cada uno', unos: 'unos', ninguno: 'ningún contacto' }
      : { uno: 'resultado', varios: 'resultados', Varios: 'Resultados', cada: 'cada uno', unos: 'unos', ninguno: 'ningún resultado' };

export type DatosInforme = {
  tipo: TipoCuenta; mes: string; mesSiguiente: string; cliente: string; moneda: string | null;
  gasto: number; resultados: number; coste: number | null;
  referencia: { value: number; kind: 'acordado' | 'provisional' | 'linea_base' } | null;
  medicionRota: boolean;
  origen: { nuevos: number; marca: number; automatica: number } | null;
  prevision: Prevision; pendientes: string[];
};
/** Lo que escribe la persona. */
export type Partes = { hicimos: string; esperamos: string; necesitamos: string };

export function frase(d: DatosInforme): string {
  const v = voz(d.tipo);
  const n = Number.isInteger(d.resultados) ? num(d.resultados) : `${v.unos} ${num(d.resultados, 0)}`;
  // Google reparte conversiones en decimales: «unos 0 contactos» no dice nada.
  const base = d.resultados > 0 && d.resultados < 1
    ? `En ${d.mes} invertiste ${money(d.gasto, d.moneda)} y no llegó ni ${v.uno === 'venta' ? 'una venta entera' : `un ${v.uno} entero`}: Google reparte ${v.uno === 'venta' ? 'cada venta' : `cada ${v.uno}`} entre varios anuncios.`
    : d.resultados > 0 && d.coste !== null
    ? `En ${d.mes} invertiste ${money(d.gasto, d.moneda)} y conseguiste ${n} ${d.resultados === 1 ? v.uno : v.varios}, a ${money(d.coste, d.moneda)} ${v.cada}.`
    : `En ${d.mes} invertiste ${money(d.gasto, d.moneda)} y no llegó ${v.ninguno}.`;
  const extra: string[] = [];
  if (d.medicionRota) extra.push('Algunos días falló el recuento, así que las cifras pueden no ser exactas.');
  else if (d.coste !== null && d.referencia?.kind === 'acordado') extra.push(d.coste <= d.referencia.value ? 'Está dentro de lo que pactamos.' : 'Está por encima de lo que pactamos.');
  else if (d.coste !== null && d.referencia?.kind === 'linea_base') {
    const dif = Math.round((d.coste / d.referencia.value - 1) * 100);
    if (Math.abs(dif) >= 3) extra.push(`Es un ${Math.abs(dif)} % más ${dif < 0 ? 'barato' : 'caro'} que tu media de los últimos meses.`);
  }
  return [base, ...extra].join(' ');
}

export const cifras = (d: DatosInforme): { etiqueta: string; valor: string }[] => [
  { etiqueta: 'Inversión', valor: money(d.gasto, d.moneda) },
  { etiqueta: voz(d.tipo).Varios, valor: num(d.resultados) },
  { etiqueta: `Coste por ${voz(d.tipo).uno}`, valor: d.coste === null ? 'Sin datos' : money(d.coste, d.moneda) }
];
export const origenes = (d: DatosInforme): { clave: 'nuevos' | 'marca' | 'automatica'; etiqueta: string; n: number }[] =>
  d.origen
    ? ([{ clave: 'nuevos', etiqueta: 'Gente que no te conocía', n: d.origen.nuevos }, { clave: 'marca', etiqueta: 'Marca', n: d.origen.marca }, { clave: 'automatica', etiqueta: 'Campaña automática', n: d.origen.automatica }] as const).filter((x) => x.n > 0)
    : [];

const mayus = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Punto de partida: lo que Brain sabe. «Qué hicimos» empieza vacío a propósito. */
export function partesIniciales(d: DatosInforme): Partes {
  const v = voz(d.tipo);
  const e = epoca(d.prevision);
  const p = d.prevision;
  const esperamos = p.ok && p.probable !== null
    ? `${e ? `${mayus(d.mesSiguiente)} suele ser más ${e.flojo ? 'flojo' : 'fuerte'} para ${d.cliente}. ` : ''}Con una inversión parecida esperamos ${v.unos} ${num(p.probable, 0)} ${v.varios} (entre ${num(p.bajo, 0)} y ${num(p.alto, 0)}).${e?.flojo ? ' Si baja, no es un fallo de las campañas: es la época.' : ''}`
    : 'Todavía no tenemos datos suficientes para darte una cifra.';
  const necesitamos = d.pendientes.length
    ? d.pendientes.slice(0, 6).map((x) => `- ${x}`).join('\n')
    : d.referencia?.kind === 'acordado' ? 'Nada por tu parte este mes.' : `Diez minutos para decidir juntos cuánto puede costar ${d.tipo === 'tienda' ? 'una venta' : `un ${v.uno}`}. Con ese dato sabremos si conviene invertir más.`;
  return { hicimos: '', esperamos, necesitamos };
}

export const titulos = (d: DatosInforme) => ({
  cifras: 'Las cifras del mes', origen: `De dónde vinieron ${d.tipo === 'tienda' ? 'las' : 'los'} ${voz(d.tipo).varios}`,
  hicimos: 'Qué hicimos este mes', esperamos: `Qué esperamos en ${d.mesSiguiente}`, necesitamos: 'Qué necesitamos de ti'
});
export const asunto = (d: DatosInforme): string => `${d.cliente}, resumen de ${d.mes} en Google Ads`;

export function componInforme(d: DatosInforme, p: Partes): string {
  const t = titulos(d);
  const bloque = (titulo: string, texto: string) => `${titulo.toUpperCase()}\n${texto.trim()}`;
  const de = origenes(d);
  return [
    'Hola,', frase(d),
    bloque(t.cifras, cifras(d).map((c) => `- ${c.etiqueta}: ${c.valor}`).join('\n')),
    ...(de.length ? [bloque(t.origen, de.map((o) => `- ${o.etiqueta}: ${num(o.n)}`).join('\n'))] : []),
    bloque(t.hicimos, p.hicimos), bloque(t.esperamos, p.esperamos), bloque(t.necesitamos, p.necesitamos),
    'Un saludo,\nEl equipo de Kijutech'
  ].join('\n\n');
}

/** Recupera las partes de un texto guardado. Solo si al recomponerlo sale idéntico: si alguien lo escribió de otra forma, se respeta tal cual. */
export function leeInforme(d: DatosInforme, cuerpo: string): Partes | null {
  const t = titulos(d);
  const limpio = cuerpo.replace(/\r\n/g, '\n');
  const [h, e, n] = [t.hicimos, t.esperamos, t.necesitamos].map((x) => limpio.indexOf(`\n\n${x.toUpperCase()}\n`));
  const fin = limpio.lastIndexOf('\n\nUn saludo,');
  if (h < 0 || e < h || n < e || fin < n) return null;
  const trozo = (desde: number, titulo: string, hasta: number) => limpio.slice(desde + titulo.length + 3, hasta).trim();
  const p: Partes = { hicimos: trozo(h, t.hicimos, e), esperamos: trozo(e, t.esperamos, n), necesitamos: trozo(n, t.necesitamos, fin) };
  return componInforme(d, p) === limpio.trim() ? p : null;
}

/** Palabras que el cliente no tiene por qué entender, con cómo decirlo. */
const TECNICAS: [RegExp, string][] = [
  [/\b(CPL|CPA)\b/gi, 'coste por contacto o por venta'], [/\bROAS\b/gi, 'lo que vuelve por cada euro'], [/\bCTR\b/gi, 'cuántos hacen clic'], [/\bCPC\b/gi, 'lo que cuesta cada clic'],
  [/\b(pmax|performance max)\b/gi, 'campaña automática'], [/\bconversi(ón|ones)\b/gi, 'contactos o ventas'], [/\bimpresiones\b/gi, 'veces que se vio el anuncio'],
  [/\bleads?\b/gi, 'contactos'], [/\bpujas?\b/gi, 'lo que se paga por clic'], [/\bkeywords?\b/gi, 'búsquedas'], [/\bnegativas?\b/gi, 'búsquedas bloqueadas'], [/\bnegativizad[oa]s?\b/gi, 'bloqueadas'],
  [/\blandings?\b/gi, 'página de la web'], [/\bquality score\b/gi, 'nota que da Google'], [/\bremarketing\b/gi, 'anuncios a quien ya te visitó'], [/\bcuota de impresi(ón|ones)\b/gi, 'de cada 10 veces, cuántas sales']
];
export function palabrasTecnicas(texto: string): { palabra: string; mejor: string }[] {
  const out = new Map<string, { palabra: string; mejor: string }>();
  for (const [re, mejor] of TECNICAS) for (const m of texto.matchAll(re)) if (!out.has(m[0].toLowerCase())) out.set(m[0].toLowerCase(), { palabra: m[0], mejor });
  return [...out.values()];
}
