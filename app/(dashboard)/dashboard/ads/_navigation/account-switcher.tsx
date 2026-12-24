'use client'

import React, { useId, useRef, useState, type RefObject } from 'react'
import Link from 'next/link'
import { Check, Search } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { filterNavigationAccounts } from './account-search'
import { DIALOG } from './dialog-class'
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
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

function accountTypeLabel(type: NavAccount['accountType']): string {
  if (type === 'tienda') return 'Tienda online'
  if (type === 'contactos') return 'Contactos'
  return 'Tipo pendiente'
}

export function AccountSwitcher(props: AccountSwitcherProps) {
  const { open, onOpenChange } = props
  const inputRef = useRef<HTMLInputElement>(null)
  const openerRef = useRef<HTMLElement | null>(null)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(DIALOG, 'flex max-h-[min(640px,calc(100dvh-2rem))] flex-col overflow-y-hidden text-sm')}
        onOpenAutoFocus={(event) => {
          const active = document.activeElement
          openerRef.current = active instanceof HTMLElement ? active : null
          if (inputRef.current) {
            event.preventDefault()
            inputRef.current.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          // Sin DialogTrigger, Radix no conoce el botón que abrió el diálogo.
          event.preventDefault()
          if (openerRef.current?.isConnected) openerRef.current.focus()
          openerRef.current = null
        }}
      >
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>Cambiar de cuenta</DialogTitle>
          <DialogPrimitive.Description className="text-sm text-muted-foreground">
            Elige una de las cuentas a las que tienes acceso.
          </DialogPrimitive.Description>
        </DialogHeader>
        <SwitcherBody {...props} inputRef={inputRef} />
      </DialogContent>
    </Dialog>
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
      <p role="status" aria-busy="true" className="py-6 text-center text-muted-foreground">
        Cargando cuentas…
      </p>
    )
  }

  if (accounts.status === 'error') {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
        <p>No se han podido cargar las cuentas. Es un fallo de Brain, no de tus cuentas.</p>
        <Button type="button" variant="outline" className="h-11 md:h-9" onClick={() => onRetry()}>
          Reintentar
        </Button>
      </div>
    )
  }

  if (accounts.status !== 'ready') {
    return (
      <p role="status" className="py-6 text-center text-muted-foreground">
        La lista de cuentas no está disponible ahora mismo.
      </p>
    )
  }

  if (accounts.value.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        <p>No hay cuentas</p>
        {addAccountHref ? (
          <Button asChild variant="outline" className="h-11 md:h-9">
            <Link href={addAccountHref} onClick={() => onOpenChange(false)}>
              Añadir una cuenta
            </Link>
          </Button>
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
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className={`h-11 w-full rounded-md border border-input bg-background pr-3 pl-9 text-base ${FOCUS}`}
          />
        </div>
      </div>
      <p role="status" className="sr-only">
        {results.length === 1 ? '1 cuenta' : `${results.length} cuentas`}
      </p>
      {results.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <p>Ninguna cuenta coincide con la búsqueda.</p>
          <Button
            type="button"
            variant="outline"
            className="h-11 md:h-9"
            onClick={() => {
              setQuery('')
              inputRef.current?.focus()
            }}
          >
            Limpiar búsqueda
          </Button>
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
                  className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent ${current ? 'bg-accent' : ''} ${FOCUS}`}
                >
                  <span className="min-w-0">
                    <span className="block break-words font-semibold">
                      {account.name}
                    </span>
                    <span className="block text-xs text-muted-foreground">{details.join(' · ')}</span>
                  </span>
                  {current ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-brand">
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
