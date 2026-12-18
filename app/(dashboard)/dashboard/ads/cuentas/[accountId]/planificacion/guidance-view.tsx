'use client';

// Google Ads · Planificación: guía operativa del manual (ADS-17-GUIA, 17 dic 2026). Las 54 técnicas de
// docs/ads/OPTIMIZACION-PPC.md como lista compacta y filtrable, no como tarjetas: cada fila dice si la revisión vigente
// trae evidencia, y al abrirla, los pasos, los enlaces internos y la preparación manual para copiar. Solo usa los
// elementos que la pantalla ya recibe. Nada escribe en Google Ads; los botones solo copian o enlazan.
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ClipboardCopy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { BLOCK_LABEL, GUIDE_FILTER_LABEL, buildGuidance, filterGuidance, guidanceCounts, type GuideBlock, type GuideFilter, type GuideRow, type GuideStatus } from '@/lib/ads/guidance';
import type { PlanView } from '@/lib/ads/plan-views';

type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'info' | 'outline';
const STATUS_TONE: Record<GuideStatus, Tone> = {
  mirar: 'danger',
  revisado: 'success',
  sin_comprobar: 'neutral',
  apagada: 'outline',
  sin_elemento: 'neutral',
  sin_revision: 'neutral',
  otro_panel: 'outline',
  manual: 'info'
};
const COLS = 'sm:grid sm:grid-cols-[minmax(0,1fr)_9rem_5rem_6.5rem] sm:items-center sm:gap-x-3';
const auditName = (k: string) => `«${k.replace(/_/g, ' ')}»`;

function CopyPrep({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'error'>('idle');
  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(text).then(() => setState('ok'), () => setState('error'))}>
        <ClipboardCopy aria-hidden /> {state === 'ok' ? 'Copiada' : 'Copiar preparación'}
      </Button>
      {state === 'error' && (
        <span role="status" className="text-xs text-destructive">
          No se pudo copiar: selecciónala a mano.
        </span>
      )}
    </span>
  );
}

const change: Record<string, [number,string]> = {
  T13: [1,'Excluir madrugada'], T18: [40,'Ajustar CPC del grupo'],
  T21: [13,'Añadir negativa'], T22: [15,'Excluir término'],
  T35: [27,'Revisar socios de búsqueda'], T36: [24,'Revisar puja móvil'], T37: [7,'Revisar presencia'],
  T38: [57,'Preparar variante']
};

