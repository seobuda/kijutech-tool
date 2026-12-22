import { History } from 'lucide-react';
import { Badge, EmptyState } from '@/components/ui/page';
import { day, money as fmtMoney } from '@/lib/ads/format';
import type { AgreementView } from '@/lib/ads/revision-views';

const QUALITY: Record<string, string> = { crm: 'medido en CRM', cliente: 'declarado por el cliente', sector: 'supuesto de sector' };
const money = (v: number | null | undefined, cur: string | null) => fmtMoney(v, cur, { decimals: 2 });
const when = (iso: string) => day(iso, { year: true });

/** Historial del acuerdo: lo usan la pantalla antigua del acuerdo y el Objetivo (Ads v2). */
export function VersionesAcuerdo({ v }: { v: AgreementView }) {
  return v.versions.length ? (
      <ul className="-m-5 divide-y text-sm">
        {v.versions.map((x) => (
          <li key={x.version} className="flex flex-wrap items-start justify-between gap-2 px-5 py-2">
            <span>
              <Badge tone={x.kind === 'acordado' ? 'success' : 'warning'}>
                v{x.version} · {x.kind}
              </Badge>{' '}
              CPL {money(x.cplMax, v.currency)}
              {x.quality ? ` (${QUALITY[x.quality] ?? x.quality})` : ''} · {money(x.budgetUsual, v.currency)}/mes
              {x.reason && <span className="block text-xs text-muted-foreground">Motivo: {x.reason}</span>}
            </span>
            <span className="text-xs text-muted-foreground">
              desde {x.validFrom}
              {x.agreedBy ? ` · ${x.agreedBy}` : ''} · guardada el {when(x.createdAt)}
              {x.creator ? ` por ${x.creator}` : ''}
            </span>
          </li>
        ))}
      </ul>
    ) : (
      <EmptyState icon={History} title="Sin versiones guardadas" description={v.simulated ? 'Las cuentas simuladas no guardan acuerdos.' : 'La primera versión aparecerá aquí al guardar el acuerdo.'} className="py-8" />
    );
}
