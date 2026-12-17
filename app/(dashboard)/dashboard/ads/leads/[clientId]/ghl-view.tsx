'use client';

// Google Ads · leads de un cliente → GoHighLevel por formulario (ADS-17-GHLUI, 17 dic 2026). Qué formularios entran en
// Ads y a qué cuenta y campaña. Plegado por defecto; solo usa las acciones de lib/ads/ghl/actions.ts:
//  - leer (view), «Actualizar formularios» (edit, solo lectura de GoHighLevel), «Guardar reparto» (admin, explícito).
//  - «Probar el reparto»: simulador en memoria; no guarda nada ni llama a GoHighLevel ni a Google.
// El token y la subcuenta se configuran en la ficha (enlace exacto a Webs y cuentas → Conexiones): aquí no se piden ni
// se ven. Sin conexión se puede abrir un ejemplo simulado con datos sintéticos que nunca llama al servidor.
import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FlaskConical, Plug, RefreshCw, Save, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/page';
import { refreshAdsGhlFormsAction, saveAdsGhlMappingsAction, simulateAdsGhlDeliveriesAction } from '@/lib/ads/ghl/actions';
import { INGEST_REASON_LABEL, ingestConfig, simulateDeliveries, syntheticSubmissions, type AdsFormMapping, type AdsGhlState, type AdsGhlView, type MappingError, type SimResult } from '@/lib/ads/ghl';
import { when } from '@/lib/ads/format';
import { Flash, type Msg } from '../leads-ui';

// --- Reglas puras de la vista (se prueban en tests/ads-forms-ui.test.ts) ---------------------------------------------

export type GhlRoute = { on: boolean; a: string | null; c: string | null };
export type GhlDraft = Record<string, GhlRoute>;
export type GhlFilter = 'todos' | 'en_ads' | 'fuera';
export type GhlWarningKind = 'compartido' | 'nombre_repetido' | 'campana_compartida' | 'huerfano';
export type GhlWarning = { kind: GhlWarningKind; text: string };
export type GhlInitial = { ok: true; view: AdsGhlView } | { ok: false; error: string };

export const GHL_STATE_LABEL: Record<AdsGhlState, { text: string; tone: 'neutral' | 'danger' | 'info' | 'success' }> = {
  desconectado: { text: 'Sin conectar', tone: 'neutral' },
  error: { text: 'Con error', tone: 'danger' },
  sin_configurar: { text: 'Entran todos', tone: 'info' },
  configurado: { text: 'Por formulario', tone: 'success' }
};

/** Enlace exacto a la conexión segura que ya existe (ficha → Webs y cuentas → Conexiones). Token y subcuenta, solo allí. */
export function connectionHref(clientId: string): string {
  return `/dashboard/clientes/${encodeURIComponent(clientId)}?tab=webs#conexiones-t`;
}

/** Reparto guardado como borrador: formularios de la subcuenta y asignaciones huérfanas. */
export function baseDraft(view: AdsGhlView): GhlDraft {
  const d: GhlDraft = {};
  for (const f of view.forms) d[f.id] = { on: f.mapped, a: f.mapped ? f.accountId : null, c: f.mapped && f.accountId ? f.campaignNativeId : null };
  for (const m of view.orphanMappings) d[m.formId] = { on: true, a: m.accountId, c: m.accountId ? m.campaignNativeId : null };
  return d;
}

/** Borrador efectivo: lo guardado más lo que se ha tocado en pantalla. Una edición de un formulario que ya no existe no cuenta. */
export function effectiveDraft(base: GhlDraft, edits: GhlDraft): GhlDraft {
  const out: GhlDraft = { ...base };
  for (const [id, r] of Object.entries(edits)) if (id in base) out[id] = r;
  return out;
}

/** Lo que se manda al guardar o simular: solo los activos, sin campaña si no hay cuenta, en orden estable. */
export function draftMappings(d: GhlDraft): AdsFormMapping[] {
  return Object.entries(d)
    .filter(([, r]) => r.on)
    .map(([formId, r]) => ({ formId, accountId: r.a, campaignNativeId: r.a ? r.c : null }))
    .sort((x, y) => (x.formId < y.formId ? -1 : x.formId > y.formId ? 1 : 0));
}