function Row({ r, accountId }: { r: GuideRow; accountId?:string }) {
  const operation=change[r.id];
  return (
    <li className="border-b last:border-b-0">
      <details>
        <summary className={`group/row flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm hover:bg-muted/50 [&::-webkit-details-marker]:hidden ${COLS}`}>
          <span className="w-full min-w-0 sm:w-auto">
            <span className="font-medium">{`${r.id} · ${r.name}`}</span>
            <span className="block truncate text-xs text-muted-foreground">{`${r.blockLabel} · ${r.stateLabel}`}</span>
          </span>
          <span>
            <span className="sr-only">Estado en esta cuenta: </span>
            <Badge tone={STATUS_TONE[r.status]}>{r.pending > 0 ? `${r.statusLabel} (${r.pending})` : r.statusLabel}</Badge>
          </span>
          <span className="text-xs text-muted-foreground">
            <span className="sr-only">Riesgo: </span>
            {r.risk}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <span className="sr-only">Cadencia: </span>
            {r.cadenceLabel}
            <ChevronDown className="size-3.5 shrink-0 transition-transform group-open/row:rotate-180" aria-hidden />
          </span>
        </summary>
        <div className="space-y-3 border-t bg-muted/20 px-3 py-3 text-sm">
          <ol className="list-decimal space-y-0.5 pl-5">
            {r.steps.map((s, k) => (
              <li key={k}>{s}</li>
            ))}
          </ol>
          {r.evidence.length > 0 && (
            <div>
              <p className="text-xs font-medium">Evidencia de esta revisión</p>
              <ul className="space-y-0.5 text-xs">
                {r.evidence.map((e) => (
                  <li key={e.itemId}>
                    {e.href ? (
                      <Link href={e.href} className="underline underline-offset-2">
                        {e.title}
                      </Link>
                    ) : (
                      e.title
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(r.links.length > 0 || r.audit.length > 0) && (
            <p className="text-xs">
              <span className="font-medium">Dónde mirar: </span>
              {r.links.map((l, k) => (
                <span key={l.href}>
                  {k > 0 && ' · '}
                  <Link href={l.href} className="underline underline-offset-2">
                    {l.label}
                  </Link>
                </span>
              ))}
              {r.audit.length > 0 && <span className="text-muted-foreground">{`${r.links.length ? ' · ' : ''}auditoría: ${r.audit.map(auditName).join(', ')}`}</span>}
            </p>
          )}
          <dl className="grid gap-1 text-xs sm:grid-cols-2">
            <div>
              <dt className="font-medium">Comprobar</dt>
              <dd>{r.check}</dd>
            </div>
            <div>
              <dt className="font-medium">Vuelta atrás</dt>
              <dd>{r.rollback}</dd>
            </div>
          </dl>
          {r.manual && <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs">Fuera de la herramienta: {r.manual}</p>}
          {accountId && operation && <Link className="mr-3 inline-block py-2 font-medium text-brand underline"
            href={`/dashboard/ads/cuentas/${accountId}/planificacion?vista=dinero&operacion=${operation[0]}#cambios`}>
            {operation[1]}…
          </Link>}
          <CopyPrep text={r.prep} />
        </div>
      </details>
    </li>
  );
}

/** Guía del manual, plegable desde la barra común de Planificación. Sin revisión, las reglas salen «sin revisión». */
export function GuidanceView({ v, canEdit=false }: { v: PlanView; canEdit?:boolean }) {
  const rows = useMemo(() => buildGuidance({ accountId: v.account.id, hasReview: !!v.review, items: v.items }), [v.account.id, v.review, v.items]);
  const counts = guidanceCounts(rows);
  const [filter, setFilter] = useState<GuideFilter>(counts.mirar > 0 ? 'mirar' : 'todas');
  const [block, setBlock] = useState<GuideBlock | ''>('');
  const [q, setQ] = useState('');
  const shown = filterGuidance(rows, { filter, block, q });
  return (
    <section aria-label="Manual de técnicas" className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="text-xs text-muted-foreground">
        {`${counts.total} técnicas · ${counts.mirar} a mirar · ${counts.conEvidencia} con evidencia · ${counts.manual} a mano o en otro panel.`}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs">
          Buscar
          <Input value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} placeholder="T25, marca, PMax…" />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Mostrar
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={filter} onChange={(e) => setFilter(e.target.value as GuideFilter)}>
            {(Object.keys(GUIDE_FILTER_LABEL) as GuideFilter[]).map((k) => (
              <option key={k} value={k}>
                {GUIDE_FILTER_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Bloque
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={block} onChange={(e) => setBlock(e.target.value as GuideBlock | '')}>
            <option value="">Todos</option>
            {(Object.keys(BLOCK_LABEL) as GuideBlock[]).map((k) => (
              <option key={k} value={k}>
                {`${k} · ${BLOCK_LABEL[k]}`}
              </option>
            ))}
          </select>
        </label>
      </div>
      {shown.length ? (
        <div className="max-h-[60vh] overflow-auto rounded-lg border">
          <div aria-hidden className={`sticky top-0 z-10 hidden bg-muted px-3 py-2 text-xs font-medium text-muted-foreground ${COLS}`}>
            <span>Técnica</span>
            <span>En esta cuenta</span>
            <span>Riesgo</span>
            <span>Cadencia</span>
          </div>
          <ul aria-label="Técnicas del manual">
            {shown.map((r) => (
              <Row key={r.id} r={r} accountId={canEdit && !v.account.simulated?v.account.id:undefined} />
            ))}
          </ul>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>Ninguna técnica con estos filtros.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFilter('todas');
              setBlock('');
              setQ('');
            }}
          >
            Quitar filtros
          </Button>
        </div>
      )}
    </section>
  );
}
