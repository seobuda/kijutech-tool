// Google Ads v2 · Mes y presupuesto: los bloques del diseño (Mes.dc.html). Sin estado; el cierre con formulario va aparte.
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { conDatosHasta, contraQue, day, money, num, pct, plural } from '@/lib/ads/format';
import type { MesDatos } from '@/lib/ads/mes-datos';
import { barraRango, epoca, faltanParaInvertir, lecturaGasto, lecturaResultado, proyeccionGasto, ritmoDelMes, type Lectura } from '@/lib/ads/mes-v2';
import { palabras } from '@/lib/ads/palabras-tipo';
import { Caja, TituloSeccion, Vacio, boton } from '../../../_ui/v2';
import { CierrePasos } from './cierre-pasos';

const COLOR: Record<Lectura['tono'], string> = { bien: 'text-success', ojo: 'text-warning-strong', neutro: 'text-muted-foreground' };
const BARRA: Record<Lectura['tono'], string> = { bien: 'bg-success', ojo: 'bg-warning-strong', neutro: 'bg-muted-foreground' };
/** «Noviembre», sin el año. */
export const nombreMes = (label: string): string => {
  const m = label.split(' de ')[0];
  return m.charAt(0).toUpperCase() + m.slice(1);
};
const signo = (n: number) => `${n > 0 ? '+' : ''}${pct(n)}`;

export function AvisoCierre({ d }: { d: MesDatos }) {
  const { cierre } = d;
  if (!cierre.finished || cierre.stored?.status === 'cerrado') return null;
  const bloqueo = cierre.computed.blockedReason;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning-strong/70 bg-warning-soft px-4 py-3.5 text-sm">
      <p className="min-w-0">
        <strong className="text-warning-strong">{nombreMes(cierre.monthLabel)} está sin cerrar.</strong> {bloqueo ?? 'Tú preparas el cierre y el informe; tu responsable lo aprueba y lo envía.'}
      </p>
      {!bloqueo && <a href="#cierre" className={boton('principal')}>Preparar el cierre</a>}
    </div>
  );
}

