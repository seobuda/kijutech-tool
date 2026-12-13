'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { savePilotsAction, saveTrapEveryAction } from '@/lib/operaciones/cabina-actions';
import { brandBtn, MsgLine, useRun } from '../../clientes/ui';

type Slot = { titular: number | null; suplente: number | null };

export function PilotsForm({ families, initial, people }: { families: { key: string; label: string }[]; initial: Record<string, Slot>; people: { id: number; name: string }[] }) {
  const { run, pending, msg } = useRun();
  const [map, setMap] = useState<Record<string, Slot>>(initial);
  const set = (f: string, k: keyof Slot, v: string) => setMap((m) => ({ ...m, [f]: { ...m[f], [k]: v ? Number(v) : null } }));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => savePilotsAction(map), 'Pilotos guardados');
      }}
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="pb-2 font-medium">Familia</th>
            <th className="pb-2 font-medium">Titular</th>
            <th className="pb-2 font-medium">Suplente</th>
          </tr>
        </thead>
        <tbody>
          {families.map((f) => (
            <tr key={f.key}>
              <td className="py-1.5 pr-3 font-medium">{f.label}</td>
              {(['titular', 'suplente'] as const).map((k) => (
                <td key={k} className="py-1.5 pr-3">
                  <select aria-label={`${k === 'titular' ? 'Titular' : 'Suplente'} de ${f.label}`} value={map[f.key]?.[k] ?? ''} onChange={(e) => set(f.key, k, e.target.value)} className="h-8 w-full rounded-md border bg-card px-2">
                    <option value="">— Nadie —</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <Button type="submit" size="sm" className={brandBtn} disabled={pending}>
        Guardar pilotos
      </Button>
      <MsgLine msg={msg} />
    </form>
  );
}

export function TrapEveryForm({ initial }: { initial: number }) {
  const { run, pending, msg } = useRun();
  const [v, setV] = useState(String(initial));
  const id = useId();
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => saveTrapEveryAction(Number(v)), 'Guardado');
      }}
    >
      <div>
        <label htmlFor={id} className="text-xs text-muted-foreground">
          Una trampa cada (decisiones; 0 = apagadas)
        </label>
        <input id={id} type="number" min={0} max={500} value={v} onChange={(e) => setV(e.target.value)} className="mt-0.5 h-8 w-28 rounded-md border bg-card px-2 text-sm" />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        Guardar
      </Button>
      <MsgLine msg={msg} />
    </form>
  );
}
