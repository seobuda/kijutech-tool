// Módulo Google Ads · festivos nacionales y autonómicos de España precargados (tanda 3, D4-1 de la revisión experta
// de la tanda 2). Datos del módulo, sin base de datos ni migración: los suma `calendarFor` (lib/ads/diagnosis-store.ts)
// a lo apuntado a mano, que sigue mandando.
//
// Fuente: anexos de las resoluciones de la Dirección General de Trabajo con la relación de fiestas laborales:
// - 2026: Resolución de 17 de octubre de 2025 (BOE núm. 259, de 28 de octubre de 2025, BOE-A-2025-21667).
// - 2027: Resolución de 8 de octubre de 2026 (BOE de 13 de octubre de 2026).
// Copiadas a mano de las tablas (cada comunidad suma 12 días; Canarias 11 + el insular). No se cargan las fiestas
// insulares de Canarias, la de Arán ni las locales de cada municipio (2 al año): quien las necesite las apunta a mano.
// 2028: añadir su resolución (sale en octubre de 2027). Hasta entonces, `festivosCargados` dice que faltan.
//
// Sin importaciones: es puro y lo pueden usar las pruebas y el navegador.

export type Comunidad =
  | 'AND' | 'ARA' | 'AST' | 'IB' | 'CAN' | 'CANT' | 'CLM' | 'CYL' | 'CAT' | 'EXT' | 'GAL' | 'MAD' | 'MUR' | 'NAV' | 'PV' | 'RIO' | 'VAL' | 'CEU' | 'MEL';

export const COMUNIDADES: Comunidad[] = ['AND', 'ARA', 'AST', 'IB', 'CAN', 'CANT', 'CLM', 'CYL', 'CAT', 'EXT', 'GAL', 'MAD', 'MUR', 'NAV', 'PV', 'RIO', 'VAL', 'CEU', 'MEL'];

export const COMUNIDAD_NOMBRE: Record<Comunidad, string> = {
  AND: 'Andalucía',
  ARA: 'Aragón',
  AST: 'Asturias',
  IB: 'Illes Balears',
  CAN: 'Canarias',
  CANT: 'Cantabria',
  CLM: 'Castilla-La Mancha',
  CYL: 'Castilla y León',
  CAT: 'Cataluña',
  EXT: 'Extremadura',
  GAL: 'Galicia',
  MAD: 'Comunidad de Madrid',
  MUR: 'Región de Murcia',
  NAV: 'Navarra',
  PV: 'País Vasco',
  RIO: 'La Rioja',
  VAL: 'Comunitat Valenciana',
  CEU: 'Ceuta',
  MEL: 'Melilla'
};

/** Un festivo: día, nombre y dónde lo es ('todas' = en las 17 comunidades y en Ceuta y Melilla: nacional). */
export type FestivoES = { day: string; title: string; where: 'todas' | Comunidad[] };

const ALL = 'todas' as const;

/** Años cargados (los de la tabla de abajo). */
export const FESTIVOS_YEARS = [2026, 2027];

