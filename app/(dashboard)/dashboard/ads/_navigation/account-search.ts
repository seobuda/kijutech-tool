import type { NavAccount } from './types'

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function compactNumber(value: string): string {
  return value.replace(/[\s\-\u2010-\u2015]/g, '')
}

/** Filtra solo entre las cuentas recibidas: el proveedor decide cuáles están autorizadas. */
export function filterNavigationAccounts(
  accounts: readonly NavAccount[],
  query: string,
): readonly NavAccount[] {
  const text = normalizeText(query)
  if (!text) return accounts

  const compact = compactNumber(text)
  const number = /^\d+$/.test(compact) ? compact : null

  return accounts.filter(
    (account) =>
      normalizeText(account.name).includes(text) ||
      (number !== null && compactNumber(account.customerIdLabel).includes(number)),
  )
}
