'use client';

// F3 · Promoción de un solo club (simulación). Se rellena la oferta esperada y la landing FICTICIA, se comprueba y, solo
// si pasa todo, queda una revisión pendiente y un aviso simulado en la bandeja de Ads de la cuenta de pruebas.
// Nada sale de aquí: no hay red, ni campañas, ni publicaciones, ni envíos.
import { useEffect, useRef, useState, useTransition } from 'react';
import { BellRing, CheckCircle2, Inbox, Loader2, RotateCcw, ShieldCheck, Trash2, Wand2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, EmptyState, Section } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import { discardPromoRehearsalAction, getPromoInboxAction, markPromoReviewedAction, runPromoPilotAction } from '@/lib/operaciones/sim/actions';
import { brokenPromoInput, LEAD_FIELDS, samplePromoInput, type LeadField, type PromoInput } from '@/lib/operaciones/sim/promo-club-core';
import type { PilotOutcome, PromoInbox } from '@/lib/operaciones/sim/promo-club';

// La clave antigua era común a todo el navegador: no se lee nunca (podría ser de otra cuenta o persona), solo se borra.
const LEGACY_DRAFT_KEY = 'f3-promo-club-borrador';
const FIELD_LABEL: Record<LeadField, string> = { nombre: 'Nombre', email: 'Correo', telefono: 'Teléfono', consentimiento: 'Consentimiento' };
const fmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

type TextKey = 'club' | 'offer' | 'validFrom' | 'validTo' | 'timezone';
type StorageState = 'ok' | 'no-disponible' | 'danado';

const isStr = (v: unknown): v is string => typeof v === 'string';
const isFieldList = (v: unknown) => Array.isArray(v) && v.every((x) => (LEAD_FIELDS as readonly unknown[]).includes(x));

// Solo la forma (un borrador puede estar a medias); la validación de verdad la hace el servidor.
function isDraft(d: unknown): d is PromoInput {
  if (!d || typeof d !== 'object') return false;
  const { expected: e, landing: l } = d as Record<string, Record<string, unknown> | undefined>;
  if (!e || !l || typeof e !== 'object' || typeof l !== 'object') return false;
  const form = l.form as Record<string, unknown> | undefined;
  return (
    [e.promoId, e.club, e.offer, e.validFrom, e.validTo, e.timezone, l.url, l.club, l.offer, l.validFrom, l.validTo, l.timezone].every(isStr) &&
    !!form && typeof form === 'object' && isFieldList(form.fields) && isFieldList(form.required)
  );
}

function Field({ label, value, onChange, type = 'text', required = true, placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; placeholder?: string }) {
  return (
    <label className="block min-w-0 text-xs font-medium">
      {label}
      {required && <span className="text-destructive"> *</span>}
      <Input className="mt-1 w-full min-w-0" type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={300} />
    </label>
  );
}

