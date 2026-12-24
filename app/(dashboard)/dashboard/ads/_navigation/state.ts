import { ACCOUNT_NAV_GROUPS, GLOBAL_NAV_GROUPS } from './catalog'
import { navigationContext, resolveLegacy } from './destinations'
import type {
  AccountNavId, GlobalNavId, LegacyResolution, NavGroupDefinition, NavId,
  NavLocation, NavPermissions, NavTarget, NavigationResolution,
  NavigationState, NavigationStateInput,
} from './types'

const BASE = '/dashboard/ads'
const ACCOUNT_PREFIX = `${BASE}/cuentas/`

// Map y no objeto: un segmento como "constructor" no debe resolver nada.
const GLOBAL_ROUTES = new Map<string, GlobalNavId>([
  [BASE, 'dia'],
  [`${BASE}/cambios`, 'cambios'],
  [`${BASE}/cuentas`, 'cuentas'],
  [`${BASE}/busquedas`, 'busquedas-global'],
  [`${BASE}/medicion`, 'medicion'],
  [`${BASE}/practicar`, 'practicar'],
  [`${BASE}/equipo`, 'equipo'],
  [`${BASE}/alta`, 'alta'],
  [`${BASE}/ajustes`, 'ajustes'],
])

const ACCOUNT_SECTIONS = new Map<string, AccountNavId>([
  ['tareas', 'tareas'],
  ['porque', 'porque'],
  ['campanas', 'campanas'],
  ['busquedas', 'busquedas-cuenta'],
  ['mes', 'mes'],
  ['informe', 'informe'],
  ['revision', 'revision'],
  ['objetivo', 'objetivo'],
  ['tecnicas', 'tecnicas'],
  ['integraciones', 'integraciones'],
])
const ACCOUNT_IDS = new Set<string>(['resumen', ...Array.from(ACCOUNT_SECTIONS.values())])

type Mode = NavigationResolution['mode']
type Place = Pick<NavigationResolution, 'mode' | 'accountId' | 'activeId'>

function isAccountNavId(id: NavId | null): id is AccountNavId {
  return id !== null && ACCOUNT_IDS.has(id)
}

/** Mismo criterio que destinations.ts. */
function isValidAccountId(id: string): boolean {
  return id !== '' && id !== '.' && id !== '..' && !/[\s/\\?#]/.test(id)
}

function decodeAccountId(segment: string): string | null {
  try {
    const id = decodeURIComponent(segment)
    return isValidAccountId(id) ? id : null
  } catch {
    return null
  }
}

function placeFromPath(pathname: string): Place {
  const path = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  const globalId = GLOBAL_ROUTES.get(path)
  if (globalId) return { mode: 'global', activeId: globalId }
  if (!path.startsWith(ACCOUNT_PREFIX)) return { mode: 'global', activeId: null }

  const [rawId = '', ...sections] = path.slice(ACCOUNT_PREFIX.length).split('/')
  const accountId = decodeAccountId(rawId)
  if (accountId === null) return { mode: 'global', activeId: null }

  let activeId: AccountNavId | null = null
  if (sections.length === 0) activeId = 'resumen'
  else if (sections.length === 1) activeId = ACCOUNT_SECTIONS.get(sections[0] ?? '') ?? null
  return { mode: 'account', accountId, activeId }
}

/** Modo de una ruta ambigua: manda el path; si no, la única cuenta candidata. */
function placeForCandidates(pathname: string, candidates: readonly NavTarget[]): Place {
  const place = placeFromPath(pathname)
  if (place.mode === 'account') return { ...place, activeId: null }
  const first = candidates[0]
  if (first?.scope === 'account' && isValidAccountId(first.accountId)) {
    const { accountId } = first
    if (candidates.every((c) => c.scope === 'account' && c.accountId === accountId)) {
      return { mode: 'account', accountId, activeId: null }
    }
  }
  return { mode: 'global', activeId: null }
}

export function resolveNavigation(location: NavLocation): NavigationResolution {
  // Legacy primero: comparte pathname con rutas canónicas y difiere en la query.
  const legacy = resolveLegacy(location)
  if (legacy.status === 'mapped') {
    const { target, context } = legacy
    return {
      status: 'legacy',
      mode: target.scope,
      ...(target.scope === 'account' ? { accountId: target.accountId } : {}),
      activeId: target.id,
      context,
      legacy,
    }
  }
  const context = navigationContext(location.search)
  if (legacy.status === 'needs-adapter') {
    return {
      status: 'needs-adapter',
      ...placeForCandidates(location.pathname, legacy.candidates),
      context,
      legacy,
    }
  }
  const place = placeFromPath(location.pathname)
  return { status: place.activeId ? 'canonical' : 'unknown', ...place, context }
}

export function visibleNavigation(
  mode: Mode,
  permissions: NavPermissions,
): readonly NavGroupDefinition[] {
  if (permissions.status !== 'ready' || !permissions.canView) return []
  const groups: readonly NavGroupDefinition[] =
    mode === 'account' ? ACCOUNT_NAV_GROUPS : GLOBAL_NAV_GROUPS
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((i) => i.permission === 'view' || permissions.isAdmin),
    }))
    .filter((group) => group.items.length > 0)
}

