// Google Ads v2 · Mi día, Tarea y Qué hacer: la pieza única de tarea, lo que se ofrece en cada caso, la verdad al responder
// varios avisos a la vez, el aviso de cartera y las reglas del cliente. Lógica pura y permisos; sin base de datos.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ requirePermission: vi.fn(), respondToFinding: vi.fn(), reopenFinding: vi.fn(), Err: class extends Error { constructor(public userMessage: string) { super(userMessage); } } }));
vi.mock('@/lib/auth/permissions', () => ({ PermissionError: class extends Error {}, requirePermission: m.requirePermission, checkPermission: vi.fn(), requirePagePermission: vi.fn() }));
vi.mock('@/lib/ads/decisions', () => ({ respondToFinding: m.respondToFinding, reopenFinding: m.reopenFinding, AdsDecisionError: m.Err }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/app/(dashboard)/dashboard/ads/_piloto/request-actions', () => ({ requestReview: vi.fn(), resolveReview: vi.fn() }));

import { TareaVista } from '@/app/(dashboard)/dashboard/ads/_ui/tarea';
import { PanelTarea, situacion } from '@/app/(dashboard)/dashboard/ads/_tarea/panel';
import { abrirDe } from '@/app/(dashboard)/dashboard/ads/_mi-dia/abrir';
import { bajadaCartera, cambioConversiones } from '@/lib/ads/cartera-aviso';
import type { CarteraAccountPeriod } from '@/lib/ads/cartera-rules';
import { reglasEnLinea, SIN_REGLAS } from '@/lib/ads/reglas-cliente';
import { reabrirTareaAction, respondTareaAction } from '@/lib/ads/tarea-actions';
import { comprobacionRapida, dudasDe, limpiaAvisos, resumeRespuestas, verboTarea } from '@/lib/ads/tarea-respuesta';
import type { Tarea } from '@/lib/ads/tareas-v2';
import type { FindingView } from '@/lib/ads/views';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tarea = (o: Partial<Tarea> = {}): Tarea => ({
  id: 't', kind: 'landing_caida', bandeja: 'hacer', titulo: 'Una página no carga', porQue: 'Se pagan clics que no llegan.', pruebas: [{ texto: 'Falla dos veces.', confirmada: true }], pasos: ['Abre la página.'],
  confianza: 'por_comprobar', nivel: 'tu', prioridad: 2, minutos: 1, accountId: id(9), ambito: 'Cuenta Uno', accountIds: [id(9)], avisoIds: [id(1)], impacto: null, dias: 3, esperaDatos: false, simulada: false, ...o
});
const aviso = (o: Partial<FindingView> = {}) => ({ id: id(1), status: 'abierto', overdue: false, responses: [], reopened: [], lastSeenAt: '2026-12-01T10:00:00Z', silencedUntil: null, ...o }) as unknown as FindingView;
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

beforeEach(() => {
  vi.clearAllMocks();
  m.requirePermission.mockResolvedValue({ id: 1, tenantId: 'k', name: 'Ana', email: 'a@k' });
});

describe('responder una tarea que agrupa avisos', () => {
  it('dice la verdad: todos, ninguno o cuántos', () => {
    const ok = (n: number) => ({ id: id(n), ok: true, texto: 'Anotado.' }), mal = (n: number) => ({ id: id(n), ok: false, texto: 'Ya está cerrado.' });
    expect(resumeRespuestas([ok(1)])).toMatchObject({ ok: true, mensaje: 'Anotado.' });
    expect(resumeRespuestas([ok(1), ok(2)]).mensaje).toContain('los 2 avisos');
    expect(resumeRespuestas([ok(1), mal(2), mal(3)])).toMatchObject({ ok: false, guardados: [id(1)], mensaje: 'Guardado en 1 de 3 avisos. En los demás no: Ya está cerrado.' });
    expect(resumeRespuestas([mal(1), mal(2)]).mensaje).toContain('No se ha guardado en ninguno de los 2 avisos');
    expect(resumeRespuestas([]).ok).toBe(false);
  });
  it('la acción responde a cada aviso con su tenant y sigue aunque uno falle', async () => {
    m.respondToFinding.mockResolvedValueOnce({ message: 'Anotado.' }).mockRejectedValueOnce(new m.Err('Ese hallazgo ya está cerrado.')).mockResolvedValueOnce({ message: 'Anotado.' });
    const r = await respondTareaAction([id(1), id(2), id(3)], 'hecho');
    expect(m.requirePermission).toHaveBeenCalledWith('edit');
    expect(m.respondToFinding.mock.calls.map((c) => [c[0], c[2], c[3]])).toEqual([['k', id(1), 'hecho'], ['k', id(2), 'hecho'], ['k', id(3), 'hecho']]);
    expect(r).toMatchObject({ ok: false, guardados: [id(1), id(3)], total: 3 });
  });
  it('sin permiso de edición no se toca nada', async () => {
    m.requirePermission.mockRejectedValue(new Error('sin permiso'));
    expect((await respondTareaAction([id(1)], 'hecho')).ok).toBe(false);
    expect((await reabrirTareaAction([id(1)])).ok).toBe(false);
    expect(m.respondToFinding).not.toHaveBeenCalled();
    expect(m.reopenFinding).not.toHaveBeenCalled();
  });
  it('encargar un grupo no crea una tarea de ClickUp por aviso', async () => {
    const r = await respondTareaAction([id(1), id(2)], 'encargar');
    expect(r.ok).toBe(false);
    expect(m.respondToFinding).not.toHaveBeenCalled();
  });
  it('un fallo interno no enseña su detalle', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.respondToFinding.mockRejectedValue(new Error('Failed query: select * from ads_findings'));
    expect((await respondTareaAction([id(1)], 'hecho')).mensaje).not.toContain('ads_findings');
  });
  it('limpia los identificadores', () => {
    expect(limpiaAvisos([id(1), id(1), 'x', null, 3])).toEqual([id(1)]);
    expect(limpiaAvisos('x')).toEqual([]);
  });
});

describe('qué se ofrece en cada tarea', () => {
  it('el verbo sale del nivel y la confianza', () => {
    expect(verboTarea({ nivel: 'responsable', confianza: 'confirmado' })).toBe('Preguntar');
    expect(verboTarea({ nivel: 'tu', confianza: 'por_comprobar' })).toBe('Comprobar');
    expect(verboTarea({ nivel: 'revision', confianza: 'confirmado' })).toBe('Empezar');
    expect(verboTarea({ nivel: 'tu', confianza: 'probable' })).toBe('Ver');
  });
  it('la falsa alarma de un clic solo existe donde basta con mirar', () => {
    expect(comprobacionRapida('landing_caida')?.falsa).toBe('Sí carga: falsa alarma');
    expect(comprobacionRapida('pausado_aportaba')).toBeNull();
  });
  it('la marca de Google solo se menciona si la dirección la lleva', () => {
    expect(dudasDe(tarea()).join()).not.toContain('marca de Google');
    expect(dudasDe(tarea(), { marcaGoogle: true }).join()).toContain('marca de Google');
  });
  it('abrir: la página si se conoce; Google Ads con su número; nada en simuladas ni en grupos', () => {
    expect(abrirDe(tarea(), { [id(1)]: { url: 'https://www.ejemplo.test/a', marcaGoogle: false } }, '1234567890')).toMatchObject({ texto: 'Abrir ejemplo.test', comprobar: null });
    expect(abrirDe(tarea(), {}, '1234567890')).toMatchObject({ comprobar: '123-456-7890' });
    expect(abrirDe(tarea({ simulada: true }), {}, '1234567890')).toBeNull();
    expect(abrirDe(tarea({ accountId: null }), {}, null)).toBeNull();
  });
});

describe('pintar una tarea', () => {
  it('foco: pruebas, pasos y lo no confirmado a la vista', () => {
    const h = html(createElement(TareaVista, { t: tarea({ pruebas: [{ texto: 'Falla dos veces.', confirmada: true }, { texto: 'Sin confirmar: la causa.', confirmada: false }] }), modo: 'foco', numero: 1 }));
    expect(h).toContain('Cómo lo sabe Brain');
    expect(h).toContain('Compruébalo tú');
    expect(h).toMatch(/text-info[^>]*>Sin confirmar: la causa\./);
  });
  it('sin datos no hay botón: Brain lo mira solo', () => {
    const h = html(createElement(TareaVista, { t: tarea({ esperaDatos: true }), modo: 'duda' }));
    expect(h).toContain('Brain lo mira solo cuando lleguen los datos');
    expect(h).not.toContain('Comprobar ·');
  });
  const panel = (o: Partial<Parameters<typeof PanelTarea>[0]> = {}) => html(createElement(PanelTarea, { t: tarea(), avisos: [aviso()], abrir: null, canEdit: true, isAdmin: false, ayudaPedida: null, ...o }));
  it('panel: los cuatro bloques y los botones de comprobar', () => {
    const h = panel();
    for (const x of ['1 · Qué ve Brain', '2 · Por qué puede ser una falsa alarma', '3 · Compruébalo tú', '4 · Qué pasa después', 'Sí carga: falsa alarma', 'No carga: es real', 'No estoy seguro']) expect(h).toContain(x);
    expect(h).not.toContain('pausa propuesta');
  });
  it('panel: quien solo mira no ve botones y administración ve la pausa propuesta', () => {
    const lector = panel({ canEdit: false });
    expect(lector).not.toContain('<button');
    expect(lector).toContain('Solo puedes mirar');
    expect(panel({ isAdmin: true })).toContain('Ver si hay una pausa propuesta');
  });
  it('panel: ya respondida enseña qué se dijo y se puede deshacer', () => {
    const f = aviso({ status: 'silenciado', silencedUntil: '2026-12-08T10:00:00Z', responses: [{ response: 'ya_lo_sabia', label: 'Ya lo sabía', user: 'Ana', at: '2026-12-01T10:00:00Z', reason: null, until: null }] as unknown as FindingView['responses'] });
    const h = panel({ avisos: [f] });
    expect(h).toContain('3 · Ya respondida');
    expect(h).toContain('Deshacer la respuesta');
    expect(h).not.toContain('Sí carga: falsa alarma');
  });
  it('situación: con un aviso abierto la tarea sigue abierta', () => {
    expect(situacion([aviso(), aviso({ id: id(2), status: 'resuelto' })])).toEqual({ abierta: true, deshacer: [] });
    expect(situacion([aviso({ status: 'resuelto' })])).toEqual({ abierta: false, deshacer: [] });
  });
});

describe('aviso de cartera y reglas del cliente', () => {
  const p = (cur: number | null, prev: number | null, gap = 0) => ({ accountId: 'x', cur: cur === null ? null : { conversions: cur }, prev: prev === null ? null : { conversions: prev }, gapCur: gap, gapPrev: 0 }) as unknown as CarteraAccountPeriod;
  it('lo que no se puede comparar no cuenta', () => {
    for (const x of [p(null, 5), p(5, null), p(5, 0), p(5, 10, 1), undefined]) expect(cambioConversiones(x)).toBeNull();
    expect(cambioConversiones(p(5, 10))).toBe(-0.5);
  });
  it('solo sale si casi todo baja y hay bastantes cuentas', () => {
    expect(bajadaCartera([p(5, 10), p(6, 10), p(7, 10), p(8, 10), p(12, 10)])).toMatchObject({ bajan: 4, comparables: 5 });
    expect(bajadaCartera([p(5, 10), p(6, 10)])).toBeNull();
    expect(bajadaCartera([p(5, 10), p(12, 10), p(12, 10), p(12, 10), p(12, 10)])).toBeNull();
  });
  it('sin reglas se dice; con reglas, en una línea', () => {
    expect(reglasEnLinea(null)).toBe(SIN_REGLAS);
    expect(reglasEnLinea({ noTocar: ' ', noHace: '' })).toBe(SIN_REGLAS);
    expect(reglasEnLinea({ noTocar: 'la marca\n' })).toBe('no tocar la marca');
    expect(reglasEnLinea({ noTocar: 'a'.repeat(300) }).length).toBeLessThanOrEqual(140);
  });
});

describe('cableado', () => {
  const ads = (...f: string[]) => readFileSync(join(process.cwd(), 'app/(dashboard)/dashboard/ads', ...f), 'utf8');
  it('Mi día cuenta con el tablero, respeta los enlaces antiguos y comprueba el permiso antes de cargar', () => {
    const src = ads('page.tsx');
    expect(src.indexOf("requirePagePermission('view')")).toBeLessThan(src.indexOf('cargaTablero(user'));
    expect(src).toContain('resolveLegacy(');
    expect(src).toContain("mio ? user.id : undefined");
  });
  it('las pantallas de otros siguen con la pantalla anterior, no con la nueva', () => {
    for (const f of ['busquedas', 'equipo']) expect(ads(f, 'page.tsx')).not.toMatch(/from '\.\.\/page'/);
  });
});
