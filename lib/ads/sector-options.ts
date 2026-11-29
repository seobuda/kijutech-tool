// Módulo Google Ads · U31 (tanda 6): el sector de la cuenta para el benchmark se elige de una lista, no se escribe.
// «fontanería» con tilde se guardaba como «fontanera» (el servidor quita lo que no es a-z, ñ, cifras o guion) y la cuenta
// quedaba fuera de su celda. Las claves son las de `sectorKeyOf` (lib/ads/plan.ts). Sin importaciones: lo usa la pantalla.

export const SECTOR_OPTIONS: { key: string; label: string }[] = [
  { key: 'dental', label: 'Clínica dental' },
  { key: 'fontaneria', label: 'Fontanería y desatascos' },
  { key: 'abogados', label: 'Abogados' },
  { key: 'reformas', label: 'Reformas y construcción' },
  { key: 'academia', label: 'Academia y formación' },
  { key: 'cerrajeria', label: 'Cerrajería' },
  { key: 'estetica', label: 'Estética y peluquería' },
  { key: 'fisioterapia', label: 'Fisioterapia' },
  { key: 'seguros', label: 'Seguros' }
];

/**
 * Texto libre de «otro» → la misma clave que saca `sectorKeyOf` de la ficha: sin tildes (la ñ se queda), en minúscula y la
 * primera palabra («Clínica veterinaria» → «clinica»). Así la cuenta cae en la misma celda que las que lo toman de la
 * ficha, se escriba con o sin tilde. Si el texto es de un sector de la lista, su clave.
 */
export function sectorKeyFromText(text: string): string | null {
  const norm = String(text ?? '')
    .toLowerCase()
    .replace(/ñ/g, '\u0001')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\u0001/g, 'ñ')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
  if (!norm) return null;
  const known: [RegExp, string][] = [
    [/dent|odonto|ortodon|implant/, 'dental'],
    [/fontaner|desatasc/, 'fontaneria'],
    [/abogad|legal|jurid/, 'abogados'],
    [/reform|construc|obra/, 'reformas'],
    [/academ|idioma|formacion|escuela/, 'academia'],
    [/cerrajer/, 'cerrajeria'],
    [/estetic|belleza|peluquer/, 'estetica'],
    [/fisio|rehabilit/, 'fisioterapia'],
    [/seguro|corredur/, 'seguros']
  ];
  return known.find(([re]) => re.test(norm))?.[1] ?? norm.split(' ')[0].slice(0, 40);
}

/** Etiqueta de una clave guardada (la de la lista o la propia clave, más legible). */
export function sectorLabel(key: string | null | undefined): string {
  if (!key) return '';
  return SECTOR_OPTIONS.find((o) => o.key === key)?.label ?? key.replace(/_/g, ' ');
}