export const FESTIVOS_ES: FestivoES[] = [
  // --- 2026 (BOE de 28 de octubre de 2025) ---
  { day: '2026-01-01', title: 'Año Nuevo', where: ALL },
  { day: '2026-01-06', title: 'Epifanía del Señor', where: ALL },
  { day: '2026-02-28', title: 'Día de Andalucía', where: ['AND'] },
  { day: '2026-03-02', title: 'Lunes siguiente al Día de les Illes Balears', where: ['IB'] },
  { day: '2026-03-19', title: 'San José', where: ['GAL', 'MUR', 'NAV', 'PV', 'VAL'] },
  { day: '2026-03-20', title: 'Fiesta del Eid Fitr', where: ['MEL'] },
  { day: '2026-04-02', title: 'Jueves Santo', where: ['AND', 'ARA', 'AST', 'IB', 'CAN', 'CANT', 'CLM', 'CYL', 'EXT', 'GAL', 'MAD', 'MUR', 'NAV', 'PV', 'RIO', 'CEU', 'MEL'] },
  { day: '2026-04-03', title: 'Viernes Santo', where: ALL },
  { day: '2026-04-06', title: 'Lunes de Pascua', where: ['IB', 'CLM', 'CAT', 'NAV', 'PV', 'RIO', 'VAL'] },
  { day: '2026-04-23', title: 'San Jorge / Día de Aragón', where: ['ARA'] },
  { day: '2026-04-23', title: 'Fiesta de Castilla y León', where: ['CYL'] },
  { day: '2026-05-01', title: 'Fiesta del Trabajo', where: ALL },
  { day: '2026-05-02', title: 'Fiesta de la Comunidad de Madrid', where: ['MAD'] },
  { day: '2026-05-27', title: 'Fiesta del Sacrificio (Eid al Adha)', where: ['CEU', 'MEL'] },
  { day: '2026-05-30', title: 'Día de Canarias', where: ['CAN'] },
  { day: '2026-06-04', title: 'Corpus Christi', where: ['CLM'] },
  { day: '2026-06-09', title: 'Día de la Región de Murcia', where: ['MUR'] },
  { day: '2026-06-09', title: 'Día de La Rioja', where: ['RIO'] },
  { day: '2026-06-24', title: 'San Juan', where: ['CAT', 'GAL', 'VAL'] },
  { day: '2026-07-25', title: 'Santiago Apóstol / Día Nacional de Galicia', where: ['GAL', 'PV'] },
  { day: '2026-07-28', title: 'Día de las Instituciones de Cantabria', where: ['CANT'] },
  { day: '2026-08-05', title: 'Nuestra Señora de África', where: ['CEU'] },
  { day: '2026-08-15', title: 'Asunción de la Virgen', where: ALL },
  { day: '2026-09-02', title: 'Día de Ceuta', where: ['CEU'] },
  { day: '2026-09-08', title: 'Día de Asturias', where: ['AST'] },
  { day: '2026-09-08', title: 'Día de Extremadura', where: ['EXT'] },
  { day: '2026-09-11', title: 'Fiesta Nacional de Cataluña', where: ['CAT'] },
  { day: '2026-09-15', title: 'La Bien Aparecida', where: ['CANT'] },
  { day: '2026-10-09', title: 'Día de la Comunitat Valenciana', where: ['VAL'] },
  { day: '2026-10-12', title: 'Fiesta Nacional de España', where: ALL },
  // Domingos: la tabla del BOE no los lista (no son laborables), pero la búsqueda sí cambia ese día. Mismo criterio en 2027.
  { day: '2026-11-01', title: 'Todos los Santos (domingo)', where: ALL },
  { day: '2026-12-06', title: 'Día de la Constitución Española (domingo)', where: ALL },
  { day: '2026-11-02', title: 'Día siguiente a Todos los Santos', where: ['AND', 'ARA', 'AST', 'CAN', 'CLM', 'CYL', 'EXT', 'MAD', 'NAV'] },
  { day: '2026-12-07', title: 'Lunes siguiente al Día de la Constitución', where: ['AND', 'ARA', 'AST', 'CANT', 'CYL', 'EXT', 'MAD', 'MUR', 'RIO', 'MEL'] },
  { day: '2026-12-08', title: 'Inmaculada Concepción', where: ALL },
  { day: '2026-12-25', title: 'Natividad del Señor', where: ALL },
  { day: '2026-12-26', title: 'San Esteban', where: ['IB', 'CAT'] },

  // --- 2027 (BOE de 13 de octubre de 2026) ---
  { day: '2027-01-01', title: 'Año Nuevo', where: ALL },
  { day: '2027-01-06', title: 'Epifanía del Señor', where: ALL },
  { day: '2027-03-01', title: 'Día de Andalucía', where: ['AND'] },
  { day: '2027-03-01', title: 'Día de les Illes Balears', where: ['IB'] },
  { day: '2027-03-10', title: 'Fiesta del Eid Fitr', where: ['MEL'] },
  { day: '2027-03-19', title: 'San José', where: ['GAL', 'MAD', 'MUR', 'NAV', 'VAL'] },
  { day: '2027-03-25', title: 'Jueves Santo', where: ['AND', 'ARA', 'AST', 'IB', 'CAN', 'CANT', 'CLM', 'CYL', 'EXT', 'GAL', 'MAD', 'MUR', 'NAV', 'PV', 'RIO', 'CEU', 'MEL'] },
  { day: '2027-03-26', title: 'Viernes Santo', where: ALL },
  { day: '2027-03-29', title: 'Lunes de Pascua', where: ['IB', 'CAT', 'NAV', 'PV', 'RIO', 'VAL'] },
  { day: '2027-04-23', title: 'San Jorge / Día de Aragón', where: ['ARA'] },
  { day: '2027-04-23', title: 'Fiesta de Castilla y León', where: ['CYL'] },
  { day: '2027-05-01', title: 'Fiesta del Trabajo', where: ALL },
  { day: '2027-05-17', title: 'Día de las Letras Gallegas', where: ['GAL'] },
  { day: '2027-05-17', title: 'Fiesta del Sacrificio (Eid al Adha)', where: ['CEU', 'MEL'] },
  { day: '2027-05-27', title: 'Corpus Christi', where: ['CLM'] },
  { day: '2027-05-31', title: 'Día de Castilla-La Mancha', where: ['CLM'] },
  { day: '2027-06-09', title: 'Día de la Región de Murcia', where: ['MUR'] },
  { day: '2027-06-09', title: 'Día de La Rioja', where: ['RIO'] },
  { day: '2027-06-24', title: 'Día de San Juan', where: ['CAT'] },
  { day: '2027-07-28', title: 'Día de las Instituciones de Cantabria', where: ['CANT'] },
  { day: '2027-08-05', title: 'Nuestra Señora de África', where: ['CEU'] },
  // Domingo (mismo criterio que en 2026).
  { day: '2027-08-15', title: 'Asunción de la Virgen (domingo)', where: ALL },
  { day: '2027-08-16', title: 'Lunes siguiente a la Asunción de la Virgen', where: ['AND', 'ARA', 'AST', 'CAN', 'CYL', 'MAD'] },
  { day: '2027-09-08', title: 'Día de Asturias', where: ['AST'] },
  { day: '2027-09-08', title: 'Día de Extremadura', where: ['EXT'] },
  { day: '2027-09-11', title: 'Fiesta Nacional de Cataluña', where: ['CAT'] },
  { day: '2027-09-15', title: 'La Bien Aparecida', where: ['CANT'] },
  { day: '2027-10-07', title: 'Aniversario del primer Gobierno Vasco', where: ['PV'] },
  { day: '2027-10-09', title: 'Día de la Comunitat Valenciana', where: ['VAL'] },
  { day: '2027-10-11', title: 'Fiesta de Extremadura (en lugar del 15 de agosto)', where: ['EXT'] },
  { day: '2027-10-12', title: 'Fiesta Nacional de España', where: ALL },
  { day: '2027-11-01', title: 'Todos los Santos', where: ALL },
  { day: '2027-12-06', title: 'Día de la Constitución Española', where: ALL },
  { day: '2027-12-08', title: 'Inmaculada Concepción', where: ALL },
  { day: '2027-12-25', title: 'Natividad del Señor', where: ALL }
];

