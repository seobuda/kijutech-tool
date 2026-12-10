'use client';

// Google Ads · Cuentas: completar las fichas (alta en bloque, 11 dic 2026). Tabla con casillas: cada fila trae la
// propuesta de cliente (con su confianza y su motivo) y lo que ya hay; gestor, código postal y CPL son del CLIENTE, así
// que se editan en la primera fila de cada cliente y las demás dicen «igual que…». «Aplicar a las seleccionadas» abre una
// confirmación con el recuento por campo y cada «cambia X por Y»; después, el resultado por fila. Nada escribe en Google Ads.
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, ClipboardList, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState } from '@/components/ui/page';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Section } from '@/app/(dashboard)/dashboard/ads/ads-section';
import { WithTip } from '@/app/(dashboard)/dashboard/ads/info-tip';
import { applyAdsBulkSetupAction } from '@/lib/ads/alta-actions';
import type { AltaClientInfo, AltaRow, AltaView as View, BulkResult } from '@/lib/ads/alta';
import { changeSummary, CONFIDENCE_LABEL, MISSING_LABEL, FIELD_LABEL, rowChanges, cleanPostalCode, type FieldChange } from '@/lib/ads/alta-rules';
import { money, plural } from '@/lib/ads/format';
import { SIN_GUARDAR_ATTR } from '@/lib/ads/vistas';

type Edit = { selected: boolean; clientId: string; tracked: boolean };
type ClientEdit = { gestorId: string; postalCode: string; fixCpl: boolean };

const SELECT = 'w-full min-w-40 rounded-md border bg-background px-2 py-1 text-sm disabled:opacity-60';
const STATUS_ES: Record<string, string> = { CANCELED: 'cancelada', CANCELLED: 'cancelada', SUSPENDED: 'suspendida', CLOSED: 'cerrada', UNKNOWN: 'estado desconocido' };
const CONF_TONE = { alta: 'success', media: 'info', baja: 'warning', ninguna: 'neutral' } as const;

/**
 * Valores de partida: el cliente vinculado o, si no tiene, el propuesto solo con confianza alta (media y baja quedan como
 * sugerencia con su botón «Usar»). Marcadas solo las de propuesta alta; nunca un cambio de cliente.
 */
function initialEdit(r: AltaRow): Edit {
  const proposed = !r.clientId && r.proposal.clientId && r.proposal.confidence === 'alta' ? r.proposal.clientId : null;
  return { selected: Boolean(proposed && r.proposal.confidence === 'alta'), clientId: r.clientId ?? proposed ?? '', tracked: r.tracked };
}

