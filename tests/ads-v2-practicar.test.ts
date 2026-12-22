import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recomendado, reparto, TEMAS, temaDeCaso } from '@/lib/ads/aprender-v2';
import { trainingCases } from '@/lib/ads/execution/sandbox';
import { PERFIL } from '@/lib/ads/tareas-v2';
import { loginAs } from './fixtures';
import { agenciaFicticia, cuentaFicticia, pinta, type FixtureV2 } from './ads-v2-fixture';

vi.mock('next/navigation', () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error('NEXT_NOT_FOUND'); },
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/dashboard/ads',
  useSearchParams: () => new URLSearchParams()
}));

describe('Practicar: temas y reparto', () => {
  it('los 65 casos tienen tema y ningún tema está vacío', () => {
    const casos = trainingCases();
    expect(casos).toHaveLength(65);
    const vistos = new Set(casos.map((c) => temaDeCaso(c.id)));
    expect([...TEMAS].filter((t) => !vistos.has(t))).toEqual([]);
  });
  it('el reparto sale de PERFIL y no repite acciones', () => {
    const r = reparto();
    const todas = [...r.tu, ...r.revision, ...r.responsable];
    expect(new Set(todas).size).toBe(todas.length);
    expect(r.revision.includes('Cambiar un presupuesto diario')).toBe(PERFIL.ritmo_gasto.nivel === 'revision');
    expect(r.responsable).toContain('Pactar el objetivo con el cliente');
  });
  it('recomienda según la primera tarea', () => {
    expect(recomendado([{ kind: 'landing_caida' }, { kind: 'medicion_rota' }]).tema).toBe('paginas');
    expect(recomendado([]).tema).toBe('medicion');
    expect(recomendado([{ kind: 'tipo_nuevo' }]).tema).toBe('medicion');
  });
});

describe('Practicar: pantalla', () => {
  let fx: FixtureV2;
  beforeAll(async () => {
    fx = await agenciaFicticia('practicar');
    await cuentaFicticia(fx.tenantId, { nombre: 'Tienda Inventada', tipo: 'tienda', dias: 10 });
  });
  afterAll(async () => { await loginAs(null); await fx.borrar(); });
  const abre = async (sp: Record<string, string> = {}) => pinta((await import('@/app/(dashboard)/dashboard/ads/practicar/page')).default({ searchParams: Promise.resolve(sp) }));

  it('enseña las cuatro partes y no promete una comparación que no existe', async () => {
    await loginAs(fx.users.editor);
    const { texto, html } = await abre();
    for (const t of ['Practicar sin riesgo · 65 casos', 'Qué puedes hacer tú y qué no', 'Todavía no hay nada medido', 'Palabras que vas a ver', 'Referencia del sector']) expect(texto).toContain(t);
    expect(texto).not.toMatch(/rentabilidad|Avisos útiles/i);
    expect(html).toContain('?tema=medicion#casos');
  });
  it('al elegir un tema salen solo sus casos', async () => {
    await loginAs(fx.users.lector);
    const { texto } = await abre({ tema: 'pmax' });
    expect(texto).toContain('Excluir marca en PMax');
    expect(texto).toContain('1 de 1');
    expect((await abre({ tema: '<script>' })).texto).not.toContain('Buscar acción');
  });
  it('sin sesión no se abre', async () => {
    await loginAs(null);
    await expect(abre()).rejects.toThrow();
  });
});
