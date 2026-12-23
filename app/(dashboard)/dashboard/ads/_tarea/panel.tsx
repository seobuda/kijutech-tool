// Google Ads v2 · una tarea abierta (ESPECIFICACION 5.2): qué ve Brain, por qué puede no ser verdad, qué hacer tú y qué pasa
// después. Presentación pura: los datos y los permisos llegan por propiedades. No escribe en Google Ads.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { day, plural, when } from '@/lib/ads/format';
import { comprobacionRapida, dudasDe, hrefTarea } from '@/lib/ads/tarea-respuesta';
import type { Tarea } from '@/lib/ads/tareas-v2';
import type { FindingView } from '@/lib/ads/views';
import { AccountIdCopy } from '../account-id-copy';
import type { AbrirTarea } from '../_mi-dia/abrir';
import { TareaImpacto, TareaMeta, TareaPasos } from '../_ui/tarea';
import { TareaDeshacer, TareaRespuestas } from '../_ui/tarea-respuestas';
import { Caja } from '../_ui/v2';

const Bloque = ({ titulo, foco, children }: { titulo: string; foco?: boolean; children: ReactNode }) => (
  <section className={foco ? 'space-y-2.5 rounded-xl border border-brand p-4' : 'space-y-2 rounded-xl border bg-muted/40 p-4'}>
    <h3 className="text-base font-semibold">{titulo}</h3>
    {children}
  </section>
);

/** Situación de los avisos de la tarea: si queda alguno abierto, la tarea se puede responder. */
export function situacion(avisos: readonly Pick<FindingView, 'id' | 'status' | 'overdue' | 'responses' | 'reopened'>[]): { abierta: boolean; deshacer: string[] } {
  const abierta = avisos.some((f) => f.status === 'abierto' || (f.status === 'silenciado' && f.overdue));
  const deshacer = avisos.filter((f) => {
    const u = f.responses[f.responses.length - 1];
    const r = f.reopened[f.reopened.length - 1];
    return (f.status === 'silenciado' || f.status === 'descartado') && Boolean(u) && (!r || r.at < u.at);
  });
  return { abierta, deshacer: abierta ? [] : deshacer.map((f) => f.id) };
}

