// Módulo Google Ads · alta en bloque de las cuentas (11 dic 2026). Reglas puras del emparejamiento cuenta → cliente, del
// código postal y de «qué cambia» (lib/ads/alta-rules.ts), y lectura del código de la pantalla y de la acción: guard de
// admin, reutiliza las acciones de guardado de siempre, no escribe en Google Ads y el CPL sale de la misma regla.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  changeSummary,
  cleanPostalCode,
  isIncomplete,
  missingOf,
  nameTokens,
  normalizeName,
  proposeClient,
  registrableDomain,
  rowChanges,
  type ClientCandidate,
  type RowFacts
} from '@/lib/ads/alta-rules';

const c = (id: string, name: string, extra: Partial<ClientCandidate> = {}): ClientCandidate => ({ id, name, aliases: [], domains: [], ...extra });
const acc = (name: string | null, finalUrls: string[] = []) => ({ name, finalUrls });

describe('alta en bloque · nombres y dominios', () => {
  it('normaliza tildes, mayúsculas, «S.L.», «S. L. U.», «&» y las palabras de la plataforma', () => {
    expect(normalizeName('Clínica Dental Pérez, S.L.')).toBe('clinica dental perez');
    expect(normalizeName('CLINICA DENTAL PEREZ SL - Google Ads')).toBe('clinica dental perez');
    expect(normalizeName('Reformas Núñez S. L. U.')).toBe('reformas nunez');
    expect(normalizeName('Pérez & Hijos')).toBe('perez hijos');
    expect(nameTokens('Cuenta Google Ads')).toEqual([]);
    // Las formas jurídicas solo se quitan al final y las palabras de la plataforma solo en los extremos.
    expect(normalizeName('Grupo SA Norte')).toBe('grupo sa norte');
    expect(normalizeName('Google Ads - Fontanería López')).toBe('fontaneria lopez');
    expect(normalizeName('Ads Media Lab SL')).toBe('media lab');
  });

  it('dominio registrable con y sin «www», con ruta y con terminación de dos niveles', () => {
    expect(registrableDomain('https://www.ReformasGarcia.com/contacto?x=1')).toBe('reformasgarcia.com');
    expect(registrableDomain('reformasgarcia.com')).toBe('reformasgarcia.com');
    expect(registrableDomain('http://tienda.ejemplo.com.es/x')).toBe('ejemplo.com.es');
    expect(registrableDomain('no es una web')).toBeNull();
    expect(registrableDomain(null)).toBeNull();
    // Dominios compartidos: cuenta el subdominio propio; sin él, nada. Los de la agencia, nada.
    expect(registrableDomain('https://pepe.wixsite.com/clinica')).toBe('pepe.wixsite.com');
    expect(registrableDomain('https://www.doctoralia.es/pepe-perez')).toBeNull();
    expect(registrableDomain('https://landings.kijutech.com/x', new Set(['kijutech.com']))).toBeNull();
  });
});

