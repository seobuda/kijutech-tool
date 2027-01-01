import 'server-only';

// ¿Ese dominio recibe correo? Solo se dice que no con una respuesta definitiva y repetida; si la consulta falla, no se sabe.
import { promises as dns } from 'node:dns';

export type Dns = { resolveMx: (d: string) => Promise<{ exchange: string }[]>; resolve4: (d: string) => Promise<string[]>; resolve6: (d: string) => Promise<string[]> };
const NO_HAY = new Set(['ENOTFOUND', 'ENODATA']);
const mirar = async <T>(f: Promise<T[]>): Promise<T[] | null> => f.catch((e: { code?: string }) => (NO_HAY.has(String(e?.code)) ? [] : null));

async function una(d: string, r: Dns): Promise<boolean | null> {
  const mx = await mirar(r.resolveMx(d));
  if (mx === null) return null;
  // Un MX vacío dice a propósito que ese dominio no quiere correo.
  if (mx.length) return mx.some((x) => x.exchange && x.exchange !== '.');
  const [a, b] = await Promise.all([mirar(r.resolve4(d)), mirar(r.resolve6(d))]);
  if (a?.length || b?.length) return true;
  return a === null || b === null ? null : false;
}

export async function recibe(dominio: string, r: Dns = dns, pausa = 3000): Promise<boolean | null> {
  const x = await una(dominio, r);
  if (x !== false) return x;
  await new Promise((s) => setTimeout(s, pausa));
  return una(dominio, r);
}
