import Link from 'next/link';
import { checkPermission, requirePagePermission } from '@/lib/auth/permissions';
import { cambiosDe } from '@/lib/ads/cambios-datos';
import { AUTOR_LABEL, esPausaAjena, filtroDe, pasaFiltro, type CambioInfo, type FiltroCambios } from '@/lib/ads/cambios-revisar';
import { plural, when } from '@/lib/ads/format';
import { changeLabel, changeRowText } from '@/lib/ads/glossary';
import { reviewInbox } from '@/lib/ads/review-requests';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import type { Tarea } from '@/lib/ads/tareas-v2';
import { cn } from '@/lib/utils';
import { Fold } from '../fold';
import { TareaVista } from '../_ui/tarea';
import { TareaAviso, TareaPregunta, TareaUnClic } from '../_ui/tarea-respuestas';
import { Aviso, boton, Caja, Fallo, Pantalla, Titulo, Vacio } from '../_ui/v2';

export const dynamic = 'force-dynamic';

const aislada = <T,>(que: string, p: Promise<T>): Promise<T | null> =>
  p.catch((e) => {
    console.error(`[ads] Cambios: ${que}`, e instanceof Error ? e.message : e);
    return null;
  });
const ACTOR: Record<string, string> = { agencia: 'agencia', cliente: 'cliente', google: 'Google', herramienta: 'herramienta', desconocido: 'sin identificar' };