describe('alta en bloque · propuesta de cliente', () => {
  it('nombre con «S.L.» y tildes frente al de la ficha → alta, con su motivo', () => {
    const p = proposeClient(acc('CLINICA DENTAL PEREZ SL - Google Ads'), [c('1', 'Clínica Dental Pérez, S.L.'), c('2', 'Fontanería López')]);
    expect(p).toMatchObject({ clientId: '1', confidence: 'alta' });
    expect(p.reason).toContain('nombre de la cuenta es el del cliente');
  });

  it('el alias del cliente también vale', () => {
    const p = proposeClient(acc('Dentalia Centro'), [c('1', 'Clínica Dental Pérez', { aliases: ['Dentalia Centro'] }), c('2', 'Otra')]);
    expect(p).toMatchObject({ clientId: '1', confidence: 'alta' });
    expect(p.reason).toContain('alias');
  });

  it('dominio de las URL finales igual a la web de la ficha, con y sin «www» → alta', () => {
    const clients = [c('1', 'Reformas García Hermanos', { domains: ['https://www.reformasgarcia.com'] }), c('2', 'Pinturas Ruiz')];
    const sinWww = proposeClient(acc('Cuenta 1 - Madrid', ['https://reformasgarcia.com/contacto']), clients);
    expect(sinWww).toMatchObject({ clientId: '1', confidence: 'alta' });
    expect(sinWww.reason).toContain('reformasgarcia.com');
    const conWww = proposeClient(acc('Cuenta 1', ['http://www.reformasgarcia.com/landing']), [c('1', 'Reformas García', { domains: ['reformasgarcia.com'] })]);
    expect(conWww).toMatchObject({ clientId: '1', confidence: 'alta' });
  });

  it('el dominio sin terminación es el nombre del cliente → media', () => {
    const p = proposeClient(acc('Campaña búsqueda', ['https://www.reformasgarcia.es/']), [c('1', 'Reformas García'), c('2', 'Pinturas Ruiz')]);
    expect(p).toMatchObject({ clientId: '1', confidence: 'media' });
  });

  it('dos clientes parecidos: gana el que coincide entero, no el que comparte palabras', () => {
    const clients = [c('1', 'Clínica Dental Pérez'), c('2', 'Clínica Dental Pérez Ortiz')];
    expect(proposeClient(acc('Clinica Dental Perez Ortiz'), clients)).toMatchObject({ clientId: '2', confidence: 'alta' });
    expect(proposeClient(acc('Clínica Dental Pérez - Google Ads'), clients)).toMatchObject({ clientId: '1', confidence: 'alta' });
    // Solo comparten palabras comunes a los dos («clinica», «dental», «perez») salvo «ortiz»: baja para el segundo.
    expect(proposeClient(acc('Dental Perez Ortiz Madrid'), clients)).toMatchObject({ clientId: '2', confidence: 'baja' });
  });

  it('nombre del cliente entero dentro del de la cuenta con una palabra distintiva → media', () => {
    const p = proposeClient(acc('Fontanería López - Valencia Norte'), [c('1', 'Fontanería López'), c('2', 'Fontanería Ruiz')]);
    expect(p).toMatchObject({ clientId: '1', confidence: 'media' });
    expect(p.reason).toContain('aparece entero');
  });

  it('propuesta ambigua: dos clientes empatan → sin propuesta, con los dos candidatos y el motivo', () => {
    const p = proposeClient(acc('Mar Azul Hotel Restaurante'), [c('1', 'Hotel Mar Azul'), c('2', 'Restaurante Mar Azul'), c('3', 'Otro')]);
    expect(p.confidence).toBe('ninguna');
    expect(p.clientId).toBeNull();
    expect(p.candidates.map((x) => x.id).sort()).toEqual(['1', '2']);
    expect(p.reason).toMatch(/^dudosa entre/);
    // El mismo dominio en dos fichas también es dudoso.
    const d = proposeClient(acc('X', ['https://grupoabc.com']), [c('1', 'ABC Norte', { domains: ['grupoabc.com'] }), c('2', 'ABC Sur', { domains: ['www.grupoabc.com'] })]);
    expect(d.confidence).toBe('ninguna');
    expect(d.candidates).toHaveLength(2);
  });

  it('solo palabras comunes a varios clientes no bastan → sin propuesta', () => {
    const p = proposeClient(acc('Autoescuela Rápida'), [c('1', 'Autoescuela Rápida Norte'), c('2', 'Autoescuela Rápida Sur')]);
    expect(p).toMatchObject({ clientId: null, confidence: 'ninguna', candidates: [] });
  });

  it('dos sitios de un constructor de webs no se confunden; un dominio de varias cuentas baja a media; el de la agencia no cuenta', () => {
    const clients = [c('1', 'Clínica Ana', { domains: ['https://ana.wixsite.com'] }), c('2', 'Clínica Pepe', { domains: ['https://pepe.wixsite.com'] })];
    expect(proposeClient(acc('X', ['https://pepe.wixsite.com/inicio']), clients)).toMatchObject({ clientId: '2', confidence: 'alta' });
    const franq = proposeClient(acc('Sede 3', ['https://franquicia.com/sede3']), [c('1', 'Franquicia Centro', { domains: ['franquicia.com'] })], { domainsInSeveralAccounts: new Set(['franquicia.com']) });
    expect(franq).toMatchObject({ clientId: '1', confidence: 'media' });
    expect(franq.reason).toContain('otra cuenta');
    const agencia = proposeClient(acc('X', ['https://kijutech.com/landing']), [c('1', 'Kijutech interno', { domains: ['kijutech.com'] })], { ignoreDomains: new Set(['kijutech.com']) });
    expect(agencia.confidence).toBe('ninguna');
  });

  it('un nombre que se queda vacío o muy corto no empareja con otro vacío', () => {
    expect(proposeClient(acc('Google Ads'), [c('1', 'SL'), c('2', 'Ads')]).confidence).toBe('ninguna');
    expect(proposeClient(acc('AB'), [c('1', 'AB')]).confidence).toBe('ninguna');
  });

  it('nombre genérico sin URL → sin propuesta, y lo dice', () => {
    const p = proposeClient(acc('Cuenta Google Ads'), [c('1', 'Fontanería López')]);
    expect(p.confidence).toBe('ninguna');
    expect(p.reason).toContain('aún no hay URL');
    expect(proposeClient(acc(null), []).confidence).toBe('ninguna');
  });
});

