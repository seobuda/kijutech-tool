'use client';

// Google Ads v2 · los tres pasos del cierre. La factura se compara al escribirla; cerrar (no se puede deshacer) es solo del
// responsable, con confirmación en la propia pantalla, y el servidor lo vuelve a comprobar. Enviar se aprueba en el informe.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { closeAdsMonthAction } from '@/lib/ads/revision-actions';
import { parseEsNumber } from '@/lib/ads/es-number';
import { day, money } from '@/lib/ads/format';
import { leeFactura, puedeCerrar } from '@/lib/ads/mes-v2';
import { ChipNivel, boton } from '../../../_ui/v2';

type Props = {
  accountId: string; month: string; mes: string; gasto: number | null; moneda: string | null; bloqueo: string | null; canEdit: boolean; isAdmin: boolean;
  cerrado: { el: string | null; factura: number | null; nota: string | null } | null;
  informe: { href: string; estado: 'pendiente' | 'en_revision' | 'enviado' };
};
const CAMPO = 'h-11 rounded-lg border border-input bg-background px-3 text-foreground';

function Paso({ n, hecho, children, control, pie }: { n: number; hecho: boolean; children: ReactNode; control: ReactNode; pie?: ReactNode }) {
  return (
    <li className="rounded-lg border px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold">{hecho ? <span aria-label="Hecho">✓</span> : n}</span>
        <span className="min-w-48 flex-1 text-sm">{children}</span>
        {control}
      </div>
      {pie}
    </li>
  );
}

export function CierrePasos(p: Props) {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const [factura, setFactura] = useState('');
  const [nota, setNota] = useState('');
  const [confirma, setConfirma] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const importe = parseEsNumber(factura);
  const lee = leeFactura(factura, importe, p.gasto);
  const sePuede = puedeCerrar(p.bloqueo, lee);
  const cerrar = () => {
    if (!sePuede) return;
    start(async () => {
      const r = await closeAdsMonthAction(p.accountId, p.month, importe, nota || null);
      setMsg(r.ok ? { ok: true, texto: r.message } : { ok: false, texto: r.error });
      setConfirma(false);
      if (r.ok) router.refresh();
    });
  };
  const sinGuardar = !p.cerrado && !msg?.ok && (factura.trim() !== '' || nota.trim() !== '');
  const { cerrado } = p;
  return (
    <div className="mt-3" data-sin-guardar={sinGuardar ? '' : undefined}>
      <ol className="space-y-2">
        <Paso
          n={1}
          hecho={cerrado?.factura != null}
          control={cerrado ? (
            <span className="text-sm text-muted-foreground">{cerrado.factura === null ? 'Se cerró sin factura' : `Factura: ${money(cerrado.factura, p.moneda)}`}</span>
          ) : (
            <>
              <ChipNivel valor="tu" />
              {p.canEdit && p.gasto !== null && (
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  Importe de la factura
                  <input className={`${CAMPO} w-28`} inputMode="decimal" placeholder="€" value={factura} onChange={(e) => setFactura(e.target.value.replace(/[^0-9.,]/g, ''))} />
                </label>
              )}
            </>
          )}
          pie={lee.estado !== 'vacia' && !cerrado && (
            <p role="status" className={`mt-2 text-sm ${lee.estado === 'coincide' ? 'text-success' : 'text-warning-strong'}`}>
              {lee.estado === 'coincide' ? 'Coincide.' : lee.estado === 'ilegible' ? 'No se entiende el importe. Escríbelo así: 1.500,25.' : `Hay ${money(Math.abs(lee.diferencia), p.moneda)} de diferencia. Díselo a tu responsable antes de cerrar.`}
              {lee.estado !== 'ilegible' && ' El importe se guarda al cerrar el mes.'}
            </p>
          )}
        >
          Comprueba que la factura de Google coincide con {p.gasto === null ? 'el gasto del mes' : money(p.gasto, p.moneda)}
        </Paso>
        <Paso
          n={2}
          hecho={p.informe.estado !== 'pendiente'}
          control={<><ChipNivel valor="tu" /><Link href={p.informe.href} className={boton(p.informe.estado === 'pendiente' && !p.bloqueo ? 'principal' : 'secundario')}>Abrir el informe</Link></>}
        >
          Prepara el informe para el cliente
          {p.informe.estado !== 'pendiente' && <span className="text-muted-foreground"> · {p.informe.estado === 'enviado' ? 'enviado' : 'lo revisa tu responsable'}</span>}
        </Paso>
        <Paso
          n={3}
          hecho={!!cerrado}
          control={cerrado ? (
            <span className="text-sm text-muted-foreground">Cerrado{cerrado.el ? ` el ${day(cerrado.el)}` : ''}</span>
          ) : (
            <>
              <ChipNivel valor="responsable" />
              {p.isAdmin ? (
                <button type="button" className={boton('secundario')} disabled={pendiente || confirma || !sePuede} onClick={() => setConfirma(true)}>Cerrar el mes</button>
              ) : (
                p.canEdit && <Link href={p.informe.href} className={boton('secundario')}>Pasar a mi responsable</Link>
              )}
            </>
          )}
          pie={confirma && !cerrado && (
            <div className="mt-3 space-y-3 rounded-lg border border-warning-strong/70 bg-warning-soft p-3 text-sm">
              <p><strong>¿Cerrar {p.mes}?</strong> Las cifras quedan fijas{lee.estado === 'ilegible' ? '. Corrige antes el importe de la factura' : importe !== null ? `, con la factura de ${money(importe, p.moneda)}` : ', sin factura'}. No se puede deshacer.</p>
              <label className="block">
                Nota (opcional)
                <input className={`${CAMPO} mt-1 w-full`} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={boton('principal')} disabled={pendiente || !sePuede} onClick={cerrar}>{pendiente ? 'Cerrando…' : 'Sí, cerrar el mes'}</button>
                <button type="button" className={boton('borde')} disabled={pendiente} onClick={() => setConfirma(false)}>Cancelar</button>
              </div>
            </div>
          )}
        >
          Cerrar el mes y enviar <span className="text-muted-foreground">(no se puede deshacer)</span>
          {p.isAdmin && !cerrado && <span className="block text-muted-foreground">El envío se aprueba aparte, en el informe.</span>}
        </Paso>
      </ol>
      {cerrado?.nota && <p className="mt-2 text-sm text-muted-foreground">Nota del cierre: {cerrado.nota}</p>}
      {p.bloqueo && !cerrado && <p role="status" className="mt-2 text-sm text-muted-foreground">Todavía no se puede cerrar: {p.bloqueo}</p>}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>{msg.texto}</p>}
    </div>
  );
}
