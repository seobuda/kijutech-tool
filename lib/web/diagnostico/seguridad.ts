import 'server-only';

// Módulo Web · plugins con un fallo de seguridad conocido en la versión instalada (2 ene 2027). Cruza la lista que manda el plugin de
// Brain con la base pública de WPVulnerability (CC0, sin clave). Solo sale el nombre público del plugin: ni la web ni su versión.
import type { FindingInput } from '@/lib/core/findings-rules';
import { publicFetch } from '@/lib/core/net';
import type { Salud } from './reglas';

export const CON_FALLO = 'web.plugin_con_fallo';
export type Rango = { desde: string | null; desdeOp: string | null; hasta: string | null; hastaOp: string | null; nota: number | null; /** Hace falta entrar con una cuenta. Null: no lo dice. */ cuenta: boolean | null; /** Alguien de la web tiene que picar. */ pica: boolean | null };
/** Null: no conoce ese plugin, que no es lo mismo que «sin fallos». Si no contesta, lanza un error. */
export type Consulta = (nombre: string) => Promise<Rango[] | null>;

const partes = (v: string): number[] | null => (/^v?\d+(\.\d+)*$/i.test(v.trim()) ? v.trim().replace(/^v/i, '').split('.').map(Number) : null);
/** Negativo, cero o positivo. Null: alguna de las dos no se entiende («3.0-beta»). */
export function comparar(a: string, b: string): number | null {
  const [x, y] = [partes(a), partes(b)];
  if (!x || !y) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
const CUMPLE: Record<string, (c: number) => boolean> = { lt: (c) => c < 0, le: (c) => c <= 0, gt: (c) => c > 0, ge: (c) => c >= 0, eq: (c) => c === 0 };
/** Si la versión está dentro. Sin límite por arriba, o con algo que no se entiende, no se afirma. */
function dentro(version: string, r: Rango): boolean {
  const cabe = (v: string | null, op: string | null) => { const c = v === null ? null : comparar(version, v); return c !== null && Boolean(CUMPLE[op ?? '']?.(c)); };
  return cabe(r.hasta, r.hastaOp) && (r.desde === null || cabe(r.desde, r.desdeOp));
}
export type Gravedad = 'critico' | 'importante' | 'aviso';
/** Crítico: cualquiera puede atacarlo desde fuera, sin cuenta y sin que nadie pique. */
const gravedad = (r: Rango): Gravedad => ((r.nota ?? 0) >= 7 && r.cuenta === false && r.pica === false ? 'critico' : (r.nota ?? 0) >= 7 || (r.cuenta === false && r.pica === false) ? 'importante' : 'aviso');
const ORDEN: Gravedad[] = ['critico', 'importante', 'aviso'];

export function fallosDe(version: string, rangos: Rango[]): { cuantos: number; gravedad: Gravedad; /** La primera versión que los arregla todos, si se sabe. */ arregla: string | null } | null {
  const suyos = rangos.filter((r) => dentro(version, r));
  if (!suyos.length) return null;
  // «Hasta la 2.0 incluida» no dice cuál lo arregla.
  const topes = suyos.map((r) => (r.hastaOp === 'lt' ? r.hasta : null));
  return {
    cuantos: suyos.length,
    gravedad: ORDEN.find((g) => suyos.some((r) => gravedad(r) === g))!,
    arregla: topes.includes(null) ? null : (topes as string[]).reduce((a, b) => (comparar(b, a)! > 0 ? b : a))
  };
}

/** `elementor/elementor.php` → `elementor`. Los de un solo archivo no dicen su nombre público. */
const nombreDe = (archivo: string | undefined): string | null => /^([a-z0-9][a-z0-9._-]{1,80})\/[^/]+\.php$/i.exec(archivo ?? '')?.[1].toLowerCase() ?? null;
const clave = (archivo: string) => `${CON_FALLO}:${archivo}`.slice(0, 500);
const dice = (g: Gravedad) => (g === 'critico' ? 'Cualquiera puede atacarlo desde fuera, sin cuenta' : g === 'importante' ? 'El daño puede ser grave' : 'Para atacarlo hace falta una cuenta o engañar a alguien de la web');

/** Cuenta también los desactivados: su código sigue en el servidor. `dudosos`: los que esta vez no se sabe; su aviso no se toca. */
export async function mirarPlugins(salud: Salud, consulta: Consulta, pausa = 300, signal?: AbortSignal): Promise<{ fallos: FindingInput[]; dudosos: Set<string> }> {
  const fallos: FindingInput[] = [];
  const dudosos = new Set<string>();
  let mudas = 0;
  for (const [i, p] of (salud.plugins ?? []).entries()) {
    const nombre = nombreDe(p.archivo);
    if (!nombre || nombre === 'kijutech-connector') continue;
    const k = clave(p.archivo!);
    // Si la fuente está caída no se insiste con los demás.
    const r = i >= 80 || mudas >= 3 || signal?.aborted ? null : await consulta(nombre).then((x) => ((mudas = 0), x), () => (mudas++, null));
    if (r === null) { dudosos.add(k); continue; }
    if (!partes(p.version)) { dudosos.add(k); continue; }
    const f = fallosDe(p.version, r);
    if (pausa) await new Promise((s) => setTimeout(s, pausa));
    if (!f) continue;
    fallos.push({
      kind: CON_FALLO, dedupeKey: k, url: null, severity: f.gravedad, value: f.cuantos,
      evidence: { archivo: p.archivo, nombre: p.nombre, tiene: p.version, hay: p.disponible ?? null, arregla: f.arregla, apagado: p.activo === false, fuente: `https://www.wpvulnerability.net/plugin/${nombre}/`, detalle: `Lleva la ${p.version}${f.arregla ? ` y se arregla en la ${f.arregla}` : ''}. ${dice(f.gravedad)}${p.activo === false ? '. Está desactivado: si no se usa, bórralo' : ''}` }
    });
  }
  return { fallos, dudosos };
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);
/** Lo que contesta la fuente. Null si no se entiende o si no conoce el plugin. */
export function leerFuente(x: unknown): Rango[] | null {
  const d = (x as { error?: unknown; data?: { name?: unknown; vulnerability?: unknown } | null } | null);
  if (!d || d.error || !d.data || !texto(d.data.name)) return null;
  if (d.data.vulnerability === null) return [];
  if (!Array.isArray(d.data.vulnerability)) return null;
  return d.data.vulnerability.flatMap((v: { operator?: Record<string, unknown> | null; impact?: { cvss?: Record<string, unknown> } | unknown[] | null }) => {
    const o = v?.operator;
    if (!o) return [];
    const c = (Array.isArray(v.impact) ? null : v.impact?.cvss) ?? {};
    const nota = Number.parseFloat(texto(c.score) ?? '');
    const letra = (y: unknown) => texto(y)?.toLowerCase()[0] ?? null;
    return [{ desde: texto(o.min_version), desdeOp: texto(o.min_operator), hasta: texto(o.max_version), hastaOp: texto(o.max_operator), nota: nota > 0 ? nota : null, cuenta: letra(c.pr) === null ? null : letra(c.pr) !== 'n', pica: letra(c.ui) === null ? null : letra(c.ui) !== 'n' }];
  });
}

const DIA = 86_400_000;
const guardado = new Map<string, { hasta: number; rangos: Rango[] }>();
/** La misma respuesta vale para todas las webs durante un día. Lo que falla no se guarda. */
export const consultarFuente: Consulta = async (nombre) => {
  const ya = guardado.get(nombre);
  if (ya && ya.hasta > Date.now()) return ya.rangos;
  const r = await publicFetch(`https://www.wpvulnerability.net/plugin/${encodeURIComponent(nombre)}/`, { signal: AbortSignal.timeout(12_000), headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`La fuente de fallos ha contestado ${r.status}.`);
  const rangos = leerFuente(await r.json());
  if (!rangos) return null;
  if (guardado.size > 1000) guardado.clear();
  guardado.set(nombre, { hasta: Date.now() + DIA, rangos });
  return rangos;
};
