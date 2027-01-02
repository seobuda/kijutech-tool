import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { botonesMuertos, puedeTenerMuertos } from '@/lib/core/botones';
import { botones } from '@/lib/web/habilidades/conversion/botones/habilidad';
import type { Ctx } from '@/lib/web/habilidades/tipos';
import { contenidos } from '@/lib/web/runs/protocolo';
import { banco, O, relleno } from './web-hab-banco';

const mira = (x: string) => botonesMuertos(`<html><body>${x}</body></html>`).map((b) => b.href);
describe('botones muertos', () => {
  it.each([
    ['<a class="elementor-button" href="#CONTACTO">Más información</a>', '#CONTACTO'], ['<a href="">Reservar</a>', ''], ['<a href="tel:93xxxxxx">Llámanos</a>', 'tel:93xxxxxx']
  ])('no hace nada: %s', (x, href) => { expect(mira(x)).toEqual([href]); expect(puedeTenerMuertos(x)).toBe(true); });
  it.each([
    ['<a href="#">Servicios</a>'], ['<a href="#reserva">Reservar</a><div id="reserva"></div>'], ['<a href="#ancla">Ir</a><a name="ancla"></a>'], ['<a class="skip-link" href="#contenido">Ir al contenido</a>'],
    ['<a href="#content">Ir al contenido</a>'], ['<a role="button" href="">Abrir</a>'], ['<a data-toggle="modal" href="#cita">Pedir cita</a>'], ['<a class="popup-abre" href="#cita">Pedir cita</a>'],
    ['<a href="#elementor-action%3Aaction%3Dpopup">Reservar</a>'], ['<a href="#nope" style="display:none">Oculto</a>'], ['<a href="#nope"><svg></svg></a>'], ['<a href="tel:+34977000000">Llama</a>'], ['<a href="tel:112">Emergencias</a>'], ['<a href="/contacto/">Contacto</a>']
  ])('funciona o lo mueve un programa: %s', (x) => expect(mira(x)).toEqual([]));
  it('si solo cambian las mayúsculas, sabe a cuál iba', () => expect(botonesMuertos('<a href="#CONTACTO">Info</a><div id="contacto"></div>')[0].bueno).toBe('#contacto'));
});

const b = banco('webhab-botones-test');
beforeAll(b.montar);
afterAll(b.limpiar);
beforeEach(b.otraWeb);
const SITIO = { origin: O, keyId: 'k', secret: 's' } as unknown as Ctx['sitio'];
const PIDE = { pages: [{ url: `${O}/curso/` }] };
const monta = (boton: string) => b.web.pagina('/curso/', [relleno, boton]);
describe('habilidad botones', () => {
  it('lleva el botón a la página de contacto; se ve antes, se comprueba y se deshace', async () => {
    b.web.pagina('/contacto/', [relleno]);
    monta('<a href="#CONTACTO">Más información</a>');
    const antes = b.web.html('/curso/');
    const r = await b.prepara('botones', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'preparado', payload: { vista: [{ antes: '#CONTACTO: no existe', despues: `${O}/contacto/` }] } });
    expect(b.web.html('/curso/')).toBe(antes);
    expect((await b.aprueba(r.id)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.html('/curso/')).toContain(`href="${O}/contacto/"`);
    expect(await b.deshace(r.id)).toBe('deshecha');
    expect(b.web.html('/curso/')).toBe(antes);
  });
  it.each([['<a href="#tarifas">Ver precios</a>', 'a qué página'], ['<a href="tel:93xxxxxx">Llámanos</a>', 'a qué teléfono']])('si no sabe el destino, lo pregunta: %s', async (boton, que) => {
    b.web.pagina('/contacto/', [relleno]);
    monta(boton);
    expect((await b.prepara('botones', PIDE)).items[0]).toMatchObject({ status: 'manual', reason: expect.stringContaining(que), payload: { elige: true } });
    expect(b.web.escrituras).toBe(0);
  });
  it('lleva al apartado que se llama casi igual, y lo dice bien', async () => {
    b.web.pagina('/curso/', [relleno, '<h2 id="reserva">Reserva</h2>', '<a href="#RESERVA">Reservar plaza</a>']);
    const c = JSON.stringify((await b.prepara('botones', PIDE)).items[0].payload);
    expect(c).toContain('Ahora lleva al apartado de esta página');
  });
  it('la respuesta vale para el botón que preguntaba, no para los de contactar', async () => {
    b.web.pagina('/contacto/', [relleno]);
    b.web.pagina('/tarifas/', [relleno]);
    b.web.pagina('/curso/', [relleno, '<a href="#CONTACTO">Más información</a>', '<a href="#tarifas">Ver precios</a>']);
    const r = await b.prepara('botones', PIDE);
    expect(r.items[0]).toMatchObject({ status: 'preparado', payload: { vista: [{ despues: `${O}/contacto/` }] } });
    const con = (previa: Record<string, unknown> | null) => botones.planificar({ http: b.web.http, sitio: SITIO, origen: O, publica: async (u: string) => b.web.html(new URL(u).pathname), estado: async (u: string) => ({ status: 200, finalUrl: u }), publicadas: async () => (await contenidos(b.web.http, SITIO)).filter((x) => x.estado === 'publish'), puede: () => true, gasto: () => {}, previa, nota: `${O}/tarifas/`, conocido: '', q: {} } as unknown as Ctx, botones.entradas(PIDE)[0]);
    expect(await con({ urls: [], pregunta: true })).toMatchObject({ tipo: 'cambiar', vista: [{ despues: `${O}/contacto/` }, { despues: `${O}/tarifas/` }] });
    // Sin nada preguntado, la persona está corrigiendo la propuesta entera.
    expect(await con({ urls: [], pregunta: false })).toMatchObject({ vista: [{ despues: `${O}/tarifas/` }, { despues: `${O}/tarifas/` }] });
  });
  it('sin página de contacto ni teléfono, pregunta; con todo bien, no toca nada', async () => {
    monta('<a href="#CONTACTO">Más información</a>');
    expect((await b.prepara('botones', PIDE)).items[0]).toMatchObject({ status: 'manual' });
    monta(`<a href="${O}/curso/">Curso</a>`);
    expect((await b.prepara('botones', PIDE)).items[0]).toMatchObject({ status: 'comprobado' });
    expect(b.web.escrituras).toBe(0);
  });
});
