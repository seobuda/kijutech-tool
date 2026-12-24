'use client';

// Google Ads v2 · las tres preguntas y el coste máximo en vivo. El borrador es el mismo del acuerdo completo (este navegador):
// lo que se empieza aquí se puede acabar allí. Pactar crea una versión nueva y solo lo ve el responsable.
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { parseEsNumber, toEsInput } from '@/lib/ads/es-number';
import { money, when } from '@/lib/ads/format';
import { acuerdoRapido, FUENTES, maximo, PREGUNTAS, problemaRespuesta, respuestasDe, type Respuestas, type TipoObjetivo } from '@/lib/ads/objetivo-rapido';
import { palabras } from '@/lib/ads/palabras-tipo';
import { saveAdsAgreementAction } from '@/lib/ads/revision-actions';
import type { AgreementForm, Quality } from '@/lib/ads/revision-rules';
import { Caja, boton } from '../../../_ui/v2';
import { draftKey, parseDraft, type AgreementDraft } from '../acuerdo/agreement-check';

type Props = {
  accountId: string; cuenta: string; tipo: TipoObjetivo; base: AgreementForm; inicial: Respuestas | null; moneda: string | null; leadsPorMes: number | null;
  canEdit: boolean; isAdmin: boolean; noSePuede: string | null; /** Hay cuota de agencia y quien mira no la ve: la cifra sale sin restarla. */ faltaCuota?: boolean; necesitaMotivo: boolean;
  /** Hoy en la zona de la cuenta, y la versión sobre la que se pacta (null si es la primera). */
  hoy: string; version: number | null;
  /** Hay un acuerdo con varios servicios o márgenes: pactar aquí lo sustituiría por uno sencillo. */
  completo: boolean;
  ahora: number | null; media90: number | null; lateral: ReactNode;
};
type Textos = Record<'uno' | 'dos' | 'parte', string>;
const CAMPO = 'min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-ring aria-invalid:border-destructive';
const textosDe = (r: Respuestas | null): Textos => ({ uno: toEsInput(r?.uno), dos: toEsInput(r?.dos), parte: toEsInput(r?.parte) });