export function VaAsi({ d }: { d: MesDatos }) {
  const c = d.mes.computed.close;
  const w = palabras(d.cuenta.tipo);
  const mes = nombreMes(d.mes.monthLabel);
  const aMedias = d.mes.finished && d.mes.stored?.status !== 'cerrado' && d.mes.computed.blockedReason !== null;
  const titulo = aMedias ? `${mes}, de momento` : d.mes.finished ? `${mes} fue así` : `${mes} va así`;
  if (c.status !== 'ready') {
    return (
      <Caja aria-label={titulo}>
        <TituloSeccion>{titulo}</TituloSeccion>
        <div className="mt-3"><Vacio titulo="Aún no hay cifras de este mes">Google termina de contar unos días después. Las primeras cifras fiables llegan el día 4.</Vacio></div>
      </Caja>
    );
  }
  const p = d.prevision;
  const ritmo = ritmoDelMes(c);
  const gasto = lecturaGasto(c);
  const acabara = proyeccionGasto(c);
  const lectura = lecturaResultado(ritmo, p, c.monthMature);
  const barra = barraRango(p, ritmo);
  const e = epoca(p);
  const parte = c.reference ? Math.min(100, Math.round((c.spend / c.reference.amount) * 100)) : null;
  return (
    <Caja aria-label={titulo}>
      <TituloSeccion>{titulo}</TituloSeccion>
      <div className="mt-3 grid gap-x-8 gap-y-5 md:grid-cols-2">
        <div className="space-y-1.5 text-sm">
          <h3 className="font-semibold">Gasto</h3>
          <p className="flex justify-between gap-3 text-muted-foreground">
            <span>{aMedias ? `Gastado hasta el ${day(c.effective.to)}` : 'Gastado'}: <b className="text-foreground tabular-nums">{money(c.spend, d.cuenta.moneda)}</b></span>
            <span>{c.reference ? `${c.reference.mode === 'acuerdo' ? 'Pactado' : 'Suma de presupuestos diarios'}: ${money(c.reference.amount, d.cuenta.moneda)}` : 'Sin presupuesto previsto'}</span>
          </p>
          <div role="img" aria-label={parte === null ? 'Sin presupuesto con el que comparar' : `Gastado el ${parte} % de ${contraQue(c.reference?.mode)}`} className={cn('h-2.5 overflow-hidden rounded-full', parte === null ? 'border border-dashed border-input' : 'bg-secondary')}>
            {parte !== null && <div className={cn('h-full rounded-full', BARRA[gasto.tono])} style={{ width: `${parte}%` }} />}
          </div>
          <p>
            {acabara !== null && <>Acabará en unos <b className="tabular-nums">{money(acabara, d.cuenta.moneda)}</b>{c.deviation !== null && ` (${signo(c.deviation)})`}{conDatosHasta(c.paceHasta)}. </>}
            {c.monthMature && c.deviation !== null && <>Frente a {contraQue(c.reference?.mode)}: <b>{signo(c.deviation)}</b>. </>}
            <span className={COLOR[gasto.tono]}>{gasto.texto}</span>
          </p>
        </div>
        <div className="space-y-1.5 text-sm">
          <h3 className="font-semibold">{w.Varios}</h3>
          <p className="flex justify-between gap-3 text-muted-foreground">
            <span>{c.monthMature ? 'Todo el mes' : `Hasta el ${day(c.effective.to)}`}: <b className="text-foreground tabular-nums">{num(c.conversions)}</b></span>
            {!c.monthMature && <span>{ritmo === null ? 'Aún es pronto para ver el ritmo' : `A este ritmo, unos ${num(ritmo, 0)} en el mes`}</span>}
          </p>
          {barra ? (
            <div role="img" aria-label={`Brain esperaba entre ${num(p.bajo, 0)} y ${num(p.alto, 0)} ${w.varios}, lo más probable ${num(p.probable, 0)}.${ritmo === null ? '' : ` El ritmo actual apunta a ${num(ritmo, 0)}.`}`} className="relative h-2.5 rounded-full bg-secondary">
              <div className="absolute inset-y-0 border border-muted-foreground/80 bg-input" style={{ left: `${barra.desde}%`, width: `${barra.hasta - barra.desde}%` }} />
              <div className="absolute -inset-y-0.5 w-0.5 bg-foreground" style={{ left: `${barra.probable}%` }} />
              {barra.ritmo !== null && <div className={cn('absolute -inset-y-0.5 w-0.5', lectura?.tono === 'ojo' ? 'bg-warning-strong' : 'bg-success')} style={{ left: `${barra.ritmo}%` }} />}
            </div>
          ) : (
            <div aria-hidden className="h-2.5 rounded-full border border-dashed border-input" />
          )}
          {barra ? (
            <p>
              Brain esperaba <b className="tabular-nums">{num(p.probable, 0)}</b> (entre {num(p.bajo, 0)} y {num(p.alto, 0)}). {lectura && <span className={COLOR[lectura.tono]}>{lectura.texto}</span>}{' '}
              {/* D3: criterio único y provisional hasta que Enric elija (§11.6). */}
              <span className="rounded-md border border-dashed border-input px-1.5 text-xs whitespace-nowrap text-muted-foreground">Previsión provisional</span>
            </p>
          ) : (
            <p className="text-muted-foreground">Brain no tiene datos suficientes para esperar una cifra.</p>
          )}
        </div>
      </div>
      {e && (
        <p className="mt-4 rounded-lg bg-secondary/50 px-3.5 py-3 text-sm">
          <b>{e.flojo ? 'Por qué se espera menos este mes:' : 'Por qué se espera más este mes:'}</b> {mes.toLowerCase()} suele ser un mes {e.flojo ? 'flojo' : 'fuerte'} para {d.cuenta.nombre}. En su historial, el mismo gasto trae un {e.porcentaje} % {e.flojo ? 'menos' : 'más'}.{e.flojo && ' Una bajada no es, por sí sola, un problema.'}
        </p>
      )}
    </Caja>
  );
}