/** De dónde salió la comunidad de la cuenta (para decirlo en la evidencia). */
export type RegionGuess = { region: Comunidad | null; source: string };

/**
 * Festivos entre `from` y `to` (incluidos) para una comunidad. Sin comunidad, solo los nacionales (los de las 19).
 * El título dice si es nacional o autonómico y, sin comunidad, que solo se miran los nacionales.
 */
export function festivosFor(region: Comunidad | null, from: string, to: string, source = ''): { day: string; title: string; national: boolean }[] {
  const out: { day: string; title: string; national: boolean }[] = [];
  for (const f of FESTIVOS_ES) {
    if (f.day < from || f.day > to) continue;
    const national = f.where === 'todas';
    if (!national && (!region || !(f.where as Comunidad[]).includes(region))) continue;
    const where = national
      ? region
        ? 'festivo nacional'
        : `festivo nacional; no se sabe la comunidad del cliente${source ? ` (${source})` : ''}, así que solo se cargan los nacionales`
      : `festivo en ${COMUNIDAD_NOMBRE[region!]}${source ? `, por ${source}` : ''}`;
    out.push({ day: f.day, title: `${f.title} (${where})`, national });
  }
  return out;
}

/** ¿Es festivo en toda España? (de los años cargados) */
export const esFestivoNacional = (day: string): boolean => FESTIVOS_ES.some((f) => f.day === day && f.where === 'todas');

