// Google Ads v2 · Medición: los tres contadores y las dos tablas del diseño. Sin estado y sin consultas.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { plural } from '@/lib/ads/format';
import type { MedicionDatos } from '@/lib/ads/medicion-datos';
import { apartaSinPrincipal, SIN_PRINCIPAL, type FilaMala } from '@/lib/ads/medicion-v2';
import { Tabla, TituloSeccion, Vacio } from '../_ui/v2';

const enlace = 'font-medium text-brand underline underline-offset-2';
const SIN_DATOS = <span className="text-muted-foreground italic">sin datos</span>;
const Etiqueta = ({ children }: { children: ReactNode }) => <span className="ml-1.5 rounded-full bg-secondary px-2 py-px text-xs font-medium whitespace-nowrap">{children}</span>;

function Contador({ etiqueta, valor, nota, borde, color }: { etiqueta: string; valor: ReactNode; nota: string; borde?: string; color: string }) {
  return (
    <div className={cn('rounded-xl border bg-card px-4 py-3.5', borde)}>
      <p className={cn('text-sm', color)}>{etiqueta}</p>
      <p className="text-3xl font-bold tabular-nums">{valor}</p>
      <p className="truncate text-sm text-muted-foreground">{nota}</p>
    </div>
  );
}

export function Contadores({ m }: { m: MedicionDatos }) {
  const rotas = m.malas.filter((f) => f.estado === 'no');
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Contador etiqueta="No cuenta" valor={m.cuentas.no} nota={rotas.length === 0 ? 'Ninguna confirmada' : rotas.length === 1 ? rotas[0].nombre : 'Están las primeras en la tabla'} color="text-destructive" borde={m.cuentas.no ? 'border-destructive/40' : undefined} />
      <Contador etiqueta="Sin comprobar" valor={m.cuentas.duda} nota="Abajo, el motivo de cada una" color="text-info" borde={m.cuentas.duda ? 'border-info/40' : undefined} />
      <Contador etiqueta="Cuenta bien" valor={<>{m.cuentas.bien} <span className="text-base font-normal text-muted-foreground">de {m.total}</span></>} nota="Comprobado con datos" color="text-success" />
    </div>
  );
}

const COLUMNAS = (ultima: string) => [{ texto: 'Cuenta', ancho: 'w-[26%]' }, { texto: '¿Cuenta bien?', ancho: 'w-[27%]' }, { texto: 'Qué se cuenta', ancho: 'w-[18%]' }, { texto: ultima }];

function QueHacer({ f }: { f: FilaMala }) {
  if (f.tarea?.posicion) return <Link href="/dashboard/ads" className={enlace}>Tarea {f.tarea.posicion} de Mi día</Link>;
  if (f.tarea) return <Link href="/dashboard/ads" className={enlace}>Por comprobar en Mi día</Link>;
  return <Link href={`/dashboard/ads/cuentas/${f.accountIds[0]}/porque`} className={enlace}>Ver por qué</Link>;
}

function nombreDe(f: FilaMala) {
  return f.accountIds.length > 1 ? f.nombre : <Link href={`/dashboard/ads/cuentas/${f.accountIds[0]}`} className="underline-offset-2 hover:underline">{f.nombre}</Link>;
}

