// Barra de la cuenta, sus pestañas y la línea de las pantallas generales. Google Ads no tiene menú lateral ni tema propios:
// sus secciones van en la columna global (regla de Enric, 24 dic 2026).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountBar } from '@/app/(dashboard)/dashboard/ads/_navigation/account-bar'
import { AccountTabs } from '@/app/(dashboard)/dashboard/ads/_navigation/account-tabs'
import { DataLine } from '@/app/(dashboard)/dashboard/ads/_navigation/data-line'
import { AdsNavShell } from '@/app/(dashboard)/dashboard/ads/_navigation/nav-shell'
import { buildNavigationState } from '@/app/(dashboard)/dashboard/ads/_navigation/state'
import type { NavAccount, NavDatum, NavId, NavigationStateInput } from '@/app/(dashboard)/dashboard/ads/_navigation/types'

const nav = vi.hoisted(() => ({ path: '', search: '', keys: [] as unknown[], swr: {} as Record<string, unknown> }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.path,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('swr', () => ({
  default: (key: unknown) => {
    nav.keys.push(key)
    return nav.swr
  },
  useSWRConfig: () => ({ mutate: vi.fn() }),
}))

const ID = '00000000-0000-4000-8000-000000000001'
const ROOT = `/dashboard/ads/cuentas/${ID}`
const cuenta: NavAccount = { id: ID, name: 'Cuenta de prueba', customerIdLabel: '000-000-0000', accountType: 'tienda', simulated: false, tracked: true }

const texto = (html: string) => html.replace(/<[^>]+>/g, '|')
const enlaces = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, body]) => ({
    href: (attrs.match(/href="([^"]*)"/)?.[1] ?? '').replaceAll('&amp;', '&'),
    current: attrs.match(/aria-current="([^"]*)"/)?.[1] ?? null,
    label: body.replace(/<span[\s\S]*$/, '').replace(/<[^>]+>/g, '').trim(),
  }))

function shell(path: string, { search = '', isAdmin = true, accounts = [cuenta] as readonly NavAccount[] | null, swr = {} as Record<string, unknown> } = {}) {
  Object.assign(nav, { path, search, swr, keys: [] })
  const html = renderToStaticMarkup(React.createElement(AdsNavShell, { accounts, isAdmin, children: React.createElement('h1', null, 'Página') }))
  return { html, text: texto(html), tabs: enlaces(html.match(/<nav\b[\s\S]*<\/nav>/)?.[0] ?? '') }
}
function barra(account: NavDatum<NavAccount>) {
  const html = renderToStaticMarkup(React.createElement(AccountBar, { account, onAskAi: vi.fn(), onChangeAccount: vi.fn(), onRetry: vi.fn(), help: 'Preguntar a mi responsable' }))
  return { html, text: texto(html) }
}
function pestanas(badges: NavigationStateInput['badges']) {
  const state = buildNavigationState({ location: { pathname: ROOT, search: '' }, permissions: { status: 'ready', canView: true, isAdmin: true }, account: { status: 'ready', value: cuenta }, badges })
  return texto(renderToStaticMarkup(React.createElement(AccountTabs, { state, pathname: ROOT, hrefFor: (id: NavId) => `/destino/${id}` })))
}

beforeEach(() => Object.assign(nav, { path: '', search: '', swr: {}, keys: [] }))

describe('Google Ads · una cuenta sin seguimiento', () => {
  it('la barra la identifica igual: nombre, número y «Simulada»', () => {
    const { text } = shell(`${ROOT}/objetivo`, { accounts: [{ ...cuenta, tracked: false, simulated: true }] })
    for (const t of [cuenta.name, cuenta.customerIdLabel, 'Simulada']) expect(text).toContain(t)
    expect(text).not.toContain('Sin cuenta disponible')
  })
})

