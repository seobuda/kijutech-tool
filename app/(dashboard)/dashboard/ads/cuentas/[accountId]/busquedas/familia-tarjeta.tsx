// Google Ads v2 · tarjeta de una familia de búsquedas: qué recomienda Brain, con qué pruebas, y los botones para decidir. La
// usan Búsquedas de la cuenta y Búsquedas de todas las cuentas.
import { cn } from '@/lib/utils';
import { cuantas, palabras, type TipoCuenta } from '@/lib/ads/cuenta-v2';
import { daResultados, juicio, type Familia } from '@/lib/ads/familias';
import type { Medias } from '@/lib/ads/familias-datos';
import { money, num, plural } from '@/lib/ads/format';
import { MOTIVE_INFO, type TermMotive } from '@/lib/ads/term-labels';
import { Caja, ChipConfianza, ChipNivel } from '../../../_ui/v2';
import { FamiliaAcciones } from './familia-acciones';

export const nombreFamilia = (f: Pick<Familia, 'palabra' | 'motive'>) => `«${f.palabra ?? (MOTIVE_INFO[f.motive as TermMotive]?.label.toLowerCase() ?? 'otras')}»`;

export function FamiliaTarjeta({ f, medias, tipo, moneda, cuenta, canEdit, esAdmin, aplicarHref, compacta }: { f: Familia; medias: Medias | null; tipo: TipoCuenta; moneda: string | null; cuenta?: string; canEdit: boolean; esAdmin: boolean; aplicarHref: string; compacta?: boolean }) {
  const p = palabras(tipo);
  const j = juicio(f, medias?.porResultado ?? null, p, moneda);
  const datos: [string, string][] = [
    [plural(f.clics, 'clic'), 'en toda la familia'],
    [f.resultados < 0.05 ? `0 ${p.muchas}` : `${num(f.resultados)} ${Math.abs(f.resultados - 1) < 0.05 ? p.una : p.muchas}`, f.resultados >= 0.5 ? `a ${money(f.gasto / f.resultados, moneda)}` : 'en el periodo'],
    [money(f.gasto, moneda), 'gastados'],
    [medias?.porResultado == null ? 'sin datos' : money(medias.porResultado, moneda), `por ${p.una}, media de la cuenta`]
  ];
  return (
    <Caja className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">{[cuenta, `Brain proponía excluir ${plural(f.propuestas, 'búsqueda')}`, `${money(f.gastoPropuesto, moneda)}`].filter(Boolean).join(' · ')}</p>
          <h3 className="text-base font-semibold">Familia {nombreFamilia(f)}{j.valor === 'no_excluir' ? ': mejor no tocarla' : ''}</h3>
        </div>
        <span className="flex flex-wrap gap-1.5"><ChipConfianza valor={j.confianza}>{j.chip}</ChipConfianza>{j.valor !== 'no_excluir' && <ChipNivel valor="responsable">Decide tu responsable</ChipNivel>}</span>
      </div>
      <p className="text-pretty">{j.texto}</p>
      {!compacta && (
        <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {datos.map(([v, t]) => (
            <div key={t} className="flex flex-col-reverse rounded-lg bg-secondary/50 px-3.5 py-2.5"><dt className="text-sm text-muted-foreground">{t}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>
          ))}
        </dl>
      )}
      <FamiliaAcciones accountId={f.accountId} ids={f.ids} nombre={nombreFamilia(f)} propuestas={f.propuestas} recomendado={j.valor === 'excluir' ? 'excluir' : j.valor === 'no_excluir' ? 'dejar' : null} da={daResultados(f)} canEdit={canEdit} esAdmin={esAdmin} aplicarHref={aplicarHref} />
      {f.lista.length > 0 && (
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium text-brand underline underline-offset-4">{f.lista.length === 1 ? 'Ver la búsqueda' : `Ver las ${num(Math.min(f.lista.length, 100))} búsquedas`}{f.lista.length > 100 ? ` con más clics de ${num(f.lista.length)}` : ''}</summary>
          <ul className="divide-y">
            {f.lista.slice(0, 100).map((b) => (
              <li key={b.norm} className="flex flex-wrap justify-between gap-x-4 py-2"><span>{b.texto}</span><span className={cn('tabular-nums', b.resultados < 0.05 && 'text-muted-foreground')}>{plural(b.clics, 'clic')} · {money(b.gasto, moneda)}{b.resultados >= 0.05 ? ` · ${cuantas(b.resultados, p)}` : ''}</span></li>
            ))}
          </ul>
        </details>
      )}
    </Caja>
  );
}