/** Motivos distintos con su número de cuentas, el más repetido primero. */
function motivos(lista: MedicionDatos['sinComprobar']): [string, number][] {
  const n = new Map<string, number>();
  for (const c of lista) n.set(c.motivo, (n.get(c.motivo) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
}

export function EnDuda({ m }: { m: MedicionDatos }) {
  const { sinPrincipal, malas, resto } = apartaSinPrincipal(m, m.cuenta);
  const vacio = !m.malas.length && !m.sinComprobar.length;
  return (
    <section aria-labelledby="en-duda" className="flex flex-col gap-2.5">
      <TituloSeccion><span id="en-duda">Primero: lo que no cuenta o está en duda</span></TituloSeccion>
      {vacio ? (
        <Vacio titulo={m.total ? 'Todas las cuentas cuentan bien' : 'Todavía no hay cuentas'}>{m.total ? 'No hay nada que comprobar. Si algo deja de contarse, saldrá aquí y en Mi día.' : 'Cuando tu responsable añada una, aparecerá aquí.'}</Vacio>
      ) : (
        <Tabla etiqueta="Cuentas que no cuentan o están en duda" columnas={COLUMNAS('Qué hacer')}>
          {malas.map((f) => {
            const cuentan = [...new Set(f.accountIds.map((id) => m.cuenta.get(id)).filter(Boolean))];
            return (
              <tr key={f.id}>
                <th scope="row" className="font-semibold">{nombreDe(f)}{f.simulada && <Etiqueta>Simulada</Etiqueta>}</th>
                <td>
                  <span className={cn('font-semibold', f.estado === 'no' ? 'text-destructive' : 'text-info')}><span aria-hidden>● </span>{f.estado === 'no' ? 'No' : 'Por comprobar'}</span>
                  <span className="block text-muted-foreground">{f.resumen}</span>
                </td>
                <td>{cuentan.length === 0 ? SIN_DATOS : cuentan.length === 1 ? cuentan[0] : 'Distinto en cada cuenta'}</td>
                <td><QueHacer f={f} /></td>
              </tr>
            );
          })}
          {sinPrincipal.length > 0 && (
            <tr>
              <th scope="row" className="font-semibold">
                <ul className="space-y-1">
                  {sinPrincipal.map((c) => (
                    <li key={c.accountId}>
                      <Link href={`/dashboard/ads/cuentas/${c.accountId}`} className="underline underline-offset-2">{c.nombre}</Link>{c.simulada && <Etiqueta>Simulada</Etiqueta>}
                      {c.resumen && <span className="block font-normal text-muted-foreground">{c.resumen}</span>}
                    </li>
                  ))}
                </ul>
              </th>
              <td>
                <span className="font-semibold text-info"><span aria-hidden>● </span>Por comprobar</span>
                <span className="block text-muted-foreground">Sin acción de conversión principal</span>
              </td>
              <td>{SIN_PRINCIPAL}</td>
              <td>Marca en Google Ads cuál es la principal. Si no sabes cuál es, consúltalo antes.</td>
            </tr>
          )}
          {resto.length > 0 && (
            <tr>
              <th scope="row" className="font-semibold">
                <details>
                  <summary className="cursor-pointer">{malas.length + sinPrincipal.length ? `Otras ${resto.length}` : plural(resto.length, 'cuenta')}</summary>
                  <ul className="mt-2 space-y-1 font-normal">
                    {resto.map((c) => <li key={c.accountId}><Link href={`/dashboard/ads/cuentas/${c.accountId}`} className="underline underline-offset-2">{c.nombre}</Link></li>)}
                  </ul>
                </details>
              </th>
              <td className="font-semibold"><span aria-hidden>○ </span>Sin comprobar</td>
              <td className="text-muted-foreground">—</td>
              <td className="text-muted-foreground">
                <ul>{motivos(resto).map(([motivo, n]) => <li key={motivo}>{motivo}: {n}</li>)}</ul>
                Brain las mira cada día. No tienes que hacer nada.
              </td>
            </tr>
          )}
        </Tabla>
      )}
    </section>
  );
}

export function CuentanBien({ m }: { m: MedicionDatos }) {
  return (
    <section aria-labelledby="bien" className="flex flex-col gap-2.5">
      <TituloSeccion><span id="bien">Cuentan bien · {m.buenas.length}</span></TituloSeccion>
      {m.buenas.length === 0 ? (
        <Vacio titulo="Ninguna confirmada todavía">Brain solo pone aquí las cuentas que ha podido comprobar con datos.</Vacio>
      ) : (
        <Tabla etiqueta="Cuentas que cuentan bien" columnas={COLUMNAS('Nota')}>
          {m.buenas.map((f) => (
            <tr key={f.accountId}>
              <th scope="row" className="font-semibold">
                <Link href={`/dashboard/ads/cuentas/${f.accountId}`} className="underline-offset-2 hover:underline">{f.nombre}</Link>
                {f.tipo === 'tienda' && <Etiqueta>Tienda</Etiqueta>}
                {f.simulada && <Etiqueta>Simulada</Etiqueta>}
              </th>
              <td className="font-semibold text-success"><span aria-hidden>✓ </span>Sí</td>
              <td>{m.cuenta.get(f.accountId) ?? SIN_DATOS}</td>
              <td className="text-muted-foreground">{f.nota ?? '—'}</td>
            </tr>
          ))}
        </Tabla>
      )}
    </section>
  );
}