/** ¿Están cargados los festivos de los años que toca el periodo? Si no, los años que faltan. */
export function festivosCargados(from: string, to: string): number[] {
  const missing: number[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) if (!FESTIVOS_YEARS.includes(y)) missing.push(y);
  return missing;
}

// --- De dónde es el cliente ---------------------------------------------------------------------------------------------

/** Código de provincia (2 primeras cifras del código postal) → comunidad. */
const PROVINCE: Record<string, Comunidad> = {
  '01': 'PV', '02': 'CLM', '03': 'VAL', '04': 'AND', '05': 'CYL', '06': 'EXT', '07': 'IB', '08': 'CAT', '09': 'CYL', '10': 'EXT',
  '11': 'AND', '12': 'VAL', '13': 'CLM', '14': 'AND', '15': 'GAL', '16': 'CLM', '17': 'CAT', '18': 'AND', '19': 'CLM', '20': 'PV',
  '21': 'AND', '22': 'ARA', '23': 'AND', '24': 'CYL', '25': 'CAT', '26': 'RIO', '27': 'GAL', '28': 'MAD', '29': 'AND', '30': 'MUR',
  '31': 'NAV', '32': 'GAL', '33': 'AST', '34': 'CYL', '35': 'CAN', '36': 'GAL', '37': 'CYL', '38': 'CAN', '39': 'CANT', '40': 'CYL',
  '41': 'AND', '42': 'CYL', '43': 'CAT', '44': 'ARA', '45': 'CLM', '46': 'VAL', '47': 'CYL', '48': 'PV', '49': 'CYL', '50': 'ARA',
  '51': 'CEU', '52': 'MEL'
};

/**
 * Nombres (en español, en las lenguas cooficiales y en inglés, que es como los da Google en `canonical_name`) de cada
 * comunidad, de sus provincias y de las ciudades grandes cuyo nombre no es el de su provincia. Se buscan como palabras
 * enteras en el texto normalizado. Sin «palma» suelta (Palma de Mallorca frente a La Palma y Las Palmas).
 */
const NAMES: Record<Comunidad, string[]> = {
  AND: ['andalucia', 'andalusia', 'almeria', 'cadiz', 'cordoba', 'granada', 'huelva', 'jaen', 'malaga', 'sevilla', 'seville', 'marbella', 'jerez de la frontera', 'algeciras', 'dos hermanas'],
  ARA: ['aragon', 'huesca', 'teruel', 'zaragoza', 'saragossa'],
  AST: ['asturias', 'principado de asturias', 'oviedo', 'gijon', 'xixon', 'aviles'],
  IB: ['illes balears', 'islas baleares', 'baleares', 'balearic islands', 'mallorca', 'majorca', 'palma de mallorca', 'menorca', 'minorca', 'ibiza', 'eivissa', 'formentera'],
  CAN: ['canarias', 'islas canarias', 'canary islands', 'las palmas', 'las palmas de gran canaria', 'gran canaria', 'tenerife', 'santa cruz de tenerife', 'lanzarote', 'fuerteventura', 'la gomera', 'el hierro', 'la palma', 'la graciosa'],
  CANT: ['cantabria', 'santander', 'torrelavega'],
  CLM: ['castilla la mancha', 'castile la mancha', 'albacete', 'ciudad real', 'cuenca', 'guadalajara', 'toledo', 'talavera de la reina'],
  CYL: ['castilla y leon', 'castile and leon', 'avila', 'burgos', 'leon', 'palencia', 'salamanca', 'segovia', 'soria', 'valladolid', 'zamora', 'ponferrada'],
  CAT: ['cataluna', 'catalunya', 'catalonia', 'barcelona', 'girona', 'gerona', 'lleida', 'lerida', 'tarragona', 'badalona', 'sabadell', 'terrassa', 'hospitalet', 'reus', 'mataro'],
  EXT: ['extremadura', 'badajoz', 'caceres', 'merida'],
  GAL: ['galicia', 'a coruna', 'la coruna', 'coruna', 'lugo', 'ourense', 'orense', 'pontevedra', 'vigo', 'santiago de compostela', 'ferrol'],
  MAD: ['madrid', 'comunidad de madrid', 'community of madrid', 'mostoles', 'alcala de henares', 'fuenlabrada', 'leganes', 'getafe', 'alcorcon'],
  MUR: ['murcia', 'region de murcia', 'region of murcia', 'cartagena', 'lorca'],
  NAV: ['navarra', 'nafarroa', 'navarre', 'pamplona', 'iruna'],
  PV: ['pais vasco', 'euskadi', 'basque country', 'alava', 'araba', 'gipuzkoa', 'guipuzcoa', 'bizkaia', 'vizcaya', 'biscay', 'bilbao', 'vitoria', 'gasteiz', 'san sebastian', 'donostia'],
  RIO: ['la rioja', 'logrono'],
  VAL: ['comunitat valenciana', 'comunidad valenciana', 'valencian community', 'valencia', 'alicante', 'alacant', 'castellon', 'castello', 'elche', 'elx', 'benidorm', 'torrevieja'],
  CEU: ['ceuta'],
  MEL: ['melilla']
};

