// Piezas comunes de tareas (docs/tareas/ESPECIFICACION-TAREAS.md): porcentaje, columnas, círculo, puntos y orden de la ficha.
// Se pintan sin base de datos. La última prueba impide que importen un módulo.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => '/lista', useSearchParams: () => new URLSearchParams('cliente=a&pagina=3&tarea=t1&terminar=1&otro=1') }));

import { Actividad } from '@/components/tareas/actividad';
import { AvisoAccion } from '@/components/tareas/accion-aviso';
import { Checklist } from '@/components/tareas/checklist';
import { FichaTarea } from '@/components/tareas/ficha';
import { Filtros } from '@/components/tareas/filtros';
import { duracion, enlace, formatoCuando, formatoFecha, opcionesMinutos, paraTerminar } from '@/components/tareas/formato';
import { BarraAvance } from '@/components/tareas/iconos';
import { ListaTareas } from '@/components/tareas/lista';
import { MarcoTareas } from '@/components/tareas/marco';
import { porcentaje, type FilaTarea, type GuiaTarea, type PuntoTarea } from '@/components/tareas/tipos';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const bien = async () => ({ ok: true as const, message: 'Hecho.' });
const fila = (o: Partial<FilaTarea> = {}): FilaTarea => ({ id: 't1', titulo: 'Añadir 3 enlaces', cliente: 'Cliente Uno', tipo: 'enlaces', quien: 'Ana', fecha: '2026-12-29', vencida: false, prioridad: 2, avance: { hechos: 1, total: 3 }, estado: null, href: '/lista?tarea=t1', lista: false, minutos: 30, ...o });
const lista = (o: Partial<Parameters<typeof ListaTareas>[0]> = {}, f: Partial<FilaTarea> = {}) =>
  html(createElement(ListaTareas, { grupos: [{ clave: 'p', titulo: 'Pendiente', tono: 'neutro', filas: [fila(f)] }], puedeMarcar: true, marcar: bien, deshacer: bien, tiempo: bien, ...o }));
const punto = (o: Partial<PuntoTarea> = {}): PuntoTarea => ({ clave: 'a', texto: 'En «Puertas»', detalle: null, url: null, hecho: false, falta: null, ...o });
const guia: GuiaTarea = { para: 'PARA', que: 'QUE', gana: 'GANA', certeza: { nivel: 'Media', texto: 'CERTEZA' }, concepto: { pregunta: '¿Qué es un enlace?', respuesta: 'CONCEPTO' }, pasos: ['PASO'], destino: 'web.example/x', bien: 'BIEN', error: 'ERROR' };

describe('cuentas y formatos', () => {
  it('cada punto vale lo mismo y una sola acción no tiene porcentaje', () => {
    expect([porcentaje({ hechos: 1, total: 3 }), porcentaje({ hechos: 3, total: 3 }), porcentaje(null), porcentaje({ hechos: 0, total: 0 })]).toEqual([33, 100, null, null]);
    expect(html(createElement(BarraAvance, { avance: { hechos: 1, total: 3 } }))).toContain('33 %');
    expect(html(createElement(BarraAvance, { avance: { hechos: 3, total: 3 } }))).toContain('bg-success');
    expect(html(createElement(BarraAvance, { avance: null }))).toContain('Una sola acción');
  });
  it('fechas, minutos y direcciones', () => {
    expect([formatoFecha('2026-12-29'), formatoFecha(null)]).toEqual(['29 dic', 'Sin fecha']);
    expect(formatoCuando('2026-12-29T23:30:00Z')).toBe('30 dic, 00:30');
    expect([45, 60, 90, 65].map(duracion)).toEqual(['45 min', '1 h', '1 h 30', '1 h 05']);
    expect(opcionesMinutos(30)).toEqual([30, 15, 45, 60]);
    expect([paraTerminar('/l'), paraTerminar('/l?tarea=1')]).toEqual(['/l?terminar=1', '/l?tarea=1&terminar=1']);
    expect(opcionesMinutos(0)).toHaveLength(4);
    expect([enlace('web.example/x'), enlace('http://a.es'), enlace('javascript:alert(1)')]).toEqual(['https://web.example/x', 'http://a.es', 'https://javascript:alert(1)']);
  });
});

describe('lista', () => {
  it('las columnas dependen de la pantalla', () => {
    expect(lista()).toContain('>Cliente<');
    expect(lista()).not.toContain('>Quién<');
    expect(lista({ conQuien: true })).toContain('>Quién<');
    expect(lista({ sinCliente: true })).not.toContain('Cliente Uno');
  });
  it('el título abre la ficha y el círculo va fuera del enlace', () => {
    const h = lista({ abierta: 't1' });
    expect(h).toMatch(/<a [^>]*href="\/lista\?tarea=t1"/);
    expect(h).toContain('aria-current="true"');
    expect(h).toContain('data-tarea="t1"');
    expect(h).toContain('aria-label="Marcar como hecha: Añadir 3 enlaces"');
    expect(h).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<button/);
  });
  it('sin permiso, o ya lista, el círculo no se pulsa', () => {
    expect(lista({ puedeMarcar: false })).not.toContain('<button');
    expect(lista({}, { lista: true })).not.toContain('<button');
  });
  it('vencida se dice con palabras, lo terminado va plegado y sin tareas hay mensaje', () => {
    expect(lista({}, { vencida: true })).toContain('Vencida');
    expect(lista({ grupos: [{ clave: 'l', titulo: 'Listo', tono: 'bien', plegado: true, filas: [fila({ lista: true })] }] })).toMatch(/<details(?![^>]*\bopen\b)/);
    expect(lista({ grupos: [] })).toContain('No hay tareas');
  });
});

