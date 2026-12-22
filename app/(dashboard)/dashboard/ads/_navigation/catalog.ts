import type {
  NavAccount,
  NavBadgeKey,
  NavGroupDefinition,
  NavId,
  NavItemDefinition,
} from './types'

type Entry = readonly [id: NavId, iconKey: string, badgeKey?: NavBadgeKey]

function group(
  scope: NavItemDefinition['scope'],
  groupId: string,
  label: string,
  permission: NavItemDefinition['permission'],
  entries: readonly Entry[],
): NavGroupDefinition {
  const items = entries.map(([id, iconKey, badgeKey]): NavItemDefinition => ({
    id, scope, groupId, labelKey: id, iconKey, permission,
    ...(badgeKey ? { badgeKey } : {}),
  }))
  return { id: groupId, label, items }
}

export const GLOBAL_NAV_GROUPS: readonly NavGroupDefinition[] = [
  group('global', 'mi-trabajo', 'Mi trabajo', 'view', [
    ['dia', 'sun', 'todayTasks'],
    ['cambios', 'list-checks', 'pendingChanges'],
  ]),
  group('global', 'cartera', 'Cartera', 'view', [
    ['cuentas', 'briefcase', 'accounts'],
    ['busquedas-global', 'search', 'pendingFamilies'],
    ['medicion', 'gauge', 'measurementProblem'],
  ]),
  group('global', 'aprender', 'Aprender', 'view', [['practicar', 'graduation-cap']]),
  group('global', 'responsable-global', 'Responsable', 'admin', [
    ['equipo', 'users'],
    ['alta', 'circle-plus', 'unconfiguredAccounts'],
    ['ajustes', 'settings'],
  ]),
]

export const ACCOUNT_NAV_GROUPS: readonly NavGroupDefinition[] = [
  group('account', 'esta-cuenta', 'Esta cuenta', 'view', [
    ['resumen', 'layout-dashboard'],
    ['tareas', 'list-todo', 'accountTasks'],
    ['porque', 'trending-up'],
    ['campanas', 'megaphone'],
    ['busquedas-cuenta', 'search'],
  ]),
  group('account', 'cada-mes', 'Cada mes', 'view', [
    ['mes', 'calendar'],
    ['informe', 'file-text', 'pendingReport'],
    ['revision', 'clipboard-check', 'overdueReview'],
    ['objetivo', 'target', 'missingGoal'],
  ]),
  group('account', 'responsable-cuenta', 'Responsable', 'admin', [
    ['tecnicas', 'flask-conical'],
    ['integraciones', 'plug'],
  ]),
]

const LABELS: Readonly<Record<Exclude<NavId, 'porque'>, string>> = {
  dia: 'Mi día',
  cambios: 'Cambios por revisar',
  cuentas: 'Todas las cuentas',
  'busquedas-global': 'Búsquedas',
  medicion: 'Medición',
  practicar: 'Practicar y mi progreso',
  equipo: 'Equipo y avisos',
  alta: 'Añadir una cuenta',
  ajustes: 'Ajustes',
  resumen: 'Resumen',
  tareas: 'Qué hacer',
  campanas: 'Campañas',
  'busquedas-cuenta': 'Búsquedas',
  mes: 'Mes y presupuesto',
  informe: 'Informe al cliente',
  revision: 'Revisión quincenal',
  objetivo: 'Objetivo',
  tecnicas: 'Técnicas y ensayos',
  integraciones: 'Integraciones',
}

const DEFINITIONS: ReadonlyMap<string, NavItemDefinition> = new Map(
  [...GLOBAL_NAV_GROUPS, ...ACCOUNT_NAV_GROUPS].flatMap(({ items }) =>
    items.map((item) => [item.id, item] as const),
  ),
)

export function getNavDefinition(id: NavId): NavItemDefinition {
  const definition = DEFINITIONS.get(id)
  if (!definition) throw new Error(`Entrada de navegación desconocida: ${String(id)}`)
  return definition
}

/** Devuelve null si el texto depende del tipo de cuenta y este no se conoce. */
export function getNavLabel(id: NavId, accountType: NavAccount['accountType']): string | null {
  const { labelKey } = getNavDefinition(id)
  if (labelKey !== 'porque') return LABELS[labelKey]
  if (accountType === 'tienda') return 'Por qué cambian las ventas'
  if (accountType === 'contactos') return 'Por qué cambian los leads'
  return null
}
