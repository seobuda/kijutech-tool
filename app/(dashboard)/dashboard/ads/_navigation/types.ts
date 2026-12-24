import type { PeriodQuery } from '@/lib/ads/periodo'

export type GlobalNavId =
  | 'dia' | 'cambios' | 'cuentas' | 'busquedas-global' | 'medicion'
  | 'practicar' | 'equipo' | 'alta' | 'ajustes'
export type AccountNavId =
  | 'resumen' | 'tareas' | 'porque' | 'campanas' | 'busquedas-cuenta' | 'mes'
  | 'informe' | 'revision' | 'objetivo' | 'tecnicas' | 'integraciones'
export type NavId = GlobalNavId | AccountNavId

export type NavTarget =
  | { scope: 'global'; id: GlobalNavId }
  | { scope: 'account'; id: AccountNavId; accountId: string }
export type NavLocation = { pathname: string; search: string; hash?: string }
export type NavPermissions = {
  status: 'loading' | 'ready' | 'error'
  canView: boolean
  isAdmin: boolean
}
export type NavAccount = {
  id: string
  name: string
  customerIdLabel: string
  accountType: 'contactos' | 'tienda' | null
  simulated: boolean
  /** En seguimiento. Una que no lo está se puede abrir (alta, enlaces) y su barra la identifica, pero no sale en el selector. */
  tracked: boolean
}
export type NavDatum<T> =
  | { status: 'ready'; value: T }
  | { status: 'loading' | 'error' | 'unavailable' }

export type NavBadgeKey =
  | 'todayTasks' | 'pendingChanges' | 'accounts' | 'pendingFamilies'
  | 'measurementProblem' | 'unconfiguredAccounts' | 'accountTasks'
  | 'pendingReport' | 'overdueReview' | 'missingGoal'
type NavBadges = Partial<Record<NavBadgeKey, NavDatum<number | boolean>>>

export type NavItemDefinition = {
  id: NavId
  scope: 'global' | 'account'
  groupId: string
  labelKey: NavId
  iconKey: string
  permission: 'view' | 'admin'
  badgeKey?: NavBadgeKey
}
export type NavGroupDefinition = {
  id: string
  label: string
  items: readonly NavItemDefinition[]
}

export type NavigationContext = { requestedPeriod?: PeriodQuery; month?: string; mine?: boolean }
export type LegacyResolution =
  | { status: 'unmatched' }
  | {
      status: 'mapped'
      target: NavTarget
      context: NavigationContext
      preservedSearch: string
      hash?: string
      requirements: readonly string[]
    }
  | {
      status: 'needs-adapter'
      candidates: readonly NavTarget[]
      reason: string
      preservedSearch: string
      hash?: string
    }
export type NavigationResolution = {
  status: 'canonical' | 'legacy' | 'needs-adapter' | 'unknown'
  mode: 'global' | 'account'
  accountId?: string
  activeId: NavId | null
  context: NavigationContext
  legacy?: LegacyResolution
}
export type NavigationStateInput = {
  location: NavLocation
  permissions: NavPermissions
  account: NavDatum<NavAccount>
  badges: NavBadges
}
export type NavigationState = {
  resolution: NavigationResolution
  groups: readonly NavGroupDefinition[]
  account: NavDatum<NavAccount>
  badges: NavBadges
}
