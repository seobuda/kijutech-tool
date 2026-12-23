import 'server-only';
// Google Ads v2 · carga del Objetivo. El acuerdo es el de siempre (`agreementView`); aquí se añade el tipo de cuenta, cuánto
// cuesta ahora cada resultado y su media de 90 días. Quien llama ya comprobó el permiso. Sin llamadas a Google.
import { and, eq, ne } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { adsAccounts } from '@/lib/db/schema';
import { dailyTotalsByAccount } from '@/lib/ads/findings-store';
import type { TipoCuenta } from '@/lib/ads/palabras-tipo';
import { maturePeriod } from '@/lib/ads/periodo';
import { zonedParts } from '@/lib/ads/rules';
import { agreementView, type AgreementView } from '@/lib/ads/revision-views';
import { getAccount } from '@/lib/ads/store';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { provisionales } from '@/lib/ads/objetivo-rapido';

export type ObjetivoDatos = {
  vista: AgreementView; tipo: TipoCuenta;
  /** Fecha de hoy en la zona de la cuenta. */
  hoy: string;
  /** Coste por resultado de los últimos 30 y 90 días maduros; null si no hubo ninguno. */
  ahora: number | null; media90: number | null;
  provisionales: { total: number; incumplen: number } | null;
  /** Cuentas del mismo cliente con otro tipo elegido: comparten el objetivo, que se pacta por cliente. */
  otroTipo: string[];
};

export async function objetivoDatos(tenantId: string, accountId: string, isAdmin: boolean, now = new Date()): Promise<ObjetivoDatos | null> {
  if (!/^[0-9a-f-]{36}$/i.test(accountId)) return null;
  const acc = await getAccount(tenantId, accountId);
  if (!acc) return null;
  const hoy = zonedParts(now, acc.timeZone || 'Europe/Madrid').date;
  const p = maturePeriod({ p: '90' }, hoy).effective;
  const [vista, t, dias, hermanas] = await Promise.all([
    agreementView(tenantId, accountId, isAdmin, now),
    cargaTablero(tenantId),
    p ? dailyTotalsByAccount([acc.id], p.from, p.to, tenantId) : [],
    acc.clientId && acc.accountType
      ? db.select({ nombre: adsAccounts.name, numero: adsAccounts.customerId }).from(adsAccounts).where(and(eq(adsAccounts.tenantId, tenantId), eq(adsAccounts.clientId, acc.clientId), ne(adsAccounts.id, acc.id), ne(adsAccounts.accountType, acc.accountType), eq(adsAccounts.tracked, true)))
      : []
  ]);
  if (!vista) return null;
  const [coste, n] = dias.reduce(([c, k], d) => [c + d.cost, k + d.conversions], [0, 0]);
  const filas = t.portfolio?.rows ?? [];
  return { vista, hoy, tipo: acc.accountType ?? null, ahora: filas.find((r) => r.accountId === accountId)?.cpl30 ?? null, media90: n > 0 ? coste / n : null, provisionales: provisionales(filas), otroTipo: hermanas.map((h) => h.nombre ?? h.numero) };
}
