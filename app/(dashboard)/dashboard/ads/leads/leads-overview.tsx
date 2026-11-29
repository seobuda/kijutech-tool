'use client';

// Pantalla principal de leads: interruptor legal y credencial (super_admin), valores (admin), clientes con sus
// interruptores y su estado de captura, plan de saneamiento y, en modo simulado, una demostración de la calidad del lead.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldCheck, Upload, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import type { LeadsOverview } from '@/lib/ads/lead-views';
import type { PlanView } from '@/lib/ads/lead-measure';
import type { MeasIssue } from '@/lib/ads/lead-rules';
import { runLeadUploadsNowAction, saveLeadValuesAction, saveLeadsDmKeyAction, setLeadsLegalAction } from '@/lib/ads/lead-actions';
import { Flash, PlanPanel, QualityPanel, pct, type Msg } from './leads-ui';

export function LeadsOverviewView({ view, plan, canEdit, isAdmin, isSuper }: { view: LeadsOverview; plan: { rows: PlanView[]; standing: MeasIssue[] }; canEdit: boolean; isAdmin: boolean; isSuper: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [note, setNote] = useState(view.legal.note ?? '');
  const [key, setKey] = useState('');
  const [vals, setVals] = useState(view.values);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? 'Error' });
      if (r.ok) router.refresh();
    });

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <Section
        title="Interruptor de la cuenta: consulta legal"
        description="Mientras no esté marcado, no se guarda ningún identificador de clic, no se preparan listas y no se sube nada a Google, en ningún cliente. Lo marca un super_admin cuando la asesoría haya contestado (contrato de encargo, cláusula de IA, supresión, sector sensible)."
        actions={<ShieldCheck className="size-4 text-muted-foreground" aria-hidden />}
      >
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-3">
            <Switch aria-label="Consulta legal hecha" checked={view.legal.done} disabled={pending || !isSuper} onCheckedChange={(v) => run(() => setLeadsLegalAction(v, note), v ? 'Consulta legal marcada: ya se puede autorizar a cada cliente.' : 'Paquete de leads apagado.')} />
            <span>{view.legal.done ? `Hecha · ${view.legal.by ?? ''} · ${view.legal.at?.slice(0, 10) ?? ''}` : 'No hecha: todo apagado.'}</span>
          </div>
          {isSuper && <Input placeholder="Con qué asesoría y cuándo (obligatorio para marcarla)" value={note} onChange={(e) => setNote(e.target.value)} />}
          {!isSuper && <p className="text-xs text-muted-foreground">Solo un super_admin puede cambiarlo.</p>}
        </div>
      </Section>

      <Section title="Subida a Google: credencial aparte" description="La Data Manager API usa una cuenta de servicio SOLO para subir conversiones, con acceso a las cuentas autorizadas y no a la MCC (la de lectura de Google Ads no se reutiliza). Darle ese acceso es decisión de Enric." actions={<Upload className="size-4 text-muted-foreground" aria-hidden />}>
        <div className="space-y-2 text-sm">
          <p>{view.dmKeyHint ? `Guardada: ${view.dmKeyHint}` : 'Sin credencial: la subida no puede funcionar.'}</p>
          {isSuper && (
            <>
              <textarea className="min-h-20 w-full rounded-md border bg-background p-2 font-mono text-xs" placeholder="Pega el JSON de la cuenta de servicio de la Data Manager API" value={key} onChange={(e) => setKey(e.target.value)} />
              <div className="flex gap-2">
                <Button size="sm" disabled={pending || !key.trim()} onClick={() => run(() => saveLeadsDmKeyAction(key), 'Credencial guardada (cifrada).')}>
                  Guardar
                </Button>
                {view.dmKeyHint && (
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => saveLeadsDmKeyAction(null), 'Credencial quitada.')}>
                    Quitar
                  </Button>
                )}
              </div>
            </>
          )}
          {isAdmin && (
            <Button size="sm" variant="outline" disabled={pending || !view.legal.done} onClick={() => run(() => runLeadUploadsNowAction(), 'Subida ejecutada: mira el estado en cada cliente.')}>
              Subir ahora (solo clientes con todo encendido)
            </Button>
          )}
        </div>
      </Section>

      {isAdmin && (
        <Section title="Valores" description="Conservación del enlace lead ↔ clic, cuentas por semana del saneamiento y valor del lead cualificado al subirlo.">
          <div className="grid gap-3 text-sm sm:grid-cols-4">
            <label>
              Conservación (meses, 3-25)
              <Input type="number" value={vals.retentionMonths} onChange={(e) => setVals({ ...vals, retentionMonths: Number(e.target.value) })} />
            </label>
            <label>
              Saneamiento: cuentas/semana (1-3)
              <Input type="number" value={vals.planPerWeek} onChange={(e) => setVals({ ...vals, planPerWeek: Number(e.target.value) })} />
            </label>
            <label>
              Valor del cualificado
              <Input type="number" value={vals.qualifiedValue} onChange={(e) => setVals({ ...vals, qualifiedValue: Number(e.target.value) })} />
            </label>
            <label>
              Moneda
              <Input value={vals.currency} onChange={(e) => setVals({ ...vals, currency: e.target.value })} />
            </label>
          </div>
          <Button className="mt-3" size="sm" disabled={pending} onClick={() => run(() => saveLeadValuesAction(vals), 'Valores guardados.')}>
            Guardar valores
          </Button>
        </Section>
      )}

      <Section title="Clientes" description="Clientes con cuenta de Google Ads o con GoHighLevel conectado. La fuga del identificador de clic se calcula con datos sin información personal, aunque el cliente no esté autorizado." actions={<Users className="size-4 text-muted-foreground" aria-hidden />}>
        {!view.clients.length ? (
          <EmptyState title="Ningún cliente con Google Ads ni GoHighLevel" description="Vincula una cuenta de Google Ads a la ficha del cliente o conecta su GoHighLevel (ficha → Conexiones)." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="py-1 pr-2 font-medium">Cliente</th>
                  <th className="py-1 pr-2 font-medium">Autorizado</th>
                  <th className="py-1 pr-2 font-medium">Sector</th>
                  <th className="py-1 pr-2 font-medium">Captura</th>
                  <th className="py-1 pr-2 font-medium">Fuga del identificador</th>
                  <th className="py-1 pr-2 font-medium">Lista</th>
                  <th className="py-1 pr-2 font-medium">Subida</th>
                </tr>
              </thead>
              <tbody>
                {view.clients.map((c) => (
                  <tr key={c.clientId} className="border-t">
                    <td className="py-1.5 pr-2">
                      <Link className="font-medium underline-offset-2 hover:underline" href={`/dashboard/ads/leads/${c.clientId}`}>
                        {c.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {c.accounts} cuenta(s) de Ads · {c.hasGhl ? 'GoHighLevel conectado' : 'sin GoHighLevel'}
                      </div>
                    </td>
                    <td className="py-1.5 pr-2">{c.authorized ? <Badge tone="success">Sí</Badge> : c.revokedAt ? <Badge tone="warning">Retirada</Badge> : <Badge>No</Badge>}</td>
                    <td className="py-1.5 pr-2">
                      {c.sensitive === true ? <Badge tone="danger">Sensible</Badge> : c.sensitive === false ? <Badge tone="success">No sensible</Badge> : <Badge tone="warning">Sin revisar{c.sensitiveSuggested ? ' (parece sensible)' : ''}</Badge>}
                    </td>
                    <td className="py-1.5 pr-2">{c.gate.capture ? (c.captureVerifiedAt ? <Badge tone="success">Verificada</Badge> : <Badge tone="info">Guardando</Badge>) : <Badge>Apagada</Badge>}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{c.leak.enough ? <span className={c.leak.signal ? 'text-warning-strong' : ''}>{pct(c.leak.rate)} sin id. ({c.leak.google} de Google)</span> : <span className="text-muted-foreground">pocos leads</span>}</td>
                    <td className="py-1.5 pr-2">{c.gate.weeklyList ? <Badge tone="info">Activa</Badge> : <Badge>No</Badge>}</td>
                    <td className="py-1.5 pr-2">{c.uploadEnabled ? <Badge tone="warning">Encendida</Badge> : <Badge>Apagada</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <PlanPanel rows={plan.rows} standing={plan.standing} canEdit={canEdit} />

      {view.simDemo && (
        <Section title={`Demostración (simulado): ${view.simDemo.client}`} description="Datos inventados para ver cómo se lee la calidad del lead. Con un cliente real, sale en su página de leads.">
          <QualityPanel q={view.simDemo.quality} />
        </Section>
      )}
    </div>
  );
}
