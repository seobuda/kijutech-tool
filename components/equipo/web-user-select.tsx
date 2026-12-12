'use client';

// Usuario de la herramienta de una persona del equipo (solo administración): enlaza la ficha (importada de ClickUp) con el
// usuario con el que entra en el panel. Sin ese enlace no recibe avisos ni aprueba desde la web (12 dic 2026: Eury salía
// «sin usuario» en los avisos de Google Ads y la opción solo estaba en Operaciones → Fichas). Se guarda al elegirlo.
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setProfileWebUser } from '@/lib/operaciones/profile-actions';
import { singleSuggestion } from '@/lib/equipo/web-users';

export type WebUserOption = { id: number; label: string; suggested: boolean };

export function WebUserSelect({ profileId, value, options }: { profileId: string; value: number | null; options: WebUserOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [current, setCurrent] = useState<number | null>(value);
  const sorted = [...options].sort((a, b) => Number(b.suggested) - Number(a.suggested) || a.label.localeCompare(b.label, 'es'));
  const suggestion = current === null ? singleSuggestion(sorted) : null;
  const save = (v: number | null) =>
    start(async () => {
      const before = current;
      setCurrent(v);
      const res = await setProfileWebUser(profileId, v);
      if (!res.ok) setCurrent(before);
      setMsg(res.ok ? { ok: true, text: v ? 'Usuario enlazado.' : 'Usuario desenlazado.' } : { ok: false, text: res.error });
      if (res.ok) router.refresh();
    });
  if (options.length === 0 && current === null)
    return (
      <p className="text-sm text-muted-foreground">
        Sin usuario de la herramienta: créalo en{' '}
        <a className="underline underline-offset-2" href="/dashboard/usuarios">
          Usuarios
        </a>{' '}
        y vuelve aquí para enlazarlo.
      </p>
    );
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor="web-user" className="text-sm text-muted-foreground">
        Usuario de la herramienta
      </label>
      <select
        id="web-user"
        value={current ?? ''}
        disabled={pending}
        onChange={(e) => save(e.target.value ? Number(e.target.value) : null)}
        className="h-9 max-w-72 rounded-md border bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring"
      >
        <option value="">Sin usuario</option>
        {sorted.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
            {o.suggested ? ' · coincide' : ''}
          </option>
        ))}
      </select>
      {suggestion && !msg && (
        <button type="button" disabled={pending} onClick={() => save(suggestion.id)} className="text-sm font-medium underline underline-offset-2 disabled:opacity-50">
          Enlazar con {suggestion.label}
        </button>
      )}
      {msg && (
        <span role="status" className={msg.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>
          {msg.text}
        </span>
      )}
    </div>
  );
}
