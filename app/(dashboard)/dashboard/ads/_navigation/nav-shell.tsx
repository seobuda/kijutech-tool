'use client'

// Marco de Google Ads v2: menú lateral con sus dos modos, selector de cuenta y ayuda. La lista de cuentas llega del servidor,
// ya filtrada por tenant; los contadores se piden aparte para no retrasar la página (D12: una sola fuente, tareas-datos.ts).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import useSWR from 'swr'
import { Dialog } from 'radix-ui'
import { EXPERT_OPEN_EVENT } from '@/lib/ads/expert-questions'
import { day, when } from '@/lib/ads/format'
import type { Contadores } from '@/lib/ads/tareas-datos'
import { AccountSwitcher } from './account-switcher'
import { ACCOUNT_NAV_GROUPS, GLOBAL_NAV_GROUPS } from './catalog'
import { destinationHref } from './destinations'
import { AdsSidebar } from './sidebar'
import { accountSwitchTarget, buildNavigationState, litEntry } from './state'
import styles from './ads-theme.module.css'
import type { AccountNavId, GlobalNavId, NavAccount, NavBadgeKey, NavDatum, NavId, NavigationStateInput } from './types'

type Props = { accounts: readonly NavAccount[] | null; isAdmin: boolean; children: ReactNode }

const fetcher = async (url: string): Promise<Contadores> => {
  const r = await fetch(url)
  if (!r.ok) throw new Error('contadores')
  return r.json()
}
const BADGES: readonly NavBadgeKey[] = ['todayTasks', 'pendingChanges', 'accounts', 'measurementProblem', 'unconfiguredAccounts', 'accountTasks', 'overdueReview', 'missingGoal']
const globalIds = GLOBAL_NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id as GlobalNavId))
const accountIds = ACCOUNT_NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id as AccountNavId))

export function AdsNavShell({ accounts, isAdmin, children }: Props) {
  const pathname = usePathname() ?? ''
  const search = useSearchParams()?.toString() ?? ''
  const router = useRouter()
  const [switching, setSwitching] = useState(false)
  const [helping, setHelping] = useState(false)

  const location = useMemo(() => ({ pathname, search: search ? `?${search}` : '' }), [pathname, search])
  const permissions = useMemo(() => ({ status: 'ready' as const, canView: true, isAdmin }), [isAdmin])
  const place = useMemo(
    () => buildNavigationState({ location, permissions, account: { status: 'loading' }, badges: {} }).resolution,
    [location, permissions],
  )
  const { data, error, isLoading, mutate } = useSWR(
    `/api/ads/menu${place.accountId ? `?cuenta=${encodeURIComponent(place.accountId)}` : ''}`,
    fetcher,
    { refreshInterval: 300_000, dedupingInterval: 10_000 },
  )
  // Al responder una tarea la página se refresca y `accounts` llega nuevo: los contadores se vuelven a pedir con ella.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else void mutate()
  }, [accounts, mutate])

  const found = accounts?.find((a) => a.id === place.accountId)
  const account: NavDatum<NavAccount> = accounts === null ? { status: 'error' } : found ? { status: 'ready', value: found } : { status: 'unavailable' }
  const badges: NavigationStateInput['badges'] = {}
  for (const key of BADGES) {
    const value = data?.[key as keyof Contadores]
    if (value !== undefined) badges[key] = { status: 'ready', value }
    else if (error && (key === 'todayTasks' || key === 'accountTasks')) badges[key] = { status: 'error' }
    else if (isLoading && key === 'accountTasks') badges[key] = { status: 'loading' }
  }
  const built = buildNavigationState({ location, permissions, account, badges })
  const state = { ...built, resolution: { ...built.resolution, activeId: litEntry(built, pathname) } }

  // Lo descargado de verdad, no el último día de las cifras de 7 y 30 días (que dejan fuera 2 a propósito y parecían datos parados).
  const { hasta, descarga } = data?.datos ?? { hasta: null, descarga: null }
  const dataDay: NavDatum<string> = hasta
    ? { status: 'ready', value: `datos hasta el ${day(hasta)}${descarga ? ` · descarga: ${when(descarga)}` : ''}` }
    : data ? { status: 'unavailable' } : { status: error ? 'error' : 'loading' }

  const hrefs = {} as Record<NavId, string>
  for (const id of globalIds) hrefs[id] = destinationHref({ scope: 'global', id }, place.context)
  for (const id of accountIds) hrefs[id] = place.accountId ? destinationHref({ scope: 'account', id, accountId: place.accountId }, place.context) : hrefs.cuentas

  function changeAccount(id: string) {
    const target = accountSwitchTarget(place, id) ?? { scope: 'account' as const, id: 'resumen' as const, accountId: id }
    router.push(destinationHref(target, place.context))
  }

  return (
    <div className="flex min-w-0 flex-col md:flex-row">
      <AdsSidebar
        state={state}
        hrefs={hrefs}
        accountCount={accounts === null ? { status: 'error' } : { status: 'ready', value: data?.accounts ?? accounts.length }}
        dataDay={dataDay}
        onHelp={() => setHelping(true)}
        onAskAi={() => window.dispatchEvent(new CustomEvent(EXPERT_OPEN_EVENT))}
        onChangeAccount={() => setSwitching(true)}
        onRetry={() => {
          void mutate()
          router.refresh()
        }}
      />
      <div className="min-w-0 flex-1">{children}</div>
      <AccountSwitcher
        open={switching}
        onOpenChange={setSwitching}
        accounts={accounts === null ? { status: 'error' } : { status: 'ready', value: accounts }}
        currentId={place.accountId}
        onSelect={changeAccount}
        onRetry={() => router.refresh()}
        addAccountHref={isAdmin ? hrefs.alta : undefined}
      />
      <Dialog.Root open={helping} onOpenChange={setHelping}>
        <Dialog.Portal>
          <Dialog.Overlay className={`${styles.root} fixed inset-0 z-50 bg-[var(--ads-overlay)]`} />
          <Dialog.Content className={`${styles.root} fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border border-[var(--ads-hover)] bg-[var(--ads-surface)] p-5 text-sm text-[var(--ads-text)]`}>
            <Dialog.Title className="text-lg font-bold text-[var(--ads-strong)]">Pedir ayuda a tu responsable</Dialog.Title>
            <Dialog.Description className="text-[var(--ads-muted)]">
              Abre la tarea que te atasca y pulsa «Pedir ayuda», «No estoy seguro» o «Preguntar a mi responsable». Así le llega con sus pruebas y con lo que has visto.
            </Dialog.Description>
            <div className="flex flex-wrap gap-2">
              <Link href={place.accountId ? hrefs.tareas : hrefs.dia} onClick={() => setHelping(false)} className="inline-flex min-h-11 items-center rounded-lg bg-[var(--ads-accent)] px-4 font-semibold text-[var(--ads-ink)]">
                {place.accountId ? 'Ver las tareas de la cuenta' : 'Ver mis tareas'}
              </Link>
              <Dialog.Close className="inline-flex min-h-11 items-center rounded-lg border border-[var(--ads-control)] px-4 font-semibold">Cerrar</Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
