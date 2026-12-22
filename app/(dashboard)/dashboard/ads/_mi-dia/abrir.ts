// Google Ads v2 · a dónde lleva «Abrir…» en una tarea: la página caída si se conoce su dirección segura; si no, Google Ads.
import { adsDeepLink } from '@/lib/ads/links';
import type { Direccion } from '@/lib/ads/tarea-contexto';
import type { Tarea } from '@/lib/ads/tareas-v2';

export type AbrirTarea = { href: string; texto: string; /** Número que hay que comprobar arriba en Google Ads. */ comprobar: string | null };

export function abrirDe(t: Pick<Tarea, 'avisoIds' | 'accountId' | 'simulada'>, direcciones: Record<string, Direccion>, customerId: string | null | undefined): AbrirTarea | null {
  const d = t.avisoIds.map((id) => direcciones[id]).find(Boolean);
  if (d) return { href: d.url, texto: `Abrir ${new URL(d.url).hostname.replace(/^www\./, '')}`, comprobar: null };
  // Una cuenta simulada no existe en Google Ads, y una tarea de varias cuentas no tiene un único número que comprobar.
  if (!t.accountId || t.simulada || !customerId) return null;
  const l = adsDeepLink({ customerId });
  return { href: l.url, texto: l.label, comprobar: l.deep ? null : l.checkAccount };
}
