import Link from 'next/link';
import { cn } from '@/lib/utils';
import { requirePagePermission } from '@/lib/auth/permissions';
import { esTema, recomendado, reparto, TEMA_LABEL, temaDeCaso, TEMAS } from '@/lib/ads/aprender-v2';
import { trainingCases } from '@/lib/ads/execution/sandbox';
import { day, plural } from '@/lib/ads/format';
import { agencyView } from '@/lib/ads/plan-views';
import { cargaTablero } from '@/lib/ads/tareas-datos';
import { Aplicado, Experimentos, Memoria, Sectores } from '../aprendizaje/bloques';
import { Pilot65 } from '../cuentas/[accountId]/planificacion/pilot65';
import { Fold } from '../fold';
import { Caja, Fallo, Pantalla, Titulo, TituloSeccion, boton } from '../_ui/v2';

export const dynamic = 'force-dynamic';

const PALABRAS = [
  ['Lead', 'Una persona que deja sus datos o llama. Aún no es cliente.'],
  ['Coste por lead', 'Lo gastado en anuncios dividido entre los leads conseguidos.'],
  ['Cifra madura', 'Los leads tardan hasta 2 días en aparecer. Por eso no se cuentan los 2 últimos días.'],
  ['Marca y no marca', 'Quien busca el nombre del negocio ya lo conocía. Quien busca «pilates cerca» no. Se miden aparte.'],
  ['Pmax', 'Una campaña en la que Google decide dónde enseñar los anuncios: buscador, YouTube, Gmail y otros.'],
  ['Sale en…', 'De cada 100 veces que el anuncio podía salir, cuántas salió.']
] as const;
const NIVELES = [['tu', 'Tú solo', 'text-success'], ['revision', 'Lo haces y te lo revisan', 'text-warning-strong'], ['responsable', 'Solo tu responsable', 'text-info']] as const;
const VEREDICTO: Record<string, { texto: string; tono: string }> = {
  funciono: { texto: 'Funcionó', tono: 'bg-success-soft text-success' },
  perjudico: { texto: 'No funcionó', tono: 'bg-destructive-soft text-destructive' },
  no_concluyente: { texto: 'No se puede saber', tono: 'bg-secondary text-foreground' }
};
const Chip = ({ v }: { v: string }) => <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap', VEREDICTO[v]?.tono ?? 'bg-secondary')}>{VEREDICTO[v]?.texto ?? 'Sin datos'}</span>;