// Google Ads v2 · Cambios por revisar (ESPECIFICACION 5.3). Son las tareas de `tablero.cambios`, las mismas que cuenta el menú.
// Un clic por cambio. «Visto» y «Sí, estaba previsto» guardan 7 días: un cambio nuevo del mismo autor vuelve a salir.
export default async function CambiosPage({ searchParams }: { searchParams?: Promise<{ ver?: string }> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  const [carga, canEdit, isAdmin] = await Promise.all([cargaTablero(user.tenantId), checkPermission('edit').then((r) => r.ok), checkPermission('admin').then((r) => r.ok)]);
  const { tablero, full } = carga;
  const todos = tablero.cambios;
  const [info, requests] = await Promise.all([
    aislada('autores', cambiosDe(user.tenantId, todos.flatMap((t) => t.avisoIds))),
    canEdit ? aislada('peticiones de ayuda', reviewInbox(user, false)) : []
  ]);
  const de = (t: Tarea): CambioInfo | undefined => t.avisoIds.map((id) => info?.[id]).find(Boolean);
  const con = (f: FiltroCambios) => todos.filter((t) => pasaFiltro(de(t), f));
  const efecto = con('efecto');
  // De partida, los que pueden tener efecto; si no hay ninguno (o no se sabe), todos.
  const filtro = filtroDe(sp.ver) ?? (efecto.length ? 'efecto' : 'todos');
  const lista = con(filtro);
  const resto = filtro === 'efecto' ? todos.length - efecto.length : 0;
  // Una campaña en pausa que traía leads es una tarea de Mi día: aquí solo se dice dónde está (R4).
  const enMiDia = tablero.hacer.findIndex(esPausaAjena);
  const chips: [FiltroCambios, string][] = [['efecto', `Con efecto posible · ${efecto.length}`], ['cliente', 'Del cliente'], ['google', 'De Google'], ['todos', `Todos · ${todos.length}`]];

  return (
    <Pantalla>
      <Titulo bajada="Cosas que ha cambiado el cliente o Google, no la agencia. Solo hay que decir si estaban previstas. Un clic por cambio.">Cambios por revisar</Titulo>
      {full.coverage.mode === 'sim' && <Aviso titulo="SIMULADO.">Cuentas y cambios inventados.</Aviso>}
      {enMiDia >= 0 && (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm">
          La campaña en pausa que traía leads ({tablero.hacer[enMiDia].ambito}) no está aquí: es la{' '}
          <Link href={`/dashboard/ads/hallazgos/${tablero.hacer[enMiDia].avisoIds[0]}`} className="font-medium text-brand underline underline-offset-2">tarea {enMiDia + 1} de Mi día</Link>, para no verla dos veces.
        </p>
      )}
      <TareaAviso />
      {!info && <Fallo que="quién hizo cada cambio" href="/dashboard/ads/cambios" />}
      {todos.length > 0 && (
        <nav aria-label="Filtrar los cambios" className="flex flex-wrap gap-2">
          {chips.map(([k, texto]) => (
            <Link key={k} href={`/dashboard/ads/cambios?ver=${k}`} aria-current={k === filtro ? 'true' : undefined} className={boton(k === filtro ? 'secundario' : 'borde', 'rounded-full')}>{texto}</Link>
          ))}
        </nav>
      )}

      {lista.length ? (
        <Caja className="divide-y py-1">
          {lista.map((t) => {
            const i = de(t);
            const pedida = (requests ?? []).some((r) => !r.closed && r.kind === 'hallazgo' && t.avisoIds.includes(r.source));
            const visto = i?.autor === 'google';
            return (
              <div key={t.id} className="py-1">
                <TareaVista
                  t={t}
                  modo="duda"
                  acciones={
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {canEdit && (
                        <TareaUnClic t={t} respuesta="ya_lo_sabia" motivo={visto ? 'Visto en Cambios por revisar.' : 'Estaba previsto.'} tipo={visto ? 'borde' : 'secundario'}>{visto ? 'Visto' : 'Sí, estaba previsto'}</TareaUnClic>
                      )}
                      {canEdit && !visto && (pedida ? (
                        <p className="text-sm text-info">Preguntado: lo tiene tu responsable.</p>
                      ) : isAdmin ? (
                        <Link href={`/dashboard/ads/hallazgos/${t.avisoIds[0]}`} className={boton('principal')}>No lo sé: preguntar</Link>
                      ) : (
                        <TareaPregunta t={t}>No lo sé: preguntar</TareaPregunta>
                      ))}
                    </div>
                  }
                />
                <Detalle t={t} i={i} />
              </div>
            );
          })}
        </Caja>
      ) : (
        <Vacio titulo={todos.length ? 'Ningún cambio de este tipo' : 'No hay cambios por revisar'} accion={todos.length ? <Link href="/dashboard/ads/cambios?ver=todos" className={boton('secundario')}>Ver todos</Link> : <Link href="/dashboard/ads" className={boton('secundario')}>Volver a Mi día</Link>}>
          {todos.length ? undefined : 'Brain no ha visto cambios recientes del cliente ni de Google en cuentas con gasto.'}
        </Vacio>
      )}

      {resto > 0 && (
        <Caja tono="duda">
          <h2 className="font-semibold">Otros {plural(resto, 'cambio')} sin efecto visible</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            No hace falta abrirlos hoy. No tocan el estado, el presupuesto ni la puja. Si nadie contesta, se cierran solos cuando dejan de ser recientes.{' '}
            <Link href="/dashboard/ads/cambios?ver=todos" className="font-medium text-brand underline underline-offset-2">Verlos</Link>
          </p>
        </Caja>
      )}

      {full.changes.length > 0 && (
        <Fold title="Últimos cambios en las cuentas" summary={`Los ${full.changes.length} más recientes, también los de la agencia`}>
          <ul className="divide-y text-sm">
            {full.changes.map((c, n) => (
              <li key={n} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><span className="font-medium">{c.accountName}</span> · {changeLabel(c.resourceType, c.operation)}</span>
                <span className="text-muted-foreground">{[when(c.changeAt), c.userEmail, ACTOR[c.actorClass]].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </Fold>
      )}
      <p className="text-sm text-muted-foreground">Los cambios que hace la agencia no aparecen aquí. Están en cada cuenta, en «Por qué cambian las ventas».</p>
    </Pantalla>
  );
}

function Detalle({ t, i }: { t: Tarea; i: CambioInfo | undefined }) {
  // Sin los cambios sueltos (fallo de lectura o ya no están guardados), las pruebas del aviso.
  if (!i?.eventos.length) return <p className={cn('pb-3 text-sm text-muted-foreground', !t.pruebas.length && 'hidden')}>{t.pruebas[0]?.texto}</p>;
  return (
    <details className="pb-2 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-muted-foreground hover:text-foreground">
        <span><span className="underline underline-offset-2">Ver {i.eventos.length === 1 ? 'el cambio' : `los ${i.eventos.length} cambios`}</span> · {AUTOR_LABEL[i.autor]}</span>
      </summary>
      <ul className="max-h-72 list-disc space-y-1 overflow-y-auto pl-5">
        {i.eventos.map((e, n) => <li key={n}>{when(e.changeAt)} · {changeRowText(e.resourceType, e.operation, e.changedFields)}{e.campaign ? ` en «${e.campaign}»` : ''}</li>)}
      </ul>
    </details>
  );
}
