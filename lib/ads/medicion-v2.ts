// Google Ads v2 · Medición: qué cuentas cuentan bien, cuáles no y cuáles están sin comprobar. Puro (sin base de datos).
// Una cuenta sin evaluar nunca se da por buena ni por rota, y un aviso de medición de Mi día manda sobre el semáforo.
import { money, num } from '@/lib/ads/format';
import type { PortfolioRow } from '@/lib/ads/views';
import type { Tablero, Tarea } from '@/lib/ads/tareas-v2';
import { palabras, type TipoCuenta } from '@/lib/ads/palabras-tipo';

export type { TipoCuenta } from '@/lib/ads/palabras-tipo';
type FilaIn = Pick<PortfolioRow, 'accountId' | 'name' | 'simulated' | 'currency' | 'measurement' | 'cost30' | 'conv30' | 'conv7' | 'conv7Prev'>;
export type AccionIn = { category: string | null; status: string | null; primary: boolean | null; include: boolean | null };

/** Avisos que hablan de si se cuenta (R3, grupo 1). */
const DE_MEDICION = new Set(['medicion_rota', 'lead_no_llega', 'llamadas']);

const CATEGORIA: Record<string, string> = {
  SUBMIT_LEAD_FORM: 'Formulario enviado', PHONE_CALL_LEAD: 'Llamada', CONTACT: 'Contacto', REQUEST_QUOTE: 'Presupuesto pedido',
  BOOK_APPOINTMENT: 'Cita reservada', SIGNUP: 'Registro', IMPORTED_LEAD: 'Lead importado', QUALIFIED_LEAD: 'Lead con interés real',
  CONVERTED_LEAD: 'Lead que ya es cliente', PURCHASE: 'Ventas', STORE_SALE: 'Ventas en tienda', ADD_TO_CART: 'Añadir al carrito',
  BEGIN_CHECKOUT: 'Inicio del pago', PAGE_VIEW: 'Página vista', GET_DIRECTIONS: 'Cómo llegar', OUTBOUND_CLICK: 'Clic a otra web', ENGAGEMENT: 'Interacción'
};

export const SIN_PRINCIPAL = 'Ninguna acción principal';
/** Lo que Google usa para decidir en la cuenta. Sin acciones descargadas no se sabe: `null` («sin datos»). */
export function queSeCuenta(acciones: readonly AccionIn[] | undefined): string | null {
  if (!acciones?.length) return null;
  const nombres = [...new Set(acciones.filter((a) => a.status === 'ENABLED' && a.primary && a.include !== false).map((a) => CATEGORIA[a.category ?? ''] ?? 'Otra acción'))];
  if (!nombres.length) return SIN_PRINCIPAL;
  return nombres.length > 2 ? `${nombres.slice(0, 2).join(', ')} y ${nombres.length - 2} más` : nombres.join(' y ');
}

/** Por qué una cuenta no se puede dar por buena. No es una cola: Brain las mira todas cada día. */
const MOTIVO: Record<Exclude<FilaIn['measurement'], 'rota' | 'sana'>, string> = {
  sin_datos: 'Sin datos suficientes para afirmarlo',
  no_comprobado: 'Faltan datos para comprobarlo',
  sin_evaluar: 'Aún sin revisar'
};

type SinPrincipal = { accountId: string; nombre: string; simulada: boolean; resumen: string | null };
/**
 * Aparta las cuentas sin acción de conversión principal: eso lo arregla una persona, no se espera. Solo si sus acciones se han
 * leído (`cuenta` = lo que da `queSeCuenta`); sin leerlas no se sabe, y ese es su motivo. Las que ya tienen tarea siguen en su fila.
 */
export function apartaSinPrincipal(m: Pick<MedicionV2, 'malas' | 'sinComprobar'>, cuenta: ReadonlyMap<string, string | null>): { sinPrincipal: SinPrincipal[]; malas: FilaMala[]; resto: MedicionV2['sinComprobar'] } {
  const sin = (id: string) => cuenta.get(id) === SIN_PRINCIPAL;
  const apartada = (f: FilaMala) => f.estado === 'comprobar' && !f.tarea && f.accountIds.length === 1 && sin(f.accountIds[0]);
  return {
    sinPrincipal: [
      ...m.malas.filter(apartada).map((f) => ({ accountId: f.accountIds[0], nombre: f.nombre, simulada: f.simulada, resumen: f.resumen })),
      ...m.sinComprobar.filter((c) => sin(c.accountId)).map((c) => ({ accountId: c.accountId, nombre: c.nombre, simulada: false, resumen: null }))
    ].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    malas: m.malas.filter((f) => !apartada(f)),
    resto: m.sinComprobar.filter((c) => !sin(c.accountId)).map((c) => ((cuenta.get(c.accountId) ?? null) === null ? { ...c, motivo: 'Acciones de conversión sin leer todavía' } : c))
  };
}

