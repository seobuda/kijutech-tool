'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { boton } from '@/components/ui/piezas';
import { ensayarAction } from '@/lib/web/runs-actions';

const CAMPO = 'min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-sm';
/** Encarga cualquier trabajo a una web de pruebas. Solo lo ve un administrador. */
export function Ensayar({ webs, trabajos }: { webs: { id: string; nombre: string; dominio: string }[]; trabajos: { key: string; accion: string }[] }) {
  const router = useRouter();
  const [web, setWeb] = useState(webs[0].id);
  const [trabajo, setTrabajo] = useState('');
  const pagina = (id: string) => `{ "pages": [{ "url": "https://${webs.find((w) => w.id === id)!.dominio}/" }] }`;
  const [datos, setDatos] = useState(pagina(webs[0].id));
  const [error, setError] = useState<string | null>(null);
  const [va, empezar] = useTransition();
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        empezar(async () => {
          const r = await ensayarAction(web, trabajo, datos).catch(() => null);
          if (r?.ok) router.push(`/dashboard/webs/trabajos/${r.id}`);
          else setError(r?.error ?? 'No se pudo encargar.');
        });
      }}
    >
      <label className="space-y-1 text-sm font-medium">Web de pruebas
        <select value={web} onChange={(e) => { if (datos === pagina(web)) setDatos(pagina(e.target.value)); setWeb(e.target.value); }} className={CAMPO}>{webs.map((w) => <option key={w.id} value={w.id}>{w.nombre}</option>)}</select>
      </label>
      <label className="space-y-1 text-sm font-medium">Trabajo
        <select required value={trabajo} onChange={(e) => setTrabajo(e.target.value)} className={CAMPO}><option value="">Elige uno</option>{trabajos.map((t) => <option key={t.key} value={t.key}>{t.accion} ({t.key})</option>)}</select>
      </label>
      <label className="space-y-1 text-sm font-medium sm:col-span-2">Datos del encargo
        <textarea required rows={4} spellCheck={false} value={datos} onChange={(e) => setDatos(e.target.value)} className={`${CAMPO} font-mono`} />
      </label>
      {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
      <button disabled={va} className={`${boton('principal')} justify-self-start`}>{va ? 'Encargando…' : 'Ensayar'}</button>
    </form>
  );
}
