'use client';

import { useState, useTransition, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { boton } from '@/components/ui/piezas';
import { saveSeoSettingsAction } from '@/lib/seo/tareas-actions';

type Valores = { seoAssigneeId: string | null; articlesAssigneeId: string | null; imageProvider: string; imageBudgetUsd: number; autoDraft: boolean };
const campo = 'mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base font-normal';

export function AjustesCliente({ projectId, nombre, personas, inicial, demo }: { projectId: string; nombre: string; personas: { id: string; name: string }[]; inicial: Valores; demo: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendiente, start] = useTransition();
  const de = (id: string | null) => personas.find((p) => p.id === id)?.name;
  const guardar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    start(async () => {
      const r = await saveSeoSettingsAction(projectId, { seoAssigneeId: String(d.get('seo') ?? '') || null, articlesAssigneeId: String(d.get('articulos') ?? '') || null, imageProvider: String(d.get('imagenes')), imageBudgetUsd: Number(String(d.get('tope')).replace(',', '.')), autoDraft: d.get('auto') === 'on' }).catch(() => ({ ok: false as const, error: 'No se pudo conectar. Prueba otra vez.' }));
      setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
      router.refresh();
    });
  };
  const persona = (name: string, label: string, v: string | null) => (
    <label>{label}<select name={name} defaultValue={v ?? ''} className={campo}><option value="">{name === 'seo' ? 'El de la ficha del cliente' : 'El mismo que SEO'}</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  );
  return (
    <details className="rounded-xl border bg-card px-5">
      <summary className="flex min-h-12 cursor-pointer flex-wrap items-center justify-between gap-x-4 py-2"><span className="font-semibold">{nombre}</span><span className="text-sm text-muted-foreground">SEO: {de(inicial.seoAssigneeId) ?? 'el de su ficha'} · Artículos: {de(inicial.articlesAssigneeId) ?? de(inicial.seoAssigneeId) ?? 'el mismo'}</span></summary>
      <form onSubmit={guardar} className="grid gap-4 pt-1 pb-5 text-sm font-medium sm:grid-cols-2">
        {persona('seo', 'Responsable de SEO', inicial.seoAssigneeId)}
        {persona('articulos', 'Responsable de artículos', inicial.articlesAssigneeId)}
        <label>Imágenes de los artículos<select name="imagenes" defaultValue={inicial.imageProvider} className={campo}><option value="ninguno">Las pone una persona</option><option value="gemini">Gemini (de pago)</option>{demo && <option value="simulado">Simuladas (DEMO)</option>}</select></label>
        <label>Tope de imágenes al mes, en $ <span className="font-normal text-muted-foreground">(0: no se genera nada)</span><input name="tope" type="number" step="0.5" min={0} max={200} defaultValue={inicial.imageBudgetUsd} className={campo} /></label>
        <label className="flex min-h-11 items-center gap-2 sm:col-span-2"><input name="auto" type="checkbox" defaultChecked={inicial.autoDraft} className="size-5 accent-[var(--brand)]" />Dejar el borrador en la web al pasar el control. Publicar sigue siendo cosa vuestra.</label>
        <div className="space-y-2 sm:col-span-2"><button type="submit" disabled={pendiente} className={boton('principal')}>{pendiente ? 'Guardando…' : 'Guardar'}</button>{msg && <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-success' : 'text-destructive'}>{msg.text}</p>}</div>
      </form>
    </details>
  );
}
