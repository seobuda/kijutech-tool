import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  accountSwitchTarget, buildNavigationState, resolveNavigation, visibleNavigation,
} from '@/app/(dashboard)/dashboard/ads/_navigation/state'
import type {
  LegacyResolution, NavPermissions, NavigationStateInput,
} from '@/app/(dashboard)/dashboard/ads/_navigation/types'

const B = '/dashboard/ads'
const admin: NavPermissions = { status: 'ready', canView: true, isAdmin: true }
const junior: NavPermissions = { ...admin, isAdmin: false }
const at = (path: string, search = '') => resolveNavigation({ pathname: B + path, search })
const count = (mode: 'global' | 'account', p: NavPermissions) =>
  visibleNavigation(mode, p).flatMap((g) => g.items).length
const input = (path: string, permissions: NavPermissions): NavigationStateInput => ({
  location: { pathname: B + path, search: '' },
  permissions,
  account: { status: 'loading' },
  badges: {
    todayTasks: { status: 'ready', value: 0 },
    accounts: { status: 'loading' },
    pendingChanges: { status: 'error' },
  },
})

describe('navegación ADS v2 con destinos reales', () => {
  it('filtra por rol', () => {
    expect([count('global', admin), count('global', junior)]).toEqual([9, 6])
    expect([count('account', admin), count('account', junior)]).toEqual([11, 9])
    expect(visibleNavigation('global', junior)).toHaveLength(3)
    expect(buildNavigationState(input('/equipo', junior)).resolution.activeId).toBeNull()
    expect(buildNavigationState(input('/equipo', admin)).resolution.activeId).toBe('equipo')
  })

  it.each<NavPermissions>([
    { ...admin, status: 'loading' }, { ...admin, status: 'error' }, { ...admin, canView: false },
  ])('sin permiso confirmado no hay menú: %o', (p) => {
    const state = buildNavigationState(input('', p))
    expect(state.groups).toEqual([])
    expect(state.resolution.activeId).toBeNull()
  })

  it('distingue búsquedas y no toma /cuentas como id', () => {
    expect(at('/busquedas')).toMatchObject({ mode: 'global', activeId: 'busquedas-global' })
    expect(at('/cuentas/a1/busquedas')).toMatchObject({
      mode: 'account', accountId: 'a1', activeId: 'busquedas-cuenta',
    })
    expect(at('/cuentas/')).toMatchObject({ mode: 'global', activeId: 'cuentas' })
  })

  it('admite Unicode codificado como identificador', () => {
    expect(at(`/cuentas/${encodeURIComponent('ñandú-東京')}/tareas`)).toMatchObject({
      mode: 'account', accountId: 'ñandú-東京', activeId: 'tareas',
    })
  })

  it.each([
    '/nada', '/cuentas/%E0%A4%A/tareas', '/cuentas/a%2Fb/tareas', '/cuentas/a%5Cb/tareas',
    '/cuentas/a%20b/tareas', '/cuentas/a%3Fb/tareas', '/cuentas/a%23b/tareas',
    '/cuentas/%2E%2E/tareas',
  ])('desconocida global: %s', (path) => {
    expect(at(path)).toMatchObject({ status: 'unknown', mode: 'global', activeId: null })
  })

  it.each(['constructor', 'tareas/t9'])('desconocida en cuenta: %s', (section) => {
    expect(at(`/cuentas/a1/${section}`)).toMatchObject({
      status: 'unknown', mode: 'account', accountId: 'a1', activeId: null,
    })
  })

  it('mes?vista=informe gana a la ruta canónica mes', () => {
    expect(at('/cuentas/a1/mes', '?vista=informe&mes=2026-11-01')).toMatchObject({
      status: 'legacy', mode: 'account', accountId: 'a1', activeId: 'informe',
      context: { month: '2026-11-01' },
    })
  })

  it('conserva el periodo pedido sin inventar p', () => {
    expect(at('/cambios').context.requestedPeriod).toBeUndefined()
    expect(at('/cambios', '?p=30').context.requestedPeriod).toEqual({ p: '30' })
    expect(at('/cambios', '?comparar=0').context.requestedPeriod).toEqual({ comparar: '0' })
    expect(at('/cambios', '?mio=1').context.mine).toBe(true)
  })

  it('descarta parámetros inválidos', () => {
    expect(at('/cambios', '?p=30d').context.requestedPeriod).toBeUndefined()
    expect(at('/cambios', '?desde=ayer').context.requestedPeriod).toBeUndefined()
    expect(at('/cambios', '?p=30d&comparar=0').context.requestedPeriod).toEqual({ comparar: '0' })
    expect(at('/cambios', '?mio=si').context.mine).not.toBe(true)
  })

  it.each(['2026-13-01', '2026-00-01', '2026-11-02', '2026-11', 'noviembre'])('mes inválido: %s', (mes) => {
    expect(at('/cambios', `?mes=${mes}`).context.month).toBeUndefined()
  })

  it.each(['2026-11-01'])('mes válido sin alterar: %s', (mes) => {
    expect(at('/cambios', `?mes=${mes}`).context.month).toBe(mes)
  })

  it('cambia de cuenta sin arrastrar filtros', () => {
    const current = at('/cuentas/a1/campanas', '?campana=77&p=30&comparar=0')
    expect(accountSwitchTarget(current, 'ñ2')).toEqual({
      scope: 'account', id: 'campanas', accountId: 'ñ2',
    })
    expect(current.context).toEqual({ requestedPeriod: { p: '30', comparar: '0' } })
    for (const bad of ['', '.', '..', 'b 2', 'b/2', 'b\\2', 'b?2', 'b#2']) {
      expect(accountSwitchTarget(current, bad)).toBeNull()
    }
    expect(accountSwitchTarget(at('/cuentas'), 'b2')).toBeNull()
  })

  it('conserva cuenta y contadores tal cual', () => {
    const i = input('', admin)
    const state = buildNavigationState(i)
    expect(state.badges).toBe(i.badges)
    expect(state.account).toBe(i.account)
  })
})

describe('redacción de destinos admin (resolveLegacy simulado)', () => {
  const DEST = '@/app/(dashboard)/dashboard/ads/_navigation/destinations'
  afterEach(() => {
    vi.doUnmock(DEST)
    vi.resetModules()
  })

  const juniorResolution = async (result: LegacyResolution) => {
    vi.resetModules()
    vi.doMock(DEST, () => ({ resolveLegacy: () => result, navigationContext: () => ({}) }))
    const state = await import('@/app/(dashboard)/dashboard/ads/_navigation/state')
    return state.buildNavigationState(input('/cuentas/a1', junior)).resolution
  }

  it('mapped a sección admin', async () => {
    const resolution = await juniorResolution({
      status: 'mapped', target: { scope: 'account', id: 'tecnicas', accountId: 'a1' },
      context: {}, preservedSearch: '', requirements: [],
    })
    expect(resolution.activeId).toBeNull()
    expect(resolution.legacy).toBeUndefined()
  })

  it('needs-adapter filtra candidatos', async () => {
    const informe = { scope: 'account', id: 'informe', accountId: 'a1' } as const
    const resolution = await juniorResolution({
      status: 'needs-adapter', reason: 'x', preservedSearch: '',
      candidates: [informe, { ...informe, id: 'tecnicas' }],
    })
    expect(resolution).toMatchObject({ status: 'needs-adapter', mode: 'account', activeId: null })
    expect(resolution.legacy).toMatchObject({ candidates: [informe] })
  })
})
