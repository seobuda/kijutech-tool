'use client'

// Línea de las pantallas generales de Google Ads: hasta qué día hay datos y, a la derecha, «Pedir ayuda».
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { NavDatum } from './types'

const SIN_DATO = { loading: 'Cargando fecha de los datos…', error: 'No se pudo cargar la fecha de los datos', unavailable: 'Fecha de los datos por comprobar' } as const

export function DataLine({ dataDay, onRetry, help }: { dataDay: NavDatum<string>; onRetry: () => void; help: ReactNode }) {
  const text = dataDay.status === 'ready' ? dataDay.value.charAt(0).toUpperCase() + dataDay.value.slice(1) : SIN_DATO[dataDay.status]
  return (
    <div className="flex items-center justify-between gap-3">
      <div role="status" className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span>{text}</span>
        {dataDay.status === 'error' && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry} className="h-11 md:h-8">Reintentar</Button>
        )}
      </div>
      {help}
    </div>
  )
}
