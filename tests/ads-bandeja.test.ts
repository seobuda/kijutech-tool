// Rediseño Ads · E5 (2 dic 2026, docs/ads/REDISENO-ADS.md §9): «Por hacer» de Hoy como bandeja, conservando sus vistas y
// su lógica. La lista de la izquierda solo lleva a las tarjetas de siempre: cada fila apunta a un ancla que existe.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ADS = join(process.cwd(), 'app/(dashboard)/dashboard/ads');
// Ads v2 (23 dic 2026): la portada es «Mi día»; lo que decide una persona va plegado en _mi-dia/decisiones.tsx.
const portada = readFileSync(join(ADS, 'page.tsx'), 'utf8');
const page = readFileSync(join(ADS, '_mi-dia', 'decisiones.tsx'), 'utf8');
const card = readFileSync(join(ADS, 'finding-card.tsx'), 'utf8');
const views = readFileSync(join(ADS, 'hoy-views.tsx'), 'utf8');
const index = readFileSync(join(ADS, 'bandeja-index.tsx'), 'utf8');

describe('Google Ads · Hoy como bandeja (E5)', () => {
  it('una sola lista de avisos: las tareas; lo plegado reutiliza HacerView sin repetirlos', () => {
    expect(portada).toContain('<DecisionesPlegadas');
    expect(page.match(/<HacerView /g)?.length).toBe(1);
    expect(page).toContain('urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: []');
    expect(portada + page).not.toContain('<BandejaIndex ');
    // Con «Solo lo mío», el avance es el de esa persona y no el del equipo.
    expect(portada).toContain('respondidosHoy(user.tenantId, mio ? user.id : undefined)');
  });
  it('cada fila apunta a un ancla que existe: la tarjeta (h-<id>) o el bloque de tareas y lotes', () => {
    expect(card.match(/id=\{`h-\$\{f\.id\}`\}/g)?.length).toBe(2); // plegada y desplegada
    expect(views).toContain('<Block id="tareas">');
    expect(views).toContain('<Block id="lotes">');
    expect(page).toContain('id="tareas"'); // el ancla existe también cuando no hay nada por aprobar
  });
  it('elegir una fila despliega la tarjeta aunque esté plegada o dentro de «más de menor prioridad»', () => {
    expect(index).toContain("el.closest('details')");
    expect(index).toContain('OPEN_FINDING_EVENT');
    expect(card).toContain('window.addEventListener(OPEN_FINDING_EVENT, onOpen)');
  });
  it('el avance del día cuenta respuestas de hoy en hora de Madrid (la columna se guarda en UTC)', () => {
    const store = readFileSync(join(process.cwd(), 'lib/ads/findings-store.ts'), 'utf8');
    // Rango sobre la columna (usa índices): desde la medianoche de Madrid pasada a UTC.
    expect(store).toContain("${adsFindingResponses.createdAt} >= ((date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') at time zone 'UTC')");
  });
});

describe('Ads · bloque 2: la bandeja recuerda y avanza', () => {
  it('guarda la fila elegida y, al responder, pasa a la siguiente', () => {
    const src = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/bandeja-index.tsx'), 'utf8');
    expect(src).toContain("sessionStorage.setItem(STORE_KEY, id)");
    expect(src).toContain("const next = list[i + 1] ?? list[i - 1] ?? null;");
    const card = readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads/finding-card.tsx'), 'utf8');
    expect(card).toContain("'ads:hallazgo-respondido'");
  });
});
