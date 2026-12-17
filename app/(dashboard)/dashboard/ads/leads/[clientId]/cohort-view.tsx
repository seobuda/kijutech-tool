'use client';

// Google Ads · cohortes del CRM en «Leads» de un cliente (ADS-17-COHORTUI; reglas en lib/ads/cohorts, ADS-17-CRM).
// Compacto: la curva de maduración, el árbitro y el aviso de madurez a la vista; la tabla por mes, la importación de
// llamadas y WhatsApp y los límites, plegados.
//  - Solo LECTURA: llama a las tres acciones de lib/ads/cohorts/actions (permiso en el servidor, tenant del usuario y
//    cliente pedido). Nada se guarda: la importación agregada se usa en el momento y la demo no toca la base de datos.
//  - Al navegador solo llegan agregados (`CohortView`): ni ids de lead ni datos de personas.
//  - «Fuente»: solo formularios (lo de siempre) o todas las fuentes (formularios + llamadas + WhatsApp importados).
//  - `sourceSlot` deja sitio a un selector de origen del CRM (GoHighLevel) que añadirá otra entrega; `reloadKey` vuelve a
//    leer cuando ese selector cambie.
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/page';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { COHORT_RULES, COHORT_STATUS_LABEL, IMPORT_LIMITS, type CohortEvent, type CohortStatus, type CohortView, type CurveView } from '@/lib/ads/cohorts';
import { getCrmCohortsAction, previewCrmCohortImportAction, simulateCrmCohortsAction } from '@/lib/ads/cohorts/actions';
import { month, num, pct } from '@/lib/ads/format';
import { FlashAt, SimBanner, type Msg } from '../leads-ui';

export type CohortSource = 'formularios' | 'todas';
export type CohortMode = 'real' | 'importacion' | 'demo';
type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const EVENT_LABEL: Record<CohortEvent, string> = { cualificado: 'Cualificado', venta: 'Venta' };
export const STATUS_TONE: Record<CohortStatus, Tone> = {
  madura: 'success',
  madurando: 'info',
  inmadura: 'warning',
  sin_curva: 'neutral',
  pocos_leads: 'neutral',
  pocas_marcas: 'warning'
};

/** Una línea por acción: cuándo se puede fiar el dato, o por qué no hay curva. */
export function curveLine(c: CurveView): string {
  const label = EVENT_LABEL[c.event];
  if (!c.enough) return `${label}: sin curva (${c.events} de ${COHORT_RULES.minCurveEvents} eventos con fecha en meses viejos).`;
  const to95 = c.daysTo95 === null ? '' : `; 95 % a los ${c.daysTo95} días`;
  return `${label}: la mitad a los ${num(c.p50)} días${to95} (${c.events} eventos).`;
}

/** Meses con el resultado aún abierto (madurando o inmaduros), por acción. Es lo que pide prudencia al leer la tabla. */
export function immatureMonths(v: CohortView, ev: CohortEvent): string[] {
  return v.cohorts.filter((r) => r.events[ev].status === 'madurando' || r.events[ev].status === 'inmadura').map((r) => r.month);
}

/** Aviso de madurez a la vista, o null si todo está maduro o no hay meses. */
export function maturityWarning(v: CohortView): string | null {
  const q = immatureMonths(v, 'cualificado').length;
  const s = immatureMonths(v, 'venta').length;
  if (!q && !s) return null;
  const parts = [q ? `${q} ${q === 1 ? 'mes' : 'meses'} en cualificado` : '', s ? `${s} en venta` : ''].filter(Boolean);
  return `Resultado aún abierto: ${parts.join(' y ')}. Lo estimado lleva «≈»; sin curva, no se estima.`;
}

