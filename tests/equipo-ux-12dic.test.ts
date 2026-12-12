// Equipo, 12 dic 2026 (lo aprendido en Google Ads aplicado a Equipo; docs/diseno/APLICAR-AL-RESTO.md):
//  - departamento Paid Media para poder asignar a quien lleva Google Ads;
//  - el usuario de la herramienta se enlaza desde la ficha de la persona, con el que coincide sugerido;
//  - la actividad incluye el trabajo automático (IA de los módulos y vigilancia de Google Ads), agrupado;
//  - la portada en rejilla y filas, con la actividad de 24 h.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { db } from '@/lib/db/drizzle';
import { opsTeamProfiles } from '@/lib/db/schema';
import { DEFAULT_DEPARTMENTS } from '@/lib/agentes/store';
import { singleSuggestion, userMatchesProfile } from '@/lib/equipo/web-users';
import { adsWatchItem, aiWorkItems, getActivityToday } from '@/lib/equipo/team';
import { whenLabel } from '@/app/(dashboard)/dashboard/equipo/activity-feed';

const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n');
const EQ = 'app/(dashboard)/dashboard/equipo';

describe('Departamento de publicidad de pago', () => {
  it('existe por defecto, depende de Gabinete y no tiene jefe IA todavía', () => {
    const d = DEFAULT_DEPARTMENTS.find((x) => x.key === 'paid');
    expect(d?.name).toBe('Paid Media (Google Ads)');
    expect(d?.reportsTo).toBe('gabinete');
    expect(d?.headAgentKey).toBeNull();
  });
});

describe('Usuario de la herramienta sugerido', () => {
  it('coincide por el primer nombre, en el nombre o en el correo, sin acentos ni mayúsculas', () => {
    expect(userMatchesProfile('Eury Genaro', { name: 'Eury', email: 'x@kijutech.com' })).toBe(true);
    expect(userMatchesProfile('Eury Genaro', { name: null, email: 'eury.genaro@kijutech.com' })).toBe(true);
    expect(userMatchesProfile('Ángela Ruiz', { name: 'angela', email: 'a@x.com' })).toBe(true);
    expect(userMatchesProfile('Eury Genaro', { name: 'Enric', email: 'hola@x.com' })).toBe(false);
    expect(userMatchesProfile('', { name: 'Eury', email: 'e@x.com' })).toBe(false);
    // Revisor: sin prefijos y sin nombres de menos de 3 letras.
    expect(userMatchesProfile('Ana Gómez', { name: null, email: 'anabel@x.com' })).toBe(false);
    expect(userMatchesProfile('Jo Pérez', { name: 'Luis Pérez', email: 'l@x.com' })).toBe(false);
  });
  it('el clic directo solo se ofrece con una única coincidencia', () => {
    expect(singleSuggestion([{ suggested: true }, { suggested: false }])).toEqual({ suggested: true });
    expect(singleSuggestion([{ suggested: true }, { suggested: true }])).toBeNull();
    expect(singleSuggestion([{ suggested: false }])).toBeNull();
  });
  it('la ficha de persona lo ofrece a administración, y el aviso de Ads enlaza a esa ficha', () => {
    const ficha = src(`${EQ}/[tipo]/[id]/page.tsx`);
    expect(ficha).toMatch(/isAdmin && m\.kind === 'persona'/);
    expect(ficha).toContain('<WebUserSelect');
    // Solo columnas seguras de users.
    expect(ficha).toMatch(/select\(\{ id: users\.id, name: users\.name, email: users\.email \}\)/);
    expect(src('app/(dashboard)/dashboard/ads/ajustes/avisos/avisos-tareas-view.tsx')).toMatch(/href=\{`\/dashboard\/equipo\/persona\/\$\{c\.target\.slice\(2\)\}`\}/);
    expect(src('components/equipo/web-user-select.tsx')).toContain("from '@/lib/operaciones/profile-actions'");
  });
});

