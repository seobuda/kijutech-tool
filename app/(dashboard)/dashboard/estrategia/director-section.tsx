'use client';

// Director de cuenta (M3): la estrategia trimestral del cliente. Punto focal: la tesis vigente y cómo se reparten las
// horas. La propuesta se decide en la tarjeta de Enric (Para ti); aquí se ve y se pide la siguiente (admin).
import { useCallback, useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { Compass } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/page';
import { getDirectionsAction, prepareDirectionAction } from '@/lib/estrategia/actions';
import type { DirectionView } from '@/lib/estrategia/director-rules';

const STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  aprobada: { label: 'Aprobada', tone: 'neutral' },
  propuesta: { label: 'Esperando a Enric', tone: 'warning' },
  preparando: { label: 'Preparando', tone: 'neutral' },
  cambios: { label: 'Cambios pedidos', tone: 'warning' },
  rechazada: { label: 'Rechazada', tone: 'danger' },
  sustituida: { label: 'Sustituida', tone: 'neutral' },
  fallida: { label: 'Falló', tone: 'danger' }
};

export function DirectorSection({ clientId, isAdmin }: { clientId: string; isAdmin: boolean }) {
  const [rows, setRows] = useState<DirectionView[] | null>(null);
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [reason, setReason] = useState('');
  const [pending, start] = useTransition();
  const load = useCallback(() => {
    start(async () => {
      const r = await getDirectionsAction(clientId);
      if (r.ok) {
        setRows(r.rows);
        setOn(r.on);
      } else setMsg({ ok: false, text: r.error });
    });
  }, [clientId]);
  useEffect(load, [load]);
  // Mientras se prepara, se refresca sola cada 20 s (revisor: se quedaba en «Preparando» hasta recargar).
  const preparing = rows?.some((r) => r.status === 'preparando') ?? false;
  useEffect(() => {
    if (!preparing) return;
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [preparing, load]);

  if (!rows) return msg ? <p role="alert" className="text-sm text-destructive">{msg.text}</p> : <Skeleton className="h-40 w-full" />;
  // Se ven a la vez la que rige y la que espera a Enric (diseño), para comparar.
  const open = rows.find((r) => r.status === 'propuesta' || r.status === 'preparando') ?? null;
  const current = rows.find((r) => r.current) ?? null;
  const shown = [open, current].filter((x): x is DirectionView => Boolean(x));
  const main = shown[0] ?? rows[0];
  const rest = rows.filter((r) => !shown.includes(r) && r !== main).slice(0, 6);

  const prepare = () =>
    start(async () => {
      const r = await prepareDirectionAction(clientId, reason.trim() || null);
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) setReason('');
      load();
    });

  return (
    <div className="space-y-4">
      {!main ? (
        <EmptyState icon={Compass} title="Sin estrategia del trimestre" description={on ? 'Pídela y llegará a Enric para aprobarla.' : 'Enciende el proceso «Director de cuenta» en la sección Seguimiento.'} />
      ) : (
        (shown.length ? shown : [main]).map((d) => <Direction key={d.id} d={d} />)
      )}

      {isAdmin && on && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border p-4">
          <label className="min-w-64 flex-1 text-sm">
            <span className="mb-1 block font-medium">Motivo (opcional)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className="w-full rounded-md border px-3 py-2 text-sm" placeholder="Por ejemplo: el cliente abre una tienda nueva" />
          </label>
          <Button onClick={prepare} disabled={pending}>
            Preparar estrategia
          </Button>
        </div>
      )}
      {/* «Preparando…» solo mientras se prepara (recorrido del 14 dic: seguía visible con la estrategia ya hecha). */}
      {msg && (!msg.ok || preparing) && (
        <p role={msg.ok ? 'status' : 'alert'} className={msg.ok ? 'text-sm text-emerald-700' : 'text-sm text-destructive'}>
          {msg.text}
        </p>
      )}

      {rest.length > 0 && (
        <details className="rounded-lg border p-4 text-sm">
          <summary className="cursor-pointer font-medium">Versiones anteriores ({rest.length})</summary>
          <ul className="mt-3 divide-y">
            {rest.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <span className="w-24 font-medium">
                  {r.quarter} · v{r.version}
                </span>
                <Badge tone={STATUS[r.status]?.tone ?? 'neutral'}>{STATUS[r.status]?.label ?? r.status}</Badge>
                {r.reason && <span className="text-muted-foreground">{r.reason}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Direction({ d }: { d: DirectionView }) {
  const st = d.current ? { label: 'Vigente', tone: 'success' as const } : STATUS[d.status] ?? { label: d.status, tone: 'neutral' as const };
  const c = d.content;
  const fails = d.checks.filter((x) => !x.ok);
  return (
    <section className="space-y-3 rounded-lg border p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">
          Estrategia {d.quarter} · v{d.version}
        </h3>
        <Badge tone={st.tone}>{st.label}</Badge>
        {fails.length > 0 && d.status === 'propuesta' && <Badge tone="danger">{fails.length} con fallo</Badge>}
        {d.status === 'propuesta' && (
          <Link href="/dashboard/para-ti" className="text-sm underline">
            Decidir en Para ti
          </Link>
        )}
      </div>
      {d.status === 'fallida' && d.error && <p className="text-sm text-destructive">{d.error}</p>}
      {c && (
        <>
          <p className="text-lg font-medium">{c.tesis}</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {c.lineas.map((l, i) => (
              <li key={i} className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                <span className="font-medium capitalize">{l.servicio}</span> · {l.horasMes} h/mes
                <span className="block text-muted-foreground">{l.objetivo}</span>
              </li>
            ))}
          </ul>
          {c.limites.noHacer.length > 0 && <p className="text-sm">No hacer: {c.limites.noHacer.join(' · ')}</p>}
          <p className="text-sm text-muted-foreground">
            {d.reviewNote ?? 'Sin segunda revisión de calidad.'} {fails.length ? '' : 'Comprobaciones en regla.'}
          </p>
          {/* Lo que falla, a la vista (antes solo «1 con fallo» y el detalle dentro de «Ver por qué»). */}
          {fails.length > 0 && (
            <ul className="list-disc pl-5 text-sm text-destructive">
              {fails.map((x) => (
                <li key={x.key + x.detail}>{x.detail}</li>
              ))}
            </ul>
          )}
          <details className="text-sm">
            <summary className="cursor-pointer">Ver por qué</summary>
            <div className="mt-2 space-y-2">
              <p>{c.resumen}</p>
              {c.diagnostico.length > 0 && <ul className="list-disc pl-5">{c.diagnostico.map((x, i) => <li key={i}>{x}</li>)}</ul>}
              {c.hipotesis.length > 0 && <p>Hipótesis: {c.hipotesis.join(' · ')}</p>}
              {c.riesgos.length > 0 && <p>Riesgos: {c.riesgos.join(' · ')}</p>}
              {c.alternativaDescartada && <p>Descartado: {c.alternativaDescartada.que}. {c.alternativaDescartada.porque}</p>}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