describe('Google Ads · pestañas de una cuenta', () => {
  const VISTA = ['Resumen', 'Qué hacer', 'Por qué cambia', 'Campañas', 'Búsquedas', 'Mes', 'Informe', 'Revisión', 'Objetivo']

  it('once para quien administra y nueve para el resto, en orden y con dos separadores o uno', () => {
    const admin = shell(ROOT)
    expect(admin.tabs.map((t) => t.label)).toEqual([...VISTA, 'Técnicas y ensayos', 'Integraciones'])
    expect(admin.html.match(/w-px/g)).toHaveLength(2)
    const equipo = shell(ROOT, { isAdmin: false })
    expect(equipo.tabs.map((t) => t.label)).toEqual(VISTA)
    expect(equipo.html.match(/w-px/g)).toHaveLength(1)
  })

  it('una cuenta simulada no enseña Integraciones, que ahí no existe', () => {
    expect(shell(ROOT, { accounts: [{ ...cuenta, simulated: true }] }).tabs.map((t) => t.label)).toEqual([...VISTA, 'Técnicas y ensayos'])
  })

  it('los enlaces conservan el periodo y el mes solo donde se usan', () => {
    const { tabs } = shell(`${ROOT}/campanas`, { search: 'p=7&mes=2026-11-01&campana=77' })
    const href = Object.fromEntries(tabs.map((t) => [t.label, t.href]))
    for (const [label, seg] of [['Resumen', ''], ['Qué hacer', '/tareas'], ['Por qué cambia', '/porque'], ['Campañas', '/campanas']]) {
      const url = new URL(href[label], 'http://x')
      expect(url.pathname, label).toBe(ROOT + seg)
      expect(url.searchParams.get('p'), label).toBe('7')
      expect(url.searchParams.has('campana'), label).toBe(false)
    }
    expect(href.Mes).toBe(`${ROOT}/mes?mes=2026-11-01`)
    expect(href.Informe).toBe(`${ROOT}/informe?mes=2026-11-01`)
    expect(href['Búsquedas']).toBe(`${ROOT}/busquedas`)
  })

  it.each([
    ['', '', 'Resumen', 'page'],
    ['/tareas', '', 'Qué hacer', 'page'],
    ['/mes', '', 'Mes', 'page'],
    ['/mes', 'vista=informe', 'Informe', 'true'],
    ['/rendimiento', '', 'Campañas', 'true'],
    ['/optimizacion', '', 'Qué hacer', 'true'],
    ['/planificacion', '', 'Técnicas y ensayos', 'true'],
  ])('%s?%s marca una sola pestaña: %s (%s)', (seg, search, label, current) => {
    const marcadas = shell(ROOT + seg, { search }).tabs.filter((t) => t.current)
    expect(marcadas.map((t) => [t.label, t.current])).toEqual([[label, current]])
  })

  it('distingue cero, desconocido y aviso', () => {
    const cero = pestanas({ accountTasks: { status: 'ready', value: 0 }, overdueReview: { status: 'ready', value: false }, missingGoal: { status: 'ready', value: true } })
    expect(cero).not.toContain('Tareas abiertas')
    expect(cero).not.toContain('—')
    expect(cero).not.toContain('Revisión vencida')
    expect(cero).toContain('Sin objetivo pactado')
    const lleno = pestanas({ accountTasks: { status: 'ready', value: 3 }, overdueReview: { status: 'ready', value: true } })
    expect(lleno).toContain('Tareas abiertas: 3')
    expect(lleno).toContain('Revisión vencida')
    const desconocido = pestanas({ accountTasks: { status: 'error' } })
    expect(desconocido).toContain('|—|')
    expect(desconocido).toContain('contador por comprobar')
    expect(desconocido).not.toContain('Tareas abiertas')
  })

  it('un contador que falla no se enseña como cero', () => {
    expect(shell(ROOT, { swr: { error: new Error('x') } }).text).toContain('contador por comprobar')
  })
})

