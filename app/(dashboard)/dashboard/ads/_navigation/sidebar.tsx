'use client'

import * as React from 'react'
import Link from 'next/link'
import styles from './ads-theme.module.css'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { getNavDefinition, getNavLabel } from './catalog'
import type { NavBadgeKey, NavDatum, NavId, NavigationState } from './types'

export type AdsSidebarProps = {
  state: NavigationState
  hrefs: Record<NavId, string>
  accountCount: NavDatum<number>
  /** Fecha ya formateada, por ejemplo «18 dic». */
  latestMatureDay: NavDatum<string>
  onHelp: () => void
  onAskAi: () => void
  onChangeAccount: () => void
  onRetry: () => void
}


const BADGE_LABELS: Readonly<Record<NavBadgeKey, string>> = {
  todayTasks: 'Tareas de hoy',
  pendingChanges: 'Cambios pendientes',
  accounts: 'Cuentas',
  pendingFamilies: 'Familias por decidir',
  measurementProblem: 'Hay cuentas que no cuentan leads',
  unconfiguredAccounts: 'Cuentas sin dar de alta',
  accountTasks: 'Tareas abiertas',
  pendingReport: 'Hay un mes sin informe',
  overdueReview: 'Revisión vencida',
  missingGoal: 'Sin objetivo pactado',
}

const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ads-accent)]'
const BUTTON = `${styles.smallControl} min-h-11 w-full min-w-0 cursor-pointer rounded-[10px] border border-[var(--ads-control)] px-3 py-2 font-semibold wrap-anywhere hover:bg-[var(--ads-active)] ${FOCUS}`
const PILL = 'rounded-full border border-[var(--ads-control)] px-2 py-0.5 text-xs font-semibold'

function Badge({ badgeKey, datum }: { badgeKey: NavBadgeKey; datum?: NavDatum<number | boolean> }) {
  if (!datum) return null
  const label = BADGE_LABELS[badgeKey]
  if (datum.status !== 'ready') {
    return (
      <span className="shrink-0 text-xs text-[var(--ads-muted)]">
        <span aria-hidden="true">—</span>
        <span className="sr-only"> (contador por comprobar)</span>
      </span>
    )
  }
  const { value } = datum
  if (value !== true && !(typeof value === 'number' && value > 0)) return null
  const hot = value === true || badgeKey === 'todayTasks' || badgeKey === 'accountTasks'
  return (
    <span
      className={`min-w-5 shrink-0 rounded-full px-2 py-px text-center text-xs font-semibold ${
        hot ? 'bg-[var(--ads-accent)] text-[var(--ads-ink)]' : 'bg-[var(--ads-hover)] text-[var(--ads-text)]'
      }`}
    >
      <span aria-hidden="true">{value === true ? '!' : value}</span>
      <span className="sr-only">{value === true ? ` ${label}` : ` ${label}: ${value}`}</span>
    </span>
  )
}

function GlobalHeader({ accountCount, latestMatureDay, onRetry }: Pick<
  AdsSidebarProps, 'accountCount' | 'latestMatureDay' | 'onRetry'
>) {
  const count =
    accountCount.status === 'ready'
      ? `${accountCount.value} ${accountCount.value === 1 ? 'cuenta' : 'cuentas'}`
      : accountCount.status === 'loading' ? 'Cargando cuentas…' : 'Cuentas por comprobar'
  const day =
    latestMatureDay.status === 'ready'
      ? `cifras hasta el ${latestMatureDay.value}`
      : latestMatureDay.status === 'loading' ? 'cargando fecha…' : 'fecha por comprobar'
  const failed = accountCount.status === 'error' || latestMatureDay.status === 'error'
  return (
    <header className="px-2">
      <p className="text-lg font-bold text-[var(--ads-strong)]">Google Ads</p>
      <p className="text-xs text-[var(--ads-muted)] wrap-anywhere">{`${count} · ${day}`}</p>
      {failed && (
        <button type="button" onClick={onRetry} className={`${BUTTON} mt-2`}>Reintentar</button>
      )}
    </header>
  )
}