export function AltaView({ view, rows, showingAll }: { view: View; rows: AltaRow[]; showingAll: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const info = useMemo(() => new Map(view.clients.map((c) => [c.id, c])), [view.clients]);
  const memberName = useMemo(() => new Map(view.members.map((m) => [m.id, m.name])), [view.members]);
  const [edits, setEdits] = useState<Record<string, Edit>>(() => Object.fromEntries(rows.map((r) => [r.accountId, initialEdit(r)])));
  const [clientEdits, setClientEdits] = useState<Record<string, ClientEdit>>(() => Object.fromEntries(view.clients.map((c) => [c.id, { gestorId: c.gestorId ?? '', postalCode: c.postalCode ?? '', fixCpl: false }])));
  const [defaultGestor, setDefaultGestor] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [results, setResults] = useState<BulkResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headRef = useRef<HTMLInputElement>(null);
  // Auditoría UX: un cliente que pasa a «cargado» tras aplicar su vínculo trae su gestor y su código postal reales.
  const loadedRef = useRef(new Set(view.clients.filter((c) => c.loaded).map((c) => c.id)));
  useEffect(() => {
    const fresh = view.clients.filter((c) => c.loaded && !loadedRef.current.has(c.id));
    if (!fresh.length) return;
    for (const c of fresh) loadedRef.current.add(c.id);
    setClientEdits((cur) => ({ ...cur, ...Object.fromEntries(fresh.map((c) => [c.id, { gestorId: c.gestorId ?? '', postalCode: c.postalCode ?? '', fixCpl: false }])) }));
  }, [view.clients]);

  const setEdit = (id: string, patch: Partial<Edit>) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  const setClientEdit = (id: string, patch: Partial<ClientEdit>) => setClientEdits((e) => ({ ...e, [id]: { ...(e[id] ?? { gestorId: '', postalCode: '', fixCpl: false }), ...patch } }));

  // La primera fila (en pantalla) de cada cliente es la que edita sus datos.
  const ownerOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) {
      const c = edits[r.accountId]?.clientId;
      if (c && !m.has(c)) m.set(c, r.accountId);
    }
    return m;
  }, [rows, edits]);

  const selectedRows = rows.filter((r) => edits[r.accountId]?.selected && !r.simulated);
  const changesOf = (r: AltaRow): FieldChange[] => {
    const e = edits[r.accountId];
    const c = e.clientId ? info.get(e.clientId) : undefined;
    const owner = e.clientId && ownerOf.get(e.clientId) === r.accountId && c?.loaded;
    const ce = e.clientId ? clientEdits[e.clientId] : undefined;
    const cplOk = Boolean(owner && ce?.fixCpl && c?.preview?.ok && c.preview.accountIds.includes(r.accountId));
    return rowChanges(
      { simulated: r.simulated, status: r.status, tracked: r.tracked, clientId: r.clientId, gestorId: c?.gestorId ?? null, hasCpl: Boolean(c?.goal), postalCode: c?.postalCode ?? null },
      { clientId: e.clientId || null, tracked: e.tracked, gestorId: owner && view.gestorWritable && c?.serviceContracted ? ce?.gestorId || null : null, postalCode: owner ? (ce?.postalCode ?? '') : '', fixCpl: cplOk },
      { client: (id) => info.get(id)?.name ?? 'otro cliente', person: (id) => memberName.get(id) ?? 'otra persona' },
      c?.preview?.ok ? money(c.preview.cpl, c.preview.currency, { decimals: 2 }) : null
    );
  };
  const allChanges = selectedRows.map((r) => ({ r, ch: changesOf(r) }));
  const withChanges = allChanges.filter((x) => x.ch.length);
  const summary = changeSummary(withChanges.map((x) => x.ch));
  const overwrites = withChanges.flatMap((x) => x.ch.filter((c) => c.overwrites).map((c) => ({ name: x.r.name, c })));
  // Vínculos nuevos (cuenta sin cliente), con la confianza de la propuesta si es la elegida.
  const newLinks = withChanges.flatMap(({ r, ch }) =>
    ch.filter((c) => c.field === 'cliente' && !c.overwrites).map((c) => ({ name: r.name, to: c.to, conf: r.proposal.clientId === edits[r.accountId].clientId ? r.proposal.confidence : null }))
  );
  const newTracked = withChanges.filter((x) => x.ch.some((c) => c.field === 'seguir' && c.to === 'sí')).length;
  const dirty = withChanges.length > 0;

  const selectable = rows.filter((r) => !r.simulated);
  const allSelected = selectable.length > 0 && selectable.every((r) => edits[r.accountId]?.selected);
  const someSelected = selectable.some((r) => edits[r.accountId]?.selected);
  useEffect(() => {
    if (headRef.current) headRef.current.indeterminate = someSelected && !allSelected;
  }, [someSelected, allSelected]);

  const putDefaultGestor = () => {
    if (!defaultGestor) return;
    for (const r of selectedRows) {
      const c = edits[r.accountId].clientId;
      if (c && info.get(c)?.serviceContracted) {
        setClientEdit(c, { gestorId: defaultGestor });
        // La fila que edita los datos del cliente también cuenta en «Aplicar».
        const owner = ownerOf.get(c);
        if (owner) setEdit(owner, { selected: true });
      }
    }
  };

  const apply = () => {
    const payloadRows = withChanges.map(({ r, ch }) => {
      const e = edits[r.accountId];
      return {
        accountId: r.accountId,
        client: ch.some((c) => c.field === 'cliente') ? { from: r.clientId, to: e.clientId } : undefined,
        tracked: ch.some((c) => c.field === 'seguir') ? e.tracked : undefined
      };
    });
    const payloadClients = withChanges
      .filter(({ ch }) => ch.some((c) => c.field === 'gestor' || c.field === 'codigo_postal' || c.field === 'cpl'))
      .map(({ r, ch }) => {
        const id = edits[r.accountId].clientId;
        const c = info.get(id)!;
        const ce = clientEdits[id];
        return {
          clientId: id,
          gestor: ch.some((x) => x.field === 'gestor') ? { from: c.gestorId, to: ce.gestorId } : undefined,
          postalCode: ch.some((x) => x.field === 'codigo_postal') ? { from: c.postalCode, to: cleanPostalCode(ce.postalCode) ?? ce.postalCode } : undefined,
          cpl: ch.some((x) => x.field === 'cpl') && c.preview?.ok ? { seen: c.preview.cpl } : undefined
        };
      });
    start(async () => {
      const r = await applyAdsBulkSetupAction({ rows: payloadRows, clients: payloadClients });
      setConfirming(false);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setError(null);
      setResults(r.results);
      router.refresh();
    });
  };

  // La banda SIMULADO va antes de cualquier estado (PA-03).
  const banner = view.simulated ? (
    <div role="note" className="rounded-xl border bg-warning-soft px-4 py-3 text-sm text-warning-strong">
      SIMULADO: las cuentas simuladas no se vinculan a clientes ni tienen gestor, código postal ni CPL, así que no hay nada «por completar». En «Todas» se enseña la propuesta de cliente para probar el emparejamiento, pero no se puede aplicar.
    </div>
  ) : null;

  if (!rows.length) {
    return (
      <div className="space-y-4">
      {banner}
      <EmptyState
        icon={ClipboardList}
        title={showingAll ? 'No hay cuentas' : view.simulated ? 'En simulado no hay fichas que completar' : 'Todas las cuentas activas tienen la ficha completa'}
        description={showingAll ? undefined : view.simulated ? 'Las cuentas simuladas no tienen ficha de cliente. Mira «Todas» para ver qué cliente propondría para cada una.' : 'Cliente, gestor, código postal y CPL máximo están puestos (o el CPL espera a que haya histórico). Las canceladas y las completas se ven en «Todas».'}
        action={
          !showingAll ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/ads/ajustes/cuentas?ver=todas">Ver todas las cuentas</Link>
            </Button>
          ) : undefined
        }
      />
      </div>
    );
  }

  const failed = results?.filter((x) => !x.ok).length ?? 0;
  return (
    <div className="space-y-4" {...(dirty ? { [SIN_GUARDAR_ATTR]: '' } : {})}>
      {banner}
      <p className="text-sm text-muted-foreground">
        {view.agency.domains + view.agency.emails > 0
          ? `Correos de la agencia: ${plural(view.agency.domains, 'dominio')} y ${plural(view.agency.emails, 'correo')} para saber qué cambios son nuestros (uno para toda la herramienta, no por cuenta). `
          : 'Faltan los dominios o correos de la agencia (uno para toda la herramienta): sin ellos no se sabe qué cambios en Google Ads son nuestros. '}
        <Link className="underline underline-offset-2" href="/dashboard/ads/ajustes?vista=descarga">
          {view.agency.domains + view.agency.emails > 0 ? 'Cambiarlos' : 'Ponerlos'} en Ajustes → Descarga y cupo
        </Link>
      </p>

      {results && (
        <div role="status" className={failed ? 'rounded-xl border bg-warning-soft px-4 py-3 text-sm' : 'rounded-xl border bg-success-soft px-4 py-3 text-sm'}>
          <p className="font-medium">{failed ? `Aplicado con ${plural(failed, 'aviso')}: revisa lo que no se pudo.` : 'Aplicado. Las cuentas que ya están completas salen de «Por completar».'}</p>
          <ul className="mt-1.5 space-y-0.5">
            {results.map((x, i) => (
              <li key={i} className={x.ok ? 'flex gap-1.5 text-success' : 'flex gap-1.5 text-destructive'}>
                {x.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
                <span>
                  <strong>{x.what}:</strong> {x.message}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setResults(null)}>
              Seguir completando
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="status" className="flex items-start gap-1.5 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </p>
      )}

      <Section
        title={`${plural(rows.length, 'cuenta')}${showingAll ? '' : ' por completar'}`}
        description="La propuesta de cliente sale solo del nombre de la cuenta y del dominio de sus anuncios (si ya se han descargado) frente a las fichas de los clientes: «alta» cuando coincide del todo, «media» cuando el nombre del cliente está entero en el de la cuenta, «baja» cuando solo se parecen. Gestor, código postal y CPL son del cliente: se editan en la primera fila de cada cliente."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {view.gestorWritable && (
              <>
                <select aria-label="Gestor por defecto" className={SELECT} value={defaultGestor} onChange={(e) => setDefaultGestor(e.target.value)}>
                  <option value="">Gestor por defecto…</option>
                  {view.members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                      {m.hasFicha ? '' : ' (sin ficha de equipo: no recibe avisos)'}
                    </option>
                  ))}
                </select>
                <Button size="sm" variant="outline" disabled={!defaultGestor || !selectedRows.length} onClick={putDefaultGestor}>
                  Poner en las seleccionadas
                </Button>
              </>
            )}
            <Button size="sm" disabled={pending || !withChanges.length} onClick={() => setConfirming(true)}>
              Aplicar a las seleccionadas ({withChanges.length})
            </Button>
          </div>
        }
        className="overflow-hidden"
      >
        <div className="-m-5 max-h-[65dvh] overflow-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Cuentas de Google Ads con su ficha: propuesta de cliente, seguir, gestor, código postal y CPL máximo</caption>
            <thead className="sticky top-0 z-10 bg-card text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-3 py-2">
                  <input
                    ref={headRef}
                    type="checkbox"
                    aria-label="Seleccionar todas"
                    checked={allSelected}
                    disabled={!selectable.length}
                    onChange={(e) => setEdits((cur) => Object.fromEntries(Object.entries(cur).map(([id, v]) => [id, { ...v, selected: selectable.some((r) => r.accountId === id) ? e.target.checked : v.selected }])))}
                  />
                </th>
                <th scope="col" className="px-3 py-2 font-medium">Cuenta</th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <WithTip tip="A qué cliente pertenece la cuenta. Si aún no tiene, la propuesta calculada con su confianza y su motivo. Lo que no tiene propuesta se elige a mano.">Cliente</WithTip>
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <WithTip tip={`Seguir = descargarla cada día y vigilarla. Cada cuenta nueva gasta cupo de la API (unas ${view.quota.activationToday} operaciones hoy): como mucho ${view.maxNewTracked} nuevas de una vez.`}>Seguir</WithTip>
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <WithTip tip="El responsable del servicio de Google Ads en la ficha del cliente (Operaciones): le llegan los avisos y las tareas de la cuenta.">Gestor</WithTip>
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <WithTip tip="Del local principal de la ficha del cliente: de él sale la comunidad autónoma y sus festivos.">Código postal</WithTip>
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <WithTip tip="El objetivo de coste por lead del cliente. Aquí solo se fija el provisional (coste / conversiones de los 90 días previos sin los 7 últimos, congelado); el acordado va en la pestaña Acuerdo de la cuenta.">CPL máximo</WithTip>
                </th>
                <th scope="col" className="px-3 py-2 font-medium">Falta</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const e = edits[r.accountId];
                const c = e.clientId ? info.get(e.clientId) : undefined;
                const owner = Boolean(e.clientId && ownerOf.get(e.clientId) === r.accountId);
                const ce = e.clientId ? clientEdits[e.clientId] : undefined;
                const ch = changesOf(r);
                const noProposal = !r.clientId && !r.simulated && r.proposal.confidence === 'ninguna';
                const label = r.name;
                const ownerName = e.clientId ? rows.find((x) => x.accountId === ownerOf.get(e.clientId))?.name : null;
                return (
                  <tr key={r.accountId} className={noProposal && !e.clientId ? 'border-b bg-warning-soft/40 align-top' : 'border-b align-top'}>
                    <td className="px-3 py-2.5">
                      <input type="checkbox" aria-label={`Seleccionar ${label}`} checked={e.selected} disabled={r.simulated} onChange={(ev) => setEdit(r.accountId, { selected: ev.target.checked })} />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium">{label}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {r.customerIdLabel} {r.status && r.status !== 'ENABLED' && <Badge tone="neutral">{STATUS_ES[r.status] ?? 'no activa'}</Badge>} {r.simulated && <Badge tone="warning">simulada</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        aria-label={`Cliente de ${label}`}
                        className={SELECT}
                        value={e.clientId}
                        disabled={r.simulated}
                        onChange={(ev) => setEdit(r.accountId, { clientId: ev.target.value, selected: true })}
                      >
                        <option value="">— Sin cliente —</option>
                        {r.proposal.candidates.length > 0 && (
                          <optgroup label="Dudosa entre">
                            {r.proposal.candidates.map((x) => (
                              <option key={`d-${x.id}`} value={x.id}>
                                {x.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {view.clients.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                      <div className="mt-1 space-y-0.5 text-xs">
                        {r.clientId ? (
                          <p className="text-muted-foreground">{r.linkedBy === 'ficha' ? 'Vinculada desde la ficha.' : 'Vinculada a mano.'}</p>
                        ) : (
                          <p className="flex flex-wrap items-center gap-1">
                            <Badge tone={CONF_TONE[r.proposal.confidence]}>{CONFIDENCE_LABEL[r.proposal.confidence]}</Badge>
                            <span className="text-muted-foreground">{r.proposal.reason}{noProposal && !r.proposal.candidates.length ? '. Complétalo a mano.' : '.'}</span>
                            {/* Media y baja no se rellenan solas: se eligen con este botón (auditoría UX). */}
                            {r.proposal.clientId && r.proposal.confidence !== 'alta' && e.clientId !== r.proposal.clientId && !r.simulated && (
                              <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" aria-label={`Usar «${r.proposal.clientName}» como cliente de ${label}`} onClick={() => setEdit(r.accountId, { clientId: r.proposal.clientId!, selected: true })}>
                                Usar «{r.proposal.clientName}»
                              </Button>
                            )}
                          </p>
                        )}
                        {r.linkNote && <p className="text-warning-strong">{r.linkNote}</p>}
                        {ch.filter((x) => x.field === 'cliente' && x.overwrites).map((x) => (
                          <p key="ow" className="font-medium text-warning-strong">
                            Cambia «{x.from}» por «{x.to}»
                          </p>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <label className="flex items-center gap-1.5 text-sm">
                        <input type="checkbox" aria-label={`Seguir ${label}`} checked={e.tracked} disabled={r.status !== 'ENABLED' && !r.tracked} onChange={(ev) => setEdit(r.accountId, { tracked: ev.target.checked, selected: true })} />
                        {e.tracked ? 'Sí' : 'No'}
                      </label>
                      {r.status !== 'ENABLED' && !r.tracked && <p className="mt-1 text-xs text-muted-foreground">No está activa en Google Ads: no se puede seguir.</p>}
                    </td>
                    <ClientCells
                      row={r}
                      c={c}
                      owner={owner}
                      ownerName={ownerName ?? null}
                      ce={ce}
                      view={view}
                      memberName={memberName}
                      changes={ch}
                      onChange={(patch) => {
                        if (e.clientId) setClientEdit(e.clientId, patch);
                        setEdit(r.accountId, { selected: true });
                      }}
                    />
                    <td className="px-3 py-2.5 text-xs">
                      {r.missing.length ? <span className="text-warning-strong">{r.missing.map((m) => MISSING_LABEL[m]).join(', ')}</span> : <span className="text-muted-foreground">Nada</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <Dialog open={confirming} onOpenChange={(o) => !pending && setConfirming(o)}>
        <DialogContent className="max-w-xl" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>¿Aplicar a {plural(withChanges.length, 'cuenta')}?</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <ul className="list-disc space-y-0.5 pl-5">
              {summary.map((s) => (
                <li key={s.field}>
                  {s.label}: {plural(s.n, 'cambio')}
                  {s.overwrites ? ` (${s.overwrites} cambia${s.overwrites === 1 ? '' : 'n'} un dato ya puesto)` : ''}
                </li>
              ))}
            </ul>
            {newLinks.length > 0 && (
              <div>
                <p className="font-medium">Vínculos nuevos:</p>
                <ul className="mt-1 space-y-0.5">
                  {newLinks.map((l, i) => (
                    <li key={i}>
                      {l.name} → {l.to}
                      {l.conf ? ` (${CONFIDENCE_LABEL[l.conf].toLowerCase()})` : ' (elegido a mano)'}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {overwrites.length > 0 && (
              <div className="rounded-lg border bg-warning-soft p-3 text-warning-strong">
                <p className="font-medium">Se cambian datos ya rellenados:</p>
                <ul className="mt-1 space-y-0.5">
                  {overwrites.map((o, i) => (
                    <li key={i}>
                      {o.name} · {FIELD_LABEL[o.c.field]}: cambia «{o.c.from}» por «{o.c.to}»
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {newTracked > 0 && (
              <p className={newTracked > view.maxNewTracked ? 'text-destructive' : 'text-muted-foreground'}>
                {newTracked > view.maxNewTracked
                  ? `Se empezarían a seguir ${newTracked} cuentas: como mucho ${view.maxNewTracked} de una vez. Quita alguna.`
                  : `Seguir ${plural(newTracked, 'cuenta nueva', 'cuentas nuevas')} costará unas ${newTracked * view.quota.activationToday} operaciones hoy (estimación; quedan ${view.quota.left} de ${view.quota.budget}).`}
              </p>
            )}
            <p className="text-muted-foreground">Se guarda en la herramienta y en las fichas de los clientes, como al hacerlo a mano. Nada se escribe en Google Ads.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={pending} onClick={() => setConfirming(false)}>
              Cancelar
            </Button>
            <Button disabled={pending || newTracked > view.maxNewTracked} onClick={apply}>
              {pending ? 'Aplicando…' : 'Aplicar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Gestor, código postal y CPL: del cliente; editables en la primera fila de cada cliente. */
function ClientCells({
  row,
  c,
  owner,
  ownerName,
  ce,
  view,
  memberName,
  changes,
  onChange
}: {
  row: AltaRow;
  c: AltaClientInfo | undefined;
  owner: boolean;
  ownerName: string | null;
  ce: ClientEdit | undefined;
  view: View;
  memberName: Map<string, string>;
  changes: FieldChange[];
  onChange: (patch: Partial<ClientEdit>) => void;
}) {
  const muted = 'px-3 py-2.5 text-xs text-muted-foreground';
  if (row.simulated) return <td colSpan={3} className={muted}>No aplica a las cuentas simuladas.</td>;
  if (!c) return <td colSpan={3} className={muted}>Elige antes el cliente.</td>;
  if (!c.loaded) return <td colSpan={3} className={muted}>Aplica el vínculo con «{c.name}» y se cargan su gestor, su código postal y su CPL.</td>;
  if (!owner) return <td colSpan={3} className={muted}>Igual que «{ownerName}» (mismo cliente).</td>;
  const ow = (f: FieldChange['field']) => changes.find((x) => x.field === f && x.overwrites);
  const cpStr = ce?.postalCode ?? '';
  const cpBad = cpStr.trim() !== '' && !cleanPostalCode(cpStr);
  return (
    <>
      <td className="px-3 py-2.5">
        {!c.serviceContracted ? (
          <p className="text-xs text-warning-strong">
            La ficha no tiene el servicio de Google Ads.{' '}
            <Link className="underline underline-offset-2" href={`/dashboard/clientes/${c.id}`}>
              Añádelo en la ficha
            </Link>
          </p>
        ) : view.gestorWritable ? (
          <select aria-label={`Gestor de ${c.name}`} className={SELECT} value={ce?.gestorId ?? ''} onChange={(e) => onChange({ gestorId: e.target.value })}>
            <option value="">— Sin gestor —</option>
            {view.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.hasFicha ? '' : ' (sin ficha de equipo)'}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-xs">
            {c.gestorId ? (memberName.get(c.gestorId) ?? 'Puesto') : 'Sin gestor'} ·{' '}
            <Link className="underline underline-offset-2" href={`/dashboard/clientes/${c.id}`}>
              se cambia en la ficha
            </Link>
          </p>
        )}
        {ow('gestor') && <p className="mt-1 text-xs font-medium text-warning-strong">Cambia «{ow('gestor')!.from}» por «{ow('gestor')!.to}»</p>}
      </td>
      <td className="px-3 py-2.5">
        <input
          aria-label={`Código postal del local principal de ${c.name}`}
          inputMode="numeric"
          maxLength={8}
          placeholder="5 cifras"
          className="w-24 rounded-md border bg-background px-2 py-1 text-sm tabular-nums"
          value={cpStr}
          aria-invalid={cpBad || undefined}
          onChange={(e) => onChange({ postalCode: e.target.value })}
        />
        <p className="mt-1 text-xs text-muted-foreground">{cpBad ? <span className="text-destructive">No es un código postal español.</span> : c.regionLabel ? `Festivos de ${c.regionLabel}.` : c.hasLocations ? 'Sus locales no dicen la comunidad.' : 'Sin locales en la ficha: se crea «Local principal».'}</p>
        {ow('codigo_postal') && <p className="text-xs font-medium text-warning-strong">Cambia «{ow('codigo_postal')!.from}» por «{ow('codigo_postal')!.to}»</p>}
      </td>
      <td className="px-3 py-2.5 text-xs">
        {c.goal ? (
          <span>
            {money(c.goal.cpl, null, { decimals: 2 })} ({c.goal.kind === 'provisional' ? 'provisional' : 'acordado'})
          </span>
        ) : c.preview?.ok && c.preview.accountIds.includes(row.accountId) ? (
          <label className="flex items-start gap-1.5">
            <input type="checkbox" aria-label={`Fijar el CPL provisional de ${c.name}`} checked={Boolean(ce?.fixCpl)} onChange={(e) => onChange({ fixCpl: e.target.checked })} />
            <span>
              Fijar provisional: {money(c.preview.cpl, c.preview.currency, { decimals: 2 })}
              <span className="block text-muted-foreground">{Math.round(c.preview.conversions)} conversiones en 90 días · queda congelado</span>
            </span>
          </label>
        ) : c.preview && !c.preview.ok ? (
          <span className="text-muted-foreground">En espera: {c.preview.error}</span>
        ) : (
          <span className="text-muted-foreground">Recarga tras aplicar el vínculo para calcularlo.</span>
        )}
      </td>
    </>
  );
}
