// SEO · la lista de tareas con su ficha y el historial: lo mismo en Mi día, en el departamento y en la ficha del cliente.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { boton, Vacio } from '@/components/ui/piezas';
import { Filtros } from '@/components/tareas/filtros';
import { ListaTareas } from '@/components/tareas/lista';
import { MarcoTareas } from '@/components/tareas/marco';
import { TIPO_LABEL, type GrupoTareas, type TipoTarea } from '@/components/tareas/tipos';
import { HISTORY_PAGE, getTask, historyTasks, taskEvents, type TaskView } from '@/lib/seo/tareas/tareas';
import { doneTaskAction, logMinutesAction, undoTaskAction } from '@/lib/seo/tareas-actions';
import { checkPermission } from '@/lib/auth/permissions';
import { getSafeUser } from '@/lib/db/queries';
import { quienDirige } from '@/lib/seo/tareas/dueno';
import { ejecucionDe } from '@/lib/seo/tareas/ejecucion';
import { FichaSeo, anuncio, filaDe, terminadaEl } from './tarea';

export type Consulta = Record<string, string | undefined>;
export const UUID = /^[0-9a-f-]{36}$/i;
/** Dirección con los parámetros que importan; los vacíos no se escriben. */
export function direccion(base: string, q: Consulta): string {
  const s = new URLSearchParams(Object.entries(q).filter((x): x is [string, string] => Boolean(x[1]))).toString();
  return s ? `${base}?${s}` : base;
}

type Contexto = { tenantId: string; base: string; /** Filtros vigentes, sin la tarea abierta. */ q: Consulta; tarea?: string; terminar?: string; canEdit: boolean; personas: { id: string; name: string }[]; today: string; /** Solo se abren tareas de este cliente. */ projectId?: string };
export type Grupo = Omit<GrupoTareas, 'filas'> & { tareas: TaskView[] };

/** La lista y, si hay una tarea en la dirección, su ficha. */
export async function Tareas({ c, grupos, conQuien, sinCliente, sinAvance, arriba, vacio }: { c: Contexto; grupos: Grupo[]; conQuien?: boolean; sinCliente?: boolean; sinAvance?: boolean; arriba?: ReactNode; vacio?: ReactNode }) {
  const pedida = c.tarea && UUID.test(c.tarea) ? await getTask(c.tenantId, c.tarea) : null;
  const t = pedida && (!c.projectId || pedida.projectId === c.projectId) ? pedida : null;
  const [eventos, brain, puedeEncargar, dirige] = t ? await Promise.all([taskEvents(c.tenantId, t.id), ejecucionDe(c.tenantId, t.id, t.technique ?? null), checkPermission('seo').then((r) => r.ok), quienDirige(c.tenantId).catch(() => null)]) : [[], null, false, null];
  const yo = t && dirige ? await getSafeUser() : null;
  const href = (id: string) => direccion(c.base, { ...c.q, tarea: id });
  const pendientes = grupos.flatMap((g) => g.tareas).filter((x) => x.status === 'pendiente' && x.id !== t?.id);
  return (
    <>
      <p aria-live="polite" className="sr-only">{t ? anuncio(t) : ''}</p>
      <MarcoTareas
        cerrar={direccion(c.base, c.q)}
        contexto={t ? `SEO · ${t.projectName}` : 'SEO'}
        titulo={t?.title ?? 'Tarea'}
        ficha={t ? <FichaSeo t={t} eventos={eventos} personas={c.personas} canEdit={c.canEdit} siguiente={pendientes[0] ? href(pendientes[0].id) : null} terminar={c.terminar} brain={brain} puedeEncargar={puedeEncargar} direccion={dirige && dirige.userId !== yo?.id ? dirige.name.split(' ')[0] : null} /> : null}
        lista={
          <div className="space-y-4">
            {arriba}
            <ListaTareas grupos={grupos.map(({ tareas, ...g }) => ({ ...g, filas: tareas.map((x) => filaDe(x, href(x.id), c.today)) }))} conQuien={conQuien} sinCliente={sinCliente} sinAvance={sinAvance} puedeMarcar={c.canEdit} abierta={t?.id ?? null} marcar={doneTaskAction} deshacer={undoTaskAction} tiempo={logMinutesAction} vacio={vacio} />
          </div>
        }
      />
    </>
  );
}