describe('alta en bloque · código postal, qué falta y qué cambia', () => {
  it('código postal español: 5 cifras de una provincia 01-52', () => {
    expect(cleanPostalCode('28013')).toBe('28013');
    expect(cleanPostalCode(' 28 013 ')).toBe('28013');
    expect(cleanPostalCode('99000')).toBeNull();
    expect(cleanPostalCode('2801')).toBeNull();
    expect(cleanPostalCode(null)).toBeNull();
  });

  const base: RowFacts = { simulated: false, status: 'ENABLED', tracked: false, clientId: null, gestorId: null, hasCpl: false, postalCode: null };

  it('qué falta y si sale en «Por completar» (las canceladas solo en «Todas»; en simulado no hay fichas)', () => {
    expect(missingOf(base)).toEqual(['cliente', 'gestor', 'cpl', 'codigo_postal']);
    expect(isIncomplete(base)).toBe(true);
    const full = { ...base, clientId: 'c', gestorId: 'g', hasCpl: true, postalCode: '46001' };
    expect(missingOf(full)).toEqual([]);
    expect(isIncomplete(full)).toBe(false);
    expect(isIncomplete({ ...base, status: 'CANCELED' })).toBe(false);
    expect(missingOf({ ...base, simulated: true })).toEqual([]);
  });

  it('marca «cambia X por Y» cuando pisa un dato ya rellenado, y resume por campo', () => {
    const names = { client: (id: string) => `Cliente ${id}`, person: (id: string) => `Persona ${id}` };
    const before = { ...base, clientId: 'a', gestorId: null, postalCode: '28013' };
    const ch = rowChanges(before, { clientId: 'b', tracked: true, gestorId: 'p1', postalCode: '46001', fixCpl: true }, names, '35,00 €');
    expect(ch.find((x) => x.field === 'cliente')).toMatchObject({ from: 'Cliente a', to: 'Cliente b', overwrites: true });
    expect(ch.find((x) => x.field === 'gestor')).toMatchObject({ from: null, overwrites: false });
    expect(ch.find((x) => x.field === 'codigo_postal')).toMatchObject({ from: '28013', to: '46001', overwrites: true });
    expect(ch.find((x) => x.field === 'cpl')).toMatchObject({ to: '35,00 €' });
    // Sin cambios reales, nada que aplicar (mismo cliente, mismo código, código no válido).
    expect(rowChanges(before, { clientId: 'a', tracked: false, gestorId: null, postalCode: '28 013', fixCpl: false }, names, null)).toEqual([]);
    expect(rowChanges(before, { clientId: 'a', tracked: false, gestorId: null, postalCode: '99999', fixCpl: false }, names, null)).toEqual([]);
    expect(changeSummary([ch, ch])).toEqual([
      { field: 'cliente', label: 'Cliente', n: 2, overwrites: 2 },
      { field: 'seguir', label: 'Seguir', n: 2, overwrites: 0 },
      { field: 'gestor', label: 'Gestor', n: 2, overwrites: 0 },
      { field: 'codigo_postal', label: 'Código postal', n: 2, overwrites: 2 },
      { field: 'cpl', label: 'CPL máximo', n: 2, overwrites: 0 }
    ]);
  });
});