/** El árbitro según la fuente elegida. `canImport`: si la persona puede pegar llamadas y WhatsApp (editor). */
export function arbiterLine(v: CohortView, source: CohortSource, canImport: boolean): { tone: 'ok' | 'warn' | 'muted'; text: string } {
  const a = v.arbiter;
  if (source === 'formularios') {
    if (!a.forms.enough) return { tone: 'muted', text: 'Solo formularios: sin datos (hacen falta 6 meses con conversiones de formulario de Google).' };
    return a.forms.cannibalization && a.forms.detail ? { tone: 'warn', text: a.forms.detail } : { tone: 'ok', text: 'Solo formularios: nada indica que Google quite leads a la web.' };
  }
  const f = a.full;
  if (f.state === 'sin_importacion') return { tone: 'muted', text: canImport ? 'Todas las fuentes: faltan llamadas y WhatsApp. Pégalos en «Llamadas y WhatsApp».' : 'Todas las fuentes: faltan llamadas y WhatsApp (los pega un editor).' };
  if (f.state === 'faltan') return { tone: 'warn', text: `Todas las fuentes: sin comprobar. Faltan ${f.missing.slice(0, 3).join(', ')}${f.missing.length > 3 ? ` y ${f.missing.length - 3} más` : ''}.` };
  if (!f.enough) return { tone: 'muted', text: 'Todas las fuentes: sin datos (hacen falta 6 meses con conversiones de contacto de Google).' };
  return f.cannibalization && f.detail ? { tone: 'warn', text: f.detail } : { tone: 'ok', text: 'Todas las fuentes: nada indica que Google quite leads al negocio.' };
}

const TONE_CLASS = { ok: 'text-muted-foreground', warn: 'text-warning-strong', muted: 'text-muted-foreground' } as const;

function EventCell({ r, n }: { r: CohortView['cohorts'][number]['events'][CohortEvent]; n: number }) {
  return (
    <td className="py-1.5 pr-2">
      <span className="tabular-nums">
        {r.observed}
        {r.rate !== null && ` · ${pct(r.rate)}`}
        {r.projectedRate !== null && ` · ≈ ${pct(r.projectedRate)}`}
      </span>{' '}
      <Badge tone={STATUS_TONE[r.status]}>{COHORT_STATUS_LABEL[r.status]}</Badge>
      {r.maturity !== null && r.maturity < 1 && n > 0 && <span className="ml-1 text-xs text-muted-foreground">({pct(r.maturity)} visto)</span>}
      {r.missingDates > 0 && <span className="ml-1 text-xs text-muted-foreground">· {r.missingDates} sin fecha</span>}
    </td>
  );
}

