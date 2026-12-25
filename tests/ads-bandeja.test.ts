// Rediseño Ads · E5 (2 dic 2026, docs/ads/REDISENO-ADS.md §9): «Por hacer» de Hoy como bandeja, conservando sus vistas y
// su lógica: los enlaces llevan a anclas que existen. La lista lateral se retiró el 25 dic: ninguna pantalla la usaba.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ADS = join(process.cwd(), 'app/(dashboard)/dashboard/ads');
// Ads v2 (23 dic 2026): la portada es «Mi día»; lo que decide una persona va plegado en _mi-dia/decisiones.tsx.
const portada = readFileSync(join(ADS, 'page.tsx'), 'utf8');
const page = readFileSync(join(ADS, '_mi-dia', 'decisiones.tsx'), 'utf8');
const card = readFileSync(join(ADS, 'finding-card.tsx'), 'utf8');
const views = readFileSync(join(ADS, 'hoy-views.tsx'), 'utf8');

describe('Google Ads · Hoy como bandeja (E5)', () => {
  it('una sola lista de avisos: las tareas; lo plegado reutiliza HacerView sin repetirlos', () => {
    expect(portada).toContain('<DecisionesPlegadas');
    expect(page.match(/<HacerView /g)?.length).toBe(1);
    expect(page).toContain('urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, lots: []');
    // Con «Solo lo mío», el avance es el de esa persona y no el del equipo.
    expect(portada).toContain('respondidosHoy(user.tenantId, mio ? user.id : undefined)');
  });
  it('cada fila apunta a un ancla que existe: la tarjeta (h-<id>) o el bloque de tareas y lotes', () => {
    expect(card.match(/id=\{`h-\$\{f\.id\}`\}/g)?.length).toBe(2); // plegada y desplegada
    expect(views).toContain('<Block id="tareas">');
    expect(views).toContain('<Block id="lotes">');
    expect(page).toContain('id="tareas"'); // el ancla existe también cuando no hay nada por aprobar
  });
  it('el avance del día cuenta respuestas de hoy en hora de Madrid (la columna se guarda en UTC)', () => {
    const store = readFileSync(join(process.cwd(), 'lib/ads/findings-store.ts'), 'utf8');
    // Rango sobre la columna (usa índices): desde la medianoche de Madrid pasada a UTC.
    expect(store).toContain("${adsFindingResponses.createdAt} >= ((date_trunc('day', now() at time zone 'Europe/Madrid') at time zone 'Europe/Madrid') at time zone 'UTC')");
  });
});

describe('Ads · al responder un aviso', () => {
  it('la tarjeta lo anuncia', () => {
    expect(card).toContain("'ads:hallazgo-respondido'");
  });
});
