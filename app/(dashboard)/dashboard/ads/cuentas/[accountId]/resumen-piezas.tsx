// Google Ads v2 · piezas del Resumen de cuenta (diseno-original/pantallas/Resumen.dc.html). Presentación pura: datos por
// propiedades, sin estado. La tarea grande, con sus pasos y botones, es de «Qué hacer»: aquí solo una fila que lleva a ella.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { AvanceDescarga, EstadoPaso, PasoDescarga } from '@/lib/ads/avance-descarga';
import { palabras, type Factor, type TipoCuenta, type Tramo } from '@/lib/ads/cuenta-v2';
import { cifrasTexto, diaSemana, horaDe, primeraLectura, type CifrasDia, type DiaReciente, type Lectura } from '@/lib/ads/dias-frescos';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { contraQue, num, pct } from '@/lib/ads/format';
import { TriangleAlert } from 'lucide-react';
import { InfoTip } from '../../info-tip';
import { boton, Caja, ChipConfianza, ChipNivel } from '../../_ui/v2';

export const enlace = 'inline-flex min-h-11 items-center font-medium text-brand underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring';

/** Los factores en una línea: «De cada 100 que los ven, pinchan · 5,9 → 5,3». */
export function FactoresLinea({ factores }: { factores: Factor[] }) {
  return (
    <dl className={cn('grid gap-2.5 sm:grid-cols-2', factores.length > 3 ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
      {factores.map((f) => (
        <div key={f.clave} className="rounded-lg bg-secondary/50 px-3.5 py-2.5">
          <dt className="text-sm text-muted-foreground">{f.etiqueta}</dt>
          <dd className={cn('font-semibold tabular-nums', f.tono === 'mal' && 'text-destructive', f.tono === 'bien' && 'text-success')}>
            {f.frase}
            {f.masPesa && <span className="block text-xs font-normal text-muted-foreground">lo que más pesa</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function FilaTarea({ t, n, href }: { t: Tarea; n: number; href: string }) {
  return (
    <li>
      <Link href={href} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card px-5 py-3.5 hover:border-input focus-visible:outline-2 focus-visible:outline-ring', n === 1 && 'border-brand hover:border-brand')}>
        <span aria-hidden className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold', n === 1 ? 'bg-brand text-brand-foreground' : 'bg-secondary')}>{n}</span>
        <span className="min-w-0 flex-1 basis-60">
          <span className="flex flex-wrap items-center gap-2">
            <ChipConfianza valor={t.confianza} />
            <ChipNivel valor={t.nivel} />
          </span>
          <span className="mt-1 block font-semibold">{t.titulo}</span>
        </span>
        {t.impacto && (
          <span className="text-right text-sm text-muted-foreground tabular-nums">
            <span className="block text-base font-semibold text-foreground">{t.impacto.valor}</span>
            {t.impacto.texto}
          </span>
        )}
      </Link>
    </li>
  );
}

export function FilaDuda({ t, href, mas }: { t: Tarea; href: string; mas: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-dashed border-input px-5 py-2 text-sm">
      <ChipConfianza valor="por_comprobar">En duda</ChipConfianza>
      <span className="min-w-0 flex-1 basis-60">
        {t.titulo}
        {t.esperaDatos ? ' · Brain lo mira solo cuando lleguen los datos.' : ''}
        {mas > 0 && <span className="text-muted-foreground"> · y {num(mas)} más en duda</span>}
      </span>
      <Link href={href} className={enlace}>{t.esperaDatos ? 'Ver' : `Comprobar · ${num(t.minutos)} min`}</Link>
    </div>
  );
}

const COLOR: Record<Tramo['clave'], string> = { sin_marca: 'bg-brand', busqueda: 'bg-brand', marca: 'bg-chart-2', pmax: 'bg-chart-3', otras: 'bg-muted-foreground' };
/** Barra de origen. El color nunca va solo: cada tramo tiene su nombre y su cifra debajo. El informe usa los mismos colores. */
export function BarraOrigen({ tramos }: { tramos: Tramo[] }) {
  const total = tramos.reduce((s, t) => s + t.valor, 0);
  return (
    <>
      <div aria-hidden className="flex h-8 gap-0.5 overflow-hidden rounded-lg">
        {tramos.map((t) => <span key={t.clave} className={COLOR[t.clave]} style={{ width: `${(t.valor / total) * 100}%` }} />)}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {tramos.map((t) => (
          <li key={t.clave} className="flex items-center gap-1.5">
            <span aria-hidden className={cn('size-2.5 rounded-sm', COLOR[t.clave])} />
            {t.etiqueta} <strong className="tabular-nums">{num(t.valor)}</strong>
            <span className="text-muted-foreground tabular-nums">{pct(t.valor / total)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Tarjeta({ etiqueta, valor, children, href, accion, tono }: { etiqueta: string; valor: ReactNode; children?: ReactNode; href?: string; accion?: string; tono?: 'bien' | 'mal' | 'aviso' }) {
  return (
    <section className="flex flex-col rounded-xl border bg-card px-5 py-4">
      <h2 className="text-sm text-muted-foreground">{etiqueta}</h2>
      <p className={cn('mt-0.5 text-lg font-semibold', tono === 'bien' && 'text-success', tono === 'mal' && 'text-destructive', tono === 'aviso' && 'text-warning-strong')}>{valor}</p>
      {children && <div className="mt-1.5 space-y-2 text-sm text-muted-foreground">{children}</div>}
      {href && accion && <Link href={href} className={cn(enlace, 'mt-auto self-start text-sm')}>{accion}</Link>}
    </section>
  );
}

/**
 * Los días que las cifras de arriba dejan fuera: hoy (la misma suma y hora que Datos, por horas), ayer y anteayer. Sin coste por
 * resultado, comparación ni color: son cifras a medias.
 */
export function AunNoCuentan({ hoy, dias, today, moneda, tipo, href }: { hoy: (Lectura & { cifras: CifrasDia | null }) | null; dias: DiaReciente[] | null; today: string; moneda: string | null; tipo: TipoCuenta; href: string }) {
  const anteriores = [...(dias ?? [])].sort((a, b) => b.day.localeCompare(a.day));
  return (
    <section className="flex flex-col rounded-xl border bg-card px-5 py-4" data-dias={[...(dias ?? []).map((d) => d.day), today].join(' ')}>
      <div className="flex items-center gap-1 text-sm text-muted-foreground">
        <h2>Aún no cuentan</h2>
        <InfoTip label="Por qué no cuentan">Hoy va 1-3 h por detrás de Google. {palabras(tipo).Muchas} de estos días siguen llegando: entran en las cifras a los 3 días. «Sin cerrar»: Google aún no ha terminado de contar ese día.</InfoTip>
      </div>
      {!hoy && !dias ? <p className="mt-0.5 text-lg font-semibold">No se ha podido cargar</p> : (
        <>
          <p className="mt-0.5 text-lg font-semibold tabular-nums">
            {!hoy ? 'Hoy — no se ha podido cargar' : !hoy.at ? (hoy.madrugada ? `Hoy, desde las ${primeraLectura}` : 'Hoy — sin lectura todavía') : hoy.cifras ? `Hoy ${cifrasTexto(hoy.cifras, moneda, tipo)}` : 'Hoy — sin actividad todavía'}
          </p>
          {hoy?.at && (
            <p className={cn('text-xs', hoy.atrasada ? 'flex items-center gap-1 text-warning-strong' : 'text-muted-foreground')}>
              {hoy.atrasada && <TriangleAlert className="size-3.5" aria-hidden />}a las {horaDe(hoy.at)}{hoy.atrasada && ' · atrasado'}
            </p>
          )}
          <ul className="mt-1.5 space-y-0.5 text-sm text-muted-foreground tabular-nums">
            {anteriores.map((d, i) => (
              <li key={d.day}>
                {i === 0 ? 'Ayer' : diaSemana(d.day)} · {d.cifras ? `${cifrasTexto(d.cifras, moneda, tipo)}${d.cerrado ? '' : ' · sin cerrar'}` : i === 0 ? 'sin cerrar' : 'sin datos'}
              </li>
            ))}
            {!dias && <li>Ayer · no se ha podido cargar</li>}
          </ul>
        </>
      )}
      <Link href={href} className={cn(enlace, 'mt-auto self-start text-sm')}>Ver hoy por horas →</Link>
    </section>
  );
}

const PASO: Record<PasoDescarga, string> = { campanas: 'Campañas y conversiones', busquedas: 'Búsquedas', detalle: 'Grupos, palabras y anuncios', cambios: 'Cambios', revision: 'Revisión completa' };
const SIGNO: Record<EstadoPaso, string> = { hecho: '✓', descargando: '…', en_cola: '·', sin_cupo: '!', fallo: '!' };
type Paso = AvanceDescarga['pasos'][number];
/** Lo que se sabe de un paso: meses, nunca un porcentaje ni una hora de llegada. */
export function pasoTexto(p: Paso): string {
  const meses = p.hecho !== null && p.objetivo !== null ? `${num(p.hecho, 0)} de ${num(p.objetivo, 0)} meses` : null;
  if (p.estado === 'sin_cupo') return 'sin cupo hoy: sigue mañana';
  if (p.estado === 'fallo') return 'falló: Brain reintenta';
  if (p.paso === 'revision') return p.estado === 'hecho' ? 'hecha' : p.estado === 'descargando' ? 'en marcha' : 'al acabar la descarga';
  if (p.paso === 'cambios' && p.estado === 'hecho') return p.hecho === null ? 'hecho' : `${num(p.hecho, 0)} días (Google no da más)`;
  if (p.estado === 'hecho') return meses ?? 'hecho';
  if (p.estado === 'en_cola') return 'en cola';
  return p.paso === 'cambios' || !meses ? 'descargando' : `descargando · ${meses}`;
}

/** Una cuenta recién añadida mientras se descarga su historia. */
export function PuestaAlDia({ avance, base }: { avance: AvanceDescarga; base: string }) {
  const listas = avance.pasos.some((p) => p.paso === 'campanas' && p.estado === 'hecho');
  return (
    <Caja aria-label="Puesta al día" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Poniendo al día la cuenta · {avance.hechos} de {avance.pasos.length}</h2>
        {/* Una carga entera, no un enlace de Next: a la misma dirección no volvería a pedir los datos. */}
        <a href={base} className={boton('borde')}>Actualizar</a>
      </div>
      <ul className="space-y-1.5 text-sm">
        {avance.pasos.map((p) => (
          <li key={p.paso} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2 sm:grid-cols-[1rem_15rem_minmax(0,1fr)]">
            <span aria-hidden className={cn('text-center font-semibold', p.estado === 'hecho' ? 'text-success' : SIGNO[p.estado] === '!' ? 'text-warning-strong' : 'text-muted-foreground')}>{SIGNO[p.estado]}</span>
            <span>{PASO[p.paso]}</span>
            <span className={cn('col-start-2 tabular-nums sm:col-start-3', SIGNO[p.estado] === '!' ? 'text-warning-strong' : 'text-muted-foreground')}>{pasoTexto(p)}</span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Mientras:</span>
        <Link href={`${base}/objetivo`} className={boton('secundario')}>Objetivo rápido · 2 min</Link>
        <Link href={`${base}/integraciones`} className={boton('borde')}>Comprobar la medición</Link>
        {listas && <Link href={`${base}/campanas`} className={boton('borde')}>Ver campañas</Link>}
      </p>
    </Caja>
  );
}

/** Barra del gasto del mes con la marca de lo previsto. */
export function BarraMes({ gastado, previsto, modo }: { gastado: number; previsto: number; modo: 'acuerdo' | 'presupuestos' }) {
  const ancho = Math.min(100, Math.round((gastado / previsto) * 100));
  return (
    <div role="img" aria-label={`Gastado el ${num(ancho, 0)} % de ${contraQue(modo)}`} className="h-2 overflow-hidden rounded-full bg-secondary">
      <span className="block h-full rounded-full bg-success" style={{ width: `${ancho}%` }} />
    </div>
  );
}