export function Rapido(p: Props) {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [t, setT] = useState<Textos>(textosDe(p.inicial));
  const [fuente, setFuente] = useState<Quality>(p.inicial?.fuente ?? 'cliente');
  const [con, setCon] = useState(p.base.agreedWith);
  const [presupuesto, setPresupuesto] = useState(toEsInput(p.base.budgetUsual));
  const [motivo, setMotivo] = useState('');
  // Es la de las respuestas que hay en pantalla: no cambia al refrescar, solo al pactar desde aquí.
  const [version, setVersion] = useState(p.version);
  const [pactando, setPactando] = useState(false);
  const [borrador, setBorrador] = useState<AgreementDraft | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const w = palabras(p.tipo);
  const r: Respuestas = { uno: parseEsNumber(t.uno), dos: parseEsNumber(t.dos), parte: parseEsNumber(t.parte), fuente };
  const { valor, error } = maximo(p.base, p.tipo, r, p.leadsPorMes);
  const form = (): AgreementForm => ({ ...acuerdoRapido(p.base, p.tipo, r, p.hoy), agreedWith: con.trim(), budgetUsual: parseEsNumber(presupuesto) });

  useEffect(() => {
    try {
      const d = parseDraft(window.localStorage.getItem(draftKey(p.accountId)));
      if (d && respuestasDe(d.form, p.tipo) && JSON.stringify(d.form) !== JSON.stringify(p.base)) setBorrador(d);
    } catch {
      // Sin almacenamiento en el navegador: la pantalla funciona igual, sin borrador.
    }
    // Solo al abrir: después de guardar no hay que volver a ofrecerlo.
  }, []);

  const guarda = () => {
    try {
      window.localStorage.setItem(draftKey(p.accountId), JSON.stringify({ at: new Date().toISOString(), form: form(), reason: motivo } satisfies AgreementDraft));
      setBorrador(null);
      setMsg({ ok: true, texto: 'Borrador guardado en este navegador. El objetivo no cambia hasta que se pacte.' });
    } catch {
      setMsg({ ok: false, texto: 'Este navegador no deja guardar el borrador. No cierres la página.' });
    }
  };
  const copia = async () => {
    const texto = [
      `Objetivo de ${p.cuenta}, para revisar y pactar:`,
      ...PREGUNTAS[p.tipo].map((q, i) => `${i + 1}. ${q.titulo} ${t[q.clave].trim()}${q.unidad === '%' ? ' %' : q.unidad === 'dinero' ? ` ${p.moneda ?? 'EUR'}` : ''}`),
      `De dónde sale: ${FUENTES(p.tipo).find((f) => f.valor === fuente)!.texto}.`,
      `${w.coste} máximo: ${money(valor, p.moneda, { decimals: 2 })}.`,
      ...(p.faltaCuota ? ['Falta restar la cuota de la agencia: el máximo pactado será menor.'] : []),
      `${window.location.origin}${window.location.pathname}`
    ].join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      setMsg({ ok: true, texto: 'Copiado. Pégaselo a tu responsable: Brain todavía no se lo pasa solo.' });
    } catch {
      setMsg({ ok: false, texto: 'No se pudo copiar en este navegador.' });
    }
  };
  const faltaPactar = p.noSePuede ?? (valor === null ? 'Faltan respuestas.' : !con.trim() ? 'Di con quién se pactó.' : !(parseEsNumber(presupuesto)! > 0) ? 'Falta el presupuesto habitual.' : p.necesitaMotivo && motivo.trim().length < 3 ? 'Di por qué cambia.' : null);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <Caja aria-label="Las tres preguntas" className="space-y-5">
        {borrador && (
          <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm">
            <span className="flex-1">Tienes un borrador del {when(borrador.at)}.</span>
            <button type="button" className={boton('secundario')} onClick={() => { const x = respuestasDe(borrador.form, p.tipo)!; setT(textosDe(x)); setFuente(x.fuente); setCon(borrador.form.agreedWith); setPresupuesto(toEsInput(borrador.form.budgetUsual)); setMotivo(borrador.reason); setBorrador(null); }}>Recuperarlo</button>
          </div>
        )}
        {p.completo && <p className="rounded-lg bg-info-soft px-3 py-2 text-sm">Esta cuenta ya tiene un acuerdo completo. Cámbialo en «Acuerdo completo», más abajo: pactar aquí lo sustituiría.</p>}
        <ol className="space-y-5">
          {PREGUNTAS[p.tipo].map((q, i) => {
            const n = r[q.clave];
            const mal = t[q.clave].trim() && n === null ? 'No se entiende la cifra. Por ejemplo: 1.500 o 23,5.' : problemaRespuesta(p.tipo, q.clave, n);
            const unidad = q.unidad === 'dinero' ? (!p.moneda || p.moneda === 'EUR' ? '€' : p.moneda) : q.unidad;
            return (
              <li key={q.clave} className="flex gap-3">
                <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold">{i + 1}</span>
                <label className="block min-w-0">
                  <span className="block font-semibold">{q.titulo}</span>
                  <span className="block text-sm text-muted-foreground">{q.ayuda}</span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <input className={cn(CAMPO, 'max-w-40')} inputMode="decimal" value={t[q.clave]} readOnly={!p.canEdit} aria-invalid={Boolean(mal) || undefined} onChange={(e) => setT((x) => ({ ...x, [q.clave]: e.target.value }))} />
                    <span className="text-sm text-muted-foreground">{unidad}</span>
                  </span>
                  {mal && <span role="alert" className="block text-sm text-destructive">{mal}</span>}
                </label>
              </li>
            );
          })}
        </ol>
        <fieldset disabled={!p.canEdit}>
          <legend className="mb-2 text-sm font-medium">¿De dónde salen estos datos?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {FUENTES(p.tipo).map((f) => (
              <label key={f.valor} className={cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm', fuente === f.valor ? 'border-brand' : 'border-input')}>
                <input type="radio" name="fuente" className="accent-brand" checked={fuente === f.valor} onChange={() => setFuente(f.valor)} />
                {f.texto}
              </label>
            ))}
          </div>
        </fieldset>
        {p.canEdit && (
          <div className="space-y-3 border-t pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={boton('borde')} onClick={guarda}>Guardar borrador</button>
              {p.isAdmin ? (
                <button type="button" className={boton('principal', 'ml-auto')} disabled={valor === null || p.completo} aria-expanded={pactando} onClick={() => setPactando(true)}>Pactar el objetivo</button>
              ) : (
                <>
                  <span className="ml-auto text-sm text-muted-foreground">Pactarlo con el cliente lo hace tu responsable</span>
                  <button type="button" className={boton('principal')} disabled={valor === null} onClick={copia}>Copiar para mi responsable</button>
                </>
              )}
            </div>
            {pactando && p.isAdmin && (
              <form
                className="space-y-3 rounded-lg border border-brand p-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (faltaPactar) return;
                  start(async () => {
                    const x = await saveAdsAgreementAction(p.accountId, form(), p.necesitaMotivo ? motivo : null, version);
                    if (!x.ok) return setMsg({ ok: false, texto: x.error });
                    try { window.localStorage.removeItem(draftKey(p.accountId)); } catch { /* sin borrador que quitar */ }
                    setMsg({ ok: true, texto: `Pactado: ${money(x.cplMax, p.moneda, { decimals: 2 })} como máximo por ${w.uno}.` });
                    setVersion(x.version);
                    setPactando(false);
                    router.refresh();
                  });
                }}
              >
                <p className="text-sm">Brain usará <b>{money(valor, p.moneda, { decimals: 2 })}</b> como máximo por {w.uno} en todas las pantallas. La versión anterior se conserva.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm">Con quién se pactó<input className={CAMPO} maxLength={100} value={con} onChange={(e) => setCon(e.target.value)} /></label>
                  <label className="text-sm">Presupuesto habitual al mes<input className={CAMPO} inputMode="decimal" value={presupuesto} onChange={(e) => setPresupuesto(e.target.value)} /></label>
                  {p.necesitaMotivo && <label className="text-sm sm:col-span-2">Por qué cambia<input className={CAMPO} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" className={boton('principal')} disabled={pendiente || faltaPactar !== null}>Confirmar el objetivo</button>
                  <button type="button" className={boton('borde')} onClick={() => setPactando(false)}>Cancelar</button>
                  {faltaPactar && <span className="text-sm text-muted-foreground">{faltaPactar}</span>}
                </div>
              </form>
            )}
            {msg && <p role={msg.ok ? 'status' : 'alert'} className={cn('text-sm', msg.ok ? 'text-success' : 'text-destructive')}>{msg.texto}</p>}
          </div>
        )}
      </Caja>
      <aside className="space-y-4">
        <Caja aria-label={`${w.coste} máximo`} className="p-4">
          <p className="text-sm text-muted-foreground">Coste máximo por {w.uno}</p>
          <p aria-live="polite" className={cn('text-3xl font-bold tabular-nums', valor === null && 'text-muted-foreground')}>{valor === null ? '— €' : money(valor, p.moneda, { decimals: 2 })}</p>
          <p className={cn('mt-1 text-sm', error ? 'text-destructive' : 'text-muted-foreground')}>{error ?? 'Se calcula solo al rellenar las tres respuestas.'}</p>
          <p className="mt-3 border-t pt-3 text-sm text-muted-foreground">
            {p.ahora === null && p.media90 === null ? `Todavía no hay ${w.varios} para comparar.` : (
              <>Para comparar: ahora cada {w.uno} cuesta {p.ahora === null ? 'sin datos' : <>unos <b className="text-foreground">{money(p.ahora, p.moneda)}</b></>} y su media de 90 días es {p.media90 === null ? 'sin datos' : <b className="text-foreground">{money(p.media90, p.moneda)}</b>}.</>
            )}
          </p>
        </Caja>
        {p.lateral}
      </aside>
    </div>
  );
}