export function normalizePlace(s: string): string {
  return ` ${s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/** Comunidades que nombra un texto libre (región, ciudad o `canonical_name` de Google). Vacío = ninguna. */
export function regionsInText(text: string | null | undefined): Comunidad[] {
  if (!text) return [];
  const t = normalizePlace(text);
  const out = new Set<Comunidad>();
  for (const c of COMUNIDADES) if (NAMES[c].some((n) => t.includes(` ${n} `))) out.add(c);
  return [...out];
}

/** Comunidad de un código postal español (5 cifras, provincia 01-52). */
export function regionOfPostalCode(cp: string | null | undefined): Comunidad | null {
  const m = /^\s*(\d{5})\s*$/.exec(cp ?? '');
  return m ? (PROVINCE[m[1].slice(0, 2)] ?? null) : null;
}

const SPAIN = /^\s*(es|esp|espana|españa|spain)?\s*$/i;

export type LocationIn = { postalCode: string | null; region: string | null; city: string | null; country: string | null; isPrimary: boolean };

/** Comunidad de un local de la ficha: código postal, si no la región escrita y, si no, la ciudad. Fuera de España, ninguna. */
export function regionOfLocation(l: LocationIn): Comunidad | null {
  if (l.country && !SPAIN.test(l.country)) return null;
  const cp = regionOfPostalCode(l.postalCode);
  if (cp) return cp;
  for (const text of [l.region, l.city]) {
    const r = regionsInText(text);
    if (r.length === 1) return r[0];
  }
  return null;
}

/**
 * Comunidad de la cuenta. Primero la ficha del cliente (el local principal; si no hay principal, la de todos sus locales
 * si coinciden) y, si no se sabe, la ubicación a la que apunta la cuenta en Google Ads (si todas sus ubicaciones caen en
 * la misma comunidad). Si no se sabe, `region: null` y el motivo: solo se cargan los nacionales.
 */
export function guessRegion(locations: LocationIn[], geoTexts: string[]): RegionGuess {
  const primary = locations.find((l) => l.isPrimary);
  const pr = primary ? regionOfLocation(primary) : null;
  if (pr) return { region: pr, source: 'el local principal de la ficha del cliente' };
  const fromLocs = [...new Set(locations.map(regionOfLocation).filter((x): x is Comunidad => x !== null))];
  if (fromLocs.length === 1) return { region: fromLocs[0], source: 'los locales de la ficha del cliente' };
  // Revisor (tanda 3): un nombre de Google con país («Cordoba,Argentina») solo cuenta si es de España.
  const fromGeo = geoTexts.filter((t) => !t.includes(',') || normalizePlace(t).includes(' spain ') || normalizePlace(t).includes(' espana ')).map(regionsInText).filter((r) => r.length > 0);
  const geo = [...new Set(fromGeo.flat())];
  if (fromLocs.length > 1) return { region: null, source: 'la ficha tiene locales en varias comunidades' };
  if (geo.length === 1 && fromGeo.every((r) => r.length === 1)) return { region: geo[0], source: 'la ubicación a la que apuntan las campañas en Google Ads' };
  if (geo.length > 1) return { region: null, source: 'las campañas apuntan a varias comunidades' };
  return { region: null, source: 'ni la ficha ni las campañas dicen la comunidad' };
}