export function PanelTarea({ t, avisos, abrir, marcaGoogle, canEdit, isAdmin, ayudaPedida }: { t: Tarea; avisos: FindingView[]; abrir: AbrirTarea | null; marcaGoogle?: boolean; canEdit: boolean; isAdmin: boolean; ayudaPedida: { desde: Date } | null }) {
  const { abierta, deshacer } = situacion(avisos);
  const vistas = t.pruebas.filter((p) => p.confirmada);
  const dudas = [...new Set([...t.pruebas.filter((p) => !p.confirmada).map((p) => p.texto), ...dudasDe(t, { marcaGoogle })])];
  const rapida = t.confianza === 'por_comprobar' ? comprobacionRapida(t) : null;
  // Una sospecha se comprueba, aunque no haya respuesta de un clic (varias direcciones, faltan datos).
  const porComprobar = t.confianza === 'por_comprobar';
  const visto = avisos.map((f) => f.lastSeenAt).sort().at(-1);
  const ultima = avisos.flatMap((f) => f.responses.map((r) => ({ ...r, hasta: f.silencedUntil }))).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  const resuelta = avisos.length > 0 && avisos.every((f) => f.status === 'resuelto');
  const n = t.avisoIds.length;
  return (
    <Caja aria-label={`Tarea: ${t.titulo}`} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
        <div className="min-w-0">
          <TareaMeta t={t} conMinutos />
          <h2 className="mt-2 text-xl leading-snug font-bold text-pretty [overflow-wrap:anywhere]">{t.titulo}</h2>
        </div>
        <TareaImpacto t={t} grande />
      </div>

      <Bloque titulo="1 · Qué ve Brain">
        {t.porQue && <p className="text-sm">{t.porQue}</p>}
        <ul className="list-disc space-y-1 pl-5 text-sm [overflow-wrap:anywhere]">{vistas.map((p, i) => <li key={i}>{p.texto}</li>)}</ul>
        {dudas.length > 0 && visto && <p className="text-xs text-muted-foreground">Visto por última vez: {when(visto)}</p>}
      </Bloque>

      {dudas.length > 0 ? (
        <Bloque titulo={t.confianza === 'confirmado' ? '2 · Lo que falta por confirmar' : '2 · Por qué puede ser una falsa alarma'}>
          <ul className="list-disc space-y-1 pl-5 text-sm">{dudas.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </Bloque>
      ) : (
        <Bloque titulo="2 · Cómo lo sabe Brain">
          <p className="text-sm">
            {t.confianza === 'confirmado' ? 'Lo ha comprobado con los datos de la cuenta.' : 'Los datos lo indican, pero falta una prueba.'} {t.dias <= 0 ? 'Lo ha visto hoy' : `Lleva ${plural(t.dias, 'día')}`}{visto ? `; la última vez, ${when(visto)}` : ''}.
          </p>
        </Bloque>
      )}

      {abierta ? (
        <Bloque foco titulo={t.nivel === 'responsable' && !isAdmin ? '3 · Pregunta antes de tocar nada' : porComprobar ? '3 · Compruébalo tú' : '3 · Arréglalo'}>
          <TareaPasos t={t} />
          {n > 1 && t.confianza === 'por_comprobar' && !rapida && <p className="text-sm text-muted-foreground">Son {n} avisos distintos. Si uno es falsa alarma, descártalo en <Link href={`${hrefTarea(t)}#avisos`} className="underline underline-offset-2">«Los {n} avisos, uno a uno»</Link>.</p>}
          {ayudaPedida && <p className="text-sm text-info">Ya has pedido ayuda: la tiene tu responsable desde el {day(ayudaPedida.desde)}.</p>}
          {canEdit ? <TareaRespuestas t={t} abrir={abrir} esAdmin={isAdmin} conAyuda={!ayudaPedida} /> : <p className="text-sm text-muted-foreground">Solo puedes mirar: responder necesita permiso de edición.</p>}
          {abrir?.comprobar && <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">En Google Ads, comprueba que estás en la cuenta <AccountIdCopy label={abrir.comprobar} /></p>}
          {isAdmin && t.kind === 'landing_caida' && (
            <p className="text-sm">
              <Link href="/dashboard/ads/ajustes?vista=avanzado#propuestas" className="font-medium underline underline-offset-2">Ver si hay una pausa propuesta</Link>
              <span className="text-muted-foreground"> · se confirma allí, antes de tocar Google Ads</span>
            </p>
          )}
        </Bloque>
      ) : (
        <Bloque titulo={resuelta ? '3 · Resuelta' : '3 · Ya respondida'}>
          <p className="text-sm">
            {resuelta ? 'Brain ha dejado de verlo y la ha cerrado.' : ultima ? `${ultima.label}${ultima.user ? `, ${ultima.user}` : ''}, el ${day(ultima.at)}.${ultima.hasta ? ` Vuelve el ${day(ultima.hasta)} si sigue igual.` : ''}` : 'Está cerrada.'}
          </p>
          {canEdit && deshacer.length > 0 && <TareaDeshacer avisoIds={deshacer}>Deshacer la respuesta</TareaDeshacer>}
        </Bloque>
      )}

      {abierta && (
        <Bloque titulo="4 · Qué pasa después">
          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <h4 className="font-semibold">{rapida ? 'Si es falsa alarma' : porComprobar ? 'Si ya funciona' : 'Si ya está arreglado'}</h4>
              <p className="text-muted-foreground">
                {rapida
                  ? `${n > 1 ? `Se cierran los ${n} avisos` : 'Se cierra el aviso'} y deja de contar como tarea. Brain no vuelve a avisar de esta causa en 90 días.`
                  : 'Brain lo comprueba solo. Si deja de verlo, la cierra. Si a los 2 días sigue igual, vuelve.'}
              </p>
            </div>
            <div>
              <h4 className="font-semibold">{rapida ? 'Si es real' : 'Si depende de otra persona'}</h4>
              <p className="text-muted-foreground">{rapida ? rapida.siReal : 'Pasa a «Esperando» hasta la fecha que pongas. Si nadie contesta, vuelve a la lista.'}</p>
            </div>
          </div>
        </Bloque>
      )}
      {abierta && canEdit && !isAdmin && t.accountIds.length > 0 && !ayudaPedida && (
        <p className="text-sm text-muted-foreground">¿Atascado? Pide ayuda: tu responsable recibe esta tarea con lo que has visto. La verás en «Esperando respuesta», en Mi día.</p>
      )}
    </Caja>
  );
}
