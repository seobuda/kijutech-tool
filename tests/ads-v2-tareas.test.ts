// Google Ads v2 · modelo único de tarea: confianza, nivel, orden, agrupación por causa y reparto entre pantallas. Puro.
import { describe, expect, it } from 'vitest';
import { permitidaEnGrupo } from '@/lib/ads/tarea-respuesta';
import { KIND_INFO } from '@/lib/ads/finding-rules';
import { PERFIL, deCuenta, estadoCuenta, hechasDe, importeDe, landingDe, sinTareas, tablero, type AvisoIn, type BandejasIn, type CuentaIn } from '@/lib/ads/tareas-v2';

let n = 0;
const aviso = (o: Partial<AvisoIn>): AvisoIn => ({
  id: `f${++n}`, kind: 'ritmo_gasto', title: `Aviso ${n}`, lines: [], accountId: 'a1', accountName: 'Uno', campaignName: null, exposure: null,
  currency: 'EUR', confidence: 'alta', daysOpen: 1, uncheckedSince: null, severity: 'media', fyi: false, simulated: false, ...o
});
const vista = (o: Partial<BandejasIn>): BandejasIn => ({ urgent: [], overdue: [], decide: { decisions: [], fyi: [], below: [] }, waiting: [], following: [], technical: [], lots: [], ...o });
const cuentas: CuentaIn[] = [
  { id: 'a1', clientId: 'c1', clientName: 'Grupo' }, { id: 'a2', clientId: 'c1', clientName: 'Grupo' }, { id: 'a3', clientId: 'c2', clientName: 'Otro' }, { id: 'a4', clientId: null, clientName: null }
];

