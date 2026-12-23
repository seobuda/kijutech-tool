// Google Ads v2 · Informe al cliente: datos y marco. Preparar es de quien edita; aprobar y enviar, solo del responsable, con
// la misma tarjeta y las mismas comprobaciones de antes. Aquí no sale nada hacia ningún cliente.
import { notFound } from 'next/navigation';
import { MessageDecisionCard } from '@/app/(dashboard)/dashboard/para-ti/decision-cards';
import { checkPermission } from '@/lib/auth/permissions';
import { cn } from '@/lib/utils';
import { hours } from '@/lib/ads/format';
import { asunto, componInforme, leeInforme, partesIniciales, type DatosInforme } from '@/lib/ads/informe-v2';
import { mesDatos, type MesDatos } from '@/lib/ads/mes-datos';
import { nextMonth } from '@/lib/ads/revision-rules';
import { pendingReportDecision } from '@/lib/ads/revision-store';
import { monthLabel } from '@/lib/ads/revision';
import { Fold } from '../../../fold';
import { ViewSelect } from '../../../_ui/view-select';
import { Aviso, Pantalla, Titulo, Vacio } from '../../../_ui/v2';
import { approveReport, rejectReport } from '../mes/decision-actions';
import { originSummary, OrigenLeads } from '../mes/mes-view';
import { CopyButton, TimeLogForm } from '../revision-ui';
import { Editor } from './editor';

/** `null` mientras el mes no esté acabado, maduro y completo: no se escribe un informe con cifras a medias. */
function datosDe(d: MesDatos): DatosInforme | null {
  const v = d.cierre;
  const c = v.computed.close;
  if (c.status !== 'ready' || v.computed.blockedReason) return null;
  const s = v.computed.split;
  // Con el mes cerrado el total queda fijado, pero Google puede corregir después el reparto: si ya no suma lo mismo, no se enseña.
  const cuadra = s.status === 'ready' && Math.abs(s.nonBrand.conversions + s.brand.conversions + s.automatic.conversions - c.conversions) < 0.5;
  return {
    tipo: d.cuenta.tipo, mes: v.monthLabel.split(' de ')[0], mesSiguiente: monthLabel(nextMonth(v.month)).split(' de ')[0], cliente: d.cuenta.cliente ?? d.cuenta.nombre, moneda: d.cuenta.moneda,
    gasto: c.spend, resultados: c.conversions, coste: c.cpl, referencia: v.computed.targetCpl, medicionRota: v.computed.measurementBroken,
    origen: s.status === 'ready' && s.termsAvailable && (v.stored?.status !== 'cerrado' || cuadra) ? { nuevos: s.nonBrand.conversions, marca: s.brand.conversions, automatica: s.automatic.conversions } : null,
    prevision: d.previsionSiguiente, pendientes: v.computed.asks.lines
  };
}

function Pasos({ actual }: { actual: 1 | 2 | 3 }) {
  return (
    <ol aria-label="Estado del informe" className="flex flex-wrap gap-2">
      {['Borrador', 'Lo revisa tu responsable', 'Enviado'].map((t, i) => (
        <li key={t} aria-current={actual === i + 1 ? 'step' : undefined} className={cn('rounded-full px-3 py-1.5 text-xs font-semibold', actual === i + 1 ? 'bg-brand text-brand-foreground' : 'bg-secondary text-muted-foreground')}>{i + 1} · {t}</li>
      ))}
    </ol>
  );
}