export function isDirty(base: GhlDraft, edits: GhlDraft): boolean {
  return JSON.stringify(draftMappings(base)) !== JSON.stringify(draftMappings(effectiveDraft(base, edits)));
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/** Busca por nombre o por id (sin distinguir mayúsculas ni tildes). */
export function matchForm(f: { id: string; name: string }, q: string): boolean {
  const n = norm(q);
  return !n || norm(f.name).includes(n) || f.id.toLowerCase().includes(n);
}

/**
 * Avisos por formulario: compartido (en Ads sin cuenta fija con varias cuentas: la cuenta sale del clic), nombre repetido
 * (ambiguo: elegir por el id), campaña fijada en varios formularios y asignación de un formulario que ya no existe.
 */
export function rowWarnings(view: AdsGhlView, draft: GhlDraft): Map<string, GhlWarning[]> {
  const out = new Map<string, GhlWarning[]>();
  const add = (id: string, w: GhlWarning) => out.set(id, [...(out.get(id) ?? []), w]);
  const byName = new Map<string, string[]>();
  for (const f of view.forms) byName.set(norm(f.name), [...(byName.get(norm(f.name)) ?? []), f.id]);
  for (const ids of byName.values()) if (ids.length > 1) for (const id of ids) add(id, { kind: 'nombre_repetido', text: `Nombre repetido en ${ids.length} formularios: elige por el id` });
  const byCampaign = new Map<string, string[]>();
  for (const [id, r] of Object.entries(draft)) {
    if (!r.on) continue;
    if (!r.a && view.accounts.length > 1) add(id, { kind: 'compartido', text: `Compartido entre ${view.accounts.length} cuentas: la cuenta sale del clic` });
    if (r.a && r.c) byCampaign.set(`${r.a}:${r.c}`, [...(byCampaign.get(`${r.a}:${r.c}`) ?? []), id]);
  }
  for (const ids of byCampaign.values()) if (ids.length > 1) for (const id of ids) add(id, { kind: 'campana_compartida', text: `Misma campaña fijada en ${ids.length} formularios` });
  for (const m of view.orphanMappings) if (draft[m.formId]?.on) add(m.formId, { kind: 'huerfano', text: 'Ya no está en GoHighLevel: vale para envíos antiguos' });
  return out;
}

export type GhlRow = { id: string; name: string; orphan: boolean };
export function visibleRows(view: AdsGhlView, draft: GhlDraft, q: string, filter: GhlFilter): GhlRow[] {
  const rows: GhlRow[] = [...view.forms.map((f) => ({ id: f.id, name: f.name, orphan: false })), ...view.orphanMappings.map((m) => ({ id: m.formId, name: 'Formulario retirado', orphan: true }))];
  return rows.filter((r) => matchForm(r, q) && (filter === 'todos' || (filter === 'en_ads') === Boolean(draft[r.id]?.on)));
}

/** Datos sintéticos del ejemplo: sin cuentas reales ni datos personales (los id empiezan por «sim-»). */
export function exampleGhlView(): AdsGhlView {
  const A = '00000000-0000-4000-8000-00000000e001';
  const B = '00000000-0000-4000-8000-00000000e002';
  return {
    state: 'configurado',
    connection: { status: 'ok', lastSyncAt: null, lastError: null, formsTruncated: false },
    forms: [
      { id: 'sim-contacto', name: 'Contacto', mapped: true, accountId: A, campaignNativeId: '1000000001' },
      { id: 'sim-presupuesto-a', name: 'Presupuesto', mapped: true, accountId: null, campaignNativeId: null },
      { id: 'sim-presupuesto-b', name: 'Presupuesto', mapped: false, accountId: null, campaignNativeId: null },
      { id: 'sim-empleo', name: 'Trabaja con nosotros', mapped: false, accountId: null, campaignNativeId: null }
    ],
    orphanMappings: [],
    accounts: [
      { id: A, name: 'Cuenta ejemplo · Búsqueda', customerId: '000-000-0001' },
      { id: B, name: 'Cuenta ejemplo · Local', customerId: '000-000-0002' }
    ],
    campaigns: [
      { accountId: A, nativeId: '1000000001', name: 'Marca' },
      { accountId: A, nativeId: '1000000002', name: 'Servicios' },
      { accountId: B, nativeId: '2000000001', name: 'Local · zona centro' }
    ],
    version: 0,
    updatedAt: null,
    updatedBy: null
  };
}

/** Simulación local del ejemplo (mismas reglas que el servidor, en memoria). No llama a ninguna acción. */
export function localSimulate(view: AdsGhlView, mappings: AdsFormMapping[], now = new Date()): SimResult & { mode: 'propuesto' } {
  const forms = view.forms.map((f) => ({ id: f.id, name: f.name }));
  return { ...simulateDeliveries(syntheticSubmissions(forms, mappings, now), ingestConfig(mappings), view.accounts, view.campaigns, forms), mode: 'propuesto' };
}

// --- Pantalla ---------------------------------------------------------------------------------------------------------

const SELECT = 'h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm disabled:opacity-50';

export function GhlView({ clientId, initial, canEdit, isAdmin }: { clientId: string; initial: GhlInitial; canEdit: boolean; isAdmin: boolean }) {
  const view = initial.ok ? initial.view : null;
  const mapped = view ? view.forms.filter((f) => f.mapped).length + view.orphanMappings.length : 0;
  const st = view ? GHL_STATE_LABEL[view.state] : null;
  return (
    <details className="group rounded-xl border bg-card shadow-xs" aria-label="GoHighLevel por formulario">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-5 py-3">
        <Plug className="size-4 text-muted-foreground" aria-hidden />
        <span className="font-semibold">Formularios de GoHighLevel</span>
        {st && <Badge tone={st.tone}>{st.text}</Badge>}
        {view && view.forms.length > 0 && (
          <span className="text-sm text-muted-foreground">
            {view.state === 'configurado' ? `${mapped} de ${view.forms.length} en Ads` : `${view.forms.length} formularios`}
          </span>
        )}
      </summary>
      <div className="space-y-4 border-t p-4 sm:p-5">
        {!initial.ok ? (
          <p role="alert" className="text-sm text-destructive">
            {initial.error}
          </p>
        ) : initial.view.state === 'desconectado' || initial.view.state === 'error' ? (
          <Disconnected clientId={clientId} view={initial.view} isAdmin={isAdmin} />
        ) : (
          <GhlEditor clientId={clientId} view={initial.view} canEdit={canEdit} isAdmin={isAdmin} demo={false} />
        )}
      </div>
    </details>
  );
}

function Disconnected({ clientId, view, isAdmin }: { clientId: string; view: AdsGhlView; isAdmin: boolean }) {
  const demo = useMemo(() => exampleGhlView(), []);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={view.state === 'error' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
          {view.state === 'error' ? (view.connection.lastError ?? 'La conexión falló la última vez.') : 'Sin GoHighLevel: Ads cuenta los leads como hasta ahora.'}
        </p>
        {isAdmin ? (
          <Button asChild size="sm" variant="outline">
            <Link href={connectionHref(clientId)}>
              <Plug aria-hidden /> {view.state === 'error' ? 'Revisar la conexión' : 'Conectar en la ficha'}
            </Link>
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">Conectar: solo admin.</span>
        )}
      </div>
      <details className="rounded-lg border">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Ver un ejemplo simulado</summary>
        <div className="border-t p-3">
          <GhlEditor clientId={clientId} view={demo} canEdit={false} isAdmin={false} demo />
        </div>
      </details>
    </div>
  );
}

export function GhlEditor({ clientId, view, canEdit, isAdmin, demo }: { clientId: string; view: AdsGhlView; canEdit: boolean; isAdmin: boolean; demo: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [edits, setEdits] = useState<GhlDraft>({});
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<GhlFilter>('todos');
  const [msg, setMsg] = useState<Msg>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [sim, setSim] = useState<(SimResult & { mode: string }) | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const base = useMemo(() => baseDraft(view), [view]);
  const draft = useMemo(() => effectiveDraft(base, edits), [base, edits]);
  const dirty = useMemo(() => isDirty(base, edits), [base, edits]);
  const warnings = useMemo(() => rowWarnings(view, draft), [view, draft]);
  const rows = useMemo(() => visibleRows(view, draft, q, filter), [view, draft, q, filter]);
  const mappings = useMemo(() => draftMappings(draft), [draft]);
  const accName = (id: string | null) => {
    const a = id ? view.accounts.find((x) => x.id === id) : null;
    return a ? (a.name ?? a.customerId) : 'Sin cuenta';
  };
  const campName = (a: string | null, c: string | null) => (c ? (view.campaigns.find((x) => x.accountId === a && x.nativeId === c)?.name ?? c) : '—');

  // Aviso al salir con cambios sin guardar (el ejemplo no guarda nada, no avisa).
  useEffect(() => {
    if (demo || !dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [demo, dirty]);

  const set = (id: string, patch: Partial<GhlRoute>) => {
    setSim(null);
    setConfirmEmpty(false);
    setEdits((e) => {
      const cur = { ...(draft[id] ?? { on: false, a: null, c: null }), ...patch };
      if (!cur.a) cur.c = null;
      return { ...e, [id]: cur };
    });
  };

  const refresh = () =>
    start(async () => {
      const r = await refreshAdsGhlFormsAction(clientId);
      setMsg(r.ok ? { ok: true, text: `${r.forms} formularios leídos${r.truncated ? ' (hay más; no se listan todos)' : ''}.` } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });

  const save = () => {
    if (!mappings.length && view.state === 'configurado' && !confirmEmpty) {
      setConfirmEmpty(true);
      return;
    }
    start(async () => {
      const r = await saveAdsGhlMappingsAction(clientId, mappings, view.version);
      setConfirmEmpty(false);
      if (r.ok) {
        setRowErrors({});
        setMsg({ ok: true, text: r.mapped ? `Reparto guardado: ${r.mapped} en Ads.` : 'Reparto quitado: entran todos.' });
        setEdits({});
        router.refresh();
      } else {
        setRowErrors(rowErrorMap(r.errors));
        setMsg({ ok: false, text: r.error });
      }
    });
  };

  const simulate = () => {
    if (demo) {
      setSim(localSimulate(view, mappings));
      return;
    }
    start(async () => {
      const r = await simulateAdsGhlDeliveriesAction(clientId, dirty ? { proposed: mappings } : undefined);
      if (r.ok) {
        setSim(r.result);
        setMsg(null);
      } else {
        setRowErrors(rowErrorMap(r.errors));
        setMsg({ ok: false, text: r.error });
      }
    });
  };

  const hasForms = view.forms.length + view.orphanMappings.length > 0;
  // Marcador `data-sin-guardar` (lo lee ViewTabs): con cambios reales sin guardar, cambiar de vista avisa antes. El ejemplo no.
  return (
    <div className="space-y-3" data-sin-guardar={dirty && !demo ? '' : undefined}>
      {demo && (
        <p role="status" className="rounded-lg border bg-warning-soft px-3 py-2 text-sm text-warning-strong">
          <strong>SIMULADO.</strong> Datos de ejemplo: no se guarda ni se llama a nadie.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input className="h-9 w-full sm:w-64" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o id" aria-label="Buscar formulario por nombre o id" />
        <select className={`${SELECT} sm:w-40`} value={filter} onChange={(e) => setFilter(e.target.value as GhlFilter)} aria-label="Filtrar formularios">
          <option value="todos">Todos</option>
          <option value="en_ads">En Ads</option>
          <option value="fuera">Fuera de Ads</option>
        </select>
        {!demo && canEdit && (
          <Button size="sm" variant="outline" disabled={pending} onClick={refresh}>
            <RefreshCw aria-hidden /> Actualizar formularios
          </Button>
        )}
        {!demo && view.connection.lastSyncAt && <span className="text-xs text-muted-foreground">Leídos {when(view.connection.lastSyncAt)}</span>}
      </div>
      {view.connection.formsTruncated && <p className="text-sm text-warning-strong">La subcuenta tiene más formularios de los que se listan.</p>}
      {view.accounts.length === 0 && <p className="text-sm text-warning-strong">Sin cuentas de Google Ads vinculadas: los leads entrarán sin cuenta.</p>}

      {!hasForms ? (
        <p className="text-sm text-muted-foreground">Sin formularios leídos todavía.{canEdit && !demo ? ' Pulsa «Actualizar formularios».' : ''}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ningún formulario coincide.</p>
      ) : (
        <ul className="max-h-[28rem] divide-y overflow-y-auto rounded-lg border" aria-label="Formularios y su destino en Ads">
          {rows.map((row) => {
            const r = draft[row.id] ?? { on: false, a: null, c: null };
            const ws = warnings.get(row.id) ?? [];
            const camps = view.campaigns.filter((c) => c.accountId === r.a);
            return (
              <li key={row.id} className="grid gap-2 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_12rem_12rem] sm:items-center" data-form={row.id}>
                <label className="flex min-w-0 items-start gap-2">
                  <input type="checkbox" className="mt-1 size-4 shrink-0" checked={r.on} onChange={(e) => set(row.id, { on: e.target.checked })} aria-label={`${row.name} entra en Ads`} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{row.name}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">{row.id}</span>
                    {ws.length > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {ws.map((w) => (
                          <Badge key={w.kind} tone="warning" className="whitespace-normal">
                            {w.text}
                          </Badge>
                        ))}
                      </span>
                    )}
                    {rowErrors[row.id] && <span className="mt-1 block text-sm text-destructive">{rowErrors[row.id]}</span>}
                  </span>
                </label>
                <select className={SELECT} value={r.a ?? ''} disabled={!r.on} onChange={(e) => set(row.id, { a: e.target.value || null, c: null })} aria-label={`Cuenta de ${row.name}`}>
                  <option value="">Según el clic</option>
                  {view.accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name ?? a.customerId}
                    </option>
                  ))}
                </select>
                <select className={SELECT} value={r.c ?? ''} disabled={!r.on || !r.a} onChange={(e) => set(row.id, { c: e.target.value || null })} aria-label={`Campaña de ${row.name}`}>
                  <option value="">{r.a ? 'Según el clic' : 'Elige cuenta'}</option>
                  {camps.map((c) => (
                    <option key={c.nativeId} value={c.nativeId}>
                      {c.name ?? c.nativeId}
                    </option>
                  ))}
                </select>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={pending || !hasForms} onClick={simulate}>
          <FlaskConical aria-hidden /> Probar el reparto
        </Button>
        {dirty && (
          <Button size="sm" variant="ghost" disabled={pending}
            onClick={() => {
              setEdits({});
              setSim(null);
              setRowErrors({});
              setConfirmEmpty(false);
            }}
          >
            <Undo2 aria-hidden /> Descartar cambios
          </Button>
        )}
        {demo ? (
          <span className="text-sm text-muted-foreground">Ejemplo: no se guarda.</span>
        ) : isAdmin ? (
          <Button size="sm" disabled={pending || !dirty} onClick={save}>
            <Save aria-hidden /> {confirmEmpty ? 'Sí, que entren todos' : 'Guardar reparto'}
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">Guardar: solo admin.</span>
        )}
        {dirty && !demo && <Badge tone="warning">Cambios sin guardar</Badge>}
      </div>
      {confirmEmpty && <p className="text-sm text-warning-strong">Sin formularios marcados, todos vuelven a entrar en Ads.</p>}
      {!demo && view.updatedAt && (
        <p className="text-xs text-muted-foreground">
          Guardado {when(view.updatedAt)}
          {view.updatedBy ? ` · ${view.updatedBy}` : ''}
        </p>
      )}
      <Flash msg={msg} />
      {sim && <SimPanel sim={sim} accName={accName} campName={campName} />}
    </div>
  );
}

function rowErrorMap(errors: MappingError[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of errors ?? []) if (e.formId) out[e.formId] = e.error;
  return out;
}

export function SimPanel({ sim, accName, campName }: { sim: SimResult & { mode: string }; accName: (id: string | null) => string; campName: (a: string | null, c: string | null) => string }) {
  const t = sim.totals;
  return (
    <div className="space-y-2 rounded-lg border bg-muted/40 p-3" role="status" aria-label="Resultado de la simulación">
      <p className="text-sm">
        <strong>{sim.mode === 'propuesto' ? 'Reparto sin guardar' : 'Reparto guardado'}:</strong> {t.ingested} entran, {t.skipped} se quedan fuera, {t.withCampaign} con campaña, {t.duplicates} repetidos.
      </p>
      <details>
        <summary className="cursor-pointer text-sm font-medium">Ver los {sim.rows.length} envíos</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-medium">Formulario</th>
                <th className="py-1 pr-2 font-medium">Canal</th>
                <th className="py-1 pr-2 font-medium">Clic</th>
                <th className="py-1 pr-2 font-medium">Resultado</th>
                <th className="py-1 pr-2 font-medium">Cuenta · campaña</th>
              </tr>
            </thead>
            <tbody>
              {sim.rows.map((r, i) => (
                <tr key={`${r.externalId}-${i}`} className="border-t">
                  <td className="py-1 pr-2">{r.formName ?? r.formId ?? '—'}</td>
                  <td className="py-1 pr-2">{r.channel}</td>
                  <td className="py-1 pr-2">{r.hasClickId ? 'Sí' : 'No'}</td>
                  <td className="py-1 pr-2">{INGEST_REASON_LABEL[r.decision.reason]}</td>
                  <td className="py-1 pr-2">{r.decision.ingest ? `${accName(r.decision.accountId)} · ${campName(r.decision.accountId, r.decision.campaignNativeId)}${r.decision.campaignBy === 'form' ? ' (fijada)' : ''}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="text-xs text-muted-foreground">{sim.note}</p>
    </div>
  );
}
