'use client'

// Barra de la cuenta: quién es, cómo cambiar de una a otra y a quién preguntar. Va encima de las pestañas en todas las
// pantallas de la cuenta. Ligera a propósito: el título de cada página sigue siendo el punto focal.
import type { ReactNode } from 'react'
import { ChevronsUpDown, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/page'
import { AccountIdCopy } from '../account-id-copy'
import type { NavAccount, NavDatum } from './types'

const TIPO = { tienda: 'Tienda online', contactos: 'Contactos' } as const

export type AccountBarProps = {
  account: NavDatum<NavAccount>
  onChangeAccount: () => void
  onAskAi: () => void
  onRetry: () => void
  /** Botón «Pedir ayuda» (con su diálogo). */
  help: ReactNode
}

export function AccountBar({ account, onChangeAccount, onAskAi, onRetry, help }: AccountBarProps) {
  return (
    <section aria-label="Cuenta actual" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {account.status === 'ready' && (
        <>
          <Button
            type="button"
            variant="outline"
            onClick={onChangeAccount}
            aria-label={`Cambiar de cuenta, actual: ${account.value.name}`}
            title={account.value.name}
            className="h-11 min-w-0 shrink flex-1 justify-between text-base font-semibold md:h-9 md:max-w-sm md:flex-none"
          >
            <span className="truncate">{account.value.name}</span>
            <ChevronsUpDown aria-hidden className="text-muted-foreground" />
          </Button>
          <div className="flex shrink-0 flex-col text-xs text-muted-foreground md:flex-row md:items-center md:gap-3">
            <span className="flex items-center gap-1.5">
              {account.value.accountType ? TIPO[account.value.accountType] : 'Tipo pendiente'}
              {account.value.simulated && <Badge tone="warning">Simulada</Badge>}
            </span>
            <AccountIdCopy label={account.value.customerIdLabel} compact />
          </div>
        </>
      )}
      {account.status === 'loading' && (
        <div role="status" className="h-9 w-64 max-w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none">
          <span className="sr-only">Cargando cuenta…</span>
        </div>
      )}
      {account.status === 'error' && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span>No se pudo cargar la cuenta</span>
          <Button type="button" variant="outline" onClick={onRetry} className="h-11 md:h-9">Reintentar</Button>
        </div>
      )}
      {account.status === 'unavailable' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Sin cuenta disponible</span>
          <Button type="button" variant="outline" onClick={onChangeAccount} className="h-11 md:h-9">Cambiar de cuenta</Button>
        </div>
      )}
      <div className="flex w-full gap-2 md:ml-auto md:w-auto">
        {account.status === 'ready' && (
          <Button
            type="button"
            variant="outline"
            onClick={onAskAi}
            aria-label={`Preguntar a la IA sobre ${account.value.name}`}
            className="h-11 flex-1 md:h-9 md:flex-none"
          >
            <Sparkles aria-hidden className="text-brand" />
            Preguntar a la IA
          </Button>
        )}
        {help}
      </div>
    </section>
  )
}
