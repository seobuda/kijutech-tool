// Módulo Web · el texto de un artículo, en los bloques que el plugin sabe escribir (1 ene 2027). Sin servidor: se prueba suelto.
// Llega ya limpio (solo etiquetas de texto y enlaces de la propia web). Aquí no se pierde ninguna palabra: lo que el plugin
// no tiene (citas, y tablas antes de la 2.2) se escribe con lo que sí tiene.

export type Bloque = { tipo: 'p' | 'h2' | 'h3' | 'h4'; html: string } | { tipo: 'ul' | 'ol'; items: string[] } | { tipo: 'tabla'; cabecera: string[]; filas: string[][] };

const EN_LINEA = /<(?!\/?(?:a|strong|em|b|i|br)\b)[^>]*>/gi;
/** Una línea: fuera las etiquetas de bloque, dentro las de texto. */
const linea = (html: string) => html.replace(EN_LINEA, ' ').replace(/\s+/g, ' ').replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '').trim();
const plano = (html: string) => html.replace(/<[^>]+>/g, '').trim();
const trozos = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) => m[1]);

/** «Columna: valor» por fila, con la primera celda en negrita: se entiende sin ver la tabla. */
function tabla(html: string, entera: boolean): Bloque[] {
  const filas = trozos(html, 'tr').map((f) => [...f.matchAll(/<(t[hd])>([\s\S]*?)<\/\1>/gi)].map((m) => ({ cabeza: m[1].toLowerCase() === 'th', texto: linea(m[2]) })));
  const cabecera = filas[0]?.length > 1 && filas[0].every((c) => c.cabeza) ? filas.shift()!.map((c) => plano(c.texto)) : null;
  const columnas = Math.max(cabecera?.length ?? 0, ...filas.map((f) => f.length));
  if (entera && filas.length && filas.length <= 100 && columnas >= 2 && columnas <= 10) {
    const todas = (f: string[]) => [...f, ...Array<string>(columnas - f.length).fill('')];
    const titulo = linea(html.replace(/<tr>[\s\S]*?<\/tr>/gi, ' '));
    return [...(plano(titulo) ? [{ tipo: 'p' as const, html: titulo }] : []), { tipo: 'tabla', cabecera: cabecera ? todas(cabecera) : [], filas: filas.map((f) => todas(f.map((c) => (c.cabeza && plano(c.texto) ? `<strong>${plano(c.texto)}</strong>` : plano(c.texto) ? c.texto : '')))) }];
  }
  const items = filas.flatMap((f) => {
    const [primera, ...resto] = f;
    if (!primera) return [];
    const valores = resto.flatMap((c, i) => (c.texto ? [cabecera?.[i + 1] ? `${cabecera[i + 1]}: ${c.texto}` : c.texto] : []));
    const nombre = plano(primera.texto) ? `<strong>${plano(primera.texto)}</strong>` : '';
    return nombre || valores.length ? [[nombre, valores.join('; ')].filter(Boolean).join('. ')] : [];
  });
  // El título de la tabla, o una tabla que solo es cabecera: tampoco se pierden.
  const fuera = linea(html.replace(/<tr>[\s\S]*?<\/tr>/gi, ' '));
  const suelto = [fuera, items.length ? '' : (cabecera ?? []).filter(Boolean).join(', ')].filter((x) => plano(x));
  return [...suelto.map((x): Bloque => ({ tipo: 'p', html: x })), ...(items.length ? [{ tipo: 'ul' as const, items }] : [])];
}
/** Una lista dentro de otra se escribe seguida, sin perder ningún punto. */
const puntos = (html: string) => html.split(/<\/?(?:li|ul|ol)>/i).map(linea).filter((x) => plano(x));

/** `conTablas`: el plugin de esa web sabe escribirlas. */
export function articuloABloques(html: string, conTablas = false): Bloque[] {
  const out: Bloque[] = [];
  const parrafo = (s: string) => {
    for (const x of s.split(/<\/?p>/i)) if (plano(linea(x))) out.push({ tipo: 'p', html: linea(x) });
  };
  let i = 0;
  while (i < html.length) {
    const m = /<(h2|h3|h4|p|ul|ol|table|blockquote)>/gi;
    m.lastIndex = i;
    const a = m.exec(html);
    if (!a) {
      parrafo(html.slice(i));
      break;
    }
    parrafo(html.slice(i, a.index));
    const tag = a[1].toLowerCase();
    // Hasta su cierre, contando los iguales que lleve dentro.
    const pares = new RegExp(`<(/?)${tag}>`, 'gi');
    pares.lastIndex = m.lastIndex;
    let hondo = 1;
    let fin = html.length;
    let sigue = html.length;
    for (let c = pares.exec(html); c; c = pares.exec(html)) {
      hondo += c[1] ? -1 : 1;
      if (hondo) continue;
      fin = c.index;
      sigue = pares.lastIndex;
      break;
    }
    const dentro = html.slice(m.lastIndex, fin);
    if (tag === 'p' || tag === 'blockquote') parrafo(dentro);
    else if (tag === 'table') out.push(...tabla(dentro, conTablas));
    else if (tag === 'ul' || tag === 'ol') {
      const items = puntos(dentro);
      if (items.length) out.push({ tipo: tag, items });
    } else if (plano(dentro)) out.push({ tipo: tag as 'h2', html: plano(linea(dentro)) });
    i = sigue;
  }
  return out;
}