// Google Ads v2 · Practicar y mi progreso (Aprender.dc.html). Los casos son inventados: no tocan Google ni se guardan. Lo que
// es del responsable (calidad de los avisos, uso de la IA, rentabilidad) está en Equipo y avisos.
export default async function PracticarPage({ searchParams }: { searchParams?: Promise<{ tema?: string | string[] }> }) {
  const user = await requirePagePermission('view');
  const sp = (await searchParams) ?? {};
  const [v, t] = await Promise.all([
    agencyView(user.tenantId, false).catch((e) => {
      console.error('[ads] Practicar: resultados', e instanceof Error ? e.message : e);
      return null;
    }),
    cargaTablero(user.tenantId)
  ]);
  const casos = trainingCases();
  const rec = recomendado(t.tablero.hacer);
  const tema = esTema(sp.tema) ? sp.tema : null;
  const niveles = reparto();
  const medidos = v?.outcomes.filter((o) => o.verdict) ?? [];
  const esperando = v?.outcomes.filter((o) => !o.verdict && o.status === 'esperando').sort((a, b) => (a.evalOn < b.evalOn ? -1 : 1)) ?? [];
  return (
    <Pantalla>
      <Titulo bajada="Aquí aprendes sin riesgo y ves si lo que se hace en las cuentas de verdad está funcionando.">Practicar y mi progreso</Titulo>

      <Caja tono="foco" aria-label="Practicar sin riesgo" className="space-y-4">
        <TituloSeccion
          nota="Son cuentas inventadas, sin conexión con Google Ads. Nada de lo que hagas aquí toca a un cliente."
          accion={<Link className={boton('principal')} href={`/dashboard/ads/practicar?tema=${rec.tema}#casos`}>Empezar un caso · 10 min</Link>}
        >
          Practicar sin riesgo · {plural(casos.length, 'caso')}
        </TituloSeccion>
        <p className="rounded-lg bg-secondary/60 px-3.5 py-2.5 text-sm"><b>Recomendado hoy:</b> un caso de {TEMA_LABEL[rec.tema].toLowerCase()}, {rec.porque}.</p>
        <nav aria-label="Temas" className="flex flex-wrap gap-2">
          {TEMAS.map((x) => (
            <Link key={x} href={`/dashboard/ads/practicar?tema=${x}#casos`} aria-current={x === tema ? 'true' : undefined} className={cn('inline-flex min-h-11 items-center rounded-full border border-input px-4 text-sm font-medium hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring', x === (tema ?? rec.tema) && 'bg-secondary')}>
              {TEMA_LABEL[x]}
            </Link>
          ))}
        </nav>
        {tema && (
          <div id="casos" className="scroll-mt-24 border-t pt-4">
            <h3 className="font-semibold">{TEMA_LABEL[tema]}</h3>
            <Pilot65 key={tema} rows={casos.filter((c) => temaDeCaso(c.id) === tema)} />
          </div>
        )}
      </Caja>

      <Caja aria-label="Qué puedes hacer tú y qué no">
        <TituloSeccion nota="Cada tarea dice a qué grupo pertenece. El reparto es provisional: tu responsable lo está ajustando.">Qué puedes hacer tú y qué no</TituloSeccion>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {NIVELES.map(([n, titulo, color]) => (
            <div key={n} className="rounded-lg bg-secondary/60 p-4 text-sm">
              <h3 className={cn('font-semibold', color)}>{titulo}</h3>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">{niveles[n].map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
        </div>
      </Caja>

      <Caja aria-label="¿Funcionó lo que hice?">
        <TituloSeccion nota="Unas cuatro semanas después de aplicar un cambio, Brain compara el antes y el después. Por ahora se ven los de todo el equipo.">¿Funcionó lo que hice?</TituloSeccion>
        <div className="mt-3">
          {!v ? (
            <Fallo que="los resultados" href="/dashboard/ads/practicar" />
          ) : medidos.length ? (
            <ul className="divide-y text-sm">
              {medidos.slice(0, 5).map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span><b>{o.account}</b> · {o.title}<span className="block text-muted-foreground">Aplicado el {day(o.appliedOn)}</span></span>
                  <Chip v={o.verdict!} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-lg border border-dashed border-input px-4 py-5 text-center">
              <p className="font-semibold">Todavía no hay nada medido</p>
              <p className="text-sm text-muted-foreground">{esperando.length ? `La primera comparación llegará el ${day(esperando[0].evalOn)}.` : 'La primera comparación aparecerá unas cuatro semanas después del primer cambio aplicado.'}</p>
            </div>
          )}
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          Así se verá cada resultado: <Chip v="funciono" /> <Chip v="perjudico" /> <Chip v="no_concluyente" />
          <span>«No se puede saber» es una respuesta válida: pasa cuando hay pocos datos.</span>
        </p>
      </Caja>

      <Caja aria-label="Palabras que vas a ver">
        <TituloSeccion>Palabras que vas a ver</TituloSeccion>
        <dl className="mt-3 grid gap-x-8 gap-y-3 text-sm md:grid-cols-2">
          {PALABRAS.map(([k, x]) => <div key={k}><dt className="font-semibold">{k}</dt><dd className="text-muted-foreground">{x}</dd></div>)}
        </dl>
      </Caja>

      {v && (
        <>
          <Fold id="aplicado" title="Todo lo aplicado y su resultado" summary={v.outcomes.length ? `${plural(v.outcomes.length, 'cambio')} · ${medidos.length} con resultado` : 'Nada aplicado todavía'}><Aplicado v={v} /></Fold>
          <Fold id="memoria" title="Qué funciona por tipo de acción" summary="Resultados medidos de los últimos 12 meses"><Memoria v={v} /></Fold>
          <Fold id="experimentos" title="Experimentos" summary={v.experiments.length ? plural(v.experiments.length, 'experimento') : 'Ninguno todavía'}><Experimentos v={v} /></Fold>
          <Fold id="sectores" title="Referencia del sector" summary={v.sectors.length ? 'Medianas con 3 o más cuentas' : 'Ningún sector llega a 3 cuentas'}><Sectores v={v} /></Fold>
        </>
      )}
    </Pantalla>
  );
}