describe('Ads v2 · tareas', () => {
  it('todo tipo de aviso tiene perfil', () => {
    for (const k of Object.keys(KIND_INFO) as (keyof typeof PERFIL)[]) expect(PERFIL[k], k).toBeTruthy();
  });

  it('ordena por medición, parado, ritmo, gasto sin resultado y ahorro, no por dinero (R3)', () => {
    const t = tablero(vista({ urgent: [aviso({ kind: 'termino_come_gasto', exposure: 900 }), aviso({ kind: 'ritmo_gasto', exposure: 500 }), aviso({ kind: 'pausado_aportaba', exposure: 1 }), aviso({ kind: 'medicion_rota' })] }), cuentas);
    expect(t.hacer.map((x) => x.kind)).toEqual(['medicion_rota', 'pausado_aportaba', 'ritmo_gasto', 'termino_come_gasto']);
  });

  it('una causa, una tarea: une la medición de las cuentas del mismo cliente y dice que la causa común no está confirmada (R4)', () => {
    const t = tablero(vista({ urgent: ['a1', 'a2', 'a3'].map((accountId) => aviso({ kind: 'medicion_rota', accountId })) }), cuentas);
    expect(t.hacer).toHaveLength(2);
    const grupo = t.hacer.find((x) => x.accountIds.length === 2)!;
    expect(grupo.accountId).toBeNull();
    expect(grupo.avisoIds).toHaveLength(2);
    expect(grupo.pruebas.some((p) => !p.confirmada)).toBe(true);
    expect(deCuenta(t.hacer, 'a2')).toEqual([grupo]);
  });

  it('no une campañas distintas ni cuentas sin cliente', () => {
    const t = tablero(vista({ urgent: [aviso({ kind: 'pausado_aportaba', campaignName: 'A' }), aviso({ kind: 'pausado_aportaba', campaignName: 'B' }), aviso({ kind: 'medicion_rota', accountId: 'a4' }), aviso({ kind: 'medicion_rota', accountId: 'a3' })] }), cuentas);
    expect(t.hacer).toHaveLength(4);
  });

  it('cada asunto está en una sola pantalla', () => {
    const t = tablero(vista({
      urgent: [aviso({ kind: 'landing_caida' }), aviso({ kind: 'cambio_ajeno' })], decide: { decisions: [aviso({})], fyi: [aviso({ kind: 'llamadas', fyi: true })], below: [aviso({ kind: 'caida_leads', uncheckedSince: '2026-12-21' })] },
      waiting: [aviso({ kind: 'medicion_rota' })], technical: [aviso({ kind: 'fuente_sin_datos' })], lots: [aviso({ kind: 'lote_terminos' })]
    }), cuentas);
    expect(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.length]))).toEqual({ hacer: 1, duda: 3, espera: 1, cambios: 1, busquedas: 1, tecnico: 1 });
  });

  it('sin datos del día queda por comprobar, sin importe y a la espera de Brain (R1, D8)', () => {
    const [x] = tablero(vista({ urgent: [aviso({ uncheckedSince: '2026-12-21', exposure: 50 })] }), cuentas).duda;
    expect(x).toMatchObject({ confianza: 'por_comprobar', esperaDatos: true, impacto: null });
  });

  it('cada importe dice lo que mide: un desvío del mes nunca sale como gasto diario', () => {
    const rotulo = (kind: string, causeKey: string) => tablero(vista({ urgent: [aviso({ kind, exposure: 1880, importe: importeDe(kind, causeKey) })] }), cuentas).hacer[0].impacto?.texto ?? null;
    expect(rotulo('ritmo_gasto', 'ritmo:a1')).toBe('de desvío este mes');
    expect(rotulo('campana_parada_desbocada', 'desbocadames:a1:9')).toBe('de más este mes');
    expect(rotulo('campana_parada_desbocada', 'desbocadadia:a1:9')).toBe('de más en un día');
    expect(rotulo('campana_parada_desbocada', 'desbocada:a1:9')).toBe('de más en un día');
    expect(rotulo('rechazo_con_gasto', 'rechazo:a1:9')).toBe('de gasto al día');
    expect(rotulo('termino_come_gasto', 'termino:a1:x')).toBeNull();
    const mezcla = tablero(vista({ urgent: [aviso({ exposure: 5, importe: 'gasto_dia' }), aviso({ exposure: 5, importe: 'desvio_mes' })] }), cuentas).hacer;
    expect(mezcla[0].impacto).toBeNull();
  });

  it('el exceso de hoy y el del peor día no se suman', () => {
    const [x] = tablero(vista({ urgent: [30, 50].map((exposure) => aviso({ kind: 'campana_parada_desbocada', campaignName: 'A', spendingSpike: true, exposure, importe: 'exceso_dia' })) }), cuentas).hacer;
    expect(x.impacto?.valor).toMatch(/^50/);
  });

  it('varias páginas sin comprobar no se callan de golpe', () => {
    const t = { kind: 'landing_caida', subcausa: 'pagina' as const, comprobaciones: 2, avisos: 2 };
    expect(['no_es_problema', 'cliente_lo_quiere', 'esperando_cliente'].map((r) => permitidaEnGrupo(r, t))).toEqual([false, false, true]);
  });

  it('no suma monedas distintas', () => {
    const [x] = tablero(vista({ urgent: [aviso({ exposure: 5, importe: 'desvio_mes' }), aviso({ exposure: 5, importe: 'desvio_mes', currency: 'USD' })] }), cuentas).hacer;
    expect(x.impacto).toBeNull();
  });

  it('el estado de la cuenta sale de sus tareas (R7)', () => {
    const t = tablero(vista({ urgent: [aviso({ accountId: 'a1' }), aviso({ kind: 'landing_caida', accountId: 'a3' })] }), cuentas);
    expect(['a1', 'a3', 'a4'].map((a) => estadoCuenta(t, a).estado)).toEqual(['con_tarea', 'por_comprobar', 'sin_novedad']);
  });

  it('página caída y formulario perdido son dos tareas, y cada una dice cuántas direcciones hay que mirar', () => {
    const l = (tipo: 'pagina' | 'formulario', direccion: string) => aviso({ kind: 'landing_caida', landing: { tipo, direccion } });
    const { duda } = tablero(vista({ urgent: [l('pagina', 'a.test'), l('pagina', 'b.test'), l('formulario', 'c.test')] }), cuentas);
    expect(duda.map((x) => [x.subcausa, x.comprobaciones]).sort()).toEqual([['formulario', 1], ['pagina', 2]]);
    expect(duda.find((x) => x.subcausa === 'formulario')!.pasos.join()).toContain('formulario');
    expect(tablero(vista({ urgent: [{ ...l('pagina', 'a.test'), accountId: 'a1' }, { ...l('pagina', 'a.test'), accountId: 'a2' }] }), cuentas).duda).toMatchObject([{ comprobaciones: 1 }]);
  });

  it('la causa sale de la clave; una clave que no encaja no se adivina', () => {
    expect(landingDe('landing_caida', 'landing:c1:https://a.test/x:1')).toEqual({ tipo: 'pagina', direccion: 'https://a.test/x:1' });
    expect(landingDe('landing_caida', 'formulario:c1:a.test')?.tipo).toBe('formulario');
    expect(landingDe('landing_caida', 'otra')).toBeNull();
    expect(landingDe('medicion_rota', 'landing:c1:a.test')).toBeNull();
  });

  it('progreso: cuenta como las pendientes; lo que sigue en la lista no es también hecho y las dudas no cuentan', () => {
    const hecho = aviso({ kind: 'medicion_rota', accountId: 'a1' }), otro = aviso({ kind: 'medicion_rota', accountId: 'a2' });
    expect(hechasDe([hecho, otro], cuentas, [])).toBe(1);
    expect(hechasDe([hecho], cuentas, tablero(vista({ urgent: [hecho] }), cuentas).hacer)).toBe(0);
    expect(hechasDe([hecho], cuentas, tablero(vista({ urgent: [aviso({ kind: 'medicion_rota', accountId: 'a1' }), otro] }), cuentas).hacer)).toBe(0);
    expect(hechasDe([aviso({ kind: 'landing_caida' }), aviso({ kind: 'cambio_ajeno' }), aviso({ fyi: true })], cuentas, [])).toBe(0);
  });

  it('solo dice que está comprobada si Brain la sigue y la ha comprobado', () => {
    expect(sinTareas(false, true)).toContain('no sigue esta cuenta');
    expect(sinTareas(true, false)).toContain('no ha podido comprobarla');
    expect(sinTareas(true, true)).toContain('la ha comprobado');
  });
});