describe('alta en bloque · código de la pantalla y de la acción', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
  const ACTION = 'lib/ads/alta-actions.ts';
  const INNER = 'lib/ads/alta.ts';
  const PAGE = 'app/(dashboard)/dashboard/ads/ajustes/cuentas/page.tsx';
  const VIEW = 'app/(dashboard)/dashboard/ads/ajustes/cuentas/alta-view.tsx';

  it('la acción es de administración y las funciones internas son server-only', () => {
    const a = read(ACTION);
    expect(a.startsWith("'use server'")).toBe(true);
    expect(a).toContain("requirePermission('admin')");
    expect(read(INNER).startsWith("import 'server-only'")).toBe(true);
    expect(read(PAGE)).toContain("requirePagePermission('admin')");
  });

  it('reutiliza las funciones de guardado de siempre y no toca nada que escriba en Google Ads', () => {
    const inner = read(INNER);
    for (const f of ['linkAccount(', 'setTracked(', 'setProvisionalGoal(', 'provisionalGoalPreview(', 'saveLocation(', 'setResponsible(']) expect(inner, f).toContain(f);
    for (const bad of ['@/lib/ads/writes', '@/lib/ads/write-', 'googleAds:mutate', "'@/lib/ads/client'"]) expect(inner, bad).not.toContain(bad);
    // La tabla de Ajustes usa las mismas funciones (mismo resultado a mano que en bloque).
    const actions = read('lib/ads/actions.ts');
    expect(actions).toContain('await linkAccount(');
    expect(actions).toContain('await setTracked(');
  });

  it('el CPL propuesto sale de la misma regla que «Fijar objetivo provisional» (sin copiarla)', () => {
    const dec = read('lib/ads/decisions.ts');
    const set = dec.slice(dec.indexOf('export async function setProvisionalGoal'));
    expect(set).toContain('await provisionalGoalPreview(');
    expect(set).not.toContain('provisionalGoal(rows');
    expect(read(INNER)).not.toMatch(/provisionalGoal\(rows/);
  });

  it('confirma en la página (sin ventana del navegador), solo marca por defecto la propuesta alta y nunca el CPL', () => {
    const v = read(VIEW);
    expect(v).not.toMatch(/\bconfirm\(/);
    expect(v).toContain('<Dialog');
    expect(v).toContain("r.proposal.confidence === 'alta'");
    expect(v).toContain('fixCpl: false');
    expect(v).toContain('SIN_GUARDAR_ATTR');
    expect(v).toContain('Cambia «');
  });

  it('el enlace de los pasos 3 y 3b del día cero lleva a esta pantalla', () => {
    const rules = read('lib/ads/dia-cero-rules.ts');
    expect(rules.match(/\$\{AJ\}\/cuentas`, label: 'Completar las fichas'/g)?.length).toBe(2);
  });
});

describe('alta en bloque · lo que llega del navegador', () => {
  it('limpia tipos, quita duplicados y descarta lo que no viene completo', async () => {
    const { cleanBulkInput, MAX_ROWS } = await import('@/lib/ads/alta');
    const clean = cleanBulkInput({
      rows: [{ accountId: 'a', client: { from: null, to: 'c1' }, tracked: true }, { accountId: 'a', tracked: false }, { accountId: 'b', client: { from: 'x' }, tracked: 'si' }, { nada: 1 }],
      clients: [{ clientId: 'c1', gestor: { from: null, to: 'g' }, cpl: { seen: '35.5' } }, { clientId: 'c1' }, { clientId: 'c2', cpl: { seen: -1 } }]
    });
    expect(clean.rows).toEqual([{ accountId: 'a', client: { from: null, to: 'c1' }, tracked: true }, { accountId: 'b', client: undefined, tracked: undefined }]);
    expect(clean.clients).toEqual([{ clientId: 'c1', gestor: { from: null, to: 'g' }, postalCode: undefined, cpl: { seen: 35.5 } }, { clientId: 'c2', gestor: undefined, postalCode: undefined, cpl: undefined }]);
    expect(cleanBulkInput(null)).toEqual({ rows: [], clients: [] });
    expect(cleanBulkInput({ rows: Array.from({ length: MAX_ROWS + 20 }, (_, i) => ({ accountId: `x${i}` })) }).rows).toHaveLength(MAX_ROWS);
  });
});
