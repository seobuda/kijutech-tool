'use client'

// Marco de Google Ads dentro de la columna global de Brain: no pone menú lateral ni tema. En las pantallas generales, una línea con
// la fecha de los datos; en una cuenta, su barra y sus pestañas. La lista de cuentas llega del servidor, ya filtrada por
// tenant; los contadores se piden aparte para no retrasar la página (D12: una sola fuente, tareas-datos.ts).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { EXPERT_OPEN_EVENT } from '@/lib/ads/expert-questions'
import { dataDayText } from '@/lib/ads/format'
import type { Contadores } from '@/lib/ads/tareas-datos'
import { cn } from '@/lib/utils'
import { ANCHO_ADS } from '../_ui/ancho'
import { AccountBar } from './account-bar'
import { AccountSwitcher } from './account-switcher'
import { AccountTabs } from './account-tabs'
import { DataLine } from './data-line'
import { destinationHref } from './destinations'
import { HelpDialog } from './help-dialog'
import { accountSwitchTarget, buildNavigationState, hasSection } from './state'
import type { AccountNavId, NavAccount, NavBadgeKey, NavDatum, NavigationStateInput } from './types'

type Props = { accounts: readonly NavAccount[] | null; isAdmin: boolean; children: ReactNode }

/** Misma clave que la columna global: así las pantallas generales comparten la petición. */
const MENU_KEY = '/api/ads/menu'
const fetcher = async (url: string): Promise<Contadores> => {
  const r = await fetch(url)
  if (!r.ok) throw new Error('contadores')
  return r.json()
}
const BADGES = ['accountTasks', 'overdueReview', 'missingGoal'] as const satisfies readonly NavBadgeKey[]

export function AdsNavShell({ accounts, isAdmin, children }: Props) {
  const pathname = usePathname() ?? ''
  const search = useSearchParams()?.toString() ?? ''
  const router = useRouter()
  const { mutate } = useSWRConfig()
  const [switching, setSwitching] = useState(false)

  const location = useMemo(() => ({ pathname, search: search ? `?${search}` : '' }), [pathname, search])
  const permissions = useMemo(() => ({ status: 'ready' as const, canView: true, isAdmin }), [isAdmin])
  const place = useMemo(
    () => buildNavigationState({ location, permissions, account: { status: 'loading' }, badges: {} }).resolution,
    [location, permissions],
  )
  const accountId = place.mode === 'account' ? place.accountId : undefined
  const { data, error, isLoading } = useSWR(accountId ? `${MENU_KEY}?cuenta=${encodeURIComponent(accountId)}` : MENU_KEY, fetcher, {
    refreshInterval: 300_000,
    dedupingInterval: 10_000,
  })
  // Los contadores de la cuenta y los de la columna global, que salen de los mismos datos.
  const refreshCounts = useCallback(() => void mutate((key) => typeof key === 'string' && key.startsWith(MENU_KEY)), [mutate])
  // Al responder una tarea la página se refresca y `accounts` llega nuevo: los contadores se vuelven a pedir con ella.
  const lastAccounts = useRef(accounts)
  useEffect(() => {
    if (lastAccounts.current === accounts) return
    lastAccounts.current = accounts
    refreshCounts()
  }, [accounts, refreshCounts])

  const retry = () => {
    refreshCounts()
    router.refresh()
  }

  const found = accounts?.find((a) => a.id === accountId)
  const account: NavDatum<NavAccount> = accounts === null ? { status: 'error' } : found ? { status: 'ready', value: found } : { status: 'unavailable' }
  const badges: NavigationStateInput['badges'] = {}
  for (const key of BADGES) {
    const value = data?.[key]
    if (value !== undefined) badges[key] = { status: 'ready', value }
    else if (key === 'accountTasks' && (error || isLoading)) badges[key] = { status: error ? 'error' : 'loading' }
  }

  // Lo descargado de verdad, no el último día de las cifras de 7 y 30 días (que dejan fuera 2 a propósito y parecían datos parados).
  const texto = dataDayText(data?.datos)
  const dataDay: NavDatum<string> = texto
    ? { status: 'ready', value: texto }
    : data ? { status: 'unavailable' } : { status: error ? 'error' : 'loading' }

  const accountHref = (id: AccountNavId, of: string) => destinationHref({ scope: 'account', id, accountId: of }, place.context)

  function changeAccount(id: string) {
    const next = accounts?.find((a) => a.id === id)
    const same = accountSwitchTarget(place, id)
    const target = same && (!next || hasSection(same.id, next)) ? same : { scope: 'account' as const, id: 'resumen' as const, accountId: id }
    router.push(destinationHref(target, place.context))
  }

  return (
    <>
      <div className={cn(ANCHO_ADS, 'flex flex-col gap-3 pt-4')}>
        {accountId ? (
          <>
            <AccountBar
              account={account}
              onChangeAccount={() => setSwitching(true)}
              onAskAi={() => window.dispatchEvent(new CustomEvent(EXPERT_OPEN_EVENT))}
              onRetry={retry}
              help={<HelpDialog inAccount tasksHref={accountHref('tareas', accountId)} className="h-11 flex-1 md:h-9 md:flex-none" />}
            />
            <AccountTabs
              state={buildNavigationState({ location, permissions, account, badges })}
              pathname={pathname}
              hrefFor={(id) => accountHref(id as AccountNavId, accountId)}
            />
          </>
        ) : (
          <DataLine
            dataDay={dataDay}
            onRetry={retry}
            help={<HelpDialog inAccount={false} tasksHref={destinationHref({ scope: 'global', id: 'dia' }, place.context)} className="h-11 md:h-9" />}
          />
        )}
      </div>
      {children}
      <AccountSwitcher
        open={switching}
        onOpenChange={setSwitching}
        accounts={accounts === null ? { status: 'error' } : { status: 'ready', value: accounts.filter((a) => a.tracked) }}
        currentId={accountId}
        onSelect={changeAccount}
        onRetry={() => router.refresh()}
        addAccountHref={isAdmin ? destinationHref({ scope: 'global', id: 'alta' }, place.context) : undefined}
      />
    </>
  )
}
