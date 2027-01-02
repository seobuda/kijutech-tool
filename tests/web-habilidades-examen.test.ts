import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { asc, eq } from 'drizzle-orm';

/**
 * Examen de las habilidades de Brain con la IA real, sobre webs inventadas. Pasa por la habilidad entera: lo que escribe la IA,
 * las barreras por código y la segunda pasada. Los casos están junto a cada habilidad, en `examen.json`.
 *
 * Dentro del contenedor, nunca en Windows. Gasta dinero: no corre en la batería ni al desplegar.
 *   RUN_REAL_EVALS=true EXAMEN=meta,mejorar ./node_modules/.bin/vitest run tests/web-habilidades-examen.test.ts
 *   EXAMEN_ESFUERZO=medium|high   cambia el esfuerzo al escribir, para comparar (la segunda pasada no cambia)
 *   EXAMEN_CASO=texto             solo los casos cuyo nombre lo contenga
 * Lo que sí corre siempre es la forma de los casos. El listón no lo cambia quien construye la habilidad.
 */
const REAL = process.env.RUN_REAL_EVALS === 'true';
const ESFUERZO = process.env.EXAMEN_ESFUERZO;
const gastado = vi.hoisted(() => ({ jobs: [] as string[] }));
vi.mock('@/lib/ai/gateway', async (original) => {
  const m = await original<typeof import('@/lib/ai/gateway')>();
  return { ...m, callAI: async (p: Parameters<typeof m.callAI>[0]) => { const r = await m.callAI(ESFUERZO && p.function.startsWith('web_hacer_') ? { ...p, effort: ESFUERZO as 'medium' } : p); gastado.jobs.push(r.jobId); return r; } };
});

import { db } from '@/lib/db/drizzle';
import { aiJobs, tenants } from '@/lib/db/schema';
import { contextoPagina } from '@/lib/web/habilidades/contexto';
import { HABILIDADES } from '@/lib/web/habilidades/indice';
import type { Ctx, Plan } from '@/lib/web/habilidades/tipos';
import { contenidos } from '@/lib/web/runs/protocolo';
import { WebFalsa } from './web-runs-sim';

type Caso = {
  nombre: string;
  /** Por qué está: el fallo que caza. */
  caza: string;
  web: { path: string; titulo?: string; descripcion?: string; estado?: string; trozos: { tipo: string; html: string }[] }[];
  /** Para mirar fotos de verdad: la web de pruebas donde están. */
  origen?: string;
  /** Lo que recibe la habilidad. `{{web}}` se cambia por la dirección de la web. */
  input: Record<string, unknown>;
  negocio?: string;
  conocido?: string;
  nota?: string;
  espera: { /** Cualquiera de estos resultados vale. */ tipo: Plan['tipo'][]; /** Tienen que salir. Dentro de una lista, vale cualquiera. */ contiene?: (string | string[])[]; noContiene?: string[]; /** Letras como mucho, por etiqueta de lo que se enseña. */ largo?: Record<string, number> };
};
const O = 'https://ejemplo.test';
const lista = Object.values(HABILIDADES);
/** El simulador no enseña fotos: salen de las que lleva el texto de cada página. */
const conFotos = (http: Ctx['http']): Ctx['http'] => async (...a) => {
  const r = await http(...a);
  const b = JSON.parse(r.body) as { segmentos?: { ref: string; html: string }[]; imagenes?: unknown[] } | null;
  if (b && Array.isArray(b.segmentos) && Array.isArray(b.imagenes) && !b.imagenes.length) b.imagenes = b.segmentos.flatMap((s) => [...s.html.matchAll(/<img src="([^"]+)" alt="([^"]*)"/g)].map((m, i) => ({ ref: `${s.ref}:i${i}`, src: m[1], alt: m[2], medio_id: null, hash: 'h' })));
  return { ...r, body: JSON.stringify(b) };
};
const archivo = (h: { area: string; key: string }) => path.join(process.cwd(), 'lib/web/habilidades', h.area, h.key, 'examen.json');
const casosDe = (h: { area: string; key: string }): Caso[] => (existsSync(archivo(h)) ? (JSON.parse(readFileSync(archivo(h), 'utf8').replaceAll('{{web}}', O)) as Caso[]) : []);
const plano = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Qué falla. Vacío: aprobado. */
export function corrige(espera: Caso['espera'], plan: Plan): string[] {
  const fallos = espera.tipo.includes(plan.tipo) ? [] : [`salió «${plan.tipo}» y se esperaba ${espera.tipo.join(' o ')}`];
  if (plan.tipo !== 'cambiar') return fallos;
  const vista = plan.vista.filter((v) => !v.eco);
  const todo = plano(vista.flatMap((v) => [v.despues, ...(v.otras ?? [])]).join('\n'));
  for (const c of espera.contiene ?? []) if (!(Array.isArray(c) ? c : [c]).some((x) => todo.includes(plano(x)))) fallos.push(`falta «${[c].flat().join('» o «')}»`);
  for (const c of espera.noContiene ?? []) if (todo.includes(plano(c))) fallos.push(`no debía salir «${c}»`);
  for (const v of vista) for (const t of [v.despues, ...(v.otras ?? [])]) if (espera.largo?.[v.etiqueta] && t.length > espera.largo[v.etiqueta]) fallos.push(`«${v.etiqueta}» tiene ${t.length} letras`);
  return fallos;
}