// `draftScope` = tenant y usuario. Quien lo pinta pasa también `key={draftScope}`: si cambia, se remonta desde cero.
export function PromoClubSection({ initialInbox, draftScope }: { initialInbox: PromoInbox; draftScope: string }) {
  const draftKey = `${LEGACY_DRAFT_KEY}:${draftScope}`;
  const [form, setForm] = useState<PromoInput>(() => samplePromoInput(new Date()));
  const [inbox, setInbox] = useState(initialInbox);
  const [outcome, setOutcome] = useState<PilotOutcome | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [loaded, setLoaded] = useState(false);
  const [storage, setStorage] = useState<StorageState>('ok');
  const [modified, setModified] = useState(false); // el borrador ya no es un ejemplo tal cual
  const [unchecked, setUnchecked] = useState(false); // hay cambios posteriores al último resultado
  const version = useRef(0); // cada cambio del formulario invalida cualquier respuesta en vuelo

  // Borrador local por tenant y usuario: si se recarga a mitad de una corrección, no se pierde.
  useEffect(() => {
    let ls: Storage;
    try {
      ls = window.localStorage;
      ls.removeItem(LEGACY_DRAFT_KEY);
    } catch {
      setStorage('no-disponible');
      setLoaded(true);
      return;
    }
    try {
      const saved = ls.getItem(draftKey);
      if (saved !== null) {
        const d: unknown = JSON.parse(saved);
        if (!isDraft(d)) throw new Error('borrador mal formado');
        setForm(d);
        setModified(true);
        setUnchecked(true);
      }
    } catch {
      setStorage('danado');
      try {
        ls.removeItem(draftKey);
      } catch {
        // si tampoco se puede borrar, se ignora: se queda el ejemplo
      }
    }
    setLoaded(true);
  }, [draftKey]);

  useEffect(() => {
    if (!loaded || storage === 'no-disponible') return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify(form));
    } catch {
      setStorage('no-disponible');
    }
  }, [form, loaded, storage, draftKey]);

  function edit(fn: (f: PromoInput) => PromoInput) {
    version.current += 1;
    setOutcome(null);
    setError(null);
    setModified(true);
    setUnchecked(true);
    setForm(fn);
  }

  const setExpected = (k: TextKey | 'promoId', v: string) => edit((f) => ({ ...f, expected: { ...f.expected, [k]: v } }));
  const setLanding = (k: TextKey | 'url', v: string) => edit((f) => ({ ...f, landing: { ...f.landing, [k]: v } }));
  const toggle = (list: 'fields' | 'required', field: LeadField) =>
    edit((f) => {
      const cur = f.landing.form[list];
      const next = cur.includes(field) ? cur.filter((x) => x !== field) : [...cur, field];
      return { ...f, landing: { ...f.landing, form: { ...f.landing.form, [list]: next } } };
    });

  function load(kind: 'ok' | 'roto') {
    if (modified && !window.confirm('¿Sustituir tu borrador por el ejemplo? Se perderán los cambios.')) return;
    version.current += 1;
    setOutcome(null);
    setBlocked(false);
    setError(null);
    setModified(false);
    setUnchecked(false);
    setForm(kind === 'ok' ? samplePromoInput(new Date()) : brokenPromoInput(new Date()));
  }

  function check() {
    setError(null);
    const sent = version.current;
    startTransition(async () => {
      const r = await runPromoPilotAction(form);
      if (sent !== version.current) return; // respuesta de un borrador que ya cambió
      if (!r.ok) return setError(r.error);
      setOutcome(r.outcome);
      setBlocked(r.outcome.status === 'bloqueada');
      setUnchecked(false);
      setInbox(r.inbox);
    });
  }

  function markReviewed(promoId: string) {
    setError(null);
    startTransition(async () => {
      const r = await markPromoReviewedAction(promoId);
      if (!r.ok) return setError(r.error);
      setInbox(r.inbox);
    });
  }

  function discard(promoId: string) {
    if (!window.confirm(`¿Descartar el ensayo de «${promoId}»? Se borran su revisión y su aviso simulados.`)) return;
    setError(null);
    startTransition(async () => {
      const r = await discardPromoRehearsalAction(promoId);
      if (!r.ok) return setError(r.error);
      setOutcome(null);
      setInbox(r.inbox);
    });
  }

  function reload() {
    startTransition(async () => {
      const r = await getPromoInboxAction();
      if (r.ok) setInbox(r.inbox);
      else setError(r.error);
    });
  }

  const failed = outcome?.verdict.checks.filter((c) => !c.ok) ?? [];
  const e = form.expected;
  const l = form.landing;
  const legend = 'px-1 text-sm font-semibold text-muted-foreground';

  return (
    <Section
      title="Promoción de un club (simulación)"
      description="Landing ficticia → revisión de anuncios, una sola vez. Sin red, campañas ni envíos."
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => load('ok')} disabled={pending}>
            <Wand2 /> Ejemplo válido
          </Button>
          <Button size="sm" variant="ghost" onClick={() => load('roto')} disabled={pending}>
            <XCircle /> Ejemplo con errores
          </Button>
        </div>
      }
    >
      <form
        className="min-w-0 space-y-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!pending) check();
        }}
      >
        {/* Mientras se comprueba no se puede editar: el resultado siempre corresponde a lo que se ve. */}
        <fieldset disabled={pending} className="grid min-w-0 gap-4 md:grid-cols-2">
          <fieldset className="min-w-0 space-y-2 rounded-lg border p-3">
            <legend className={legend}>Oferta esperada</legend>
            <Field label="Identificador" value={e.promoId} onChange={(v) => setExpected('promoId', v)} placeholder="club-norte-enero" />
            <Field label="Club" value={e.club} onChange={(v) => setExpected('club', v)} />
            <Field label="Oferta" value={e.offer} onChange={(v) => setExpected('offer', v)} />
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Desde" type="date" value={e.validFrom} onChange={(v) => setExpected('validFrom', v)} />
              <Field label="Hasta" type="date" value={e.validTo} onChange={(v) => setExpected('validTo', v)} />
            </div>
            <Field label="Zona horaria del club" value={e.timezone} onChange={(v) => setExpected('timezone', v)} placeholder="Europe/Madrid" />
          </fieldset>

          <fieldset className="min-w-0 space-y-2 rounded-lg border p-3">
            <legend className={legend}>Landing ficticia</legend>
            <Field label="Dirección" value={l.url} onChange={(v) => setLanding('url', v)} placeholder="https://club-norte.example/promo" />
            <Field label="Club" value={l.club} onChange={(v) => setLanding('club', v)} />
            <Field label="Oferta" value={l.offer} onChange={(v) => setLanding('offer', v)} />
            <p className="text-xs text-muted-foreground">La oferta debe ser exactamente la esperada (solo se ignoran mayúsculas, tildes y espacios).</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Desde" type="date" value={l.validFrom} onChange={(v) => setLanding('validFrom', v)} />
              <Field label="Hasta" type="date" value={l.validTo} onChange={(v) => setLanding('validTo', v)} />
            </div>
            <Field label="Zona horaria" value={l.timezone} onChange={(v) => setLanding('timezone', v)} />
            <div className="text-xs">
              <p className="font-medium">Formulario (destino simulado)</p>
              <table className="mt-1 w-full">
                <thead className="text-muted-foreground">
                  <tr>
                    <th className="text-left font-normal">Campo</th>
                    <th className="font-normal">Existe</th>
                    <th className="font-normal">Obligatorio</th>
                  </tr>
                </thead>
                <tbody>
                  {LEAD_FIELDS.map((f) => (
                    <tr key={f}>
                      <td>{FIELD_LABEL[f]}</td>
                      <td className="text-center">
                        <input type="checkbox" aria-label={`${FIELD_LABEL[f]} existe`} checked={l.form.fields.includes(f)} onChange={() => toggle('fields', f)} />
                      </td>
                      <td className="text-center">
                        <input type="checkbox" aria-label={`${FIELD_LABEL[f]} obligatorio`} checked={l.form.required.includes(f)} onChange={() => toggle('required', f)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </fieldset>
        </fieldset>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} {blocked ? 'Reintentar' : 'Comprobar y pasar a revisión'}
          </Button>
          {unchecked && !pending && <Badge tone="warning">Cambios sin comprobar</Badge>}
          <span className="text-xs text-muted-foreground">
            {storage === 'no-disponible' ? 'Este navegador no permite guardar el borrador.' : 'El borrador se guarda en este navegador, solo para ti.'}
          </span>
        </div>
        {storage === 'danado' && <p className="text-sm text-muted-foreground">El borrador guardado no se podía leer; se ha cargado el ejemplo.</p>}
      </form>

      {error && <p role="alert" className="mt-4 rounded-lg border border-destructive/40 bg-destructive-soft px-3 py-2 text-sm text-destructive">{error}</p>}

      {outcome && (
        <div className="mt-4 space-y-3" role="status">
          <p
            className={cn(
              'rounded-lg px-3 py-2 text-sm font-medium',
              outcome.status === 'bloqueada' ? 'bg-destructive-soft text-destructive' : outcome.status === 'creada' ? 'bg-success-soft text-success' : 'bg-info-soft text-info'
            )}
          >
            {outcome.status === 'bloqueada'
              ? `Bloqueada: ${failed.length} punto${failed.length === 1 ? '' : 's'} por corregir. No se ha creado nada.`
              : outcome.status === 'creada'
                ? 'Revisión creada en la bandeja simulada de Ads, con su aviso interno.'
                : outcome.sameVersion
                  ? 'Ya estaba en la bandeja: no se ha creado otra.'
                  : 'Ya hay una revisión de esta promoción (de otra versión): no se crea otra. Descártala para repetir.'}
          </p>
          <ul className="space-y-1 text-sm">
            {outcome.verdict.checks.map((c) => (
              <li key={c.code} className="flex gap-2">
                {c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Correcto" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Bloquea" />}
                <span className="min-w-0 break-words">
                  <b className="font-medium">{c.label}:</b> {c.detail}
                  {!c.ok && c.fix && <span className="block text-sm text-muted-foreground">Cómo corregirlo: {c.fix}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <Inbox className="size-4 text-brand" aria-hidden /> Bandeja simulada de Ads
          </h3>
          <Button size="sm" variant="ghost" onClick={reload} disabled={pending} aria-label="Actualizar la bandeja">
            <RotateCcw />
          </Button>
        </div>
        {inbox.reviews.length === 0 ? (
          <EmptyState icon={Inbox} title="Sin revisiones" description="Cuando una landing ficticia pase todas las comprobaciones, su revisión aparecerá aquí." className="py-8" />
        ) : (
          <ul className="divide-y rounded-lg border">
            {inbox.reviews.map((r) => {
              const notice = inbox.notices.find((n) => n.promoId === r.promoId);
              return (
                <li key={r.promoId} className="min-w-0 space-y-2 p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-medium">
                        {r.offer} · {r.club}
                      </p>
                      <p className="break-words text-xs text-muted-foreground">
                        {r.promoId} · <span className="whitespace-nowrap">{r.validFrom} → {r.validTo}</span> ({r.timezone}) · <span className="break-all">{r.landingUrl}</span>
                      </p>
                    </div>
                    <Badge tone={r.status === 'pendiente' ? 'warning' : 'success'}>{r.status === 'pendiente' ? 'Revisión pendiente' : 'Revisada'}</Badge>
                  </div>
                  <p className="break-words text-xs text-muted-foreground">
                    Verificada el {r.verifiedOn} por {r.createdBy} ({fmt.format(new Date(r.createdAt))}) · versión <span className="break-all">{r.fingerprint}</span>
                    {r.reviewedAt && ` · revisada por ${r.reviewedBy} (${fmt.format(new Date(r.reviewedAt))})`}
                  </p>
                  {notice && (
                    <p className="flex gap-1.5 rounded-md bg-muted px-2 py-1 text-xs">
                      <BellRing className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 break-words">
                        <b>Aviso interno simulado (no enviado) a {notice.to}:</b> {notice.text}
                      </span>
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {r.status === 'pendiente' && (
                      <Button size="sm" variant="outline" onClick={() => markReviewed(r.promoId)} disabled={pending}>
                        <CheckCircle2 /> Marcar revisada
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => discard(r.promoId)} disabled={pending}>
                      <Trash2 /> Descartar ensayo
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Section>
  );
}