/** `null` = falta el dato; `false` = se sabe que falla. */
function Dato({ ok, children }: { ok: boolean | null; children: string }) {
  return (
    <span className={cn('rounded-full px-3 py-1.5 text-xs font-medium', ok ? 'bg-success-soft text-success' : ok === false ? 'bg-destructive-soft text-destructive' : 'bg-secondary')}>
      <span aria-hidden>{ok ? '✓' : ok === false ? '✕' : '?'} </span>
      {!ok && <span className="sr-only">{ok === false ? 'Falla: ' : 'Falta: '}</span>}
      {children}
    </span>
  );
}

export function Invertir({ d }: { d: MesDatos }) {
  const w = palabras(d.cuenta.tipo);
  const m = d.margen;
  const faltan = faltanParaInvertir(m);
  const base = `/dashboard/ads/cuentas/${d.cuenta.id}`;
  const listo = m.medicion === true && faltan === 0;
  const texto = listo
    ? 'Están los datos. Mira cuánto margen hay antes de proponer una subida.'
    : m.medicion === false
      ? 'Todavía no se puede decir. Primero hay que arreglar la medición.'
      : faltan
        ? `Todavía no se puede decir. ${faltan === 1 ? 'Falta un dato' : 'Faltan dos datos'} del cliente.`
        : 'Todavía no se puede decir. Falta comprobar que la cuenta mide bien.';
  const ver = `${base}/planificacion?vista=margen`;
  const [href, enlace] = listo ? [ver, 'Ver el margen y los escenarios →'] : m.medicion === false || !faltan ? ['/dashboard/ads/medicion', 'Ver la medición →'] : [`${base}/objetivo`, 'Se resuelve con el objetivo →'];
  return (
    <Caja aria-label="¿Se puede invertir más?">
      <TituloSeccion nota={texto}>¿Se puede invertir más?</TituloSeccion>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Dato ok={m.medicion}>{`Cuenta bien ${d.cuenta.tipo === 'contactos' ? 'los leads' : d.cuenta.tipo === 'tienda' ? 'las ventas' : 'las conversiones'}`}</Dato>
        <Dato ok={m.coste || null}>{`Cuánto puede costar ${w.costeUno}`}</Dato>
        <Dato ok={m.capacidad || null}>{d.cuenta.tipo === 'tienda' ? 'Cuántos pedidos más puede servir' : 'Cuántos clientes más puede atender'}</Dato>
        <Link href={href} className="inline-flex min-h-11 items-center px-1 text-sm font-medium text-brand underline underline-offset-2">{enlace}</Link>
      </div>
      {!listo && <Link href={ver} className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-2">Ver los escenarios de presupuesto</Link>}
    </Caja>
  );
}

function Cifra3({ etiqueta, valor, nota, tono = 'neutro' }: { etiqueta: string; valor: string; nota: string; tono?: Lectura['tono'] }) {
  return (
    <div className="rounded-lg bg-secondary/50 px-3.5 py-3">
      <dt className="text-sm text-muted-foreground">{etiqueta}</dt>
      <dd className="text-2xl font-bold tabular-nums">{valor}</dd>
      <dd className={cn('text-sm', COLOR[tono])}>{nota}</dd>
    </div>
  );
}

export function Cierre({ d, canEdit, isAdmin }: { d: MesDatos; canEdit: boolean; isAdmin: boolean }) {
  const { cierre: v, previsionCierre: p } = d;
  const c = v.computed.close;
  const w = palabras(d.cuenta.tipo);
  const mes = nombreMes(v.monthLabel).toLowerCase();
  if (!v.finished) return null;
  const cerrado = v.stored?.status === 'cerrado';
  const objetivo = v.computed.targetCpl;
  // Mes acabado pero sin madurar o con descargas pendientes: cifras parciales. Se rotulan así, sin compararlas ni cotejarlas.
  const bloqueo = cerrado ? null : v.computed.blockedReason;
  const parcial = bloqueo && c.status === 'ready' ? `parcial, hasta el ${day(c.effective.to)}${c.missingDays ? `, con ${plural(c.missingDays, 'día', 'días')} sin descargar` : ''}` : null;
  const lectura = c.status === 'ready' && !bloqueo ? lecturaResultado(c.conversions, p, true) : null;
  const dentro = c.status === 'ready' && p.bajo !== null && p.alto !== null && c.conversions >= p.bajo && c.conversions <= p.alto;
  const informeListo = v.report.status === 'en_aprobacion';
  const pasos = Number(cerrado && v.stored?.invoice != null) + Number(informeListo) + Number(cerrado);
  const contra = objetivo && { linea_base: 'su media', acordado: 'lo pactado', provisional: 'el objetivo provisional' }[objetivo.kind];
  return (
    <Caja id="cierre" aria-labelledby="cierre-titulo" className="scroll-mt-24">
      <TituloSeccion accion={<span className="text-sm text-muted-foreground">{pasos} de 3 pasos</span>}><span id="cierre-titulo">Cierre de {mes}</span></TituloSeccion>
      {c.status === 'ready' && (
        <dl className="mt-3 grid gap-3 sm:grid-cols-3">
          <Cifra3 etiqueta="Gasto" valor={money(c.spend, d.cuenta.moneda)} nota={parcial ?? (c.deviation === null ? 'sin presupuesto con el que comparar' : `${signo(c.deviation)} sobre ${contraQue(c.reference?.mode)}`)} tono={parcial ? 'neutro' : c.verdict === 'en_banda' ? 'bien' : c.verdict === 'sin_referencia' ? 'neutro' : 'ojo'} />
          <Cifra3 etiqueta={w.Varios} valor={num(c.conversions)} nota={parcial ?? (lectura ? `${dentro ? 'dentro' : 'fuera'} de lo que Brain esperaba (${num(p.bajo, 0)}–${num(p.alto, 0)})` : 'sin previsión con la que comparar')} tono={lectura?.tono ?? 'neutro'} />
          <Cifra3
            etiqueta={w.coste}
            valor={c.cpl === null ? 'Sin datos' : money(c.cpl, d.cuenta.moneda)}
            nota={parcial ?? (c.cpl === null ? `hubo 0 ${w.varios}` : objetivo ? `${money(c.cpl, d.cuenta.moneda) === money(objetivo.value, d.cuenta.moneda) ? 'igual' : c.cpl < objetivo.value ? 'mejor' : 'peor'} que ${contra} (${money(objetivo.value, d.cuenta.moneda)})` : 'sin nada con lo que comparar')}
            tono={parcial || c.cpl === null || !objetivo || objetivo.kind === 'provisional' ? 'neutro' : c.cpl <= objetivo.value || money(c.cpl, d.cuenta.moneda) === money(objetivo.value, d.cuenta.moneda) ? 'bien' : 'ojo'}
          />
        </dl>
      )}
      <CierrePasos
        accountId={d.cuenta.id} month={v.month} mes={mes} gasto={bloqueo ? null : c.spend} moneda={d.cuenta.moneda} bloqueo={bloqueo} canEdit={canEdit} isAdmin={isAdmin}
        cerrado={cerrado ? { el: v.stored?.closedAt ?? null, factura: v.stored?.invoice ?? null, nota: v.stored?.notes ?? null } : null}
        informe={{ href: `/dashboard/ads/cuentas/${d.cuenta.id}/informe?mes=${v.month}`, estado: !informeListo ? 'pendiente' : v.report.messageStatus === 'enviado' ? 'enviado' : 'en_revision' }}
      />
    </Caja>
  );
}
