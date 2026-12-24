'use client'

// Apartados de una cuenta en pestañas, con el aspecto de las de un proyecto SEO. Una sola fila, más junta por debajo de
// 1536 px; si aun así no caben, se desliza (con flechas en escritorio) y la activa queda a la vista. Qué hay, quién lo ve y cuál se marca lo deciden catalog.ts y state.ts.
import { Fragment } from 'react'
import Link from 'next/link'
import { TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { TabRowFrame, useTabRow } from '../view-tabs'
import { getNavDefinition, getNavLabel } from './catalog'
import { litEntry } from './state'
import type { NavBadgeKey, NavDatum, NavId, NavigationState } from './types'

const BADGE_LABELS: Partial<Record<NavBadgeKey, string>> = {
  accountTasks: 'Tareas abiertas',
  pendingReport: 'Hay un mes sin informe',
  overdueReview: 'Revisión vencida',
  missingGoal: 'Sin objetivo pactado',
}

function TabBadge({ badgeKey, datum }: { badgeKey: NavBadgeKey; datum?: NavDatum<number | boolean> }) {
  if (!datum) return null
  if (datum.status !== 'ready') {
    return (
      <span className="text-xs text-muted-foreground">
        <span aria-hidden>—</span>
        <span className="sr-only"> (contador por comprobar)</span>
      </span>
    )
  }
  const { value } = datum
  if (value === true) {
    return (
      <>
        <TriangleAlert className="size-3.5 text-warning-strong" aria-hidden />
        <span className="sr-only"> {BADGE_LABELS[badgeKey]}</span>
      </>
    )
  }
  if (typeof value !== 'number' || value <= 0) return null
  return (
    <span className="rounded-full bg-brand px-1.5 text-xs font-semibold text-brand-foreground tabular-nums">
      <span aria-hidden>{value}</span>
      <span className="sr-only"> {`${BADGE_LABELS[badgeKey]}: ${value}`}</span>
    </span>
  )
}

export type AccountTabsProps = {
  state: NavigationState
  pathname: string
  hrefFor: (id: NavId) => string
}

export function AccountTabs({ state, pathname, hrefFor }: AccountTabsProps) {
  const activeId = litEntry(state, pathname)
  // En una pantalla hija o en una dirección antigua, la pestaña indica de dónde cuelga, no la página exacta.
  const current = state.resolution.status === 'canonical' ? 'page' : 'true'
  const { rowRef, activeRef, edges, move, onFocus } = useTabRow(`${activeId} ${pathname}`)

  return (
    <div className="border-b">
      <TabRowFrame edges={edges} onMove={move}>
        <nav ref={rowRef} onFocus={onFocus} aria-label="Apartados de la cuenta" className="relative flex overflow-x-auto overflow-y-hidden overscroll-x-contain">
          {state.groups.map((group, i) => (
            <Fragment key={group.id}>
              {i > 0 && <span aria-hidden className="mx-1 my-2 w-px 2xl:mx-1.5 shrink-0 bg-border" />}
              {group.items.map(({ id }) => {
                const active = id === activeId
                const { badgeKey } = getNavDefinition(id)
                return (
                  <Link
                    key={id}
                    ref={active ? activeRef : undefined}
                    href={hrefFor(id)}
                    aria-current={active ? current : undefined}
                    className={cn(
                      'inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-sm md:px-1.5 2xl:px-2.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:min-h-9',
                      active ? 'border-brand font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {getNavLabel(id)}
                    {badgeKey && <TabBadge badgeKey={badgeKey} datum={state.badges[badgeKey]} />}
                  </Link>
                )
              })}
            </Fragment>
          ))}
        </nav>
      </TabRowFrame>
    </div>
  )
}
