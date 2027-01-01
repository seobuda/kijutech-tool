// Lo que propone una habilidad sobre una web de mentira, sin pasar por el motor. Para las que crean borradores hace además lo
// que el motor tiene que hacer con ellas (lib/web/runs/borrador.ts).
import { HABILIDADES } from '@/lib/web/habilidades/indice';
import type { Ctx, Plan } from '@/lib/web/habilidades/tipos';
import { mirarBorrador, sobreNuevo } from '@/lib/web/runs/borrador';
import { contenidos, deshacer, operar, type Cambio } from '@/lib/web/runs/protocolo';
import type { WebFalsa } from './web-runs-sim';

export const O = 'https://ejemplo.test';
export const receta = (key: string) => HABILIDADES.find((h) => h.key === key)!;
export type Extra = { conocido?: string; nota?: string | null; alrededor?: string; tenantId?: string; keyId?: string };
export function ctxDe(web: WebFalsa, x: Extra = {}): Ctx {
  const sitio = { origin: O, keyId: x.keyId ?? 'kid', secret: 's' } as Ctx['sitio'];
  const ver = async (url: string) => { const r = await web.fetcher(url); return r.location ? { status: (await web.fetcher(r.location)).status, finalUrl: r.location, body: null } : { status: r.status, finalUrl: url, body: r.body }; };
  return {
    publica: async (url) => { const r = await ver(url); return r.status === 200 ? r.body : null; },
    estado: async (url) => { const { status, finalUrl } = await ver(url); return { status, finalUrl }; },
    publicadas: async () => (await contenidos(web.http, sitio)).filter((c) => c.estado === 'publish'),
    puede: () => true,
    http: web.http, sitio, origen: O, gasto: () => undefined, nota: x.nota ?? null, conocido: x.conocido ?? '',
    q: { tenantId: x.tenantId ?? '11111111-1111-4111-8111-111111111111', projectId: null, alrededor: x.alrededor }
  };
}
export const planDe = (web: WebFalsa, key: string, input: Record<string, unknown>, x: Extra = {}, n = 0): Promise<Plan> => receta(key).planificar(ctxDe(web, x), receta(key).entradas(input)[n]);
export const visto = (p: Plan) => (p.tipo === 'cambiar' ? p.vista.map((v) => `${v.etiqueta}: ${v.despues}`).join('\n') : p.motivo);
/** Crea el borrador y lo comprueba, como el motor. */
export async function crea(web: WebFalsa, key: string, plan: Plan): Promise<{ hechos: Cambio[]; falla: string | null; deshace: () => Promise<void> }> {
  if (plan.tipo !== 'cambiar') throw new Error(plan.motivo);
  const { http, sitio } = ctxDe(web);
  const hechos: Cambio[] = [];
  for (const [i, pet] of plan.peticiones.entries()) {
    const p = await sobreNuevo(http, sitio, pet, hechos);
    hechos.push(...(await operar(http, sitio, `c${web.cambios.length}:${i}`, p.objeto, p.ops)).cambios);
  }
  return { hechos, falla: await mirarBorrador(http, sitio, receta(key), hechos, plan.espera), deshace: async () => { for (const c of [...hechos].reverse()) await deshacer(http, sitio, `d${c.id}`, c.id); } };
}
