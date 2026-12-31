'use client';

import { useActionState, useState } from 'react';
import type { ActionState } from '@/lib/auth/middleware';
import { boton } from '@/components/ui/piezas';
import { changeRoleAction } from './actions';
import { ROLES } from './roles';

/** El rol de una persona, con su botón de guardar: elegir en la lista no cambia nada por sí solo. */
export function CambiarRol({ userId, nombre, rol }: { userId: number; nombre: string; rol: string | null }) {
  const [state, accion, pendiente] = useActionState<ActionState, FormData>(changeRoleAction, {});
  const [elegido, setElegido] = useState(rol ?? '');
  return (
    <form action={accion} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="userId" value={userId} />
      <select name="role" aria-label={`Rol de ${nombre}`} value={elegido} onChange={(e) => setElegido(e.target.value)} className="min-h-11 rounded-lg border bg-background px-3 text-sm">
        {!rol && <option value="" disabled>Sin rol (sin acceso)</option>}
        {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label.split(' (')[0]}</option>)}
      </select>
      {elegido !== (rol ?? '') && <button type="submit" disabled={pendiente || !elegido} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar'}</button>}
      {(state.error || state.success) && <span role={state.error ? 'alert' : 'status'} className={`text-sm ${state.error ? 'text-destructive' : 'text-success'}`}>{state.error ?? state.success}</span>}
    </form>
  );
}
