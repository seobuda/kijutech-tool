'use client';

// Pantalla principal de leads: interruptor legal y credencial (super_admin), valores (admin), clientes con sus
// interruptores y su estado de captura, plan de saneamiento y, en modo simulado, una demostración de la calidad del lead.
// Lote 6A (U28, U15, U32, «SIMULADO»): los clientes y el saneamiento arriba; la consulta legal, la credencial y los valores
// plegados en «Configuración (administración)» con una línea de estado a la vista; cada mensaje junto a su botón; si los
// leads del CRM de cada cliente están al día; y el aviso de modo simulado.
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Settings, ShieldCheck, Upload, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import type { LeadsOverview } from '@/lib/ads/lead-views';
import type { PlanView } from '@/lib/ads/lead-measure';
import type { MeasIssue } from '@/lib/ads/lead-rules';
import { runLeadUploadsNowAction, saveLeadValuesAction, saveLeadsDmKeyAction, setLeadsLegalAction } from '@/lib/ads/lead-actions';
import { day } from '@/lib/ads/format';
import { FlashAt, PlanPanel, QualityPanel, SimBanner, pct, type Msg } from './leads-ui';

export function LeadsOverviewView({ view, plan, canEdit, isAdmin, isSuper }: { view: LeadsOverview; plan: { rows: PlanView[]; standing: MeasIssue[] }; canEdit: boolean; isAdmin: boolean; isSuper: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Msg>(null);
  const [note, setNote] = useState(view.legal.note ?? '');
  const [key, setKey] = useState('');
  const [vals, setVals] = useState(view.values);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string, at: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: okText, at } : { ok: false, text: r.error ?? 'Error', at });
      if (r.ok) router.refresh();
    });

  return (
    <div className="space-y-6">
      {view.simulated && <SimBanner text="Google Ads está en modo simulado: la demostración de abajo usa datos inventados. Los clientes de la tabla son los reales con cuenta de Google Ads o GoHighLevel." />}
      <p role="status" className={view.legal.done ? 'flex items-center gap-1.5 text-sm text-muted-foreground' : 'flex items-center gap-1.5 text-sm text-warning-strong'}>
        <ShieldCheck className="size-4 shrink-0" aria-hidden />
        {view.legal.done
          ? `Consulta legal hecha${view.legal.at ? ` el ${day(view.legal.at)}` : ''}: cada cliente se activa por separado.`
          : 'Consulta legal sin hacer: todo está apagado (no se guarda ni se sube nada). La marca un super_admin en «Configuración (administración)», al final.'}
      </p>

      <Section
        title="Clientes"
        description="Clientes con cuenta de Google Ads o con GoHighLevel conectado. La fuga del identificador de clic se calcula con datos sin información personal, aunque el cliente no esté autorizado."
        summary={view.clients.length ? <ClientsSummary clients={view.clients} /> : undefined}
        actions={<Users className="size-4 text-muted-foreground" aria-hidden />}
      >
        {!view.clients.length ? (
          <EmptyState title="Ningún cliente con Google Ads ni GoHighLevel" description="Vincula una cuenta de Google Ads a la ficha del cliente o conecta su GoHighLevel (ficha → Conexiones)." />
        ) : (
          // ADS-17-RESTO: altura acotada con la cabecera fija (patrón de la Cartera, PA-12).
          <div className="-m-5 max-h-[60dvh] overflow-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <caption className="sr-only">Clientes con leads de Google Ads</caption>
              <thead className="sticky top-0 z-10 bg-card text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-2 pl-5 pr-2 font-medium">Cliente</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Autorizado</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Sector</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Captura</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Fuga del identificador</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Leads del CRM</th>
                  <th scope="col" className="py-2 pr-2 font-medium">Lista</th>
                  <th scope="col" className="py-2 pr-5 font-medium">Subida</th>
                </tr>
              </thead>
              <tbody>
                {view.clients.map((c) => (
                  <tr key={c.clientId} className="border-b last:border-b-0">
                    <td className="py-1.5 pl-5 pr-2">
                      <Link className="font-medium underline-offset-2 hover:underline" href={`/dashboard/ads/leads/${c.clientId}`}>
                        {c.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {c.accounts} {c.accounts === 1 ? 'cuenta' : 'cuentas'} de Ads · {c.hasGhl ? 'GoHighLevel conectado' : 'sin GoHighLevel'}
                      </div>
                    </td>
                    <td className="py-1.5 pr-2">{c.authorized ? <Badge tone="success">Sí</Badge> : c.revokedAt ? <Badge tone="warning">Retirada</Badge> : <Badge>No</Badge>}</td>
                    <td className="py-1.5 pr-2">
                      {c.sensitive === true ? <Badge tone="danger">Sensible</Badge> : c.sensitive === false ? <Badge tone="success">No sensible</Badge> : <Badge tone="warning">Sin revisar{c.sensitiveSuggested ? ' (parece sensible)' : ''}</Badge>}
                    </td>
                    <td className="py-1.5 pr-2">{c.gate.capture ? (c.captureVerifiedAt ? <Badge tone="success">Verificada</Badge> : <Badge tone="info">Guardando</Badge>) : <Badge>Apagada</Badge>}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{c.leak.enough ? <span className={c.leak.signal ? 'text-warning-strong' : ''}>{pct(c.leak.rate)} sin id. ({c.leak.google} de Google)</span> : <span className="text-muted-foreground">pocos leads</span>}</td>
                    <td className="py-1.5 pr-2 text-xs">
                      {!c.crm ? <span className="text-muted-foreground">sin CRM</span> : c.crm.state === 'al_dia' ? <Badge tone="success">al día</Badge> : <span className="text-warning-strong">{c.crm.text}</span>}
                    </td>
                    <td className="py-1.5 pr-2">{c.gate.weeklyList ? <Badge tone="info">Activa</Badge> : <Badge>No</Badge>}</td>
                    <td className="py-1.5 pr-5">{c.uploadEnabled ? <Badge tone="warning">Encendida</Badge> : <Badge>Apagada</Badge>}</td>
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

      {/* U28: lo de administración, plegado al final (abierto mientras la consulta legal no esté hecha y lo vea un super_admin). */}
      <details className="rounded-xl border bg-card shadow-xs" open={!view.legal.done && isSuper}>
        <summary className="flex cursor-pointer items-center gap-2 px-5 py-4 text-[15px] font-semibold">
          <Settings className="size-4 text-muted-foreground" aria-hidden /> Configuración (administración)
          <span className="text-sm font-normal text-muted-foreground">· consulta legal, credencial de subida y valores</span>
        </summary>
        <div className="space-y-6 border-t p-5">
          <div className="space-y-3 text-sm">
            <h3 className="font-semibold">Interruptor de la cuenta: consulta legal</h3>
            <p className="text-muted-foreground">Mientras no esté marcado, no se guarda ningún identificador de clic, no se preparan listas y no se sube nada a Google, en ningún cliente. Lo marca un super_admin cuando la asesoría haya contestado (contrato de encargo, cláusula de IA, supresión, sector sensible).</p>
            {isSuper && <Input placeholder="Con qué asesoría y cuándo (obligatorio para marcarla)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Nota de la consulta legal" />}
            <div className="flex items-center gap-3">
              <Switch aria-label="Consulta legal hecha" checked={view.legal.done} disabled={pending || !isSuper} onCheckedChange={(v) => run(() => setLeadsLegalAction(v, note), v ? 'Consulta legal marcada: ya se puede autorizar a cada cliente.' : 'Paquete de leads apagado.', 'legal')} />
              <span>{view.legal.done ? `Hecha · ${view.legal.by ?? ''} · ${view.legal.at?.slice(0, 10) ?? ''}` : 'No hecha: todo apagado.'}</span>
            </div>
            {!isSuper && <p className="text-xs text-muted-foreground">Solo un super_admin puede cambiarlo.</p>}
            <FlashAt msg={msg} at="legal" />
          </div>

          <div className="space-y-2 text-sm">
            <h3 className="flex items-center gap-1.5 font-semibold">
              <Upload className="size-4 text-muted-foreground" aria-hidden /> Subida a Google: credencial aparte
            </h3>
            <p className="text-muted-foreground">La Data Manager API usa una cuenta de servicio SOLO para subir conversiones, con acceso a las cuentas autorizadas y no a la MCC (la de lectura de Google Ads no se reutiliza). Darle ese acceso es decisión de Enric.</p>
            <p>{view.dmKeyHint ? `Guardada: ${view.dmKeyHint}` : 'Sin credencial: la subida no puede funcionar.'}</p>
            {isSuper && (
              <>
                <textarea className="min-h-20 w-full rounded-md border bg-background p-2 font-mono text-xs" placeholder="Pega el JSON de la cuenta de servicio de la Data Manager API" value={key} onChange={(e) => setKey(e.target.value)} aria-label="Credencial de la Data Manager API" />
                <div className="flex gap-2">
                  <Button size="sm" disabled={pending || !key.trim()} onClick={() => run(() => saveLeadsDmKeyAction(key), 'Credencial guardada (cifrada).', 'credencial')}>
                    Guardar
                  </Button>
                  {view.dmKeyHint && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm('¿Quitar la credencial de subida? La subida dejará de funcionar en todos los clientes.')) run(() => saveLeadsDmKeyAction(null), 'Credencial quitada.', 'credencial');
                      }}
                    >
                      Quitar
                    </Button>
                  )}
                </div>
              </>
            )}
            {isAdmin && (
              <Button size="sm" variant="outline" disabled={pending || !view.legal.done} onClick={() => run(() => runLeadUploadsNowAction(), 'Subida ejecutada: mira el estado en cada cliente.', 'credencial')}>
                Subir ahora (solo clientes con todo encendido)
              </Button>
            )}
            <FlashAt msg={msg} at="credencial" />
          </div>

          {isAdmin && (
            <div className="space-y-2 text-sm">
              <h3 className="font-semibold">Valores</h3>
              <p className="text-muted-foreground">Conservación del enlace lead ↔ clic, cuentas por semana del saneamiento y valor del lead cualificado al subirlo.</p>
              <div className="grid gap-3 sm:grid-cols-4">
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
              <Button size="sm" disabled={pending} onClick={() => run(() => saveLeadValuesAction(vals), 'Valores guardados.', 'valores')}>
                Guardar valores
              </Button>
              <FlashAt msg={msg} at="valores" />
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

/**
 * ADS-17-RESTO: qué pide atención en la tabla de clientes, sin abrirla fila a fila. Solo recuentos (ningún dato de un
 * lead); va dentro del `<p>` del resumen de la sección, así que solo lleva elementos en línea.
 */
function ClientsSummary({ clients }: { clients: LeadsOverview['clients'] }) {
  const unreviewed = clients.filter((c) => c.sensitive === null).length;
  const leaking = clients.filter((c) => c.leak.enough && c.leak.signal).length;
  const crmLate = clients.filter((c) => c.crm && c.crm.state !== 'al_dia').length;
  const authorized = clients.filter((c) => c.authorized).length;
  const parts = [
    `${clients.length} ${clients.length === 1 ? 'cliente' : 'clientes'} · ${authorized} ${authorized === 1 ? 'autorizado' : 'autorizados'}`,
    unreviewed ? `${unreviewed} con sector sin revisar` : null,
    leaking ? `${leaking} con fuga del identificador` : null,
    crmLate ? `${crmLate} con el CRM atrasado` : null
  ].filter(Boolean);
  return <span className={unreviewed || leaking || crmLate ? 'text-warning-strong' : undefined}>{parts.join(' · ')}</span>;
}