describe('Actividad: el trabajo automático, agrupado', () => {
  const at = new Date('2026-12-12T08:00:00Z');
  const agents = [{ key: 'jefe_seo', name: 'Jefe SEO' }, { key: 'mantenimiento', name: 'Técnico de mantenimiento' }];
  it('una línea por función, con su agente o su área, el nombre del prompt y los errores', () => {
    const items = aiWorkItems(
      [
        { function: 'ads_experto', n: 3, failed: 1, at },
        { function: 'seo_jefe_plan', n: 1, failed: 0, at },
        { function: 'seo_jefe_plan_examen', n: 2, failed: 0, at },
        { function: 'agt_mantenimiento', n: 1, failed: 0, at },
        { function: 'agt_mantenimiento_resumen', n: 2, failed: 0, at },
        { function: 'test_prompt', n: 9, failed: 0, at }
      ],
      agents,
      (fn) => (fn === 'ads_experto' ? 'Experto de Google Ads' : null)
    );
    expect(items.map((i) => `${i.who}: ${i.text}`)).toEqual([
      'IA de Google Ads: trabajó en «Experto de Google Ads» 3 veces (1 con error)',
      'Jefe SEO: trabajó en «plan SEO» una vez',
      'Jefe SEO: pasó el examen de «plan SEO» 2 veces',
      'Técnico de mantenimiento: respondió en una conversación una vez',
      'Técnico de mantenimiento: resumió una conversación 2 veces'
    ]);
    expect(items[4].agentKey).toBe('mantenimiento');
    expect(items[1].agentKey).toBe('jefe_seo');
    expect(items.every((i) => i.whoKind === 'agente')).toBe(true);
  });
  it('la vigilancia de Google Ads, en una línea con los de gravedad alta', () => {
    expect(adsWatchItem(null)).toBeNull();
    expect(adsWatchItem({ n: 0, high: 0, at: null })).toBeNull();
    const w = adsWatchItem({ n: 2, high: 1, at: new Date('2026-12-12T09:00:00Z') });
    expect(w?.text).toBe('abrió 2 hallazgos (1 de gravedad alta)');
    expect(w?.whoKind).toBe('sistema');
    expect(w?.at.toISOString()).toBe('2026-12-12T09:00:00.000Z');
  });
  it('la hora dice «ayer» fuera del día de hoy (hora de Madrid)', () => {
    const now = new Date('2026-12-12T10:00:00Z');
    expect(whenLabel(new Date('2026-12-12T08:05:00Z'), now)).toBe('09:05');
    expect(whenLabel(new Date('2026-12-11T20:30:00Z'), now)).toBe('ayer 21:30');
  });
  it('la consulta de 24 h funciona contra la base de datos y sale ordenada', async () => {
    const [kiju] = await db.select({ id: opsTeamProfiles.tenantId }).from(opsTeamProfiles).limit(1);
    if (!kiju) return;
    const items = await getActivityToday(kiju.id, { limit: 50, hours: 24 });
    for (let i = 1; i < items.length; i++) expect(items[i - 1].at.getTime()).toBeGreaterThanOrEqual(items[i].at.getTime());
  });
});

describe('Portada de Equipo: rejilla, filas y 24 h', () => {
  it('departamentos en rejilla de dos columnas, sin tarjeta dentro de tarjeta, y la actividad con su propio desplazamiento', () => {
    const page = src(`${EQ}/page.tsx`);
    expect(page).toContain('grid items-start gap-4 md:grid-cols-2');
    expect(page).toContain("'divide-y'}>{children}</div>");
    expect(page).toContain('title="Últimas 24 horas"');
    expect(page).toContain('max-h-[70dvh] overflow-y-auto');
    expect(page).toContain('xl:sticky xl:top-20');
    expect(page).toMatch(/getActivityToday\(tenantId, \{ limit: 30, hours: 24 \}\)/);
    // Auditoría: la ficha usa la misma ventana y la fila dice en qué está o su cargo, sin `title`.
    expect(src(`${EQ}/[tipo]/[id]/page.tsx`)).toContain('getActivityToday(user.tenantId, { limit: 200, hours: 24 })');
    expect(src(`${EQ}/member-card.tsx`)).toContain('{m.status.detail || m.role}');
    expect(src(`${EQ}/member-card.tsx`)).not.toContain('title=');
    expect(src(`${EQ}/member-card.tsx`)).not.toMatch(/rounded-lg border/);
  });
});