export async function InformePantalla({ tenantId, accountId, pedido }: { tenantId: string; accountId: string; pedido: string | null }) {
  const [d, canEdit, isAdmin] = await Promise.all([
    mesDatos(tenantId, accountId, pedido),
    checkPermission('edit').then((r) => r.ok),
    checkPermission('admin').then((r) => r.ok)
  ]);
  if (!d) notFound();
  const v = d.cierre;
  const r = v.report;
  const datos = datosDe(d);
  const bloqueo = v.computed.blockedReason;
  const enRevision = r.status === 'en_aprobacion' && r.messageStatus !== 'fallido';
  const porDecidir = isAdmin && enRevision && r.messageStatus === 'pendiente_aprobacion' && !bloqueo && !v.simulated;
  const decision = porDecidir ? await pendingReportDecision(tenantId, v.accountId, v.month).catch(() => null) : null;
  // Lo escrito por una persona se respeta: con el formato nuevo se puede editar por partes; si no, como texto entero.
  const guardado = r.status !== 'sin_guardar' && (r.edited || r.status === 'en_aprobacion');
  const partes = datos ? (guardado ? leeInforme(datos, r.body) : partesIniciales(datos)) : null;
  const inicial = {
    asunto: guardado || !datos ? r.subject : asunto(datos),
    partes,
    texto: guardado || !datos ? r.body : componInforme(datos, partesIniciales(datos))
  };
  const base = `/dashboard/ads/cuentas/${accountId}`;
  const noSePuede = v.simulated ? 'La cuenta es simulada: puedes copiar el informe, pero no se envía a nadie.' : !v.hasClient ? 'La cuenta no tiene cliente: no hay a quién enviarlo.' : bloqueo;
  // El primero es el mes en curso: todavía no tiene informe.
  const meses = d.mes.months.slice(1);
  return (
    <Pantalla>
      <Titulo
        contexto={`${d.cuenta.nombre} · ${v.monthLabel}`}
        acciones={
          <>
            <ViewSelect label="Mes" value={v.month} options={meses.map((m) => ({ value: m.value, label: m.label, href: `${base}/informe?mes=${m.value}` }))} />
            <Pasos actual={r.messageStatus === 'enviado' ? 3 : enRevision ? 2 : 1} />
          </>
        }
      >
        Informe al cliente
      </Titulo>
      {r.messageStatus === 'fallido' && <Aviso titulo="El envío falló.">Tu responsable puede reintentarlo con el texto aprobado. Si lo corriges, hay que aprobarlo otra vez.</Aviso>}
      {r.messageStatus === 'rechazado' && r.status === 'borrador' && <Aviso titulo="Tu responsable lo ha devuelto.">Corrígelo y vuelve a pasárselo.</Aviso>}
      {porDecidir && (
        <section aria-label="Aprobar el informe" className="space-y-2">
          {decision ? (
            <ul>
              <MessageDecisionCard key={decision.fingerprint} c={decision} approveAction={approveReport.bind(null, v.accountId, v.month, decision.fingerprint)} rejectAction={rejectReport.bind(null, v.accountId, v.month, decision.fingerprint)} />
            </ul>
          ) : (
            <p role="alert" className="text-sm text-destructive">No se pudo comprobar el informe o sus destinatarios. Revisa los contactos del cliente antes de aprobar.</p>
          )}
        </section>
      )}
      {!datos && !guardado ? (
        <Vacio titulo="El informe todavía no se puede preparar">{bloqueo ?? 'El mes aún no ha terminado.'}</Vacio>
      ) : (
        <Editor
          key={`${v.month}:${r.generatedAt ?? ''}:${r.status}`}
          accountId={v.accountId} month={v.month} cliente={d.cuenta.cliente} datos={datos} inicial={inicial}
          anotaciones={v.computed.value.lines} automatico={r.edited ? null : r.body || null} canEdit={canEdit && !enRevision} esResponsable={isAdmin} guardado={guardado} noSePuede={noSePuede}
          envioFallido={r.status === 'en_aprobacion' && r.messageStatus === 'fallido'}
          reunion={v.meeting}
        />
      )}
      <Fold id="valor" title="Qué hicimos, según Brain" summary={`${v.computed.value.lines.length} anotaciones · ${hours(v.computed.value.minutes)} registradas`}>
        <ul className="list-disc space-y-1 pl-5 text-sm">{v.computed.value.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        {v.computed.value.outside.length > 0 && (
          <>
            <h3 className="mt-3 text-sm font-semibold">Fuera de la cuenta</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm">{v.computed.value.outside.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </>
        )}
        {canEdit && <div className="mt-4 border-t pt-3"><TimeLogForm accountId={v.accountId} /></div>}
      </Fold>
      <Fold id="origen" title="De dónde vienen, con su gasto" summary={originSummary(v)}>
        <OrigenLeads v={v} />
      </Fold>
      {!datos && guardado && <CopyButton text={v.meeting} label="Copiar la ficha de la reunión" />}
    </Pantalla>
  );
}
