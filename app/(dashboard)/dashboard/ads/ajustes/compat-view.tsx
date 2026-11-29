'use client';

// Google Ads · Ajustes · sonda de compatibilidad (mejora D2). Cada consulta GAQL de la herramienta con LIMIT 1 contra una
// cuenta: qué pasa, qué falla con el error literal de Google y qué deja sin comprobar. Solo lectura de Google Ads.
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, FlaskConical, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { runAdsCompatProbeAction } from '@/lib/ads/actions';
import type { CompatState, ProbeFamily } from '@/lib/ads/compat';

const FAMILY: Record<ProbeFamily, string> = {
  Q: 'Descarga diaria',
  AQ: 'Auditoría',
  TQ: 'Términos',
  SQ: 'Llamadas y formularios',
  PQ: 'Planificación',
  DQ: 'Diagnóstico',
  WQ: 'Lecturas de la escritura'
};

export function CompatView({ compat, accounts, simulated }: { compat: CompatState | null; accounts: { id: string; label: string }[]; simulated: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [onlyFailed, setOnlyFailed] = useState(Boolean(compat?.failed));
  const rows = useMemo(() => (compat?.results ?? []).filter((r) => !onlyFailed || r.ok !== true), [compat, onlyFailed]);

  const probe = () => {
    if (!window.confirm(`¿Pasar la sonda? Son unas ${compat?.results.length ?? 65} consultas de solo lectura que cuentan en el cupo diario de operaciones.`)) return;
    start(async () => {
      const r = await runAdsCompatProbeAction(accountId || null);
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      router.refresh();
    });
  };

  const criticalFailed = (compat?.results ?? []).filter((r) => r.ok === false && r.critical);

  return (
    <Section
      title="Compatibilidad de las consultas"
      description={`Cada consulta de la herramienta, con LIMIT 1, contra una cuenta: si Google no reconoce un campo, rechaza la consulta entera y deja sin comprobar lo que dependa de ella. Se pasa sola con la primera cuenta y al cambiar la versión de la API; aquí, cuando quieras (unas 65 operaciones del cupo).${simulated ? ' En modo simulado responde el simulador, que «no reconoce» las fechas de campaña con su nombre corto a propósito.' : ''}`}
    >
      <div className="flex flex-wrap items-end gap-3 px-5 py-4">
        {accounts.length > 0 && (
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Cuenta para la sonda</span>
            <select aria-label="Cuenta para la sonda" className="w-full max-w-72 rounded-md border bg-background px-2 py-1.5" value={accountId} disabled={pending} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button variant="outline" onClick={probe} disabled={pending || accounts.length === 0}>
          <FlaskConical aria-hidden /> {pending ? 'Pasando la sonda…' : 'Pasar la sonda'}
        </Button>
        {compat && compat.results.some((r) => r.ok === true) && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyFailed} onChange={(e) => setOnlyFailed(e.target.checked)} /> Solo lo que falla o no se probó
          </label>
        )}
      </div>
      {msg && (
        <p role="status" className={`flex items-start gap-1.5 px-5 pb-3 text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>
          {msg.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>{msg.text}</span>
        </p>
      )}
      {!compat ? (
        <EmptyState
          className="m-5"
          icon={FlaskConical}
          title="La sonda aún no se ha pasado"
          description={accounts.length ? 'Pulsa «Pasar la sonda» para comprobar que Google acepta todas las consultas.' : 'Se pasa sola cuando llegue la primera cuenta de la MCC (guarda la credencial, prueba la conexión y activa la descarga).'}
        />
      ) : (
        <>
          <div className="border-t px-5 py-3 text-sm">
            Última sonda: {new Date(compat.at).toLocaleString('es-ES')} · cuenta {compat.customerId} · API {compat.apiVersion}
            {compat.mode === 'sim' ? ' (simulada)' : ''} · por {compat.by}. <strong>{compat.passed}</strong> de {compat.queries} pasan
            {compat.failed ? (
              <>
                , <strong className="text-destructive">{compat.failed} fallan</strong>
              </>
            ) : null}
            .{compat.preferred.campaign_dates && <> Fechas de campaña: variante «{compat.preferred.campaign_dates === 'date' ? 'start_date' : 'start_date_time'}».</>}
            {!compat.complete && <span className="block text-warning-strong">Incompleta: {compat.stoppedReason}</span>}
            {criticalFailed.length > 0 && (
              <span className="block text-destructive">
                {criticalFailed.length} consulta(s) de la descarga diaria fallan: su fuente queda sin datos y sus reglas dicen «no comprobado» hasta corregir el campo.
              </span>
            )}
          </div>
          {rows.length === 0 ? (
            <EmptyState className="m-5" icon={CircleCheck} title="Todas las consultas pasan" description="Google acepta todas las consultas con esta versión de la API." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="px-5 py-2 font-medium">Consulta</th>
                    <th className="px-3 py-2 font-medium">Resultado</th>
                    <th className="px-5 py-2 font-medium">Si falla, queda sin comprobar</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b align-top">
                      <td className="px-5 py-2.5">
                        <div className="font-mono text-xs">{r.id}</div>
                        <div className="text-xs text-muted-foreground">{FAMILY[r.family]}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        {r.ok === true ? (
                          <Badge tone="success">pasa{r.rows ? '' : ' (sin filas)'}</Badge>
                        ) : r.ok === false ? (
                          <Badge tone={r.critical ? 'danger' : 'warning'}>{r.critical ? 'falla · crítica' : 'falla'}</Badge>
                        ) : (
                          <Badge tone="neutral">sin probar</Badge>
                        )}
                      </td>
                      <td className="px-5 py-2.5">
                        <div>{r.affects}</div>
                        {r.error && (
                          <div className="mt-1 text-xs text-destructive">
                            {r.googleCode && <span className="font-mono">{r.googleCode}</span>} {r.error}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Section>
  );
}
