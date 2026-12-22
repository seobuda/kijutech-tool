'use client'

import React, { useId, useRef, useState, type RefObject } from 'react'
import Link from 'next/link'
import styles from './ads-theme.module.css'
import { Check, Search, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { filterNavigationAccounts } from './account-search'
import type { NavAccount, NavDatum } from './types'

export type AccountSwitcherProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  accounts: NavDatum<readonly NavAccount[]>
  currentId?: string
  onSelect: (accountId: string) => void
  onRetry: () => void
  addAccountHref?: string
}

const FOCUS =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ads-accent)]'
const BUTTON = `inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--ads-control)] px-4 text-sm font-semibold text-[var(--ads-button-text)] hover:bg-[var(--ads-hover)] ${FOCUS}`

function accountTypeLabel(type: NavAccount['accountType']): string {
  if (type === 'tienda') return 'Tienda online'
  if (type === 'contactos') return 'Contactos'
  return 'Tipo sin definir'
}

export function AccountSwitcher(props: AccountSwitcherProps) {
  const { open, onOpenChange } = props
  const inputRef = useRef<HTMLInputElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={`${styles.root} fixed inset-0 z-50 bg-[var(--ads-overlay)]`} />
        <Dialog.Content
          className={`${styles.root} fixed left-1/2 top-1/2 z-50 flex max-h-[min(640px,calc(100dvh-2rem))] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl border border-[var(--ads-hover)] bg-[var(--ads-surface)] p-4 text-sm text-[var(--ads-text)] shadow-xl outline-none`}
          onOpenAutoFocus={(event) => {
            const active = document.activeElement
            openerRef.current = active instanceof HTMLElement ? active : null
            if (inputRef.current) {
              event.preventDefault()
              inputRef.current.focus()
            }
          }}
          onCloseAutoFocus={(event) => {
            // Sin Dialog.Trigger, Radix no conoce el botón que abrió el diálogo.
            event.preventDefault()
            if (openerRef.current?.isConnected) openerRef.current.focus()
            openerRef.current = null
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-bold text-[var(--ads-strong)]">
                Cambiar de cuenta
              </Dialog.Title>
              <Dialog.Description className="text-sm text-[var(--ads-muted)]">
                Elige una de las cuentas a las que tienes acceso.
              </Dialog.Description>
            </div>
            <Dialog.Close
              type="button"
              aria-label="Cerrar"
              className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-[var(--ads-muted)] hover:bg-[var(--ads-hover)] hover:text-[var(--ads-strong)] ${FOCUS}`}
            >
              <X aria-hidden="true" className="size-5" />
            </Dialog.Close>
          </div>
          <SwitcherBody {...props} inputRef={inputRef} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

// Se desmonta al cerrar, así que la búsqueda y el bloqueo de selección empiezan de cero.
function SwitcherBody({
  accounts,
  currentId,
  onSelect,
  onOpenChange,
  onRetry,
  addAccountHref,
  inputRef,
}: AccountSwitcherProps & { inputRef: RefObject<HTMLInputElement | null> }) {
  const [query, setQuery] = useState('')
  const selectedRef = useRef(false)
  const inputId = useId()

  if (accounts.status === 'loading') {
    return (
      <p role="status" aria-busy="true" className="py-6 text-center text-[var(--ads-muted)]">
        Cargando cuentas…
      </p>
    )
  }

  if (accounts.status === 'error') {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
        <p>No se han podido cargar las cuentas. Es un fallo de Brain, no de tus cuentas.</p>
        <button type="button" onClick={() => onRetry()} className={BUTTON}>
          Reintentar
        </button>
      </div>
    )
  }

  if (accounts.status !== 'ready') {
    return (
      <p role="status" className="py-6 text-center text-[var(--ads-muted)]">
        La lista de cuentas no está disponible ahora mismo.
      </p>
    )
  }

  if (accounts.value.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        <p>No hay cuentas</p>
        {addAccountHref ? (
          <Link href={addAccountHref} onClick={() => onOpenChange(false)} className={BUTTON}>
            Añadir una cuenta
          </Link>
        ) : null}
      </div>
    )
  }

  const results = filterNavigationAccounts(accounts.value, query)

  function selectAccount(accountId: string) {
    if (selectedRef.current) return
    selectedRef.current = true
    onSelect(accountId)
    onOpenChange(false)
  }

  return (
    <>
      <div>
        <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium">
          Buscar por nombre o número
        </label>
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--ads-muted)]"
          />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={`h-11 w-full rounded-lg border border-[var(--ads-control)] bg-[var(--ads-bg)] pl-9 pr-3 text-base text-[var(--ads-strong)] ${FOCUS}`}
          />
        </div>
      </div>
      <p role="status" className="sr-only">
        {results.length === 1 ? '1 cuenta' : `${results.length} cuentas`}
      </p>
      {results.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <p>Ninguna cuenta coincide con la búsqueda.</p>
          <button
            type="button"
            className={BUTTON}
            onClick={() => {
              setQuery('')
              inputRef.current?.focus()
            }}
          >
            Limpiar búsqueda
          </button>
        </div>
      ) : (
        <ul aria-label="Cuentas" className="flex min-h-0 flex-col gap-1 overflow-y-auto">
          {results.map((account) => {
            const current = account.id === currentId
            const details = [
              accountTypeLabel(account.accountType),
              account.customerIdLabel || 'Número no disponible',
              ...(account.simulated ? ['Simulada'] : []),
            ]
            return (
              <li key={account.id}>
                <button
                  type="button"
                  aria-label={[account.name, ...details].join(', ')}
                  aria-current={current ? 'true' : undefined}
                  onClick={() => selectAccount(account.id)}
                  className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-[var(--ads-hover)] ${current ? 'bg-[var(--ads-hover)]' : ''} ${FOCUS}`}
                >
                  <span className="min-w-0">
                    <span className="block break-words font-semibold text-[var(--ads-strong)]">
                      {account.name}
                    </span>
                    <span className="block text-xs text-[var(--ads-muted)]">{details.join(' · ')}</span>
                  </span>
                  {current ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--ads-accent)]">
                      <Check aria-hidden="true" className="size-4" />
                      Cuenta actual
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