/** Presentación pura de la vista (se prueba con datos sintéticos). */
export function CohortPanel({ view, source, canImport }: { view: CohortView; source: CohortSource; canImport: boolean }) {
  const arb = arbiterLine(view, source, canImport);
  const warn = maturityWarning(view);
  const recent = view.cohorts.slice(-12).reverse();
  return (
    <div className="space-y-3 text-sm" data-cohort-mode={view.simulated ? 'demo' : 'real'}>
      <ul className="space-y-0.5">
        {(['cualificado', 'venta'] as const).map((ev) => (
          <li key={ev} className={view.curves[ev].enough ? '' : 'text-muted-foreground'}>
            {curveLine(view.curves[ev])}
          </li>
        ))}
      </ul>
      {warn && (
        <p role="note" className="rounded-lg border bg-warning-soft px-3 py-2 text-warning-strong">
          {warn}
        </p>
      )}
      <p className={TONE_CLASS[arb.tone]}>{arb.text}</p>
      {view.importWarnings.length > 0 && (
        <ul className="text-xs text-warning-strong">
          {view.importWarnings.slice(0, 5).map((w) => (
            <li key={w}>{w}</li>
          ))}
          {view.importWarnings.length > 5 && <li>Y {view.importWarnings.length - 5} avisos más.</li>}
        </ul>
      )}

      <details>
        <summary className="cursor-pointer font-medium">
          Cohortes por mes <span className="font-normal text-muted-foreground">· {view.cohorts.length}</span>
        </summary>
        {recent.length ? (
          <div className="mt-2 max-h-[50dvh] overflow-auto">
            <table className="w-full min-w-[640px] text-left">
              <caption className="sr-only">Cohortes por mes del lead</caption>
              <thead className="sticky top-0 z-10 bg-card text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-1.5 pr-2 font-medium">Mes</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Leads</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Marcados</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Cualificado</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Venta</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.month} className="border-b last:border-b-0 align-top">
                    <td className="py-1.5 pr-2">{month(r.month)}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{r.leads}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{pct(r.markedShare)}</td>
                    <EventCell r={r.events.cualificado} n={r.leads} />
                    <EventCell r={r.events.venta} n={r.leads} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-2 text-muted-foreground">Sin leads en los últimos meses.</p>
        )}
      </details>

      {source === 'todas' && (
        <details>
          <summary className="cursor-pointer font-medium">Todas las fuentes por mes</summary>
          <div className="mt-2 overflow-auto">
            <table className="w-full min-w-[560px] text-left">
              <caption className="sr-only">Leads del negocio por mes y fuente</caption>
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th scope="col" className="py-1.5 pr-2 font-medium">Mes</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Formularios</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Llamadas</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">WhatsApp</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Total</th>
                  <th scope="col" className="py-1.5 pr-2 font-medium">Google (contacto)</th>
                </tr>
              </thead>
              <tbody>
                {view.arbiter.months.map((m) => (
                  <tr key={m.month} className="border-b last:border-b-0">
                    <td className="py-1.5 pr-2">{month(m.month)}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{m.forms}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{m.calls ?? '—'}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{m.whatsapp ?? '—'}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{m.total ?? 'sin dato'}</td>
                    <td className="py-1.5 pr-2 tabular-nums">{m.googleAll === null ? '—' : num(m.googleAll)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer text-sm font-medium text-foreground">Cómo se calcula</summary>
        <p className="mt-1">
          Curva con meses de más de {view.horizonDays} días. Depuración: {view.dedup.kept} leads; fuera {view.dedup.tests} de prueba, {view.dedup.markedDuplicate} marcados «Repetido» y {view.dedup.merged} fusionados.
        </p>
        <ul className="mt-1 list-disc pl-4">
          {view.limits.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

type Result = { ok: true; view: CohortView } | { ok: false; error: string };

/**
 * Sección completa con su estado. `enabled`: el cliente tiene los leads encendidos (si no, solo la demo). `canEdit`: puede
 * probar una importación (el servidor vuelve a pedir «edit»). Nada de lo que hace guarda ni envía.
 */
export function CohortSection({
  clientId,
  enabled,
  disabledReason,
  canEdit,
  sourceSlot,
  reloadKey
}: {
  clientId: string;
  enabled: boolean;
  disabledReason?: string | null;
  canEdit: boolean;
  /** Hueco para el selector de origen del CRM (GoHighLevel) de otra entrega. */
  sourceSlot?: ReactNode;
  /** Cambiarlo vuelve a leer las cohortes (p. ej. al elegir otro origen). */
  reloadKey?: string | number;
}) {
  const [pending, start] = useTransition();
  const [view, setView] = useState<CohortView | null>(null);
  const [mode, setMode] = useState<CohortMode>(enabled ? 'real' : 'demo');
  const [source, setSource] = useState<CohortSource>('formularios');
  const [importText, setImportText] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const seq = useRef(0);

  // Solo vale la última respuesta: si la persona pulsa dos veces, la lectura vieja no pisa a la nueva.
  const load = useCallback(
    (next: CohortMode, fn: () => Promise<Result>, okText: string | null) => {
      const ticket = ++seq.current;
      start(async () => {
        let r: Result;
        try {
          r = await fn();
        } catch {
          r = { ok: false, error: 'No se pudieron leer las cohortes. Prueba otra vez.' };
        }
        if (ticket !== seq.current) return;
        if (r.ok) {
          setView(r.view);
          setMode(next);
          setMsg(okText ? { ok: true, text: okText, at: 'cohortes' } : null);
        } else setMsg({ ok: false, text: r.error, at: 'cohortes' });
      });
    },
    []
  );

  const loadReal = useCallback(() => load('real', () => getCrmCohortsAction(clientId), null), [load, clientId]);
  const loadDemo = () => load('demo', () => simulateCrmCohortsAction(null, true), null);
  const preview = () => {
    if (importText.length > IMPORT_LIMITS.maxChars) return setMsg({ ok: false, text: `La importación pasa de ${IMPORT_LIMITS.maxChars} caracteres.`, at: 'cohortes' });
    load('importacion', () => previewCrmCohortImportAction(clientId, importText), 'Vista con llamadas y WhatsApp. No se ha guardado.');
    setSource('todas');
  };

  useEffect(() => {
    if (enabled) loadReal();
    // reloadKey: el selector de origen pide otra lectura.
  }, [enabled, loadReal, reloadKey]);

  const isDemo = mode === 'demo';
  return (
    <Section
      title="Cohortes del CRM"
      description="Qué parte de lo que acaba cualificando o vendiendo ya está marcado según la edad del mes. Sin IA: contar y dividir. Solo lee; nada se guarda."
      summary={isDemo ? 'Demo con datos inventados' : mode === 'importacion' ? 'Con llamadas y WhatsApp pegados (sin guardar)' : undefined}
      actions={
        <>
          {sourceSlot}
          <div role="group" aria-label="Fuente de leads" className="inline-flex rounded-md border p-0.5">
            {(['formularios', 'todas'] as const).map((s) => (
              <Button key={s} size="sm" variant={source === s ? 'secondary' : 'ghost'} aria-pressed={source === s} onClick={() => setSource(s)}>
                {s === 'formularios' ? 'Formularios' : 'Todas las fuentes'}
              </Button>
            ))}
          </div>
          {isDemo ? (
            enabled && (
              <Button size="sm" variant="outline" disabled={pending} onClick={loadReal}>
                Volver a los datos reales
              </Button>
            )
          ) : (
            <Button size="sm" variant="ghost" disabled={pending} onClick={loadDemo}>
              Ver demo
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3">
        {isDemo && view && <SimBanner text="Datos inventados para ver cómo se lee. No son de este cliente." />}
        {!enabled && <p className="text-sm text-muted-foreground">{disabledReason || 'Leads apagados para este cliente: solo se puede ver la demo.'}</p>}
        <FlashAt msg={msg} at="cohortes" />
        {view ? (
          <div aria-busy={pending}>
            <CohortPanel view={view} source={source} canImport={canEdit} />
          </div>
        ) : pending ? (
          <p className="text-sm text-muted-foreground">Leyendo las cohortes…</p>
        ) : enabled ? (
          <Button size="sm" variant="outline" onClick={loadReal}>
            Leer las cohortes
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={loadDemo}>
            Ver demo
          </Button>
        )}
        {canEdit && enabled && !isDemo && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Llamadas y WhatsApp</summary>
            <div className="mt-2 space-y-2">
              <p className="text-xs text-muted-foreground">Totales por mes y canal, sin teléfonos ni correos. Se usan en esta vista y no se guardan.</p>
              <textarea
                className="min-h-28 w-full rounded-md border bg-background p-2 font-mono text-xs"
                placeholder={'mes;canal;cantidad\n2026-11;llamada;20\n2026-11;whatsapp;8'}
                value={importText}
                maxLength={IMPORT_LIMITS.maxChars}
                onChange={(e) => setImportText(e.target.value)}
                aria-label="Llamadas y WhatsApp por mes"
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={pending || !importText.trim()} onClick={preview}>
                  Ver con estos totales
                </Button>
                {mode === 'importacion' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      setImportText('');
                      setSource('formularios');
                      loadReal();
                    }}
                  >
                    Quitar los totales
                  </Button>
                )}
              </div>
            </div>
          </details>
        )}
      </div>
    </Section>
  );
}