describe('Google Ads · barra de la cuenta', () => {
  it('nombre largo entero y accesible, simulada y tipo pendiente sin inferirlo', () => {
    const name = 'Compañía Internacional de Suministros Industriales y Reparaciones del Mediterráneo'
    const { html, text } = barra({ status: 'ready', value: { ...cuenta, name, accountType: null, simulated: true } })
    expect(text).toContain(`|${name}|`)
    expect(html).toContain(`aria-label="Cambiar de cuenta, actual: ${name}"`)
    expect(html).toContain(`aria-label="Preguntar a la IA sobre ${name}"`)
    expect(text).toContain('Simulada')
    expect(text).toContain('Tipo pendiente')
    const normal = barra({ status: 'ready', value: cuenta })
    expect(normal.text).not.toContain('Simulada')
    expect(normal.text).toContain('Tienda online')
    expect(normal.html).toContain('aria-label="Copiar el número de cuenta 000-000-0000"')
    expect(barra({ status: 'ready', value: { ...cuenta, accountType: 'contactos' } }).text).toContain('Contactos')
  })

  it.each([
    ['loading', 'Cargando cuenta…'],
    ['error', 'Reintentar'],
    ['unavailable', 'Sin cuenta disponible'],
  ] as const)('no inventa identidad en %s', (status, esperado) => {
    const { text } = barra({ status })
    expect(text).toContain(esperado)
    expect(text).not.toContain('Tienda online')
    expect(text).not.toContain('Preguntar a la IA')
    expect(text).toContain('Preguntar a mi responsable')
  })

  it('el marco no toma otra cuenta cuando la lista falla o no la incluye', () => {
    expect(shell(ROOT, { accounts: null }).text).toContain('No se pudo cargar la cuenta')
    const otra = shell(ROOT, { accounts: [{ ...cuenta, id: 'otra', name: 'Otra cuenta' }] }).text
    expect(otra).toContain('Sin cuenta disponible')
    expect(otra).not.toContain('Otra cuenta')
  })
})

describe('Google Ads · pantallas generales y columna única', () => {
  it('una línea con la fecha de los datos y a quién preguntar, sin barra ni pestañas de cuenta', () => {
    const { html, text } = shell('/dashboard/ads', { swr: { data: { datos: { hasta: '2026-12-23', atras: 0, descarga: null } } } })
    expect(text).toContain('Datos hasta el 23 dic')
    expect(text).toContain('Preguntar a mi responsable')
    expect(html).not.toContain('Cuenta actual')
    expect(html).not.toContain('<nav')
  })

  it('la fecha que no se sabe no se inventa', () => {
    const linea = (dataDay: NavDatum<string>) => texto(renderToStaticMarkup(React.createElement(DataLine, { dataDay, onRetry: vi.fn(), help: null })))
    expect(linea({ status: 'loading' })).toContain('Cargando fecha de los datos…')
    expect(linea({ status: 'loading' })).not.toContain('Reintentar')
    expect(linea({ status: 'error' })).toContain('Reintentar')
    expect(linea({ status: 'unavailable' })).toContain('Fecha de los datos por comprobar')
    for (const status of ['loading', 'error', 'unavailable'] as const) expect(linea({ status })).not.toContain('hasta')
  })

  it('comparte la petición de contadores con la columna global y en una cuenta pide los suyos', () => {
    shell('/dashboard/ads/cambios')
    expect(nav.keys).toEqual(['/api/ads/menu'])
    shell(ROOT)
    expect(nav.keys).toEqual([`/api/ads/menu?cuenta=${ID}`])
  })

  it('no existe un segundo menú: ni columna, ni secciones generales repetidas, ni tema propio', () => {
    for (const path of ['/dashboard/ads', ROOT]) {
      const { html, text } = shell(path)
      expect(html).not.toContain('<aside')
      for (const general of ['Mi día', 'Cambios por revisar', 'Medición', 'Equipo y avisos']) expect(text, path).not.toContain(general)
    }
    const dir = join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'ads', '_navigation')
    expect(existsSync(join(dir, 'sidebar.tsx'))).toBe(false)
    for (const file of readdirSync(dir)) {
      expect(file).not.toMatch(/\.css$/)
      expect(readFileSync(join(dir, file), 'utf8'), file).not.toMatch(/<aside|--ads-|#[0-9a-f]{3,8}\b|color-scheme|font-family|\.module\.css/i)
    }
  })
})