const opciones = (todos: string, xs: { id: string; name: string }[]) => [{ valor: '', texto: todos }, ...xs.map((x) => ({ valor: x.id, texto: x.name }))];
export const campoCliente = (valor: string | undefined, clientes: { id: string; name: string }[]) => ({ param: 'cliente', etiqueta: 'Cliente', valor: valor ?? '', opciones: opciones('Todos', clientes) });
export const campoPersona = (valor: string | undefined, personas: { id: string; name: string }[]) => ({ param: 'quien', etiqueta: 'Persona', valor: valor ?? '', opciones: opciones('Todas', personas) });

const mes = (ymd: string) => {
  const s = new Date(`${ymd}T12:00:00Z`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
/** Todo lo terminado, por meses y de 50 en 50. Sin `clientes`, es el de un solo cliente. */
export async function Historial({ c, clientes }: { c: Contexto; clientes?: { id: string; name: string }[] }) {
  const tipo = c.q.tipo && Object.hasOwn(TIPO_LABEL, c.q.tipo) ? (c.q.tipo as TipoTarea) : undefined;
  const cliente = c.projectId ?? (c.q.cliente && UUID.test(c.q.cliente) ? c.q.cliente : undefined);
  const quien = c.q.quien && UUID.test(c.q.quien) ? c.q.quien : undefined;
  const paginas = (n: number) => Math.max(1, Math.ceil(n / HISTORY_PAGE));
  const { rows, total } = await historyTasks(c.tenantId, { projectId: cliente, assigneeId: quien, tipo, texto: c.q.texto, pagina: Number(c.q.pagina) || 1 });
  const pagina = Math.min(Math.max(1, Math.floor(Number(c.q.pagina)) || 1), paginas(total));
  const grupos: Grupo[] = [];
  for (const t of rows) {
    const clave = terminadaEl(t).slice(0, 7);
    const g = grupos.find((x) => x.clave === clave);
    if (g) g.tareas.push(t);
    else grupos.push({ clave, titulo: mes(`${clave}-01`), tono: 'neutro', tareas: [t] });
  }
  const { pagina: _p, cliente: _c, quien: _q, tipo: _t, texto: _x, ...fijos } = c.q;
  const filtrado = Boolean((clientes && cliente) || quien || tipo || c.q.texto);
  const limpio = direccion(c.base, fijos);
  return (
    <>
      <Tareas
        c={c}
        grupos={grupos}
        conQuien
        sinCliente={!clientes}
        sinAvance
        arriba={(total > 0 || filtrado) &&
          <>
            <Filtros
              campos={[...(clientes ? [campoCliente(cliente, clientes)] : []), campoPersona(quien, c.personas), { param: 'tipo', etiqueta: 'Tipo', valor: tipo ?? '', opciones: [{ valor: '', texto: 'Todos' }, ...Object.entries(TIPO_LABEL).filter(([k]) => k !== 'diseno').map(([valor, texto]) => ({ valor, texto }))] }]}
              buscar={{ param: 'texto', etiqueta: clientes ? 'Buscar por título o cliente' : 'Buscar por título', valor: c.q.texto ?? '' }}
              limpiar={limpio}
            />
            <p role="status" className="text-sm text-muted-foreground">{total === 1 ? '1 tarea terminada' : `${total} tareas terminadas`}{total > HISTORY_PAGE && ` · página ${pagina} de ${paginas(total)}`}</p>
          </>
        }
        vacio={filtrado ? <Vacio titulo="Nada con esos filtros" accion={<Link href={limpio} className={boton()}>Quitar filtros</Link>} /> : <Vacio titulo="Todavía no hay tareas terminadas">Lo que se marque como hecho se guarda aquí.</Vacio>}
      />
      {paginas(total) > 1 && (
        <nav aria-label="Páginas del historial" className="flex flex-wrap gap-2">
          {pagina > 1 && <Link href={direccion(c.base, { ...c.q, pagina: String(pagina - 1) })} className={boton()}>Más recientes</Link>}
          {pagina < paginas(total) && <Link href={direccion(c.base, { ...c.q, pagina: String(pagina + 1) })} className={boton()}>Más antiguas</Link>}
        </nav>
      )}
    </>
  );
}
