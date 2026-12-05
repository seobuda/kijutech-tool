'use client';

// Google Ads · Ajustes · sonda de compatibilidad (mejora D2). Cada consulta GAQL de la herramienta con LIMIT 1 contra una
// cuenta: qué pasa, qué falla con el error literal de Google y qué deja sin comprobar. Solo lectura de Google Ads.
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { CircleCheck, FlaskConical, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { runAdsCompatProbeAction } from '@/lib/ads/actions';
import type { CompatState, ProbeFamily } from '@/lib/ads/compat';
import { countedFailures, isInformativeProbe } from '@/lib/ads/compat-info';
import { when } from '@/lib/ads/format';

const FAMILY: Record<ProbeFamily, string> = {
  Q: 'Descarga diaria',
  RQ: 'Grupos, palabras y anuncios',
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
  // P1-1: la segunda cuenta, elegible (día 0: sin gasto guardado, la herramienta no sabría cuál es).
  const [secondId, setSecondId] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // 5 dic 2026: se cuenta de los resultados (no del total guardado) para que una consulta informativa rechazada no
  // salga como fallo ni en una sonda guardada antes de este cambio.
  const failed = countedFailures(compat?.results ?? []).length;
  const informative = (compat?.results ?? []).filter((r) => r.ok === false && isInformativeProbe(r.id)).length;
  const [onlyFailed, setOnlyFailed] = useState(failed > 0);
  const rows = useMemo(() => (compat?.results ?? []).filter((r) => !onlyFailed || (r.ok !== true && !isInformativeProbe(r.id))), [compat, onlyFailed]);

  const probe = () => {
    if (!window.confirm(`¿Pasar la sonda? Son unas ${compat?.results.length ?? 65} consultas de solo lectura (y algunas más en una segunda cuenta para lo que salga sin filas) que cuentan en el cupo diario de operaciones, como trabajo de fondo: si el cupo va justo, espera al día siguiente.`)) return;
    start(async () => {
      const r = await runAdsCompatProbeAction(accountId || null, secondId && secondId !== accountId ? secondId : null);
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      router.refresh();
    });
  };

  const criticalFailed = (compat?.results ?? []).filter((r) => r.ok === false && r.critical);

  return (
    <Section
      title="Compatibilidad de las consultas"
      description={`Cada consulta de la herramienta, con LIMIT 1, contra la cuenta con más gasto en Búsqueda: si Google no reconoce un campo, rechaza la consulta entera y deja sin comprobar lo que dependa de ella. Lo que pasa sin filas se repite en la cuenta con más gasto en Performance Max. Se pasa sola con la primera cuenta y al cambiar la versión de la API; aquí, cuando quieras (unas 65 operaciones del cupo). Corre en segundo plano y guarda el progreso cada 10 consultas.${simulated ? ' En modo simulado responde el simulador, que «no reconoce» las fechas de campaña con su nombre corto a propósito.' : ''}`}
    >
      <div className="flex flex-wrap items-end gap-3 px-5 py-4">
        {accounts.length > 0 && (
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Primera cuenta para la sonda</span>
            <select aria-label="Cuenta para la sonda" className="w-full max-w-72 rounded-md border bg-background px-2 py-1.5" value={accountId} disabled={pending} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {accounts.length > 1 && (
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Segunda cuenta (repite lo que salga sin filas)</span>
            <select aria-label="Segunda cuenta para la sonda" className="w-full max-w-72 rounded-md border bg-background px-2 py-1.5" value={secondId} disabled={pending} onChange={(e) => setSecondId(e.target.value)}>
              <option value="">La elige la herramienta (más gasto en Performance Max)</option>
              {accounts
                .filter((a) => a.id !== accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
            </select>
          </label>
        )}
        <Button variant="outline" onClick={probe} disabled={pending || accounts.length === 0 || Boolean(compat?.inProgress)}>
          <FlaskConical aria-hidden /> {compat?.inProgress ? 'Sonda en marcha…' : pending ? 'Encolando…' : 'Pasar la sonda'}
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
          description={accounts.length ? 'Pulsa «Pasar la sonda» para comprobar que Google acepta todas las consultas.' : 'Se pasa sola cuando llegue la primera cuenta (conecta con Google, elige las cuentas y activa la descarga).'}
        />
      ) : (
        <>
          <div className="border-t px-5 py-3 text-sm">
            {compat.inProgress ? 'Sonda en marcha (progreso guardado)' : 'Última sonda'}: {when(compat.at)} · cuenta {compat.customerId}
            {compat.secondCustomerId ? ` y ${compat.secondCustomerId}` : ''} · API {compat.apiVersion}
            {compat.mode === 'sim' ? ' (simulada)' : ''} · por {compat.by}. <strong>{compat.passed}</strong> de {compat.queries - informative} pasan
            {failed ? (
              <>
                , <strong className="text-destructive">{failed} {failed === 1 ? 'falla' : 'fallan'}</strong>
              </>
            ) : null}
            .{informative ? ` Aparte, ${informative} de prueba que Google no da todavía (es lo esperado, no una avería).` : ''}
            {compat.preferred.campaign_dates && <> Fechas de campaña: variante «{compat.preferred.campaign_dates === 'date' ? 'start_date' : 'start_date_time'}».</>}
            {!compat.complete && !compat.inProgress && <span className="block text-warning-strong">Incompleta: {compat.stoppedReason ?? 'se cortó a mitad'}. La próxima sigue desde donde se quedó.</span>}
            {compat.results.some((r) => r.ok === true && !r.rows) && (
              <span className="block text-muted-foreground">
                {compat.results.filter((r) => r.ok === true && !r.rows).length} consulta(s) pasan pero sin filas en ninguna cuenta: Google las acepta, pero cómo se leen sus datos aún no está probado.
              </span>
            )}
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
                          r.rows ? (
                            <Badge tone="success">pasa con datos</Badge>
                          ) : (
                            <Badge tone="neutral">pasa, sin filas: lectura sin probar</Badge>
                          )
                        ) : r.ok === false && isInformativeProbe(r.id) ? (
                          <Badge tone="neutral">de prueba: Google no lo da</Badge>
                        ) : r.ok === false ? (
                          <Badge tone={r.critical ? 'danger' : 'warning'}>{r.critical ? 'falla · crítica' : 'falla'}</Badge>
                        ) : (
                          <Badge tone="neutral">sin probar</Badge>
                        )}
                      </td>
                      <td className="px-5 py-2.5">
                        <div>{r.affects}</div>
                        {r.error && (
                          <div className={`mt-1 text-xs ${isInformativeProbe(r.id) ? 'text-muted-foreground' : 'text-destructive'}`}>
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
