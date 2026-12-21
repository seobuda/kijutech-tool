import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { and, eq, inArray, like } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InformesPage from '@/app/(dashboard)/dashboard/operaciones/informes/page';
import { savePrivateBriefAction } from '@/app/(dashboard)/dashboard/operaciones/informes/private-brief-actions';
import { loginAs } from './fixtures';
import { PrivateBriefView } from '@/app/(dashboard)/dashboard/operaciones/informes/private-brief-view';
import { claimNextJob, executeJob, tickSchedules } from '@/lib/core/jobs';
import { db } from '@/lib/db/drizzle';
import { jobSchedules, opsSettings, opsTeamProfiles, roles, tenants, userRoles, users } from '@/lib/db/schema';
import { saveCalendar } from '@/lib/operaciones/calendar';
import { collectTaskComments } from '@/lib/operaciones/private-brief-comments';
import { closureSummary } from '@/lib/operaciones/private-brief-core';
import { getPrivateBrief, PRIVATE_BRIEF_PROCESS, registerPrivateBrief, savePrivateBriefConfig } from '@/lib/operaciones/private-brief';

vi.mock('@/lib/operaciones/reports', async (original) => ({
  ...await original<typeof import('@/lib/operaciones/reports')>(),
  buildMorningBrief: async () => ({ text: 'Parte existente ficticio', notable: true }),
}));

vi.mock('@/lib/operaciones/queries', () => ({
  getClickUpToken: async () => ({ token: 'f1-ficticio', workspaceId: 'w-ficticio' }),
}));

function threadComment(id: string, person: number, at: string | number, text: string) {
  return { id, user: { id: person }, date: String(typeof at === 'number' ? at : Date.parse(at)), comment_text: text };
}