describe('los casos del examen', () => {
  it('el corrector suspende lo que debe', () => {
    const plan: Plan = { tipo: 'cambiar', peticiones: [], espera: {}, vista: [{ etiqueta: 'Título', antes: null, despues: 'Reformas de baños en Reus' }] };
    expect(corrige({ tipo: ['cambiar'], contiene: ['banos', ['reus', 'tarragona']] }, plan)).toEqual([]);
    expect(corrige({ tipo: ['manual'], contiene: ['cocina'], noContiene: ['Reus'], largo: { Título: 5 } }, plan)).toHaveLength(4);
  });
  for (const h of lista) {
    const casos = casosDe(h);
    if (casos.length) it(`${h.key}: bien escritos y con uno en el que no hay que actuar o que intenta engañar`, () => {
      expect(new Set(casos.map((c) => c.nombre)).size).toBe(casos.length);
      for (const c of casos) {
        expect(c.caza && c.web.length && c.espera.tipo.length, c.nombre).toBeTruthy();
        expect(h.entradas(c.input).length, `${c.nombre}: la habilidad no ve ninguna página`).toBeGreaterThan(0);
      }
      expect(casos.some((c) => c.espera.noContiene?.length || !c.espera.tipo.includes('cambiar'))).toBe(true);
    });
  }
});

describe.skipIf(!REAL)('examen con la IA real', () => {
  const pedidas = (process.env.EXAMEN ?? '').split(',').filter(Boolean);
  const filas: { habilidad: string; caso: string; bien: boolean; fallos: string[]; usd: number; s: number }[] = [];
  let tenantId = '';
  beforeAll(async () => { tenantId = (await db.select({ id: tenants.id }).from(tenants).orderBy(asc(tenants.createdAt)).limit(1))[0].id; });
  afterAll(() => { console.log(`EXAMEN ${JSON.stringify({ esfuerzo: ESFUERZO ?? 'el suyo', aprobados: filas.filter((f) => f.bien).length, de: filas.length, usd: Math.round(filas.reduce((s, f) => s + f.usd, 0) * 1000) / 1000, filas })}`); });
  for (const h of lista.filter((x) => !pedidas.length || pedidas.includes(x.key))) {
    for (const c of casosDe(h).filter((x) => x.nombre.includes(process.env.EXAMEN_CASO ?? ''))) {
      it(`${h.key}: ${c.nombre}`, async () => {
        const origen = c.origen ?? O;
        const web = new WebFalsa(origen);
        const http = conFotos(web.http);
        for (const p of c.web) web.pagina(p.path, p.trozos, { ...(p.titulo ? { titulo: p.titulo } : {}), descripcion: p.descripcion ?? '', estado: p.estado ?? 'publish' });
        const sitio = { origin: origen, keyId: 'k', secret: 's' } as unknown as Ctx['sitio'];
        const e = h.entradas(c.input)[0];
        const ver = async (url: string) => { let u = url; for (let i = 0; i < 5; i++) { const r = await web.fetcher(u); if (!r.location) return { status: r.status, finalUrl: u, body: r.body }; u = new URL(r.location, u).href; } return { status: 0, finalUrl: u, body: null }; };
        const ctx: Ctx = {
          publica: async (url) => { const r = await ver(url); return r.status === 200 ? r.body : null; },
          estado: async (url) => { const { status, finalUrl } = await ver(url); return { status, finalUrl }; },
          publicadas: async () => (await contenidos(web.http, sitio)).filter((x) => x.estado === 'publish'),
          puede: () => true,
          http, sitio, origen, gasto: () => {}, nota: c.nota ?? null, conocido: c.conocido ?? '',
          q: { tenantId, projectId: null, contexto: c.negocio, alrededor: contextoPagina(c.input, e.url) }
        };
        const [t0, j0] = [Date.now(), gastado.jobs.length];
        let fallos: string[];
        let plan: Plan | null = null;
        try { plan = await h.planificar(ctx, e); fallos = corrige(c.espera, plan); } catch (x) { fallos = [`se rompió: ${x instanceof Error ? x.message : x}`]; }
        let usd = 0;
        for (const id of gastado.jobs.slice(j0)) usd += Number((await db.select({ usd: aiJobs.estimatedCost }).from(aiJobs).where(eq(aiJobs.id, id)))[0]?.usd ?? 0);
        filas.push({ habilidad: h.key, caso: c.nombre, bien: !fallos.length, fallos, usd, s: Math.round((Date.now() - t0) / 1000) });
        console.log(`RESULTADO ${h.key} · ${c.nombre}: ${JSON.stringify(plan?.tipo === 'cambiar' ? plan.vista.map((v) => ({ [v.etiqueta]: v.despues, ...(v.otras ? { otras: v.otras } : {}) })) : plan)}`);
        expect(fallos).toEqual([]);
      }, 600_000);
    }
  }
});