function canSee(mode: Mode, id: NavId, permissions: NavPermissions): boolean {
  return visibleNavigation(mode, permissions).some((g) => g.items.some((i) => i.id === id))
}

/** Quita de la resolución todo destino que el rol no puede ver. */
function redact(res: NavigationResolution, permissions: NavPermissions): NavigationResolution {
  const { status, mode, accountId, context } = res
  const activeId = res.activeId && canSee(mode, res.activeId, permissions) ? res.activeId : null
  let legacy: LegacyResolution | undefined = res.legacy
  if (legacy?.status === 'mapped' && activeId === null) legacy = undefined
  if (legacy?.status === 'needs-adapter') {
    const candidates = legacy.candidates.filter((c) => canSee(c.scope, c.id, permissions))
    legacy = { ...legacy, candidates }
  }
  return {
    status,
    mode,
    activeId,
    context,
    ...(accountId ? { accountId } : {}),
    ...(legacy ? { legacy } : {}),
  }
}

/** Una cuenta simulada no tiene integraciones: su página responde «no encontrada». */
export const hasSection = (id: NavId, account: { simulated: boolean }): boolean => id !== 'integraciones' || !account.simulated

export function buildNavigationState(input: NavigationStateInput): NavigationState {
  const resolution = redact(resolveNavigation(input.location), input.permissions)
  const { account } = input
  const groups = visibleNavigation(resolution.mode, input.permissions)
  return {
    resolution,
    groups: account.status === 'ready' ? groups.map((g) => ({ ...g, items: g.items.filter((i) => hasSection(i.id, account.value)) })).filter((g) => g.items.length > 0) : groups,
    account: input.account,
    badges: input.badges,
  }
}

/** Solo la sección: el periodo sigue en current.context y las entidades se descartan. */
export function accountSwitchTarget(
  current: NavigationResolution,
  nextAccountId: string,
): NavTarget | null {
  if (current.mode !== 'account' || !isAccountNavId(current.activeId)) return null
  if (!isValidAccountId(nextAccountId)) return null
  return { scope: 'account', id: current.activeId, accountId: nextAccountId }
}

const PARENTS: readonly (readonly [prefix: RegExp, id: NavId])[] = [
  [/^\/dashboard\/ads\/hallazgos(\/|$)/, 'dia'],
  [/^\/dashboard\/ads\/cartera(\/|$)/, 'cuentas'],
  [/^\/dashboard\/ads\/leads(\/|$)/, 'medicion'],
  [/^\/dashboard\/ads\/aprendizaje(\/|$)/, 'equipo'],
  [/^\/dashboard\/ads\/ajustes(\/|$)/, 'ajustes'],
  [/^\/dashboard\/ads\/cuentas\/[^/]+\/optimizacion(\/|$)/, 'tareas'],
  [/^\/dashboard\/ads\/cuentas\/[^/]+\/planificacion(\/|$)/, 'tecnicas'],
]

/** Entrada que se ilumina: la propia o, en pantallas hijas y rutas antiguas sin destino único, la de la que cuelgan. */
export function litEntry(state: NavigationState, pathname: string): NavId | null {
  if (state.resolution.activeId) return state.resolution.activeId
  const parent = PARENTS.find(([re]) => re.test(pathname))?.[1]
  return parent && state.groups.some((g) => g.items.some((i) => i.id === parent)) ? parent : null
}
