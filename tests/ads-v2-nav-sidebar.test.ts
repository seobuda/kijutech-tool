import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AdsSidebar, type AdsSidebarProps } from '@/app/(dashboard)/dashboard/ads/_navigation/sidebar'
import { ACCOUNT_NAV_GROUPS, GLOBAL_NAV_GROUPS } from '@/app/(dashboard)/dashboard/ads/_navigation/catalog'
import { buildNavigationState } from '@/app/(dashboard)/dashboard/ads/_navigation/state'
import type {
  NavAccount, NavId, NavigationStateInput,
} from '@/app/(dashboard)/dashboard/ads/_navigation/types'

const RUTA_GLOBAL = '/dashboard/ads'
const RUTA_CUENTA = '/dashboard/ads/cuentas/acc-1'

const hrefs = Object.fromEntries(
  [...GLOBAL_NAV_GROUPS, ...ACCOUNT_NAV_GROUPS].flatMap((g) =>
    g.items.map((i) => [i.id, `/destino/${i.id}`]),
  ),
) as Record<NavId, string>

const cuenta: NavAccount = {
  id: 'acc-1', name: 'Cuenta de prueba', customerIdLabel: '000-000-0000',
  accountType: 'tienda', simulated: false,
}

function estado(mode: 'global' | 'account', input: Partial<NavigationStateInput> = {}, isAdmin = false) {
  const state = buildNavigationState({
    location: { pathname: mode === 'global' ? RUTA_GLOBAL : RUTA_CUENTA, search: '' },
    permissions: { status: 'ready', canView: true, isAdmin },
    account: mode === 'global' ? { status: 'unavailable' } : { status: 'ready', value: cuenta },
    badges: {},
    ...input,
  })
  expect(state.resolution.mode).toBe(mode)
  return state
}

function render(state: AdsSidebarProps['state'], extra: Partial<AdsSidebarProps> = {}) {
  const html = renderToStaticMarkup(React.createElement(AdsSidebar, {
    state, hrefs,
    accountCount: { status: 'ready', value: 7 },
    dataDay: { status: 'ready', value: 'datos hasta el 5 feb · descarga: hoy 06:34' },
    onHelp: vi.fn(), onAskAi: vi.fn(), onChangeAccount: vi.fn(), onRetry: vi.fn(),
    ...extra,
  }))
  return { html, text: html.replace(/<[^>]+>/g, '|') }
}

describe('AdsSidebar', () => {
  it('muestra Responsable solo a quien tiene ese rol', () => {
    const junior = render(estado('global')).text
    expect(junior).toContain('Mi día')
    expect(junior).not.toContain('Equipo y avisos')
    expect(junior).not.toContain('Preguntar a la IA')
    expect(render(estado('global', {}, true)).text).toContain('Equipo y avisos')
    expect(render(estado('account')).text).not.toContain('Técnicas y ensayos')
    expect(render(estado('account', {}, true)).text).toContain('Técnicas y ensayos')
  })

  it('solo da cifras de cabecera cuando están listas', () => {
    expect(render(estado('global')).text).toContain('7 cuentas · datos hasta el 5 feb · descarga: hoy 06:34')
    const { text } = render(estado('global'), {
      accountCount: { status: 'error' }, dataDay: { status: 'loading' },
    })
    expect(text).toContain('Cuentas por comprobar · cargando fecha…')
    expect(text).not.toContain('datos hasta')
    expect(text).toContain('Reintentar')
  })

  it('muestra nombre largo completo, simulada y tipo pendiente sin inferirlo', () => {
    const name = 'Compañía Internacional de Suministros Industriales y Reparaciones del Mediterráneo'
    const { text } = render(estado('account', {
      account: { status: 'ready', value: { ...cuenta, name, accountType: null, simulated: true } },
    }))
    expect(text).toContain(`|${name}|`)
    expect(text).toContain(`Preguntar a la IA sobre ${name}`)
    expect(text).toContain('Simulada')
    expect(text).toContain('Tipo pendiente')
    expect(text).toContain('Por qué cambian los resultados')
    expect(render(estado('account')).text).not.toContain('Simulada')
  })

  it.each([
    ['loading', 'Cargando cuenta…'],
    ['error', 'Reintentar'],
    ['unavailable', 'Sin cuenta disponible'],
  ] as const)('no inventa identidad en %s', (status, esperado) => {
    const { text } = render(estado('account', { account: { status } }))
    expect(text).toContain(esperado)
    expect(text).not.toContain('Tienda online')
    expect(text).not.toContain('Preguntar a la IA')
  })

  it('distingue cero, desconocido y aviso', () => {
    const cero = render(estado('account', {
      badges: { accountTasks: { status: 'ready', value: 0 }, missingGoal: { status: 'ready', value: true } },
    })).text
    expect(cero).toContain('0 tareas abiertas')
    expect(cero).not.toContain('Tareas abiertas: 0')
    expect(cero).toContain('|!|')
    expect(cero).toContain('Sin objetivo pactado')
    const desconocido = render(estado('account', {
      badges: { accountTasks: { status: 'error' }, missingGoal: { status: 'loading' } },
    })).text
    expect(desconocido).toContain('Por comprobar')
    expect(desconocido).not.toContain('0 tareas')
    expect(desconocido).not.toContain('|!|')
  })

  it('marca una única entrada activa', () => {
    const base = estado('account')
    const { html } = render({ ...base, resolution: { ...base.resolution, activeId: 'tareas' } })
    const activos = html.match(/<a\b[^>]*aria-current="page"[^>]*>/g) ?? []
    expect(activos).toHaveLength(1)
    expect(activos[0]).toContain('href="/destino/tareas"')
    expect(html).toContain('href="/destino/cuentas"')
  })
})