function AccountCard({ state, onRetry, onChangeAccount }: Pick<
  AdsSidebarProps, 'state' | 'onRetry' | 'onChangeAccount'
>) {
  const { account } = state
  const tasks = state.badges.accountTasks
  const tasksText =
    tasks?.status === 'ready' && typeof tasks.value === 'number'
      ? `${tasks.value} ${tasks.value === 1 ? 'tarea abierta' : 'tareas abiertas'}`
      : 'Tareas: Por comprobar'
  return (
    <section
      aria-label="Cuenta actual"
      className="rounded-xl border border-[var(--ads-border)] bg-[var(--ads-surface)] px-3.5 py-3"
    >
      {account.status === 'ready' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-base font-bold text-[var(--ads-strong)] wrap-anywhere">{account.value.name}</p>
            <span className={`${styles.accountType} rounded-full px-2 py-0.5`}>
              {account.value.accountType === 'tienda'
                ? 'Tienda online'
                : account.value.accountType === 'contactos' ? 'Contactos' : 'Tipo pendiente'}
            </span>
          </div>
          {account.value.simulated && <span className={PILL}>Simulada</span>}
          <p className="mt-1.5 text-xs text-[var(--ads-muted)] wrap-anywhere">
            {`${account.value.customerIdLabel} · ${tasksText}`}
          </p>
        </>
      )}
      {account.status === 'loading' && (
        <div role="status">
          <span className="sr-only">Cargando cuenta…</span>
          <div aria-hidden="true" className="animate-pulse space-y-2 motion-reduce:animate-none">
            <div className="h-5 w-3/4 rounded bg-[var(--ads-control)]" />
            <div className="h-3 w-1/2 rounded bg-[var(--ads-control)]" />
          </div>
        </div>
      )}
      {account.status === 'error' && (
        <div role="alert">
          <p className="text-sm">No se pudo cargar la cuenta</p>
          <button type="button" onClick={onRetry} className={`${BUTTON} mt-2`}>Reintentar</button>
        </div>
      )}
      {account.status === 'unavailable' && <p className="text-sm">Sin cuenta disponible</p>}
      <button type="button" onClick={onChangeAccount} className={`${BUTTON} mt-2.5`}>
        Cambiar de cuenta
      </button>
    </section>
  )
}

export function AdsSidebar(props: AdsSidebarProps) {
  const { state, hrefs, onHelp, onAskAi } = props
  const baseId = React.useId()
  const isAccount = state.resolution.mode === 'account'
  const account = state.account.status === 'ready' ? state.account.value : null
  // En móvil el menú va plegado: si no, ocupa toda la primera pantalla y el trabajo queda debajo.
  const [open, setOpen] = React.useState(false)
  const activeId = state.resolution.activeId
  const here = activeId ? getNavLabel(activeId, account?.accountType ?? null) : null

  return (
    <aside
      aria-label="Menú de Google Ads"
      className={`${styles.root} flex w-full flex-col gap-4 border-b border-[var(--ads-border)] bg-[var(--ads-bg)] px-3.5 py-3 text-sm text-[var(--ads-text)] md:sticky md:top-14 md:h-[calc(100dvh-3.5rem)] md:w-60 md:shrink-0 md:overflow-y-auto md:border-r md:border-b-0 md:py-5`}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${baseId}-menu`}
        onClick={() => setOpen((v) => !v)}
        className={`${BUTTON} flex items-center justify-between gap-2 text-left md:hidden`}
      >
        <span className="min-w-0 truncate">{['Menú', isAccount ? account?.name : null, here].filter(Boolean).join(' · ')}</span>
        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${open ? 'rotate-180' : ''}`} />
      </button>
      <div
        id={`${baseId}-menu`}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) setOpen(false)
        }}
        className={`${open ? 'flex' : 'hidden'} flex-1 flex-col gap-4 md:flex`}
      >
      {isAccount ? (
        <>
          <Link
            href={hrefs.cuentas}
            className={`flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm text-[var(--ads-muted)] hover:text-[var(--ads-strong)] ${FOCUS}`}
          >
            <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
            {getNavLabel('cuentas', null)}
          </Link>
          <AccountCard {...props} />
        </>
      ) : (
        <GlobalHeader {...props} />
      )}

      <nav aria-label="Secciones de Google Ads" className="flex flex-col gap-4">
        {state.groups.map((group) => (
          <div key={group.id}>
            <h2
              id={`${baseId}-${group.id}`}
              className={`${styles.groupLabel} ${group.items.every((item) => item.permission === 'admin') ? styles.responsibleLabel : ''} px-2.5 pb-1.5`}
            >
              {group.label}
            </h2>
            <ul aria-labelledby={`${baseId}-${group.id}`} className="flex flex-col gap-0.5">
              {group.items.map(({ id }) => {
                const { badgeKey, permission } = getNavDefinition(id)
                const active = state.resolution.activeId === id
                return (
                  <li key={id}>
                    <Link
                      href={hrefs[id]}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-11 items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${FOCUS} ${
                        active
                          ? 'bg-[var(--ads-hover)] font-semibold text-[var(--ads-strong)]'
                          : `${permission === 'admin' ? 'text-[var(--ads-muted)]' : 'text-[var(--ads-item-text)]'} hover:bg-[var(--ads-surface)]`
                      }`}
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">
                        {getNavLabel(id, account?.accountType ?? null) ??
                          'Por qué cambian los resultados'}
                      </span>
                      {badgeKey && <Badge badgeKey={badgeKey} datum={state.badges[badgeKey]} />}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <footer className="mt-auto flex flex-col gap-2">
        {isAccount && account && (
          <button type="button" onClick={onAskAi} className={`${BUTTON} bg-[var(--ads-surface)]`}>
            {`Preguntar a la IA sobre ${account.name}`}
          </button>
        )}
        <button type="button" onClick={onHelp} className={BUTTON}>
          Pedir ayuda a mi responsable
        </button>
      </footer>
      </div>
    </aside>
  )
}
