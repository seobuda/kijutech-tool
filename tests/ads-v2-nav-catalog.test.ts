import { describe, expect, it } from 'vitest'

import {
  ACCOUNT_NAV_GROUPS,
  GLOBAL_NAV_GROUPS,
  getNavDefinition,
  getNavLabel,
} from '../app/(dashboard)/dashboard/ads/_navigation/catalog'
import type { NavGroupDefinition, NavId } from '../app/(dashboard)/dashboard/ads/_navigation/types'

const items = (groups: readonly NavGroupDefinition[]) => groups.flatMap((group) => group.items)
const outline = (groups: readonly NavGroupDefinition[]) =>
  groups.map((group) => [group.label, group.items.map((i) => getNavLabel(i.id))])
const all = [...items(GLOBAL_NAV_GROUPS), ...items(ACCOUNT_NAV_GROUPS)]

describe('catálogo de navegación Ads v2', () => {
  it('tiene 9 entradas globales y 11 de cuenta, sin ids repetidos', () => {
    expect(items(GLOBAL_NAV_GROUPS)).toHaveLength(9)
    expect(items(ACCOUNT_NAV_GROUPS)).toHaveLength(11)
    expect(new Set(all.map((item) => item.id)).size).toBe(20)
  })

  it('respeta grupos, textos y orden del diseño', () => {
    expect(outline(GLOBAL_NAV_GROUPS)).toEqual([
      ['Mi trabajo', ['Mi día', 'Cambios por revisar']],
      ['Cartera', ['Todas las cuentas', 'Búsquedas', 'Medición']],
      ['Aprender', ['Practicar y mi progreso']],
      ['Responsable', ['Equipo y avisos', 'Añadir una cuenta', 'Ajustes']],
    ])
    expect(outline(ACCOUNT_NAV_GROUPS)).toEqual([
      [
        'Esta cuenta',
        ['Resumen', 'Qué hacer', 'Por qué cambia', 'Campañas', 'Búsquedas'],
      ],
      [
        'Cada mes',
        ['Mes', 'Informe', 'Revisión', 'Objetivo'],
      ],
      ['Responsable', ['Técnicas y ensayos', 'Integraciones']],
    ])
  })

  it('reserva al responsable solo las entradas previstas', () => {
    const admin = all.filter((item) => item.permission === 'admin').map((item) => item.id)
    expect(admin).toEqual(['equipo', 'alta', 'ajustes', 'tecnicas', 'integraciones'])
  })

  it('asigna contadores por clave, sin valores ni rutas', () => {
    const badges = all.flatMap((item) => (item.badgeKey ? [[item.id, item.badgeKey]] : []))
    expect(badges).toEqual([
      ['dia', 'todayTasks'],
      ['cambios', 'pendingChanges'],
      ['cuentas', 'accounts'],
      ['busquedas-global', 'pendingFamilies'],
      ['medicion', 'measurementProblem'],
      ['alta', 'unconfiguredAccounts'],
      ['tareas', 'accountTasks'],
      ['informe', 'pendingReport'],
      ['revision', 'overdueReview'],
      ['objetivo', 'missingGoal'],
    ])
    const allowed = ['id', 'scope', 'groupId', 'labelKey', 'iconKey', 'permission', 'badgeKey']
    for (const item of all) {
      expect(Object.keys(item).filter((key) => !allowed.includes(key))).toEqual([])
      expect(getNavDefinition(item.id)).toBe(item)
    }
  })

  it('«porque» no supone el tipo de cuenta: ni ventas ni leads', () => {
    expect(getNavLabel('porque')).toBe('Por qué cambia')
  })

  it('lanza un error con un id inválido', () => {
    expect(() => getNavDefinition('inventado' as NavId)).toThrow()
    expect(() => getNavLabel('constructor' as NavId)).toThrow()
  })
})

// Los iconos se comprueban al mapearlos a lucide en una fase posterior.
