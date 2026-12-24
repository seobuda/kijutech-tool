'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DIALOG } from './dialog-class'

/** Botón «Preguntar a mi responsable» (el «Ayuda» de arriba es la guía de Brain) y su diálogo: dice desde dónde se pide, para que llegue con sus pruebas. */
export function HelpDialog({ tasksHref, inAccount, className }: { tasksHref: string; inAccount: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" aria-label="Preguntar a mi responsable" className={className}>
          <span className="max-md:hidden">Preguntar a mi responsable</span>
          <span className="md:hidden">A mi responsable</span>
        </Button>
      </DialogTrigger>
      <DialogContent className={DIALOG}>
        <DialogHeader className="pr-10 text-left">
          <DialogTitle>Pedir ayuda a tu responsable</DialogTitle>
          <DialogPrimitive.Description className="text-sm text-muted-foreground">
            Abre la tarea que te atasca y pulsa «Pedir ayuda», «No estoy seguro» o «Preguntar a mi responsable». Así le llega con sus pruebas y con lo que has visto.
          </DialogPrimitive.Description>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button asChild className="h-11 md:h-9">
            <Link href={tasksHref} onClick={() => setOpen(false)}>{inAccount ? 'Ver las tareas de la cuenta' : 'Ver mis tareas'}</Link>
          </Button>
          <DialogPrimitive.Close asChild>
            <Button type="button" variant="outline" className="h-11 md:h-9">Cerrar</Button>
          </DialogPrimitive.Close>
        </div>
      </DialogContent>
    </Dialog>
  )
}