describe('checklist y actividad', () => {
  const pinta = (puedeMarcar: boolean) => html(createElement(Checklist, { puntos: [punto({ hecho: true, falta: 'NO SALE' }), punto({ clave: 'b', falta: 'Brain no ve el enlace', url: 'web.example/b' }), punto({ clave: 'c' })], avance: { hechos: 1, total: 3 }, puedeMarcar, marcar: bien }));
  it('cuenta los puntos y dice qué falta solo en los que no están', () => {
    const h = pinta(true);
    expect(h).toContain('Checklist · 1 de 3');
    expect(h).toContain('33 %');
    expect(h).toContain('Brain no ve el enlace');
    expect(h).not.toContain('NO SALE');
    expect(h).toContain('href="https://web.example/b"');
    expect(h.match(/type="checkbox"/g)).toHaveLength(3);
    expect(h).not.toContain('disabled=""');
    expect(pinta(false).match(/disabled=""/g)).toHaveLength(3);
  });
  it('ocho entradas a la vista, el resto plegado, y sin permiso no hay formulario', () => {
    const entradas = Array.from({ length: 10 }, (_, i) => ({ id: String(i), quien: 'Ana', texto: `nota ${i}`, cuando: '2026-12-29T09:00:00Z', comentario: i % 2 === 0 }));
    const h = html(createElement(Actividad, { tareaId: 't1', entradas, puedeComentar: false, comentar: bien }));
    expect(h).toContain('Ver 2 más');
    expect(h.indexOf('nota 7')).toBeLessThan(h.indexOf('<details'));
    expect(h.indexOf('nota 8')).toBeGreaterThan(h.indexOf('<details'));
    expect(h).not.toContain('<textarea');
    expect(html(createElement(Actividad, { tareaId: 't1', entradas: [], puedeComentar: true, comentar: bien }))).toContain('maxLength="2000"');
  });
  it('el aviso es urgente solo si algo falla', () => {
    expect(html(createElement(AvisoAccion, { aviso: { ok: true, texto: 'a' }, lento: false }))).toContain('role="status"');
    expect(html(createElement(AvisoAccion, { aviso: { ok: false, texto: 'a' }, lento: false }))).toContain('role="alert"');
    expect(html(createElement(AvisoAccion, { aviso: null, lento: true }))).toContain('Está tardando más de lo normal.');
  });
});

describe('ficha, marco y filtros', () => {
  it('la ficha sigue el orden acordado', () => {
    const p = (t: string) => createElement('p', null, t);
    const h = html(createElement(FichaTarea, { titulo: 'TITULO', propiedades: [{ etiqueta: 'Estado', valor: 'PROPIEDAD' }], guia, avisos: p('AVISOS'), tipo: 'enlaces', pruebas: p('PRUEBAS'), checklist: p('CHECKLIST'), preparado: p('PREPARADO'), acciones: p('ACCIONES'), actividad: p('ACTIVIDAD') }));
    const orden = ['TITULO', 'PARA', 'PROPIEDAD', 'CERTEZA', 'AVISOS', 'QUE', 'PRUEBAS', 'GANA', 'CONCEPTO', 'PASO', 'web.example/x', 'CHECKLIST', 'PREPARADO', 'BIEN', 'ERROR', 'ACCIONES', 'ACTIVIDAD'].map((t) => h.indexOf(`>${t}`));
    expect(orden.every((n) => n >= 0), orden.join()).toBe(true);
    expect(orden).toEqual([...orden].sort((a, b) => a - b));
  });
  it('en el servidor el marco pinta la lista y espera a saber cómo quiere ver la ficha', () => {
    const h = html(createElement(MarcoTareas, { lista: 'LISTA', ficha: 'FICHA', cerrar: '/lista', contexto: 'SEO', titulo: 'T' }));
    expect(h).toContain('LISTA');
    expect(h).not.toContain('FICHA');
  });
  it('quitar filtros aparece con alguno puesto y conserva lo ajeno', () => {
    const campo = (valor: string) => [{ param: 'cliente', etiqueta: 'Cliente', valor, opciones: [{ valor: '', texto: 'Todos' }, { valor: 'a', texto: 'A' }] }];
    expect(html(createElement(Filtros, { campos: campo('') }))).not.toContain('Quitar filtros');
    expect(html(createElement(Filtros, { campos: campo('a') }))).toContain('href="/lista?otro=1"');
  });
});

it('las piezas no importan ningún módulo ni pantallas', () => {
  const dir = join(process.cwd(), 'components/tareas');
  const de = readdirSync(dir).flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/from '(@\/[^']+)'/g)].map((m) => m[1]));
  expect(de.filter((x) => x !== '@/lib/utils' && !x.startsWith('@/components/ui/'))).toEqual([]);
});