const unidad = (tipo: TipoCuenta): string => palabras(tipo).varios;

export type FilaMala = { id: string; nombre: string; estado: 'no' | 'comprobar'; resumen: string; accountIds: string[]; simulada: boolean; tarea: { posicion: number | null; titulo: string } | null };
export type FilaBuena = { accountId: string; nombre: string; tipo: TipoCuenta; nota: string | null; simulada: boolean };
export type MedicionV2 = { malas: FilaMala[]; sinComprobar: { accountId: string; nombre: string; motivo: string }[]; buenas: FilaBuena[]; total: number; cuentas: { no: number; duda: number; bien: number } };

function nota(r: FilaIn, tipo: TipoCuenta, valor: number | null | undefined): string | null {
  if (tipo === 'tienda' && !valor) return 'Falta leer el importe de cada venta: sin eso no se puede saber cuánto ingresa por cada euro.';
  // Con pocos resultados un porcentaje engaña: solo desde 5 en la semana anterior.
  if (r.conv7Prev !== null && r.conv7Prev >= 5 && r.conv7 <= r.conv7Prev * 0.7) return `Aun contando bien, tiene ${num(r.conv7)} ${unidad(tipo)} en 7 días; en los 7 anteriores, ${num(r.conv7Prev)}.`;
  return null;
}

export function medicionV2(filas: readonly FilaIn[], tablero: Pick<Tablero, 'hacer' | 'duda'>, tipos: ReadonlyMap<string, TipoCuenta>, valores: ReadonlyMap<string, number>): MedicionV2 {
  const tareaDe = (id: string): Tarea | undefined => [...tablero.hacer, ...tablero.duda].find((t) => DE_MEDICION.has(t.kind) && t.accountIds.includes(id));
  const malas = new Map<string, FilaMala>();
  const sinComprobar: MedicionV2['sinComprobar'] = [];
  const buenas: FilaBuena[] = [];
  const cuentas = { no: 0, duda: 0, bien: 0 };
  for (const r of filas) {
    const tipo = tipos.get(r.accountId) ?? null;
    const tarea = tareaDe(r.accountId);
    const gastaSinNada = r.cost30 > 0 && r.conv30 === 0;
    const rota = r.measurement === 'rota';
    if (!rota && !tarea && !gastaSinNada) {
      if (r.measurement === 'sana') {
        cuentas.bien++;
        buenas.push({ accountId: r.accountId, nombre: r.name, tipo, nota: nota(r, tipo, valores.get(r.accountId)), simulada: r.simulated });
      } else {
        cuentas.duda++;
        sinComprobar.push({ accountId: r.accountId, nombre: r.name, motivo: MOTIVO[r.measurement === 'rota' ? 'no_comprobado' : r.measurement] });
      }
      continue;
    }
    cuentas[rota ? 'no' : 'duda']++;
    // Las cuentas de una misma tarea de grupo van en una fila; lo roto siempre en la suya.
    const grupo = !rota && tarea && tarea.accountIds.length > 1;
    const id = grupo ? tarea.id : r.accountId;
    const ya = malas.get(id);
    if (ya) {
      ya.accountIds.push(r.accountId);
      ya.nombre = `${tarea!.ambito} · ${ya.accountIds.length} cuentas`;
      continue;
    }
    const posicion = tarea ? tablero.hacer.indexOf(tarea) + 1 || null : null;
    malas.set(id, {
      id, nombre: grupo ? `${tarea.ambito} · ${r.name}` : r.name, estado: rota ? 'no' : 'comprobar',
      // Con la medición rota, la nota de la regla habla de lo que no pudo probar en otras acciones: manda la tarea.
      resumen: rota ? (tarea?.titulo ?? 'Puede haber un fallo al contar') : gastaSinNada && !grupo ? `${money(r.cost30, r.currency)} gastados y 0 ${unidad(tipo)} en 30 días` : (tarea?.titulo ?? ''),
      accountIds: [r.accountId], simulada: r.simulated, tarea: tarea ? { posicion, titulo: tarea.titulo } : null
    });
  }
  const orden = (f: FilaMala) => (f.estado === 'no' ? 0 : 1000) + (f.tarea?.posicion ?? 500);
  return { malas: [...malas.values()].sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre, 'es')), sinComprobar, buenas, total: filas.length, cuentas };
}
