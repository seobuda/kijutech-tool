import { describe, expect, it } from 'vitest'
import { filterNavigationAccounts } from '../app/(dashboard)/dashboard/ads/_navigation/account-search'
import type { NavAccount } from '../app/(dashboard)/dashboard/ads/_navigation/types'

function account(id: string, name: string, customerIdLabel: string, simulated = false): NavAccount {
  return { id, name, customerIdLabel, accountType: null, simulated, tracked: true }
}

const accounts: readonly NavAccount[] = Object.freeze([
  Object.freeze(account('a', 'Clínica Ávila Norte', '111-222-3333')),
  Object.freeze(account('b', 'Muebles 24', '444-555-6666')),
  Object.freeze(account('c', 'Caso de práctica', '777-888-9999', true)),
])
const ids = (query: string) => filterNavigationAccounts(accounts, query).map(({ id }) => id)

describe('filterNavigationAccounts', () => {
  it('ignora tildes, mayúsculas y espacios laterales', () => {
    expect(ids('  CLINICA avila ')).toEqual(['a'])
    expect(ids('clínica ávila norte')).toEqual(['a'])
    expect(ids('PRÁCTICA')).toEqual(['c'])
  })

  it('encuentra el número con y sin guiones, completo o parcial', () => {
    for (const query of ['444-555-6666', '4445556666', '444 555 6666', '5556']) {
      expect(ids(query)).toEqual(['b'])
    }
  })

  it('busca cifras también en el nombre', () => {
    expect(ids('24')).toEqual(['b'])
  })

  it('devuelve todas, en orden y sin excluir simuladas, si no hay búsqueda', () => {
    expect(ids('')).toEqual(['a', 'b', 'c'])
    expect(ids('   ')).toEqual(['a', 'b', 'c'])
  })

  it('no trata un guion suelto como un número que coincide con todo', () => {
    expect(ids('-')).toEqual([])
  })

  it('no modifica la entrada', () => {
    const before = structuredClone(accounts)
    filterNavigationAccounts(accounts, 'muebles')
    expect(accounts).toEqual(before)
  })

  it('solo devuelve cuentas recibidas, sin copiarlas ni crear otras', () => {
    for (const result of filterNavigationAccounts(accounts, 'a')) {
      expect(accounts).toContain(result)
    }
    expect(ids('cuenta no autorizada')).toEqual([])
    expect(filterNavigationAccounts([], '111-222-3333')).toEqual([])
  })
})