afterEach(async () => {
  await loginAs(null);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('F1 · fuentes y texto privado', () => {
  it('rechaza una respuesta incompleta y un cursor repetido', async () => {
    const row = threadComment('ig', 1, '2026-03-27T23:30:00Z', 'Cierre: ficticio');
    const page = { comments: Array.from({ length: 25 }, () => row) };
    await expect(collectTaskComments(Number(row.date), async () => page)).rejects.toThrow('Cursor');
    await expect(collectTaskComments(0, async () => ({}))).rejects.toThrow('no válida');
  });

  it('solo destaca decisiones explícitas y renderiza los comentarios como texto', () => {
    const value = closureSummary('Cierre: Avance ficticio\nDecisión: <script>alert(1)</script>');
    const html = renderToStaticMarkup(createElement(PrivateBriefView, {
      brief: { date: '2026-03-30', rows: [{ personId: '101', name: 'Persona ficticia', status: 'closed', ...value }] },
    }));
    expect(html).toContain('Avance ficticio');
    expect(html).toContain('Decisión: &lt;script&gt;');
    expect(html).not.toContain('<script>');
    const page = readFileSync('app/(dashboard)/dashboard/operaciones/informes/page.tsx', 'utf8');
    expect(page.indexOf("await requirePagePermission('admin')")).toBeGreaterThan(-1);
    expect(page.indexOf("await requirePagePermission('admin')")).toBeLessThan(page.indexOf('getPrivateBrief(user.tenantId)'));
  });
});

describe.skipIf(process.env.F1_ISOLATED_DB !== '1')('F1 · cola y parte en base aislada', () => {
  it('ejecuta sin Telegram, muestra tres estados y corrige el fallo parcial sin duplicar', async () => {
    expect(new URL(process.env.POSTGRES_URL!).pathname).toMatch(/^\/kiju_f1_test_[a-f0-9]+$/);
    const [tenant, other] = await db.insert(tenants).values([
      { slug: 'f1-' + randomUUID(), name: 'F1 ficticio' },
      { slug: 'f1-' + randomUUID(), name: 'F1 otra cuenta ficticia' },
    ]).returning();
    await db.insert(opsTeamProfiles).values([101, 102, 103].map((id) => ({
      tenantId: tenant.id, clickupUserId: String(id), name: 'Persona ' + id,
    })));

    const sources = [101, 102, 103].map((id) => ({ personId: String(id), threadId: 'hilo' + id }));
    expect(await getPrivateBrief(tenant.id)).toBeNull();
    let fail = true;
    const calls: string[] = [];
    const recent = Date.parse('2026-03-28T02:00:00Z');
    const initial = Array.from({ length: 25 }, (_, offset) => threadComment('otro-' + offset, 999, recent - offset * 1000, 'Cierre: otro autor'));
    const fetchFake = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      expect(url.origin).toBe('https://api.clickup.com');
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init?.headers).toMatchObject({ Authorization: 'f1-ficticio' });
      calls.push(url.pathname + url.search);
      if (!url.pathname.endsWith('/comment')) return Response.json({ team_id: 'w-ficticio' });
      if (url.pathname.includes('hilo101')) {
        if (!url.search) return Response.json({ comments: initial });
        expect(url.searchParams.get('start')).toBe(initial[24].date);
        expect(url.searchParams.get('start_id')).toBe(initial[24].id);
        return Response.json({ comments: [threadComment('a', 101, '2026-03-27T19:30:00-04:00', 'Cierre: Web lista\nDecisión: confirmar revisión')] });
      }
      if (url.pathname.includes('hilo102')) return Response.json({ comments: [threadComment('tarde', 102, '2026-03-28T00:01:00-04:00', 'Cierre: fuera de jornada')] });
      if (fail) return Response.json({ err: 'forbidden' }, { status: 403 });
      return Response.json({ comments: [threadComment('b', 103, '2026-03-28T12:00:00-04:00', 'Cierre 2026-03-27: recuperado')] });
    });
    vi.stubGlobal('fetch', fetchFake);
    registerPrivateBrief();
    expect(await tickSchedules()).toBe(0);
    // Reutiliza los roles que ya crean las migraciones; solo inserta los que falten (sin tocar los existentes).
    await db.insert(roles).values([{ name: 'admin' }, { name: 'lector' }]).onConflictDoNothing({ target: roles.name });
    const roleRows = await db.select().from(roles).where(inArray(roles.name, ['admin', 'lector']));
    const adminRole = roleRows.find((r) => r.name === 'admin');
    const readerRole = roleRows.find((r) => r.name === 'lector');
    if (!adminRole || !readerRole) throw new Error('Faltan los roles admin o lector en la base aislada.');
    const [admin, reader, otherAdmin] = await db.insert(users).values([
      { tenantId: tenant.id, email: 'f1-admin@example.test', passwordHash: 'solo-fixture' },
      { tenantId: tenant.id, email: 'f1-lector@example.test', passwordHash: 'solo-fixture' },
      { tenantId: other.id, email: 'f1-otra@example.test', passwordHash: 'solo-fixture' },
    ]).returning();
    await db.insert(userRoles).values([
      { userId: admin.id, roleId: adminRole.id },
      { userId: reader.id, roleId: readerRole.id },
      { userId: otherAdmin.id, roleId: adminRole.id },
    ]);
    const form = new FormData();
    form.set('enabled', 'on');
    sources.forEach((source, index) => {
      form.set('person-' + index, source.personId);
      form.set('thread-' + index, source.threadId);
    });
    const page = { searchParams: Promise.resolve({ vista: 'parte' }) };
    await loginAs(reader);
    await expect(savePrivateBriefAction(form)).rejects.toThrow('sin_permiso=admin');
    await expect(InformesPage(page)).rejects.toThrow('sin_permiso=admin');
    expect(await tickSchedules()).toBe(0);

    await loginAs(admin);
    await expect(savePrivateBriefAction(form)).rejects.toThrow('cierres=guardado');
    await expect(savePrivateBriefAction(form)).rejects.toThrow('cierres=guardado');
    const tick = async (now: string) => {
      vi.setSystemTime(new Date(now));
      await db.update(jobSchedules).set({ nextRunAt: new Date(0) }).where(and(
        eq(jobSchedules.tenantId, tenant.id), eq(jobSchedules.processKey, PRIVATE_BRIEF_PROCESS),
      ));
      expect(await tickSchedules()).toBe(1);
      const job = await claimNextJob('f1-test', [PRIVATE_BRIEF_PROCESS]);
      expect(job).toBeTruthy();
      expect(await executeJob(job!)).toBe('hecho');
    };

    await tick('2026-03-29T05:10:00Z'); // Domingo tras el cambio a CEST.
    await tick('2026-03-30T04:59:00Z'); // 06:59 Madrid.
    expect(calls).toEqual([]);

    await tick('2026-03-30T05:00:00Z');
    const first = await getPrivateBrief(tenant.id);
    expect(first?.date).toBe('2026-03-30');
    expect(first?.rows.map(({ status }) => status)).toEqual(['closed', 'missing', 'unavailable']);
    expect(first?.rows[0]).toMatchObject({
      workDate: '2026-03-27', summary: 'Web lista', decision: 'Decisión: confirmar revisión',
    });
    expect(await getPrivateBrief(other.id)).toBeNull();

    fail = false;
    calls.length = 0;
    await tick('2026-03-30T05:05:00Z');
    const repaired = await getPrivateBrief(tenant.id);
    expect(repaired?.rows.map(({ status }) => status)).toEqual(['closed', 'missing', 'closed']);
    expect(repaired?.rows[2]).toMatchObject({ workDate: '2026-03-27', summary: 'recuperado' });
    expect(calls).toEqual(['/api/v2/task/hilo103', '/api/v2/task/hilo103/comment']);
    calls.length = 0;
    await tick('2026-03-30T05:10:00Z'); // Un nuevo tick conserva las lecturas confirmadas.
    expect(calls).toEqual([]);
    const snapshots = await db.select().from(opsSettings).where(and(
      eq(opsSettings.tenantId, tenant.id), like(opsSettings.key, 'private\\_brief\\_f1:%'),
    ));
    expect(snapshots).toHaveLength(1);
    await loginAs(admin);
    const html = renderToStaticMarkup(await InformesPage(page));
    expect(html).toContain('Decisión: confirmar revisión');
    expect(html).toContain('Sin cierre');
    expect(html).toContain('Parte existente ficticio');
    await loginAs(otherAdmin);
    const otherHtml = renderToStaticMarkup(await InformesPage(page));
    expect(otherHtml).not.toContain('Decisión: confirmar revisión');
    expect(otherHtml).toContain('Parte existente ficticio');

    await saveCalendar(tenant.id, [{
      id: randomUUID(), kind: 'ausencia', from: '2026-03-30', to: '2026-03-30',
      name: 'Ausencia ficticia', users: ['102'], createdBy: 'f1-test', createdAt: '2026-03-30T12:00:00Z',
    }]);
    await tick('2026-03-31T05:00:00Z');
    expect((await getPrivateBrief(tenant.id))?.rows[1]).toMatchObject({ workDate: '2026-03-30', status: 'excused' });
    const changedSources = sources.slice(1);
    await savePrivateBriefConfig(tenant.id, { enabled: true, sources: changedSources });
    expect(await getPrivateBrief(tenant.id)).toBeNull();
    await tick('2026-03-31T05:05:00Z');
    expect((await getPrivateBrief(tenant.id))?.rows.map(({ personId }) => personId)).toEqual(['102', '103']);
    await savePrivateBriefConfig(tenant.id, { enabled: false, sources });
    expect(await getPrivateBrief(tenant.id)).toBeNull();
    // Solo la programación de ESTE tenant y proceso: exactamente una fila y desactivada (las de otras organizaciones no cuentan).
    expect((await db.select().from(jobSchedules).where(and(
      eq(jobSchedules.tenantId, tenant.id), eq(jobSchedules.processKey, PRIVATE_BRIEF_PROCESS),
    ))).map(({ enabled }) => enabled)).toEqual([false]);
  });
});
